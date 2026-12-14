"use client";

import { useState } from "react";
import {
  ArrowRight,
  Check,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  GitBranch,
  KeyRound,
  Loader2,
  Rocket,
  Smartphone,
  Sparkles,
  Wrench,
} from "lucide-react";

interface GuidedNextStepBarProps {
  interviewDone: boolean;
  hasMessages: boolean;
  isStreaming: boolean;
  sandboxReady: boolean;
  hasRuntimeError: boolean;
  deployUrl: string | null;
  deploying: boolean;
  onStartBuilding: () => void;
  onFixError: () => void;
  onOpenSecrets: () => void;
  onOpenDeploy: () => void;
  onOpenGitHub: () => void;
  onOpenExpo: () => void;
  onFocusChat: () => void;
}

const STEPS = [
  { id: 1, label: "Interview" },
  { id: 2, label: "Build" },
  { id: 3, label: "Test & Edit" },
  { id: 4, label: "Deploy Live" },
  { id: 5, label: "Ship / Mobile" },
];

export function GuidedNextStepBar({
  interviewDone,
  hasMessages,
  isStreaming,
  sandboxReady,
  hasRuntimeError,
  deployUrl,
  deploying,
  onStartBuilding,
  onFixError,
  onOpenSecrets,
  onOpenDeploy,
  onOpenGitHub,
  onOpenExpo,
  onFocusChat,
}: GuidedNextStepBarProps) {
  const [collapsed, setCollapsed] = useState(false);

  // Determine current journey stage (1..5)
  let currentStep = 1;
  if (!interviewDone) {
    currentStep = 1;
  } else if (isStreaming || !hasMessages) {
    currentStep = 2;
  } else if (deployUrl) {
    currentStep = 5;
  } else if (deploying) {
    currentStep = 4;
  } else {
    currentStep = 3;
  }

  // Contextual next-step message + actions
  let badge = `Next Step (${currentStep}/5)`;
  let message = "";
  let tone: "indigo" | "emerald" | "amber" | "rose" = "indigo";

  if (hasRuntimeError && !isStreaming) {
    badge = "Action Needed";
    tone = "rose";
    message =
      "A runtime error was detected in your preview. Click Fix Error Automatically to patch it right away.";
  } else if (!interviewDone) {
    badge = "Step 1 of 5 • Clarify";
    tone = "indigo";
    message =
      "Pick your answers to the 3 quick questions on the left (or click Skip), then click Start Building.";
  } else if (isStreaming) {
    badge = "Step 2 of 5 • Building";
    tone = "indigo";
    message =
      "Auto (RouteLLM) is writing your files, syncing the database, and verifying the build. Your live preview will refresh automatically when finished.";
  } else if (!hasMessages) {
    badge = "Step 2 of 5 • Ready to Build";
    tone = "indigo";
    message = sandboxReady
      ? "Your cloud sandbox is live! Click Start Building to generate your working app."
      : "Your sandbox is booting up—click Start Building now to begin generating code in parallel.";
  } else if (deploying) {
    badge = "Step 4 of 5 • Deploying";
    tone = "amber";
    message =
      "Deploying your app to Vercel. Once finished, you'll get a permanent public HTTPS URL.";
  } else if (!deployUrl) {
    badge = "Step 3 of 5 • Test & Deploy";
    tone = "emerald";
    message =
      "Your app is ready to test on the right! Ask chat for any tweaks, add API keys in Secrets, or click Deploy Live to publish a permanent URL.";
  } else {
    badge = "Step 5 of 5 • Live & Ready to Ship";
    tone = "emerald";
    message =
      "Your app is live! Open your URL, push the repo to GitHub, or export an Expo package for Google Play & iOS App Store.";
  }

  const toneClasses =
    tone === "rose"
      ? "border-rose-500/35 bg-rose-950/35 text-rose-100"
      : tone === "emerald"
        ? "border-emerald-500/30 bg-emerald-950/25 text-emerald-100"
        : tone === "amber"
          ? "border-amber-500/35 bg-amber-950/30 text-amber-100"
          : "border-indigo-500/30 bg-indigo-950/30 text-indigo-100";

  const badgeClasses =
    tone === "rose"
      ? "bg-rose-500/20 text-rose-200 border-rose-500/40"
      : tone === "emerald"
        ? "bg-emerald-500/20 text-emerald-200 border-emerald-500/40"
        : tone === "amber"
          ? "bg-amber-500/20 text-amber-200 border-amber-500/40"
          : "bg-indigo-500/20 text-indigo-200 border-indigo-500/40";

  return (
    <div
      className={`shrink-0 border-b px-4 py-2 text-xs transition-colors ${toneClasses}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
          <span
            className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${badgeClasses}`}
          >
            {isStreaming || deploying ? (
              <Loader2 className="h-3 w-3 animate-spin" />
            ) : (
              <Sparkles className="h-3 w-3" />
            )}
            {badge}
          </span>

          <span className="min-w-0 text-xs text-slate-200">{message}</span>
        </div>

        {/* Contextual 1-Click Next-Step Buttons */}
        <div className="flex shrink-0 flex-wrap items-center gap-1.5">
          {hasRuntimeError && !isStreaming ? (
            <button
              type="button"
              onClick={onFixError}
              className="inline-flex items-center gap-1 rounded-lg bg-rose-600 px-2.5 py-1 text-[11px] font-semibold text-white transition hover:bg-rose-500"
            >
              <Wrench className="h-3 w-3" />
              Fix Error Automatically
            </button>
          ) : !interviewDone ? null : !hasMessages && !isStreaming ? (
            <button
              type="button"
              onClick={onStartBuilding}
              className="inline-flex items-center gap-1 rounded-lg bg-accent px-2.5 py-1 text-[11px] font-semibold text-white transition hover:bg-indigo-500"
            >
              <Sparkles className="h-3 w-3" />
              Start Building
              <ArrowRight className="h-3 w-3" />
            </button>
          ) : !isStreaming && !deployUrl && !deploying ? (
            <>
              <button
                type="button"
                onClick={onFocusChat}
                className="rounded-lg border border-border bg-panel/80 px-2.5 py-1 text-[11px] font-medium text-slate-200 transition hover:border-slate-500 hover:text-white"
              >
                Ask for Changes
              </button>
              <button
                type="button"
                onClick={onOpenSecrets}
                className="inline-flex items-center gap-1 rounded-lg border border-border bg-panel/80 px-2.5 py-1 text-[11px] font-medium text-slate-200 transition hover:border-slate-500 hover:text-white"
              >
                <KeyRound className="h-3 w-3 text-amber-400" />
                Secrets
              </button>
              <button
                type="button"
                onClick={onOpenDeploy}
                className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white transition hover:bg-emerald-500"
              >
                <Rocket className="h-3 w-3" />
                Deploy Live
                <ArrowRight className="h-3 w-3" />
              </button>
            </>
          ) : deployUrl && !isStreaming ? (
            <>
              <a
                href={deployUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white transition hover:bg-emerald-500"
              >
                Open Live App
                <ExternalLink className="h-3 w-3" />
              </a>
              <button
                type="button"
                onClick={onOpenGitHub}
                className="inline-flex items-center gap-1 rounded-lg border border-border bg-panel/80 px-2.5 py-1 text-[11px] font-medium text-slate-200 transition hover:border-slate-500 hover:text-white"
              >
                <GitBranch className="h-3 w-3 text-sky-400" />
                Push GitHub
              </button>
              <button
                type="button"
                onClick={onOpenExpo}
                className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1 text-[11px] font-semibold text-emerald-200 transition hover:bg-emerald-500/25"
              >
                <Smartphone className="h-3 w-3" />
                Export iOS/Android
              </button>
            </>
          ) : null}

          <button
            type="button"
            onClick={() => setCollapsed((v) => !v)}
            className="rounded-md p-1 text-slate-400 transition hover:bg-panel/60 hover:text-white"
            title={collapsed ? "Show journey steps" : "Hide journey steps"}
            aria-label="Toggle journey steps"
          >
            {collapsed ? (
              <ChevronDown className="h-3.5 w-3.5" />
            ) : (
              <ChevronUp className="h-3.5 w-3.5" />
            )}
          </button>
        </div>
      </div>

      {/* Compact 5-Step Progress Trail */}
      {!collapsed && (
        <div className="mt-2 flex flex-wrap items-center gap-1.5 border-t border-white/10 pt-1.5 text-[10px]">
          {STEPS.map((step, idx) => {
            const done = step.id < currentStep || (step.id === 5 && Boolean(deployUrl));
            const active = step.id === currentStep && !(step.id === 5 && Boolean(deployUrl));
            return (
              <div key={step.id} className="flex items-center gap-1.5">
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-medium ${
                    done
                      ? "bg-emerald-500/20 text-emerald-300"
                      : active
                        ? "bg-indigo-500/25 text-indigo-200 ring-1 ring-indigo-400/50"
                        : "bg-panel/60 text-slate-500"
                  }`}
                >
                  {done ? (
                    <Check className="h-2.5 w-2.5" />
                  ) : (
                    <span>{step.id}.</span>
                  )}
                  {step.label}
                </span>
                {idx < STEPS.length - 1 && (
                  <span className="text-slate-600">→</span>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
