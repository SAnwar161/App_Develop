"use client";

import { useState } from "react";
import { Loader2, Sparkles } from "lucide-react";

interface UpgradeButtonProps {
  isPro: boolean;
  stripeConfigured: boolean;
}

export function UpgradeButton({
  isPro,
  stripeConfigured,
}: UpgradeButtonProps) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (isPro) {
    return (
      <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 py-2.5 text-center text-xs font-semibold text-emerald-300">
        Active Pro Plan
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
        {stripeConfigured ? "Upgrade to Pro — $19/mo" : "Upgrade to Pro (Add Stripe Key)"}
      </button>
      {error && <p className="mt-2 text-xs text-rose-400">{error}</p>}
    </div>
  );
}
