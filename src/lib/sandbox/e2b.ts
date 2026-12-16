import { CommandExitError, Sandbox } from "e2b";
import path from "node:path";
import { SANDBOX_STARTER_FILES } from "./starter-template";
import { restoreProjectSnapshot } from "./snapshot";

export const APP_DIR = "/home/user/app";
export const SANDBOX_TIMEOUT_MS = 30 * 60 * 1000; // 30 minutes (auto-renewed on every tool call)
const DEV_LOG_PATH = "/tmp/next-dev.log";

interface CachedSandboxMeta {
  sandboxId: string;
  previewUrl: string;
  bootstrapped: boolean;
}

const globalCache = globalThis as unknown as {
  __appForgeSandboxes?: Map<string, CachedSandboxMeta>;
  __appForgeBootLocks?: Map<string, Promise<SandboxSession>>;
};

function getSandboxCache() {
  if (!globalCache.__appForgeSandboxes) {
    globalCache.__appForgeSandboxes = new Map();
  }
  return globalCache.__appForgeSandboxes;
}

function getBootLocks() {
  if (!globalCache.__appForgeBootLocks) {
    globalCache.__appForgeBootLocks = new Map();
  }
  return globalCache.__appForgeBootLocks;
}

export interface SandboxSession {
  sandbox: Sandbox;
  sandboxId: string;
  previewUrl: string;
  restoredFromSnapshot?: boolean;
}

export interface CommandOutput {
  exitCode: number;
  stdout: string;
  stderr: string;
}

export interface GitCommitInfo {
  hash: string;
  message: string;
  relativeTime: string;
}

export interface SandboxDatabaseTable {
  name: string;
  columns: string[];
  rowCount: number;
  rows: Array<Record<string, unknown>>;
}

export interface SandboxRuntimeError {
  summary: string;
  details: string;
  httpStatus: number;
  fingerprint: string;
}

export function isE2BConfigured(): boolean {
  return Boolean(process.env.E2B_API_KEY);
}

function getApiKey(): string {
  const key = process.env.E2B_API_KEY;
  if (!key) {
    throw new Error("E2B_API_KEY is not configured in .env.local.");
  }
  return key;
}

/**
 * Ensures relative file paths stay safely inside /home/user/app
 */
export function resolveAppPath(relativePath: string): string {
  const cleaned = relativePath.replace(/\\/g, "/").replace(/^\/+/, "");
  const normalized = path.posix.normalize(cleaned);
  if (normalized.startsWith("..") || path.posix.isAbsolute(normalized)) {
    throw new Error(`Invalid path outside workspace: ${relativePath}`);
  }
  return normalized === "." ? APP_DIR : `${APP_DIR}/${normalized}`;
}

export async function safeRunCommand(
  sandbox: Sandbox,
  command: string,
  options?: { cwd?: string; timeoutMs?: number }
): Promise<CommandOutput> {
  try {
    const res = await sandbox.commands.run(command, {
      cwd: options?.cwd ?? APP_DIR,
      timeoutMs: options?.timeoutMs ?? 120_000,
      envs: {
        NEXT_TELEMETRY_DISABLED: "1",
      },
    });
    return {
      exitCode: res.exitCode,
      stdout: res.stdout ?? "",
      stderr: res.stderr ?? "",
    };
  } catch (err) {
    if (err instanceof CommandExitError) {
      return {
        exitCode: err.exitCode ?? 1,
        stdout: err.stdout ?? "",
        stderr: err.stderr ?? err.message,
      };
    }
    throw err;
  }
}

async function waitForPort3000(sandbox: Sandbox, maxSeconds = 35): Promise<boolean> {
  const check = await safeRunCommand(
    sandbox,
    `for i in $(seq 1 ${maxSeconds}); do
      code=$(curl -s --max-time 3 -o /dev/null -w "%{http_code}" http://127.0.0.1:3000/ 2>/dev/null || true)
      if [ -n "$code" ] && [ "$code" != "000" ]; then
        echo "READY:$code"
        exit 0
      fi
      sleep 1
    done
    echo "TIMEOUT"
    exit 1`,
    { cwd: "/home/user", timeoutMs: (maxSeconds + 15) * 1000 }
  );
  return check.stdout.includes("READY:");
}

