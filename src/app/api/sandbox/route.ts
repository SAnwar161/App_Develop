import { NextResponse } from "next/server";
import { z } from "zod";
import {
  commitCheckpoint,
  connectExistingSandbox,
  deleteSandboxDatabaseRow,
  detectSandboxRuntimeError,
  getGitHistory,
  getOrCreateSandbox,
  inspectSandboxDatabase,
  isE2BConfigured,
  listAppFiles,
  readAppFile,
  readDevLogs,
  resetSandboxDatabase,
  rollbackToCommit,
  safeRunCommand,
  startOrRestartDevServer,
  writeAppFile,
} from "@/lib/sandbox/e2b";
import { saveProjectSnapshot } from "@/lib/sandbox/snapshot";
import {
  APPFORGE_BRIDGE_SCRIPT_CONTENT,
  APPFORGE_BRIDGE_SCRIPT_PATH,
} from "@/lib/sandbox/starter-template";
import { getProjectEnvMap, syncEnvVarsToSandbox } from "@/lib/env/project-env";
import {
  requireAuthenticatedUser,
  UUID_REGEX,
  verifyProjectAndSandboxOwnership,
} from "@/lib/auth/api-guard";

export const maxDuration = 300;

const sandboxActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("boot"),
    projectId: z.string().min(1),
    sandboxId: z.string().nullable().optional(),
    snapshotKey: z.string().nullable().optional(),
  }),
  z.object({
    action: z.literal("files"),
    sandboxId: z.string().min(1),
  }),
  z.object({
    action: z.literal("read"),
    sandboxId: z.string().min(1),
    path: z.string().min(1),
  }),
  z.object({
    action: z.literal("write"),
    projectId: z.string().min(1),
    sandboxId: z.string().min(1),
    path: z.string().min(1),
    content: z.string(),
  }),
  z.object({
    action: z.literal("history"),
    sandboxId: z.string().min(1),
  }),
  z.object({
    action: z.literal("undo"),
    projectId: z.string().min(1),
    sandboxId: z.string().min(1),
    commitHash: z.string().optional(),
  }),
  z.object({
    action: z.literal("snapshot"),
    projectId: z.string().min(1),
    sandboxId: z.string().min(1),
  }),
  z.object({
    action: z.literal("logs"),
    sandboxId: z.string().min(1),
  }),
  z.object({
    action: z.literal("health"),
    sandboxId: z.string().min(1),
  }),
  z.object({
    action: z.literal("db"),
    sandboxId: z.string().min(1),
  }),
  z.object({
    action: z.literal("db-delete"),
    sandboxId: z.string().min(1),
    table: z.string().min(1),
    id: z.string().min(1),
  }),
  z.object({
    action: z.literal("db-reset"),
    sandboxId: z.string().min(1),
  }),
  z.object({
    action: z.literal("restart"),
    sandboxId: z.string().min(1),
  }),
  z.object({
    action: z.literal("sync-bridge"),
    sandboxId: z.string().min(1),
  }),
]);

