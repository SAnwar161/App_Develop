"use client";

import { useEffect, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  ExternalLink,
  Eye,
  EyeOff,
  GitBranch,
  Globe,
  Loader2,
  Lock,
  ShieldCheck,
  X,
} from "lucide-react";

interface GitHubPushModalProps {
  open: boolean;
  onClose: () => void;
  projectId: string;
  projectName: string;
  sandboxId: string | null;
  onPushed?: (repoUrl: string) => void;
}

interface PushResult {
  owner: string;
  repoName: string;
  branch: string;
  repoUrl: string;
  commitSha: string;
  commitUrl: string;
  fileCount: number;
  created: boolean;
}

function toRepoSlug(name: string): string {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9._-]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60) || "appforge-app"
  );
}

const SESSION_TOKEN_KEY = "appforge-github-pat";

export function GitHubPushModal({
  open,
  onClose,
  projectId,
  projectName,
  sandboxId,
  onPushed,
}: GitHubPushModalProps) {
  const [repoName, setRepoName] = useState(toRepoSlug(projectName));
  const [isPrivate, setIsPrivate] = useState(true);
  const [commitMessage, setCommitMessage] = useState(
    "Push generated app from AppForge Studio"
  );
  const [githubToken, setGithubToken] = useState("");
  const [showToken, setShowToken] = useState(false);
  const [hasServerToken, setHasServerToken] = useState(false);
  const [savedRepoUrl, setSavedRepoUrl] = useState<string | null>(null);
  const [pushing, setPushing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<PushResult | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setResult(null);
    setRepoName((prev) => prev || toRepoSlug(projectName));

    try {
      const cached = sessionStorage.getItem(SESSION_TOKEN_KEY);
      if (cached) setGithubToken(cached);
    } catch {
      // Ignore storage errors
    }

    fetch(`/api/github/push?projectId=${encodeURIComponent(projectId)}`, {
      cache: "no-store",
    })
      .then((res) => res.json())
      .then((data) => {
        setHasServerToken(Boolean(data?.hasServerToken));
        if (typeof data?.savedRepoUrl === "string" && data.savedRepoUrl) {
          setSavedRepoUrl(data.savedRepoUrl);
          const slug = data.savedRepoUrl.split("/").filter(Boolean).pop();
          if (slug) setRepoName(slug);
        }
      })
      .catch(() => {
        // Non-fatal
      });
  }, [open, projectId, projectName]);

  if (!open) return null;

  async function handlePush(e: React.FormEvent) {
    e.preventDefault();
    if (!sandboxId) {
      setError("Sandbox is not running yet. Wait for the sandbox to boot.");
      return;
    }
    if (!repoName.trim()) {
      setError("Enter a repository name.");
      return;
    }
    if (!githubToken.trim() && !hasServerToken) {
      setError(
        "Paste a GitHub Personal Access Token (with repo scope) to push."
      );
      return;
    }

    setPushing(true);
    setError(null);
    setResult(null);

    try {
      if (githubToken.trim()) {
        try {
          sessionStorage.setItem(SESSION_TOKEN_KEY, githubToken.trim());
        } catch {
          // Ignore
        }
      }

      const res = await fetch("/api/github/push", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          projectId,
          sandboxId,
          repoName: repoName.trim(),
          description: `${projectName} — generated with AppForge Studio`,
          isPrivate,
          commitMessage:
            commitMessage.trim() || "Push generated app from AppForge Studio",
          githubToken: githubToken.trim() || undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json?.error || `HTTP ${res.status}`);
      }
      const pushResult = json as PushResult;
      setResult(pushResult);
      setSavedRepoUrl(pushResult.repoUrl);
      onPushed?.(pushResult.repoUrl);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Failed to push project to GitHub."
      );
    } finally {
      setPushing(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-border bg-panel shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-border px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-700/60 text-white">
              <GitBranch className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-white">
                Push App to GitHub
              </h2>
              <p className="text-[11px] text-slate-400">
                Create a new repo or push a fresh commit to an existing one.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-surface hover:text-white"
            aria-label="Close"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handlePush} className="space-y-4 p-5">
          {savedRepoUrl && !result && (
            <div className="flex items-center justify-between gap-2 rounded-xl border border-border bg-surface/70 px-3 py-2 text-xs">
              <span className="truncate text-slate-300">
                Linked repo:{" "}
                <span className="font-mono text-indigo-300">
                  {savedRepoUrl.replace(/^https?:\/\/github\.com\//, "")}
                </span>
              </span>
              <a
                href={savedRepoUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex shrink-0 items-center gap-1 text-indigo-400 hover:text-indigo-300"
              >
                Open <ExternalLink className="h-3 w-3" />
              </a>
            </div>
          )}

          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-300">
              Repository Name
            </label>
            <input
              type="text"
              required
              value={repoName}
              onChange={(e) =>
                setRepoName(
                  e.target.value.toLowerCase().replace(/[^a-z0-9._-]/g, "-")
                )
              }
              placeholder="my-awesome-app"
              className="w-full rounded-lg border border-border bg-surface px-3 py-2 font-mono text-xs text-white placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
            />
            <p className="mt-1 text-[11px] text-slate-500">
              If this repository already exists under your GitHub account, a new
              commit will be pushed to its default branch.
            </p>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => setIsPrivate(true)}
              className={`flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-medium transition ${
                isPrivate
                  ? "border-indigo-500/60 bg-indigo-500/15 text-indigo-200"
                  : "border-border bg-surface text-slate-400 hover:text-white"
              }`}
            >
              <Lock className="h-3.5 w-3.5" />
              Private Repo
            </button>
            <button
              type="button"
              onClick={() => setIsPrivate(false)}
              className={`flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-medium transition ${
                !isPrivate
                  ? "border-indigo-500/60 bg-indigo-500/15 text-indigo-200"
                  : "border-border bg-surface text-slate-400 hover:text-white"
              }`}
            >
              <Globe className="h-3.5 w-3.5" />
              Public Repo
            </button>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-300">
              Commit Message
            </label>
            <input
              type="text"
              value={commitMessage}
              onChange={(e) => setCommitMessage(e.target.value)}
              placeholder="Push generated app from AppForge Studio"
              className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-xs text-white placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
            />
          </div>

          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <label className="text-xs font-medium text-slate-300">
                GitHub Personal Access Token{" "}
                {hasServerToken && (
                  <span className="font-normal text-emerald-400">
                    (optional — server token active)
                  </span>
                )}
              </label>
              <a
                href="https://github.com/settings/tokens/new?scopes=repo&description=AppForge+Studio"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-[11px] text-indigo-400 hover:text-indigo-300"
              >
                Create token
                <ExternalLink className="h-2.5 w-2.5" />
              </a>
            </div>
            <div className="relative">
              <input
                type={showToken ? "text" : "password"}
                value={githubToken}
                onChange={(e) => setGithubToken(e.target.value)}
                placeholder={
                  hasServerToken
                    ? "Leave blank to use default GITHUB_TOKEN"
                    : "ghp_... or github_pat_..."
                }
                className="w-full rounded-lg border border-border bg-surface py-2 pl-3 pr-9 font-mono text-xs text-white placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setShowToken((v) => !v)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
              >
                {showToken ? (
                  <EyeOff className="h-3.5 w-3.5" />
                ) : (
                  <Eye className="h-3.5 w-3.5" />
                )}
              </button>
            </div>
          </div>

          <div className="flex items-start gap-2 rounded-xl border border-border/80 bg-surface/60 px-3 py-2 text-[11px] text-slate-400">
            <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />
            <span>
              Safe push: <code className="text-slate-300">.env</code>,{" "}
              <code className="text-slate-300">node_modules</code>,{" "}
              <code className="text-slate-300">.next</code>, and{" "}
              <code className="text-slate-300">*.db</code> are automatically
              excluded. A clean{" "}
              <code className="text-slate-300">.env.example</code> is included.
            </span>
          </div>

          {error && (
            <div className="flex items-center gap-2 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {result && (
            <div className="space-y-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3 text-xs text-emerald-100">
              <div className="flex items-center gap-2 font-semibold text-emerald-300">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                {result.created
                  ? `Created ${result.owner}/${result.repoName} & pushed ${result.fileCount} files!`
                  : `Pushed ${result.fileCount} files to ${result.owner}/${result.repoName} (${result.branch})!`}
              </div>
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <a
                  href={result.repoUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-emerald-500"
                >
                  Open Repository
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
                <a
                  href={result.commitUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 rounded-lg border border-emerald-400/30 bg-emerald-950/50 px-2.5 py-1.5 font-mono text-[11px] text-emerald-200 hover:text-white"
                >
                  Commit {result.commitSha.slice(0, 7)}
                  <ExternalLink className="h-3 w-3" />
                </a>
              </div>
              <p className="pt-1 text-[11px] text-emerald-200/85">
                <strong>Next step:</strong> Open your repository to inspect or
                clone the code, or click <strong>Deploy</strong> /{" "}
                <strong>Expo iOS/Android</strong> in the workspace to publish.
              </p>
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-border bg-surface px-3.5 py-2 text-xs text-slate-300 hover:text-white"
            >
              Close
            </button>
            <button
              type="submit"
              disabled={pushing || !sandboxId}
              className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-4 py-2 text-xs font-semibold text-white transition hover:bg-indigo-500 disabled:opacity-50"
            >
              {pushing ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Pushing to GitHub...
                </>
              ) : (
                <>
                  <GitBranch className="h-3.5 w-3.5" />
                  Push to GitHub
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
