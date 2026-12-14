import Link from "next/link";
import { TopNav } from "@/components/TopNav";
import { ProjectCard } from "@/components/dashboard/ProjectCard";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import type { ProjectRecord } from "@/lib/types";
import {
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

  if (supabase) {
    const {
      data: { user },
    } = await supabase.auth.getUser();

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

            <Link
              href="/"
              className="inline-flex items-center gap-1.5 rounded-xl bg-accent px-4 py-2 text-sm font-semibold text-white transition hover:bg-accent-hover"
            >
              <Plus className="h-4 w-4" />
              New App
            </Link>
          </div>
        </div>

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
              <ProjectCard key={project.id} project={project} />
            ))}
          </div>
        )}
      </main>
    </div>
  );
}