export async function POST(request: Request) {
  const auth = await requireAuthenticatedUser(
    "Please sign in to boot or interact with cloud sandboxes."
  );
  if (!auth.ok) return auth.response;

  if (!isE2BConfigured()) {
    return NextResponse.json(
      { error: "E2B_API_KEY is not configured in .env.local." },
      { status: 400 }
    );
  }

  try {
    const body = await request.json();
    const parsed = sandboxActionSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid sandbox request payload." },
        { status: 400 }
      );
    }

    const input = parsed.data;
    const { supabase, userId, isAdmin } = auth;

    if (input.action === "boot") {
      const ownership = await verifyProjectAndSandboxOwnership({
        supabase,
        userId,
        isAdmin,
        projectId: input.projectId,
        sandboxId: input.sandboxId,
        allowUnlinkedSandbox: true,
      });
      if (!ownership.ok) return ownership.response;

      let resolvedSnapshotKey =
        input.snapshotKey ?? ownership.project?.snapshot_key ?? null;
      const isUuid = UUID_REGEX.test(input.projectId);

      // Never allow a client to attach to someone else's sandboxId during boot
      const safeSandboxId =
        !supabase || isAdmin
          ? input.sandboxId
          : ownership.project?.sandbox_id ?? null;

      if (supabase && userId && isUuid && !resolvedSnapshotKey) {
        const { data: proj } = await supabase
          .from("projects")
          .select("snapshot_key")
          .eq("id", input.projectId)
          .eq("user_id", userId)
          .single();
        if (proj?.snapshot_key) {
          resolvedSnapshotKey = proj.snapshot_key;
        }
      }

      const session = await getOrCreateSandbox(
        input.projectId,
        safeSandboxId,
        resolvedSnapshotKey
      );

      // Ensure latest preview bridge (error capture + visual click-to-edit picker) is present
      try {
        await writeAppFile(
          session.sandbox,
          APPFORGE_BRIDGE_SCRIPT_PATH,
          APPFORGE_BRIDGE_SCRIPT_CONTENT
        );
      } catch {
        // Non-fatal
      }

      // Sync built-in AI proxy credentials + any saved per-app env vars into the booted sandbox
      try {
        const envMap = await getProjectEnvMap(input.projectId);
        const reqOrigin = new URL(request.url).origin;
        await syncEnvVarsToSandbox(session.sandbox, envMap, {
          restartServer: Object.keys(envMap).length > 0,
          projectId: input.projectId,
          origin: reqOrigin,
        });
      } catch (envErr) {
        console.warn("Non-fatal env sync on boot failed:", envErr);
      }

      if (supabase && userId && isUuid) {
        await supabase
          .from("projects")
          .update({
            sandbox_id: session.sandboxId,
            preview_url: session.previewUrl,
            status: "ready",
            updated_at: new Date().toISOString(),
          })
          .eq("id", input.projectId)
          .eq("user_id", userId);
      }

      const [files, logs, history] = await Promise.all([
        listAppFiles(session.sandbox),
        readDevLogs(session.sandbox),
        getGitHistory(session.sandbox),
      ]);

      return NextResponse.json({
        sandboxId: session.sandboxId,
        previewUrl: session.previewUrl,
        restoredFromSnapshot: Boolean(session.restoredFromSnapshot),
        files,
        logs,
        history,
      });
    }

    const ownership = await verifyProjectAndSandboxOwnership({
      supabase,
      userId,
      isAdmin,
      projectId: "projectId" in input ? input.projectId : null,
      sandboxId: input.sandboxId,
    });
    if (!ownership.ok) return ownership.response;

    const session = await connectExistingSandbox(input.sandboxId);
    if (!session) {
      return NextResponse.json(
        {
          error:
            "Sandbox expired or unreachable. Click Retry Sandbox Boot to restore from snapshot.",
        },
        { status: 404 }
      );
    }

    if (input.action === "files") {
      const files = await listAppFiles(session.sandbox);
      return NextResponse.json({ files });
    }

    if (input.action === "read") {
      const content = await readAppFile(session.sandbox, input.path);
      return NextResponse.json({ path: input.path, content });
    }

    if (input.action === "write") {
      await writeAppFile(session.sandbox, input.path, input.content);

      if (input.path.endsWith("schema.prisma")) {
        await safeRunCommand(
          session.sandbox,
          "npx prisma db push --accept-data-loss && npx prisma generate",
          { timeoutMs: 60_000 }
        );
        await startOrRestartDevServer(session.sandbox);
      }

      const commitHash = await commitCheckpoint(
        session.sandbox,
        `edit ${input.path}`
      );
      const history = await getGitHistory(session.sandbox);

      let snapshotSaved = false;
      if (UUID_REGEX.test(input.projectId) && userId) {
        const snap = await saveProjectSnapshot(
          session.sandbox,
          userId,
          input.projectId
        );
        snapshotSaved = Boolean(snap);
      }

      return NextResponse.json({
        ok: true,
        path: input.path,
        commitHash,
        history,
        snapshotSaved,
      });
    }

    if (input.action === "history") {
      const history = await getGitHistory(session.sandbox);
      return NextResponse.json({ history });
    }

    if (input.action === "undo") {
      const result = await rollbackToCommit(session.sandbox, input.commitHash);
      if (!result.ok) {
        return NextResponse.json(
          { error: result.error || "Rollback failed." },
          { status: 400 }
        );
      }

      const [files, history, logs] = await Promise.all([
        listAppFiles(session.sandbox),
        getGitHistory(session.sandbox),
        readDevLogs(session.sandbox),
      ]);

      let snapshotSaved = false;
      if (UUID_REGEX.test(input.projectId) && userId) {
        const snap = await saveProjectSnapshot(
          session.sandbox,
          userId,
          input.projectId
        );
        snapshotSaved = Boolean(snap);
      }

      return NextResponse.json({
        ok: true,
        commitHash: result.commitHash,
        files,
        history,
        logs,
        previewUrl: session.previewUrl,
        snapshotSaved,
      });
    }

    if (input.action === "snapshot") {
      if (!UUID_REGEX.test(input.projectId)) {
        return NextResponse.json(
          {
            error:
              "Sign in with Supabase so your project has a cloud ID to save snapshots.",
          },
          { status: 400 }
        );
      }
      if (!userId) {
        return NextResponse.json(
          { error: "Sign in to save snapshots to Supabase Storage." },
          { status: 401 }
        );
      }
      const saved = await saveProjectSnapshot(
        session.sandbox,
        userId,
        input.projectId
      );
      if (!saved) {
        return NextResponse.json(
          { error: "Failed to upload snapshot to Supabase Storage." },
          { status: 500 }
        );
      }
      return NextResponse.json({ ok: true, ...saved });
    }

    if (input.action === "logs") {
      const logs = await readDevLogs(session.sandbox);
      return NextResponse.json({ logs });
    }

    if (input.action === "health") {
      const health = await detectSandboxRuntimeError(session.sandbox);
      return NextResponse.json({
        ok: !health.runtimeError,
        httpStatus: health.httpStatus,
        runtimeError: health.runtimeError,
        logs: health.logs,
      });
    }

    if (input.action === "db") {
      const db = await inspectSandboxDatabase(session.sandbox);
      return NextResponse.json(db);
    }

    if (input.action === "db-delete") {
      const result = await deleteSandboxDatabaseRow(
        session.sandbox,
        input.table,
        input.id
      );
      if (!result.ok) {
        return NextResponse.json(
          { error: result.error || "Could not delete row." },
          { status: 400 }
        );
      }
      const db = await inspectSandboxDatabase(session.sandbox);
      return NextResponse.json({ ok: true, ...db });
    }

    if (input.action === "db-reset") {
      const result = await resetSandboxDatabase(session.sandbox);
      if (!result.ok) {
        return NextResponse.json(
          { error: result.error || "Could not reset database." },
          { status: 400 }
        );
      }
      const db = await inspectSandboxDatabase(session.sandbox);
      return NextResponse.json({
        ok: true,
        clearedTables: result.clearedTables,
        ...db,
      });
    }

    if (input.action === "restart") {
      const ready = await startOrRestartDevServer(session.sandbox);
      const logs = await readDevLogs(session.sandbox);
      return NextResponse.json({
        ready,
        previewUrl: session.previewUrl,
        logs,
      });
    }

    if (input.action === "sync-bridge") {
      await writeAppFile(
        session.sandbox,
        APPFORGE_BRIDGE_SCRIPT_PATH,
        APPFORGE_BRIDGE_SCRIPT_CONTENT
      );
      let layoutUpdated = false;
      try {
        const layout = await readAppFile(session.sandbox, "src/app/layout.tsx");
        if (!layout.includes("__appforge-bridge.js") && layout.includes("</body>")) {
          const nextLayout = layout.replace(
            "</body>",
            '        <script src="/__appforge-bridge.js" async />\n      </body>'
          );
          await writeAppFile(session.sandbox, "src/app/layout.tsx", nextLayout);
          layoutUpdated = true;
        }
      } catch {
        // Non-fatal if custom layout path
      }
      return NextResponse.json({ ok: true, layoutUpdated });
    }

    return NextResponse.json({ error: "Unsupported action" }, { status: 400 });
  } catch (error) {
    console.error("Sandbox API error:", error);
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Failed to communicate with E2B sandbox.",
      },
      { status: 500 }
    );
  }
}
