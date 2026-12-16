import type { Sandbox } from "e2b";
import { APP_DIR, safeRunCommand, startOrRestartDevServer } from "./e2b";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";

const SNAPSHOT_BUCKET = "project-snapshots";
const SNAPSHOT_TMP_ARCHIVE = "/tmp/appforge-snapshot.tar.gz";

/**
 * Archives /home/user/app (including .git and prisma/dev.db, excluding node_modules & .next)
 * and uploads it to the private Supabase Storage bucket `project-snapshots`.
 */
export async function saveProjectSnapshot(
  sandbox: Sandbox,
  userId: string,
  projectId: string
): Promise<{ snapshotKey: string; bytes: number } | null> {
  const admin = createAdminSupabaseClient();
  if (!admin) return null;

  const tarCmd = `tar -czf ${SNAPSHOT_TMP_ARCHIVE} --exclude='./node_modules' --exclude='./.next' --exclude='./prisma/dev.db-journal' -C ${APP_DIR} . && base64 -w 0 ${SNAPSHOT_TMP_ARCHIVE}`;
  const res = await safeRunCommand(sandbox, tarCmd, {
    cwd: "/home/user",
    timeoutMs: 45_000,
  });

  if (res.exitCode !== 0 || !res.stdout.trim()) {
    console.error("Snapshot tar failed:", res.stderr);
    return null;
  }

  const archiveBuffer = Buffer.from(res.stdout.trim(), "base64");
  const snapshotKey = `${userId}/${projectId}/latest.tar.gz`;

  const { error } = await admin.storage
    .from(SNAPSHOT_BUCKET)
    .upload(snapshotKey, archiveBuffer, {
      contentType: "application/gzip",
      upsert: true,
    });

  if (error) {
    console.error("Supabase Storage snapshot upload failed:", error.message);
    return null;
  }

  await admin
    .from("projects")
    .update({
      snapshot_key: snapshotKey,
      updated_at: new Date().toISOString(),
    })
    .eq("id", projectId)
    .eq("user_id", userId);

  return { snapshotKey, bytes: archiveBuffer.length };
}

/**
 * Downloads a saved tarball from Supabase Storage and extracts it into /home/user/app,
 * preserving node_modules while restoring code, .git history, and SQLite DB.
 */
export async function restoreProjectSnapshot(
  sandbox: Sandbox,
  snapshotKey: string
): Promise<boolean> {
  const admin = createAdminSupabaseClient();
  if (!admin || !snapshotKey) return false;

  const { data, error } = await admin.storage
    .from(SNAPSHOT_BUCKET)
    .download(snapshotKey);

  if (error || !data) {
    console.error("Snapshot download failed:", error?.message);
    return false;
  }

  const arrayBuffer = await data.arrayBuffer();
  await sandbox.files.write(SNAPSHOT_TMP_ARCHIVE, arrayBuffer);

  // Extract snapshot over /home/user/app, clean starter src/app if snapshot uses root app/ or static index.html,
  // install any missing packages from package.json, and sync Prisma if prisma/schema.prisma exists.
  const restoreCmd = `
LIST=$(tar -tzf ${SNAPSHOT_TMP_ARCHIVE} 2>/dev/null || true)
if echo "$LIST" | grep -qE '^(\\./)?app/page\\.(tsx|jsx|ts|js)$' && ! echo "$LIST" | grep -qE '^(\\./)?src/app/page\\.(tsx|jsx|ts|js)$'; then
  rm -rf ${APP_DIR}/src/app
fi
if echo "$LIST" | grep -qE '^(\\./)?index\\.html$' && ! echo "$LIST" | grep -qE '^(\\./)?src/app/page\\.(tsx|jsx|ts|js)$'; then
  rm -rf ${APP_DIR}/src/app ${APP_DIR}/package.json
fi
tar -xzf ${SNAPSHOT_TMP_ARCHIVE} -C ${APP_DIR} && rm -f ${SNAPSHOT_TMP_ARCHIVE} && cd ${APP_DIR}
if [ -f package.json ]; then
  node -e '
    const fs = require("fs");
    const pkg = JSON.parse(fs.readFileSync("package.json", "utf8"));
    const deps = Object.keys({ ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) });
    const missing = deps.filter((d) => !fs.existsSync("node_modules/" + d));
    if (missing.length > 0) process.exit(42);
  ' || npm install --no-audit --no-fund
fi
if [ -f prisma/schema.prisma ]; then
  npx prisma generate && npx prisma db push --accept-data-loss
fi
`.trim();

  const extract = await safeRunCommand(sandbox, restoreCmd, {
    cwd: "/home/user",
    timeoutMs: 150_000,
  });

  if (extract.exitCode !== 0) {
    console.error("Snapshot restore failed:", extract.stderr || extract.stdout);
    return false;
  }

  await startOrRestartDevServer(sandbox);
  return true;
}

export async function deleteProjectSnapshot(
  snapshotKey: string | null | undefined
): Promise<void> {
  if (!snapshotKey) return;
  const admin = createAdminSupabaseClient();
  if (!admin) return;
  try {
    await admin.storage.from(SNAPSHOT_BUCKET).remove([snapshotKey]);
  } catch {
    // Best-effort cleanup
  }
}

export async function copyProjectSnapshot(
  sourceSnapshotKey: string | null | undefined,
  destUserId: string,
  destProjectId: string
): Promise<string | null> {
  if (!sourceSnapshotKey) return null;
  const admin = createAdminSupabaseClient();
  if (!admin) return null;

  const destKey = `${destUserId}/${destProjectId}/latest.tar.gz`;
  try {
    const { error: copyErr } = await admin.storage
      .from(SNAPSHOT_BUCKET)
      .copy(sourceSnapshotKey, destKey);
    if (!copyErr) {
      return destKey;
    }

    // Fallback: download & re-upload if storage copy isn't enabled
    const { data, error: dlErr } = await admin.storage
      .from(SNAPSHOT_BUCKET)
      .download(sourceSnapshotKey);
    if (dlErr || !data) return null;

    const buf = Buffer.from(await data.arrayBuffer());
    const { error: upErr } = await admin.storage
      .from(SNAPSHOT_BUCKET)
      .upload(destKey, buf, {
        contentType: "application/gzip",
        upsert: true,
      });
    if (upErr) return null;
    return destKey;
  } catch {
    return null;
  }
}
