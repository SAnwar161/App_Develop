"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowUpRight, Cpu, Loader2, Sparkles } from "lucide-react";
import { MODEL_OPTIONS } from "@/lib/ai/models";
import type { ModelChoice } from "@/lib/types";

const EXAMPLE_PROMPTS = [
  "Build a habit tracker with categories, daily streaks, and weekly analytics",
  "Create a freelance invoice & client CRM with PDF export and payment status",
  "Build a team issue tracker with Kanban columns, priorities, and comments",
  "Create a personal finance budget planner with recurring expenses and charts",
];

export function PromptLauncher() {
  const router = useRouter();
  const [prompt, setPrompt] = useState("");
  const [modelChoice, setModelChoice] = useState<ModelChoice>("auto");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleStart(e?: React.FormEvent) {
    if (e) e.preventDefault();
    const trimmed = prompt.trim();
    if (trimmed.length < 3) {
      setError("Describe the web app you want to build (at least a few words).");
      return;
    }

    setError(null);
    setLoading(true);

    try {
      const name =
        trimmed
          .split(/\s+/)
          .slice(0, 5)
          .join(" ")
          .replace(/[^\w\s-]/g, "") || "New Web App";

      const res = await fetch("/api/projects", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, initialPrompt: trimmed }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to start project");
      }

      const projectId = data.project.id as string;

      // Save initial prompt locally so local preview mode works immediately
      try {
        sessionStorage.setItem(
          `project:${projectId}`,
          JSON.stringify({
            id: projectId,
            name: data.project.name,
            initialPrompt: trimmed,
            modelChoice,
          })
        );
      } catch {
        // Ignore storage quota issues
      }

      const params = new URLSearchParams({
        prompt: trimmed,
        model: modelChoice,
      });
      router.push(`/project/${projectId}?${params.toString()}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong");
      setLoading(false);
    }
  }

  return (
    <div className="w-full max-w-3xl">
      <form
        onSubmit={handleStart}
        className="rounded-2xl border border-border bg-panel/90 p-3 shadow-2xl shadow-black/40 transition focus-within:border-accent"
      >
        <textarea
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          onKeyDown={(e) => {
            if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
              handleStart();
            }
          }}
          rows={4}
          placeholder="Describe the full-stack Next.js + Database web app you want to build..."
          className="w-full resize-none bg-transparent px-2 py-1.5 text-base text-slate-100 placeholder:text-slate-500 focus:outline-none"
        />

        <div className="mt-2 flex flex-wrap items-center justify-between gap-3 border-t border-border/70 pt-3">
          <div className="flex items-center gap-2">
            <Cpu className="h-4 w-4 text-slate-400" />
            <select
              aria-label="Select AI Model"
              value={modelChoice}
              onChange={(e) => setModelChoice(e.target.value as ModelChoice)}
              className="rounded-lg border border-border bg-surface px-2.5 py-1.5 text-xs font-medium text-slate-200 focus:border-accent focus:outline-none"
            >
              {MODEL_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </select>
            <span className="hidden text-xs text-slate-500 sm:inline">
              Gemini + Grok Router
            </span>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="inline-flex items-center gap-2 rounded-xl bg-accent px-4 py-2 text-sm font-semibold text-white transition hover:bg-accent-hover disabled:opacity-60"
          >
            {loading ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Launching...
              </>
            ) : (
              <>
                <Sparkles className="h-4 w-4" />
                Build App
              </>
            )}
          </button>
        </div>
      </form>

      {error && (
        <p className="mt-2 text-center text-xs text-rose-400">{error}</p>
      )}

      <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
        {EXAMPLE_PROMPTS.map((example) => (
          <button
            key={example}
            type="button"
            onClick={() => setPrompt(example)}
            className="inline-flex items-center gap-1 rounded-full border border-border bg-panel/70 px-3 py-1.5 text-xs text-slate-300 transition hover:border-slate-500 hover:bg-surface hover:text-white"
          >
            <span className="max-w-[260px] truncate">{example}</span>
            <ArrowUpRight className="h-3 w-3 shrink-0 text-slate-500" />
          </button>
        ))}
      </div>
    </div>
  );
}