export async function startOrRestartDevServer(sandbox: Sandbox): Promise<boolean> {
  await safeRunCommand(
    sandbox,
    `pkill -f "[n]ext dev" >/dev/null 2>&1 || true; pkill -f "[n]ext-server" >/dev/null 2>&1 || true; pkill -f "[v]ite" >/dev/null 2>&1 || true; pkill -f "react-scripts" >/dev/null 2>&1 || true; pkill -f "http.server 3000" >/dev/null 2>&1 || true`,
    { cwd: APP_DIR, timeoutMs: 15_000 }
  );

  // Auto-detect framework so Next.js, Vite, CRA, Expo, custom Node, and static HTML uploaded apps all preview cleanly
  const detectRes = await safeRunCommand(
    sandbox,
    `node -e '
      const fs = require("fs");
      const hasNextPages =
        fs.existsSync("src/app") ||
        fs.existsSync("app") ||
        fs.existsSync("src/pages") ||
        fs.existsSync("pages");
      if (fs.existsSync("package.json")) {
        try {
          const pkg = JSON.parse(fs.readFileSync("package.json", "utf8"));
          const deps = { ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) };
          if (deps.next && hasNextPages) { console.log("next"); process.exit(0); }
          if (deps.vite) { console.log("vite"); process.exit(0); }
          if (deps["react-scripts"]) { console.log("cra"); process.exit(0); }
          if (deps.expo) { console.log("expo"); process.exit(0); }
          if (pkg.scripts && pkg.scripts.dev) { console.log("npm-dev"); process.exit(0); }
          if (pkg.scripts && pkg.scripts.start) { console.log("npm-start"); process.exit(0); }
        } catch {}
      }
      if (fs.existsSync("index.html")) { console.log("static"); process.exit(0); }
      if (fs.existsSync("public/index.html")) { console.log("static-public"); process.exit(0); }
      if (fs.existsSync("dist/index.html")) { console.log("static-dist"); process.exit(0); }
      if (fs.existsSync("build/index.html")) { console.log("static-build"); process.exit(0); }
      console.log(hasNextPages ? "next" : "static");
    '`,
    { cwd: APP_DIR, timeoutMs: 10_000 }
  );

  const mode = detectRes.stdout.trim().split(/\r?\n/).pop() || "next";
  const startCmd =
    mode === "vite"
      ? `( [ -x ./node_modules/.bin/vite ] && ./node_modules/.bin/vite --host 0.0.0.0 --port 3000 || npx --yes vite --host 0.0.0.0 --port 3000 ) > ${DEV_LOG_PATH} 2>&1`
      : mode === "cra"
        ? `DANGEROUSLY_DISABLE_HOST_CHECK=true BROWSER=none HOST=0.0.0.0 PORT=3000 npx --yes react-scripts start > ${DEV_LOG_PATH} 2>&1`
        : mode === "expo"
          ? `npx --yes expo start --web --port 3000 > ${DEV_LOG_PATH} 2>&1`
          : mode === "npm-dev"
            ? `PORT=3000 HOST=0.0.0.0 npm run dev > ${DEV_LOG_PATH} 2>&1`
            : mode === "npm-start"
              ? `PORT=3000 HOST=0.0.0.0 npm start > ${DEV_LOG_PATH} 2>&1`
              : mode === "static"
                ? `python3 -m http.server 3000 --bind 0.0.0.0 > ${DEV_LOG_PATH} 2>&1`
                : mode === "static-public"
                  ? `python3 -m http.server 3000 --bind 0.0.0.0 --directory public > ${DEV_LOG_PATH} 2>&1`
                  : mode === "static-dist"
                    ? `python3 -m http.server 3000 --bind 0.0.0.0 --directory dist > ${DEV_LOG_PATH} 2>&1`
                    : mode === "static-build"
                      ? `python3 -m http.server 3000 --bind 0.0.0.0 --directory build > ${DEV_LOG_PATH} 2>&1`
                      : `( [ -x ./node_modules/.bin/next ] && ./node_modules/.bin/next dev -H 0.0.0.0 -p 3000 || npx --yes next dev -H 0.0.0.0 -p 3000 ) > ${DEV_LOG_PATH} 2>&1`;

  // Use E2B's native background process runner with timeoutMs: 0 so dev server never times out
  await sandbox.commands.run(startCmd, {
    cwd: APP_DIR,
    background: true,
    timeoutMs: 0,
    envs: {
      NEXT_TELEMETRY_DISABLED: "1",
      CI: "true",
      PORT: "3000",
      HOST: "0.0.0.0",
    },
  });

  return waitForPort3000(sandbox, 45);
}

