import { NextResponse } from "next/server";
import {
  deleteSingleAppDeployment,
  isVercelConfigured,
} from "@/lib/deploy/vercel";
import { killSandbox } from "@/lib/sandbox/e2b";
import { deleteProjectSnapshot } from "@/lib/sandbox/snapshot";
import { createServerSupabaseClient } from "@/lib/supabase/server";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface RouteContext {
  params: Promise<{ id: string }>;
}

/**
 * Deletes an app at any stage (draft, interviewing, building, ready, deployed, error).
 * Cleans up:
 * 1. Running E2B sandbox (if any)
 * 2. Individual Vercel deployment (if deployed — leaves user's other apps intact)
 * 3. Supabase Storage snapshot tarball (if any)
 * 4. Supabase Postgres project row (+ cascading messages)
 */
export async function DELETE(request: Request, context: RouteContext) {
  try {
    const { id } = await context.params;
    const body = await request.json().catch(() => ({})) as {
      sandboxId?: string | null;
      deploymentId?: string | null;
    };

    const isUuid = UUID_REGEX.test(id);

    // Local preview (non-UUID) project cleanup
    if (!isUuid) {
      await Promise.allSettled([
        killSandbox(id, body.sandboxId),
        body.deploymentId && isVercelConfigured()
          ? deleteSingleAppDeployment(body.deploymentId)
          : Promise.resolve(),
      ]);
      return NextResponse.json({ ok: true, id, mode: "local" });
    }

    const supabase = await createServerSupabaseClient();
    if (!supabase) {
      await killSandbox(id, body.sandboxId);
      return NextResponse.json({ ok: true, id, mode: "local" });
    }

    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { data: project, error: fetchError } = await supabase
      .from("projects")
      .select("id, sandbox_id, snapshot_key, vercel_deployment_id")
      .eq("id", id)
      .eq("user_id", user.id)
      .single();

    if (fetchError || !project) {
      return NextResponse.json({ error: "Project not found." }, { status: 404 });
    }

    const sandboxIdToKill = project.sandbox_id || body.sandboxId || null;
    const deploymentIdToDelete =
      project.vercel_deployment_id || body.deploymentId || null;

    // Best-effort cloud resource teardown in parallel
    await Promise.allSettled([
      killSandbox(id, sandboxIdToKill),
      deploymentIdToDelete && isVercelConfigured()
        ? deleteSingleAppDeployment(deploymentIdToDelete)
        : Promise.resolve(),
      deleteProjectSnapshot(project.snapshot_key),
    ]);

    const { error: deleteError } = await supabase
      .from("projects")
      .delete()
      .eq("id", id)
      .eq("user_id", user.id);

    if (deleteError) {
      return NextResponse.json({ error: deleteError.message }, { status: 500 });
    }

    return NextResponse.json({ ok: true, id, mode: "supabase" });
  } catch (error) {
    console.error("Project DELETE error:", error);
    return NextResponse.json(
      {
        error:
          error instanceof Error ? error.message : "Failed to delete project.",
      },
      { status: 500 }
    );
  }
}

/**
 * Updates project metadata: rename (`name`) and/or gallery visibility (`isPublic`).
 */
export async function PATCH(request: Request, context: RouteContext) {
  try {
    const { id } = await context.params;
    if (!UUID_REGEX.test(id)) {
      return NextResponse.json(
        { error: "Sign in to update cloud projects." },
        { status: 400 }
      );
    }

    const body = (await request.json().catch(() => ({}))) as {
      isPublic?: boolean;
      name?: string;
    };

    const hasIsPublic = typeof body.isPublic === "boolean";
    const trimmedName =
      typeof body.name === "string" ? body.name.trim().slice(0, 120) : "";
    const hasName = typeof body.name === "string";

    if (!hasIsPublic && !hasName) {
      return NextResponse.json(
        { error: "Provide `name` or boolean `isPublic`." },
        { status: 400 }
      );
    }

    if (hasName && trimmedName.length < 1) {
      return NextResponse.json(
        { error: "Project name cannot be empty." },
        { status: 400 }
      );
    }

    const supabase = await createServerSupabaseClient();
    if (!supabase) {
      return NextResponse.json(
        { error: "Supabase is not configured." },
        { status: 400 }
      );
    }

    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { data: existing, error: fetchErr } = await supabase
      .from("projects")
      .select("name, spec_json")
      .eq("id", id)
      .eq("user_id", user.id)
      .single();

    if (fetchErr || !existing) {
      return NextResponse.json({ error: "Project not found." }, { status: 404 });
    }

    const updatePayload: Record<string, unknown> = {
      updated_at: new Date().toISOString(),
    };

    if (hasName) {
      updatePayload.name = trimmedName;
    }

    if (hasIsPublic) {
      const nextSpec =
        existing.spec_json && typeof existing.spec_json === "object"
          ? { ...(existing.spec_json as Record<string, unknown>) }
          : {};
      nextSpec.isPublic = body.isPublic;
      if (body.isPublic) {
        nextSpec.publishedAt = new Date().toISOString();
      }
      updatePayload.spec_json = nextSpec;
    }

    const { error: updateErr } = await supabase
      .from("projects")
      .update(updatePayload)
      .eq("id", id)
      .eq("user_id", user.id);

    if (updateErr) {
      return NextResponse.json({ error: updateErr.message }, { status: 500 });
    }

    return NextResponse.json({
      ok: true,
      id,
      name: hasName ? trimmedName : existing.name,
      isPublic: hasIsPublic ? body.isPublic : undefined,
    });
  } catch (error) {
    console.error("Project PATCH error:", error);
    return NextResponse.json(
      {
        error:
          error instanceof Error ? error.message : "Failed to update project.",
      },
      { status: 500 }
    );
  }
}
