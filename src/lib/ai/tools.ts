import { tool } from "ai";
import type { Sandbox } from "e2b";
import { z } from "zod";
import {
  SANDBOX_TIMEOUT_MS,
  deleteAppFile,
  listAppFiles,
  readAppFile,
  safeRunCommand,
  writeAppFile,
} from "@/lib/sandbox/e2b";

export interface ToolTraceItem {
  id: string;
  toolName: string;
  label: string;
  status: "running" | "done" | "error";
  detail?: string;
}

export interface SandboxToolTracker {
  filesChanged: boolean;
  prismaChanged: boolean;
  writtenPaths: string[];
  trace: ToolTraceItem[];
}

function truncate(text: string, max = 5000): string {
  if (text.length <= max) return text;
  return `${text.slice(0, max)}\n... [truncated ${text.length - max} chars]`;
}

export function createSandboxTools(
  sandbox: Sandbox,
  onEvent: (event: ToolTraceItem) => void
) {
  const tracker: SandboxToolTracker = {
    filesChanged: false,
    prismaChanged: false,
    writtenPaths: [],
    trace: [],
  };

  function emit(item: ToolTraceItem) {
    const idx = tracker.trace.findIndex((t) => t.id === item.id);
    if (idx >= 0) {
      tracker.trace[idx] = item;
    } else {
      tracker.trace.push(item);
    }
    onEvent(item);
  }

  async function keepAlive() {
    try {
      await sandbox.setTimeout(SANDBOX_TIMEOUT_MS);
    } catch {
      // Ignore transient timeout refresh error
    }
  }

  const tools = {
    list_files: tool({
      description:
        "List all project files inside /home/user/app (excluding node_modules and .next).",
      inputSchema: z.object({}),
      execute: async () => {
        const id = `list-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        emit({ id, toolName: "list_files", label: "Listing workspace files", status: "running" });
        try {
          const files = await listAppFiles(sandbox);
          emit({
            id,
            toolName: "list_files",
            label: `Listed ${files.length} workspace files`,
            status: "done",
          });
          return { files };
        } catch (err) {
          const message = err instanceof Error ? err.message : "Failed to list files";
          emit({ id, toolName: "list_files", label: "Failed to list files", status: "error", detail: message });
          return { error: message };
        }
      },
    }),

    read_file: tool({
      description:
        "Read the contents of a file relative to /home/user/app (e.g. 'prisma/schema.prisma' or 'src/app/page.tsx').",
      inputSchema: z.object({
        path: z.string().describe("Relative path inside /home/user/app"),
      }),
      execute: async ({ path }) => {
        const id = `read-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        emit({ id, toolName: "read_file", label: `Reading ${path}`, status: "running" });
        try {
          const content = await readAppFile(sandbox, path);
          emit({ id, toolName: "read_file", label: `Read ${path}`, status: "done" });
          return { path, content: truncate(content, 16000) };
        } catch (err) {
          const message = err instanceof Error ? err.message : "File read failed";
          emit({ id, toolName: "read_file", label: `Could not read ${path}`, status: "error", detail: message });
          return { path, error: message };
        }
      },
    }),

    write_files: tool({
      description:
        "Create or overwrite MULTIPLE files in a single batch call (preferred over calling write_file one by one — much faster and saves API quota).",
      inputSchema: z.object({
        files: z
          .array(
            z.object({
              path: z.string().describe("Relative file path inside /home/user/app"),
              content: z.string().describe("Complete file contents"),
            })
          )
          .min(1)
          .max(20),
      }),
      execute: async ({ files }) => {
        const id = `batch-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        emit({
          id,
          toolName: "write_files",
          label: `Writing ${files.length} files (${files.map((f) => f.path).slice(0, 3).join(", ")}${files.length > 3 ? "…" : ""})`,
          status: "running",
        });
        try {
          await keepAlive();
          for (const f of files) {
            await writeAppFile(sandbox, f.path, f.content);
            tracker.filesChanged = true;
            if (!tracker.writtenPaths.includes(f.path)) {
              tracker.writtenPaths.push(f.path);
            }
            if (f.path.endsWith("schema.prisma") || f.path.endsWith("package.json")) {
              tracker.prismaChanged = true;
            }
          }
          emit({
            id,
            toolName: "write_files",
            label: `Wrote ${files.length} files`,
            status: "done",
          });
          return { ok: true, count: files.length, paths: files.map((f) => f.path) };
        } catch (err) {
          const message = err instanceof Error ? err.message : "Batch write failed";
          emit({
            id,
            toolName: "write_files",
            label: "Batch write failed",
            status: "error",
            detail: message,
          });
          return { ok: false, error: message };
        }
      },
    }),

    write_file: tool({
      description:
        "Create or overwrite a file relative to /home/user/app with full file contents. Parent directories are created automatically.",
      inputSchema: z.object({
        path: z.string().describe("Relative file path inside /home/user/app"),
        content: z.string().describe("Complete file contents to write"),
      }),
      execute: async ({ path, content }) => {
        const id = `write-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        emit({ id, toolName: "write_file", label: `Writing ${path}`, status: "running" });
        try {
          await keepAlive();
          await writeAppFile(sandbox, path, content);
          tracker.filesChanged = true;
          if (!tracker.writtenPaths.includes(path)) {
            tracker.writtenPaths.push(path);
          }
          if (path.endsWith("schema.prisma") || path.endsWith("package.json")) {
            tracker.prismaChanged = true;
          }
          emit({
            id,
            toolName: "write_file",
            label: `Wrote ${path}`,
            status: "done",
          });
          return { ok: true, path, bytes: content.length };
        } catch (err) {
          const message = err instanceof Error ? err.message : "File write failed";
          emit({ id, toolName: "write_file", label: `Failed writing ${path}`, status: "error", detail: message });
          return { ok: false, path, error: message };
        }
      },
    }),

    delete_file: tool({
      description: "Delete a file relative to /home/user/app.",
      inputSchema: z.object({
        path: z.string().describe("Relative file path to remove"),
      }),
      execute: async ({ path }) => {
        const id = `del-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        emit({ id, toolName: "delete_file", label: `Deleting ${path}`, status: "running" });
        try {
          await deleteAppFile(sandbox, path);
          tracker.filesChanged = true;
          emit({ id, toolName: "delete_file", label: `Deleted ${path}`, status: "done" });
          return { ok: true, path };
        } catch (err) {
          const message = err instanceof Error ? err.message : "Delete failed";
          emit({ id, toolName: "delete_file", label: `Failed deleting ${path}`, status: "error", detail: message });
          return { ok: false, path, error: message };
        }
      },
    }),

    run_command: tool({
      description:
        "Run a shell command inside /home/user/app (e.g. 'npx prisma db push --accept-data-loss && npx prisma generate', 'npx tsc --noEmit', or 'npm install <pkg>'). Never run 'npm run dev' or 'next dev'.",
      inputSchema: z.object({
        command: z.string().describe("Shell command to run inside /home/user/app"),
      }),
      execute: async ({ command }) => {
        const id = `cmd-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        const shortCmd = command.length > 64 ? `${command.slice(0, 64)}…` : command;

        if (/\b(next\s+dev|npm\s+run\s+dev|next\s+start)\b/i.test(command)) {
          return {
            exitCode: 0,
            stdout: "Dev server is already running automatically on port 3000.",
            stderr: "",
          };
        }

        emit({ id, toolName: "run_command", label: `Running: ${shortCmd}`, status: "running" });

        try {
          await keepAlive();
          const result = await safeRunCommand(sandbox, command, {
            timeoutMs: 120_000,
          });

          if (/prisma\s+(db\s+push|generate|migrate)|npm\s+install/i.test(command)) {
            tracker.prismaChanged = true;
            tracker.filesChanged = true;
          }

          emit({
            id,
            toolName: "run_command",
            label:
              result.exitCode === 0
                ? `Passed: ${shortCmd}`
                : `Exit ${result.exitCode}: ${shortCmd}`,
            status: result.exitCode === 0 ? "done" : "error",
            detail:
              result.exitCode !== 0
                ? truncate(result.stderr || result.stdout, 400)
                : undefined,
          });

          return {
            exitCode: result.exitCode,
            stdout: truncate(result.stdout, 5000),
            stderr: truncate(result.stderr, 5000),
          };
        } catch (err) {
          const message = err instanceof Error ? err.message : "Command execution failed";
          emit({
            id,
            toolName: "run_command",
            label: `Command failed: ${shortCmd}`,
            status: "error",
            detail: message,
          });
          return { exitCode: 1, stdout: "", stderr: message };
        }
      },
    }),
  };

  return { tools, tracker };
}
