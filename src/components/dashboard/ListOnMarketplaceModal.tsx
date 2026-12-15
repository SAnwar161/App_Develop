"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  CheckCircle2,
  DollarSign,
  Loader2,
  Store,
  Trash2,
  X,
} from "lucide-react";

interface ListOnMarketplaceModalProps {
  open: boolean;
  onClose: () => void;
  projectId: string;
  projectName: string;
  initialPrompt: string;
  deployUrl: string | null;
  onSaved?: (listed: boolean, priceCents: number) => void;
}

export function ListOnMarketplaceModal({
  open,
  onClose,
  projectId,
  projectName,
  initialPrompt,
  deployUrl,
  onSaved,
}: ListOnMarketplaceModalProps) {
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [unlisting, setUnlisting] = useState(false);
  const [hasExisting, setHasExisting] = useState(false);
  const [connectOnboarded, setConnectOnboarded] = useState(false);
  const [migrationRequired, setMigrationRequired] = useState(false);

  const [title, setTitle] = useState(projectName);
  const [tagline, setTagline] = useState(initialPrompt.slice(0, 140));
  const [description, setDescription] = useState(initialPrompt);
  const [listingType, setListingType] = useState<"one_time" | "free">(
    "one_time"
  );
  const [priceUsd, setPriceUsd] = useState("19");
  const [tagsText, setTagsText] = useState("Full-Stack, Ready to Deploy");
  const [supportEmail, setSupportEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setLoading(true);
    setError(null);
    setSuccess(null);
    fetch(
      `/api/marketplace/listings?projectId=${encodeURIComponent(projectId)}`,
      { cache: "no-store" }
    )
      .then((res) => res.json())
      .then((data) => {
        setMigrationRequired(Boolean(data?.migrationRequired));
        setConnectOnboarded(Boolean(data?.connectOnboarded));
        if (data?.listing && data.listing.status !== "archived") {
          const l = data.listing;
          setHasExisting(true);
          setTitle(l.title || projectName);
          setTagline(l.tagline || initialPrompt.slice(0, 140));
          setDescription(l.description || initialPrompt);
          setListingType(l.listing_type === "free" ? "free" : "one_time");
          setPriceUsd(
            l.price_cents > 0 ? String((l.price_cents / 100).toFixed(0)) : "19"
          );
          setTagsText(
            Array.isArray(l.tags) && l.tags.length > 0
              ? l.tags.join(", ")
              : "Full-Stack, Ready to Deploy"
          );
          setSupportEmail(l.support_email || data.defaultEmail || "");
        } else {
          setHasExisting(false);
          setTitle(projectName);
          setTagline(initialPrompt.slice(0, 140));
          setDescription(initialPrompt);
          if (data?.defaultEmail) setSupportEmail(data.defaultEmail);
        }
      })
      .catch(() => {
        setError("Could not load existing listing settings.");
      })
      .finally(() => setLoading(false));
  }, [open, projectId, projectName, initialPrompt]);

  if (!open) return null;

  const numericPrice = Math.max(0, Number(priceUsd) || 0);
  const creatorPayout = (numericPrice * 0.85).toFixed(2);
  const platformFee = (numericPrice * 0.15).toFixed(2);

  async function handlePublish(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setSuccess(null);

    const parsedTags = tagsText
      .split(",")
      .map((t) => t.trim())
      .filter(Boolean)
      .slice(0, 6);

    try {
      const res = await fetch("/api/marketplace/listings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          projectId,
          title: title.trim(),
          tagline: tagline.trim(),
          description: description.trim(),
          listingType,
          priceUsd: listingType === "free" ? 0 : numericPrice,
          supportEmail: supportEmail.trim(),
          tags: parsedTags,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Could not publish marketplace listing.");
      }
      setHasExisting(true);
      setSuccess("Published to AppForge Marketplace!");
      onSaved?.(
        true,
        listingType === "free" ? 0 : Math.round(numericPrice * 100)
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not publish listing."
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleUnlist() {
    setUnlisting(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/marketplace/listings?projectId=${encodeURIComponent(projectId)}`,
        { method: "DELETE" }
      );
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Could not unlist app.");
      }
      setHasExisting(false);
      setSuccess("Removed from Marketplace.");
      onSaved?.(false, 0);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not unlist app.");
    } finally {
      setUnlisting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-border bg-panel p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-300">
              <Store className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-white">
                {hasExisting ? "Edit Marketplace Listing" : "Sell on AppForge Marketplace"}
              </h2>
              <p className="text-xs text-slate-400">
                Earn 85% on every one-time clone &amp; source download (15% platform fee)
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

        {loading ? (
          <div className="flex items-center justify-center py-10 text-xs text-slate-400">
            <Loader2 className="mr-2 h-4 w-4 animate-spin text-indigo-400" />
            Loading listing details...
          </div>
        ) : (
          <form onSubmit={handlePublish} className="mt-4 space-y-4">
            {migrationRequired && (
              <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-200">
                Run <code>supabase/migrations/005_marketplace.sql</code> in
                Supabase SQL Editor to activate Marketplace tables.
              </div>
            )}

            {/* Pre-flight quality check */}
            <div
              className={`flex items-start gap-2 rounded-xl border px-3 py-2 text-[11px] ${
                deployUrl
                  ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-200"
                  : "border-amber-500/35 bg-amber-500/10 text-amber-200"
              }`}
            >
              {deployUrl ? (
                <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />
              ) : (
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-300" />
              )}
              <span>
                {deployUrl
                  ? "Live demo verified! Buyers can test your deployed app before buying."
                  : "Tip: Deploy this app to Vercel first so buyers can try a live demo before purchasing (dramatically increases conversions)."}
              </span>
            </div>

            {/* Pricing Model Toggle */}
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setListingType("one_time")}
                className={`rounded-xl border p-3 text-left transition ${
                  listingType === "one_time"
                    ? "border-emerald-500/60 bg-emerald-500/10 text-white"
                    : "border-border bg-surface text-slate-400 hover:text-white"
                }`}
              >
                <span className="flex items-center gap-1.5 text-xs font-semibold">
                  <DollarSign className="h-3.5 w-3.5 text-emerald-400" />
                  One-Time Paid
                </span>
                <span className="mt-0.5 block text-[10px] text-slate-400">
                  Sell full clone &amp; source ZIP ($1–$999)
                </span>
              </button>
              <button
                type="button"
                onClick={() => setListingType("free")}
                className={`rounded-xl border p-3 text-left transition ${
                  listingType === "free"
                    ? "border-indigo-500/60 bg-indigo-500/10 text-white"
                    : "border-border bg-surface text-slate-400 hover:text-white"
                }`}
              >
                <span className="text-xs font-semibold">Free Community Remix</span>
                <span className="mt-0.5 block text-[10px] text-slate-400">
                  Share free blueprint to grow followers
                </span>
              </button>
            </div>

            {listingType === "one_time" && (
              <div className="rounded-xl border border-border bg-surface/60 p-3">
                <label className="block text-[11px] font-medium text-slate-300">
                  One-Time Price (USD)
                </label>
                <div className="mt-1.5 flex items-center gap-3">
                  <div className="relative w-32">
                    <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xs text-slate-400">
                      $
                    </span>
                    <input
                      type="number"
                      min={1}
                      max={999}
                      step={1}
                      value={priceUsd}
                      onChange={(e) => setPriceUsd(e.target.value)}
                      className="w-full rounded-lg border border-border bg-canvas py-1.5 pl-7 pr-2.5 font-mono text-sm font-semibold text-white focus:border-accent focus:outline-none"
                    />
                  </div>
                  <div className="text-[11px] leading-snug text-slate-300">
                    <span className="font-semibold text-emerald-300">
                      You earn ${creatorPayout} (85%)
                    </span>
                    <span className="block text-[10px] text-slate-400">
                      AppForge platform fee: ${platformFee} (15%)
                    </span>
                  </div>
                </div>
                {!connectOnboarded && (
                  <p className="mt-2 text-[10px] text-amber-300">
                    Connect Stripe Payouts in{" "}
                    <Link
                      href="/gallery?tab=seller"
                      onClick={onClose}
                      className="underline hover:text-white"
                    >
                      Marketplace → Seller Hub
                    </Link>{" "}
                    to receive automatic direct bank payouts.
                  </p>
                )}
              </div>
            )}

            <div>
              <label className="mb-1 block text-[11px] font-medium text-slate-300">
                Listing Title
              </label>
              <input
                type="text"
                required
                maxLength={120}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-xs text-white focus:border-accent focus:outline-none"
              />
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
                placeholder="One-line pitch highlighting what buyers get..."
                className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-xs text-white focus:border-accent focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-medium text-slate-300">
                Description &amp; Included Features
              </label>
              <textarea
                rows={3}
                maxLength={2500}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="w-full resize-none rounded-lg border border-border bg-surface px-3 py-2 text-xs text-white focus:border-accent focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-[11px] font-medium text-slate-300">
                  Tags (comma-separated)
                </label>
                <input
                  type="text"
                  value={tagsText}
                  onChange={(e) => setTagsText(e.target.value)}
                  placeholder="SaaS, CRM, Charts"
                  className="w-full rounded-lg border border-border bg-surface px-3 py-1.5 text-xs text-white focus:border-accent focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium text-slate-300">
                  Buyer Support Email
                </label>
                <input
                  type="email"
                  value={supportEmail}
                  onChange={(e) => setSupportEmail(e.target.value)}
                  placeholder="you@domain.com"
                  className="w-full rounded-lg border border-border bg-surface px-3 py-1.5 text-xs text-white focus:border-accent focus:outline-none"
                />
              </div>
            </div>

            {error && (
              <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
                {error}
              </div>
            )}

            {success && (
              <div className="flex items-center justify-between rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-200">
                <span>{success}</span>
                <Link
                  href="/gallery"
                  onClick={onClose}
                  className="font-semibold underline hover:text-white"
                >
                  View in Marketplace →
                </Link>
              </div>
            )}

            <div className="flex items-center justify-between gap-2 pt-2">
              {hasExisting ? (
                <button
                  type="button"
                  disabled={unlisting || saving}
                  onClick={() => void handleUnlist()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-xs font-medium text-rose-300 hover:bg-rose-500/20 disabled:opacity-50"
                >
                  {unlisting ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Trash2 className="h-3.5 w-3.5" />
                  )}
                  Unlist
                </button>
              ) : (
                <span />
              )}

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-lg border border-border bg-surface px-3.5 py-2 text-xs text-slate-300 hover:text-white"
                >
                  Close
                </button>
                <button
                  type="submit"
                  disabled={saving || unlisting}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-emerald-500 disabled:opacity-50"
                >
                  {saving ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Store className="h-3.5 w-3.5" />
                  )}
                  {hasExisting
                    ? "Save Listing"
                    : listingType === "one_time"
                    ? `Publish for $${numericPrice}`
                    : "Publish Free"}
                </button>
              </div>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
