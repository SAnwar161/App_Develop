import { TopNav } from "@/components/TopNav";
import { PromptLauncher } from "@/components/PromptLauncher";
import { getProviderStatus } from "@/lib/ai/models";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { Database, Layers, Rocket, Terminal } from "lucide-react";

export default function HomePage() {
  const ai = getProviderStatus();
  const hasSupabase = isSupabaseConfigured();
  const hasE2B = Boolean(process.env.E2B_API_KEY);
  const hasVercel = Boolean(process.env.VERCEL_API_TOKEN);

  const stackBadges = [
    { label: "Gemini", active: ai.hasGemini },
    { label: "Grok", active: ai.hasGrok },
    { label: "Supabase", active: hasSupabase },
    { label: "E2B Sandbox", active: hasE2B },
    { label: "Vercel Deploy", active: hasVercel },
  ];

  return (
    <div className="flex min-h-screen flex-col">
      <TopNav />

      <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col items-center justify-center px-4 py-14 sm:px-6">
        <div className="mb-5 inline-flex items-center gap-2 rounded-full border border-indigo-500/30 bg-accent-soft px-3.5 py-1 text-xs font-medium text-indigo-300">
          Prompt-to-App Studio • All 4 Phases Live
        </div>

        <h1 className="max-w-3xl text-center text-4xl font-bold tracking-tight text-white sm:text-5xl">
          Turn a prompt into a{" "}
          <span className="bg-gradient-to-r from-indigo-400 via-sky-400 to-emerald-400 bg-clip-text text-transparent">
            full-stack web app
          </span>
        </h1>

        <p className="mt-4 max-w-2xl text-center text-sm text-slate-400 sm:text-base">
          Clarify requirements interactively, route tasks across{" "}
          <strong className="text-slate-200">Gemini &amp; Grok</strong>, run live
          Next.js + Prisma apps in{" "}
          <strong className="text-slate-200">E2B Sandboxes</strong>, and deploy
          to <strong className="text-slate-200">Vercel</strong> in one click.
        </p>

        <div className="mt-8 flex w-full justify-center">
          <PromptLauncher />
        </div>

        {/* Integration status bar */}
        <div className="mt-8 flex flex-wrap items-center justify-center gap-2">
          {stackBadges.map((b) => (
            <span
              key={b.label}
              className="inline-flex items-center gap-1.5 rounded-full border border-border bg-panel px-2.5 py-1 text-[11px] text-slate-300"
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  b.active ? "bg-emerald-400" : "bg-amber-400/70"
                }`}
              />
              {b.label}:{" "}
              <span className="text-slate-400">
                {b.active ? "Connected" : "Pending env"}
              </span>
            </span>
          ))}
        </div>

        {/* 4-step workflow overview */}
        <section className="mt-14 grid w-full max-w-5xl grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[
            {
              icon: Layers,
              title: "1. Smart Interview",
              desc: "Asks 3 quick questions so auth, views, and schema match your intent.",
            },
            {
              icon: Terminal,
              title: "2. Gemini + Grok Loop",
              desc: "RouteLLM-lite picks fast or flagship models automatically per task.",
            },
            {
              icon: Database,
              title: "3. E2B Full-Stack VM",
              desc: "Pre-warmed Next.js + Tailwind + Prisma sandbox with auto-debug.",
            },
            {
              icon: Rocket,
              title: "4. 1-Click Vercel",
              desc: "Push snapshots to production with persistent database & live URL.",
            },
          ].map((item) => (
            <div
              key={item.title}
              className="rounded-xl border border-border bg-panel/70 p-4"
            >
              <item.icon className="h-5 w-5 text-indigo-400" />
              <h2 className="mt-3 text-sm font-semibold text-white">
                {item.title}
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-slate-400">
                {item.desc}
              </p>
            </div>
          ))}
        </section>
      </main>
    </div>
  );
}
