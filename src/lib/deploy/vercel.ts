import type { Sandbox } from "e2b";
import { APP_DIR, safeRunCommand } from "@/lib/sandbox/e2b";

const VERCEL_API_BASE = "https://api.vercel.com";

export interface VercelFilePayload {
  file: string;
  data: string;
  encoding: "base64";
}

export interface VercelProjectRef {
  projectId: string;
  projectName: string;
  created: boolean;
}

export interface VercelDeploymentRef {
  deploymentId: string;
  deployUrl: string;
  readyState: string;
  inspectorUrl?: string;
}

export function isVercelConfigured(): boolean {
  return Boolean(process.env.VERCEL_API_TOKEN);
}

function getVercelToken(): string {
  const token = process.env.VERCEL_API_TOKEN?.trim();
  if (!token) {
    throw new Error("VERCEL_API_TOKEN is not configured in .env.local.");
  }
  return token;
}

function buildVercelUrl(pathname: string): string {
  const teamId = process.env.VERCEL_TEAM_ID?.trim();
  const sep = pathname.includes("?") ? "&" : "?";
  return teamId
    ? `${VERCEL_API_BASE}${pathname}${sep}teamId=${encodeURIComponent(teamId)}`
    : `${VERCEL_API_BASE}${pathname}`;
}

async function vercelRequest<T>(
  pathname: string,
  init?: RequestInit
): Promise<{ status: number; data: T }> {
  const res = await fetch(buildVercelUrl(pathname), {
    ...init,
    headers: {
      Authorization: `Bearer ${getVercelToken()}`,
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
  });

  const text = await res.text();
  let parsed: unknown = {};
  try {
    parsed = text ? JSON.parse(text) : {};
  } catch {
    parsed = { raw: text };
  }

  if (!res.ok) {
    const errObj = parsed as { error?: { message?: string; code?: string } };
    const message =
      errObj?.error?.message || `Vercel API error (${res.status}): ${text.slice(0, 200)}`;
    const err = new Error(message) as Error & { status?: number; code?: string };
    err.status = res.status;
    err.code = errObj?.error?.code;
    throw err;
  }

  return { status: res.status, data: parsed as T };
}

function makeUserProjectName(userId: string): string {
  const slug = userId
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "")
    .slice(0, 12);
  return `appforge-u-${slug || "local"}`;
}

/**
 * Ensures a user has exactly ONE Vercel Project under which all of their apps deploy.
 * Disables Vercel SSO Deployment Protection so each app's deployment URL is publicly reachable.
 */
export async function ensureUserVercelProject(
  userId: string,
  existingProjectId?: string | null
): Promise<VercelProjectRef> {
  const desiredName = makeUserProjectName(userId);

  // 1. Check existing stored project ID first
  if (existingProjectId) {
    try {
      const { data } = await vercelRequest<{ id: string; name: string }>(
        `/v9/projects/${encodeURIComponent(existingProjectId)}`
      );
      return { projectId: data.id, projectName: data.name, created: false };
    } catch (err) {
      const status = (err as { status?: number }).status;
      if (status !== 404) throw err;
      // Deleted externally -> fall through and recreate
    }
  }

  // 2. Check if project with desiredName already exists on Vercel
  try {
    const { data } = await vercelRequest<{ id: string; name: string }>(
      `/v9/projects/${encodeURIComponent(desiredName)}`
    );
    return { projectId: data.id, projectName: data.name, created: false };
  } catch (err) {
    const status = (err as { status?: number }).status;
    if (status !== 404) throw err;
  }

  // 3. Create ONE Vercel project for this user
  const { data: created } = await vercelRequest<{ id: string; name: string }>(
    `/v10/projects`,
    {
      method: "POST",
      body: JSON.stringify({
        name: desiredName,
        framework: "nextjs",
      }),
    }
  );

  // Best-effort: disable SSO deployment protection so preview/app URLs load publicly
  try {
    await vercelRequest(`/v9/projects/${encodeURIComponent(created.id)}`, {
      method: "PATCH",
      body: JSON.stringify({
        ssoProtection: null,
      }),
    });
  } catch {
    // Ignore on plans that don't expose ssoProtection mutation
  }

  return {
    projectId: created.id,
    projectName: created.name,
    created: true,
  };
}

export function isPostgresUrl(url: string | undefined | null): boolean {
  if (!url) return false;
  return /^postgres(ql)?:\/\//i.test(url.trim());
}

