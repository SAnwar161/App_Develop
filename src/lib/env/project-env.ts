import crypto from "node:crypto";
import type { Sandbox } from "e2b";
import {
  APP_DIR,
  safeRunCommand,
  startOrRestartDevServer,
  writeAppFile,
} from "@/lib/sandbox/e2b";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { getRuntimeAiProxyEnv } from "@/lib/runtime/ai-proxy";

export const ENV_KEY_REGEX = /^[A-Z][A-Z0-9_]{0,63}$/;
export const RESERVED_ENV_KEYS = new Set([
  "DATABASE_URL",
  "NODE_ENV",
  "PORT",
  "VERCEL",
  "VERCEL_URL",
  "APPFORGE_AI_PROXY_URL",
  "APPFORGE_AI_PROXY_TOKEN",
  "APPFORGE_PROJECT_ID",
]);

export const SANDBOX_DATABASE_URL = "file:/home/user/app/prisma/dev.db";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface StoredEncryptedEnvVar {
  key: string;
  encryptedValue: string;
  updatedAt: string;
}

export interface MaskedEnvVar {
  key: string;
  maskedValue: string;
  isPublic: boolean;
  updatedAt: string;
}

const globalEnvStore = globalThis as unknown as {
  __appForgeLocalEnv?: Map<string, StoredEncryptedEnvVar[]>;
};

function getLocalEnvStore(): Map<string, StoredEncryptedEnvVar[]> {
  if (!globalEnvStore.__appForgeLocalEnv) {
    globalEnvStore.__appForgeLocalEnv = new Map();
  }
  return globalEnvStore.__appForgeLocalEnv;
}

function getEncryptionKey(): Buffer {
  const seed =
    process.env.APP_SECRETS_KEY ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.E2B_API_KEY ||
    "appforge-local-dev-secret-seed";
  return crypto.createHash("sha256").update(seed).digest();
}

export function encryptEnvValue(plain: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", getEncryptionKey(), iv);
  const encrypted = Buffer.concat([
    cipher.update(plain, "utf8"),
    cipher.final(),
  ]);
  const authTag = cipher.getAuthTag();
  return `v1:${iv.toString("base64")}:${authTag.toString("base64")}:${encrypted.toString("base64")}`;
}

export function decryptEnvValue(payload: string): string {
  if (!payload.startsWith("v1:")) {
    return payload;
  }
  const parts = payload.split(":");
  if (parts.length !== 4) return "";
  try {
    const iv = Buffer.from(parts[1], "base64");
    const authTag = Buffer.from(parts[2], "base64");
    const data = Buffer.from(parts[3], "base64");
    const decipher = crypto.createDecipheriv(
      "aes-256-gcm",
      getEncryptionKey(),
      iv
    );
    decipher.setAuthTag(authTag);
    const decrypted = Buffer.concat([decipher.update(data), decipher.final()]);
    return decrypted.toString("utf8");
  } catch {
    return "";
  }
}

export function maskEnvValue(plain: string): string {
  if (!plain) return "••••";
  if (plain.length <= 6) return "••••••";
  return `${plain.slice(0, 3)}••••${plain.slice(-4)}`;
}

export function normalizeEnvKey(raw: string): string {
  return raw
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_]/g, "_");
}

function extractStoredEnvVars(specJson: unknown): StoredEncryptedEnvVar[] {
  if (!specJson || typeof specJson !== "object") return [];
  const raw = (specJson as Record<string, unknown>).envVars;
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (item): item is StoredEncryptedEnvVar =>
      Boolean(item) &&
      typeof item === "object" &&
      typeof (item as StoredEncryptedEnvVar).key === "string" &&
      typeof (item as StoredEncryptedEnvVar).encryptedValue === "string"
  );
}

/**
 * Loads stored encrypted env vars for a project (Supabase for authenticated UUID projects,
 * in-memory fallback for local preview sessions).
 */
export async function loadProjectEncryptedEnvVars(
  projectId: string
): Promise<StoredEncryptedEnvVar[]> {
  if (!UUID_REGEX.test(projectId)) {
    return getLocalEnvStore().get(projectId) ?? [];
  }

  const supabase = await createServerSupabaseClient();
  if (!supabase) {
    return getLocalEnvStore().get(projectId) ?? [];
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return getLocalEnvStore().get(projectId) ?? [];
  }

  const { data } = await supabase
    .from("projects")
    .select("spec_json")
    .eq("id", projectId)
    .eq("user_id", user.id)
    .single();

  return extractStoredEnvVars(data?.spec_json);
}

/**
 * Persists encrypted env vars into projects.spec_json.envVars (preserving other spec_json keys).
 */
