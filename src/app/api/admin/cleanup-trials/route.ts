import { NextResponse } from "next/server";
import { z } from "zod";
import {
  deleteUserVercelProject,
  isVercelConfigured,
} from "@/lib/deploy/vercel";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";

const cleanupSchema = z.object({
  dryRun: z.boolean().default(true),
  userId: z.string().uuid().optional(),
});

function isAuthorized(request: Request): boolean {
  const authHeader = request.headers.get("authorization") || "";
  const token = authHeader.replace(/^Bearer\s+/i, "").trim();
  const validSecrets = [
    process.env.CRON_SECRET?.trim(),
    process.env.ADMIN_CLEANUP_SECRET?.trim(),
    process.env.SUPABASE_SERVICE_ROLE_KEY?.trim(),
  ].filter(Boolean);

  return Boolean(token && validSecrets.includes(token));
}

async function runCleanup(options: { dryRun: boolean; userId?: string }) {
  if (!isVercelConfigured()) {
    return NextResponse.json(
      { error: "VERCEL_API_TOKEN is not configured." },
      { status: 400 }
    );
  }

  const admin = createAdminSupabaseClient();
  if (!admin) {
    return NextResponse.json(
      { error: "Supabase admin credentials are not configured." },
      { status: 400 }
    );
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
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const usersToClean = targets ?? [];

  if (options.dryRun) {
    return NextResponse.json({
      dryRun: true,
      matchedUsers: usersToClean.length,
      targets: usersToClean,
    });
  }

  const results: Array<{
    userId: string;
    vercelProjectId: string;
    deleted: boolean;
    error?: string;
  }> = [];

  for (const profile of usersToClean) {
    const vpId = profile.vercel_project_id as string;
    try {
      // One single Vercel API call removes the user's project + all apps under it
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

  return NextResponse.json({
    dryRun: false,
    cleanedCount: results.filter((r) => r.deleted).length,
    results,
  });
}

/**
 * Vercel Cron entrypoint (GET /api/admin/cleanup-trials).
 * Runs nightly at 03:00 UTC via vercel.json using Authorization: Bearer $CRON_SECRET.
 */
export async function GET(request: Request) {
  if (!isAuthorized(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { searchParams } = new URL(request.url);
  const dryRun = searchParams.get("dryRun") === "true";
  return runCleanup({ dryRun });
}

/**
 * Manual / Admin API entrypoint (POST /api/admin/cleanup-trials).
 * Supports { dryRun: true } preview or { dryRun: false, userId: "..." } single-user offboarding.
 */
export async function POST(request: Request) {
  if (!isAuthorized(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await request.json().catch(() => ({}));
    const parsed = cleanupSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid cleanup payload." },
        { status: 400 }
      );
    }
    return runCleanup(parsed.data);
  } catch (error) {
    console.error("Trial cleanup error:", error);
    return NextResponse.json(
      {
        error:
          error instanceof Error ? error.message : "Failed to run trial cleanup.",
      },
      { status: 500 }
    );
  }
}
