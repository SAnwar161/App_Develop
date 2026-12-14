"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  Check,
  ChevronDown,
  Cloud,
  Download,
  ExternalLink,
  GitBranch,
  Globe,
  History,
  KeyRound,
  Loader2,
  Lock,
  Package,
  Rocket,
  RotateCcw,
  Smartphone,
  Trash2,
  Zap,
} from "lucide-react";
import type { GitCheckpoint } from "@/lib/types";

interface WorkspaceTopBarProps {
  projectName: string;
  appTypeLabel: string;
  sandboxState: "idle" | "booting" | "ready" | "error";
  sandboxId: string | null;
  history: GitCheckpoint[];
  undoLoading: boolean;
  snapshotSaving: boolean;
  lastSnapshotSaved: boolean;
  envVarCount: number;
  exportingZip: boolean;
  canExportCode: boolean;
  canUseCustomDomain: boolean;
  customDomain: string | null;
  creditBalance?: number | null;
  lastCreditsUsed?: number | null;
  showDeployMenu: boolean;
  setShowDeployMenu: (open: boolean | ((prev: boolean) => boolean)) => void;
  deploying: boolean;
  unpublishing: boolean;
  deployUrl: string | null;
  deploymentId: string | null;
  vercelProjectName: string | null;
  deployReadyState: string | null;
  deployInspectorUrl: string | null;
  deployError: string | null;
  prodDatabaseUrl: string;
  setProdDatabaseUrl: (url: string) => void;
  deletingProject: boolean;
  onUndo: (commitHash?: string) => void;
  onManualSnapshot: () => void;
  onOpenSecrets: () => void;
  onOpenCustomDomain: () => void;
  onExportZip: () => void;
  onOpenGitHub: () => void;
  onOpenExpo: () => void;
  onProGate: (featureName: string) => void;
  onDeployToVercel: () => void;
  onUnpublishDeployment: () => void;
  onDeleteProject: () => void;
}

