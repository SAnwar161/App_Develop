"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowUpRight,
  BarChart3,
  Bot,
  Cpu,
  Gamepad2,
  Globe,
  ImagePlus,
  Layers,
  LayoutTemplate,
  Loader2,
  Shuffle,
  Smartphone,
  Sparkles,
  X,
} from "lucide-react";
import {
  APP_TYPE_PRESETS,
  getAppTypePreset,
  type AppBuildType,
} from "@/lib/app-types";
import { pickDynamicIdeas } from "@/lib/idea-pool";
import { compressImageFile } from "@/lib/image-utils";

const TYPE_ICONS: Record<AppBuildType, typeof Globe> = {
  "web-app": Globe,
  "mobile-app": Smartphone,
  "ai-agent": Bot,
  "saas-app": Layers,
  dashboard: BarChart3,
  "landing-page": LayoutTemplate,
  "game-2d-3d": Gamepad2,
};

interface PromptLauncherProps {
  prompt?: string;
  onPromptChange?: (value: string) => void;
  appType?: AppBuildType;
  onAppTypeChange?: (type: AppBuildType) => void;
}

export function PromptLauncher({
  prompt: controlledPrompt,
  onPromptChange,
  appType: controlledAppType,
  onAppTypeChange,
}: PromptLauncherProps = {}) {
  const router = useRouter();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [internalPrompt, setInternalPrompt] = useState("");
  const [internalAppType, setInternalAppType] =
    useState<AppBuildType>("web-app");
  const modelChoice = "auto" as const;
  const [attachedImages, setAttachedImages] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const prompt = controlledPrompt ?? internalPrompt;
  const setPrompt = onPromptChange ?? setInternalPrompt;
  const appType = controlledAppType ?? internalAppType;
  const setAppType = onAppTypeChange ?? setInternalAppType;

  const activePreset = getAppTypePreset(appType);
  const [displayedIdeas, setDisplayedIdeas] = useState<string[]>(
    activePreset.examples
  );

  // Rotate to 4 fresh, non-repeating ideas on every page visit and whenever build type changes
  useEffect(() => {
    setDisplayedIdeas(pickDynamicIdeas(appType, 4));
  }, [appType]);

  function handleShuffleIdeas() {
    setDisplayedIdeas((prev) => pickDynamicIdeas(appType, 4, prev));
  }

  async function addImageFiles(files: FileList | File[]) {
    setError(null);
    const remaining = 2 - attachedImages.length;
    if (remaining <= 0) {
      setError("You can attach up to 2 reference screenshots.");
      return;
    }

    const list = Array.from(files).slice(0, remaining);
    const nextUrls: string[] = [];
    for (const file of list) {
      try {
        const dataUrl = await compressImageFile(file);
        nextUrls.push(dataUrl);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Could not process image.");
      }
    }
    if (nextUrls.length > 0) {
      setAttachedImages((prev) => [...prev, ...nextUrls].slice(0, 2));
    }
  }

  async function handleStart(e?: React.FormEvent) {
    if (e) e.preventDefault();
    const rawTrimmed = prompt.trim();
    const effectivePrompt =
      rawTrimmed.length >= 3
        ? rawTrimmed
        : attachedImages.length > 0
        ? `Recreate this attached UI design screenshot as a complete, interactive full-stack ${activePreset.label.toLowerCase()}.`
        : "";

    if (effectivePrompt.length < 3) {
      setError(
        `Describe the ${activePreset.label.toLowerCase()} you want to build or attach a UI screenshot.`
      );
      return;
    }

    setError(null);
    setLoading(true);

    try {
      const name =
        effectivePrompt
          .split(/\s+/)
          .slice(0, 5)
          .join(" ")
          .replace(/[^\w\s-]/g, "") || `New ${activePreset.label}`;

      const res = await fetch("/api/projects", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          initialPrompt: effectivePrompt,
          appType,
        }),
      });

      const data = await res.json();
      if (res.status === 401 && data.code === "AUTH_REQUIRED") {
        router.push("/login?next=/");
        return;
      }
      if (!res.ok) {
        throw new Error(data.error || "Failed to start project");
      }

      const projectId = data.project.id as string;

      try {
        sessionStorage.setItem(
          `project:${projectId}`,
          JSON.stringify({
            id: projectId,
            name: data.project.name,
            initialPrompt: effectivePrompt,
            modelChoice,
            appType,
          })
        );
        if (attachedImages.length > 0) {
          sessionStorage.setItem(
            `project-images:${projectId}`,
            JSON.stringify(attachedImages)
          );
        }
      } catch {
        // Ignore storage quota issues
      }

      const params = new URLSearchParams({
        prompt: effectivePrompt,
        model: modelChoice,
        type: appType,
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
          onPaste={(e) => {
            const items = e.clipboardData?.items;
            if (!items) return;
            const imageFiles: File[] = [];
            for (const item of Array.from(items)) {
              if (item.type.startsWith("image/")) {
                const file = item.getAsFile();
                if (file) imageFiles.push(file);
              }
            }
            if (imageFiles.length > 0) {
              e.preventDefault();
              addImageFiles(imageFiles);
            }
          }}
          onKeyDown={(e) => {
            if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
              handleStart();
            }
          }}
          rows={4}
          placeholder={`${activePreset.placeholder} (or paste/upload a UI screenshot)`}
          className="w-full resize-none bg-transparent px-2 py-1.5 text-base text-slate-100 placeholder:text-slate-500 focus:outline-none"
        />

        {/* Attached Screenshot Thumbnails */}
        {attachedImages.length > 0 && (
          <div className="mb-2 flex flex-wrap items-center gap-2 px-2">
            {attachedImages.map((imgUrl, idx) => (
              <div
                key={idx}
                className="group relative h-16 w-24 overflow-hidden rounded-lg border border-indigo-500/40 bg-canvas"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={imgUrl}
                  alt={`Reference screenshot ${idx + 1}`}
                  className="h-full w-full object-cover"
                />
                <button
                  type="button"
                  onClick={() =>
                    setAttachedImages((prev) => prev.filter((_, i) => i !== idx))
                  }
                  className="absolute right-1 top-1 flex h-5 w-5 items-center justify-center rounded-full bg-black/75 text-white hover:bg-rose-600"
                  title="Remove screenshot"
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
            ))}
            <span className="text-[11px] text-indigo-300">
              Vision enabled
            </span>
          </div>
        )}

        <input
          ref={fileInputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          multiple
          className="hidden"
          onChange={(e) => {
            if (e.target.files?.length) {
              addImageFiles(e.target.files);
              e.target.value = "";
            }
          }}
        />

        {/* Model Selector, Screenshot Upload & Build App Row */}
        <div className="mt-2 flex flex-wrap items-center justify-between gap-3 border-t border-border/70 pt-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface px-2.5 py-1.5 text-xs font-medium text-slate-300 transition hover:border-indigo-500/60 hover:text-white"
              title="Attach a UI screenshot or Figma mockup (or Ctrl+V paste)"
            >
              <ImagePlus className="h-3.5 w-3.5 text-indigo-400" />
              <span>Screenshot</span>
            </button>

            <span
              className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface px-2.5 py-1.5 text-xs font-medium text-slate-200"
              title="Automatically routes every build step with RouteLLM"
            >
              <Cpu className="h-3.5 w-3.5 text-indigo-400" />
              Auto (RouteLLM)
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
                Build {activePreset.shortLabel}
              </>
            )}
          </button>
        </div>

        {/* Build Type Suggestion Pills (below Auto / Router / Build App row) */}
        <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-border/50 pt-3">
          <span className="mr-1 text-[11px] font-medium text-slate-500">
            Build as:
          </span>
          {APP_TYPE_PRESETS.map((preset) => {
            const Icon = TYPE_ICONS[preset.id];
            const selected = appType === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => setAppType(preset.id)}
                title={preset.tagline}
                className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition ${
                  selected
                    ? "border-accent bg-accent-soft text-indigo-200 shadow-sm shadow-indigo-500/20"
                    : "border-border bg-surface/70 text-slate-300 hover:border-slate-500 hover:text-white"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {preset.label}
              </button>
            );
          })}
        </div>

        {/* Guided Next-Step Hint */}
        <div className="mt-2.5 flex items-center justify-between gap-2 rounded-xl border border-indigo-500/20 bg-indigo-500/5 px-3 py-1.5 text-[11px] text-slate-300">
          <span>
            <strong className="text-indigo-300">Next step:</strong>{" "}
            {prompt.trim().length >= 3 || attachedImages.length > 0
              ? `Click "Build ${activePreset.shortLabel}" to run a 30-second clarifying interview and boot your live workspace.`
              : "Type your idea above, pick a sample prompt below, or open Templates on the left — then click Build."}
          </span>
        </div>
      </form>

      {error && (
        <p className="mt-2 text-center text-xs text-rose-400">{error}</p>
      )}

      {/* Dynamic Example Prompts for the Selected Build Type */}
      <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
        {displayedIdeas.map((example) => (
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
        <button
          type="button"
          onClick={handleShuffleIdeas}
          className="inline-flex items-center gap-1.5 rounded-full border border-indigo-500/35 bg-indigo-500/10 px-3 py-1.5 text-xs font-medium text-indigo-200 transition hover:border-indigo-400/60 hover:bg-indigo-500/20 hover:text-white"
          title="Load 4 fresh app ideas"
        >
          <Shuffle className="h-3 w-3" />
          New Ideas
        </button>
      </div>
    </div>
  );
}
