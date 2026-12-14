"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Globe,
  Loader2,
  Lock,
  RefreshCw,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";

interface DnsRecord {
  type: "A" | "CNAME" | "TXT";
  name: string;
  value: string;
  purpose: string;
}

interface CustomDomainStatus {
  domain: string;
  verified: boolean;
  misconfigured: boolean;
  configuredBy: string | null;
  liveUrl: string;
  dnsRecords: DnsRecord[];
}

interface CustomDomainModalProps {
  open: boolean;
  onClose: () => void;
  projectId: string;
  hasDeployment: boolean;
  canUseCustomDomain: boolean;
  onDomainChange?: (domain: string | null, verified: boolean) => void;
}

export function CustomDomainModal({
  open,
  onClose,
  projectId,
  hasDeployment,
  canUseCustomDomain,
  onDomainChange,
}: CustomDomainModalProps) {
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [domainInput, setDomainInput] = useState("");
  const [savedDomain, setSavedDomain] = useState<string | null>(null);
  const [status, setStatus] = useState<CustomDomainStatus | null>(null);
  const [copiedValue, setCopiedValue] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadDomainStatus = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/projects/${encodeURIComponent(projectId)}/domain`,
        { cache: "no-store" }
      );
      const data = await res.json();
      if (res.ok) {
        setSavedDomain(data.domain ?? null);
        setStatus(data.status ?? null);
        if (data.domain) setDomainInput(data.domain);
      } else {
        setError(data.error || "Could not load custom domain settings.");
      }
    } catch {
      setError("Network error loading custom domain status.");
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    if (open && canUseCustomDomain) {
      void loadDomainStatus();
    }
  }, [open, canUseCustomDomain, loadDomainStatus]);

  if (!open) return null;

  async function handleConnect(e: React.FormEvent) {
    e.preventDefault();
    const cleaned = domainInput.trim();
    if (!cleaned || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/projects/${encodeURIComponent(projectId)}/domain`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "connect", domain: cleaned }),
        }
      );
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Could not attach custom domain.");
      }
      setSavedDomain(data.domain);
      setStatus(data.status);
      onDomainChange?.(data.domain, Boolean(data.status?.verified));
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not attach custom domain."
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleVerify() {
    if (!savedDomain || verifying) return;
    setVerifying(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/projects/${encodeURIComponent(projectId)}/domain`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "verify", domain: savedDomain }),
        }
      );
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Verification check failed.");
      }
      setStatus(data.status);
      onDomainChange?.(data.domain, Boolean(data.status?.verified));
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not verify DNS records."
      );
    } finally {
      setVerifying(false);
    }
  }

  async function handleRemove() {
    if (!savedDomain || removing) return;
    setRemoving(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/projects/${encodeURIComponent(projectId)}/domain`,
        { method: "DELETE" }
      );
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Could not remove custom domain.");
      }
      setSavedDomain(null);
      setStatus(null);
      setDomainInput("");
      onDomainChange?.(null, false);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not remove custom domain."
      );
    } finally {
      setRemoving(false);
    }
  }

  function handleCopy(val: string) {
    navigator.clipboard?.writeText(val).catch(() => {});
    setCopiedValue(val);
    setTimeout(() => setCopiedValue(null), 1800);
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-lg rounded-2xl border border-border bg-panel p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-300">
              <Globe className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-white">
                Custom Domain Manager
              </h2>
              <p className="text-xs text-slate-400">
                Point your own domain (with free automatic HTTPS) to this app
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-surface hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {!canUseCustomDomain ? (
          <div className="mt-4 rounded-xl border border-amber-500/35 bg-amber-500/10 p-4">
            <div className="flex items-center gap-2 text-xs font-semibold text-amber-200">
              <Lock className="h-4 w-4 text-amber-300" />
              Hosting ($9/mo) or Pro Studio ($19/mo) Required
            </div>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-300">
              Connect custom domains like{" "}
              <code className="rounded bg-canvas px-1 py-0.5 text-indigo-300">
                app.yourbrand.com
              </code>{" "}
              with automatic SSL certificates and permanent cloud hosting.
            </p>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-border bg-surface px-3 py-1.5 text-xs text-slate-300 hover:text-white"
              >
                Close
              </button>
              <Link
                href="/billing"
                className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-4 py-1.5 text-xs font-semibold text-white hover:bg-accent-hover"
              >
                <Sparkles className="h-3.5 w-3.5" />
                Upgrade on /billing
              </Link>
            </div>
          </div>
        ) : !hasDeployment ? (
          <div className="mt-4 rounded-xl border border-indigo-500/30 bg-indigo-500/10 p-4 text-xs text-indigo-100">
            <p className="font-semibold">Step 1: Deploy to Vercel first</p>
            <p className="mt-1 leading-relaxed text-indigo-200/80">
              Click <strong>Deploy to Vercel</strong> in the top bar to publish
              your app live. Once deployed, return here to attach your custom
              domain in 1 click.
            </p>
          </div>
        ) : loading ? (
          <div className="mt-6 flex items-center justify-center gap-2 py-8 text-xs text-slate-400">
            <Loader2 className="h-4 w-4 animate-spin text-indigo-400" />
            Checking domain configuration...
          </div>
        ) : (
          <div className="mt-4 space-y-4">
            <form onSubmit={handleConnect} className="flex items-center gap-2">
              <input
                type="text"
                value={domainInput}
                onChange={(e) => setDomainInput(e.target.value)}
                placeholder="app.yourdomain.com or yourdomain.com"
                className="min-w-0 flex-1 rounded-xl border border-border bg-surface px-3 py-2 font-mono text-xs text-white placeholder:text-slate-500 focus:border-accent focus:outline-none"
              />
              <button
                type="submit"
                disabled={submitting || !domainInput.trim()}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-accent px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-accent-hover disabled:opacity-50"
              >
                {submitting ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Globe className="h-3.5 w-3.5" />
                )}
                {savedDomain ? "Update" : "Connect"}
              </button>
            </form>

            {error && (
              <div className="flex items-start gap-2 rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-200">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
                <span>{error}</span>
              </div>
            )}

            {savedDomain && status && (
              <div className="space-y-3 rounded-xl border border-border bg-surface/70 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    {status.verified ? (
                      <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                    ) : (
                      <AlertCircle className="h-4 w-4 text-amber-400" />
                    )}
                    <span className="font-mono text-xs font-semibold text-white">
                      {status.domain}
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                        status.verified
                          ? "bg-emerald-500/20 text-emerald-300"
                          : "bg-amber-500/20 text-amber-200"
                      }`}
                    >
                      {status.verified
                        ? "Verified & HTTPS Live"
                        : "Pending DNS Setup"}
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={verifying}
                      onClick={() => void handleVerify()}
                      className="inline-flex items-center gap-1 rounded-lg border border-border bg-panel px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:border-slate-500 hover:text-white disabled:opacity-50"
                    >
                      <RefreshCw
                        className={`h-3 w-3 ${verifying ? "animate-spin" : ""}`}
                      />
                      Verify DNS
                    </button>
                    <button
                      type="button"
                      disabled={removing}
                      onClick={() => void handleRemove()}
                      className="inline-flex items-center gap-1 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2 py-1 text-[11px] text-rose-300 hover:bg-rose-500/20 disabled:opacity-50"
                      title="Remove custom domain"
                    >
                      {removing ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <Trash2 className="h-3 w-3" />
                      )}
                    </button>
                  </div>
                </div>

                {status.verified ? (
                  <a
                    href={status.liveUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="flex items-center justify-between rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 font-mono text-xs text-emerald-200 hover:bg-emerald-500/20"
                  >
                    <span>{status.liveUrl}</span>
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                ) : (
                  <div>
                    <p className="mb-2 text-[11px] text-slate-300">
                      Add the DNS record below at your domain registrar
                      (GoDaddy, Namecheap, Cloudflare, etc.), then click{" "}
                      <strong>Verify DNS</strong>:
                    </p>
                    <div className="overflow-hidden rounded-lg border border-border bg-canvas">
                      <table className="w-full text-left font-mono text-[11px]">
                        <thead className="border-b border-border bg-surface text-[10px] uppercase text-slate-400">
                          <tr>
                            <th className="px-2.5 py-1.5">Type</th>
                            <th className="px-2.5 py-1.5">Name</th>
                            <th className="px-2.5 py-1.5">Value</th>
                            <th className="w-8 px-2 py-1.5" />
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border/50 text-slate-200">
                          {status.dnsRecords.map((rec, idx) => (
                            <tr key={idx}>
                              <td className="px-2.5 py-2 font-semibold text-indigo-300">
                                {rec.type}
                              </td>
                              <td className="px-2.5 py-2">{rec.name}</td>
                              <td className="max-w-[200px] truncate px-2.5 py-2">
                                {rec.value}
                              </td>
                              <td className="px-2 py-2 text-right">
                                <button
                                  type="button"
                                  onClick={() => handleCopy(rec.value)}
                                  className="rounded p-1 text-slate-400 hover:bg-surface hover:text-white"
                                  title="Copy DNS value"
                                >
                                  {copiedValue === rec.value ? (
                                    <Check className="h-3 w-3 text-emerald-400" />
                                  ) : (
                                    <Copy className="h-3 w-3" />
                                  )}
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
