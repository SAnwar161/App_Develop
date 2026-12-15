import Link from "next/link";
import { TopNav } from "@/components/TopNav";
import { ImportLocalAppButton } from "@/components/dashboard/ImportLocalAppButton";
import { ProjectCard } from "@/components/dashboard/ProjectCard";
import { getAdminAccess } from "@/lib/admin/auth";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import type { ProjectRecord } from "@/lib/types";
import {
  AlertTriangle,
  Coins,
  FolderKanban,
  Globe,
  Plus,
  Sparkles,
} from "lucide-react";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const supabase = await createServerSupabaseClient();
  let projects: ProjectRecord[] = [];
  let creditBalance = 5000;
  let userEmail: string | null = null;
  let vercelProjectName: string | null = null;
  let plan = "free";
  let trialEndsAt: string | null = null;
  let isAdmin = false;

  if (supabase) {
    const [{ data: authData }, adminAccess] = await Promise.all([
      supabase.auth.getUser(),
      getAdminAccess(),
    ]);
    const user = authData.user;
    isAdmin = adminAccess.isAdmin;

    if (user) {
      userEmail = user.email ?? null;
      const [{ data: projectRows }, { data: profile }] = await Promise.all([
        supabase
          .from("projects")
          .select(
            "id, name, initial_prompt, status, preview_url, deploy_url, spec_json, updated_at"
          )
          .order("updated_at", { ascending: false }),
        supabase
          .from("profiles")
          .select("credit_balance, plan, vercel_project_name, trial_ends_at")
          .eq("id", user.id)
          .single(),
      ]);

      projects = (projectRows as ProjectRecord[] | null) ?? [];
      if (profile) {
        if (typeof profile.credit_balance === "number") {
          creditBalance = profile.credit_balance;
        }
        plan = profile.plan ?? "free";
        vercelProjectName = profile.vercel_project_name ?? null;
        trialEndsAt = profile.trial_ends_at ?? null;
      }
    }
  }

  const deployedCount = projects.filter((p) => Boolean(p.deploy_url)).length;
  const trialDaysLeft =
    plan === "free" && trialEndsAt
      ? Math.ceil(
          (new Date(trialEndsAt).getTime() - Date.now()) / (1000 * 60 * 60 * 24)
        )
      : null;
  const showTrialBanner =
    Boolean(userEmail) &&
    plan === "free" &&
    trialDaysLeft !== null &&
    (trialDaysLeft <= 0 || (trialDaysLeft <= 7 && (deployedCount > 0 || Boolean(vercelProjectName))));

  return (
    <div className="flex min-h-screen flex-col">
      <TopNav />

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-10 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-white">Your Projects</h1>
            <p className="mt-1 text-xs text-slate-400">
              {userEmail
                ? `Signed in as ${userEmail} (${plan.toUpperCase()}${
                    plan === "free" && trialEndsAt
                      ? ` • trial ends ${new Date(trialEndsAt).toLocaleDateString()}`
                      : ""
                  })`
                : "Sign in to sync projects, snapshots, and grouped Vercel deployments."}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {vercelProjectName && (
              <div
                className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-300"
                title="All of your deployed apps live under this single Vercel Project"
              >
                <Globe className="h-3.5 w-3.5" />
                <span className="font-mono">{vercelProjectName}</span>
              </div>
            )}

            <Link
              href="/billing"
              className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-panel px-3 py-2 text-xs text-slate-300 transition hover:border-indigo-500/50 hover:text-white"
            >
              <Coins className="h-4 w-4 text-amber-400" />
              <span>{creditBalance.toLocaleString()} credits</span>
            </Link>

            {isAdmin && <ImportLocalAppButton />}

            <Link
              href="/"
              className="inline-flex items-center gap-1.5 rounded-xl bg-accent px-4 py-2 text-sm font-semibold text-white transition hover:bg-accent-hover"
            >
              <Plus className="h-4 w-4" />
              New App
            </Link>
          </div>
        </div>

        {/* Free Hosting Trial Countdown / Win-Back Banner */}
        {showTrialBanner && trialDaysLeft !== null && (
          <div
            className={`mt-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 text-xs ${
              trialDaysLeft <= 0
                ? "border-rose-500/40 bg-rose-500/10 text-rose-100"
                : "border-amber-500/40 bg-amber-500/10 text-amber-100"
            }`}
          >
            <div className="flex items-start gap-2.5">
              <AlertTriangle
                className={`mt-0.5 h-4 w-4 shrink-0 ${
                  trialDaysLeft <= 0 ? "text-rose-400" : "text-amber-300"
                }`}
              />
              <div>
                <p className="font-semibold">
                  {trialDaysLeft <= 0
                    ? "Your free hosting trial has ended"
                    : `Your free hosting trial ends in ${trialDaysLeft} day${
                        trialDaysLeft === 1 ? "" : "s"
                      }`}
                </p>
                <p className="mt-0.5 opacity-90">
                  {trialDaysLeft <= 0
                    ? "Live Vercel deployments on expired free accounts are paused during nightly cleanup (your saved code snapshots remain safe). Upgrade to Keep Apps Live ($9/mo) to stay online permanently."
                    : "Upgrade to Keep Apps Live ($9/mo) or Pro Studio ($19/mo) so your deployed apps and custom domains stay permanently online."}
                </p>
              </div>
            </div>
            <Link
              href="/billing"
              className="shrink-0 rounded-lg bg-accent px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-accent-hover"
            >
              Keep Apps Live ($9/mo) →
            </Link>
          </div>
        )}

        {/* Guided Next-Step Banner */}
        <div className="mt-6 rounded-xl border border-indigo-500/25 bg-indigo-500/5 px-4 py-2.5 text-xs text-slate-300">
          <strong className="text-indigo-300">Next step:</strong>{" "}
          {!userEmail
            ? "Sign in with Google, GitHub, or email to save your apps, track build credits, and deploy live."
            : projects.length === 0
              ? "Click New App above (or explore the Gallery) to describe your idea and launch your first live workspace."
              : "Click any project card below to keep editing & deploying, click Share to feature it in the Community Gallery, or click New App to build something new."}
        </div>

        {projects.length === 0 ? (
          <div className="mt-10 flex flex-col items-center justify-center rounded-2xl border border-dashed border-border bg-panel/50 px-6 py-16 text-center">
            <FolderKanban className="h-10 w-10 text-slate-500" />
            <h2 className="mt-4 text-base font-semibold text-white">
              No saved projects yet
            </h2>
            <p className="mt-1 max-w-md text-xs text-slate-400">
              Start with a plain-English prompt to run the clarifying interview,
              build in E2B, and deploy under your single Vercel project.
            </p>
            <Link
              href="/"
              className="mt-6 inline-flex items-center gap-2 rounded-xl bg-accent px-4 py-2 text-sm font-semibold text-white transition hover:bg-accent-hover"
            >
              <Sparkles className="h-4 w-4" />
              Create First App
            </Link>
          </div>
        ) : (
          <div className="mt-8 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {projects.map((project) => (
              <ProjectCard
                key={project.id}
                project={project}
                canSellOnMarketplace={isAdmin}
              />
            ))}
          </div>
        )}
      </main>
    </div>
  );
}