async function ensureDevServerRunning(sandbox: Sandbox): Promise<boolean> {
  const probe = await safeRunCommand(
    sandbox,
    `curl -s --max-time 4 -o /dev/null -w "%{http_code}" http://127.0.0.1:3000/ 2>/dev/null || true`,
    { cwd: "/home/user", timeoutMs: 10_000 }
  );
  const code = probe.stdout.trim();
  if (/^[1-5]\d{2}$/.test(code)) {
    return true;
  }
  return startOrRestartDevServer(sandbox);
}

async function bootstrapStarterApp(sandbox: Sandbox): Promise<void> {
  const checkState = await safeRunCommand(
    sandbox,
    `if [ -f ${APP_DIR}/src/app/page.tsx ] && [ -d ${APP_DIR}/node_modules ]; then
      echo "READY"
    elif [ -d ${APP_DIR}/node_modules ]; then
      echo "PREWARMED"
    else
      echo "NEED_INIT"
    fi`,
    { cwd: "/home/user", timeoutMs: 15_000 }
  );

  const state = checkState.stdout.trim();

  if (state === "READY") {
    await ensureDevServerRunning(sandbox);
    return;
  }

  await safeRunCommand(sandbox, `mkdir -p ${APP_DIR}`, {
    cwd: "/home/user",
    timeoutMs: 15_000,
  });

  await sandbox.files.write(
    SANDBOX_STARTER_FILES.map((file) => ({
      path: resolveAppPath(file.path),
      data: file.content,
    }))
  );

  if (state === "NEED_INIT") {
    // Use Bun (native Zig binary, ~40MB RAM, ~5s install) to avoid Node/npm OOM on default 512MB E2B VMs.
    // Falls back to low-memory npm if Bun cannot be fetched.
    const installScript = `
set -e
export NODE_OPTIONS="--max-old-space-size=384"
BUN_BIN="/home/user/.bun/bin/bun"
if [ ! -x "$BUN_BIN" ]; then
  mkdir -p /home/user/.bun/bin
  if curl -fsSL "https://github.com/oven-sh/bun/releases/latest/download/bun-linux-x64.zip" -o /tmp/bun.zip; then
    python3 -c '
import zipfile, shutil, os
with zipfile.ZipFile("/tmp/bun.zip") as zf:
    for name in zf.namelist():
        if name.endswith("/bun"):
            with zf.open(name) as src, open("/home/user/.bun/bin/bun", "wb") as dst:
                shutil.copyfileobj(src, dst)
            os.chmod("/home/user/.bun/bin/bun", 0o755)
            break
'
    rm -f /tmp/bun.zip
  fi
fi

if [ -x "$BUN_BIN" ]; then
  "$BUN_BIN" install --no-progress
else
  npm install --no-audit --no-fund --maxsockets=1
fi

npx prisma generate && npx prisma db push
`.trim();

    const install = await safeRunCommand(sandbox, installScript, {
      cwd: APP_DIR,
      timeoutMs: 240_000,
    });

    if (install.exitCode !== 0) {
      throw new Error(
        `Sandbox bootstrap failed (exit ${install.exitCode}): ${install.stderr || install.stdout}`
      );
    }
  } else {
    await safeRunCommand(sandbox, `npx prisma generate && npx prisma db push`, {
      cwd: APP_DIR,
      timeoutMs: 60_000,
    });
  }

  await safeRunCommand(
    sandbox,
    `git init && git config user.email "agent@appforge.local" && git config user.name "AppForge Agent" && git add -A && (git diff --cached --quiet || git commit -m "init starter app")`,
    { cwd: APP_DIR, timeoutMs: 30_000 }
  );

  await startOrRestartDevServer(sandbox);
}

