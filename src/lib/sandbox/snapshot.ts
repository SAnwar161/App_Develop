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

  // Clean out ALL starter source & manifest files (including starter package.json, preserving node_modules & .git)
  // so stale Next.js starter files can NEVER shadow an uploaded Next.js, Vite, static HTML, or subfolder app.
  const restoreCmd = `
set -e
rm -rf ${APP_DIR}/src ${APP_DIR}/app ${APP_DIR}/pages ${APP_DIR}/public ${APP_DIR}/prisma ${APP_DIR}/.next ${APP_DIR}/package.json ${APP_DIR}/package-lock.json ${APP_DIR}/index.html ${APP_DIR}/next.config.* ${APP_DIR}/tailwind.config.* ${APP_DIR}/postcss.config.* ${APP_DIR}/tsconfig.json
tar -xzf ${SNAPSHOT_TMP_ARCHIVE} -C ${APP_DIR}
rm -f ${SNAPSHOT_TMP_ARCHIVE}
cd ${APP_DIR}

# If the archive had an extra wrapper directory (no package.json/index.html at root, nested app inside subdir), unwrap it
if [ ! -f package.json ] && [ ! -f index.html ]; then
  SUB=$(find . -maxdepth 3 \\( -name package.json -o -name index.html \\) -not -path './node_modules/*' | head -n 1 || true)
  if [ -n "$SUB" ]; then
    SUBDIR=$(dirname "$SUB")
    if [ "$SUBDIR" != "." ]; then
      cp -a "$SUBDIR/." . && rm -rf "$SUBDIR"
    fi
  fi
fi

# If it's a static HTML app with a differently named .html entry (e.g. app.html / home.html) and no index.html, link index.html
if [ ! -f package.json ] && [ ! -f index.html ] && [ ! -f public/index.html ]; then
  FIRST_HTML=$(find . -maxdepth 2 -name '*.html' -not -path './node_modules/*' | head -n 1 || true)
  if [ -n "$FIRST_HTML" ]; then
    cp "$FIRST_HTML" index.html
  fi
fi

if [ -f package.json ]; then
  rm -f package-lock.json
  INSTALL_MODE=$(node -e '
    const fs = require("fs");
    const pkg = JSON.parse(fs.readFileSync("package.json", "utf8"));
    const deps = { ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) };
    const missing = Object.keys(deps).filter((d) => !fs.existsSync("node_modules/" + d));
    // Clean-reinstall if major Next.js or React version differs from prewarmed node_modules (Next 14 / React 18)
    let majorMismatch = false;
    for (const key of ["next", "react"]) {
      if (deps[key] && fs.existsSync("node_modules/" + key + "/package.json")) {
        const installedVer = JSON.parse(fs.readFileSync("node_modules/" + key + "/package.json", "utf8")).version || "";
        const wantedMajor = String(deps[key]).match(/(\\d+)/)?.[1];
        const installedMajor = installedVer.split(".")[0];
        if (wantedMajor && installedMajor && wantedMajor !== installedMajor) {
          majorMismatch = true;
        }
      }
    }
    if (majorMismatch) { console.log("clean"); }
    else if (missing.length > 0) { console.log("install"); }
    else { console.log("ok"); }
  ' 2>/dev/null || echo "install")

  if [ "$INSTALL_MODE" = "clean" ]; then
    rm -rf node_modules
    npm install --legacy-peer-deps --no-audit --no-fund || true
  elif [ "$INSTALL_MODE" = "install" ]; then
    npm install --legacy-peer-deps --no-audit --no-fund || true
  fi

  # For Vite 6+ apps, ensure *.e2b.app preview hosts are allowed
  if [ -f vite.config.ts ] || [ -f vite.config.js ] || [ -f vite.config.mjs ]; then
    node -e '
      const fs = require("fs");
      for (const f of ["vite.config.ts", "vite.config.js", "vite.config.mjs"]) {
        if (!fs.existsSync(f)) continue;
        let txt = fs.readFileSync(f, "utf8");
        if (!txt.includes("allowedHosts") && txt.includes("defineConfig(")) {
          txt = txt.replace(/server\s*:\s*\{/, "server: { allowedHosts: true, ");
          if (!txt.includes("allowedHosts")) {
            txt = txt.replace(/defineConfig\(\s*\{/, "defineConfig({ server: { allowedHosts: true }, ");
          }
          fs.writeFileSync(f, txt);
        }
      }
    ' || true
  fi
fi

if [ -f prisma/schema.prisma ]; then
  npx prisma generate || true
  if grep -qiE 'provider\\s*=\\s*"sqlite"' prisma/schema.prisma; then
    npx prisma db push --accept-data-loss || true
  fi
fi
`.trim();

  const extract = await safeRunCommand(sandbox, restoreCmd, {
    cwd: "/home/user",
    timeoutMs: 210_000,
  });

  if (extract.exitCode !== 0) {
    console.error("Snapshot restore failed:", extract.stderr || extract.stdout);
    return false;
  }

  return startOrRestartDevServer(sandbox);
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
