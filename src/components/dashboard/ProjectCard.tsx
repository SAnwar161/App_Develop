"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Check,
  Copy,
  ExternalLink,
  Globe,
  Loader2,
  Pencil,
  Store,
  Trash2,
  X,
} from "lucide-react";
import { ListOnMarketplaceModal } from "@/components/dashboard/ListOnMarketplaceModal";
import type { ProjectRecord } from "@/lib/types";

interface ProjectCardProps {
  project: ProjectRecord;
  canSellOnMarketplace?: boolean;
}

export function ProjectCard({
  project,
  canSellOnMarketplace = false,
}: ProjectCardProps) {
  const router = useRouter();
  const [name, setName] = useState(project.name);
  const [renaming, setRenaming] = useState(false);
  const [draftName, setDraftName] = useState(project.name);
  const [savingName, setSavingName] = useState(false);
  const [duplicating, setDuplicating] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleted, setDeleted] = useState(false);
  const [isPublic, setIsPublic] = useState(
    Boolean(
      project.spec_json &&
        typeof project.spec_json === "object" &&
        (project.spec_json as Record<string, unknown>).isPublic === true
    )
  );
  const [togglingPublic, setTogglingPublic] = useState(false);
  const [showSellModal, setShowSellModal] = useState(false);
  const [marketplaceListed, setMarketplaceListed] = useState(
    Boolean(
      project.spec_json &&
        typeof project.spec_json === "object" &&
        (project.spec_json as Record<string, unknown>).marketplaceListed === true
    )
  );
  const [marketplacePriceCents, setMarketplacePriceCents] = useState<number>(
    project.spec_json &&
      typeof project.spec_json === "object" &&
      typeof (project.spec_json as Record<string, unknown>)
        .marketplacePriceCents === "number"
      ? ((project.spec_json as Record<string, unknown>)
          .marketplacePriceCents as number)
      : 0
  );
  const [error, setError] = useState<string | null>(null);

  if (deleted) return null;

  async function handleSaveRename() {
    const trimmed = draftName.trim();
    if (!trimmed) {
      setError("App name cannot be empty.");
      return;
    }
    if (trimmed === name) {
      setRenaming(false);
      return;
    }
    setSavingName(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/projects/${encodeURIComponent(project.id)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name: trimmed }),
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || "Could not rename app");
      }
      setName(trimmed);
      setRenaming(false);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not rename app");
    } finally {
      setSavingName(false);
    }
  }

  async function handleDuplicate() {
    if (duplicating) return;
    setDuplicating(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/projects/${encodeURIComponent(project.id)}/duplicate`,
        { method: "POST" }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || "Could not duplicate app");
      }
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not duplicate app");
    } finally {
      setDuplicating(false);
    }
  }

  async function handleTogglePublic() {
    if (togglingPublic) return;
    setTogglingPublic(true);
    setError(null);
    try {
      const next = !isPublic;
      const res = await fetch(
        `/api/projects/${encodeURIComponent(project.id)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ isPublic: next }),
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || "Could not update gallery visibility");
      }
      setIsPublic(next);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not update visibility"
      );
    } finally {
      setTogglingPublic(false);
    }
  }

  async function handleDelete() {
    if (deleting) return;
    setDeleting(true);
    setError(null);
    try {
      const res = await fetch(`/api/projects/${encodeURIComponent(project.id)}`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || "Failed to delete app");
      }

      try {
        sessionStorage.removeItem(`sandbox:${project.id}`);
        sessionStorage.removeItem(`project:${project.id}`);
      } catch {
        // Ignore storage errors
      }

      setDeleted(true);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not delete app");
      setDeleting(false);
    }
  }

  return (
    <div className="group flex flex-col justify-between rounded-xl border border-border bg-panel p-5 transition hover:border-indigo-500/60 hover:bg-surface">
      <div>
        {renaming ? (
          <div className="flex items-center gap-1.5">
            <input
              type="text"
              value={draftName}
              onChange={(e) => setDraftName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") void handleSaveRename();
                if (e.key === "Escape") {
                  setDraftName(name);
                  setRenaming(false);
                }
              }}
              maxLength={120}
              autoFocus
              className="min-w-0 flex-1 rounded-lg border border-indigo-500/60 bg-canvas px-2.5 py-1 text-sm font-semibold text-white focus:outline-none"
            />
            <button
              type="button"
              disabled={savingName}
              onClick={() => void handleSaveRename()}
              className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-accent text-white hover:bg-accent-hover disabled:opacity-50"
              title="Save name"
            >
              {savingName ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Check className="h-3.5 w-3.5" />
              )}
            </button>
            <button
              type="button"
              disabled={savingName}
              onClick={() => {
                setDraftName(name);
                setRenaming(false);
              }}
              className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-border bg-canvas text-slate-400 hover:text-white"
              title="Cancel"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        ) : (
          <div className="flex items-center justify-between gap-2">
            <Link
              href={`/project/${project.id}`}
              className="min-w-0 flex-1 truncate text-sm font-semibold text-white group-hover:text-indigo-300"
            >
              {name}
            </Link>
            <span
              className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] uppercase tracking-wide ${
                project.status === "deployed"
                  ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                  : project.status === "error"
                  ? "border-rose-500/30 bg-rose-500/10 text-rose-300"
                  : "border-border bg-canvas text-slate-400"
              }`}
            >
              {project.status}
            </span>
          </div>
        )}

        <Link href={`/project/${project.id}`} className="mt-2 block">
          <p className="line-clamp-2 text-xs text-slate-400">
            {project.initial_prompt}
          </p>
        </Link>
      </div>

      {error && <p className="mt-2 text-[11px] text-rose-400">{error}</p>}

      <div className="mt-4 flex items-center justify-between border-t border-border/60 pt-3 text-[11px] text-slate-500">
        {confirming ? (
          <div className="flex w-full items-center justify-between gap-2">
            <span className="text-rose-300">Delete app &amp; cloud data?</span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={deleting}
                onClick={() => setConfirming(false)}
                className="rounded-md border border-border bg-canvas px-2 py-1 text-[11px] text-slate-300 hover:text-white disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={handleDelete}
                className="inline-flex items-center gap-1 rounded-md bg-rose-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-rose-500 disabled:opacity-50"
              >
                {deleting && <Loader2 className="h-3 w-3 animate-spin" />}
                Delete
              </button>
            </div>
          </div>
        ) : (
          <>
            <span>
              Updated {new Date(project.updated_at).toLocaleDateString()}
            </span>
            <div className="flex items-center gap-1.5">
              {canSellOnMarketplace && (
                <button
                  type="button"
                  onClick={() => setShowSellModal(true)}
                  className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] font-semibold transition ${
                    marketplaceListed
                      ? "border-emerald-500/45 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25"
                      : "border-border bg-canvas text-slate-300 hover:border-emerald-500/50 hover:text-emerald-300"
                  }`}
                  title="Admin: List this app on the AppForge Marketplace"
                >
                  <Store className="h-2.5 w-2.5" />
                  {marketplaceListed
                    ? marketplacePriceCents > 0
                      ? `$${Math.round(marketplacePriceCents / 100)}`
                      : "Listed"
                    : "Sell"}
                </button>
              )}
              <button
                type="button"
                disabled={togglingPublic}
                onClick={handleTogglePublic}
                className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] font-medium transition disabled:opacity-50 ${
                  isPublic
                    ? "border-sky-500/40 bg-sky-500/15 text-sky-300 hover:bg-sky-500/25"
                    : "border-border bg-canvas text-slate-400 hover:border-slate-500 hover:text-slate-200"
                }`}
                title={
                  isPublic
                    ? "Listed in Public Gallery — click to make private"
                    : "Share this app to the Public Gallery for 1-click Remix"
                }
              >
                {togglingPublic ? (
                  <Loader2 className="h-2.5 w-2.5 animate-spin" />
                ) : (
                  <Globe className="h-2.5 w-2.5" />
                )}
                {isPublic ? "Public" : "Share"}
              </button>
              {project.deploy_url && (
                <a
                  href={project.deploy_url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-0.5 px-1 text-emerald-400 hover:text-emerald-300"
                >
                  Live
                  <ExternalLink className="h-3 w-3" />
                </a>
              )}
              <Link
                href={`/project/${project.id}`}
                className="px-1 text-indigo-400 hover:text-indigo-300"
              >
                Open →
              </Link>
              <button
                type="button"
                onClick={() => {
                  setDraftName(name);
                  setRenaming(true);
                }}
                className="rounded p-1 text-slate-500 transition hover:bg-surface hover:text-indigo-300"
                title="Rename app"
              >
                <Pencil className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                disabled={duplicating}
                onClick={() => void handleDuplicate()}
                className="rounded p-1 text-slate-500 transition hover:bg-surface hover:text-sky-300 disabled:opacity-50"
                title="Duplicate app (clones code & snapshot)"
              >
                {duplicating ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-sky-300" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
              </button>
              <button
                type="button"
                onClick={() => setConfirming(true)}
                className="rounded p-1 text-slate-500 transition hover:bg-rose-500/15 hover:text-rose-400"
                title="Delete app"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          </>
        )}
      </div>

      {canSellOnMarketplace && (
        <ListOnMarketplaceModal
          open={showSellModal}
          onClose={() => setShowSellModal(false)}
          projectId={project.id}
          projectName={name}
          initialPrompt={project.initial_prompt}
          deployUrl={project.deploy_url ?? null}
          onSaved={(listed, priceCents) => {
            setMarketplaceListed(listed);
            setMarketplacePriceCents(priceCents);
            router.refresh();
          }}
        />
      )}
    </div>
  );
}