export async function connectExistingSandbox(
  sandboxId: string
): Promise<SandboxSession | null> {
  try {
    const sandbox = await Sandbox.connect(sandboxId, {
      apiKey: getApiKey(),
    });
    await sandbox.setTimeout(SANDBOX_TIMEOUT_MS);
    const previewUrl = `https://${sandbox.getHost(3000)}`;
    return { sandbox, sandboxId: sandbox.sandboxId, previewUrl };
  } catch {
    return null;
  }
}

export async function getOrCreateSandbox(
  projectId: string,
  requestedSandboxId?: string | null,
  snapshotKey?: string | null
): Promise<SandboxSession> {
  const locks = getBootLocks();
  const existingLock = locks.get(projectId);
  if (existingLock) {
    return existingLock;
  }

  const bootPromise = (async (): Promise<SandboxSession> => {
    const cache = getSandboxCache();
    const candidateId =
      requestedSandboxId || cache.get(projectId)?.sandboxId || null;

    const templateId = process.env.E2B_TEMPLATE_ID?.trim();

    if (candidateId) {
      const existing = await connectExistingSandbox(candidateId);
      // Skip older locked sandboxes OR old 512MB base sandboxes when a 2GB template is configured
      if (existing && !existing.sandbox.trafficAccessToken) {
        let ramOk = true;
        if (templateId) {
          const memCheck = await safeRunCommand(
            existing.sandbox,
            `free -m | awk '/^Mem:/ {print $2}'`,
            { cwd: "/home/user", timeoutMs: 8_000 }
          );
          const totalMb = parseInt(memCheck.stdout.trim(), 10);
          if (!Number.isNaN(totalMb) && totalMb < 1000) {
            ramOk = false;
          }
        }
        if (ramOk) {
          await bootstrapStarterApp(existing.sandbox);
          // Self-heal: if a snapshot exists but the sandbox is still showing the blank starter splash page, restore now!
          if (snapshotKey) {
            const starterCheck = await safeRunCommand(
              existing.sandbox,
              `grep -q "Your Full-Stack Sandbox Is Live" ${APP_DIR}/src/app/page.tsx 2>/dev/null && echo "STARTER" || echo "CUSTOM"`,
              { cwd: "/home/user", timeoutMs: 8_000 }
            );
            if (starterCheck.stdout.trim() === "STARTER") {
              await restoreProjectSnapshot(existing.sandbox, snapshotKey);
            }
          }
          cache.set(projectId, {
            sandboxId: existing.sandboxId,
            previewUrl: existing.previewUrl,
            bootstrapped: true,
          });
          return existing;
        }
      }
    }

    const createOpts = {
      apiKey: getApiKey(),
      timeoutMs: SANDBOX_TIMEOUT_MS,
      network: {
        allowPublicTraffic: true,
      },
    };
    const sandbox = templateId
      ? await Sandbox.create(templateId, createOpts)
      : await Sandbox.create(createOpts);

    await bootstrapStarterApp(sandbox);

    let restoredFromSnapshot = false;
    if (snapshotKey) {
      restoredFromSnapshot = await restoreProjectSnapshot(sandbox, snapshotKey);
    }

    const previewUrl = `https://${sandbox.getHost(3000)}`;

    cache.set(projectId, {
      sandboxId: sandbox.sandboxId,
      previewUrl,
      bootstrapped: true,
    });

    return {
      sandbox,
      sandboxId: sandbox.sandboxId,
      previewUrl,
      restoredFromSnapshot,
    };
  })();

  locks.set(projectId, bootPromise);
  try {
    return await bootPromise;
  } finally {
    locks.delete(projectId);
  }
}

