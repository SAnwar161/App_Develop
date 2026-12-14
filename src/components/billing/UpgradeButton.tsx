"use client";

import { useState } from "react";
import { ExternalLink, Loader2, Server, Sparkles } from "lucide-react";

interface UpgradeButtonProps {
  tier: "hosting" | "pro";
  currentPlan: string;
  stripeConfigured: boolean;
}

export function UpgradeButton({
  tier,
  currentPlan,
  stripeConfigured,
}: UpgradeButtonProps) {
  const [loading, setLoading] = useState(false);
  const [portalLoading, setPortalLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isCurrentTier = currentPlan === tier;
  const isProViewingHosting = tier === "hosting" && currentPlan === "pro";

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

  async function handleSubscribe() {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/billing/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tier }),
      });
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

  if (isProViewingHosting) {
    return (
      <div className="rounded-xl border border-border bg-surface py-2.5 text-center text-xs text-slate-400">
        Included in Pro Studio
      </div>
    );
  }

  if (isCurrentTier) {
    return (
      <div className="space-y-2">
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 py-2 text-center text-xs font-semibold text-emerald-300">
          {tier === "pro" ? "Active Pro Studio Plan" : "Active Hosting Plan"}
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

  const isProCard = tier === "pro";

  return (
    <div>
      <button
        type="button"
        onClick={handleSubscribe}
        disabled={loading}
        className={`flex w-full items-center justify-center gap-2 rounded-xl py-2.5 text-sm font-semibold text-white transition disabled:opacity-60 ${
          isProCard
            ? "bg-accent hover:bg-accent-hover"
            : "border border-emerald-500/50 bg-emerald-600/90 hover:bg-emerald-500"
        }`}
      >
        {loading ? (
          <Loader2 className="h-4 w-4 animate-spin" />
        ) : isProCard ? (
          <Sparkles className="h-4 w-4" />
        ) : (
          <Server className="h-4 w-4" />
        )}
        {isProCard
          ? stripeConfigured
            ? "Upgrade to Pro — $19/mo"
            : "Upgrade to Pro (Add Stripe Key)"
          : stripeConfigured
            ? "Keep Apps Live — $9/mo"
            : "Start Hosting Plan (Add Stripe Key)"}
      </button>
      {error && <p className="mt-2 text-xs text-rose-400">{error}</p>}
    </div>
  );
}