/**
 * Reads all source files from /home/user/app inside E2B as base64 payloads for Vercel v13/deployments.
 * When deploying with a persistent PostgreSQL DATABASE_URL, transparently switches
 * prisma/schema.prisma from `provider = "sqlite"` to `provider = "postgresql"` in the upload bundle.
 */
export async function collectSandboxFilesForVercel(
  sandbox: Sandbox,
  options?: { convertPrismaToPostgres?: boolean }
): Promise<VercelFilePayload[]> {
  const pyScript = `
import os, json, base64
root = "${APP_DIR}"
skip_dirs = {"node_modules", ".next", ".git"}
skip_exts = (".db", ".db-journal")
files = []
for dirpath, dirnames, filenames in os.walk(root):
    dirnames[:] = [d for d in dirnames if d not in skip_dirs]
    for f in filenames:
        if f == "package-lock.json" or f.endswith(skip_exts) or f == ".env":
            continue
        full = os.path.join(dirpath, f)
        rel = os.path.relpath(full, root).replace("\\\\", "/")
        with open(full, "rb") as fp:
            raw = fp.read()
        files.append({
            "file": rel,
            "data": base64.b64encode(raw).decode("ascii"),
            "encoding": "base64",
        })
print(json.dumps(files))
`.trim();

  const res = await safeRunCommand(
    sandbox,
    `python3 - <<'PY'\n${pyScript}\nPY`,
    { cwd: "/home/user", timeoutMs: 45_000 }
  );

  if (res.exitCode !== 0 || !res.stdout.trim()) {
    throw new Error(
      res.stderr || "Failed to collect project files from E2B sandbox for deployment."
    );
  }

  const parsed = JSON.parse(res.stdout.trim()) as VercelFilePayload[];
  if (!Array.isArray(parsed) || parsed.length === 0) {
    throw new Error("No files found in sandbox to deploy.");
  }

  if (options?.convertPrismaToPostgres) {
    for (const f of parsed) {
      if (f.file === "prisma/schema.prisma") {
        const schemaText = Buffer.from(f.data, "base64").toString("utf8");
        const pgSchema = schemaText.replace(
          /provider\s*=\s*["']sqlite["']/i,
          'provider = "postgresql"'
        );
        f.data = Buffer.from(pgSchema, "utf8").toString("base64");
      }
    }
  }

  return parsed;
}

/**
 * Deploys an individual app as a standalone Vercel Deployment inside the user's single Vercel Project.
 * Omitting `target: "production"` keeps every app independently live under its own URL inside the user's project.
 */
export async function deployAppToUserProject(params: {
  vercelProjectId: string;
  vercelProjectName: string;
  appId: string;
  appName: string;
  files: VercelFilePayload[];
  databaseUrl?: string;
  envVars?: Record<string, string>;
}): Promise<VercelDeploymentRef> {
  const dbUrl = params.databaseUrl?.trim() || "file:/tmp/dev.db";
  const usePostgres = isPostgresUrl(dbUrl);
  const buildCommand = usePostgres
    ? "npx prisma db push --accept-data-loss && npx prisma generate && next build"
    : "npx prisma generate && next build";

  const mergedEnv: Record<string, string> = {
    ...(params.envVars ?? {}),
    DATABASE_URL: dbUrl,
  };

  const { data } = await vercelRequest<{
    id: string;
    url: string;
    readyState?: string;
    status?: string;
    inspectorUrl?: string;
  }>(`/v13/deployments?skipAutoDetectionConfirmation=1`, {
    method: "POST",
    body: JSON.stringify({
      name: params.vercelProjectName,
      project: params.vercelProjectId,
      files: params.files,
      projectSettings: {
        framework: "nextjs",
        buildCommand,
        installCommand: "npm install",
      },
      meta: {
        appforgeAppId: params.appId,
        appforgeAppName: params.appName.slice(0, 80),
        appforgeProdDb: usePostgres ? "postgres" : "ephemeral-sqlite",
      },
      env: mergedEnv,
      build: {
        env: mergedEnv,
      },
    }),
  });

  const deployUrl = data.url.startsWith("http")
    ? data.url
    : `https://${data.url}`;

  return {
    deploymentId: data.id,
    deployUrl,
    readyState: data.readyState || data.status || "QUEUED",
    inspectorUrl: data.inspectorUrl,
  };
}

/**
 * When VERCEL_ROOT_DOMAIN is configured (e.g. "apps.yourdomain.com"),
 * binds a clean custom subdomain `<app-slug>-<shortId>.<rootDomain>` to the specific deployment.
 */
export async function assignCustomSubdomainAlias(params: {
  vercelProjectId: string;
  deploymentId: string;
  appName: string;
  appId: string;
}): Promise<string | null> {
  const rootDomain = process.env.VERCEL_ROOT_DOMAIN?.trim().replace(/^\.+/, "");
  if (!rootDomain) return null;

  const slug =
    params.appName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 24) || "app";
  const shortId = params.appId.replace(/[^a-z0-9]/gi, "").toLowerCase().slice(0, 6);
  const aliasHost = `${slug}-${shortId}.${rootDomain}`;

  // Ensure the subdomain is attached to the user's Vercel project (ignore if already added)
  try {
    await vercelRequest(
      `/v10/projects/${encodeURIComponent(params.vercelProjectId)}/domains`,
      {
        method: "POST",
        body: JSON.stringify({ name: aliasHost }),
      }
    );
  } catch {
    // Domain may already exist on the project
  }

  try {
    await vercelRequest(
      `/v2/deployments/${encodeURIComponent(params.deploymentId)}/aliases`,
      {
        method: "POST",
        body: JSON.stringify({ alias: aliasHost }),
      }
    );
    return `https://${aliasHost}`;
  } catch (err) {
    console.error("Subdomain alias bind failed:", err);
    return null;
  }
}

