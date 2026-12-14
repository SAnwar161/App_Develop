"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Cpu,
  Eye,
  FolderGit2,
  Loader2,
  RefreshCw,
  Shield,
  Trash2,
  Users,
} from "lucide-react";

interface AdminOverviewSummary {
  totalUsers: number;
  proUsers: number;
  hostingUsers?: number;
  totalApps: number;
  deployedApps: number;
  activeVercelProjects: number;
  expiredTrialsPending: number;
}

interface ProviderUsageRow {
  provider: string;
  creditsBurned: number;
  totalTokens: number;
  runs: number;
}

interface AdminUserRow {
  id: string;
  email: string | null;
  plan: string;
  credit_balance: number;
  trial_ends_at: string | null;
  vercel_project_id: string | null;
  vercel_project_name: string | null;
  created_at: string;
  appCount: number;
  deployedCount: number;
  expiredTrial: boolean;
}

interface AdminOverviewData {
  summary: AdminOverviewSummary;
  cron?: {
    configured: boolean;
    schedule: string;
    path: string;
  };
  providerUsage: ProviderUsageRow[];
  users: AdminUserRow[];
}

interface CleanupActionResult {
  dryRun: boolean;
  matchedUsers?: number;
  targets?: Array<{
    id: string;
    email: string;
    vercel_project_name: string | null;
    trial_ends_at: string | null;
  }>;
  cleanedCount?: number;
  results?: Array<{
    userId: string;
    vercelProjectId: string;
    deleted: boolean;
    error?: string;
  }>;
}

function formatDate(iso: string | null): string {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleDateString(undefined, {
      month: "short",
      day: "numeric",
      year: "numeric",
    });
  } catch {
    return iso;
  }
}