export async function listAppFiles(sandbox: Sandbox): Promise<string[]> {
  const res = await safeRunCommand(
    sandbox,
    `find . -maxdepth 5 -type f \
      -not -path "./node_modules/*" \
      -not -path "./.next/*" \
      -not -path "./.git/*" \
      -not -name "package-lock.json" \
      -not -name "*.db" \
      -not -name "*.db-journal" \
      | sed 's|^\\./||' | sort`,
    { cwd: APP_DIR, timeoutMs: 15_000 }
  );

  if (res.exitCode !== 0) {
    return [];
  }

  return res.stdout
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

export async function readAppFile(
  sandbox: Sandbox,
  relativePath: string
): Promise<string> {
  const fullPath = resolveAppPath(relativePath);
  return sandbox.files.read(fullPath);
}

export async function writeAppFile(
  sandbox: Sandbox,
  relativePath: string,
  content: string
): Promise<void> {
  const fullPath = resolveAppPath(relativePath);
  const dir = path.posix.dirname(fullPath);
  await safeRunCommand(sandbox, `mkdir -p "${dir}"`, {
    cwd: APP_DIR,
    timeoutMs: 10_000,
  });
  await sandbox.files.write(fullPath, content);
}

export async function deleteAppFile(
  sandbox: Sandbox,
  relativePath: string
): Promise<void> {
  const fullPath = resolveAppPath(relativePath);
  await sandbox.files.remove(fullPath);
}

export async function readDevLogs(sandbox: Sandbox): Promise<string[]> {
  const res = await safeRunCommand(
    sandbox,
    `tail -n 80 ${DEV_LOG_PATH} 2>/dev/null || echo "[sandbox] No Next.js dev logs yet."`,
    { cwd: APP_DIR, timeoutMs: 10_000 }
  );
  return res.stdout
    .split(/\r?\n/)
    .filter((line) => line.length > 0);
}

const ANSI_REGEX = /\u001b\[[0-9;]*[a-zA-Z]/g;

const ERROR_LINE_PATTERNS = [
  /^\s*⨯\s+/,
  /\bUnhandled Runtime Error\b/i,
  /\bFailed to compile\b/i,
  /\bModule not found\b/i,
  /\bSyntaxError\b/,
  /\bReferenceError\b/,
  /\bTypeError:/,
  /\bPrismaClient(KnownRequest|Initialization|Validation|RustPanic)Error\b/,
  /\bInvalid `prisma\./,
  /\bApplication error: a (client|server)-side exception\b/i,
  /\bError:\s+\S+/,
  /\bGET \/.* 500\b/,
  /\bPOST \/.* 500\b/,
];

function stripAnsi(text: string): string {
  return text.replace(ANSI_REGEX, "");
}

/**
 * Probes http://127.0.0.1:3000 inside the sandbox and inspects /tmp/next-dev.log
 * for active Next.js compile, runtime, or Prisma errors while ignoring stale resolved errors.
 */
export async function detectSandboxRuntimeError(sandbox: Sandbox): Promise<{
  httpStatus: number;
  logs: string[];
  runtimeError: SandboxRuntimeError | null;
}> {
  const [probeRes, logRes] = await Promise.all([
    safeRunCommand(
      sandbox,
      `curl -s --max-time 8 -o /tmp/appforge-probe.html -w "%{http_code}" http://127.0.0.1:3000/ || echo "000"`,
      { cwd: "/home/user", timeoutMs: 12_000 }
    ),
    safeRunCommand(
      sandbox,
      `tail -n 120 ${DEV_LOG_PATH} 2>/dev/null || true`,
      { cwd: APP_DIR, timeoutMs: 10_000 }
    ),
  ]);

  const rawStatus = probeRes.stdout.trim();
  const httpStatus = /^\d{3}$/.test(rawStatus) ? Number(rawStatus) : 0;

  const logs = logRes.stdout
    .split(/\r?\n/)
    .map((line) => stripAnsi(line))
    .filter((line) => line.length > 0);

  // If the home page is returning HTTP 200, only inspect log lines AFTER the last clean "GET / 200"
  // so previously fixed errors do not linger as false positives.
  let recentLines = logs;
  if (httpStatus >= 200 && httpStatus < 400) {
    let lastCleanIdx = -1;
    for (let i = logs.length - 1; i >= 0; i--) {
      if (/\bGET \/\s+200\b/.test(logs[i]) || /✓\s*Ready in/i.test(logs[i])) {
        lastCleanIdx = i;
        break;
      }
    }
    if (lastCleanIdx >= 0) {
      recentLines = logs.slice(lastCleanIdx + 1);
    }
  }

  const firstErrorIdx = recentLines.findIndex((line) =>
    ERROR_LINE_PATTERNS.some((rx) => rx.test(line))
  );

  // Server unreachable or crashed
  if (httpStatus === 0) {
    const snippet = logs.slice(-25).join("\n").slice(0, 1800);
    const summary = "Next.js dev server is not responding on port 3000";
    return {
      httpStatus,
      logs: logs.slice(-80),
      runtimeError: {
        summary,
        details: snippet || "Port 3000 returned no response (server stopped or crashed).",
        httpStatus,
        fingerprint: `000:${summary}`,
      },
    };
  }

  // Server returned 5xx or active error lines found after the last clean load
  if (httpStatus >= 500 || firstErrorIdx !== -1) {
    const errorBlock =
      firstErrorIdx !== -1
        ? recentLines.slice(Math.max(0, firstErrorIdx - 1), firstErrorIdx + 35)
        : logs.slice(-30);

    const cleanDetails = errorBlock.join("\n").trim().slice(0, 1800);
    const primaryLine =
      (firstErrorIdx !== -1 ? recentLines[firstErrorIdx] : errorBlock[0]) ||
      `HTTP ${httpStatus} Internal Server Error`;
    const summary = primaryLine.replace(/^\s*⨯\s*/, "").trim().slice(0, 140);
    const fingerprint = `${httpStatus}:${summary.slice(0, 90)}`;

    return {
      httpStatus,
      logs: logs.slice(-80),
      runtimeError: {
        summary,
        details: cleanDetails || `Route "/" returned HTTP ${httpStatus}.`,
        httpStatus,
        fingerprint,
      },
    };
  }

  return {
    httpStatus,
    logs: logs.slice(-80),
    runtimeError: null,
  };
}

