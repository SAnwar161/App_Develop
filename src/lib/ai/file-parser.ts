export interface ParsedFileWrite {
  path: string;
  content: string;
}

export interface ParsedAgentOutput {
  writes: ParsedFileWrite[];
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
 * Extracts <appforge_file path="...">...</appforge_file> and <appforge_delete path="..." />
 * blocks from generated LLM output. Also detects truncated/unclosed file tags so the
 * orchestrator can automatically continue generating the remaining files.
 */
export function parseAgentOutput(rawText: string): ParsedAgentOutput {
  const writes: ParsedFileWrite[] = [];
  const deletes: string[] = [];

  const fileRegex =
    /<appforge_file\s+path=["']([^"']+)["']\s*>([\s\S]*?)<\/appforge_file>/gi;
  let match: RegExpExecArray | null;

  while ((match = fileRegex.exec(rawText)) !== null) {
    const filePath = match[1].trim().replace(/^\/+/, "");
    if (!filePath || filePath.includes("..")) continue;
    writes.push({
      path: filePath,
      content: cleanFileContent(match[2]),
    });
  }

  const deleteRegex = /<appforge_delete\s+path=["']([^"']+)["']\s*\/?>/gi;
  while ((match = deleteRegex.exec(rawText)) !== null) {
    const filePath = match[1].trim().replace(/^\/+/, "");
    if (!filePath || filePath.includes("..")) continue;
    deletes.push(filePath);
  }

  // Strip complete tags first, then check if an unclosed <appforge_file ...> tail remains
  let remainder = rawText
    .replace(fileRegex, "")
    .replace(deleteRegex, "");

  const unclosedMatch = remainder.match(
    /<appforge_file\s+path=["']([^"']+)["']\s*>[\s\S]*$/i
  );
  const hasIncompleteTag = Boolean(unclosedMatch);
  const incompletePath = unclosedMatch ? unclosedMatch[1].trim() : null;

  if (unclosedMatch) {
    remainder = remainder.slice(0, unclosedMatch.index);
  }

  const summary = remainder
    .replace(/<\/?appforge_file[^>]*>/gi, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  return { writes, deletes, summary, hasIncompleteTag, incompletePath };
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