export async function getVercelDeploymentStatus(
  deploymentId: string
): Promise<VercelDeploymentRef & { errorMessage?: string }> {
  const { data } = await vercelRequest<{
    id: string;
    url: string;
    readyState?: string;
    status?: string;
    inspectorUrl?: string;
    errorMessage?: string;
  }>(`/v13/deployments/${encodeURIComponent(deploymentId)}`);

  const deployUrl = data.url.startsWith("http")
    ? data.url
    : `https://${data.url}`;

  return {
    deploymentId: data.id,
    deployUrl,
    readyState: data.readyState || data.status || "BUILDING",
    inspectorUrl: data.inspectorUrl,
    errorMessage: data.errorMessage,
  };
}

/**
 * Deletes a single app deployment without touching any of the user's other apps.
 */
export async function deleteSingleAppDeployment(
  deploymentId: string
): Promise<void> {
  try {
    await vercelRequest(`/v13/deployments/${encodeURIComponent(deploymentId)}`, {
      method: "DELETE",
    });
  } catch (err) {
    if ((err as { status?: number }).status === 404) return;
    throw err;
  }
}

/**
 * Deletes the user's ONE Vercel Project and takes down ALL apps & aliases under it in a single API call.
 */
export async function deleteUserVercelProject(
  vercelProjectId: string
): Promise<void> {
  try {
    await vercelRequest(`/v9/projects/${encodeURIComponent(vercelProjectId)}`, {
      method: "DELETE",
    });
  } catch (err) {
    if ((err as { status?: number }).status === 404) return;
    throw err;
  }
}

export interface CustomDomainDnsRecord {
  type: "A" | "CNAME" | "TXT";
  name: string;
  value: string;
  purpose: string;
}

export interface CustomDomainStatus {
  domain: string;
  verified: boolean;
  misconfigured: boolean;
  configuredBy: string | null;
  liveUrl: string;
  dnsRecords: CustomDomainDnsRecord[];
}

const DOMAIN_REGEX =
  /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i;

export function normalizeCustomDomain(raw: string): string | null {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/\/.*$/, "")
    .replace(/:\d+$/, "")
    .replace(/\.+$/, "");

  if (!cleaned || cleaned.length > 253) return null;
  if (!DOMAIN_REGEX.test(cleaned)) return null;
  if (
    cleaned === "localhost" ||
    cleaned.endsWith(".localhost") ||
    cleaned.endsWith(".vercel.app")
  ) {
    return null;
  }
  return cleaned;
}