export function AdminDashboardClient({ adminEmail }: { adminEmail: string }) {
  const [data, setData] = useState<AdminOverviewData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionBusy, setActionBusy] = useState<string | null>(null);
  const [confirmRunAll, setConfirmRunAll] = useState(false);
  const [confirmUserId, setConfirmUserId] = useState<string | null>(null);
  const [cleanupOutput, setCleanupOutput] = useState<CleanupActionResult | null>(
    null
  );
  const [actionError, setActionError] = useState<string | null>(null);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/overview", { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json?.error || `HTTP ${res.status}`);
      }
      setData(json as AdminOverviewData);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load overview.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  async function triggerCleanup(opts: { dryRun: boolean; userId?: string }) {
    const key = opts.userId
      ? `user:${opts.userId}`
      : opts.dryRun
        ? "dry-run"
        : "run-all";
    setActionBusy(key);
    setActionError(null);
    setCleanupOutput(null);

    try {
      const res = await fetch("/api/admin/overview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(opts),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json?.error || `HTTP ${res.status}`);
      }
      setCleanupOutput(json as CleanupActionResult);
      setConfirmRunAll(false);
      setConfirmUserId(null);
      if (!opts.dryRun) {
        await loadOverview();
      }
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Cleanup action failed."
      );
    } finally {
      setActionBusy(null);
    }
  }

  const maxProviderCredits = Math.max(
    1,
    ...(data?.providerUsage.map((p) => p.creditsBurned) ?? [1])
  );

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
      {/* Header */}
      <div className="mb-8 flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="mb-1 inline-flex items-center gap-1.5 rounded-full border border-indigo-500/30 bg-indigo-500/10 px-2.5 py-0.5 text-xs font-medium text-indigo-300">
            <Shield className="h-3.5 w-3.5" />
            Platform Operations
          </div>
          <h1 className="text-2xl font-semibold tracking-tight text-white">
            Admin Dashboard
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Signed in as <span className="text-slate-200">{adminEmail}</span> ·
            Manage 1-Vercel-Project-per-User containers, AI burn, and trial
            cleanup.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void loadOverview()}
          disabled={loading}
          className="inline-flex items-center gap-2 rounded-lg border border-border bg-panel px-3.5 py-2 text-sm text-slate-200 transition hover:border-slate-500 hover:text-white disabled:opacity-50"
        >
          <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
          Refresh
        </button>
      </div>

      {error && (
        <div className="mb-6 flex items-center gap-2 rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {loading && !data ? (
        <div className="flex items-center justify-center rounded-2xl border border-border bg-panel/60 py-20 text-slate-400">
          <Loader2 className="mr-2 h-5 w-5 animate-spin" />
          Loading platform metrics...
        </div>
      ) : data ? (
        <div className="space-y-6">
          {/* 4 KPI Cards */}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-2xl border border-border bg-panel p-5">
              <div className="flex items-center justify-between text-xs font-medium text-slate-400">
                <span>Total Users</span>
                <Users className="h-4 w-4 text-indigo-400" />
              </div>
              <div className="mt-2 text-2xl font-semibold text-white">
                {data.summary.totalUsers}
              </div>
              <div className="mt-1 text-xs text-slate-400">
                {data.summary.proUsers} Pro · {data.summary.hostingUsers ?? 0} Hosting ·{" "}
                {Math.max(
                  0,
                  data.summary.totalUsers -
                    data.summary.proUsers -
                    (data.summary.hostingUsers ?? 0)
                )}{" "}
                Free
              </div>
            </div>

            <div className="rounded-2xl border border-border bg-panel p-5">
              <div className="flex items-center justify-between text-xs font-medium text-slate-400">
                <span>Generated Apps</span>
                <Activity className="h-4 w-4 text-emerald-400" />
              </div>
              <div className="mt-2 text-2xl font-semibold text-white">
                {data.summary.totalApps}
              </div>
              <div className="mt-1 text-xs text-slate-400">
                {data.summary.deployedApps} live on Vercel
              </div>
            </div>

            <div className="rounded-2xl border border-border bg-panel p-5">
              <div className="flex items-center justify-between text-xs font-medium text-slate-400">
                <span>Vercel User Projects</span>
                <FolderGit2 className="h-4 w-4 text-sky-400" />
              </div>
              <div className="mt-2 text-2xl font-semibold text-white">
                {data.summary.activeVercelProjects}
              </div>
              <div className="mt-1 text-xs text-slate-400">
                1 grouped Vercel project per user ID
              </div>
            </div>

            <div className="rounded-2xl border border-border bg-panel p-5">
              <div className="flex items-center justify-between text-xs font-medium text-slate-400">
                <span>Expired Trials Pending</span>
                <AlertTriangle
                  className={`h-4 w-4 ${
                    data.summary.expiredTrialsPending > 0
                      ? "text-amber-400"
                      : "text-slate-500"
                  }`}
                />
              </div>
              <div className="mt-2 text-2xl font-semibold text-white">
                {data.summary.expiredTrialsPending}
              </div>
              <div className="mt-1 text-xs text-slate-400">
                Eligible for 1-call Vercel teardown
              </div>
            </div>
          </div>

          {/* Middle row: Provider Burn + Trial Cleanup Control Panel */}
          <div className="grid gap-6 lg:grid-cols-2">
            {/* Provider Usage Breakdown */}
            <div className="rounded-2xl border border-border bg-panel p-5">
              <div className="mb-4 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Cpu className="h-4 w-4 text-indigo-400" />
                  <h2 className="text-sm font-semibold text-white">
                    AI Engine Usage (Recent 500 Runs)
                  </h2>
                </div>
                <span className="text-xs text-slate-400">
                  Auto (RouteLLM)
                </span>
              </div>

              {data.providerUsage.length === 0 ? (
                <p className="rounded-xl border border-border/70 bg-surface/50 p-4 text-xs text-slate-400">
                  No credit ledger entries recorded yet. Runs appear here once
                  generations log token usage.
                </p>
              ) : (
                <div className="space-y-3.5">
                  {data.providerUsage.map((row) => {
                    const pct = Math.max(
                      6,
                      Math.round((row.creditsBurned / maxProviderCredits) * 100)
                    );
                    const barColor = "bg-indigo-500";
                    return (
                      <div key={row.provider}>
                        <div className="mb-1 flex items-center justify-between text-xs">
                          <span className="font-medium text-slate-200">
                            {row.provider}
                          </span>
                          <span className="text-slate-400">
                            {row.creditsBurned} credits ·{" "}
                            {row.totalTokens.toLocaleString()} tokens ·{" "}
                            {row.runs} runs
                          </span>
                        </div>
                        <div className="h-2 w-full overflow-hidden rounded-full bg-surface">
                          <div
                            className={`h-full rounded-full ${barColor}`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Trial Cleanup Control Panel */}
            <div className="rounded-2xl border border-border bg-panel p-5">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Trash2 className="h-4 w-4 text-amber-400" />
                  <h2 className="text-sm font-semibold text-white">
                    Expired Trial Teardown
                  </h2>
                </div>
                {data.cron && (
                  <span
                    className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                      data.cron.configured
                        ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-300"
                        : "border-amber-500/35 bg-amber-500/10 text-amber-200"
                    }`}
                  >
                    <CheckCircle2 className="h-3 w-3" />
                    {data.cron.configured
                      ? `Nightly Cron Armed (${data.cron.schedule})`
                      : "Set CRON_SECRET in Vercel to arm nightly cron"}
                  </span>
                )}
              </div>
              <p className="mb-4 text-xs leading-relaxed text-slate-400">
                Deletes the single grouped Vercel project (
                <code className="text-slate-300">appforge-u-&lt;id&gt;</code>)
                for free-tier users whose trial has expired, taking down all of
                their hosted deployments in 1 API call while keeping their
                Supabase code snapshots intact.
              </p>

              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  disabled={actionBusy !== null}
                  onClick={() => void triggerCleanup({ dryRun: true })}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface px-3.5 py-2 text-xs font-medium text-slate-200 transition hover:border-slate-500 hover:text-white disabled:opacity-50"
                >
                  {actionBusy === "dry-run" ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Eye className="h-3.5 w-3.5" />
                  )}
                  Preview Expired Trials (Dry Run)
                </button>

                {!confirmRunAll ? (
                  <button
                    type="button"
                    disabled={actionBusy !== null}
                    onClick={() => setConfirmRunAll(true)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-500/15 px-3.5 py-2 text-xs font-medium text-rose-200 transition hover:bg-rose-500/25 disabled:opacity-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Run Cleanup Now
                  </button>
                ) : (
                  <div className="inline-flex items-center gap-2 rounded-lg border border-rose-500/50 bg-rose-500/10 px-2.5 py-1.5 text-xs">
                    <span className="text-rose-200">Delete expired?</span>
                    <button
                      type="button"
                      disabled={actionBusy !== null}
                      onClick={() => void triggerCleanup({ dryRun: false })}
                      className="rounded bg-rose-600 px-2 py-0.5 font-medium text-white hover:bg-rose-500 disabled:opacity-50"
                    >
                      {actionBusy === "run-all" ? "Running..." : "Confirm"}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmRunAll(false)}
                      className="text-slate-400 hover:text-white"
                    >
                      Cancel
                    </button>
                  </div>
                )}
              </div>

              {actionError && (
                <div className="mt-4 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
                  {actionError}
                </div>
              )}

              {cleanupOutput && (
                <div className="mt-4 rounded-xl border border-border bg-surface/80 p-3 text-xs">
                  <div className="mb-1.5 flex items-center gap-1.5 font-medium text-emerald-300">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    {cleanupOutput.dryRun
                      ? `Dry Run: ${cleanupOutput.matchedUsers ?? 0} expired user project(s) matched`
                      : `Cleanup Complete: ${cleanupOutput.cleanedCount ?? 0} Vercel project(s) deleted`}
                  </div>
                  <pre className="max-h-40 overflow-auto whitespace-pre-wrap break-all font-mono text-[11px] text-slate-300">
                    {JSON.stringify(cleanupOutput, null, 2)}
                  </pre>
                </div>
              )}
            </div>
          </div>

          {/* Users & Grouped Vercel Projects Table */}
          <div className="overflow-hidden rounded-2xl border border-border bg-panel">
            <div className="flex items-center justify-between border-b border-border px-5 py-4">
              <div>
                <h2 className="text-sm font-semibold text-white">
                  Users &amp; Grouped Vercel Projects
                </h2>
                <p className="text-xs text-slate-400">
                  Showing up to 100 most recent users with app counts and
                  1-click Vercel teardown.
                </p>
              </div>
              <span className="rounded-full bg-surface px-2.5 py-1 text-xs text-slate-300">
                {data.users.length} users
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-border bg-surface/60 text-slate-400">
                  <tr>
                    <th className="px-4 py-3 font-medium">User</th>
                    <th className="px-4 py-3 font-medium">Plan</th>
                    <th className="px-4 py-3 font-medium">Credits</th>
                    <th className="px-4 py-3 font-medium">Apps</th>
                    <th className="px-4 py-3 font-medium">Trial Ends</th>
                    <th className="px-4 py-3 font-medium">Vercel Project</th>
                    <th className="px-4 py-3 text-right font-medium">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {data.users.length === 0 ? (
                    <tr>
                      <td
                        colSpan={7}
                        className="px-4 py-8 text-center text-slate-400"
                      >
                        No user profiles found yet.
                      </td>
                    </tr>
                  ) : (
                    data.users.map((u) => {
                      const hasVercel = Boolean(u.vercel_project_id);
                      const isConfirming = confirmUserId === u.id;
                      const isBusy = actionBusy === `user:${u.id}`;

                      return (
                        <tr
                          key={u.id}
                          className="transition hover:bg-surface/40"
                        >
                          <td className="px-4 py-3">
                            <div className="font-medium text-slate-100">
                              {u.email || "Unknown email"}
                            </div>
                            <div className="font-mono text-[10px] text-slate-500">
                              {u.id.slice(0, 8)}…
                            </div>
                          </td>
                          <td className="px-4 py-3">
                            <span
                              className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-medium capitalize ${
                                u.plan === "pro"
                                  ? "bg-indigo-500/20 text-indigo-300"
                                  : "bg-slate-700/60 text-slate-300"
                              }`}
                            >
                              {u.plan}
                            </span>
                          </td>
                          <td className="px-4 py-3 font-mono text-slate-200">
                            {u.credit_balance}
                          </td>
                          <td className="px-4 py-3 text-slate-300">
                            {u.appCount} total
                            {u.deployedCount > 0 && (
                              <span className="ml-1.5 text-emerald-400">
                                ({u.deployedCount} live)
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-3">
                            <span
                              className={
                                u.expiredTrial
                                  ? "font-medium text-amber-300"
                                  : "text-slate-400"
                              }
                            >
                              {formatDate(u.trial_ends_at)}
                            </span>
                            {u.expiredTrial && (
                              <span className="ml-1.5 rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] text-amber-300">
                                Expired
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-3 font-mono text-[11px] text-slate-300">
                            {u.vercel_project_name ? (
                              <span>{u.vercel_project_name}</span>
                            ) : (
                              <span className="text-slate-500">None</span>
                            )}
                          </td>
                          <td className="px-4 py-3 text-right">
                            {!hasVercel ? (
                              <span className="text-slate-500">—</span>
                            ) : isConfirming ? (
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  disabled={actionBusy !== null}
                                  onClick={() =>
                                    void triggerCleanup({
                                      dryRun: false,
                                      userId: u.id,
                                    })
                                  }
                                  className="rounded bg-rose-600 px-2 py-1 text-[11px] font-medium text-white hover:bg-rose-500 disabled:opacity-50"
                                >
                                  {isBusy ? "Deleting..." : "Confirm"}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmUserId(null)}
                                  className="rounded border border-border px-2 py-1 text-[11px] text-slate-300 hover:text-white"
                                >
                                  Cancel
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                disabled={actionBusy !== null}
                                onClick={() => setConfirmUserId(u.id)}
                                className="inline-flex items-center gap-1 rounded-lg border border-rose-500/35 bg-rose-500/10 px-2.5 py-1 text-[11px] font-medium text-rose-200 transition hover:bg-rose-500/20 disabled:opacity-50"
                              >
                                <Trash2 className="h-3 w-3" />
                                Tear Down
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
