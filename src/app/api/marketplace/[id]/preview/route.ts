import { NextResponse } from "next/server";
import { UUID_REGEX } from "@/lib/auth/api-guard";
import {
  getOrCreateSandbox,
  isE2BConfigured,
  readDevLogs,
  startOrRestartDevServer,
} from "@/lib/sandbox/e2b";
import { restoreProjectSnapshot } from "@/lib/sandbox/snapshot";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";

export const maxDuration = 240;

async function isUrlAliveAndCustom(url: string): Promise<boolean> {
  try {
    const res = await fetch(url, {
      method: "GET",
      redirect: "follow",
      signal: AbortSignal.timeout(5000),
    });
    if (res.status < 200 || res.status >= 500) return false;
    const html = (await res.text().catch(() => "")).slice(0, 6000);
    // Reject cached E2B URLs that are accidentally still serving the blank starter splash page
    if (html.includes("Your Full-Stack Sandbox Is Live")) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Public read-only live preview launcher for any published Marketplace listing.
 * Returns a live interactive preview URL (permanent deploy URL if available, or a
 * warm on-demand E2B Cloud Sandbox preview booted from the app's verified snapshot).
 * Never exposes source files, ZIP downloads, or Studio editing access.
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  if (!UUID_REGEX.test(id)) {
    return NextResponse.json({ error: "Invalid listing ID." }, { status: 400 });
  }

  const reqBody = await request.json().catch(() => ({})) as {
    forceReload?: boolean;
  };
  const forceReload = Boolean(reqBody?.forceReload);

  const admin = createAdminSupabaseClient();
  if (!admin) {
    return NextResponse.json(
      { error: "Supabase service client not configured." },
      { status: 500 }
    );
  }

  const { data: listing } = await admin
    .from("marketplace_listings")
    .select("id, project_id, preview_url, status")
    .eq("id", id)
    .eq("status", "published")
    .single();

  if (!listing) {
    return NextResponse.json(
      { error: "Published Marketplace app not found." },
      { status: 404 }
    );
  }

  const { data: project } = await admin
    .from("projects")
    .select("id, sandbox_id, preview_url, deploy_url, snapshot_key")
    .eq("id", listing.project_id)
    .single();

  if (!project) {
    return NextResponse.json(
      { error: "Associated app bundle not found." },
      { status: 404 }
    );
  }

  // 1. Prefer a permanent non-E2B live demo / deployed URL immediately
  const permanentUrl =
    (listing.preview_url && !listing.preview_url.includes(".e2b.app")
      ? listing.preview_url
      : null) ||
    (project.deploy_url && !project.deploy_url.includes(".e2b.app")
      ? project.deploy_url
      : null);

  if (permanentUrl) {
    return NextResponse.json({
      ok: true,
      previewUrl: permanentUrl,
      ephemeral: false,
    });
  }

  // 2. Reuse already-warm E2B preview URL ONLY if it is alive AND serving the real app (not starter page)
  const cachedE2bUrl = project.preview_url || listing.preview_url || null;
  if (!forceReload && cachedE2bUrl && (await isUrlAliveAndCustom(cachedE2bUrl))) {
    return NextResponse.json({
      ok: true,
      previewUrl: cachedE2bUrl,
      ephemeral: true,
    });
  }

  // 3. Boot/connect an on-demand read-only E2B demo sandbox from the saved cloud snapshot
  if (!project.snapshot_key) {
    return NextResponse.json(
      { error: "No cloud snapshot available to boot a live preview yet." },
      { status: 404 }
    );
  }

  if (!isE2BConfigured()) {
    return NextResponse.json(
      { error: "Live preview sandboxes are not configured on this server." },
      { status: 503 }
    );
  }

  try {
    const session = await getOrCreateSandbox(
      project.id,
      forceReload ? null : (project.sandbox_id ?? null),
      project.snapshot_key
    );

    // Double-check that the running container isn't serving the starter splash page or closed port
    let ready = !forceReload && (await isUrlAliveAndCustom(session.previewUrl));
    if (!ready) {
      ready = await restoreProjectSnapshot(session.sandbox, project.snapshot_key);
    }
    if (!ready) {
      ready = await startOrRestartDevServer(session.sandbox);
    }

    // Final HTTP verification so we never hand a 502 Bad Gateway URL to the iframe
    const finalAlive = ready && (await isUrlAliveAndCustom(session.previewUrl));
    if (!finalAlive) {
      const devLogs = (await readDevLogs(session.sandbox)).slice(-25);
      return NextResponse.json(
        {
          error:
            "Uploaded app sandbox booted, but its dev server did not start listening on port 3000. Check the startup log below (common causes: missing env vars, non-web repo, or build error).",
          logs: devLogs,
        },
        { status: 422 }
      );
    }

    // Cache the warm sandbox_id & preview_url on the project so subsequent visitors load instantly
    await admin
      .from("projects")
      .update({
        sandbox_id: session.sandboxId,
        preview_url: session.previewUrl,
        updated_at: new Date().toISOString(),
      })
      .eq("id", project.id);

    return NextResponse.json({
      ok: true,
      previewUrl: session.previewUrl,
      ephemeral: true,
    });
  } catch (err) {
    console.error("Marketplace live preview boot error:", err);
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? `Could not start live preview: ${err.message}`
            : "Could not start live preview.",
      },
      { status: 500 }
    );
  }
}
