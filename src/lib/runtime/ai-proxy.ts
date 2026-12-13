import crypto from "node:crypto";

function getProxySecret(): string {
  return (
    process.env.APP_SECRETS_KEY?.trim() ||
    process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() ||
    process.env.E2B_API_KEY?.trim() ||
    "appforge-runtime-proxy-dev-key"
  );
}

/**
 * Generates a deterministic per-project HMAC-SHA256 bearer token for generated apps
 * to call AppForge's /api/runtime/ai proxy without ever exposing raw Gemini/Groq API keys.
 */
export function createProjectProxyToken(projectId: string): string {
  const digest = crypto
    .createHmac("sha256", getProxySecret())
    .update(`appforge-ai-proxy:v1:${projectId}`)
    .digest("hex");
  return `afp_${digest.slice(0, 48)}`;
}

export function verifyProjectProxyToken(
  projectId: string,
  candidateToken: string
): boolean {
  if (!projectId || !candidateToken) return false;
  const expected = createProjectProxyToken(projectId);
  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(candidateToken.trim(), "utf8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function getRuntimeAiProxyEnv(
  projectId: string,
  origin?: string
): Record<string, string> {
  const configuredUrl = process.env.NEXT_PUBLIC_APP_URL?.trim();
  const baseUrl = (configuredUrl || origin || "http://localhost:3000").replace(
    /\/+$/,
    ""
  );
  return {
    APPFORGE_AI_PROXY_URL: `${baseUrl}/api/runtime/ai`,
    APPFORGE_AI_PROXY_TOKEN: createProjectProxyToken(projectId),
    APPFORGE_PROJECT_ID: projectId,
  };
}
