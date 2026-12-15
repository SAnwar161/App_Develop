"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  CheckCircle2,
  DollarSign,
  FileArchive,
  FolderUp,
  Loader2,
  Store,
  Upload,
  X,
} from "lucide-react";
import { APP_TYPE_PRESETS, type AppBuildType } from "@/lib/app-types";

interface ImportLocalAppModalProps {
  open: boolean;
  onClose: () => void;
  defaultPublishToMarketplace?: boolean;
  onImported?: (result: { projectId: string; listingId: string | null }) => void;
}

const CLIENT_SKIP_DIRS = new Set([
  "node_modules",
  ".next",
  ".git",
  ".vercel",
  ".turbo",
  "dist",
  "build",
  "out",
  "coverage",
  "__MACOSX",
  ".cache",
  ".idea",
  ".vscode",
]);

const CLIENT_SKIP_FILES = new Set([
  ".env",
  ".env.local",
  ".env.production",
  ".env.development",
  ".DS_Store",
  "Thumbs.db",
  "package-lock.json",
  "yarn.lock",
  "pnpm-lock.yaml",
]);

function shouldIncludeClientFile(relPath: string, size: number): boolean {
  if (size > 2 * 1024 * 1024) return false;
  const parts = relPath.replace(/\\/g, "/").split("/").filter(Boolean);
  if (parts.length === 0) return false;
  for (const seg of parts.slice(0, -1)) {
    if (CLIENT_SKIP_DIRS.has(seg)) return false;
  }
  const name = parts[parts.length - 1];
  if (
    CLIENT_SKIP_FILES.has(name) ||
    name.startsWith(".env.") ||
    name.endsWith(".db-journal") ||
    name.endsWith(".log")
  ) {
    return false;
  }
  return true;
}

function arrayBufferToBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

async function gzipStringIfSupported(text: string): Promise<Blob> {
  const encoded = new TextEncoder().encode(text);
  if (typeof CompressionStream !== "undefined") {
    try {
      const cs = new CompressionStream("gzip");
      const stream = new Blob([encoded]).stream().pipeThrough(cs);
      return await new Response(stream).blob();
    } catch {
      // Fallback to plain JSON blob
    }
  }
  return new Blob([encoded], { type: "application/json" });
}