export function WorkspaceTopBar({
  projectName,
  appTypeLabel,
  sandboxState,
  sandboxId,
  history,
  undoLoading,
  snapshotSaving,
  lastSnapshotSaved,
  envVarCount,
  exportingZip,
  canExportCode,
  canUseCustomDomain,
  customDomain,
  creditBalance = null,
  lastCreditsUsed = null,
  showDeployMenu,
  setShowDeployMenu,
  deploying,
  unpublishing,
  deployUrl,
  deploymentId,
  vercelProjectName,
  deployReadyState,
  deployInspectorUrl,
  deployError,
  prodDatabaseUrl,
  setProdDatabaseUrl,
  deletingProject,
  onUndo,
  onManualSnapshot,
  onOpenSecrets,
  onOpenCustomDomain,
  onExportZip,
  onOpenGitHub,
  onOpenExpo,
  onProGate,
  onDeployToVercel,
  onUnpublishDeployment,
  onDeleteProject,
}: WorkspaceTopBarProps) {
  const [showHistoryMenu, setShowHistoryMenu] = useState(false);
  const [showShipMenu, setShowShipMenu] = useState(false);
  const [showDeleteMenu, setShowDeleteMenu] = useState(false);
  const shipMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!showShipMenu) return;
    function handleOutside(e: MouseEvent) {
      if (shipMenuRef.current && !shipMenuRef.current.contains(e.target as Node)) {
        setShowShipMenu(false);
      }
    }
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, [showShipMenu]);

  return (
    <header className="relative z-20 flex h-13 shrink-0 items-center justify-between border-b border-border bg-panel px-4 py-2">
      <div className="flex items-center gap-3">
        <Link
          href="/dashboard"
          className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-border bg-surface text-slate-300 hover:text-white"
          title="Back to Projects"
        >
          <ArrowLeft className="h-4 w-4" />
        </Link>
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-sm font-semibold text-white">{projectName}</h1>
            <span className="rounded-full border border-indigo-500/30 bg-accent-soft px-2 py-0.5 text-[10px] font-medium text-indigo-200">
              {appTypeLabel}
            </span>
          </div>
          <p className="flex items-center gap-1.5 text-[11px] text-slate-400">
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                sandboxState === "ready"
                  ? "bg-emerald-400"
                  : sandboxState === "booting"
                  ? "animate-pulse bg-amber-400"
                  : sandboxState === "error"
                  ? "bg-rose-400"
                  : "bg-slate-500"
              }`}
            />
            {sandboxState === "ready"
              ? "E2B Sandbox Live"
              : sandboxState === "booting"
              ? "Booting E2B Sandbox..."
              : sandboxState === "error"
              ? "Sandbox Error"
              : "Next.js + Tailwind + Prisma"}
          </p>
        </div>
      </div>

      <div className="flex items-center gap-2">
        {/* Live Credit Meter Pill */}
        {typeof creditBalance === "number" && (
          <Link
            href="/billing"
            title="Live build credits remaining — click to view usage or top up ($5/+5,000)"
            className={`hidden items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold transition md:inline-flex ${
              creditBalance <= 0
                ? "border-rose-500/45 bg-rose-500/15 text-rose-200 hover:bg-rose-500/25"
                : creditBalance < 250
                ? "border-amber-500/45 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25"
                : "border-indigo-500/30 bg-indigo-500/10 text-indigo-200 hover:border-indigo-400/60 hover:bg-indigo-500/20"
            }`}
          >
            <Zap className="h-3.5 w-3.5 text-amber-300" />
            <span>{creditBalance.toLocaleString()}</span>
            {typeof lastCreditsUsed === "number" && lastCreditsUsed > 0 && (
              <span className="rounded bg-black/30 px-1 py-0.5 font-mono text-[10px] text-amber-300">
                -{lastCreditsUsed}
              </span>
            )}
          </Link>
        )}

        {/* Undo + Version History */}
        <div className="relative flex items-center">
          <button
            type="button"
            disabled={!sandboxId || undoLoading || history.length < 2}
            onClick={() => onUndo()}
            className="inline-flex items-center gap-1.5 rounded-l-lg border border-border bg-surface px-2.5 py-1.5 text-xs text-slate-300 transition hover:text-white disabled:opacity-50"
            title="Undo last AI or manual edit"
          >
            {undoLoading ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <RotateCcw className="h-3.5 w-3.5" />
            )}
            <span className="hidden sm:inline">Undo</span>
          </button>
          <button
            type="button"
            disabled={!sandboxId || history.length === 0}
            onClick={() => {
              setShowShipMenu(false);
              setShowDeployMenu(false);
              setShowDeleteMenu(false);
              setShowHistoryMenu((v) => !v);
            }}
            className="inline-flex items-center rounded-r-lg border border-l-0 border-border bg-surface px-2 py-1.5 text-xs text-slate-300 transition hover:text-white disabled:opacity-50"
            title="View Git version checkpoints"
          >
            <History className="h-3.5 w-3.5" />
          </button>

          {showHistoryMenu && (
            <div className="absolute right-0 top-10 z-50 w-72 rounded-xl border border-border bg-panel p-2 shadow-2xl">
              <div className="flex items-center justify-between px-2 py-1 text-[11px] font-semibold text-slate-300">
                <span>Git Checkpoints ({history.length})</span>
                <button
                  type="button"
                  onClick={() => setShowHistoryMenu(false)}
                  className="text-slate-500 hover:text-white"
                >
                  ✕
                </button>
              </div>
              <div className="mt-1 max-h-60 space-y-1 overflow-y-auto">
                {history.map((item, idx) => (
                  <button
                    key={item.hash}
                    type="button"
                    disabled={idx === 0 || undoLoading}
                    onClick={() => {
                      setShowHistoryMenu(false);
                      onUndo(item.hash);
                    }}
                    className={`flex w-full items-start justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-xs transition ${
                      idx === 0
                        ? "bg-accent-soft text-indigo-200"
                        : "text-slate-300 hover:bg-surface hover:text-white"
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium">{item.message}</p>
                      <p className="text-[10px] text-slate-500">
                        {item.hash} • {item.relativeTime}
                      </p>
                    </div>
                    <span className="shrink-0 text-[10px] text-indigo-400">
                      {idx === 0 ? "Current" : "Restore"}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Unified Export, Secrets & App Tools Menu */}
        <div className="relative" ref={shipMenuRef}>
          <button
            type="button"
            onClick={() => {
              setShowHistoryMenu(false);
              setShowDeployMenu(false);
              setShowDeleteMenu(false);
              setShowShipMenu((v) => !v);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface px-2.5 py-1.5 text-xs font-medium text-slate-200 transition hover:border-slate-500 hover:text-white"
            title="Snapshots, Secrets, ZIP, GitHub, Expo Mobile & App Settings"
          >
            {exportingZip || snapshotSaving ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-400" />
            ) : (
              <Package className="h-3.5 w-3.5 text-indigo-400" />
            )}
            <span>Export &amp; Ship</span>
            {envVarCount > 0 && (
              <span className="rounded-full bg-indigo-500/25 px-1.5 py-0.5 text-[10px] font-semibold leading-none text-indigo-200">
                {envVarCount}
              </span>
            )}
            <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
          </button>

          {showShipMenu && (
            <div className="absolute right-0 top-10 z-50 w-72 rounded-xl border border-border bg-panel p-1.5 shadow-2xl">
              <p className="px-2.5 pb-1 pt-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                Workspace &amp; Config
              </p>

              <button
                type="button"
                disabled={!sandboxId || snapshotSaving}
                onClick={() => {
                  setShowShipMenu(false);
                  onManualSnapshot();
                }}
                className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs text-slate-200 transition hover:bg-surface disabled:opacity-50"
              >
                <span className="flex items-center gap-2">
                  <Cloud
                    className={`h-3.5 w-3.5 ${
                      lastSnapshotSaved ? "text-emerald-400" : "text-slate-400"
                    }`}
                  />
                  <span>
                    <span className="block font-medium">
                      {lastSnapshotSaved ? "Snapshot Saved" : "Save Cloud Snapshot"}
                    </span>
                    <span className="block text-[10px] text-slate-400">
                      Back up code, SQLite DB &amp; Git history
                    </span>
                  </span>
                </span>
                {lastSnapshotSaved && (
                  <Check className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                )}
              </button>

              <button
                type="button"
                onClick={() => {
                  setShowShipMenu(false);
                  onOpenSecrets();
                }}
                className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs text-slate-200 transition hover:bg-surface"
              >
                <span className="flex items-center gap-2">
                  <KeyRound className="h-3.5 w-3.5 text-amber-400" />
                  <span>
                    <span className="block font-medium">Secrets &amp; API Keys</span>
                    <span className="block text-[10px] text-slate-400">
                      Synced to sandbox .env &amp; Vercel
                    </span>
                  </span>
                </span>
                {envVarCount > 0 && (
                  <span className="rounded-full bg-indigo-500/25 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-200">
                    {envVarCount}
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={() => {
                  setShowShipMenu(false);
                  onOpenCustomDomain();
                }}
                className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs text-slate-200 transition hover:bg-surface"
              >
                <span className="flex items-center gap-2">
                  {!canUseCustomDomain ? (
                    <Lock className="h-3.5 w-3.5 text-amber-400" />
                  ) : (
                    <Globe className="h-3.5 w-3.5 text-emerald-400" />
                  )}
                  <span>
                    <span className="block font-medium">Custom Domain</span>
                    <span className="block text-[10px] text-slate-400">
                      {customDomain
                        ? customDomain
                        : "Connect yourbrand.com + free SSL"}
                    </span>
                  </span>
                </span>
                {!canUseCustomDomain && (
                  <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[9px] font-semibold uppercase text-amber-300">
                    $9+
                  </span>
                )}
              </button>

              <div className="my-1.5 border-t border-border/70" />
              <p className="px-2.5 pb-1 pt-0.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                Export Code &amp; Mobile
              </p>

              <button
                type="button"
                disabled={!sandboxId || exportingZip}
                onClick={() => {
                  setShowShipMenu(false);
                  if (!canExportCode) {
                    onProGate("Export Source Code (ZIP)");
                    return;
                  }
                  onExportZip();
                }}
                className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs text-slate-200 transition hover:bg-surface disabled:opacity-50"
              >
                <span className="flex items-center gap-2">
                  {!canExportCode ? (
                    <Lock className="h-3.5 w-3.5 text-amber-400" />
                  ) : (
                    <Download className="h-3.5 w-3.5 text-indigo-400" />
                  )}
                  <span>
                    <span className="block font-medium">Download Source ZIP</span>
                    <span className="block text-[10px] text-slate-400">
                      Full Next.js + Prisma codebase
                    </span>
                  </span>
                </span>
                {!canExportCode && (
                  <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[9px] font-semibold uppercase text-amber-300">
                    PRO
                  </span>
                )}
              </button>

              <button
                type="button"
                disabled={!sandboxId}
                onClick={() => {
                  setShowShipMenu(false);
                  if (!canExportCode) {
                    onProGate("1-Click Push to GitHub");
                    return;
                  }
                  onOpenGitHub();
                }}
                className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs text-slate-200 transition hover:bg-surface disabled:opacity-50"
              >
                <span className="flex items-center gap-2">
                  {!canExportCode ? (
                    <Lock className="h-3.5 w-3.5 text-amber-400" />
                  ) : (
                    <GitBranch className="h-3.5 w-3.5 text-sky-400" />
                  )}
                  <span>
                    <span className="block font-medium">Push to GitHub</span>
                    <span className="block text-[10px] text-slate-400">
                      Create or sync a GitHub repo
                    </span>
                  </span>
                </span>
                {!canExportCode && (
                  <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[9px] font-semibold uppercase text-amber-300">
                    PRO
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={() => {
                  setShowShipMenu(false);
                  if (!canExportCode) {
                    onProGate("Expo Play Store & iOS App Store Export");
                    return;
                  }
                  onOpenExpo();
                }}
                className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs text-slate-200 transition hover:bg-surface"
              >
                <span className="flex items-center gap-2">
                  {!canExportCode ? (
                    <Lock className="h-3.5 w-3.5 text-amber-400" />
                  ) : (
                    <Smartphone className="h-3.5 w-3.5 text-emerald-400" />
                  )}
                  <span>
                    <span className="block font-medium">Expo Play Store &amp; iOS</span>
                    <span className="block text-[10px] text-slate-400">
                      EAS Build package for mobile stores
                    </span>
                  </span>
                </span>
                {!canExportCode && (
                  <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[9px] font-semibold uppercase text-amber-300">
                    PRO
                  </span>
                )}
              </button>

              <div className="my-1.5 border-t border-border/70" />

              <button
                type="button"
                onClick={() => {
                  setShowShipMenu(false);
                  setShowDeleteMenu(true);
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs text-rose-300 transition hover:bg-rose-500/10 hover:text-rose-200"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Delete App...</span>
              </button>
            </div>
          )}

          {showDeleteMenu && (
            <div className="absolute right-0 top-10 z-50 w-72 rounded-xl border border-rose-500/30 bg-panel p-3.5 shadow-2xl">
              <p className="text-xs font-semibold text-white">
                Delete &ldquo;{projectName}&rdquo;?
              </p>
              <p className="mt-1 text-[11px] leading-relaxed text-slate-400">
                Permanently removes this app, stops its E2B sandbox, deletes its
                cloud snapshot, and unpublishes its Vercel deployment (without
                affecting your other apps).
              </p>
              <div className="mt-3 flex items-center justify-end gap-2">
                <button
                  type="button"
                  disabled={deletingProject}
                  onClick={() => setShowDeleteMenu(false)}
                  className="rounded-lg border border-border bg-surface px-3 py-1.5 text-xs text-slate-300 hover:text-white disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={deletingProject}
                  onClick={() => {
                    onDeleteProject();
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-500 disabled:opacity-50"
                >
                  {deletingProject ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Trash2 className="h-3.5 w-3.5" />
                  )}
                  {deletingProject ? "Deleting..." : "Delete App"}
                </button>
              </div>
            </div>
          )}
        </div>

        {/* 1-Vercel-Project-per-User Deploy */}
        <div className="relative">
          <button
            type="button"
            disabled={!sandboxId}
            onClick={() => {
              setShowHistoryMenu(false);
              setShowShipMenu(false);
              setShowDeleteMenu(false);
              setShowDeployMenu((v) => !v);
            }}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold text-white transition disabled:opacity-50 ${
              deployReadyState === "READY"
                ? "bg-emerald-600 hover:bg-emerald-500"
                : "bg-accent hover:bg-accent-hover"
            }`}
          >
            {deploying ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : deployReadyState === "READY" ? (
              <Globe className="h-3.5 w-3.5" />
            ) : (
              <Rocket className="h-3.5 w-3.5" />
            )}
            {deploying
              ? deployReadyState || "Deploying..."
              : deployReadyState === "READY"
              ? "Deployed"
              : "Deploy to Vercel"}
          </button>

          {showDeployMenu && (
            <div className="absolute right-0 top-10 z-50 w-80 rounded-xl border border-border bg-panel p-3.5 shadow-2xl">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-white">
                  Vercel Deployment
                </span>
                <button
                  type="button"
                  onClick={() => setShowDeployMenu(false)}
                  className="text-xs text-slate-500 hover:text-white"
                >
                  ✕
                </button>
              </div>

              <p className="mt-1 text-[11px] leading-relaxed text-slate-400">
                Deploys as an independent app under your single user project
                {vercelProjectName ? (
                  <>
                    :{" "}
                    <code className="rounded bg-surface px-1 py-0.5 text-indigo-300">
                      {vercelProjectName}
                    </code>
                  </>
                ) : (
                  " (1 Vercel Project per User ID)."
                )}
              </p>

              {deployUrl && (
                <div className="mt-3 rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-2.5 text-xs">
                  <div className="flex items-center justify-between text-[10px] uppercase tracking-wide text-emerald-300">
                    <span>Status: {deployReadyState || "READY"}</span>
                    {deployInspectorUrl && (
                      <a
                        href={deployInspectorUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="underline hover:text-white"
                      >
                        Build Logs
                      </a>
                    )}
                  </div>
                  <a
                    href={deployUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="mt-1.5 flex items-center justify-between gap-2 font-mono text-[11px] text-white hover:text-emerald-200"
                  >
                    <span className="truncate">{deployUrl}</span>
                    <ExternalLink className="h-3.5 w-3.5 shrink-0" />
                  </a>
                </div>
              )}

              <div className="mt-3">
                <label className="mb-1 block text-[10px] font-medium uppercase tracking-wide text-slate-400">
                  Production Postgres URL (optional)
                </label>
                <input
                  type="password"
                  value={prodDatabaseUrl}
                  onChange={(e) => setProdDatabaseUrl(e.target.value)}
                  placeholder="postgresql://user:pass@host/db"
                  className="w-full rounded-lg border border-border bg-surface px-2.5 py-1.5 font-mono text-[11px] text-slate-200 placeholder:text-slate-500 focus:border-accent focus:outline-none"
                />
                <p className="mt-1 text-[10px] text-slate-500">
                  Paste a Neon/Supabase Postgres URI to auto-switch Prisma from
                  SQLite to persistent PostgreSQL on deploy.
                </p>
              </div>

              {deployError && (
                <div className="mt-3 rounded-lg border border-rose-500/30 bg-rose-500/10 p-2.5 text-[11px] text-rose-300">
                  {deployError}
                </div>
              )}

              <div className="mt-3 flex items-center gap-2">
                <button
                  type="button"
                  disabled={deploying || !sandboxId}
                  onClick={onDeployToVercel}
                  className="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-accent py-2 text-xs font-semibold text-white transition hover:bg-accent-hover disabled:opacity-50"
                >
                  {deploying ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      {deployReadyState || "Deploying..."}
                    </>
                  ) : (
                    <>
                      <Rocket className="h-3.5 w-3.5" />
                      {deployUrl ? "Redeploy App" : "Deploy Now"}
                    </>
                  )}
                </button>

                {deploymentId && (
                  <button
                    type="button"
                    disabled={unpublishing || deploying}
                    onClick={onUnpublishDeployment}
                    className="inline-flex items-center gap-1 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-2 text-xs text-rose-300 hover:bg-rose-500/20 disabled:opacity-50"
                    title="Delete only this app deployment"
                  >
                    {unpublishing ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Trash2 className="h-3.5 w-3.5" />
                    )}
                  </button>
                )}
              </div>

              {deploymentId && (
                <button
                  type="button"
                  onClick={() => {
                    setShowDeployMenu(false);
                    onOpenCustomDomain();
                  }}
                  className="mt-2 flex w-full items-center justify-between rounded-lg border border-border bg-surface px-3 py-1.5 text-[11px] text-slate-200 transition hover:border-emerald-500/50 hover:text-white"
                >
                  <span className="flex items-center gap-1.5">
                    <Globe className="h-3.5 w-3.5 text-emerald-400" />
                    {customDomain ? `Domain: ${customDomain}` : "Connect Custom Domain"}
                  </span>
                  <span className="text-[10px] text-indigo-300">Manage →</span>
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
