export interface ParsedFileWrite {
  path: string;
  content: string;
}

export interface PatchHunk {
  search: string;
  replace: string;
}

export interface ParsedFilePatch {
  path: string;
  hunks: PatchHunk[];
}

export interface ParsedAgentOutput {
  writes: ParsedFileWrite[];
  patches: ParsedFilePatch[];
  deletes: string[];
  summary: string;
  hasIncompleteTag: boolean;
  incompletePath: string | null;
}

/**
 * Strips accidental leading/trailing markdown code fences if a model wraps file contents inside them.
 */
function cleanFileContent(raw: string): string {
  let content = raw.replace(/^\r?\n/, "").replace(/\r?\n$/, "");
  const fenceMatch = content.match(/^```[a-zA-Z0-9_-]*\r?\n([\s\S]*?)\r?\n```$/);
  if (fenceMatch) {
    content = fenceMatch[1];
  }
  return `${content}\n`;
}

/**
 * Validates and normalizes relative project paths, including Next.js dynamic routes
 * like `src/app/api/items/[id]/route.ts`, catch-all `[...slug]`, and route groups `(app)`.
 */
export function sanitizeFilePath(raw: string): string | null {
  const cleaned = raw
    .trim()
    .replace(/^['"`]+|['"`]+$/g, "")
    .replace(/^\/+/, "")
    .replace(/^\.\//, "");
  if (!cleaned || cleaned.includes("..") || cleaned.includes("\n")) return null;
  if (!/^[a-zA-Z0-9._/@()[\]-]+$/.test(cleaned)) return null;
  return cleaned;
}

/**
 * Extracts SEARCH/REPLACE hunks inside an <appforge_patch path="...">...</appforge_patch> block.
 */
function parsePatchHunks(rawPatchBody: string): PatchHunk[] {
  const hunks: PatchHunk[] = [];
  const hunkRegex =
    /<<<<<<<\s*SEARCH\s*\r?\n([\s\S]*?)\r?\n=======\s*\r?\n([\s\S]*?)\r?\n>>>>>>>\s*REPLACE/g;
  let m: RegExpExecArray | null;
  while ((m = hunkRegex.exec(rawPatchBody)) !== null) {
    hunks.push({
      search: m[1],
      replace: m[2],
    });
  }
  return hunks;
}

/**
 * Applies a list of SEARCH/REPLACE hunks to an existing file with 3-tier matching:
 * 1. Exact substring match
 * 2. Line-trimmed whitespace-tolerant match
 * 3. Blank-line & trailing-space normalized match
 */
export function applyPatchHunksToContent(
  originalContent: string,
  hunks: PatchHunk[]
): {
  ok: boolean;
  content: string;
  appliedCount: number;
  failedSearch?: string;
} {
  let current = originalContent.replace(/\r\n/g, "\n");
  let appliedCount = 0;

  for (const hunk of hunks) {
    const searchNorm = hunk.search.replace(/\r\n/g, "\n");
    const replaceNorm = hunk.replace.replace(/\r\n/g, "\n");

    // Tier 1: Exact match
    const exactIdx = current.indexOf(searchNorm);
    if (exactIdx !== -1) {
      current =
        current.slice(0, exactIdx) +
        replaceNorm +
        current.slice(exactIdx + searchNorm.length);
      appliedCount++;
      continue;
    }

    // Tier 2: Line-by-line trimmed match (tolerates indentation drift)
    const fileLines = current.split("\n");
    const searchLines = searchNorm.split("\n");
    const trimmedSearch = searchLines.map((l) => l.trim());
    let matchedStart = -1;

    if (searchLines.length > 0) {
      for (let i = 0; i <= fileLines.length - searchLines.length; i++) {
        let allMatch = true;
        for (let j = 0; j < searchLines.length; j++) {
          if (fileLines[i + j].trim() !== trimmedSearch[j]) {
            allMatch = false;
            break;
          }
        }
        if (allMatch) {
          matchedStart = i;
          break;
        }
      }
    }

    if (matchedStart !== -1) {
      // Preserve leading indentation of the first matched line if replacement lost indent
      const origIndent =
        fileLines[matchedStart].match(/^(\s*)/)?.[1] ?? "";
      const searchIndent = searchLines[0].match(/^(\s*)/)?.[1] ?? "";
      const replaceLines = replaceNorm.split("\n").map((line) => {
        if (
          origIndent &&
          searchIndent === "" &&
          line.length > 0 &&
          !line.startsWith(origIndent)
        ) {
          return origIndent + line;
        }
        return line;
      });
      fileLines.splice(matchedStart, searchLines.length, ...replaceLines);
      current = fileLines.join("\n");
      appliedCount++;
      continue;
    }

    // Tier 3: Non-empty line sequence match (tolerates extra blank lines)
    const nonEmptySearch = trimmedSearch.filter((l) => l.length > 0);
    if (nonEmptySearch.length >= 2) {
      const nonEmptyIndices: number[] = [];
      for (let i = 0; i < fileLines.length; i++) {
        if (fileLines[i].trim().length > 0) nonEmptyIndices.push(i);
      }
      let spanStart = -1;
      let spanEnd = -1;
      for (
        let k = 0;
        k <= nonEmptyIndices.length - nonEmptySearch.length;
        k++
      ) {
        let allMatch = true;
        for (let j = 0; j < nonEmptySearch.length; j++) {
          if (fileLines[nonEmptyIndices[k + j]].trim() !== nonEmptySearch[j]) {
            allMatch = false;
            break;
          }
        }
        if (allMatch) {
          spanStart = nonEmptyIndices[k];
          spanEnd = nonEmptyIndices[k + nonEmptySearch.length - 1];
          break;
        }
      }
      if (spanStart !== -1 && spanEnd !== -1) {
        fileLines.splice(
          spanStart,
          spanEnd - spanStart + 1,
          ...replaceNorm.split("\n")
        );
        current = fileLines.join("\n");
        appliedCount++;
        continue;
      }
    }

    return {
      ok: false,
      content: current,
      appliedCount,
      failedSearch: searchNorm.slice(0, 260),
    };
  }

  return {
    ok: true,
    content: current.endsWith("\n") ? current : `${current}\n`,
    appliedCount,
  };
}

/**
 * Fallback parser if a model outputs markdown fenced code blocks with explicit paths like:
 *   ### `src/app/page.tsx`
 *   ```tsx
 *   ...
 *   ```
 * or ```tsx path="src/app/page.tsx"
 */
function parseMarkdownFallbackFiles(rawText: string): ParsedFileWrite[] {
  const results: ParsedFileWrite[] = [];
  const seen = new Set<string>();

  // Pattern 1: ```lang path="src/..." or ```lang file="src/..."
  const fenceAttrRegex =
    /```[a-zA-Z0-9_-]*\s+(?:path|file)=["']([^"']+)["']\s*\r?\n([\s\S]*?)```/gi;
  let m: RegExpExecArray | null;
  while ((m = fenceAttrRegex.exec(rawText)) !== null) {
    const filePath = sanitizeFilePath(m[1]);
    if (!filePath || seen.has(filePath)) continue;
    seen.add(filePath);
    results.push({ path: filePath, content: cleanFileContent(m[2]) });
  }

  if (results.length > 0) return results;

  // Pattern 2: Heading or bold filename immediately before a fenced block
  const headingFenceRegex =
    /(?:^|\n)(?:#{1,4}\s+|(?:\*\*|`)?)(?:File:\s*)?`?((?:src|prisma|public)\/[a-zA-Z0-9._/()[\]-]+\.[a-zA-Z0-9]+|package\.json|next\.config\.[a-z]+)`?(?:\*\*)?\s*\r?\n```[a-zA-Z0-9_-]*\r?\n([\s\S]*?)```/gi;
  while ((m = headingFenceRegex.exec(rawText)) !== null) {
    const filePath = sanitizeFilePath(m[1]);
    if (!filePath || seen.has(filePath)) continue;
    seen.add(filePath);
    results.push({ path: filePath, content: cleanFileContent(m[2]) });
  }

  return results;
}

/**
 * Extracts <appforge_file path="...">, <appforge_patch path="...">, and <appforge_delete path="..." />
 * blocks from generated LLM output. Falls back to labeled markdown code blocks if needed,
 * and detects truncated/unclosed file tags so the orchestrator can continue cleanly.
 */
export function parseAgentOutput(rawText: string): ParsedAgentOutput {
  const writes: ParsedFileWrite[] = [];
  const patches: ParsedFilePatch[] = [];
  const deletes: string[] = [];

  const fileRegex =
    /<appforge_file\s+path=["']([^"']+)["']\s*>([\s\S]*?)<\/appforge_file>/gi;
  let match: RegExpExecArray | null;

  while ((match = fileRegex.exec(rawText)) !== null) {
    const filePath = sanitizeFilePath(match[1]);
    if (!filePath) continue;
    writes.push({
      path: filePath,
      content: cleanFileContent(match[2]),
    });
  }

  const patchRegex =
    /<appforge_patch\s+path=["']([^"']+)["']\s*>([\s\S]*?)<\/appforge_patch>/gi;
  while ((match = patchRegex.exec(rawText)) !== null) {
    const filePath = sanitizeFilePath(match[1]);
    if (!filePath) continue;
    const hunks = parsePatchHunks(match[2]);
    if (hunks.length > 0) {
      patches.push({ path: filePath, hunks });
    }
  }

  const deleteRegex = /<appforge_delete\s+path=["']([^"']+)["']\s*\/?>/gi;
  while ((match = deleteRegex.exec(rawText)) !== null) {
    const filePath = sanitizeFilePath(match[1]);
    if (!filePath) continue;
    deletes.push(filePath);
  }

  // Strip complete tags first, then check if an unclosed <appforge_file ...> or <appforge_patch ...> tail remains
  let remainder = rawText
    .replace(fileRegex, "")
    .replace(patchRegex, "")
    .replace(deleteRegex, "");

  const unclosedMatch = remainder.match(
    /<appforge_(?:file|patch)\s+path=["']([^"']+)["']\s*>[\s\S]*$/i
  );
  const hasIncompleteTag = Boolean(unclosedMatch);
  const incompletePath = unclosedMatch ? unclosedMatch[1].trim() : null;

  if (unclosedMatch) {
    remainder = remainder.slice(0, unclosedMatch.index);
  }

  // Fallback: if no XML file or patch tags were found at all, attempt labeled markdown block extraction
  if (writes.length === 0 && patches.length === 0 && !hasIncompleteTag) {
    const fallbackWrites = parseMarkdownFallbackFiles(rawText);
    if (fallbackWrites.length > 0) {
      writes.push(...fallbackWrites);
      remainder = remainder.replace(/```[\s\S]*?```/g, "");
    }
  }

  const summary = remainder
    .replace(/<\/?appforge_(?:file|patch|delete)[^>]*>/gi, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  return { writes, patches, deletes, summary, hasIncompleteTag, incompletePath };
}

/**
 * Safely extracts a human-readable message from Error instances, plain API error objects, or strings.
 */
export function extractErrorMessage(err: unknown): string {
  if (!err) return "Unknown error";
  if (typeof err === "string") return err;
  if (err instanceof Error) {
    const anyErr = err as Error & {
      responseBody?: string;
      data?: { error?: { message?: string } };
    };
    if (anyErr.data?.error?.message) return anyErr.data.error.message;
    return err.message;
  }
  if (typeof err === "object") {
    const obj = err as Record<string, unknown>;
    if (typeof obj.message === "string") return obj.message;
    if (obj.error && typeof obj.error === "object") {
      const nested = obj.error as Record<string, unknown>;
      if (typeof nested.message === "string") return nested.message;
    }
    try {
      return JSON.stringify(obj);
    } catch {
      return "Unexpected error object";
    }
  }
  return String(err);
}
