import type { Sandbox } from "e2b";
import { APP_DIR, listAppFiles, readAppFile, safeRunCommand } from "@/lib/sandbox/e2b";

export function truncateText(text: string, max = 4000): string {
  if (text.length <= max) return text;
  return `${text.slice(0, max)}\n... [truncated ${text.length - max} chars]`;
}

/**
 * Extracts explicit project file paths mentioned in a prompt or TypeScript error log
 * (e.g., `src/components/HabitCard.tsx(42,10)` or `prisma/schema.prisma`).
 */
export function extractMentionedFilePaths(text: string): string[] {
  const matches = new Set<string>();
  const regex =
    /\b((?:src|prisma|public)\/[a-zA-Z0-9._/()[\]-]+\.(?:ts|tsx|js|jsx|css|prisma|json)|package\.json)\b/g;
  let m: RegExpExecArray | null;
  while ((m = regex.exec(text)) !== null) {
    matches.add(m[1]);
  }
  return Array.from(matches);
}

/**
 * Quickly searches the sandbox's src/ files for distinctive keywords or selected UI text
 * so edit mode automatically brings the exact target component files to the top of context.
 */
async function findContentMatchedFiles(
  sandbox: Sandbox,
  query: string
): Promise<string[]> {
  if (!query || query.trim().length < 3) return [];

  // Extract quoted phrases (e.g., from Visual Click-to-Edit selected text) + distinctive tokens
  const phrases: string[] = [];
  const quoteRegex = /"([^"\n]{3,40})"/g;
  let qm: RegExpExecArray | null;
  while ((qm = quoteRegex.exec(query)) !== null) {
    const p = qm[1].trim();
    if (p.length >= 3 && !p.startsWith("http")) phrases.push(p);
  }

  const stopWords = new Set([
    "the", "and", "for", "with", "that", "this", "from", "into", "make",
    "change", "update", "please", "want", "need", "should", "would", "could",
    "have", "add", "edit", "remove", "delete", "button", "page", "app", "user",
    "current", "selected", "element", "requested", "component", "file", "route",
    "classes", "snippet", "visible", "text", "targeted", "visual", "clean",
  ]);

  const keywords = Array.from(
    new Set(
      query
        .toLowerCase()
        .replace(/[^a-z0-9_-]+/g, " ")
        .split(/\s+/)
        .filter((w) => w.length >= 4 && !stopWords.has(w))
    )
  ).slice(0, 8);

  const terms = [...phrases.slice(0, 3), ...keywords].slice(0, 10);
  if (terms.length === 0) return [];

  const payloadB64 = Buffer.from(JSON.stringify(terms), "utf8").toString("base64");
  const py = `
import os, json, base64
terms = [t.lower() for t in json.loads(base64.b64decode("${payloadB64}").decode("utf-8"))]
root = "${APP_DIR}"
scores = []
for dirpath, dirnames, filenames in os.walk(os.path.join(root, "src")):
    dirnames[:] = [d for d in dirnames if d not in ("node_modules", ".next")]
    for fn in filenames:
        if not fn.endswith((".ts", ".tsx", ".css")):
            continue
        full = os.path.join(dirpath, fn)
        rel = os.path.relpath(full, root).replace("\\\\", "/")
        try:
            with open(full, "r", encoding="utf-8", errors="ignore") as fp:
                txt = fp.read().lower()
        except Exception:
            continue
        score = 0
        rel_l = rel.lower()
        for idx, t in enumerate(terms):
            weight = 6 if idx < 3 and " " in t else 2
            if t in rel_l:
                score += weight * 3
            if t in txt:
                score += weight
        if score > 0:
            scores.append((score, rel))
scores.sort(key=lambda x: (-x[0], x[1]))
print(json.dumps([r for _, r in scores[:10]]))
`.trim();

  const res = await safeRunCommand(
    sandbox,
    `python3 - <<'PY'\n${py}\nPY`,
    { cwd: "/home/user", timeoutMs: 8_000 }
  );

  if (res.exitCode !== 0 || !res.stdout.trim()) return [];
  try {
    const parsed = JSON.parse(res.stdout.trim());
    return Array.isArray(parsed)
      ? parsed.filter((x): x is string => typeof x === "string")
      : [];
  } catch {
    return [];
  }
}

