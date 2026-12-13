"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Compass,
  ExternalLink,
  GitFork,
  Loader2,
  Search,
  Sparkles,
} from "lucide-react";
import {
  APP_TYPE_PRESETS,
  getAppTypePreset,
  type AppBuildType,
} from "@/lib/app-types";
import type { GalleryItem } from "@/app/api/gallery/route";

const FEATURED_SHOWCASE: GalleryItem[] = APP_TYPE_PRESETS.map((preset) => {
  const top = preset.templates[0];
  return {
    id: `featured-${top.id}`,
    name: top.title,
    prompt: top.prompt,
    appType: preset.id,
    deployUrl: null,
    remixCount: 0,
    updatedAt: new Date().toISOString(),
    source: "featured",
  };
});

export function GalleryClient() {
  const router = useRouter();
  const [communityItems, setCommunityItems] = useState<GalleryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedType, setSelectedType] = useState<AppBuildType | "all">("all");
  const [query, setQuery] = useState("");
  const [remixingId, setRemixingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/gallery", { cache: "no-store" })
      .then((res) => res.json())
      .then((data) => {
        if (Array.isArray(data?.items)) {
          setCommunityItems(data.items as GalleryItem[]);
        }
      })
      .catch(() => {
        // Non-fatal; featured showcase still displays
      })
      .finally(() => setLoading(false));
  }, []);

  const allItems = useMemo(
    () => [...communityItems, ...FEATURED_SHOWCASE],
    [communityItems]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return allItems.filter((item) => {
      if (selectedType !== "all" && item.appType !== selectedType) return false;
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        item.prompt.toLowerCase().includes(q)
      );
    });
  }, [allItems, query, selectedType]);

  async function handleRemix(item: GalleryItem) {
    if (remixingId) return;
    setRemixingId(item.id);
    setError(null);
    try {
      const res = await fetch("/api/gallery", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sourceProjectId:
            item.source === "community" ? item.id : undefined,
          name: item.name,
          prompt: item.prompt,
          appType: item.appType,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.projectId) {
        throw new Error(data.error || "Unable to remix app.");
      }

      try {
        sessionStorage.setItem(
          `project:${data.projectId}`,
          JSON.stringify({
            name: data.name,
            prompt: data.prompt,
            modelChoice: "auto",
            appType: data.appType,
          })
        );
      } catch {
        // Ignore storage errors
      }

      router.push(
        `/project/${encodeURIComponent(data.projectId)}?prompt=${encodeURIComponent(
          data.prompt
        )}&model=auto&type=${encodeURIComponent(data.appType)}`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Remix failed.");
      setRemixingId(null);
    }
  }

  return (
    <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-10 sm:px-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="mb-1.5 inline-flex items-center gap-1.5 rounded-full border border-indigo-500/30 bg-indigo-500/10 px-2.5 py-0.5 text-xs font-medium text-indigo-300">
            <Compass className="h-3.5 w-3.5" />
            Community Showcase &amp; 1-Click Remix
          </div>
          <h1 className="text-2xl font-bold text-white">App Gallery</h1>
          <p className="mt-1 text-xs text-slate-400">
            Explore public apps built with AppForge Studio and remix any
            blueprint into your own live E2B sandbox in 1 click. Publish your
            own apps from{" "}
            <span className="text-slate-200">Projects → Share</span>.
          </p>
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search apps or prompts..."
            className="w-full rounded-xl border border-border bg-panel py-2 pl-8 pr-3 text-xs text-white placeholder-slate-500 focus:border-accent focus:outline-none"
          />
        </div>
      </div>

      {/* Category Pills */}
      <div className="mt-6 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setSelectedType("all")}
          className={`rounded-full border px-3 py-1 text-xs font-medium transition ${
            selectedType === "all"
              ? "border-indigo-500 bg-accent-soft text-indigo-200"
              : "border-border bg-panel text-slate-400 hover:text-white"
          }`}
        >
          All ({allItems.length})
        </button>
        {APP_TYPE_PRESETS.map((preset) => (
          <button
            key={preset.id}
            type="button"
            onClick={() => setSelectedType(preset.id)}
            className={`rounded-full border px-3 py-1 text-xs font-medium transition ${
              selectedType === preset.id
                ? "border-indigo-500 bg-accent-soft text-indigo-200"
                : "border-border bg-panel text-slate-400 hover:text-white"
            }`}
          >
            {preset.label}
          </button>
        ))}
      </div>

      {error && (
        <div className="mt-4 rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-200">
          {error}
        </div>
      )}

      {loading ? (
        <div className="mt-10 flex items-center justify-center py-16 text-xs text-slate-400">
          <Loader2 className="mr-2 h-4 w-4 animate-spin" />
          Loading gallery...
        </div>
      ) : filtered.length === 0 ? (
        <div className="mt-10 rounded-2xl border border-dashed border-border bg-panel/50 p-12 text-center text-xs text-slate-400">
          No apps matched your filter. Try clearing the search box.
        </div>
      ) : (
        <div className="mt-7 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {filtered.map((item) => {
            const preset = getAppTypePreset(item.appType);
            const busy = remixingId === item.id;
            return (
              <div
                key={item.id}
                className="flex flex-col justify-between rounded-2xl border border-border bg-panel p-5 transition hover:border-indigo-500/50"
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="rounded-full border border-indigo-500/30 bg-accent-soft px-2 py-0.5 text-[10px] font-medium text-indigo-200">
                      {preset.label}
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium ${
                        item.source === "community"
                          ? "bg-emerald-500/15 text-emerald-300"
                          : "bg-slate-700/60 text-slate-300"
                      }`}
                    >
                      {item.source === "community" ? (
                        <>Community</>
                      ) : (
                        <>
                          <Sparkles className="h-2.5 w-2.5" />
                          Featured
                        </>
                      )}
                    </span>
                  </div>

                  <h2 className="mt-3 text-sm font-semibold text-white">
                    {item.name}
                  </h2>
                  <p className="mt-1.5 line-clamp-3 text-xs leading-relaxed text-slate-400">
                    {item.prompt}
                  </p>
                </div>

                <div className="mt-5 flex items-center justify-between gap-2 border-t border-border/70 pt-3">
                  <div className="flex items-center gap-2 text-[11px] text-slate-500">
                    {item.deployUrl ? (
                      <a
                        href={item.deployUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-emerald-400 hover:text-emerald-300"
                      >
                        Live Demo
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    ) : (
                      <span>Ready to build</span>
                    )}
                    {item.remixCount > 0 && (
                      <span>· {item.remixCount} remixes</span>
                    )}
                  </div>

                  <button
                    type="button"
                    disabled={remixingId !== null}
                    onClick={() => void handleRemix(item)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-indigo-500 disabled:opacity-50"
                  >
                    {busy ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <GitFork className="h-3.5 w-3.5" />
                    )}
                    Remix
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </main>
  );
}
