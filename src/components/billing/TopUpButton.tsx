"use client";

import { useState } from "react";
import { Loader2, Zap } from "lucide-react";
import type { CreditTopUpPackId } from "@/lib/billing/credits";

interface TopUpButtonProps {
  packId: CreditTopUpPackId;
  label: string;
  stripeConfigured: boolean;
}

export function TopUpButton({
  packId,
  label,
  stripeConfigured,
}: TopUpButtonProps) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleBuy() {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/billing/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pack: packId }),
      });
      const data = await res.json();
      if (!res.ok || !data.url) {
        throw new Error(data.error || "Unable to start credit top-up checkout.");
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
        onClick={() => void handleBuy()}
        disabled={loading || !stripeConfigured}
        className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-indigo-500/40 bg-indigo-500/15 px-4 py-2 text-xs font-semibold text-indigo-100 transition hover:bg-indigo-500/25 disabled:opacity-50"
      >
        {loading ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
        ) : (
          <Zap className="h-3.5 w-3.5 text-amber-300" />
        )}
        {loading ? "Redirecting..." : label}
      </button>
      {error && <p className="mt-1.5 text-[11px] text-rose-400">{error}</p>}
    </div>
  );
}