export async function buildWorkspaceContext(
  sandbox: Sandbox,
  mode: "full" | "compact" = "full",
  options?: {
    userQuery?: string;
    focusFiles?: string[];
  }
): Promise<string> {
  const files = await listAppFiles(sandbox);
  const apiFiles = files.filter(
    (f) =>
      f.startsWith("src/app/api/") &&
      (f.endsWith(".ts") || f.endsWith(".tsx"))
  );
  const pageFiles = files.filter(
    (f) =>
      f.startsWith("src/app/") &&
      !f.startsWith("src/app/api/") &&
      (f.endsWith("page.tsx") || f.endsWith("layout.tsx"))
  );
  const libFiles = files.filter(
    (f) => f.startsWith("src/lib/") && (f.endsWith(".ts") || f.endsWith(".tsx"))
  );
  const customComponentFiles = files.filter(
    (f) =>
      f.startsWith("src/components/") &&
      !f.startsWith("src/components/ui/") &&
      (f.endsWith(".ts") || f.endsWith(".tsx"))
  );
  const uiKitFiles = files.filter((f) => f.startsWith("src/components/ui/"));

  const explicitFocus = [
    ...(options?.focusFiles ?? []),
    ...(options?.userQuery ? extractMentionedFilePaths(options.userQuery) : []),
  ];
  const contentMatches = options?.userQuery
    ? await findContentMatchedFiles(sandbox, options.userQuery)
    : [];

  const priorityFiles =
    mode === "full"
      ? [
          ...explicitFocus,
          ...contentMatches,
          "prisma/schema.prisma",
          "src/app/page.tsx",
          ...customComponentFiles,
          ...apiFiles,
          ...pageFiles,
          ...libFiles,
          "package.json",
          ...uiKitFiles,
        ]
      : [
          // Compact mode (Groq safety): still prioritize matched & custom components first!
          ...explicitFocus,
          ...contentMatches,
          "prisma/schema.prisma",
          "src/app/page.tsx",
          ...customComponentFiles,
          ...apiFiles,
          "src/lib/types.ts",
        ];

  const maxFiles = mode === "full" ? 22 : 8;
  const maxTotalChars = mode === "full" ? 95_000 : 18_000;
  const maxPerFileChars = mode === "full" ? 20_000 : 4_800;

  const uniqueToRead = Array.from(new Set(priorityFiles))
    .filter((f) => files.includes(f))
    .slice(0, maxFiles);

  const blocks: string[] = [
    `Files in /home/user/app:\n${files.map((f) => `- ${f}`).join("\n")}`,
  ];

  let totalChars = 0;
  for (const relPath of uniqueToRead) {
    if (totalChars >= maxTotalChars) break;
    try {
      const content = await readAppFile(sandbox, relPath);
      const remaining = Math.max(800, maxTotalChars - totalChars);
      const clipped = truncateText(
        content,
        Math.min(maxPerFileChars, remaining)
      );
      totalChars += clipped.length;
      blocks.push(`--- ${relPath} ---\n${clipped}`);
    } catch {
      // Skip unreadable file
    }
  }

  return blocks.join("\n\n");
}

/**
 * Lightweight project overview for the native tool-calling coding agent:
 * lists all workspace files plus prisma/schema.prisma and package.json (~2-4 KB)
 * so the agent can immediately use grep_search and read_file on only what it needs.
 */
export async function buildCompactProjectOverview(
  sandbox: Sandbox
): Promise<string> {
  const files = await listAppFiles(sandbox);
  const blocks: string[] = [
    `Workspace files in /home/user/app (${files.length} files):\n${files
      .map((f) => `- ${f}`)
      .join("\n")}`,
  ];

  for (const keyFile of ["prisma/schema.prisma", "package.json"]) {
    if (!files.includes(keyFile)) continue;
    try {
      const content = await readAppFile(sandbox, keyFile);
      blocks.push(`--- ${keyFile} ---\n${truncateText(content, 4500)}`);
    } catch {
      // Skip unreadable file
    }
  }

  return blocks.join("\n\n");
}

export async function isStarterPageStillUnchanged(
  sandbox: Sandbox
): Promise<boolean> {
  try {
    const pageContent = await readAppFile(sandbox, "src/app/page.tsx");
    return pageContent.includes("Your Full-Stack Sandbox Is Live");
  } catch {
    return true;
  }
}

/**
 * Evaluates whether a newly scaffolded app's UI is too thin, static, or contains placeholder text
 * so the orchestrator can automatically run a WOW-factor enhancement pass before showing the preview.
 */
export async function assessMvpRichness(sandbox: Sandbox): Promise<{
  needsUpgrade: boolean;
  reasons: string[];
}> {
  const reasons: string[] = [];
  try {
    const allFiles = await listAppFiles(sandbox);
    const uiFiles = allFiles.filter(
      (f) =>
        f === "src/app/page.tsx" ||
        (f.startsWith("src/components/") &&
          !f.startsWith("src/components/ui/") &&
          (f.endsWith(".tsx") || f.endsWith(".ts")))
    );

    let combinedUi = "";
    for (const f of uiFiles.slice(0, 6)) {
      try {
        combinedUi += `\n${await readAppFile(sandbox, f)}`;
      } catch {
        // Ignore unreadable file
      }
    }

    if (combinedUi.length < 4500) {
      reasons.push(
        `UI code is very thin (${combinedUi.length} chars) — expand it into a rich, multi-view, visually polished interactive experience with SVG progress rings/charts, bottom sheets/modals, and full CRUD.`
      );
    }

    if (
      /\b(coming soon|placeholder|todo:|not implemented yet)\b/i.test(
        combinedUi
      )
    ) {
      reasons.push(
        `Found placeholder/dummy text ("coming soon" / "placeholder" / "TODO") — replace EVERY placeholder with real working interactive UI wired to API routes.`
      );
    }

    if (!combinedUi.includes("fetch(")) {
      reasons.push(
        "UI does not call any /api/ endpoints with fetch() — wire live GET/POST/PATCH/DELETE calls to Prisma SQLite so all changes persist."
      );
    }

    if (!/onClick=|onSubmit=/.test(combinedUi)) {
      reasons.push(
        "UI lacks interactive button/form handlers — add rich clickable controls, filters, create/edit forms, and live interactive feedback."
      );
    }
  } catch {
    // Non-fatal
  }

  return {
    needsUpgrade: reasons.length > 0,
    reasons,
  };
}

