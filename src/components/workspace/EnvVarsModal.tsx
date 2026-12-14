"use client";

import { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  FileText,
  KeyRound,
  Loader2,
  Plus,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";

interface MaskedEnvVar {
  key: string;
  maskedValue: string;
  isPublic: boolean;
  updatedAt: string;
}

interface EnvVarsModalProps {
  open: boolean;
  onClose: () => void;
  projectId: string;
  sandboxId: string | null;
  onSynced?: (info: { count: number; restartedServer: boolean }) => void;
}

function parseBulkDotEnv(raw: string): Array<{ key: string; value: string }> {
  const entries: Array<{ key: string; value: string }> = [];
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eqIdx = trimmed.indexOf("=");
    if (eqIdx <= 0) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    let val = trimmed.slice(eqIdx + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (key) {
      entries.push({ key, value: val });
    }
  }
  return entries;
}

export function EnvVarsModal({
  open,
  onClose,
  projectId,
  sandboxId,
  onSynced,
}: EnvVarsModalProps) {
  const [vars, setVars] = useState<MaskedEnvVar[]>([]);
  const [detectedKeys, setDetectedKeys] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deletingKey, setDeletingKey] = useState<string | null>(null);

  const [mode, setMode] = useState<"single" | "bulk">("single");
  const [keyInput, setKeyInput] = useState("");
  const [valueInput, setValueInput] = useState("");
  const [showValue, setShowValue] = useState(false);
  const [bulkText, setBulkText] = useState("");

  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const fetchVars = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (sandboxId) params.set("sandboxId", sandboxId);
      const res = await fetch(
        `/api/projects/${encodeURIComponent(projectId)}/env?${params.toString()}`,
        { cache: "no-store" }
      );
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json?.error || `HTTP ${res.status}`);
      }
      const list = (json.vars ?? []) as MaskedEnvVar[];
      setVars(list);
      setDetectedKeys((json.detectedKeys ?? []) as string[]);
      onSynced?.({ count: list.length, restartedServer: false });
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Failed to load environment variables."
      );
    } finally {
      setLoading(false);
    }
  }, [projectId, sandboxId, onSynced]);

  useEffect(() => {
    if (open) {
      setStatusMessage(null);
      setError(null);
      void fetchVars();
    }
  }, [open, fetchVars]);

  if (!open) return null;

  const existingKeys = new Set(vars.map((v) => v.key));
  const missingDetectedKeys = detectedKeys.filter((k) => !existingKeys.has(k));

  async function handleSaveSingle(e: React.FormEvent) {
    e.preventDefault();
    const key = keyInput.trim().toUpperCase();
    if (!key) {
      setError("Enter a variable name (e.g. OPENAI_API_KEY).");
      return;
    }
    await saveEntries([{ key, value: valueInput }]);
  }

  async function handleSaveBulk(e: React.FormEvent) {
    e.preventDefault();
    const entries = parseBulkDotEnv(bulkText);
    if (entries.length === 0) {
      setError("Paste at least one KEY=value line.");
      return;
    }
    await saveEntries(entries);
  }

  async function saveEntries(entries: Array<{ key: string; value: string }>) {
    setSaving(true);
    setError(null);
    setStatusMessage(null);
    try {
      const res = await fetch(
        `/api/projects/${encodeURIComponent(projectId)}/env`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ sandboxId, entries }),
        }
      );
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json?.error || `HTTP ${res.status}`);
      }
      const nextVars = (json.vars ?? []) as MaskedEnvVar[];
      setVars(nextVars);
      setKeyInput("");
      setValueInput("");
      setBulkText("");
      const skipped = Array.isArray(json.skippedReserved)
        ? (json.skippedReserved as string[])
        : [];
      const syncNote = json.syncedToSandbox
        ? "Synced to live E2B sandbox (.env) & ready for Vercel deploy."
        : "Encrypted & saved — will auto-sync on sandbox boot and Vercel deploy.";
      setStatusMessage(
        skipped.length > 0
          ? `${syncNote} (Skipped reserved: ${skipped.join(", ")})`
          : syncNote
      );
      onSynced?.({
        count: nextVars.length,
        restartedServer: Boolean(json.restartedServer),
      });
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to save variables."
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(key: string) {
    setDeletingKey(key);
    setError(null);
    setStatusMessage(null);
    try {
      const res = await fetch(
        `/api/projects/${encodeURIComponent(projectId)}/env`,
        {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ sandboxId, key }),
        }
      );
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json?.error || `HTTP ${res.status}`);
      }
      const nextVars = (json.vars ?? []) as MaskedEnvVar[];
      setVars(nextVars);
      setStatusMessage(
        `Removed ${key}${json.syncedToSandbox ? " and synced sandbox .env." : "."}`
      );
      onSynced?.({
        count: nextVars.length,
        restartedServer: Boolean(json.syncedToSandbox),
      });
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to delete variable."
      );
    } finally {
      setDeletingKey(null);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-border bg-panel shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-border px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-500/15 text-indigo-300">
              <KeyRound className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-white">
                App Secrets &amp; Environment Variables
              </h2>
              <p className="text-[11px] text-slate-400">
                Encrypted at rest · Synced to E2B{" "}
                <code className="text-slate-300">.env</code> &amp; injected into
                1-click Vercel deploys.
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
        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          {/* Auto-detected keys in generated code */}
          {missingDetectedKeys.length > 0 && (
            <div className="rounded-xl border border-indigo-500/30 bg-indigo-500/10 p-3">
              <div className="mb-2 flex items-center gap-1.5 text-xs font-medium text-indigo-200">
                <Sparkles className="h-3.5 w-3.5" />
                Detected in your app code (click to fill):
              </div>
              <div className="flex flex-wrap gap-1.5">
                {missingDetectedKeys.map((k) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => {
                      setMode("single");
                      setKeyInput(k);
                    }}
                    className="inline-flex items-center gap-1 rounded-md border border-indigo-400/30 bg-panel/80 px-2 py-1 font-mono text-[11px] text-indigo-200 transition hover:border-indigo-400 hover:text-white"
                  >
                    <Plus className="h-3 w-3" />
                    {k}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Mode Toggle */}
          <div className="flex items-center justify-between">
            <div className="inline-flex rounded-lg border border-border bg-surface p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setMode("single")}
                className={`rounded-md px-2.5 py-1 font-medium transition ${
                  mode === "single"
                    ? "bg-accent text-white"
                    : "text-slate-400 hover:text-white"
                }`}
              >
                Add Key
              </button>
              <button
                type="button"
                onClick={() => setMode("bulk")}
                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-medium transition ${
                  mode === "bulk"
                    ? "bg-accent text-white"
                    : "text-slate-400 hover:text-white"
                }`}
              >
                <FileText className="h-3 w-3" />
                Paste .env
              </button>
            </div>

            <span className="text-[11px] text-slate-500">
              <code className="text-slate-400">DATABASE_URL</code> is managed
              automatically
            </span>
          </div>

          {/* Add Form */}
          {mode === "single" ? (
            <form
              onSubmit={handleSaveSingle}
              className="grid gap-2.5 sm:grid-cols-[1fr_1.2fr_auto]"
            >
              <input
                type="text"
                value={keyInput}
                onChange={(e) =>
                  setKeyInput(
                    e.target.value.toUpperCase().replace(/[^A-Z0-9_]/g, "_")
                  )
                }
                placeholder="STRIPE_SECRET_KEY"
                className="rounded-lg border border-border bg-surface px-3 py-2 font-mono text-xs text-white placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
              />
              <div className="relative">
                <input
                  type={showValue ? "text" : "password"}
                  value={valueInput}
                  onChange={(e) => setValueInput(e.target.value)}
                  placeholder="sk_test_..."
                  className="w-full rounded-lg border border-border bg-surface py-2 pl-3 pr-9 font-mono text-xs text-white placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowValue((v) => !v)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
                  title={showValue ? "Hide value" : "Show value"}
                >
                  {showValue ? (
                    <EyeOff className="h-3.5 w-3.5" />
                  ) : (
                    <Eye className="h-3.5 w-3.5" />
                  )}
                </button>
              </div>
              <button
                type="submit"
                disabled={saving || !keyInput.trim()}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-accent px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-indigo-500 disabled:opacity-50"
              >
                {saving ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Plus className="h-3.5 w-3.5" />
                )}
                Save &amp; Sync
              </button>
            </form>
          ) : (
            <form onSubmit={handleSaveBulk} className="space-y-2.5">
              <textarea
                rows={4}
                value={bulkText}
                onChange={(e) => setBulkText(e.target.value)}
                placeholder={`OPENAI_API_KEY=sk-...\nRESEND_API_KEY=re_...\nNEXT_PUBLIC_MAPS_KEY=AIza...`}
                className="w-full rounded-lg border border-border bg-surface p-3 font-mono text-xs text-white placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
              />
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={saving || !bulkText.trim()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-indigo-500 disabled:opacity-50"
                >
                  {saving ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Plus className="h-3.5 w-3.5" />
                  )}
                  Import &amp; Sync All
                </button>
              </div>
            </form>
          )}

          {/* Feedback Banners */}
          {error && (
            <div className="flex items-center gap-2 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
              <AlertCircle className="h-3.5 w-3.5 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {statusMessage && (
            <div className="space-y-1 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3 py-2.5 text-xs text-emerald-200">
              <div className="flex items-center gap-2 font-medium">
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                <span>{statusMessage}</span>
              </div>
              <p className="pl-5 text-[11px] text-emerald-200/80">
                <strong>Next step:</strong> Close this modal to test your
                auto-reloaded preview, or click <strong>Deploy</strong> in the
                top bar to ship with these secrets live.
              </p>
            </div>
          )}

          {/* Saved Variables List */}
          <div className="overflow-hidden rounded-xl border border-border bg-surface/50">
            <div className="flex items-center justify-between border-b border-border px-3.5 py-2.5 text-xs font-medium text-slate-300">
              <span>Configured Variables ({vars.length})</span>
              {loading && (
                <span className="inline-flex items-center gap-1 text-[11px] text-slate-400">
                  <Loader2 className="h-3 w-3 animate-spin" />
                  Scanning...
                </span>
              )}
            </div>

            {vars.length === 0 ? (
              <div className="px-4 py-7 text-center text-xs text-slate-400">
                No custom secrets saved for this app yet. Add API keys above
                (e.g. Stripe, Resend, OpenAI, Maps) to make them available in{" "}
                <code className="text-slate-300">process.env</code>.
              </div>
            ) : (
              <div className="divide-y divide-border/70">
                {vars.map((item) => (
                  <div
                    key={item.key}
                    className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="truncate font-mono font-medium text-slate-100">
                          {item.key}
                        </span>
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
                            item.isPublic
                              ? "bg-sky-500/15 text-sky-300"
                              : "bg-amber-500/15 text-amber-300"
                          }`}
                        >
                          {item.isPublic ? "Client + Server" : "Server Secret"}
                        </span>
                      </div>
                      <div className="mt-0.5 font-mono text-[11px] text-slate-400">
                        {item.maskedValue}
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={deletingKey !== null || saving}
                      onClick={() => void handleDelete(item.key)}
                      className="inline-flex items-center gap-1 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2 py-1 text-[11px] text-rose-200 transition hover:bg-rose-500/20 disabled:opacity-50"
                      title={`Delete ${item.key}`}
                    >
                      {deletingKey === item.key ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <Trash2 className="h-3 w-3" />
                      )}
                      Remove
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
