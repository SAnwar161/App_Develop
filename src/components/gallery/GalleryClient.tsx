"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Activity,
  CheckCircle2,
  CreditCard,
  DollarSign,
  ExternalLink,
  Eye,
  GitFork,
  HeartPulse,
  Loader2,
  Lock,
  MessageSquare,
  PackageCheck,
  Search,
  ShoppingBag,
  Sparkles,
  Star,
  Store,
  TrendingUp,
} from "lucide-react";
import {
  APP_TYPE_PRESETS,
  getAppTypePreset,
  type AppBuildType,
} from "@/lib/app-types";
import { ImportLocalAppButton } from "@/components/dashboard/ImportLocalAppButton";
import type { GalleryItem } from "@/app/api/gallery/route";
import type {
  MarketplaceListingDTO,
  MarketplacePurchaseDTO,
} from "@/app/api/marketplace/route";

const FEATURED_SHOWCASE: GalleryItem[] = APP_TYPE_PRESETS.map((preset) => {
  const top = preset.templates[0];
  return {
    id: `featured-${top.id}`,
    name: top.title,
    prompt: top.prompt,
    appType: preset.id,
    deployUrl: null,
    remixCount: 0,
    updatedAt: new Date().toISOString(),
    source: "featured",
  };
});

type MarketplaceTab = "browse" | "purchases" | "seller";
type PriceFilter = "all" | "paid" | "free";

interface SellerSummary {
  authenticated: boolean;
  connectAccountId: string | null;
  connectOnboarded: boolean;
  totalSales: number;
  grossRevenueCents: number;
  netEarningsCents: number;
  myListings: MarketplaceListingDTO[];
}

function formatUsd(cents: number): string {
  const dollars = cents / 100;
  return Number.isInteger(dollars) ? `$${dollars}` : `$${dollars.toFixed(2)}`;
}

const CARD_GRADIENTS: Record<AppBuildType, string> = {
  "web-app": "from-indigo-600/35 via-sky-500/20 to-surface",
  "mobile-app": "from-fuchsia-600/35 via-indigo-500/20 to-surface",
  "ai-agent": "from-emerald-600/35 via-teal-500/20 to-surface",
  "saas-app": "from-violet-600/35 via-indigo-500/20 to-surface",
  dashboard: "from-cyan-600/35 via-blue-500/20 to-surface",
  "landing-page": "from-amber-500/35 via-rose-500/20 to-surface",
  "game-2d-3d": "from-rose-600/35 via-purple-500/20 to-surface",
};

