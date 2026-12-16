import { tool } from "ai";
import type { Sandbox } from "e2b";
import { z } from "zod";
import {
  applyPatchHunksToContent,
  sanitizeFilePath,
} from "@/lib/ai/file-parser";
import { truncateText } from "@/lib/ai/workspace-context";
import {
  APP_DIR,
  deleteAppFile,
  listAppFiles,
  readAppFile,
  safeRunCommand,
  writeAppFile,
} from "@/lib/sandbox/e2b";
import type { AgentToolStep } from "@/lib/types";

export interface SandboxAgentToolsState {
  toolCallsCount: number;
  mutationsCount: number;
  lastTscPassed: boolean;
  lastPrismaSynced: boolean;
}

export interface CreateSandboxAgentToolsOptions {
  sandbox: Sandbox;
  emitStep: (step: AgentToolStep) => void;
  onFileMutated: (filePath: string, content: string) => void;
  onFileDeleted: (filePath: string) => void;
}

const PROTECTED_DELETE_PATHS = new Set([
  "package.json",
  "tsconfig.json",
  "next.config.mjs",
  "next.config.ts",
  "next.config.js",
  "prisma/schema.prisma",
  "src/lib/prisma.ts",
]);

function makeStepId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
}

function injectPreviewBridgeIfNeeded(filePath: string, content: string): string {
  if (
    filePath === "src/app/layout.tsx" &&
    !content.includes("__appforge-bridge.js") &&
    content.includes("</body>")
  ) {
    return content.replace(
      "</body>",
      '        <script src="/__appforge-bridge.js" async />\n      </body>'
    );
  }
  return content;
}

/**
 * Validates that an agent-requested shell command is safe and scoped to standard
 * workspace build/verify/install/smoke-test operations inside /home/user/app.
 */
function validateAllowedCommand(rawCommand: string): {
  ok: boolean;
  reason?: string;
} {
  const cmd = rawCommand.trim();
  if (!cmd || cmd.length > 400) {
    return { ok: false, reason: "Command is empty or too long." };
  }
  if (/[`$\n\r]/.test(cmd) || /\b(sudo|su|chmod|chown|nc|wget|ssh|scp|python3?\s+-c|node\s+-e|eval|exec|env|printenv)\b/i.test(cmd)) {
    return {
      ok: false,
      reason:
        "Command contains disallowed shell constructs. Only standard tsc, prisma, npm install, local curl, and dev log inspection commands are allowed.",
    };
  }
  if (/\brm\s+-rf\s+(?!\.next(?:\/types)?(?:\s|$))/.test(cmd)) {
    return {
      ok: false,
      reason: "Destructive rm commands are blocked (only `rm -rf .next/types` is allowed).",
    };
  }

  // Split chained `&&` segments and verify every segment is on the allowlist
  const segments = cmd.split("&&").map((s) => s.trim()).filter(Boolean);
  if (segments.length === 0 || segments.length > 4) {
    return { ok: false, reason: "Too many chained commands (max 4)." };
  }
  // Reject `;`, `||`, `|`, `>` redirections except safe local log tailing
  if (/[;<>|]/.test(cmd)) {
    return {
      ok: false,
      reason:
        "Pipes, semicolons, and shell redirects are not allowed in run_command. Use && between allowed commands.",
    };
  }

  const allowedSegmentPatterns: RegExp[] = [
    /^rm\s+-rf\s+\.next(?:\/types)?$/,
    /^npx\s+tsc\s+--noEmit(?:\s+--incremental\s+false)?$/,
    /^npx\s+prisma\s+(?:db\s+push(?:\s+--accept-data-loss)?|generate|validate)$/,
    /^npm\s+install(?:\s+(?:--no-audit|--no-fund|--save-dev|-D|(?:@[a-z0-9._-]+\/)?[a-z0-9][a-z0-9._@-]*)){0,10}$/i,
    /^curl\s+(?:-[sSiIL]+\s+|--max-time\s+\d+\s+)*https?:\/\/(?:127\.0\.0\.1|localhost):3000(?:\/[a-zA-Z0-9._/?=&%-]*)?$/,
    /^tail\s+-n\s+\d{1,3}\s+\/tmp\/next-dev\.log$/,
  ];

  for (const seg of segments) {
    if (!allowedSegmentPatterns.some((re) => re.test(seg))) {
      return {
        ok: false,
        reason: `Disallowed command segment: "${seg}". Allowed: npx tsc --noEmit, npx prisma db push --accept-data-loss, npx prisma generate, npx prisma validate, npm install <pkg>, curl -s http://127.0.0.1:3000/..., tail -n 50 /tmp/next-dev.log.`,
      };
    }
  }

  return { ok: true };
}

