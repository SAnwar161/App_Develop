import { NextResponse } from "next/server";
import { requireAuthenticatedUser, UUID_REGEX } from "@/lib/auth/api-guard";
import { copyProjectSnapshot } from "@/lib/sandbox/snapshot";

interface RouteContext {
  params: Promise<{ id: string }>;
}

/**
 * Duplicates a user's project, including its appType spec and saved cloud snapshot
 * (if one exists), so the user can safely experiment on a copy.
 */
export async function POST(_request: Request, context: RouteContext) {
  const auth = await requireAuthenticatedUser(
    "Please sign in to duplicate projects."
  );
  if (!auth.ok) return auth.response;

  const { supabase, userId } = auth;
  if (!supabase || !userId) {
    return NextResponse.json(
      { error: "Supabase is required to duplicate projects." },
      { status: 400 }
    );
  }

  try {
    const { id } = await context.params;
    if (!UUID_REGEX.test(id)) {
      return NextResponse.json(
        { error: "Invalid project ID." },
        { status: 400 }
      );
    }

    const { data: source, error: fetchErr } = await supabase
      .from("projects")
      .select("id, name, initial_prompt, spec_json, snapshot_key")
      .eq("id", id)
      .eq("user_id", userId)
      .single();

    if (fetchErr || !source) {
      return NextResponse.json(
        { error: "Project not found." },
        { status: 404 }
      );
    }

    const baseName = source.name.replace(/\s*\(Copy\)$/i, "").slice(0, 108);
    const cloneName = `${baseName} (Copy)`;
    const sourceSpec =
      source.spec_json && typeof source.spec_json === "object"
        ? { ...(source.spec_json as Record<string, unknown>) }
        : {};
    // Clones start private and clean of repo links
    delete sourceSpec.isPublic;
    delete sourceSpec.publishedAt;
    delete sourceSpec.githubRepoUrl;

    const { data: created, error: createErr } = await supabase
      .from("projects")
      .insert({
        user_id: userId,
        name: cloneName,
        initial_prompt: source.initial_prompt,
        spec_json: sourceSpec,
        status: source.snapshot_key ? "ready" : "interviewing",
      })
      .select("id, name, initial_prompt, status, preview_url, deploy_url, updated_at")
      .single();

    if (createErr || !created) {
      return NextResponse.json(
        { error: createErr?.message || "Failed to duplicate project." },
        { status: 500 }
      );
    }

    // Copy snapshot tarball in Supabase Storage so the duplicate boots with the full codebase & DB
    let copiedSnapshotKey: string | null = null;
    if (source.snapshot_key) {
      copiedSnapshotKey = await copyProjectSnapshot(
        source.snapshot_key,
        userId,
        created.id
      );
      if (copiedSnapshotKey) {
        await supabase
          .from("projects")
          .update({ snapshot_key: copiedSnapshotKey })
          .eq("id", created.id)
          .eq("user_id", userId);
      }
    }

    return NextResponse.json({
      ok: true,
      project: created,
      snapshotCopied: Boolean(copiedSnapshotKey),
    });
  } catch (error) {
    console.error("Project duplicate error:", error);
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Failed to duplicate project.",
      },
      { status: 500 }
    );
  }
}