export function GalleryClient() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const initialTab = (searchParams.get("tab") as MarketplaceTab) || "browse";
  const purchasedBanner = searchParams.get("purchased") === "1";
  const connectBanner = searchParams.get("connect");

  const [activeTab, setActiveTab] = useState<MarketplaceTab>(
    initialTab === "purchases" || initialTab === "seller"
      ? initialTab
      : "browse"
  );
  const [priceFilter, setPriceFilter] = useState<PriceFilter>("all");
  const [selectedType, setSelectedType] = useState<AppBuildType | "all">("all");
  const [query, setQuery] = useState("");

  const [marketplaceListings, setMarketplaceListings] = useState<
    MarketplaceListingDTO[]
  >([]);
  const [communityItems, setCommunityItems] = useState<GalleryItem[]>([]);
  const [purchases, setPurchases] = useState<MarketplacePurchaseDTO[]>([]);
  const [seller, setSeller] = useState<SellerSummary | null>(null);
  const [authenticated, setAuthenticated] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [stripeConfigured, setStripeConfigured] = useState(false);
  const [migrationReady, setMigrationReady] = useState(true);

  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [checkingHealthId, setCheckingHealthId] = useState<string | null>(null);
  const [connectBusy, setConnectBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadAll = useCallback(async (syncConnect = false) => {
    setLoading(true);
    try {
      const [mktRes, galRes] = await Promise.all([
        fetch(`/api/marketplace${syncConnect ? "?syncConnect=1" : ""}`, {
          cache: "no-store",
        }),
        fetch("/api/gallery", { cache: "no-store" }),
      ]);

      const mktData = await mktRes.json().catch(() => ({}));
      const galData = await galRes.json().catch(() => ({}));

      setMigrationReady(Boolean(mktData?.migrationReady));
      setStripeConfigured(Boolean(mktData?.stripeConfigured));
      setAuthenticated(Boolean(mktData?.authenticated));
      const adminFlag = Boolean(mktData?.isAdmin);
      setIsAdmin(adminFlag);
      if (!adminFlag) {
        setActiveTab((prev) => (prev === "seller" ? "browse" : prev));
      }
      if (Array.isArray(mktData?.listings)) {
        setMarketplaceListings(mktData.listings as MarketplaceListingDTO[]);
      }
      if (Array.isArray(mktData?.purchases)) {
        setPurchases(mktData.purchases as MarketplacePurchaseDTO[]);
      }
      setSeller((mktData?.seller as SellerSummary | null) ?? null);

      if (Array.isArray(galData?.items)) {
        setCommunityItems(galData.items as GalleryItem[]);
      }
    } catch {
      // Non-fatal; featured items still render
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll(connectBanner === "done");
  }, [connectBanner, loadAll]);

  // Deduplicate community gallery items that already have a rich Marketplace listing
  const listedProjectIds = useMemo(
    () => new Set(marketplaceListings.map((l) => l.projectId)),
    [marketplaceListings]
  );

  const filteredListings = useMemo(() => {
    const q = query.trim().toLowerCase();
    return marketplaceListings.filter((l) => {
      if (selectedType !== "all" && l.appType !== selectedType) return false;
      if (priceFilter === "paid" && l.priceCents <= 0) return false;
      if (priceFilter === "free" && l.priceCents > 0) return false;
      if (!q) return true;
      return (
        l.title.toLowerCase().includes(q) ||
        l.tagline.toLowerCase().includes(q) ||
        l.description.toLowerCase().includes(q) ||
        l.tags.some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [marketplaceListings, priceFilter, query, selectedType]);

  const filteredFreeGallery = useMemo(() => {
    if (priceFilter === "paid") return [];
    const q = query.trim().toLowerCase();
    const combined = [
      ...communityItems.filter((c) => !listedProjectIds.has(c.id)),
      ...FEATURED_SHOWCASE,
    ];
    return combined.filter((item) => {
      if (selectedType !== "all" && item.appType !== selectedType) return false;
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        item.prompt.toLowerCase().includes(q)
      );
    });
  }, [communityItems, listedProjectIds, priceFilter, query, selectedType]);

  async function handleBuyOrOpenListing(listing: MarketplaceListingDTO) {
    if (busyId) return;
    if (listing.purchasedClonedProjectId) {
      router.push(
        `/project/${encodeURIComponent(listing.purchasedClonedProjectId)}`
      );
      return;
    }
    if (listing.priceCents <= 0 && listing.isOwnedByViewer) {
      router.push(`/project/${encodeURIComponent(listing.projectId)}`);
      return;
    }

    setBusyId(listing.id);
    setError(null);
    try {
      const res = await fetch("/api/marketplace/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ listingId: listing.id }),
      });
      const data = await res.json();
      if (res.status === 401) {
        router.push("/login?next=/gallery");
        return;
      }
      if (!res.ok) {
        throw new Error(data.error || "Unable to start Marketplace checkout.");
      }

      if (data.url) {
        window.location.href = data.url;
        return;
      }
      if (data.clonedProjectId) {
        router.push(`/project/${encodeURIComponent(data.clonedProjectId)}`);
        return;
      }
      throw new Error("Unexpected response from Marketplace checkout.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Checkout failed.");
      setBusyId(null);
    }
  }

  async function handleRemix(item: GalleryItem) {
    if (busyId) return;
    setBusyId(item.id);
    setError(null);
    try {
      const res = await fetch("/api/gallery", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sourceProjectId:
            item.source === "community" ? item.id : undefined,
          name: item.name,
          prompt: item.prompt,
          appType: item.appType,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.projectId) {
        throw new Error(data.error || "Unable to remix app.");
      }

      try {
        sessionStorage.setItem(
          `project:${data.projectId}`,
          JSON.stringify({
            name: data.name,
            prompt: data.prompt,
            modelChoice: "auto",
            appType: data.appType,
          })
        );
      } catch {
        // Ignore storage errors
      }

      router.push(
        `/project/${encodeURIComponent(data.projectId)}?prompt=${encodeURIComponent(
          data.prompt
        )}&model=auto&type=${encodeURIComponent(data.appType)}`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Remix failed.");
      setBusyId(null);
    }
  }

  async function handleReclonePurchase(purchaseId: string) {
    if (busyId) return;
    setBusyId(purchaseId);
    setError(null);
    try {
      const res = await fetch(
        `/api/marketplace/purchases/${encodeURIComponent(purchaseId)}/clone`,
        { method: "POST" }
      );
      const data = await res.json();
      if (!res.ok || !data.clonedProjectId) {
        throw new Error(data.error || "Could not clone purchased app.");
      }
      router.push(`/project/${encodeURIComponent(data.clonedProjectId)}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Clone failed.");
      setBusyId(null);
    }
  }

  async function handleCheckListingHealth(listingId: string) {
    if (checkingHealthId) return;
    setCheckingHealthId(listingId);
    setError(null);
    try {
      const res = await fetch(
        `/api/marketplace/${encodeURIComponent(listingId)}/health`,
        { method: "POST" }
      );
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Health check failed.");
      }
      await loadAll(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Health check failed.");
    } finally {
      setCheckingHealthId(null);
    }
  }

  async function handleConnectPayouts() {
    if (connectBusy) return;
    setConnectBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/marketplace/connect", { method: "POST" });
      const data = await res.json();
      if (res.status === 401) {
        router.push("/login?next=/gallery?tab=seller");
        return;
      }
      if (!res.ok || !data.url) {
        throw new Error(
          data.error || "Could not open Stripe Connect onboarding."
        );
      }
      window.location.href = data.url;
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Stripe Connect request failed."
      );
      setConnectBusy(false);
    }
  }

  return (
    <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-10 sm:px-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="mb-1.5 inline-flex items-center gap-1.5 rounded-full border border-emerald-500/35 bg-emerald-500/10 px-2.5 py-0.5 text-xs font-medium text-emerald-300">
            <Store className="h-3.5 w-3.5" />
            AppForge Marketplace • Curated Apps &amp; 1-Click Remix
          </div>
          <h1 className="text-2xl font-bold text-white">App Marketplace</h1>
          <p className="mt-1 text-xs text-slate-400">
            Test live previews before buying. Unlock curated full-stack apps
            with instant workspace cloning &amp; source download, or remix free
            community blueprints in 1 click.
            {isAdmin && (
              <>
                {" "}
                Admin:{" "}
                <Link
                  href="/dashboard"
                  className="text-emerald-300 hover:underline"
                >
                  Projects → Sell
                </Link>{" "}
                to publish new Marketplace apps.
              </>
            )}
          </p>
        </div>

        {activeTab === "browse" && (
          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search apps, tags, or prompts..."
              className="w-full rounded-xl border border-border bg-panel py-2 pl-8 pr-3 text-xs text-white placeholder-slate-500 focus:border-accent focus:outline-none"
            />
          </div>
        )}
      </div>

      {/* Top Marketplace Tabs */}
      <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setActiveTab("browse")}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
              activeTab === "browse"
                ? "bg-surface text-white"
                : "text-slate-400 hover:bg-panel hover:text-white"
            }`}
          >
            <Store className="h-3.5 w-3.5 text-emerald-400" />
            Browse Apps
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("purchases")}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
              activeTab === "purchases"
                ? "bg-surface text-white"
                : "text-slate-400 hover:bg-panel hover:text-white"
            }`}
          >
            <ShoppingBag className="h-3.5 w-3.5 text-indigo-400" />
            My Purchases
            {purchases.length > 0 && (
              <span className="rounded-full bg-indigo-500/25 px-1.5 py-0.5 text-[10px] text-indigo-200">
                {purchases.length}
              </span>
            )}
          </button>
          {isAdmin && (
            <button
              type="button"
              onClick={() => setActiveTab("seller")}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                activeTab === "seller"
                  ? "bg-surface text-white"
                  : "text-slate-400 hover:bg-panel hover:text-white"
              }`}
            >
              <TrendingUp className="h-3.5 w-3.5 text-amber-400" />
              Seller Hub (Admin)
              {seller && seller.myListings.length > 0 && (
                <span className="rounded-full bg-emerald-500/20 px-1.5 py-0.5 text-[10px] text-emerald-300">
                  {seller.myListings.length}
                </span>
              )}
            </button>
          )}
        </div>

        {activeTab === "browse" && (
          <div className="flex items-center gap-1 rounded-lg border border-border bg-panel p-0.5 text-[11px]">
            {(
              [
                { id: "all", label: "All" },
                { id: "paid", label: "Paid Apps" },
                { id: "free", label: "Free Remix" },
              ] as const
            ).map((pf) => (
              <button
                key={pf.id}
                type="button"
                onClick={() => setPriceFilter(pf.id)}
                className={`rounded-md px-2.5 py-1 font-medium transition ${
                  priceFilter === pf.id
                    ? "bg-accent text-white"
                    : "text-slate-400 hover:text-white"
                }`}
              >
                {pf.label}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Banners */}
      {purchasedBanner && (
        <div className="mt-4 flex items-center gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-200">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
          <span>
            Purchase complete! Your cloned full-stack app is ready in{" "}
            <strong>My Purchases</strong> below (refresh in a few seconds if the
            Stripe webhook is still finishing).
          </span>
        </div>
      )}

      {connectBanner === "done" && (
        <div className="mt-4 flex items-center gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-200">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
          <span>
            Stripe Connect payout status synced! You&apos;re ready to receive
            85% direct payouts on every sale.
          </span>
        </div>
      )}

      {error && (
        <div className="mt-4 rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-200">
          {error}
        </div>
      )}

      {/* TAB 1: BROWSE MARKETPLACE */}
      {activeTab === "browse" && (
        <>
          <div className="mt-5 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setSelectedType("all")}
              className={`rounded-full border px-3 py-1 text-xs font-medium transition ${
                selectedType === "all"
                  ? "border-indigo-500 bg-accent-soft text-indigo-200"
                  : "border-border bg-panel text-slate-400 hover:text-white"
              }`}
            >
              All Categories
            </button>
            {APP_TYPE_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => setSelectedType(preset.id)}
                className={`rounded-full border px-3 py-1 text-xs font-medium transition ${
                  selectedType === preset.id
                    ? "border-indigo-500 bg-accent-soft text-indigo-200"
                    : "border-border bg-panel text-slate-400 hover:text-white"
                }`}
              >
                {preset.label}
              </button>
            ))}
          </div>

          {loading ? (
            <div className="mt-10 flex items-center justify-center py-16 text-xs text-slate-400">
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              Loading marketplace...
            </div>
          ) : filteredListings.length === 0 &&
            filteredFreeGallery.length === 0 ? (
            <div className="mt-10 rounded-2xl border border-dashed border-border bg-panel/50 p-12 text-center text-xs text-slate-400">
              {priceFilter === "paid"
                ? isAdmin
                  ? "No curated paid apps listed yet. Open Projects → Sell to publish your first Marketplace app."
                  : "Curated paid apps are coming soon — explore Free Remix apps in the meantime!"
                : "No apps matched your filter. Try clearing the search box."}
            </div>
          ) : (
            <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {/* Creator Marketplace Listings (Paid & Free) */}
              {filteredListings.map((listing) => {
                const preset = getAppTypePreset(listing.appType);
                const isPaid = listing.priceCents > 0;
                const busy = busyId === listing.id;
                const alreadyPurchased = Boolean(
                  listing.purchasedClonedProjectId
                );
                const cardGrad =
                  CARD_GRADIENTS[listing.appType] ?? CARD_GRADIENTS["web-app"];
                const healthColor =
                  listing.healthStatus === "healthy"
                    ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                    : listing.healthStatus === "degraded"
                      ? "border-amber-500/40 bg-amber-500/15 text-amber-200"
                      : listing.healthStatus === "unhealthy"
                        ? "border-rose-500/40 bg-rose-500/15 text-rose-300"
                        : "border-slate-600/40 bg-black/30 text-slate-300";
                const healthLabel =
                  listing.healthStatus === "healthy"
                    ? `Healthy${listing.healthScore > 0 ? ` ${listing.healthScore}%` : ""}`
                    : listing.healthStatus === "degraded"
                      ? `Warning${listing.healthScore > 0 ? ` ${listing.healthScore}%` : ""}`
                      : listing.healthStatus === "unhealthy"
                        ? "Issue"
                        : listing.previewUrl
                          ? "Live Demo"
                          : "Verified Bundle";

                return (
                  <div
                    key={listing.id}
                    className={`group flex flex-col justify-between overflow-hidden rounded-2xl border bg-panel transition ${
                      isPaid
                        ? "border-emerald-500/35 hover:border-emerald-400/70 hover:shadow-lg hover:shadow-emerald-950/30"
                        : "border-border hover:border-indigo-500/60 hover:shadow-lg hover:shadow-indigo-950/30"
                    }`}
                  >
                    <div>
                      {/* Visual Showcase Header Strip (Real Screenshot Cover or App-Type Gradient) */}
                      <Link
                        href={`/marketplace/${encodeURIComponent(listing.id)}`}
                        className="block border-b border-border/60 transition group-hover:brightness-110"
                      >
                        {listing.coverImage ? (
                          <div className="relative h-40 w-full overflow-hidden bg-black/50">
                            <img
                              src={listing.coverImage}
                              alt={listing.title}
                              className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
                            />
                            <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/25 to-transparent" />
                            <div className="absolute left-3 right-3 top-3 flex items-center justify-between gap-2">
                              <span className="rounded-full border border-white/20 bg-black/55 px-2.5 py-0.5 text-[10px] font-semibold text-white backdrop-blur-sm">
                                {preset.label}
                              </span>
                              <span
                                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold backdrop-blur-sm ${
                                  isPaid
                                    ? "bg-emerald-600/90 text-white"
                                    : "bg-sky-600/90 text-white"
                                }`}
                              >
                                {isPaid
                                  ? `${formatUsd(listing.priceCents)}`
                                  : "Free"}
                              </span>
                            </div>
                            <div className="absolute bottom-3 left-3 right-3 flex items-end justify-between gap-2">
                              <h2 className="line-clamp-1 text-base font-bold text-white drop-shadow">
                                {listing.title}
                              </h2>
                              <span
                                className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold backdrop-blur-sm ${healthColor}`}
                              >
                                <Activity className="h-2.5 w-2.5" />
                                {healthLabel}
                              </span>
                            </div>
                          </div>
                        ) : (
                          <div
                            className={`bg-gradient-to-br ${cardGrad} px-4 py-3.5`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="rounded-full border border-indigo-400/35 bg-black/30 px-2.5 py-0.5 text-[10px] font-semibold text-indigo-100 backdrop-blur-sm">
                                {preset.label}
                              </span>
                              <span
                                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                                  isPaid
                                    ? "bg-emerald-500/25 text-emerald-200"
                                    : "bg-sky-500/25 text-sky-200"
                                }`}
                              >
                                {isPaid
                                  ? `${formatUsd(listing.priceCents)}`
                                  : "Free"}
                              </span>
                            </div>

                            <div className="mt-3 flex items-end justify-between gap-2">
                              <h2 className="line-clamp-1 text-base font-bold text-white group-hover:text-indigo-200">
                                {listing.title}
                              </h2>
                              <span
                                className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${healthColor}`}
                              >
                                <Activity className="h-2.5 w-2.5" />
                                {healthLabel}
                              </span>
                            </div>
                          </div>
                        )}
                      </Link>

                      <div className="p-4">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
                          <span>
                            by{" "}
                            <strong className="font-medium text-slate-300">
                              @{listing.sellerHandle}
                            </strong>
                          </span>
                          <div className="flex items-center gap-2.5">
                            <span
                              className="inline-flex items-center gap-1 text-amber-300"
                              title="Average star rating"
                            >
                              <Star
                                className={`h-3 w-3 ${
                                  listing.averageRating !== null
                                    ? "fill-amber-400 text-amber-400"
                                    : "text-slate-600"
                                }`}
                              />
                              {listing.averageRating !== null
                                ? `${listing.averageRating.toFixed(1)} (${listing.ratingsCount})`
                                : "New"}
                            </span>
                            <span
                              className="inline-flex items-center gap-1 text-slate-400"
                              title="Total views"
                            >
                              <Eye className="h-3 w-3" />
                              {listing.viewsCount}
                            </span>
                            <span
                              className="inline-flex items-center gap-1 text-slate-400"
                              title="Comments & reviews"
                            >
                              <MessageSquare className="h-3 w-3" />
                              {listing.ratingsCount + listing.commentsCount}
                            </span>
                          </div>
                        </div>

                        <p className="mt-2.5 line-clamp-3 text-xs leading-relaxed text-slate-300">
                          {listing.tagline || listing.description}
                        </p>

                        {listing.tags.length > 0 && (
                          <div className="mt-3 flex flex-wrap gap-1">
                            {listing.tags.slice(0, 4).map((tag) => (
                              <span
                                key={tag}
                                className="rounded-md border border-border/60 bg-surface px-1.5 py-0.5 text-[10px] text-slate-400"
                              >
                                #{tag}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2 border-t border-border/70 bg-surface/40 px-4 py-3">
                      <Link
                        href={`/marketplace/${encodeURIComponent(listing.id)}`}
                        className="inline-flex items-center gap-1 text-xs font-medium text-indigo-300 transition hover:text-indigo-200"
                      >
                        <Eye className="h-3.5 w-3.5" />
                        Live View &amp; Reviews
                      </Link>

                      <button
                        type="button"
                        disabled={busyId !== null}
                        onClick={() => void handleBuyOrOpenListing(listing)}
                        className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold text-white transition disabled:opacity-50 ${
                          alreadyPurchased
                            ? "bg-indigo-600 hover:bg-indigo-500"
                            : isPaid
                            ? "bg-emerald-600 hover:bg-emerald-500"
                            : "bg-accent hover:bg-indigo-500"
                        }`}
                      >
                        {busy ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : alreadyPurchased ? (
                          <PackageCheck className="h-3.5 w-3.5" />
                        ) : isPaid ? (
                          <Lock className="h-3.5 w-3.5" />
                        ) : (
                          <GitFork className="h-3.5 w-3.5" />
                        )}
                        {busy
                          ? "Loading..."
                          : alreadyPurchased
                          ? "Open Copy"
                          : isPaid
                          ? `Buy ${formatUsd(listing.priceCents)}`
                          : "Clone Free"}
                      </button>
                    </div>
                  </div>
                );
              })}

              {/* Free Community Gallery & Featured Blueprints */}
              {filteredFreeGallery.map((item) => {
                const preset = getAppTypePreset(item.appType);
                const busy = busyId === item.id;
                return (
                  <div
                    key={item.id}
                    className="flex flex-col justify-between rounded-2xl border border-border bg-panel p-5 transition hover:border-indigo-500/50"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="rounded-full border border-indigo-500/30 bg-accent-soft px-2 py-0.5 text-[10px] font-medium text-indigo-200">
                          {preset.label}
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium ${
                            item.source === "community"
                              ? "bg-sky-500/15 text-sky-300"
                              : "bg-slate-700/60 text-slate-300"
                          }`}
                        >
                          {item.source === "community" ? (
                            <>Free Community</>
                          ) : (
                            <>
                              <Sparkles className="h-2.5 w-2.5" />
                              Free Blueprint
                            </>
                          )}
                        </span>
                      </div>

                      <h2 className="mt-3 text-sm font-semibold text-white">
                        {item.name}
                      </h2>
                      <p className="mt-1.5 line-clamp-3 text-xs leading-relaxed text-slate-400">
                        {item.prompt}
                      </p>
                    </div>

                    <div className="mt-5 flex items-center justify-between gap-2 border-t border-border/70 pt-3">
                      <div className="flex items-center gap-2 text-[11px] text-slate-500">
                        {item.deployUrl ? (
                          <a
                            href={item.deployUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 text-emerald-400 hover:text-emerald-300"
                          >
                            Live Demo
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        ) : (
                          <span>Ready to build</span>
                        )}
                        {item.remixCount > 0 && (
                          <span>· {item.remixCount} remixes</span>
                        )}
                      </div>

                      <button
                        type="button"
                        disabled={busyId !== null}
                        onClick={() => void handleRemix(item)}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-indigo-500 disabled:opacity-50"
                      >
                        {busy ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <GitFork className="h-3.5 w-3.5" />
                        )}
                        {busy ? "Remixing..." : "Remix Free"}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}

      {/* TAB 2: MY PURCHASES */}
      {activeTab === "purchases" && (
        <div className="mt-6">
          {!authenticated ? (
            <div className="rounded-2xl border border-dashed border-border bg-panel/60 p-10 text-center">
              <ShoppingBag className="mx-auto h-8 w-8 text-slate-500" />
              <h2 className="mt-3 text-sm font-semibold text-white">
                Sign in to view your purchased apps
              </h2>
              <p className="mt-1 text-xs text-slate-400">
                Every app you purchase includes instant studio cloning and full
                code customization.
              </p>
              <Link
                href="/login?next=/gallery?tab=purchases"
                className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-accent px-4 py-2 text-xs font-semibold text-white hover:bg-accent-hover"
              >
                Sign in
              </Link>
            </div>
          ) : purchases.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-border bg-panel/60 p-10 text-center">
              <ShoppingBag className="mx-auto h-8 w-8 text-slate-500" />
              <h2 className="mt-3 text-sm font-semibold text-white">
                No purchased apps yet
              </h2>
              <p className="mt-1 text-xs text-slate-400">
                Browse the Marketplace to test live demos and buy ready-to-launch
                full-stack apps.
              </p>
              <button
                type="button"
                onClick={() => setActiveTab("browse")}
                className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-accent px-4 py-2 text-xs font-semibold text-white hover:bg-accent-hover"
              >
                Browse Marketplace
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {purchases.map((p) => (
                <div
                  key={p.id}
                  className="flex flex-col justify-between rounded-2xl border border-emerald-500/30 bg-panel p-5"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[10px] font-semibold text-emerald-300">
                        Purchased • {formatUsd(p.amountCents)}
                      </span>
                      <span className="text-[10px] text-slate-500">
                        {new Date(p.createdAt).toLocaleDateString()}
                      </span>
                    </div>
                    <h3 className="mt-3 text-sm font-semibold text-white">
                      {p.title}
                    </h3>
                    {p.tagline && (
                      <p className="mt-1 line-clamp-2 text-xs text-slate-400">
                        {p.tagline}
                      </p>
                    )}
                  </div>

                  <div className="mt-5 flex items-center justify-between gap-2 border-t border-border/70 pt-3">
                    {p.clonedProjectId ? (
                      <Link
                        href={`/project/${encodeURIComponent(p.clonedProjectId)}`}
                        className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-white hover:bg-accent-hover"
                      >
                        Open in Studio →
                      </Link>
                    ) : (
                      <button
                        type="button"
                        disabled={busyId !== null}
                        onClick={() => void handleReclonePurchase(p.id)}
                        className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-white hover:bg-accent-hover disabled:opacity-50"
                      >
                        {busyId === p.id ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <GitFork className="h-3.5 w-3.5" />
                        )}
                        Clone into Studio
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 3: SELLER HUB (ADMIN ONLY) */}
      {activeTab === "seller" && isAdmin && (
        <div className="mt-6 space-y-6">
          {!migrationReady && (
            <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 text-xs text-amber-200">
              Run <code>supabase/migrations/005_marketplace.sql</code> in
              Supabase SQL Editor to activate Seller Hub &amp; Marketplace
              payouts.
            </div>
          )}

          {!seller?.authenticated ? (
            <div className="rounded-2xl border border-dashed border-border bg-panel/60 p-10 text-center">
              <Store className="mx-auto h-8 w-8 text-emerald-400" />
              <h2 className="mt-3 text-sm font-semibold text-white">
                Become an AppForge Creator — Earn 85% Per Sale
              </h2>
              <p className="mx-auto mt-1 max-w-md text-xs text-slate-400">
                Sign in to connect Stripe payouts, publish your apps for a
                one-time purchase price, and earn passive income whenever
                founders clone your work.
              </p>
              <Link
                href="/login?next=/gallery?tab=seller"
                className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500"
              >
                Sign in to Start Selling
              </Link>
            </div>
          ) : (
            <>
              {/* Stripe Connect Payout Setup Banner */}
              <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-emerald-500/30 bg-emerald-500/5 p-5">
                <div>
                  <div className="flex items-center gap-2">
                    <CreditCard className="h-4 w-4 text-emerald-400" />
                    <h2 className="text-sm font-semibold text-white">
                      Stripe Connect Express Payouts
                    </h2>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                        seller.connectOnboarded
                          ? "bg-emerald-500/20 text-emerald-300"
                          : "bg-amber-500/20 text-amber-200"
                      }`}
                    >
                      {seller.connectOnboarded
                        ? "Payouts Active (85% Split)"
                        : "Setup Required for Bank Payouts"}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-slate-400">
                    {seller.connectOnboarded
                      ? "Your Stripe Express account is connected. 85% of every Marketplace sale is automatically routed to your bank account."
                      : "Connect your bank account via Stripe Express (takes ~2 minutes) to receive automatic 85% payouts on every sale."}
                  </p>
                </div>

                <button
                  type="button"
                  disabled={connectBusy || !stripeConfigured}
                  onClick={() => void handleConnectPayouts()}
                  className="inline-flex shrink-0 items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-emerald-500 disabled:opacity-50"
                >
                  {connectBusy ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <ExternalLink className="h-3.5 w-3.5" />
                  )}
                  {seller.connectOnboarded
                    ? "Open Stripe Payout Dashboard"
                    : "Connect Stripe Payouts"}
                </button>
              </div>

              {/* Creator Earnings KPIs */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div className="rounded-2xl border border-border bg-panel p-5">
                  <p className="text-xs text-slate-400">Net Creator Earnings (85%)</p>
                  <p className="mt-1 text-2xl font-bold text-emerald-300">
                    {formatUsd(seller.netEarningsCents)}
                  </p>
                </div>
                <div className="rounded-2xl border border-border bg-panel p-5">
                  <p className="text-xs text-slate-400">Total Completed Sales</p>
                  <p className="mt-1 text-2xl font-bold text-white">
                    {seller.totalSales}
                  </p>
                </div>
                <div className="rounded-2xl border border-border bg-panel p-5">
                  <p className="text-xs text-slate-400">Active Marketplace Listings</p>
                  <p className="mt-1 text-2xl font-bold text-indigo-300">
                    {seller.myListings.filter((l) => l.status === "published").length}
                  </p>
                </div>
              </div>

              {/* My Listings Table */}
              <div className="rounded-2xl border border-border bg-panel p-5">
                <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-white">
                    Your Marketplace Listings
                  </h3>
                  <div className="flex flex-wrap items-center gap-2">
                    <ImportLocalAppButton
                      label="Import from Computer"
                      defaultPublishToMarketplace
                      onImported={() => void loadAll(false)}
                    />
                    <Link
                      href="/dashboard"
                      className="inline-flex items-center gap-1.5 rounded-xl bg-accent px-3 py-2 text-xs font-semibold text-white hover:bg-accent-hover"
                    >
                      + List Existing Project
                    </Link>
                  </div>
                </div>

                {seller.myListings.length === 0 ? (
                  <p className="text-xs text-slate-400">
                    You haven&apos;t listed any apps yet. Go to{" "}
                    <Link
                      href="/dashboard"
                      className="text-indigo-300 hover:underline"
                    >
                      Projects
                    </Link>{" "}
                    and click <strong>Sell</strong> on any built app to publish
                    it here.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {seller.myListings.map((l) => (
                      <div
                        key={l.id}
                        className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-surface/60 px-4 py-3 text-xs"
                      >
                        <div>
                          <span className="font-semibold text-white">
                            {l.title}
                          </span>
                          <span className="ml-2 rounded-full bg-panel px-2 py-0.5 text-[10px] text-slate-300">
                            {l.priceCents > 0
                              ? formatUsd(l.priceCents)
                              : "Free"}
                          </span>
                          <span className="ml-2 text-[11px] text-slate-500">
                            {l.salesCount} sold · {l.status}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-3">
                          <button
                            type="button"
                            disabled={checkingHealthId !== null}
                            onClick={() => void handleCheckListingHealth(l.id)}
                            className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-medium text-emerald-300 hover:bg-emerald-500/20 disabled:opacity-50"
                          >
                            {checkingHealthId === l.id ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : (
                              <HeartPulse className="h-3 w-3" />
                            )}
                            Check Health
                          </button>
                          <Link
                            href={`/marketplace/${encodeURIComponent(l.id)}`}
                            className="text-slate-300 hover:text-white"
                          >
                            Showcase Page →
                          </Link>
                          <Link
                            href={`/project/${encodeURIComponent(l.projectId)}`}
                            className="text-indigo-300 hover:text-indigo-200"
                          >
                            Open Studio →
                          </Link>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      )}
    </main>
  );
}
