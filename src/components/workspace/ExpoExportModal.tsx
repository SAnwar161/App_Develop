"use client";

import { useEffect, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  GitBranch,
  Globe,
  Loader2,
  Lock,
  Smartphone,
  Terminal,
  X,
} from "lucide-react";

interface ExpoExportModalProps {
  open: boolean;
  onClose: () => void;
  projectName: string;
  deployUrl: string | null;
  previewUrl: string | null;
  isGame?: boolean;
  onSuccess?: (message: string) => void;
}

function toSlug(name: string): string {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40) || "appforge-mobile"
  );
}

function toBundleLeaf(slug: string): string {
  const leaf = slug.replace(/[^a-z0-9]/g, "") || "app";
  return /^[a-z]/.test(leaf) ? leaf : `app${leaf}`;
}

const SESSION_TOKEN_KEY = "appforge-github-pat";

export function ExpoExportModal({
  open,
  onClose,
  projectName,
  deployUrl,
  previewUrl,
  isGame = false,
  onSuccess,
}: ExpoExportModalProps) {
  const defaultSlug = toSlug(projectName);
  const defaultBundle = `com.appforge.${toBundleLeaf(defaultSlug)}`;

  const [mode, setMode] = useState<"zip" | "github">("zip");
  const [appName, setAppName] = useState(projectName);
  const [appUrl, setAppUrl] = useState(deployUrl || previewUrl || "");
  const [androidPackage, setAndroidPackage] = useState(defaultBundle);
  const [iosBundleId, setIosBundleId] = useState(defaultBundle);
  const [version, setVersion] = useState("1.0.0");
  const [themeColor, setThemeColor] = useState("#0f172a");
  const [orientation, setOrientation] = useState<"portrait" | "default">(
    isGame ? "default" : "portrait"
  );

  // GitHub push fields
  const [repoName, setRepoName] = useState(`${defaultSlug}-mobile`);
  const [isPrivate, setIsPrivate] = useState(true);
  const [githubToken, setGithubToken] = useState("");
  const [showToken, setShowToken] = useState(false);
  const [hasServerToken, setHasServerToken] = useState(false);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [pushedRepoUrl, setPushedRepoUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setSuccessMsg(null);
    setPushedRepoUrl(null);
    setAppName(projectName);
    const nextUrl = deployUrl || previewUrl || "";
    if (nextUrl) setAppUrl(nextUrl);

    const slug = toSlug(projectName);
    const bundle = `com.appforge.${toBundleLeaf(slug)}`;
    setAndroidPackage((prev) => prev || bundle);
    setIosBundleId((prev) => prev || bundle);
    setRepoName((prev) => prev || `${slug}-mobile`);

    try {
      const cached = sessionStorage.getItem(SESSION_TOKEN_KEY);
      if (cached) setGithubToken(cached);
    } catch {
      // Ignore
    }

    fetch("/api/github/push", { cache: "no-store" })
      .then((res) => res.json())
      .then((data) => setHasServerToken(Boolean(data?.hasServerToken)))
      .catch(() => {});
  }, [open, projectName, deployUrl, previewUrl]);

  if (!open) return null;

  const isUsingEphemeralPreview =
    !deployUrl && Boolean(previewUrl) && appUrl === previewUrl;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);
    setPushedRepoUrl(null);

    if (!appUrl.trim().startsWith("http")) {
      setError("Enter a valid https:// URL for your live app.");
      return;
    }

    if (mode === "github" && !githubToken.trim() && !hasServerToken) {
      setError("Paste a GitHub Personal Access Token (with repo scope) to push.");
      return;
    }

    setBusy(true);
    try {
      if (mode === "github" && githubToken.trim()) {
        try {
          sessionStorage.setItem(SESSION_TOKEN_KEY, githubToken.trim());
        } catch {
          // Ignore
        }
      }

      const slug = toSlug(appName);
      const res = await fetch("/api/expo/export", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode,
          appName: appName.trim(),
          slug,
          appUrl: appUrl.trim(),
          androidPackage: androidPackage.trim(),
          iosBundleId: iosBundleId.trim(),
          version: version.trim() || "1.0.0",
          themeColor,
          orientation,
          repoName: repoName.trim() || `${slug}-mobile`,
          isPrivate,
          githubToken: githubToken.trim() || undefined,
        }),
      });

      if (mode === "zip") {
        if (!res.ok) {
          const errJson = await res.json().catch(() => ({}));
          throw new Error(errJson?.error || `HTTP ${res.status}`);
        }
        const blob = await res.blob();
        const dlUrl = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = dlUrl;
        a.download = `${slug}-expo-mobile.zip`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(dlUrl);

        const msg = `Downloaded ${slug}-expo-mobile.zip (Play Store + iOS EAS ready)!`;
        setSuccessMsg(msg);
        onSuccess?.(msg);
      } else {
        const json = await res.json();
        if (!res.ok) {
          throw new Error(json?.error || `HTTP ${res.status}`);
        }
        setPushedRepoUrl(json.repoUrl as string);
        const msg = `Pushed Expo mobile project (${json.fileCount} files) to GitHub!`;
        setSuccessMsg(msg);
        onSuccess?.(msg);
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Failed to export Expo mobile project."
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[90vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-border bg-panel shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-border px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-300">
              <Smartphone className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-white">
                Expo Store Export (Google Play &amp; iOS App Store)
              </h2>
              <p className="text-[11px] text-slate-400">
                Generates a complete Expo + EAS Build project for Android (.aab)
                &amp; iOS (.ipa).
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

        {/* Body */}
        <form onSubmit={handleSubmit} className="flex-1 space-y-4 overflow-y-auto p-5">
          {/* Output Mode Toggle */}
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setMode("zip")}
              className={`flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                mode === "zip"
                  ? "border-indigo-500 bg-accent-soft text-indigo-200"
                  : "border-border bg-surface text-slate-400 hover:text-white"
              }`}
            >
              <Download className="h-3.5 w-3.5" />
              Download Expo ZIP
            </button>
            <button
              type="button"
              onClick={() => setMode("github")}
              className={`flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                mode === "github"
                  ? "border-indigo-500 bg-accent-soft text-indigo-200"
                  : "border-border bg-surface text-slate-400 hover:text-white"
              }`}
            >
              <GitBranch className="h-3.5 w-3.5" />
              Push Expo Repo to GitHub
            </button>
          </div>

          {isUsingEphemeralPreview && (
            <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200">
              Currently pointing to your temporary E2B preview URL. Click{" "}
              <strong>Deploy</strong> first for a permanent Vercel HTTPS URL
              before submitting to Google Play or Apple App Store.
            </div>
          )}

          {/* App URL */}
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-300">
              Live App URL (Vercel Production URL)
            </label>
            <input
              type="url"
              required
              value={appUrl}
              onChange={(e) => setAppUrl(e.target.value)}
              placeholder="https://your-app.vercel.app"
              className="w-full rounded-lg border border-border bg-surface px-3 py-2 font-mono text-xs text-white placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
            />
          </div>

          {/* App Name + Version */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1.6fr_0.8fr]">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-300">
                Store Display Name
              </label>
              <input
                type="text"
                required
                value={appName}
                onChange={(e) => setAppName(e.target.value)}
                placeholder="My Awesome App"
                className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-xs text-white focus:border-indigo-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-300">
                Version
              </label>
              <input
                type="text"
                value={version}
                onChange={(e) => setVersion(e.target.value)}
                placeholder="1.0.0"
                className="w-full rounded-lg border border-border bg-surface px-3 py-2 font-mono text-xs text-white focus:border-indigo-500 focus:outline-none"
              />
            </div>
          </div>

          {/* Android Package + iOS Bundle ID */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-300">
                Android Package (Play Store)
              </label>
              <input
                type="text"
                required
                value={androidPackage}
                onChange={(e) => setAndroidPackage(e.target.value)}
                placeholder="com.yourcompany.myapp"
                className="w-full rounded-lg border border-border bg-surface px-3 py-2 font-mono text-xs text-white focus:border-indigo-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-300">
                iOS Bundle ID (App Store)
              </label>
              <input
                type="text"
                required
                value={iosBundleId}
                onChange={(e) => setIosBundleId(e.target.value)}
                placeholder="com.yourcompany.myapp"
                className="w-full rounded-lg border border-border bg-surface px-3 py-2 font-mono text-xs text-white focus:border-indigo-500 focus:outline-none"
              />
            </div>
          </div>

          {/* Orientation + Splash/Icon Color */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-300">
                Orientation
              </label>
              <select
                value={orientation}
                onChange={(e) =>
                  setOrientation(e.target.value as "portrait" | "default")
                }
                className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-xs text-white focus:border-indigo-500 focus:outline-none"
              >
                <option value="portrait">Portrait (Standard Mobile App)</option>
                <option value="default">
                  Auto Rotate (Best for 2D/3D Games)
                </option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-300">
                Icon &amp; Splash Theme Color
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={themeColor}
                  onChange={(e) => setThemeColor(e.target.value)}
                  className="h-8 w-10 cursor-pointer rounded border border-border bg-surface p-0.5"
                />
                <input
                  type="text"
                  value={themeColor}
                  onChange={(e) => setThemeColor(e.target.value)}
                  className="flex-1 rounded-lg border border-border bg-surface px-2.5 py-1.5 font-mono text-xs text-white focus:border-indigo-500 focus:outline-none"
                />
              </div>
            </div>
          </div>

          {/* GitHub Push Fields */}
          {mode === "github" && (
            <div className="space-y-3 rounded-xl border border-border bg-surface/60 p-3.5">
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-[1.4fr_1fr]">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-300">
                    GitHub Repository Name
                  </label>
                  <input
                    type="text"
                    required
                    value={repoName}
                    onChange={(e) =>
                      setRepoName(
                        e.target.value
                          .toLowerCase()
                          .replace(/[^a-z0-9._-]/g, "-")
                      )
                    }
                    className="w-full rounded-lg border border-border bg-panel px-2.5 py-1.5 font-mono text-xs text-white focus:border-indigo-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-300">
                    Visibility
                  </label>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => setIsPrivate(true)}
                      className={`inline-flex items-center justify-center gap-1 rounded-lg border py-1.5 text-[11px] font-medium ${
                        isPrivate
                          ? "border-indigo-500 bg-accent-soft text-indigo-200"
                          : "border-border bg-panel text-slate-400"
                      }`}
                    >
                      <Lock className="h-3 w-3" /> Private
                    </button>
                    <button
                      type="button"
                      onClick={() => setIsPrivate(false)}
                      className={`inline-flex items-center justify-center gap-1 rounded-lg border py-1.5 text-[11px] font-medium ${
                        !isPrivate
                          ? "border-indigo-500 bg-accent-soft text-indigo-200"
                          : "border-border bg-panel text-slate-400"
                      }`}
                    >
                      <Globe className="h-3 w-3" /> Public
                    </button>
                  </div>
                </div>
              </div>

              <div>
                <div className="mb-1 flex items-center justify-between">
                  <label className="text-xs font-medium text-slate-300">
                    GitHub Personal Access Token{" "}
                    {hasServerToken && (
                      <span className="font-normal text-emerald-400">
                        (optional)
                      </span>
                    )}
                  </label>
                  <a
                    href="https://github.com/settings/tokens/new?scopes=repo&description=AppForge+Expo"
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-[11px] text-indigo-400 hover:text-indigo-300"
                  >
                    Create token <ExternalLink className="h-2.5 w-2.5" />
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
                    className="w-full rounded-lg border border-border bg-panel py-1.5 pl-2.5 pr-9 font-mono text-xs text-white placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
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
            </div>
          )}

          {/* EAS Build Commands Cheat Sheet */}
          <div className="rounded-xl border border-border/80 bg-canvas/80 p-3 font-mono text-[11px] text-slate-300">
            <div className="mb-1.5 flex items-center gap-1.5 font-sans text-[11px] font-semibold text-slate-400">
              <Terminal className="h-3.5 w-3.5 text-indigo-400" />
              Build &amp; Submit with Expo EAS (Android Play Store + iOS App Store)
            </div>
            <div className="space-y-1 text-emerald-300/90">
              <div>npm install &amp;&amp; npx expo start</div>
              <div>npx eas build --platform all --profile production</div>
              <div>npx eas submit --platform all</div>
            </div>
          </div>

          {error && (
            <div className="flex items-center gap-2 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {successMsg && (
            <div className="space-y-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3 text-xs text-emerald-200">
              <div className="flex items-center gap-2 font-medium">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                <span>{successMsg}</span>
              </div>
              {pushedRepoUrl && (
                <a
                  href={pushedRepoUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500"
                >
                  Open Expo Repo on GitHub
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              )}
              <p className="text-[11px] text-emerald-200/85">
                <strong>Next step:</strong>{" "}
                {pushedRepoUrl
                  ? "Clone your Expo repo (or connect it on expo.dev), run `npm install && npx expo start` to test on your phone, then run `npx eas build --platform all --profile production` for Play Store & App Store."
                  : "Unzip the downloaded folder, run `npm install && npx expo start` to test on your phone with Expo Go, then run `npx eas build --platform all --profile production` to build Play Store (.aab) & iOS (.ipa) files."}
              </p>
            </div>
          )}

          {/* Footer Buttons */}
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
              disabled={busy}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-emerald-500 disabled:opacity-50"
            >
              {busy ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  {mode === "zip" ? "Generating Expo ZIP..." : "Pushing to GitHub..."}
                </>
              ) : mode === "zip" ? (
                <>
                  <Download className="h-3.5 w-3.5" />
                  Download Expo ZIP
                </>
              ) : (
                <>
                  <GitBranch className="h-3.5 w-3.5" />
                  Push Expo to GitHub
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