export function ImportLocalAppModal({
  open,
  onClose,
  defaultPublishToMarketplace = false,
  onImported,
}: ImportLocalAppModalProps) {
  const router = useRouter();
  const folderInputRef = useRef<HTMLInputElement>(null);
  const zipInputRef = useRef<HTMLInputElement>(null);

  const [sourceKind, setSourceKind] = useState<"none" | "folder" | "zip">("none");
  const [zipFile, setZipFile] = useState<File | null>(null);
  const [folderFiles, setFolderFiles] = useState<
    Array<{ path: string; file: File }>
  >([]);
  const [scanSummary, setScanSummary] = useState<string | null>(null);

  const [title, setTitle] = useState("");
  const [appType, setAppType] = useState<AppBuildType>("web-app");
  const [tagline, setTagline] = useState("");
  const [description, setDescription] = useState("");
  const [liveDemoUrl, setLiveDemoUrl] = useState("");
  const [publishToMarketplace, setPublishToMarketplace] = useState(
    defaultPublishToMarketplace
  );
  const [listingType, setListingType] = useState<"one_time" | "free">(
    "one_time"
  );
  const [priceUsd, setPriceUsd] = useState("19");
  const [tagsText, setTagsText] = useState("Full-Stack, Curated");
  const [supportEmail, setSupportEmail] = useState("");

  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{
    projectId: string;
    listingId: string | null;
    fileCount: number;
    snapshotBytes: number;
  } | null>(null);

  if (!open) return null;

  function resetAll() {
    setSourceKind("none");
    setZipFile(null);
    setFolderFiles([]);
    setScanSummary(null);
    setTitle("");
    setTagline("");
    setDescription("");
    setLiveDemoUrl("");
    setError(null);
    setResult(null);
  }

  async function handleFolderPicked(fileList: FileList | null) {
    if (!fileList || fileList.length === 0) return;
    setError(null);
    setResult(null);

    const picked: Array<{ path: string; file: File }> = [];
    let skipped = 0;
    let totalBytes = 0;
    let detectedRootName = "";

    for (const file of Array.from(fileList)) {
      const rel =
        (file as File & { webkitRelativePath?: string }).webkitRelativePath ||
        file.name;
      if (!detectedRootName && rel.includes("/")) {
        detectedRootName = rel.split("/")[0];
      }
      if (!shouldIncludeClientFile(rel, file.size)) {
        skipped++;
        continue;
      }
      totalBytes += file.size;
      if (totalBytes > 15 * 1024 * 1024) {
        setError(
          "Selected source files exceed 15 MB. Remove large media/assets or upload a slim ZIP."
        );
        return;
      }
      picked.push({ path: rel, file });
      if (picked.length >= 400) break;
    }

    if (picked.length === 0) {
      setError("No source files found in the selected folder.");
      return;
    }

    setSourceKind("folder");
    setZipFile(null);
    setFolderFiles(picked);
    const kb = Math.max(1, Math.round(totalBytes / 1024));
    setScanSummary(
      `Ready: ${picked.length} source files (${kb.toLocaleString()} KB)${
        skipped > 0 ? ` • skipped ${skipped} build/ignored files` : ""
      }`
    );

    // Auto-fill title from package.json name or folder name
    if (!title.trim()) {
      const pkgEntry = picked.find(
        (p) =>
          p.path === "package.json" ||
          p.path.split("/").slice(1).join("/") === "package.json"
      );
      let inferred = detectedRootName;
      if (pkgEntry) {
        try {
          const pkgJson = JSON.parse(await pkgEntry.file.text()) as {
            name?: string;
            description?: string;
          };
          if (pkgJson.name && pkgJson.name !== "appforge-generated-app") {
            inferred = pkgJson.name;
          }
          if (pkgJson.description && !tagline.trim()) {
            setTagline(pkgJson.description.slice(0, 180));
          }
        } catch {
          // Ignore invalid package.json
        }
      }
      if (inferred) {
        const pretty = inferred
          .replace(/[-_]+/g, " ")
          .replace(/\b\w/g, (c) => c.toUpperCase());
        setTitle(pretty);
      }
    }
  }

  function handleZipPicked(fileList: FileList | null) {
    const file = fileList?.[0];
    if (!file) return;
    setError(null);
    setResult(null);

    if (file.size > 4.2 * 1024 * 1024) {
      setError(
        "ZIP file must be under 4.2 MB (make sure node_modules, .next, and .git are excluded before zipping, or use Pick Local Folder instead!)."
      );
      return;
    }

    setSourceKind("zip");
    setZipFile(file);
    setFolderFiles([]);
    const kb = Math.max(1, Math.round(file.size / 1024));
    setScanSummary(`ZIP selected: ${file.name} (${kb.toLocaleString()} KB)`);

    if (!title.trim()) {
      const base = file.name
        .replace(/\.zip$/i, "")
        .replace(/[-_]+/g, " ")
        .replace(/\b\w/g, (c) => c.toUpperCase());
      setTitle(base);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (uploading) return;
    if (sourceKind === "none") {
      setError("Pick a local project folder or upload a .zip archive first.");
      return;
    }
    if (title.trim().length < 2) {
      setError("Enter an app title (at least 2 characters).");
      return;
    }

    setUploading(true);
    setError(null);

    try {
      const form = new FormData();
      form.append("title", title.trim());
      form.append("appType", appType);
      form.append("tagline", tagline.trim());
      form.append("description", description.trim());
      form.append("liveDemoUrl", liveDemoUrl.trim());
      form.append("publishToMarketplace", String(publishToMarketplace));
      form.append("listingType", listingType);
      form.append("priceUsd", listingType === "free" ? "0" : priceUsd);
      form.append("tags", tagsText);
      form.append("supportEmail", supportEmail.trim());

      if (sourceKind === "zip" && zipFile) {
        form.append("zipFile", zipFile, zipFile.name);
      } else if (sourceKind === "folder" && folderFiles.length > 0) {
        const serialized: Array<{ path: string; base64: string }> = [];
        for (const item of folderFiles) {
          const buf = await item.file.arrayBuffer();
          serialized.push({
            path: item.path,
            base64: arrayBufferToBase64(buf),
          });
        }
        const blob = await gzipStringIfSupported(
          JSON.stringify({ files: serialized })
        );
        if (blob.size > 4.2 * 1024 * 1024) {
          throw new Error(
            "Compressed source bundle exceeds 4.2 MB upload limit. Remove large images/videos from public/ and try again."
          );
        }
        form.append("filesBundle", blob, "project-bundle.json.gz");
      }

      const res = await fetch("/api/marketplace/import-local", {
        method: "POST",
        body: form,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.projectId) {
        throw new Error(data.error || "Failed to import local app.");
      }

      setResult({
        projectId: data.projectId,
        listingId: data.listingId ?? null,
        fileCount: data.fileCount ?? 0,
        snapshotBytes: data.snapshotBytes ?? 0,
      });
      onImported?.({
        projectId: data.projectId,
        listingId: data.listingId ?? null,
      });
      router.refresh();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not import local app."
      );
    } finally {
      setUploading(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget && !uploading) onClose();
      }}
    >
      <div className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-border bg-panel p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-500/20 text-indigo-300">
              <FolderUp className="h-4 w-4" />
            </div>
            <div>
              <span className="rounded-full bg-amber-500/20 px-2 py-0.5 text-[10px] font-semibold uppercase text-amber-300">
                Admin Tool
              </span>
              <h2 className="mt-0.5 text-base font-semibold text-white">
                Import App from Your Computer
              </h2>
            </div>
          </div>
          <button
            type="button"
            disabled={uploading}
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-surface hover:text-white disabled:opacity-50"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {result ? (
          <div className="mt-5 space-y-4">
            <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-4 text-xs text-emerald-100">
              <div className="flex items-center gap-2 font-semibold text-emerald-300">
                <CheckCircle2 className="h-4 w-4" />
                App Imported Successfully!
              </div>
              <p className="mt-1.5 text-slate-300">
                Uploaded <strong>{result.fileCount} files</strong> (
                {Math.max(1, Math.round(result.snapshotBytes / 1024))} KB
                compressed snapshot) to Supabase Storage.
                {result.listingId
                  ? " Published live to AppForge Marketplace!"
                  : ""}
              </p>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => resetAll()}
                className="rounded-lg border border-border bg-surface px-3 py-2 text-xs text-slate-300 hover:text-white"
              >
                Import Another
              </button>
              {result.listingId && (
                <Link
                  href="/gallery"
                  onClick={onClose}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-3.5 py-2 text-xs font-semibold text-emerald-200 hover:bg-emerald-500/25"
                >
                  <Store className="h-3.5 w-3.5" />
                  View in Marketplace
                </Link>
              )}
              <Link
                href={`/project/${encodeURIComponent(result.projectId)}`}
                onClick={onClose}
                className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-4 py-2 text-xs font-semibold text-white hover:bg-accent-hover"
              >
                Open in Studio →
              </Link>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="mt-4 space-y-4">
            {/* Hidden file inputs */}
            <input
              ref={folderInputRef}
              type="file"
              multiple
              {...({ webkitdirectory: "", directory: "" } as Record<
                string,
                string
              >)}
              className="hidden"
              onChange={(e) => {
                void handleFolderPicked(e.target.files);
                e.target.value = "";
              }}
            />
            <input
              ref={zipInputRef}
              type="file"
              accept=".zip,application/zip"
              className="hidden"
              onChange={(e) => {
                handleZipPicked(e.target.files);
                e.target.value = "";
              }}
            />

            {/* Source Picker Cards */}
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => folderInputRef.current?.click()}
                className={`flex flex-col items-center justify-center rounded-xl border border-dashed p-4 text-center transition ${
                  sourceKind === "folder"
                    ? "border-indigo-400 bg-indigo-500/15 text-white"
                    : "border-border bg-surface/60 text-slate-300 hover:border-indigo-500/60 hover:text-white"
                }`}
              >
                <FolderUp className="h-5 w-5 text-indigo-400" />
                <span className="mt-1.5 text-xs font-semibold">
                  Pick Local Folder
                </span>
                <span className="mt-0.5 text-[10px] text-slate-400">
                  Auto-skips node_modules, .next, .git &amp; .env
                </span>
              </button>

              <button
                type="button"
                onClick={() => zipInputRef.current?.click()}
                className={`flex flex-col items-center justify-center rounded-xl border border-dashed p-4 text-center transition ${
                  sourceKind === "zip"
                    ? "border-indigo-400 bg-indigo-500/15 text-white"
                    : "border-border bg-surface/60 text-slate-300 hover:border-indigo-500/60 hover:text-white"
                }`}
              >
                <FileArchive className="h-5 w-5 text-emerald-400" />
                <span className="mt-1.5 text-xs font-semibold">
                  Upload .ZIP Archive
                </span>
                <span className="mt-0.5 text-[10px] text-slate-400">
                  Source ZIP under 4.2 MB (no node_modules)
                </span>
              </button>
            </div>

            {scanSummary && (
              <div className="flex items-center gap-2 rounded-lg border border-indigo-500/30 bg-indigo-500/10 px-3 py-2 text-[11px] text-indigo-200">
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                <span>{scanSummary}</span>
              </div>
            )}

            {/* Metadata Fields */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-[11px] font-medium text-slate-300">
                  App Name
                </label>
                <input
                  type="text"
                  required
                  maxLength={120}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. Clinic Appointment Pro"
                  className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-xs text-white focus:border-accent focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium text-slate-300">
                  Category
                </label>
                <select
                  value={appType}
                  onChange={(e) => setAppType(e.target.value as AppBuildType)}
                  className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-xs text-white focus:border-accent focus:outline-none"
                >
                  {APP_TYPE_PRESETS.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-medium text-slate-300">
                Short Tagline
              </label>
              <input
                type="text"
                maxLength={180}
                value={tagline}
                onChange={(e) => setTagline(e.target.value)}
                placeholder="One-line summary of what this app does..."
                className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-xs text-white focus:border-accent focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-medium text-slate-300">
                Live Demo URL (optional — or deploy from Studio after import)
              </label>
              <input
                type="url"
                value={liveDemoUrl}
                onChange={(e) => setLiveDemoUrl(e.target.value)}
                placeholder="https://my-app-demo.vercel.app"
                className="w-full rounded-lg border border-border bg-surface px-3 py-1.5 font-mono text-xs text-white placeholder:text-slate-500 focus:border-accent focus:outline-none"
              />
            </div>

            {/* Publish to Marketplace Option */}
            <div className="rounded-xl border border-border bg-surface/60 p-3.5">
              <label className="flex cursor-pointer items-center justify-between gap-2">
                <span className="flex items-center gap-2 text-xs font-semibold text-white">
                  <Store className="h-3.5 w-3.5 text-emerald-400" />
                  Publish directly to AppForge Marketplace
                </span>
                <input
                  type="checkbox"
                  checked={publishToMarketplace}
                  onChange={(e) => setPublishToMarketplace(e.target.checked)}
                  className="h-4 w-4 accent-emerald-500"
                />
              </label>

              {publishToMarketplace && (
                <div className="mt-3 space-y-3 border-t border-border/60 pt-3">
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setListingType("one_time")}
                      className={`rounded-lg border px-3 py-2 text-left text-xs font-semibold transition ${
                        listingType === "one_time"
                          ? "border-emerald-500/60 bg-emerald-500/15 text-emerald-200"
                          : "border-border bg-panel text-slate-400 hover:text-white"
                      }`}
                    >
                      <DollarSign className="mr-1 inline h-3 w-3" />
                      One-Time Paid
                    </button>
                    <button
                      type="button"
                      onClick={() => setListingType("free")}
                      className={`rounded-lg border px-3 py-2 text-left text-xs font-semibold transition ${
                        listingType === "free"
                          ? "border-indigo-500/60 bg-indigo-500/15 text-indigo-200"
                          : "border-border bg-panel text-slate-400 hover:text-white"
                      }`}
                    >
                      Free Clone
                    </button>
                  </div>

                  {listingType === "one_time" && (
                    <div className="flex items-center gap-3">
                      <div className="relative w-28">
                        <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-xs text-slate-400">
                          $
                        </span>
                        <input
                          type="number"
                          min={1}
                          max={999}
                          step={1}
                          value={priceUsd}
                          onChange={(e) => setPriceUsd(e.target.value)}
                          className="w-full rounded-lg border border-border bg-canvas py-1.5 pl-6 pr-2 font-mono text-xs font-semibold text-white focus:border-accent focus:outline-none"
                        />
                      </div>
                      <span className="text-[11px] text-slate-400">
                        One-time purchase price (USD)
                      </span>
                    </div>
                  )}

                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <input
                      type="text"
                      value={tagsText}
                      onChange={(e) => setTagsText(e.target.value)}
                      placeholder="Tags (comma-separated)"
                      className="rounded-lg border border-border bg-panel px-2.5 py-1.5 text-xs text-white focus:border-accent focus:outline-none"
                    />
                    <input
                      type="email"
                      value={supportEmail}
                      onChange={(e) => setSupportEmail(e.target.value)}
                      placeholder="Support email (optional)"
                      className="rounded-lg border border-border bg-panel px-2.5 py-1.5 text-xs text-white focus:border-accent focus:outline-none"
                    />
                  </div>
                </div>
              )}
            </div>

            {error && (
              <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
                {error}
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={uploading}
                onClick={onClose}
                className="rounded-lg border border-border bg-surface px-3.5 py-2 text-xs text-slate-300 hover:text-white disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={uploading || sourceKind === "none"}
                className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-4 py-2 text-xs font-semibold text-white transition hover:bg-accent-hover disabled:opacity-50"
              >
                {uploading ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Upload className="h-3.5 w-3.5" />
                )}
                {uploading
                  ? "Uploading Snapshot..."
                  : publishToMarketplace
                  ? "Import & Publish"
                  : "Import to Studio"}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