/**
 * Live runtime smoke-check on "/" + primary top-level GET /api/* routes (also triggers auto-seed)
 * PLUS rendered-HTML inspection for Next.js runtime/hydration/compile error pages served with HTTP 200.
 */
export async function runLiveSmokeProbe(sandbox: Sandbox): Promise<{
  rootCode: string;
  apiFailure: string | null;
  htmlFailure: string | null;
}> {
  const allNow = await listAppFiles(sandbox);
  const topApiPaths = allNow
    .filter((f) => /^src\/app\/api\/[^/]+\/route\.ts$/.test(f))
    .map((f) => f.replace(/^src\/app/, "").replace(/\/route\.ts$/, ""))
    .slice(0, 3);

  const rootSmoke = await safeRunCommand(
    sandbox,
    `code="000"
    for i in 1 2 3 4 5; do
      code=$(curl -s --max-time 20 -o /tmp/smoke.html -w "%{http_code}" http://127.0.0.1:3000/ 2>/dev/null || true)
      if [ -n "$code" ] && [ "$code" != "000" ]; then
        break
      fi
      sleep 2
    done
    echo "$code"`,
    { cwd: "/home/user", timeoutMs: 45_000 }
  );
  const rootCode = rootSmoke.stdout.trim().split(/\r?\n/).pop() || "000";

  let htmlFailure: string | null = null;
  if (rootCode === "200") {
    const htmlCheckPy = `
import os, re, json
p = "/tmp/smoke.html"
if not os.path.exists(p):
    print(json.dumps({"err": None}))
else:
    raw = open(p, "r", encoding="utf-8", errors="ignore").read()
    markers = [
        ("__next_error__", "Next.js rendered an error boundary (__next_error__)"),
        ("NEXT_HTTP_ERROR_FALLBACK", "Next.js rendered an HTTP error fallback"),
        ("Application error: a client-side exception", "Client-side application exception rendered"),
        ("Unhandled Runtime Error", "Unhandled Runtime Error rendered on /"),
        ("Module not found:", "Next.js build error: Module not found"),
        ("Failed to compile", "Next.js failed to compile /"),
    ]
    found = None
    for needle, msg in markers:
        if needle in raw:
            found = msg
            break
    if not found:
        stripped = re.sub(r"<script[\\s\\S]*?</script>", " ", raw, flags=re.I)
        stripped = re.sub(r"<style[\\s\\S]*?</style>", " ", stripped, flags=re.I)
        text = re.sub(r"<[^>]+>", " ", stripped)
        text = re.sub(r"\\s+", " ", text).strip()
        has_rich_tag = bool(re.search(r"<(canvas|svg|input|button|form)\\b", raw, re.I))
        if len(text) < 20 and not has_rich_tag:
            found = "Root page rendered an empty/blank body"
    print(json.dumps({"err": found}))
`.trim();

    const htmlRes = await safeRunCommand(
      sandbox,
      `python3 - <<'PY'\n${htmlCheckPy}\nPY`,
      { cwd: "/home/user", timeoutMs: 8_000 }
    );
    if (htmlRes.exitCode === 0 && htmlRes.stdout.trim()) {
      try {
        const parsed = JSON.parse(htmlRes.stdout.trim()) as { err?: string | null };
        if (parsed.err) htmlFailure = parsed.err;
      } catch {
        // Ignore parse failures
      }
    }
  }

  let apiFailure: string | null = null;
  for (const apiPath of topApiPaths) {
    const apiRes = await safeRunCommand(
      sandbox,
      `curl -s --max-time 15 -o /tmp/api-smoke.json -w "%{http_code}" http://127.0.0.1:3000${apiPath} 2>/dev/null || true`,
      { cwd: "/home/user", timeoutMs: 20_000 }
    );
    const apiCode = apiRes.stdout.trim();
    if (/^5\d{2}$/.test(apiCode)) {
      apiFailure = `GET ${apiPath} returned HTTP ${apiCode}`;
      break;
    }
  }

  return { rootCode, apiFailure, htmlFailure };
}