function buildRecommendedDnsRecords(
  domain: string,
  verification?: Array<{ type?: string; domain?: string; value?: string }>
): CustomDomainDnsRecord[] {
  const records: CustomDomainDnsRecord[] = [];
  const labels = domain.split(".");
  const isApex = labels.length === 2;

  if (isApex) {
    records.push({
      type: "A",
      name: "@",
      value: "76.76.21.21",
      purpose: "Points your root domain to AppForge / Vercel edge hosting",
    });
  } else {
    records.push({
      type: "CNAME",
      name: labels.slice(0, -2).join("."),
      value: "cname.vercel-dns.com",
      purpose: "Routes your subdomain with automatic HTTPS / SSL",
    });
  }

  if (Array.isArray(verification)) {
    for (const item of verification) {
      if (item.type === "TXT" && item.domain && item.value) {
        records.push({
          type: "TXT",
          name: item.domain,
          value: item.value,
          purpose: "Verifies domain ownership",
        });
      }
    }
  }

  return records;
}

export async function getCustomDomainStatus(params: {
  vercelProjectId: string;
  domain: string;
}): Promise<CustomDomainStatus> {
  const { vercelProjectId, domain } = params;

  const [projDomainRes, configRes] = await Promise.allSettled([
    vercelRequest<{
      name: string;
      verified?: boolean;
      verification?: Array<{ type?: string; domain?: string; value?: string }>;
    }>(
      `/v9/projects/${encodeURIComponent(vercelProjectId)}/domains/${encodeURIComponent(domain)}`
    ),
    vercelRequest<{
      misconfigured?: boolean;
      configuredBy?: string | null;
    }>(`/v6/domains/${encodeURIComponent(domain)}/config`),
  ]);

  const projData =
    projDomainRes.status === "fulfilled" ? projDomainRes.value.data : null;
  const configData =
    configRes.status === "fulfilled" ? configRes.value.data : null;

  const verified = Boolean(projData?.verified) && !Boolean(configData?.misconfigured);
  const misconfigured = Boolean(configData?.misconfigured ?? !projData?.verified);

  return {
    domain,
    verified,
    misconfigured,
    configuredBy: configData?.configuredBy ?? null,
    liveUrl: `https://${domain}`,
    dnsRecords: buildRecommendedDnsRecords(domain, projData?.verification),
  };
}

export async function bindCustomDomainAliasToDeployment(params: {
  deploymentId: string;
  domain: string;
}): Promise<boolean> {
  try {
    await vercelRequest(
      `/v2/deployments/${encodeURIComponent(params.deploymentId)}/aliases`,
      {
        method: "POST",
        body: JSON.stringify({ alias: params.domain }),
      }
    );
    return true;
  } catch (err) {
    console.warn("Custom domain alias bind skipped/pending DNS:", err);
    return false;
  }
}

export async function attachCustomDomainToProject(params: {
  vercelProjectId: string;
  deploymentId?: string | null;
  domain: string;
}): Promise<CustomDomainStatus> {
  const { vercelProjectId, deploymentId, domain } = params;

  try {
    await vercelRequest(
      `/v10/projects/${encodeURIComponent(vercelProjectId)}/domains`,
      {
        method: "POST",
        body: JSON.stringify({ name: domain }),
      }
    );
  } catch (err) {
    const status = (err as { status?: number }).status;
    const msg = err instanceof Error ? err.message : "";
    // 409 means domain is already attached to this project — safe to continue
    if (status !== 409 && !/already/i.test(msg)) {
      throw err;
    }
  }

  if (deploymentId) {
    await bindCustomDomainAliasToDeployment({ deploymentId, domain });
  }

  return getCustomDomainStatus({ vercelProjectId, domain });
}

export async function verifyCustomDomainOnVercel(params: {
  vercelProjectId: string;
  deploymentId?: string | null;
  domain: string;
}): Promise<CustomDomainStatus> {
  const { vercelProjectId, deploymentId, domain } = params;
  try {
    await vercelRequest(
      `/v9/projects/${encodeURIComponent(vercelProjectId)}/domains/${encodeURIComponent(domain)}/verify`,
      { method: "POST" }
    );
  } catch {
    // Non-fatal: still fetch latest DNS config status below
  }

  if (deploymentId) {
    await bindCustomDomainAliasToDeployment({ deploymentId, domain });
  }

  return getCustomDomainStatus({ vercelProjectId, domain });
}

export async function removeCustomDomainFromVercel(params: {
  vercelProjectId: string;
  domain: string;
}): Promise<void> {
  try {
    await vercelRequest(
      `/v9/projects/${encodeURIComponent(params.vercelProjectId)}/domains/${encodeURIComponent(params.domain)}`,
      { method: "DELETE" }
    );
  } catch (err) {
    if ((err as { status?: number }).status === 404) return;
    throw err;
  }
}
