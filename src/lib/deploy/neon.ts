/**
 * Optional Neon Postgres auto-provisioning helper for deployed user apps.
 * When NEON_API_KEY and NEON_PROJECT_ID are configured, creates a dedicated
 * Neon database branch for the deployed app and returns a pooled PostgreSQL connection URI.
 */
export function isNeonConfigured(): boolean {
  return Boolean(
    process.env.NEON_API_KEY?.trim() && process.env.NEON_PROJECT_ID?.trim()
  );
}

export async function provisionNeonDatabase(appId: string): Promise<string | null> {
  const apiKey = process.env.NEON_API_KEY?.trim();
  const neonProjectId = process.env.NEON_PROJECT_ID?.trim();
  if (!apiKey || !neonProjectId) return null;

  const branchName = `app-${appId.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 14)}`;

  const res = await fetch(
    `https://console.neon.tech/api/v2/projects/${encodeURIComponent(neonProjectId)}/branches`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({
        branch: { name: branchName },
        endpoints: [{ type: "read_write" }],
      }),
    }
  );

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    console.error("Neon branch creation failed:", res.status, errText.slice(0, 200));
    return null;
  }

  const data = (await res.json()) as {
    connection_uris?: Array<{ connection_uri?: string }>;
  };

  return data.connection_uris?.[0]?.connection_uri ?? null;
}
