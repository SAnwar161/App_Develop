import {
  deleteUserVercelProject,
  isVercelConfigured,
} from "@/lib/deploy/vercel";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";

export interface TrialCleanupTarget {
  id: string;
  email: string;
  plan: string;
  trial_ends_at: string | null;
  vercel_project_id: string | null;
  vercel_project_name: string | null;
}

export interface TrialCleanupResponse {
  dryRun: boolean;
  matchedUsers?: number;
  targets?: TrialCleanupTarget[];
  cleanedCount?: number;
  results?: Array<{
    userId: string;
    vercelProjectId: string;
    deleted: boolean;
    error?: string;
  }>;
}

export async function runTrialCleanup(options: {
  dryRun: boolean;
  userId?: string;
}): Promise<{ ok: true; data: TrialCleanupResponse } | { ok: false; status: number; error: string }> {
  if (!isVercelConfigured()) {
    return {
      ok: false,
      status: 400,
      error: "VERCEL_API_TOKEN is not configured.",
    };
  }

  const admin = createAdminSupabaseClient();
  if (!admin) {
    return {
      ok: false,
      status: 400,
      error: "Supabase admin credentials are not configured.",
    };
  }

  let query = admin
    .from("profiles")
    .select(
      "id, email, plan, trial_ends_at, vercel_project_id, vercel_project_name"
    )
    .not("vercel_project_id", "is", null);

  if (options.userId) {
    query = query.eq("id", options.userId);
  } else {
    query = query
      .eq("plan", "free")
      .lt("trial_ends_at", new Date().toISOString());
  }

  const { data: targets, error } = await query;
  if (error) {
    return { ok: false, status: 500, error: error.message };
  }

  const usersToClean = (targets as TrialCleanupTarget[] | null) ?? [];

  if (options.dryRun) {
    return {
      ok: true,
      data: {
        dryRun: true,
        matchedUsers: usersToClean.length,
        targets: usersToClean,
      },
    };
  }

  const results: NonNullable<TrialCleanupResponse["results"]> = [];

  for (const profile of usersToClean) {
    const vpId = profile.vercel_project_id as string;
    try {
      await deleteUserVercelProject(vpId);

      await admin
        .from("profiles")
        .update({
          vercel_project_id: null,
          vercel_project_name: null,
          updated_at: new Date().toISOString(),
        })
        .eq("id", profile.id);

      await admin
        .from("projects")
        .update({
          vercel_deployment_id: null,
          deploy_alias: null,
          deploy_url: null,
          status: "ready",
          updated_at: new Date().toISOString(),
        })
        .eq("user_id", profile.id);

      results.push({ userId: profile.id, vercelProjectId: vpId, deleted: true });
    } catch (err) {
      results.push({
        userId: profile.id,
        vercelProjectId: vpId,
        deleted: false,
        error: err instanceof Error ? err.message : "Delete failed",
      });
    }
  }

  return {
    ok: true,
    data: {
      dryRun: false,
      cleanedCount: results.filter((r) => r.deleted).length,
      results,
    },
  };
}
