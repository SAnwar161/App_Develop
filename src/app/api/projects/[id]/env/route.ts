import { NextResponse } from "next/server";
import { z } from "zod";
import {
  detectEnvKeysInSandbox,
  encryptEnvValue,
  ENV_KEY_REGEX,
  getProjectEnvMap,
  loadProjectEncryptedEnvVars,
  normalizeEnvKey,
  RESERVED_ENV_KEYS,
  saveProjectEncryptedEnvVars,
  syncEnvVarsToSandbox,
  toMaskedEnvVars,
} from "@/lib/env/project-env";
import { connectExistingSandbox, isE2BConfigured } from "@/lib/sandbox/e2b";

interface RouteContext {
  params: Promise<{ id: string }>;
}

const upsertEnvSchema = z.object({
  sandboxId: z.string().nullable().optional(),
  entries: z
    .array(
      z.object({
        key: z.string().min(1).max(80),
        value: z.string().max(4000),
      })
    )
    .min(1)
    .max(50),
});

const deleteEnvSchema = z.object({
  sandboxId: z.string().nullable().optional(),
  key: z.string().min(1).max(80),
});

export async function GET(request: Request, context: RouteContext) {
  try {
    const { id: projectId } = await context.params;
    const { searchParams } = new URL(request.url);
    const sandboxId = searchParams.get("sandboxId")?.trim() || null;

    const stored = await loadProjectEncryptedEnvVars(projectId);
    let detectedKeys: string[] = [];

    if (sandboxId && isE2BConfigured()) {
      const session = await connectExistingSandbox(sandboxId);
      if (session) {
        detectedKeys = await detectEnvKeysInSandbox(session.sandbox);
      }
    }

    return NextResponse.json({
      vars: toMaskedEnvVars(stored),
      detectedKeys,
    });
  } catch (error) {
    console.error("Project env GET error:", error);
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Failed to load environment variables.",
      },
      { status: 500 }
    );
  }
}

export async function POST(request: Request, context: RouteContext) {
  try {
    const { id: projectId } = await context.params;
    const body = await request.json();
    const parsed = upsertEnvSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: "Provide at least one valid KEY and value." },
        { status: 400 }
      );
    }

    const existing = await loadProjectEncryptedEnvVars(projectId);
    const byKey = new Map(existing.map((item) => [item.key, item]));
    const now = new Date().toISOString();
    const skippedReserved: string[] = [];

    for (const entry of parsed.data.entries) {
      const key = normalizeEnvKey(entry.key);
      if (!ENV_KEY_REGEX.test(key)) {
        return NextResponse.json(
          {
            error: `Invalid variable name "${entry.key}". Use uppercase letters, numbers, and underscores starting with a letter.`,
          },
          { status: 400 }
        );
      }
      if (RESERVED_ENV_KEYS.has(key)) {
        skippedReserved.push(key);
        continue;
      }

      byKey.set(key, {
        key,
        encryptedValue: encryptEnvValue(entry.value),
        updatedAt: now,
      });
    }

    const updatedList = Array.from(byKey.values()).sort((a, b) =>
      a.key.localeCompare(b.key)
    );

    const saved = await saveProjectEncryptedEnvVars(projectId, updatedList);
    if (!saved.ok) {
      return NextResponse.json({ error: saved.error }, { status: 400 });
    }

    let syncedToSandbox = false;
    let restartedServer = false;

    if (parsed.data.sandboxId && isE2BConfigured()) {
      const session = await connectExistingSandbox(parsed.data.sandboxId);
      if (session) {
        const envMap = await getProjectEnvMap(projectId);
        const syncRes = await syncEnvVarsToSandbox(session.sandbox, envMap, {
          restartServer: true,
          projectId,
          origin: new URL(request.url).origin,
        });
        syncedToSandbox = true;
        restartedServer = syncRes.restarted;
      }
    }

    return NextResponse.json({
      ok: true,
      vars: toMaskedEnvVars(updatedList),
      syncedToSandbox,
      restartedServer,
      skippedReserved,
    });
  } catch (error) {
    console.error("Project env POST error:", error);
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Failed to save environment variables.",
      },
      { status: 500 }
    );
  }
}

export async function DELETE(request: Request, context: RouteContext) {
  try {
    const { id: projectId } = await context.params;
    const body = await request.json();
    const parsed = deleteEnvSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: "Missing variable key to delete." },
        { status: 400 }
      );
    }

    const targetKey = normalizeEnvKey(parsed.data.key);
    const existing = await loadProjectEncryptedEnvVars(projectId);
    const updatedList = existing.filter((item) => item.key !== targetKey);

    const saved = await saveProjectEncryptedEnvVars(projectId, updatedList);
    if (!saved.ok) {
      return NextResponse.json({ error: saved.error }, { status: 400 });
    }

    let syncedToSandbox = false;
    if (parsed.data.sandboxId && isE2BConfigured()) {
      const session = await connectExistingSandbox(parsed.data.sandboxId);
      if (session) {
        const envMap = await getProjectEnvMap(projectId);
        await syncEnvVarsToSandbox(session.sandbox, envMap, {
          restartServer: true,
          projectId,
          origin: new URL(request.url).origin,
        });
        syncedToSandbox = true;
      }
    }

    return NextResponse.json({
      ok: true,
      vars: toMaskedEnvVars(updatedList),
      syncedToSandbox,
    });
  } catch (error) {
    console.error("Project env DELETE error:", error);
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Failed to delete environment variable.",
      },
      { status: 500 }
    );
  }
}