export async function saveProjectEncryptedEnvVars(
  projectId: string,
  items: StoredEncryptedEnvVar[]
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!UUID_REGEX.test(projectId)) {
    getLocalEnvStore().set(projectId, items);
    return { ok: true };
  }

  const supabase = await createServerSupabaseClient();
  if (!supabase) {
    getLocalEnvStore().set(projectId, items);
    return { ok: true };
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return { ok: false, error: "Sign in to save project environment variables." };
  }

  const { data: existing, error: fetchError } = await supabase
    .from("projects")
    .select("spec_json")
    .eq("id", projectId)
    .eq("user_id", user.id)
    .single();

  if (fetchError) {
    return { ok: false, error: fetchError.message };
  }

  const baseSpec =
    existing?.spec_json && typeof existing.spec_json === "object"
      ? { ...(existing.spec_json as Record<string, unknown>) }
      : {};

  baseSpec.envVars = items;

  const { error: updateError } = await supabase
    .from("projects")
    .update({
      spec_json: baseSpec,
      updated_at: new Date().toISOString(),
    })
    .eq("id", projectId)
    .eq("user_id", user.id);

  if (updateError) {
    return { ok: false, error: updateError.message };
  }

  return { ok: true };
}

/**
 * Returns decrypted key->value map for injection into E2B .env and Vercel deployments.
 */
export async function getProjectEnvMap(
  projectId: string
): Promise<Record<string, string>> {
  const stored = await loadProjectEncryptedEnvVars(projectId);
  const map: Record<string, string> = {};
  for (const item of stored) {
    if (RESERVED_ENV_KEYS.has(item.key)) continue;
    const value = decryptEnvValue(item.encryptedValue);
    if (value !== "") {
      map[item.key] = value;
    }
  }
  return map;
}

export function toMaskedEnvVars(items: StoredEncryptedEnvVar[]): MaskedEnvVar[] {
  return items.map((item) => {
    const plain = decryptEnvValue(item.encryptedValue);
    return {
      key: item.key,
      maskedValue: maskEnvValue(plain),
      isPublic: item.key.startsWith("NEXT_PUBLIC_"),
      updatedAt: item.updatedAt,
    };
  });
}

function escapeDotEnvValue(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/"/g, '\\"')
    .replace(/\r/g, "")
    .replace(/\n/g, "\\n");
}

export function formatSandboxDotEnv(
  envMap: Record<string, string>,
  systemEnv?: Record<string, string>
): string {
  const lines: string[] = [`DATABASE_URL="${SANDBOX_DATABASE_URL}"`];

  if (systemEnv) {
    for (const key of Object.keys(systemEnv).sort()) {
      if (key === "DATABASE_URL" || !ENV_KEY_REGEX.test(key)) continue;
      lines.push(`${key}="${escapeDotEnvValue(systemEnv[key])}"`);
    }
  }

  const sortedKeys = Object.keys(envMap).sort();
  for (const key of sortedKeys) {
    if (RESERVED_ENV_KEYS.has(key) || !ENV_KEY_REGEX.test(key)) continue;
    lines.push(`${key}="${escapeDotEnvValue(envMap[key])}"`);
  }

  return `${lines.join("\n")}\n`;
}

/**
 * Writes the project's env vars + built-in AI proxy credentials into /home/user/app/.env
 * inside the running E2B sandbox and optionally restarts Next.js dev server.
 */
export async function syncEnvVarsToSandbox(
  sandbox: Sandbox,
  envMap: Record<string, string>,
  options?: { restartServer?: boolean; projectId?: string; origin?: string }
): Promise<{ restarted: boolean }> {
  const proxyEnv = options?.projectId
    ? getRuntimeAiProxyEnv(options.projectId, options.origin)
    : undefined;
  const content = formatSandboxDotEnv(envMap, proxyEnv);
  await writeAppFile(sandbox, ".env", content);

  if (options?.restartServer) {
    const ok = await startOrRestartDevServer(sandbox);
    return { restarted: ok };
  }

  return { restarted: false };
}

/**
 * Scans src/ in the E2B sandbox for `process.env.<KEY>` references so the UI can suggest missing secrets.
 */
export async function detectEnvKeysInSandbox(
  sandbox: Sandbox
): Promise<string[]> {
  const pyScript = `
import os, re, json
root = "${APP_DIR}/src"
keys = set()
pattern = re.compile(r'process\\.env\\.([A-Z][A-Z0-9_]{1,63})')
if os.path.isdir(root):
    for dirpath, _, filenames in os.walk(root):
        for f in filenames:
            if f.endswith(('.ts', '.tsx', '.js', '.jsx', '.mjs')):
                full = os.path.join(dirpath, f)
                try:
                    with open(full, 'r', encoding='utf-8', errors='ignore') as fp:
                        for m in pattern.findall(fp.read()):
                            keys.add(m)
                except Exception:
                    pass
print(json.dumps(sorted(keys)))
`.trim();

  try {
    const res = await safeRunCommand(
      sandbox,
      `python3 - <<'PY'\n${pyScript}\nPY`,
      { cwd: "/home/user", timeoutMs: 12_000 }
    );
    if (res.exitCode !== 0 || !res.stdout.trim()) return [];
    const parsed = JSON.parse(res.stdout.trim()) as string[];
    return Array.isArray(parsed)
      ? parsed.filter((k) => !RESERVED_ENV_KEYS.has(k))
      : [];
  } catch {
    return [];
  }
}
