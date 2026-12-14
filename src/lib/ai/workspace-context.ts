import type { Sandbox } from "e2b";
import { listAppFiles, readAppFile, safeRunCommand } from "@/lib/sandbox/e2b";

export function truncateText(text: string, max = 4000): string {
  if (text.length <= max) return text;
  return `${text.slice(0, max)}\n... [truncated ${text.length - max} chars]`;
}

export async function buildWorkspaceContext(
  sandbox: Sandbox,
  mode: "full" | "compact" = "full"
): Promise<string> {
  const files = await listAppFiles(sandbox);
  const apiFiles = files.filter(
    (f) =>
      f.startsWith("src/app/api/") &&
      (f.endsWith(".ts") || f.endsWith(".tsx"))
  );
  const libFiles = files.filter(
    (f) => f.startsWith("src/lib/") && (f.endsWith(".ts") || f.endsWith(".tsx"))
  );
  const componentFiles = files.filter(
    (f) =>
      f.startsWith("src/components/") &&
      (f.endsWith(".ts") || f.endsWith(".tsx"))
  );

  const priorityFiles =
    mode === "full"
      ? [
          "prisma/schema.prisma",
          ...libFiles,
          ...apiFiles,
          "src/app/page.tsx",
          ...componentFiles,
          "src/app/layout.tsx",
          "package.json",
        ]
      : ["prisma/schema.prisma", "src/app/page.tsx", ...apiFiles];

  const maxFiles = mode === "full" ? 16 : 4;
  const maxTotalChars = mode === "full" ? 45_000 : 5_500;
  const maxPerFileChars = mode === "full" ? 5_000 : 1_600;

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
      const remaining = Math.max(400, maxTotalChars - totalChars);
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
 * Live runtime smoke-check on "/" + primary top-level GET /api/* routes (also triggers auto-seed).
 */
export async function runLiveSmokeProbe(sandbox: Sandbox): Promise<{
  rootCode: string;
  apiFailure: string | null;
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

  return { rootCode, apiFailure };
}
