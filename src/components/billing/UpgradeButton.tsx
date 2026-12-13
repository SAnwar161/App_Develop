"use client";

import { useState } from "react";
import { ExternalLink, Loader2, Sparkles } from "lucide-react";

interface UpgradeButtonProps {
  isPro: boolean;
  stripeConfigured: boolean;
}

export function UpgradeButton({
  isPro,
  stripeConfigured,
}: UpgradeButtonProps) {
  const [loading, setLoading] = useState(false);
  const [portalLoading, setPortalLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleOpenPortal() {
    setPortalLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/billing/portal", { method: "POST" });
      const data = await res.json();
      if (!res.ok || !data.url) {
        throw new Error(data.error || "Unable to open Stripe Customer Portal.");
      }
      window.location.href = data.url;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Portal request failed.");
      setPortalLoading(false);
    }
  }

  if (isPro) {
    return (
      <div className="space-y-2">
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 py-2 text-center text-xs font-semibold text-emerald-300">
          Active Pro Plan
        </div>
        <button
          type="button"
          onClick={handleOpenPortal}
          disabled={portalLoading || !stripeConfigured}
          className="flex w-full items-center justify-center gap-2 rounded-xl border border-border bg-surface py-2 text-xs font-medium text-slate-200 transition hover:border-slate-500 hover:text-white disabled:opacity-50"
        >
          {portalLoading ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <ExternalLink className="h-3.5 w-3.5" />
          )}
          Manage Subscription &amp; Invoices
        </button>
        {error && <p className="text-xs text-rose-400">{error}</p>}
      </div>
    );
  }

  async function handleUpgrade() {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/billing/checkout", { method: "POST" });
      const data = await res.json();
      if (!res.ok || !data.url) {
        throw new Error(data.error || "Unable to start Stripe checkout.");
      }
      window.location.href = data.url;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Checkout failed.");
      setLoading(false);
    }
  }

  return (
    <div>
      <button
        type="button"
        onClick={handleUpgrade}
        disabled={loading}
        className="flex w-full items-center justify-center gap-2 rounded-xl bg-accent py-2.5 text-sm font-semibold text-white transition hover:bg-accent-hover disabled:opacity-60"
      >
        {loading ? (
          <Loader2 className="h-4 w-4 animate-spin" />
        ) : (
          <Sparkles className="h-4 w-4" />
        )}
        {stripeConfigured
          ? "Upgrade to Pro — $19/mo"
          : "Upgrade to Pro (Add Stripe Key)"}
      </button>
      {error && <p className="mt-2 text-xs text-rose-400">{error}</p>}
    </div>
  );
}
