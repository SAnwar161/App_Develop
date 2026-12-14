"use client";

import { useState } from "react";
import {
  ArrowRight,
  BarChart3,
  Bot,
  Database,
  Gamepad2,
  Globe,
  Layers,
  LayoutGrid,
  LayoutTemplate,
  PanelLeftClose,
  Rocket,
  Smartphone,
  Sparkles,
  Terminal,
  X,
} from "lucide-react";
import { PromptLauncher } from "@/components/PromptLauncher";
import {
  APP_TYPE_PRESETS,
  getAppTypePreset,
  type AppBuildType,
  type TemplateItem,
} from "@/lib/app-types";

interface StackBadge {
  label: string;
  active: boolean;
}

interface HomeStudioProps {
  stackBadges: StackBadge[];
}

const TYPE_ICONS: Record<AppBuildType, typeof Globe> = {
  "web-app": Globe,
  "mobile-app": Smartphone,
  "ai-agent": Bot,
  "saas-app": Layers,
  dashboard: BarChart3,
  "landing-page": LayoutTemplate,
  "game-2d-3d": Gamepad2,
};

export function HomeStudio({ stackBadges }: HomeStudioProps) {
  const [templatesOpen, setTemplatesOpen] = useState(false);
  const [appType, setAppType] = useState<AppBuildType>("web-app");
  const [prompt, setPrompt] = useState("");
  const [selectedTemplateId, setSelectedTemplateId] = useState<string | null>(
    null
  );

  const activePreset = getAppTypePreset(appType);

  function handleSelectTemplate(type: AppBuildType, template: TemplateItem) {
    setAppType(type);
    setPrompt(template.prompt);
    setSelectedTemplateId(template.id);
    // Close drawer automatically on smaller screens so the prompt box is visible immediately
    if (typeof window !== "undefined" && window.innerWidth < 1024) {
      setTemplatesOpen(false);
    }
  }

  return (
    <div className="relative flex min-h-[calc(100vh-3.5rem)] flex-1">
      {/* Left-Side "Templates" Tab Trigger (always visible when drawer is closed) */}
      {!templatesOpen && (
        <button
          type="button"
          onClick={() => setTemplatesOpen(true)}
          className="fixed left-0 top-24 z-30 flex items-center gap-2 rounded-r-xl border border-l-0 border-indigo-500/40 bg-panel/95 px-3 py-2.5 text-xs font-semibold text-indigo-200 shadow-lg shadow-black/40 backdrop-blur transition hover:bg-surface hover:text-white"
          title="Browse 35 ready-to-build app & game templates"
        >
          <LayoutGrid className="h-4 w-4 text-indigo-400" />
          <span>Templates</span>
          <span className="rounded-full bg-accent-soft px-1.5 py-0.5 text-[10px] text-indigo-300">
            35
          </span>
        </button>
      )}

      {/* Left-Side Templates Drawer / Sidebar */}
      {templatesOpen && (
        <>
          {/* Mobile backdrop */}
          <div
            onClick={() => setTemplatesOpen(false)}
            className="fixed inset-0 z-30 bg-black/50 backdrop-blur-xs lg:hidden"
          />

          <aside className="fixed inset-y-14 left-0 z-40 flex w-[340px] max-w-[90vw] flex-col border-r border-border bg-panel/98 shadow-2xl lg:sticky lg:top-14 lg:h-[calc(100vh-3.5rem)] lg:w-[340px] lg:shrink-0 lg:shadow-none">
            {/* Drawer Header */}
            <div className="flex items-center justify-between border-b border-border px-4 py-3">
              <div className="flex items-center gap-2">
                <LayoutGrid className="h-4 w-4 text-indigo-400" />
                <span className="text-sm font-semibold text-white">
                  Templates
                </span>
                <span className="rounded-full bg-accent-soft px-2 py-0.5 text-[10px] font-medium text-indigo-300">
                  5 per category
                </span>
              </div>
              <button
                type="button"
                onClick={() => setTemplatesOpen(false)}
                className="rounded-lg p-1 text-slate-400 transition hover:bg-surface hover:text-white"
                title="Collapse Templates panel"
              >
                <PanelLeftClose className="hidden h-4 w-4 lg:block" />
                <X className="h-4 w-4 lg:hidden" />
              </button>
            </div>

            {/* Category Selector Tabs inside Templates Panel */}
            <div className="grid grid-cols-2 gap-1.5 border-b border-border bg-canvas/50 p-2.5">
              {APP_TYPE_PRESETS.map((preset) => {
                const Icon = TYPE_ICONS[preset.id];
                const isActive = appType === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => setAppType(preset.id)}
                    className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-left text-xs font-medium transition ${
                      isActive
                        ? "border-accent bg-accent-soft text-indigo-200"
                        : "border-border bg-panel text-slate-400 hover:border-slate-500 hover:text-slate-200"
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">{preset.label}</span>
                  </button>
                );
              })}
            </div>

            {/* 5 Sample Templates List for Selected Category */}
            <div className="flex-1 space-y-2.5 overflow-y-auto p-3">
              <div className="flex items-center justify-between px-1">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  {activePreset.label} Templates (5)
                </p>
                <span className="text-[10px] text-slate-500">
                  Click to load
                </span>
              </div>

              {activePreset.templates.map((tpl) => {
                const isSelected = selectedTemplateId === tpl.id;
                return (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => handleSelectTemplate(activePreset.id, tpl)}
                    className={`group block w-full rounded-xl border p-3 text-left transition ${
                      isSelected
                        ? "border-accent bg-accent-soft/80"
                        : "border-border bg-surface/70 hover:border-indigo-500/50 hover:bg-surface"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="text-xs font-semibold text-white group-hover:text-indigo-200">
                        {tpl.title}
                      </h3>
                      <ArrowRight className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-500 transition group-hover:translate-x-0.5 group-hover:text-indigo-300" />
                    </div>
                    <p className="mt-1 text-[11px] leading-relaxed text-slate-400">
                      {tpl.summary}
                    </p>
                    <div className="mt-2 flex flex-wrap items-center gap-1">
                      {tpl.tags.map((tag) => (
                        <span
                          key={tag}
                          className="rounded-md border border-border bg-panel px-1.5 py-0.5 text-[10px] text-slate-400"
                        >
                          {tag}
                        </span>
                      ))}
                    </div>
                  </button>
                );
              })}
            </div>
          </aside>
        </>
      )}

      {/* Main Prompt Canvas */}
      <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col items-center justify-center px-4 py-14 sm:px-6">
        <div className="mb-5 inline-flex items-center gap-2 rounded-full border border-indigo-500/30 bg-accent-soft px-3.5 py-1 text-xs font-medium text-indigo-300">
          <Sparkles className="h-3.5 w-3.5" />
          Prompt-to-App Studio • All Phases Live
        </div>

        <h1 className="max-w-3xl text-center text-4xl font-bold tracking-tight text-white sm:text-5xl">
          Turn a prompt into a{" "}
          <span className="bg-gradient-to-r from-indigo-400 via-sky-400 to-emerald-400 bg-clip-text text-transparent">
            full-stack {activePreset.label.toLowerCase()}
          </span>
        </h1>

        <p className="mt-4 max-w-2xl text-center text-sm text-slate-400 sm:text-base">
          Clarify requirements interactively, build with{" "}
          <strong className="text-slate-200">Auto (RouteLLM)</strong>, run live
          full-stack apps &amp; 2D/3D games in{" "}
          <strong className="text-slate-200">E2B Sandboxes</strong>, and deploy
          to <strong className="text-slate-200">Vercel</strong> in one click.
        </p>

        <div className="mt-8 flex w-full justify-center">
          <PromptLauncher
            prompt={prompt}
            onPromptChange={(val) => {
              setPrompt(val);
              if (selectedTemplateId) setSelectedTemplateId(null);
            }}
            appType={appType}
            onAppTypeChange={setAppType}
          />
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
              desc: "Asks 3 quick questions tailored to your selected app type.",
            },
            {
              icon: Terminal,
              title: "2. Auto (RouteLLM)",
              desc: "Intelligently routes every planning, coding, and debugging step automatically.",
            },
            {
              icon: Database,
              title: "3. E2B Full-Stack VM",
              desc: "Pre-warmed 2 GB RAM Next.js + Prisma sandbox with auto-debug.",
            },
            {
              icon: Rocket,
              title: "4. 1-Click Vercel",
              desc: "All your apps deploy cleanly under 1 Vercel Project per User ID.",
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
