import { NextResponse } from "next/server";
import { getAdminAccess } from "@/lib/admin/auth";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type ServerSupabase = NonNullable<
  Awaited<ReturnType<typeof createServerSupabaseClient>>
>;

export type AuthGuardResult =
  | {
      ok: true;
      supabase: ServerSupabase | null;
      userId: string | null;
      userEmail: string | null;
      isAdmin: boolean;
    }
  | {
      ok: false;
      response: NextResponse;
    };

/**
 * Requires an authenticated Supabase user whenever Supabase is configured.
 * Falls back gracefully to local-dev mode only when Supabase env vars are absent.
 */
export async function requireAuthenticatedUser(
  message = "Please sign in to build, run cloud sandboxes, or deploy apps."
): Promise<AuthGuardResult> {
  const supabase = await createServerSupabaseClient();
  if (!supabase) {
    return {
      ok: true,
      supabase: null,
      userId: null,
      userEmail: null,
      isAdmin: true,
    };
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: message, code: "AUTH_REQUIRED" },
        { status: 401 }
      ),
    };
  }

  const adminAccess = await getAdminAccess();
  return {
    ok: true,
    supabase,
    userId: user.id,
    userEmail: user.email ?? null,
    isAdmin: adminAccess.isAdmin,
  };
}

export type OwnershipCheckResult =
  | {
      ok: true;
      project: {
        id: string;
        sandbox_id: string | null;
        snapshot_key: string | null;
        vercel_deployment_id: string | null;
      } | null;
    }
  | {
      ok: false;
      response: NextResponse;
    };

/**
 * Verifies that the authenticated user owns the requested projectId and/or sandboxId.
 * Prevents IDOR attacks where a user passes another user's sandboxId or projectId.
 */
export async function verifyProjectAndSandboxOwnership(params: {
  supabase: ServerSupabase | null;
  userId: string | null;
  isAdmin: boolean;
  projectId?: string | null;
  sandboxId?: string | null;
  /** Set true for boot/chat where sandboxId may be newly created or stale */
  allowUnlinkedSandbox?: boolean;
}): Promise<OwnershipCheckResult> {
  const {
    supabase,
    userId,
    isAdmin,
    projectId,
    sandboxId,
    allowUnlinkedSandbox = false,
  } = params;

  if (!supabase || !userId) {
    return { ok: true, project: null };
  }

  // 1. If projectId is provided, verify the user owns it
  if (projectId) {
    if (!UUID_REGEX.test(projectId)) {
      if (isAdmin) return { ok: true, project: null };
      return {
        ok: false,
        response: NextResponse.json(
          { error: "Invalid project ID." },
          { status: 400 }
        ),
      };
    }

    const query = supabase
      .from("projects")
      .select("id, sandbox_id, snapshot_key, vercel_deployment_id")
      .eq("id", projectId);

    if (!isAdmin) {
      query.eq("user_id", userId);
    }

    const { data: project } = await query.maybeSingle();
    if (!project) {
      return {
        ok: false,
        response: NextResponse.json(
          { error: "Project not found or access denied." },
          { status: 403 }
        ),
      };
    }

    if (
      !allowUnlinkedSandbox &&
      sandboxId &&
      project.sandbox_id &&
      project.sandbox_id !== sandboxId &&
      !isAdmin
    ) {
      return {
        ok: false,
        response: NextResponse.json(
          { error: "Sandbox does not belong to this project." },
          { status: 403 }
        ),
      };
    }

    return { ok: true, project };
  }

  // 2. If only sandboxId is provided, verify a project owned by this user has that sandbox_id
  if (sandboxId) {
    if (isAdmin) {
      return { ok: true, project: null };
    }

    const { data: project } = await supabase
      .from("projects")
      .select("id, sandbox_id, snapshot_key, vercel_deployment_id")
      .eq("sandbox_id", sandboxId)
      .eq("user_id", userId)
      .maybeSingle();

    if (!project) {
      return {
        ok: false,
        response: NextResponse.json(
          { error: "Sandbox not found or access denied." },
          { status: 403 }
        ),
      };
    }

    return { ok: true, project };
  }

  return { ok: true, project: null };
}