export function createSandboxAgentTools(opts: CreateSandboxAgentToolsOptions) {
  const { sandbox, emitStep, onFileMutated, onFileDeleted } = opts;

  const state: SandboxAgentToolsState = {
    toolCallsCount: 0,
    mutationsCount: 0,
    lastTscPassed: false,
    lastPrismaSynced: false,
  };

  const tools = {
    list_files: tool({
      description:
        "List files in the Next.js + Prisma project workspace (/home/user/app). Optionally filter by a directory prefix such as 'src/components' or 'src/app/api'.",
      inputSchema: z.object({
        prefix: z
          .string()
          .optional()
          .describe("Optional relative directory prefix to filter results."),
      }),
      execute: async ({ prefix }) => {
        state.toolCallsCount++;
        const stepId = makeStepId("ls");
        const cleanPrefix = prefix?.trim().replace(/^\/+/, "") || "";
        emitStep({
          id: stepId,
          toolName: "list_files",
          label: cleanPrefix
            ? `Listing files in ${cleanPrefix}`
            : "Listing workspace files",
          status: "running",
        });

        try {
          const allFiles = await listAppFiles(sandbox);
          const filtered = cleanPrefix
            ? allFiles.filter((f) => f.startsWith(cleanPrefix))
            : allFiles;
          emitStep({
            id: stepId,
            toolName: "list_files",
            label: cleanPrefix
              ? `Listed ${filtered.length} files in ${cleanPrefix}`
              : `Listed ${filtered.length} workspace files`,
            status: "done",
          });
          return {
            ok: true,
            count: filtered.length,
            files: filtered.slice(0, 160),
          };
        } catch (err) {
          emitStep({
            id: stepId,
            toolName: "list_files",
            label: "Failed to list workspace files",
            status: "error",
          });
          return {
            ok: false,
            error: err instanceof Error ? err.message : "Failed to list files",
          };
        }
      },
    }),

    grep_search: tool({
      description:
        "Fast search across project source files (src/, prisma/, public/, package.json) for a text substring or regex pattern. Returns matching file paths, 1-based line numbers, and line snippets.",
      inputSchema: z.object({
        query: z
          .string()
          .min(1)
          .max(160)
          .describe("Text substring or regex pattern to search for."),
        pathPrefix: z
          .string()
          .optional()
          .describe("Optional relative folder/file prefix (e.g., 'src/components')."),
        isRegex: z
          .boolean()
          .optional()
          .describe("Set true if query is a regular expression (default: case-insensitive substring)."),
      }),
      execute: async ({ query, pathPrefix, isRegex }) => {
        state.toolCallsCount++;
        const stepId = makeStepId("grep");
        emitStep({
          id: stepId,
          toolName: "grep_search",
          label: `Searching codebase for "${query.slice(0, 40)}"`,
          status: "running",
        });

        const payloadB64 = Buffer.from(
          JSON.stringify({
            query,
            pathPrefix: pathPrefix?.trim().replace(/^\/+/, "") || "",
            isRegex: Boolean(isRegex),
          }),
          "utf8"
        ).toString("base64");

        const py = `
import os, re, json, base64
cfg = json.loads(base64.b64decode("${payloadB64}").decode("utf-8"))
query = cfg["query"]
prefix = cfg["pathPrefix"]
is_regex = cfg["isRegex"]
root = "${APP_DIR}"
skip_dirs = {"node_modules", ".next", ".git", ".turbo", "dist"}
exts = (".ts", ".tsx", ".js", ".jsx", ".css", ".prisma", ".json", ".mjs")
matches = []
rx = re.compile(query, re.IGNORECASE) if is_regex else None
q_low = query.lower()

for dirpath, dirnames, filenames in os.walk(root):
    dirnames[:] = sorted([d for d in dirnames if d not in skip_dirs])
    for fn in sorted(filenames):
        if not fn.endswith(exts):
            continue
        full = os.path.join(dirpath, fn)
        rel = os.path.relpath(full, root).replace("\\\\", "/")
        if prefix and not rel.startswith(prefix):
            continue
        if rel in ("package-lock.json",):
            continue
        try:
            with open(full, "r", encoding="utf-8", errors="ignore") as fp:
                for lineno, line in enumerate(fp, 1):
                    hit = bool(rx.search(line)) if rx else (q_low in line.lower())
                    if hit:
                        matches.append({
                            "file": rel,
                            "line": lineno,
                            "text": line.rstrip()[:180]
                        })
                        if len(matches) >= 40:
                            break
        except Exception:
            continue
        if len(matches) >= 40:
            break
    if len(matches) >= 40:
        break

print(json.dumps(matches))
`.trim();

        const res = await safeRunCommand(
          sandbox,
          `python3 - <<'PY'\n${py}\nPY`,
          { cwd: "/home/user", timeoutMs: 12_000 }
        );

        if (res.exitCode !== 0) {
          emitStep({
            id: stepId,
            toolName: "grep_search",
            label: `Search error for "${query.slice(0, 32)}"`,
            status: "error",
          });
          return {
            ok: false,
            error: truncateText(res.stderr || res.stdout || "Search failed", 400),
          };
        }

        try {
          const matches = JSON.parse(res.stdout.trim() || "[]") as Array<{
            file: string;
            line: number;
            text: string;
          }>;
          emitStep({
            id: stepId,
            toolName: "grep_search",
            label: `Found ${matches.length} match${matches.length === 1 ? "" : "es"} for "${query.slice(0, 32)}"`,
            status: "done",
          });
          return {
            ok: true,
            count: matches.length,
            matches,
          };
        } catch {
          emitStep({
            id: stepId,
            toolName: "grep_search",
            label: `Searched for "${query.slice(0, 32)}"`,
            status: "done",
          });
          return { ok: true, count: 0, matches: [] };
        }
      },
    }),

    read_file: tool({
      description:
        "Read the contents of a project file with 1-based line numbers. Always read a file before patching it so your SEARCH lines match accurately. Optionally pass startLine and endLine for large files.",
      inputSchema: z.object({
        path: z.string().describe("Relative file path inside /home/user/app, e.g. 'src/app/page.tsx'."),
        startLine: z
          .number()
          .int()
          .min(1)
          .optional()
          .describe("Optional 1-based start line."),
        endLine: z
          .number()
          .int()
          .min(1)
          .optional()
          .describe("Optional 1-based inclusive end line."),
      }),
      execute: async ({ path: rawPath, startLine, endLine }) => {
        state.toolCallsCount++;
        const cleanPath = sanitizeFilePath(rawPath);
        if (!cleanPath) {
          return { ok: false, error: `Invalid file path: "${rawPath}".` };
        }

        const stepId = makeStepId("read");
        emitStep({
          id: stepId,
          toolName: "read_file",
          label:
            startLine && endLine
              ? `Reading ${cleanPath} (L${startLine}-L${endLine})`
              : `Reading ${cleanPath}`,
          status: "running",
        });

        try {
          const raw = await readAppFile(sandbox, cleanPath);
          const lines = raw.replace(/\r\n/g, "\n").split("\n");
          const totalLines = lines.length;
          const from = Math.max(1, startLine ?? 1);
          const defaultSpan = 350;
          const to = Math.min(totalLines, endLine ?? from + defaultSpan - 1);
          const slice = lines.slice(from - 1, to);
          const numbered = slice
            .map((line, i) => `${from + i}: ${line}`)
            .join("\n");

          emitStep({
            id: stepId,
            toolName: "read_file",
            label: `Read ${cleanPath} (${slice.length}/${totalLines} lines)`,
            status: "done",
          });

          return {
            ok: true,
            path: cleanPath,
            totalLines,
            shownRange: `${from}-${to}`,
            truncated: to < totalLines,
            content: truncateText(numbered, 22_000),
          };
        } catch (err) {
          emitStep({
            id: stepId,
            toolName: "read_file",
            label: `File not found: ${cleanPath}`,
            status: "error",
          });
          return {
            ok: false,
            error:
              err instanceof Error
                ? `Could not read ${cleanPath}: ${err.message}`
                : `File not found: ${cleanPath}`,
          };
        }
      },
    }),

    patch_file: tool({
      description:
        "Apply one or more surgical SEARCH/REPLACE edits to an existing file. Preferred over write_file for modifying existing files because untouched code is preserved 100%. Include 2-3 surrounding lines in `search` for uniqueness.",
      inputSchema: z.object({
        path: z.string().describe("Relative path of the existing file to patch."),
        edits: z
          .array(
            z.object({
              search: z
                .string()
                .min(1)
                .describe("Exact existing lines to locate and replace."),
              replace: z
                .string()
                .describe("Replacement lines (may be empty string to remove lines)."),
            })
          )
          .min(1)
          .max(12)
          .describe("Ordered list of SEARCH/REPLACE edits to apply."),
      }),
      execute: async ({ path: rawPath, edits }) => {
        state.toolCallsCount++;
        const cleanPath = sanitizeFilePath(rawPath);
        if (!cleanPath) {
          return { ok: false, error: `Invalid file path: "${rawPath}".` };
        }

        const stepId = makeStepId("patch");
        emitStep({
          id: stepId,
          toolName: "write_file",
          label: `Patching ${cleanPath}`,
          status: "running",
        });

        try {
          const original = await readAppFile(sandbox, cleanPath);
          const applied = applyPatchHunksToContent(original, edits);

          if (!applied.ok) {
            emitStep({
              id: stepId,
              toolName: "write_file",
              label: `Patch mismatch on ${cleanPath} — re-reading exact lines`,
              status: "error",
            });
            return {
              ok: false,
              error: `Search block did not match existing text in ${cleanPath}. Call read_file on ${cleanPath} to inspect exact lines, then retry patch_file (or use write_file if rewriting the file).`,
              failedSearchPreview: applied.failedSearch,
            };
          }

          const contentToWrite = injectPreviewBridgeIfNeeded(
            cleanPath,
            applied.content
          );
          await writeAppFile(sandbox, cleanPath, contentToWrite);
          state.mutationsCount++;
          state.lastTscPassed = false;
          if (cleanPath.endsWith("schema.prisma")) {
            state.lastPrismaSynced = false;
          }
          onFileMutated(cleanPath, contentToWrite);

          emitStep({
            id: stepId,
            toolName: "write_file",
            label: `Patched ${cleanPath} (${applied.appliedCount} edit${
              applied.appliedCount === 1 ? "" : "s"
            })`,
            status: "done",
          });

          return {
            ok: true,
            path: cleanPath,
            appliedEdits: applied.appliedCount,
          };
        } catch (err) {
          emitStep({
            id: stepId,
            toolName: "write_file",
            label: `Could not patch ${cleanPath}`,
            status: "error",
          });
          return {
            ok: false,
            error:
              err instanceof Error
                ? `Could not patch ${cleanPath}: ${err.message}. If this is a new file, use write_file instead.`
                : `Could not patch ${cleanPath}.`,
          };
        }
      },
    }),

    write_file: tool({
      description:
        "Create a brand-new file or completely replace a small/heavily restructured file. Always pass 100% complete file contents (never truncate with '// ... rest of file'). For targeted updates on existing files, prefer patch_file.",
      inputSchema: z.object({
        path: z.string().describe("Relative file path inside /home/user/app."),
        content: z.string().describe("Complete file contents to write."),
      }),
      execute: async ({ path: rawPath, content }) => {
        state.toolCallsCount++;
        const cleanPath = sanitizeFilePath(rawPath);
        if (!cleanPath) {
          return { ok: false, error: `Invalid file path: "${rawPath}".` };
        }

        const stepId = makeStepId("write");
        emitStep({
          id: stepId,
          toolName: "write_file",
          label: `Writing ${cleanPath}`,
          status: "running",
        });

        try {
          const normalized = content.endsWith("\n") ? content : `${content}\n`;
          const contentToWrite = injectPreviewBridgeIfNeeded(
            cleanPath,
            normalized
          );
          await writeAppFile(sandbox, cleanPath, contentToWrite);
          state.mutationsCount++;
          state.lastTscPassed = false;
          if (cleanPath.endsWith("schema.prisma")) {
            state.lastPrismaSynced = false;
          }
          onFileMutated(cleanPath, contentToWrite);

          emitStep({
            id: stepId,
            toolName: "write_file",
            label: `Wrote ${cleanPath}`,
            status: "done",
          });

          return {
            ok: true,
            path: cleanPath,
            bytes: contentToWrite.length,
          };
        } catch (err) {
          emitStep({
            id: stepId,
            toolName: "write_file",
            label: `Failed to write ${cleanPath}`,
            status: "error",
          });
          return {
            ok: false,
            error:
              err instanceof Error ? err.message : `Failed to write ${cleanPath}`,
          };
        }
      },
    }),

    delete_file: tool({
      description:
        "Delete an obsolete file from the project workspace (e.g. an unused route or component).",
      inputSchema: z.object({
        path: z.string().describe("Relative file path to remove."),
      }),
      execute: async ({ path: rawPath }) => {
        state.toolCallsCount++;
        const cleanPath = sanitizeFilePath(rawPath);
        if (!cleanPath) {
          return { ok: false, error: `Invalid file path: "${rawPath}".` };
        }
        if (PROTECTED_DELETE_PATHS.has(cleanPath)) {
          return {
            ok: false,
            error: `Cannot delete protected core file: ${cleanPath}.`,
          };
        }

        const stepId = makeStepId("del");
        emitStep({
          id: stepId,
          toolName: "delete_file",
          label: `Deleting ${cleanPath}`,
          status: "running",
        });

        try {
          await deleteAppFile(sandbox, cleanPath);
          state.mutationsCount++;
          state.lastTscPassed = false;
          onFileDeleted(cleanPath);
          emitStep({
            id: stepId,
            toolName: "delete_file",
            label: `Deleted ${cleanPath}`,
            status: "done",
          });
          return { ok: true, path: cleanPath };
        } catch (err) {
          emitStep({
            id: stepId,
            toolName: "delete_file",
            label: `Could not delete ${cleanPath}`,
            status: "error",
          });
          return {
            ok: false,
            error:
              err instanceof Error ? err.message : `Could not delete ${cleanPath}`,
          };
        }
      },
    }),

    run_command: tool({
      description:
        "Run a safe workspace verification, Prisma sync, package install, or local preview check command in /home/user/app. Examples: 'npx tsc --noEmit', 'npx prisma db push --accept-data-loss && npx prisma generate', 'npm install zod', 'curl -s http://127.0.0.1:3000/api/items', 'tail -n 50 /tmp/next-dev.log'.",
      inputSchema: z.object({
        command: z.string().describe("The workspace command to run."),
      }),
      execute: async ({ command }) => {
        state.toolCallsCount++;
        const check = validateAllowedCommand(command);
        if (!check.ok) {
          return { ok: false, exitCode: 1, error: check.reason };
        }

        const stepId = makeStepId("cmd");
        const cleanCmd = command.trim();
        const friendlyLabel = cleanCmd.includes("tsc --noEmit")
          ? "Running TypeScript check..."
          : cleanCmd.includes("prisma db push")
            ? "Syncing Prisma SQLite database..."
            : cleanCmd.startsWith("npm install")
              ? `Running ${cleanCmd.slice(0, 48)}...`
              : cleanCmd.startsWith("curl")
                ? `Testing local endpoint (${cleanCmd.split(" ").pop() || "/"})...`
                : cleanCmd.includes("next-dev.log")
                  ? "Inspecting Next.js dev server logs..."
                  : `Running ${cleanCmd.slice(0, 50)}`;

        emitStep({
          id: stepId,
          toolName: "run_command",
          label: friendlyLabel,
          status: "running",
        });

        const res = await safeRunCommand(sandbox, cleanCmd, {
          timeoutMs: cleanCmd.startsWith("npm install") ? 120_000 : 75_000,
        });

        const combined = truncateText(
          `${res.stdout}\n${res.stderr}`.trim(),
          4000
        );

        if (res.exitCode === 0) {
          if (cleanCmd.includes("tsc --noEmit")) {
            state.lastTscPassed = true;
          }
          if (
            cleanCmd.includes("prisma db push") &&
            cleanCmd.includes("prisma generate")
          ) {
            state.lastPrismaSynced = true;
          }
        } else if (cleanCmd.includes("tsc --noEmit")) {
          state.lastTscPassed = false;
        }

        const doneLabel =
          res.exitCode === 0
            ? cleanCmd.includes("tsc --noEmit")
              ? "TypeScript check passed"
              : cleanCmd.includes("prisma db push")
                ? "Prisma schema synced"
                : cleanCmd.startsWith("npm install")
                  ? "Installed package(s)"
                  : cleanCmd.startsWith("curl")
                    ? "Local endpoint check complete"
                    : cleanCmd.includes("next-dev.log")
                      ? "Read Next.js dev server logs"
                      : "Command succeeded"
            : `Command exited with code ${res.exitCode}`;

        emitStep({
          id: stepId,
          toolName: "run_command",
          label: doneLabel,
          status: res.exitCode === 0 ? "done" : "error",
          detail:
            res.exitCode === 0 ? undefined : truncateText(combined, 220),
        });

        return {
          ok: res.exitCode === 0,
          exitCode: res.exitCode,
          output: combined || "(no output)",
        };
      },
    }),
  };

  return { tools, state };
}
