import { NextResponse } from "next/server";
import { z } from "zod";
import { getAdminAccess } from "@/lib/admin/auth";
import { runTrialCleanup } from "@/lib/admin/cleanup";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";

const actionSchema = z.object({
  dryRun: z.boolean().default(true),
  userId: z.string().uuid().optional(),
});

export async function GET() {
  const access = await getAdminAccess();
  if (!access.isAdmin) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const admin = createAdminSupabaseClient();
  if (!admin) {
    return NextResponse.json(
      { error: "Supabase admin client not configured." },
      { status: 500 }
    );
  }

  const [{ data: profiles }, { data: projects }, { data: ledger }] =
    await Promise.all([
      admin
        .from("profiles")
        .select(
          "id, email, plan, credit_balance, trial_ends_at, vercel_project_id, vercel_project_name, created_at"
        )
        .order("created_at", { ascending: false })
        .limit(100),
      admin
        .from("projects")
        .select("id, user_id, name, status, deploy_url, updated_at")
        .order("updated_at", { ascending: false })
        .limit(200),
      admin
        .from("credit_ledger")
        .select("provider, model, input_tokens, output_tokens, credits_delta")
        .order("created_at", { ascending: false })
        .limit(500),
    ]);

  const userRows = profiles ?? [];
  const projectRows = projects ?? [];
  const ledgerRows = ledger ?? [];

  const now = Date.now();
  const appCountByUser = new Map<string, number>();
  const deployedCountByUser = new Map<string, number>();

  for (const p of projectRows) {
    appCountByUser.set(p.user_id, (appCountByUser.get(p.user_id) ?? 0) + 1);
    if (p.deploy_url) {
      deployedCountByUser.set(
        p.user_id,
        (deployedCountByUser.get(p.user_id) ?? 0) + 1
      );
    }
  }

  const providerUsageMap = new Map<
    string,
    { provider: string; creditsBurned: number; totalTokens: number; runs: number }
  >();

  for (const row of ledgerRows) {
    if (row.credits_delta >= 0) continue;
    const key = "Auto (RouteLLM)";
    const existing = providerUsageMap.get(key) ?? {
      provider: key,
      creditsBurned: 0,
      totalTokens: 0,
      runs: 0,
    };
    existing.creditsBurned += Math.abs(row.credits_delta);
    existing.totalTokens += (row.input_tokens ?? 0) + (row.output_tokens ?? 0);
    existing.runs += 1;
    providerUsageMap.set(key, existing);
  }

  const users = userRows.map((u) => {
    const expiredTrial =
      u.plan === "free" &&
      Boolean(u.vercel_project_id) &&
      Boolean(u.trial_ends_at) &&
      new Date(u.trial_ends_at as string).getTime() < now;
    return {
      ...u,
      appCount: appCountByUser.get(u.id) ?? 0,
      deployedCount: deployedCountByUser.get(u.id) ?? 0,
      expiredTrial,
    };
  });

  return NextResponse.json({
    summary: {
      totalUsers: users.length,
      proUsers: users.filter((u) => u.plan === "pro").length,
      hostingUsers: users.filter((u) => u.plan === "hosting").length,
      totalApps: projectRows.length,
      deployedApps: projectRows.filter((p) => Boolean(p.deploy_url)).length,
      activeVercelProjects: users.filter((u) => Boolean(u.vercel_project_id))
        .length,
      expiredTrialsPending: users.filter((u) => u.expiredTrial).length,
    },
    cron: {
      configured: Boolean(process.env.CRON_SECRET?.trim()),
      schedule: "Daily at 03:00 UTC (0 3 * * *)",
      path: "/api/admin/cleanup-trials",
    },
    providerUsage: Array.from(providerUsageMap.values()).sort(
      (a, b) => b.creditsBurned - a.creditsBurned
    ),
    users,
  });
}

export async function POST(request: Request) {
  const access = await getAdminAccess();
  if (!access.isAdmin) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const body = await request.json().catch(() => ({}));
  const parsed = actionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }

  const result = await runTrialCleanup(parsed.data);
  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: result.status });
  }
  return NextResponse.json(result.data);
}