export async function commitCheckpoint(
  sandbox: Sandbox,
  message: string
): Promise<string | null> {
  const safeMsg = message.replace(/["`$\\]/g, "").slice(0, 72) || "agent update";
  const res = await safeRunCommand(
    sandbox,
    `git add -A && (git diff --cached --quiet || git commit -m "${safeMsg}") && git rev-parse --short HEAD`,
    { cwd: APP_DIR, timeoutMs: 15_000 }
  );
  const hash = res.stdout.trim().split(/\r?\n/).pop() ?? null;
  return hash || null;
}

export async function getGitHistory(
  sandbox: Sandbox,
  limit = 15
): Promise<GitCommitInfo[]> {
  const res = await safeRunCommand(
    sandbox,
    `git log -n ${limit} --pretty=format:"%h||%s||%cr" 2>/dev/null || true`,
    { cwd: APP_DIR, timeoutMs: 10_000 }
  );

  if (!res.stdout.trim()) return [];

  return res.stdout
    .trim()
    .split(/\r?\n/)
    .map((line) => {
      const [hash, message, relativeTime] = line.split("||");
      return {
        hash: (hash || "").trim(),
        message: (message || "checkpoint").trim(),
        relativeTime: (relativeTime || "").trim(),
      };
    })
    .filter((item) => Boolean(item.hash));
}

export async function rollbackToCommit(
  sandbox: Sandbox,
  targetHash?: string
): Promise<{ ok: boolean; commitHash: string | null; error?: string }> {
  const history = await getGitHistory(sandbox, 20);
  if (history.length < 2) {
    return {
      ok: false,
      commitHash: history[0]?.hash ?? null,
      error: "Nothing to undo yet — you are at the initial checkpoint.",
    };
  }

  const chosen = targetHash
    ? targetHash.replace(/[^a-f0-9]/gi, "")
    : history[1].hash;

  if (!chosen) {
    return { ok: false, commitHash: null, error: "Invalid commit hash." };
  }

  const reset = await safeRunCommand(
    sandbox,
    `git reset --hard ${chosen} && git clean -fd -e node_modules -e .next -e prisma/dev.db && npx prisma generate && npx prisma db push`,
    { cwd: APP_DIR, timeoutMs: 60_000 }
  );

  if (reset.exitCode !== 0) {
    return {
      ok: false,
      commitHash: null,
      error: reset.stderr || reset.stdout || "Git rollback failed.",
    };
  }

  await startOrRestartDevServer(sandbox);
  return { ok: true, commitHash: chosen };
}

export async function inspectSandboxDatabase(
  sandbox: Sandbox
): Promise<{ tables: SandboxDatabaseTable[]; dbPath: string }> {
  const pyScript = `
import os, json, sqlite3
candidates = ["${APP_DIR}/prisma/dev.db", "${APP_DIR}/dev.db"]
db_path = next((p for p in candidates if os.path.exists(p)), "")
if not db_path:
    print(json.dumps({"dbPath": "", "tables": []}))
    raise SystemExit(0)

conn = sqlite3.connect(db_path)
conn.row_factory = sqlite3.Row
cur = conn.cursor()
table_rows = cur.execute(
    "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name != '_prisma_migrations' ORDER BY name"
).fetchall()

tables = []
for tr in table_rows:
    tname = tr["name"]
    safe_t = tname.replace('"', '""')
    cols = [c[1] for c in cur.execute(f'PRAGMA table_info("{safe_t}")').fetchall()]
    total = cur.execute(f'SELECT COUNT(*) FROM "{safe_t}"').fetchone()[0]
    rows = [dict(r) for r in cur.execute(f'SELECT * FROM "{safe_t}" LIMIT 50').fetchall()]
    tables.append({"name": tname, "columns": cols, "rowCount": total, "rows": rows})

conn.close()
print(json.dumps({"dbPath": db_path, "tables": tables}, default=str))
`.trim();

  const res = await safeRunCommand(
    sandbox,
    `python3 - <<'PY'\n${pyScript}\nPY`,
    { cwd: "/home/user", timeoutMs: 20_000 }
  );

  if (res.exitCode !== 0 || !res.stdout.trim()) {
    return { tables: [], dbPath: "" };
  }

  try {
    return JSON.parse(res.stdout.trim()) as {
      tables: SandboxDatabaseTable[];
      dbPath: string;
    };
  } catch {
    return { tables: [], dbPath: "" };
  }
}

export async function deleteSandboxDatabaseRow(
  sandbox: Sandbox,
  tableName: string,
  rowId: string
): Promise<{ ok: boolean; error?: string }> {
  const payloadB64 = Buffer.from(
    JSON.stringify({ tableName, rowId }),
    "utf8"
  ).toString("base64");

  const pyScript = `
import os, json, base64, sqlite3
args = json.loads(base64.b64decode("${payloadB64}").decode("utf-8"))
tname = args["tableName"]
rid = args["rowId"]
candidates = ["${APP_DIR}/prisma/dev.db", "${APP_DIR}/dev.db"]
db_path = next((p for p in candidates if os.path.exists(p)), "")
if not db_path:
    print(json.dumps({"ok": False, "error": "Database file not found"}))
    raise SystemExit(0)

conn = sqlite3.connect(db_path)
cur = conn.cursor()
valid = {r[0] for r in cur.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall()}
if tname not in valid:
    print(json.dumps({"ok": False, "error": "Table not found"}))
    conn.close()
    raise SystemExit(0)

safe_t = tname.replace('"', '""')
cur.execute(f'DELETE FROM "{safe_t}" WHERE id = ?', (rid,))
conn.commit()
conn.close()
print(json.dumps({"ok": True}))
`.trim();

  const res = await safeRunCommand(
    sandbox,
    `python3 - <<'PY'\n${pyScript}\nPY`,
    { cwd: "/home/user", timeoutMs: 15_000 }
  );

  if (res.exitCode !== 0 || !res.stdout.trim()) {
    return { ok: false, error: res.stderr || "Delete query failed." };
  }

  try {
    return JSON.parse(res.stdout.trim()) as { ok: boolean; error?: string };
  } catch {
    return { ok: false, error: "Unexpected response from SQLite." };
  }
}

export async function resetSandboxDatabase(
  sandbox: Sandbox
): Promise<{ ok: boolean; clearedTables: number; error?: string }> {
  const clearPy = `
import os, json, sqlite3
candidates = ["${APP_DIR}/prisma/dev.db", "${APP_DIR}/dev.db"]
db_path = next((p for p in candidates if os.path.exists(p)), "")
if not db_path:
    print(json.dumps({"ok": False, "clearedTables": 0, "error": "Database file not found"}))
    raise SystemExit(0)

conn = sqlite3.connect(db_path)
cur = conn.cursor()
cur.execute("PRAGMA foreign_keys = OFF")
tables = [
    r[0] for r in cur.execute(
        "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name != '_prisma_migrations'"
    ).fetchall()
]
for tname in tables:
    safe_t = tname.replace('"', '""')
    cur.execute(f'DELETE FROM "{safe_t}"')
cur.execute("PRAGMA foreign_keys = ON")
conn.commit()
conn.close()
print(json.dumps({"ok": True, "clearedTables": len(tables)}))
`.trim();

  const clearRes = await safeRunCommand(
    sandbox,
    `python3 - <<'PY'\n${clearPy}\nPY`,
    { cwd: "/home/user", timeoutMs: 20_000 }
  );

  if (clearRes.exitCode !== 0 || !clearRes.stdout.trim()) {
    return {
      ok: false,
      clearedTables: 0,
      error: clearRes.stderr || "Failed to clear SQLite tables.",
    };
  }

  let parsed: { ok: boolean; clearedTables: number; error?: string };
  try {
    parsed = JSON.parse(clearRes.stdout.trim());
  } catch {
    return { ok: false, clearedTables: 0, error: "Unexpected SQLite response." };
  }

  if (!parsed.ok) {
    return parsed;
  }

  // Trigger optional Prisma seed script + auto-seeding GET routes so fresh demo records populate
  const reseedCmd = `
cd "${APP_DIR}"
if [ -f prisma/seed.ts ]; then npx tsx prisma/seed.ts >/dev/null 2>&1 || true; fi
if [ -f prisma/seed.js ]; then node prisma/seed.js >/dev/null 2>&1 || true; fi
curl -sS --max-time 8 http://127.0.0.1:3000/ >/dev/null 2>&1 || true
for rf in $(find src/app/api -maxdepth 3 -name 'route.ts' -o -name 'route.js' 2>/dev/null); do
  rel="\${rf#src/app}"
  rel="\${rel%/route.ts}"
  rel="\${rel%/route.js}"
  case "$rel" in
    *"["*) continue ;;
  esac
  curl -sS --max-time 6 "http://127.0.0.1:3000\${rel}" >/dev/null 2>&1 || true
done
`.trim();

  await safeRunCommand(sandbox, reseedCmd, {
    cwd: APP_DIR,
    timeoutMs: 30_000,
  });

  return parsed;
}

export async function killSandbox(
  projectId: string,
  sandboxId?: string | null
): Promise<void> {
  const cache = getSandboxCache();
  const targetId = sandboxId || cache.get(projectId)?.sandboxId || null;
  cache.delete(projectId);

  if (!targetId || !isE2BConfigured()) return;
  try {
    await Sandbox.kill(targetId, { apiKey: getApiKey() });
  } catch {
    // Sandbox may already be stopped/expired
  }
}

export async function createProjectZipBuffer(sandbox: Sandbox): Promise<Buffer> {
  const pyScript = `
import os, zipfile, base64
root = "${APP_DIR}"
out = "/tmp/appforge-export.zip"
skip_dirs = {"node_modules", ".next", ".git"}
skip_exts = (".db", ".db-journal")
with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as zf:
    for dirpath, dirnames, filenames in os.walk(root):
        dirnames[:] = [d for d in dirnames if d not in skip_dirs]
        for f in filenames:
            if f == "package-lock.json" or f.endswith(skip_exts):
                continue
            full = os.path.join(dirpath, f)
            rel = os.path.relpath(full, root)
            zf.write(full, rel)
with open(out, "rb") as fp:
    print(base64.b64encode(fp.read()).decode("ascii"))
`.trim();

  const res = await safeRunCommand(
    sandbox,
    `python3 - <<'PY'\n${pyScript}\nPY`,
    { cwd: "/home/user", timeoutMs: 45_000 }
  );

  if (res.exitCode !== 0 || !res.stdout.trim()) {
    throw new Error(res.stderr || "Failed to generate ZIP export inside sandbox.");
  }

  return Buffer.from(res.stdout.trim(), "base64");
}
