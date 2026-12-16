"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  Clock,
  Code2,
  Copy,
  ExternalLink,
  Eye,
  FileCode2,
  GitFork,
  Globe,
  HardDrive,
  HeartPulse,
  ImagePlus,
  Link2,
  Loader2,
  Lock,
  Mail,
  MessageSquare,
  Monitor,
  PackageCheck,
  Pencil,
  Play,
  RefreshCw,
  Send,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Star,
  Store,
  Tablet,
  Trash2,
  XCircle,
} from "lucide-react";
import { getAppTypePreset, type AppBuildType } from "@/lib/app-types";
import type {
  MarketplaceDetailDTO,
  MarketplaceReviewDTO,
} from "@/app/api/marketplace/[id]/route";
import type { AppHealthStatus } from "@/lib/marketplace/health";

type PreviewViewport = "desktop" | "tablet" | "mobile";
type FeedFilter = "all" | "reviews" | "comments";

const TYPE_GRADIENTS: Record<AppBuildType, string> = {
  "web-app": "from-indigo-600/30 via-sky-600/20 to-panel",
  "mobile-app": "from-fuchsia-600/30 via-indigo-600/20 to-panel",
  "ai-agent": "from-emerald-600/30 via-teal-600/20 to-panel",
  "saas-app": "from-violet-600/30 via-indigo-600/20 to-panel",
  dashboard: "from-cyan-600/30 via-blue-600/20 to-panel",
  "landing-page": "from-amber-600/30 via-rose-600/20 to-panel",
  "game-2d-3d": "from-rose-600/30 via-purple-600/20 to-panel",
};

const STAR_LABELS: Record<number, string> = {
  1: "Poor",
  2: "Fair",
  3: "Good",
  4: "Great",
  5: "Awesome!",
};

function formatUsd(cents: number): string {
  const dollars = cents / 100;
  return Number.isInteger(dollars) ? `$${dollars}` : `$${dollars.toFixed(2)}`;
}

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return "—";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function getHealthBadgeStyle(status: AppHealthStatus): {
  label: string;
  className: string;
} {
  if (status === "healthy") {
    return {
      label: "Healthy",
      className: "border-emerald-500/40 bg-emerald-500/15 text-emerald-300",
    };
  }
  if (status === "degraded") {
    return {
      label: "Needs Attention",
      className: "border-amber-500/40 bg-amber-500/15 text-amber-200",
    };
  }
  if (status === "unhealthy") {
    return {
      label: "Issue Detected",
      className: "border-rose-500/40 bg-rose-500/15 text-rose-300",
    };
  }
  return {
    label: "Not Checked Yet",
    className: "border-slate-600/50 bg-slate-800/70 text-slate-300",
  };
}

function StarRow({
  rating,
  size = "sm",
}: {
  rating: number;
  size?: "xs" | "sm" | "md";
}) {
  const dim =
    size === "xs"
      ? "h-3 w-3"
      : size === "md"
        ? "h-4.5 w-4.5"
        : "h-3.5 w-3.5";
  return (
    <div className="inline-flex items-center gap-0.5">
      {[1, 2, 3, 4, 5].map((n) => (
        <Star
          key={n}
          className={`${dim} ${
            n <= Math.round(rating)
              ? "fill-amber-400 text-amber-400"
              : "text-slate-600"
          }`}
        />
      ))}
    </div>
  );
}

export function ListingDetailClient({ listingId }: { listingId: string }) {
  const router = useRouter();
  const [listing, setListing] = useState<MarketplaceDetailDTO | null>(null);
  const [authenticated, setAuthenticated] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Interactive preview state (supports instant screenshots + permanent demo URLs + on-demand E2B live preview)
  const [showcaseMode, setShowcaseMode] = useState<"screenshots" | "live">(
    "live"
  );
  const [activeShotIdx, setActiveShotIdx] = useState(0);
  const [viewport, setViewport] = useState<PreviewViewport>("desktop");
  const [iframeKey, setIframeKey] = useState(0);
  const [livePreviewUrl, setLivePreviewUrl] = useState<string | null>(null);
  const [bootingPreview, setBootingPreview] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [previewLogs, setPreviewLogs] = useState<string[]>([]);
  const [previewRequestedForId, setPreviewRequestedForId] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);

  // Admin/Owner quick media & description editor
  const [showMediaEditor, setShowMediaEditor] = useState(false);
  const [demoUrlDraft, setDemoUrlDraft] = useState("");
  const [savingMedia, setSavingMedia] = useState(false);
  const [editingDetails, setEditingDetails] = useState(false);
  const [titleDraft, setTitleDraft] = useState("");
  const [taglineDraft, setTaglineDraft] = useState("");
  const [descriptionDraft, setDescriptionDraft] = useState("");
  const [tagsDraft, setTagsDraft] = useState("");
  const [savingDetails, setSavingDetails] = useState(false);

  // Actions state
  const [buying, setBuying] = useState(false);
  const [checkingHealth, setCheckingHealth] = useState(false);
  const [actionMsg, setActionMsg] = useState<string | null>(null);

  // Reviews & Comments state
  const [feedFilter, setFeedFilter] = useState<FeedFilter>("all");
  const [composerMode, setComposerMode] = useState<"review" | "comment">(
    "review"
  );
  const [selectedStars, setSelectedStars] = useState(5);
  const [hoverStars, setHoverStars] = useState(0);
  const [reviewTitle, setReviewTitle] = useState("");
  const [reviewBody, setReviewBody] = useState("");
  const [submittingReview, setSubmittingReview] = useState(false);
  const [deletingReviewId, setDeletingReviewId] = useState<string | null>(null);
  const [reviewFeedback, setReviewFeedback] = useState<{
    kind: "ok" | "err";
    text: string;
  } | null>(null);

  const loadDetail = useCallback(
    async (trackView = false) => {
      try {
        const res = await fetch(
          `/api/marketplace/${encodeURIComponent(listingId)}${
            trackView ? "?trackView=1" : ""
          }`,
          { cache: "no-store" }
        );
        const data = await res.json();
        if (!res.ok || !data.listing) {
          throw new Error(data.error || "App listing not found.");
        }
        const detail = data.listing as MarketplaceDetailDTO;
        setListing(detail);
        setDemoUrlDraft(detail.previewUrl ?? "");
        setTitleDraft(detail.title);
        setTaglineDraft(detail.tagline);
        setDescriptionDraft(detail.description);
        setTagsDraft(detail.tags.join(", "));
        if (detail.previewUrl && !detail.previewUrl.includes(".e2b.app")) {
          setLivePreviewUrl(detail.previewUrl);
          setShowcaseMode("live");
        } else if (detail.screenshots.length > 0) {
          setShowcaseMode("screenshots");
        }
        setAuthenticated(Boolean(data.authenticated));
        setIsAdmin(Boolean(data.isAdmin));
        if (detail.viewerExistingStarReview) {
          setSelectedStars(detail.viewerExistingStarReview.rating ?? 5);
          setReviewTitle(detail.viewerExistingStarReview.title);
          setReviewBody(detail.viewerExistingStarReview.body);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to load app.");
      } finally {
        setLoading(false);
      }
    },
    [listingId]
  );

  useEffect(() => {
    let shouldTrack = true;
    try {
      const key = `appforge:viewed:${listingId}`;
      if (sessionStorage.getItem(key)) {
        shouldTrack = false;
      } else {
        sessionStorage.setItem(key, "1");
      }
    } catch {
      // Ignore storage failures
    }
    void loadDetail(shouldTrack);
  }, [listingId, loadDetail]);

  const launchLivePreview = useCallback(
    async (targetId: string, forceReload = false) => {
      setBootingPreview(true);
      setPreviewError(null);
      setPreviewLogs([]);
      if (forceReload) setLivePreviewUrl(null);
      try {
        const res = await fetch(
          `/api/marketplace/${encodeURIComponent(targetId)}/preview`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ forceReload }),
          }
        );
        const data = await res.json();
        if (!res.ok || !data.previewUrl) {
          if (Array.isArray(data.logs)) {
            setPreviewLogs(
              data.logs.filter((l: unknown): l is string => typeof l === "string")
            );
          }
          throw new Error(data.error || "Could not launch live app preview.");
        }
        setLivePreviewUrl(String(data.previewUrl));
        setIframeKey((k) => k + 1);
      } catch (err) {
        setPreviewError(
          err instanceof Error ? err.message : "Live preview could not start."
        );
      } finally {
        setBootingPreview(false);
      }
    },
    []
  );

  // Automatically boot the live interactive preview only when no permanent URL and no screenshots exist yet
  useEffect(() => {
    if (!listing) return;
    if (previewRequestedForId === listing.id) return;
    if (listing.previewUrl && !listing.previewUrl.includes(".e2b.app")) {
      setLivePreviewUrl(listing.previewUrl);
      setPreviewRequestedForId(listing.id);
      return;
    }
    if (listing.screenshots.length > 0) {
      setPreviewRequestedForId(listing.id);
      return;
    }
    if (listing.hasSnapshot || listing.previewUrl) {
      setPreviewRequestedForId(listing.id);
      void launchLivePreview(listing.id);
    }
  }, [launchLivePreview, listing, previewRequestedForId]);

  async function compressImageToDataUrl(file: File): Promise<string> {
    const rawDataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ""));
      reader.onerror = () => reject(new Error("Could not read image"));
      reader.readAsDataURL(file);
    });
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Invalid image"));
      el.src = rawDataUrl;
    });
    const maxW = 1280;
    const scale = img.width > maxW ? maxW / img.width : 1;
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(img.width * scale));
    canvas.height = Math.max(1, Math.round(img.height * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) return rawDataUrl;
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", 0.82);
  }

  async function handleUploadScreenshots(files: FileList | null) {
    if (!listing || !files || files.length === 0 || savingMedia) return;
    setSavingMedia(true);
    setActionMsg(null);
    try {
      const nextShots = [...listing.screenshots];
      for (const file of Array.from(files)) {
        if (nextShots.length >= 4) break;
        if (!file.type.startsWith("image/")) continue;
        const compressed = await compressImageToDataUrl(file);
        nextShots.push(compressed);
      }
      const res = await fetch(
        `/api/marketplace/${encodeURIComponent(listing.id)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ screenshots: nextShots }),
        }
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to save screenshots.");
      setShowcaseMode("screenshots");
      setActiveShotIdx(Math.max(0, nextShots.length - 1));
      setActionMsg("Screenshots saved! Visitors will now see them instantly.");
      await loadDetail(false);
    } catch (err) {
      setActionMsg(
        err instanceof Error ? err.message : "Could not upload screenshots."
      );
    } finally {
      setSavingMedia(false);
    }
  }

  async function handleRemoveScreenshot(index: number) {
    if (!listing || savingMedia) return;
    setSavingMedia(true);
    try {
      const nextShots = listing.screenshots.filter((_, idx) => idx !== index);
      const res = await fetch(
        `/api/marketplace/${encodeURIComponent(listing.id)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ screenshots: nextShots }),
        }
      );
      if (res.ok) {
        setActiveShotIdx(0);
        await loadDetail(false);
      }
    } finally {
      setSavingMedia(false);
    }
  }

  async function handleSaveDetails(e: React.FormEvent) {
    e.preventDefault();
    if (!listing || savingDetails) return;
    const cleanTitle = titleDraft.trim();
    if (cleanTitle.length < 2) {
      setActionMsg("App title must be at least 2 characters.");
      return;
    }
    setSavingDetails(true);
    setActionMsg(null);
    try {
      const parsedTags = tagsDraft
        .split(",")
        .map((t) => t.trim())
        .filter(Boolean)
        .slice(0, 8);
      const res = await fetch(
        `/api/marketplace/${encodeURIComponent(listing.id)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            title: cleanTitle,
            tagline: taglineDraft.trim(),
            description: descriptionDraft.trim(),
            tags: parsedTags,
          }),
        }
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to update description.");
      setEditingDetails(false);
      setActionMsg("App title & description updated!");
      await loadDetail(false);
    } catch (err) {
      setActionMsg(
        err instanceof Error ? err.message : "Could not save description."
      );
    } finally {
      setSavingDetails(false);
    }
  }

  async function handleSaveDemoUrl(e: React.FormEvent) {
    e.preventDefault();
    if (!listing || savingMedia) return;
    setSavingMedia(true);
    setActionMsg(null);
    try {
      const res = await fetch(
        `/api/marketplace/${encodeURIComponent(listing.id)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ previewUrl: demoUrlDraft.trim() || null }),
        }
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to save Live Demo URL.");
      const cleaned = demoUrlDraft.trim() || null;
      setLivePreviewUrl(cleaned);
      if (cleaned) setShowcaseMode("live");
      setShowMediaEditor(false);
      setActionMsg(
        cleaned
          ? "Live Demo URL saved! Visitors will now see your live app immediately."
          : "Live Demo URL cleared."
      );
      await loadDetail(false);
    } catch (err) {
      setActionMsg(
        err instanceof Error ? err.message : "Could not save Live Demo URL."
      );
    } finally {
      setSavingMedia(false);
    }
  }

  const filteredFeed = useMemo(() => {
    if (!listing) return [];
    if (feedFilter === "reviews") {
      return listing.reviews.filter((r) => r.rating !== null);
    }
    if (feedFilter === "comments") {
      return listing.reviews.filter((r) => r.rating === null);
    }
    return listing.reviews;
  }, [feedFilter, listing]);

  async function handleBuyOrOpen() {
    if (!listing || buying) return;
    const paid = listing.priceCents > 0;
    if (listing.purchasedClonedProjectId) {
      router.push(
        `/project/${encodeURIComponent(listing.purchasedClonedProjectId)}`
      );
      return;
    }
    if (!paid && listing.isOwnedByViewer) {
      router.push(`/project/${encodeURIComponent(listing.projectId)}`);
      return;
    }
    setBuying(true);
    setActionMsg(null);
    try {
      const res = await fetch("/api/marketplace/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ listingId: listing.id }),
      });
      const data = await res.json();
      if (res.status === 401) {
        router.push(`/login?next=/marketplace/${encodeURIComponent(listing.id)}`);
        return;
      }
      if (!res.ok) {
        throw new Error(data.error || "Payment is required to unlock and clone this app.");
      }
      if (data.url) {
        window.location.href = data.url;
        return;
      }
      if (data.clonedProjectId) {
        router.push(`/project/${encodeURIComponent(data.clonedProjectId)}`);
        return;
      }
    } catch (err) {
      setActionMsg(
        err instanceof Error ? err.message : "Could not process request."
      );
      setBuying(false);
    }
  }

  async function handleRunHealthCheck() {
    if (!listing || checkingHealth) return;
    setCheckingHealth(true);
    setActionMsg(null);
    try {
      const res = await fetch(
        `/api/marketplace/${encodeURIComponent(listing.id)}/health`,
        { method: "POST" }
      );
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Health check failed.");
      }
      await loadDetail(false);
      setActionMsg(
        `Health check complete: ${data.report?.score ?? 0}/100 (${
          data.report?.status ?? "checked"
        }).`
      );
    } catch (err) {
      setActionMsg(
        err instanceof Error ? err.message : "Unable to run health check."
      );
    } finally {
      setCheckingHealth(false);
    }
  }

  async function handleSubmitReview(e: React.FormEvent) {
    e.preventDefault();
    if (!listing || submittingReview) return;
    if (!authenticated) {
      router.push(`/login?next=/marketplace/${encodeURIComponent(listing.id)}`);
      return;
    }
    if (reviewBody.trim().length < 2) {
      setReviewFeedback({
        kind: "err",
        text: "Please write a short review or comment first.",
      });
      return;
    }

    setSubmittingReview(true);
    setReviewFeedback(null);
    try {
      const res = await fetch(
        `/api/marketplace/${encodeURIComponent(listing.id)}/reviews`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            mode: composerMode,
            rating: composerMode === "review" ? selectedStars : null,
            title: composerMode === "review" ? reviewTitle.trim() : "",
            body: reviewBody.trim(),
          }),
        }
      );
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to post feedback.");
      }
      if (composerMode === "comment") {
        setReviewBody("");
      }
      setReviewFeedback({
        kind: "ok",
        text:
          composerMode === "review"
            ? data.updated
              ? "Your star rating & review has been updated!"
              : "Thanks! Your star rating & review is now live."
            : "Your comment has been posted!",
      });
      await loadDetail(false);
    } catch (err) {
      setReviewFeedback({
        kind: "err",
        text: err instanceof Error ? err.message : "Failed to submit.",
      });
    } finally {
      setSubmittingReview(false);
    }
  }

  async function handleDeleteReview(rev: MarketplaceReviewDTO) {
    if (!listing || deletingReviewId) return;
    setDeletingReviewId(rev.id);
    try {
      const res = await fetch(
        `/api/marketplace/${encodeURIComponent(
          listing.id
        )}/reviews?reviewId=${encodeURIComponent(rev.id)}`,
        { method: "DELETE" }
      );
      if (res.ok) {
        if (rev.isOwn && rev.rating !== null) {
          setReviewTitle("");
          setReviewBody("");
          setSelectedStars(5);
        }
        await loadDetail(false);
      }
    } finally {
      setDeletingReviewId(null);
    }
  }

  function handleCopyShareLink() {
    if (typeof window === "undefined") return;
    navigator.clipboard?.writeText(window.location.href).catch(() => {});
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2000);
  }

  if (loading) {
    return (
      <main className="mx-auto flex w-full max-w-6xl flex-1 items-center justify-center px-4 py-20">
        <div className="flex items-center gap-2.5 text-sm text-slate-400">
          <Loader2 className="h-5 w-5 animate-spin text-indigo-400" />
          Loading app showcase, live preview &amp; reviews...
        </div>
      </main>
    );
  }

  if (error || !listing) {
    return (
      <main className="mx-auto w-full max-w-4xl flex-1 px-4 py-16 text-center">
        <div className="rounded-2xl border border-rose-500/30 bg-panel p-8">
          <AlertTriangle className="mx-auto h-8 w-8 text-rose-400" />
          <h1 className="mt-3 text-lg font-semibold text-white">
            {error || "App not found"}
          </h1>
          <Link
            href="/gallery"
            className="mt-5 inline-flex items-center gap-1.5 rounded-xl bg-accent px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-500"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Marketplace
          </Link>
        </div>
      </main>
    );
  }

  const preset = getAppTypePreset(listing.appType);
  const isPaid = listing.priceCents > 0;
  const alreadyPurchased = Boolean(listing.purchasedClonedProjectId);
  const healthBadge = getHealthBadgeStyle(listing.healthStatus);
  const gradient = TYPE_GRADIENTS[listing.appType] ?? TYPE_GRADIENTS["web-app"];
  const viewportWidthClass =
    viewport === "mobile"
      ? "max-w-[390px]"
      : viewport === "tablet"
        ? "max-w-[768px]"
        : "max-w-full";

  return (
    <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6">
      {/* Top Breadcrumb */}
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <Link
          href="/gallery"
          className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-panel px-3 py-1.5 text-xs font-medium text-slate-300 transition hover:border-indigo-500/50 hover:text-white"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Marketplace
        </Link>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleCopyShareLink}
            className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-panel px-3 py-1.5 text-xs font-medium text-slate-300 transition hover:border-slate-500 hover:text-white"
          >
            {copiedLink ? (
              <Check className="h-3.5 w-3.5 text-emerald-400" />
            ) : (
              <Copy className="h-3.5 w-3.5" />
            )}
            {copiedLink ? "Link Copied" : "Share App"}
          </button>
          {(isAdmin || listing.isOwnedByViewer) && (
            <button
              type="button"
              disabled={checkingHealth}
              onClick={() => void handleRunHealthCheck()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-3 py-1.5 text-xs font-semibold text-emerald-200 transition hover:bg-emerald-500/25 disabled:opacity-50"
            >
              {checkingHealth ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <HeartPulse className="h-3.5 w-3.5" />
              )}
              {checkingHealth ? "Checking..." : "Run Health Check"}
            </button>
          )}
        </div>
      </div>

      {/* Hero Showcase Banner */}
      <section
        className={`relative overflow-hidden rounded-3xl border border-border bg-gradient-to-br ${gradient} p-6 sm:p-8`}
      >
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-3xl">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full border border-indigo-400/40 bg-indigo-500/20 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-100">
                {preset.label}
              </span>
              <span
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${healthBadge.className}`}
              >
                <Activity className="h-3 w-3" />
                {healthBadge.label}
                {listing.healthScore > 0 && ` · ${listing.healthScore}/100`}
              </span>
              {listing.importedFromComputer && (
                <span className="inline-flex items-center gap-1 rounded-full border border-sky-400/30 bg-sky-500/15 px-2.5 py-0.5 text-[11px] font-medium text-sky-200">
                  <HardDrive className="h-3 w-3" />
                  Uploaded App Bundle
                </span>
              )}
            </div>

            <h1 className="mt-3 text-2xl font-bold tracking-tight text-white sm:text-3xl">
              {listing.title}
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-slate-200/90">
              {listing.tagline || listing.description}
            </p>

            {/* Quick Stats Strip */}
            <div className="mt-5 flex flex-wrap items-center gap-4 text-xs text-slate-300">
              <span className="inline-flex items-center gap-1.5 font-medium">
                <Store className="h-3.5 w-3.5 text-indigo-300" />
                by @{listing.sellerHandle}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
                {listing.averageRating !== null ? (
                  <>
                    <strong className="text-white">
                      {listing.averageRating.toFixed(1)}
                    </strong>{" "}
                    ({listing.ratingsCount}{" "}
                    {listing.ratingsCount === 1 ? "review" : "reviews"})
                  </>
                ) : (
                  <span className="text-slate-400">No ratings yet</span>
                )}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Eye className="h-3.5 w-3.5 text-sky-300" />
                <strong className="text-white">
                  {listing.viewsCount.toLocaleString()}
                </strong>{" "}
                views
              </span>
              <span className="inline-flex items-center gap-1.5">
                <MessageSquare className="h-3.5 w-3.5 text-violet-300" />
                {listing.commentsCount}{" "}
                {listing.commentsCount === 1 ? "comment" : "comments"}
              </span>
              {listing.salesCount > 0 && (
                <span className="inline-flex items-center gap-1.5 text-emerald-300">
                  <PackageCheck className="h-3.5 w-3.5" />
                  {listing.salesCount}{" "}
                  {isPaid ? "purchased" : "cloned"}
                </span>
              )}
            </div>
          </div>

          <div className="shrink-0 text-right">
            <div
              className={`inline-flex items-center gap-1.5 rounded-2xl border px-4 py-2 text-lg font-bold ${
                isPaid
                  ? "border-emerald-400/40 bg-emerald-500/20 text-emerald-200"
                  : "border-sky-400/40 bg-sky-500/20 text-sky-200"
              }`}
            >
              {isPaid ? `${formatUsd(listing.priceCents)}` : "Free"}
              <span className="text-xs font-medium opacity-80">
                {isPaid ? "one-time" : "clone"}
              </span>
            </div>
          </div>
        </div>
      </section>

      {actionMsg && (
        <div className="mt-4 rounded-xl border border-indigo-500/40 bg-indigo-500/10 px-4 py-2.5 text-xs text-indigo-100">
          {actionMsg}
        </div>
      )}

      {/* Main 2-Column Content Grid */}
      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* LEFT 2 COLUMNS: Interactive Preview + About + Health Diagnostics + Reviews/Comments */}
        <div className="space-y-6 lg:col-span-2">
          {/* 1. Visual Showcase: Instant Screenshots Gallery + Interactive Live Preview */}
          <section className="overflow-hidden rounded-2xl border border-border bg-panel">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-surface/80 px-4 py-2.5">
              <div className="flex flex-wrap items-center gap-2">
                {listing.screenshots.length > 0 ? (
                  <div className="inline-flex rounded-lg border border-border bg-panel p-0.5 text-[11px]">
                    <button
                      type="button"
                      onClick={() => setShowcaseMode("screenshots")}
                      className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-semibold transition ${
                        showcaseMode === "screenshots"
                          ? "bg-indigo-600 text-white"
                          : "text-slate-400 hover:text-white"
                      }`}
                    >
                      <ImagePlus className="h-3 w-3" />
                      Screenshots ({listing.screenshots.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setShowcaseMode("live");
                        if (!livePreviewUrl && !bootingPreview && listing.hasSnapshot) {
                          void launchLivePreview(listing.id);
                        }
                      }}
                      className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-semibold transition ${
                        showcaseMode === "live"
                          ? "bg-emerald-600 text-white"
                          : "text-slate-400 hover:text-white"
                      }`}
                    >
                      <Globe className="h-3 w-3" />
                      Live App View
                    </button>
                  </div>
                ) : (
                  <div className="flex items-center gap-2 text-xs font-semibold text-white">
                    <Globe className="h-4 w-4 text-emerald-400" />
                    Interactive Live App Preview
                    {livePreviewUrl && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-medium text-emerald-300">
                        <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                        Live
                      </span>
                    )}
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {(isAdmin || listing.isOwnedByViewer) && (
                  <button
                    type="button"
                    onClick={() => setShowMediaEditor((v) => !v)}
                    className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-[11px] font-medium transition ${
                      showMediaEditor
                        ? "border-indigo-400 bg-indigo-500/20 text-indigo-100"
                        : "border-border bg-panel text-slate-300 hover:border-indigo-500/50 hover:text-white"
                    }`}
                  >
                    <ImagePlus className="h-3 w-3" />
                    {showMediaEditor ? "Close Media Setup" : "Add Screenshots / Demo URL"}
                  </button>
                )}

                {showcaseMode === "live" && livePreviewUrl && (
                  <>
                    {(
                      [
                        { id: "desktop", icon: Monitor, label: "Desktop" },
                        { id: "tablet", icon: Tablet, label: "Tablet" },
                        { id: "mobile", icon: Smartphone, label: "Mobile" },
                      ] as const
                    ).map((vp) => (
                      <button
                        key={vp.id}
                        type="button"
                        onClick={() => setViewport(vp.id)}
                        className={`rounded-md p-1.5 transition ${
                          viewport === vp.id
                            ? "bg-indigo-600 text-white"
                            : "text-slate-400 hover:bg-panel hover:text-white"
                        }`}
                        title={`${vp.label} preview`}
                      >
                        <vp.icon className="h-3.5 w-3.5" />
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() =>
                        listing.hasSnapshot &&
                        livePreviewUrl.includes(".e2b.app")
                          ? void launchLivePreview(listing.id, true)
                          : setIframeKey((k) => k + 1)
                      }
                      className="rounded-md p-1.5 text-slate-400 hover:bg-panel hover:text-white"
                      title="Rebuild / reload live preview"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                    </button>
                    <a
                      href={livePreviewUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-medium text-emerald-300 hover:bg-emerald-500/20"
                    >
                      Open Fullscreen
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  </>
                )}
                {showcaseMode === "live" &&
                  !livePreviewUrl &&
                  !bootingPreview &&
                  listing.hasSnapshot && (
                    <button
                      type="button"
                      onClick={() => void launchLivePreview(listing.id)}
                      className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-500"
                    >
                      <Play className="h-3 w-3" />
                      Launch Live View
                    </button>
                  )}
              </div>
            </div>

            {/* Admin Easy Media Setup Drawer (Screenshots + Permanent Demo URL) */}
            {showMediaEditor && (isAdmin || listing.isOwnedByViewer) && (
              <div className="space-y-3 border-b border-indigo-500/30 bg-indigo-950/25 p-4 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="font-semibold text-white">
                      Easy Visual Showcase Setup (Instant Load for Buyers)
                    </p>
                    <p className="text-[11px] text-slate-400">
                      Upload up to 4 app screenshots OR paste any hosted Live Demo URL (e.g. Vercel / Netlify).
                    </p>
                  </div>
                  <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-indigo-500">
                    {savingMedia ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <ImagePlus className="h-3.5 w-3.5" />
                    )}
                    Upload Screenshots ({listing.screenshots.length}/4)
                    <input
                      type="file"
                      accept="image/*"
                      multiple
                      disabled={savingMedia || listing.screenshots.length >= 4}
                      onChange={(e) => {
                        void handleUploadScreenshots(e.target.files);
                        e.target.value = "";
                      }}
                      className="hidden"
                    />
                  </label>
                </div>

                <form
                  onSubmit={(e) => void handleSaveDemoUrl(e)}
                  className="flex flex-wrap items-center gap-2"
                >
                  <div className="relative flex-1">
                    <Link2 className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
                    <input
                      type="url"
                      value={demoUrlDraft}
                      onChange={(e) => setDemoUrlDraft(e.target.value)}
                      placeholder="https://your-live-app.vercel.app (optional permanent live demo URL)"
                      className="w-full rounded-lg border border-border bg-surface py-1.5 pl-8 pr-3 text-xs text-white placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={savingMedia}
                    className="rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
                  >
                    {savingMedia ? "Saving..." : "Save Demo URL"}
                  </button>
                </form>
              </div>
            )}

            {/* SCREENSHOTS SHOWCASE MODE */}
            {showcaseMode === "screenshots" && listing.screenshots.length > 0 ? (
              <div className="bg-canvas/70 p-4">
                <div className="relative overflow-hidden rounded-xl border border-border bg-black/40">
                  <img
                    src={
                      listing.screenshots[activeShotIdx] ??
                      listing.screenshots[0]
                    }
                    alt={`${listing.title} screenshot ${activeShotIdx + 1}`}
                    className="max-h-[480px] w-full object-contain"
                  />
                  {(isAdmin || listing.isOwnedByViewer) && (
                    <button
                      type="button"
                      disabled={savingMedia}
                      onClick={() => void handleRemoveScreenshot(activeShotIdx)}
                      className="absolute right-3 top-3 inline-flex items-center gap-1 rounded-lg border border-rose-500/40 bg-black/70 px-2.5 py-1 text-[11px] font-medium text-rose-200 hover:bg-rose-600 hover:text-white"
                    >
                      <Trash2 className="h-3 w-3" />
                      Remove
                    </button>
                  )}
                </div>

                {listing.screenshots.length > 1 && (
                  <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
                    {listing.screenshots.map((shot, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => setActiveShotIdx(idx)}
                        className={`overflow-hidden rounded-lg border-2 transition ${
                          idx === activeShotIdx
                            ? "border-indigo-400 shadow-md shadow-indigo-500/30"
                            : "border-border opacity-70 hover:opacity-100"
                        }`}
                      >
                        <img
                          src={shot}
                          alt={`Thumbnail ${idx + 1}`}
                          className="h-14 w-24 object-cover"
                        />
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ) : livePreviewUrl ? (
              <div className="bg-canvas/70 p-3">
                <div
                  className={`mx-auto overflow-hidden rounded-xl border border-border bg-white shadow-2xl transition-all ${viewportWidthClass}`}
                >
                  <iframe
                    key={iframeKey}
                    src={livePreviewUrl}
                    title={`${listing.title} live preview`}
                    className="h-[520px] w-full bg-white"
                  />
                </div>
                <p className="mt-2 text-center text-[11px] text-slate-500">
                  Interactive read-only preview — test the app live before{" "}
                  {isPaid ? `purchasing for ${formatUsd(listing.priceCents)}` : "cloning"}.
                </p>
              </div>
            ) : bootingPreview ? (
              <div className="flex flex-col items-center justify-center px-6 py-20 text-center">
                <Loader2 className="h-9 w-9 animate-spin text-indigo-400" />
                <h3 className="mt-4 text-sm font-semibold text-white">
                  Booting Live Interactive Preview of {listing.title}...
                </h3>
                <p className="mt-1.5 max-w-md text-xs text-slate-400">
                  Spinning up a secure read-only cloud demo sandbox from the
                  verified app bundle (~10–25 seconds on first load).
                </p>
              </div>
            ) : (
              <div className="p-6 sm:p-8">
                {previewError && (
                  <div className="mb-4 rounded-xl border border-amber-500/35 bg-amber-500/10 p-3.5 text-xs text-amber-200">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span>{previewError}</span>
                      <div className="flex items-center gap-2">
                        {listing.hasSnapshot && (
                          <button
                            type="button"
                            onClick={() => void launchLivePreview(listing.id, true)}
                            className="inline-flex items-center gap-1 rounded-lg bg-amber-500/20 px-2.5 py-1 font-semibold text-amber-100 hover:bg-amber-500/30"
                          >
                            <RefreshCw className="h-3 w-3" />
                            Retry Preview
                          </button>
                        )}
                        {(listing.isOwnedByViewer || isAdmin) && (
                          <Link
                            href={`/project/${encodeURIComponent(listing.projectId)}`}
                            className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1 font-semibold text-white hover:bg-indigo-500"
                          >
                            Open in Studio →
                          </Link>
                        )}
                      </div>
                    </div>
                    {previewLogs.length > 0 && (
                      <pre className="mt-3 max-h-44 overflow-auto whitespace-pre-wrap break-words rounded-lg border border-amber-500/25 bg-black/50 p-2.5 font-mono text-[11px] text-amber-100/90">
                        {previewLogs.join("\n")}
                      </pre>
                    )}
                  </div>
                )}
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                  <div className="rounded-xl border border-border bg-surface/60 p-4">
                    <Code2 className="h-5 w-5 text-indigo-400" />
                    <p className="mt-2 text-[11px] text-slate-400">Framework</p>
                    <p className="mt-0.5 text-sm font-semibold text-white">
                      {listing.framework || "Next.js + Tailwind"}
                    </p>
                  </div>
                  <div className="rounded-xl border border-border bg-surface/60 p-4">
                    <FileCode2 className="h-5 w-5 text-sky-400" />
                    <p className="mt-2 text-[11px] text-slate-400">
                      Source Bundle
                    </p>
                    <p className="mt-0.5 text-sm font-semibold text-white">
                      {listing.importedFileCount
                        ? `${listing.importedFileCount} verified files`
                        : listing.hasSnapshot
                          ? "Cloud snapshot ready"
                          : "Ready to clone"}
                    </p>
                  </div>
                  <div className="rounded-xl border border-border bg-surface/60 p-4">
                    <ShieldCheck className="h-5 w-5 text-emerald-400" />
                    <p className="mt-2 text-[11px] text-slate-400">
                      Live Sandbox
                    </p>
                    <p className="mt-0.5 text-sm font-semibold text-white">
                      Read-Only Cloud Demo
                    </p>
                  </div>
                </div>
                {listing.hasSnapshot && (
                  <button
                    type="button"
                    onClick={() => void launchLivePreview(listing.id)}
                    className="mt-5 inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-emerald-500"
                  >
                    <Play className="h-3.5 w-3.5" />
                    Launch Live Interactive App View
                  </button>
                )}
              </div>
            )}
          </section>

          {/* 2. About This App (with Owner/Admin Inline Description Editor) */}
          <section className="rounded-2xl border border-border bg-panel p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-white">
                About {listing.title}
              </h2>
              {(listing.isOwnedByViewer || isAdmin) && !editingDetails && (
                <button
                  type="button"
                  onClick={() => {
                    setTitleDraft(listing.title);
                    setTaglineDraft(listing.tagline);
                    setDescriptionDraft(listing.description);
                    setTagsDraft(listing.tags.join(", "));
                    setEditingDetails(true);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface px-2.5 py-1 text-[11px] font-medium text-slate-300 transition hover:border-indigo-500/50 hover:text-white"
                >
                  <Pencil className="h-3 w-3" />
                  Edit Description
                </button>
              )}
            </div>

            {editingDetails ? (
              <form
                onSubmit={(e) => void handleSaveDetails(e)}
                className="mt-4 space-y-3"
              >
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-slate-400">
                    App Name
                  </label>
                  <input
                    type="text"
                    value={titleDraft}
                    onChange={(e) => setTitleDraft(e.target.value)}
                    maxLength={120}
                    required
                    className="w-full rounded-xl border border-border bg-surface px-3 py-2 text-xs text-white focus:border-indigo-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-[11px] font-medium text-slate-400">
                    Short Tagline (shown on Marketplace cards &amp; hero)
                  </label>
                  <input
                    type="text"
                    value={taglineDraft}
                    onChange={(e) => setTaglineDraft(e.target.value)}
                    maxLength={220}
                    placeholder="One-line pitch for buyers..."
                    className="w-full rounded-xl border border-border bg-surface px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-[11px] font-medium text-slate-400">
                    Full Description
                  </label>
                  <textarea
                    rows={5}
                    value={descriptionDraft}
                    onChange={(e) => setDescriptionDraft(e.target.value)}
                    maxLength={4000}
                    placeholder="Describe features, workflow, what buyers get, and how to use the app..."
                    className="w-full rounded-xl border border-border bg-surface px-3 py-2 text-xs leading-relaxed text-white placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-[11px] font-medium text-slate-400">
                    Tags (comma-separated)
                  </label>
                  <input
                    type="text"
                    value={tagsDraft}
                    onChange={(e) => setTagsDraft(e.target.value)}
                    placeholder="habits, productivity, tracker, nextjs"
                    className="w-full rounded-xl border border-border bg-surface px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none"
                  />
                </div>

                <div className="flex items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    disabled={savingDetails}
                    onClick={() => setEditingDetails(false)}
                    className="rounded-lg border border-border bg-surface px-3 py-1.5 text-xs font-medium text-slate-300 hover:text-white"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={savingDetails}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-50"
                  >
                    {savingDetails && (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    )}
                    {savingDetails ? "Saving..." : "Save Changes"}
                  </button>
                </div>
              </form>
            ) : (
              <>
                <p className="mt-3 whitespace-pre-line text-xs leading-relaxed text-slate-300">
                  {listing.description || listing.tagline}
                </p>

                {listing.tags.length > 0 && (
                  <div className="mt-4 flex flex-wrap gap-1.5">
                    {listing.tags.map((tag) => (
                      <span
                        key={tag}
                        className="rounded-full border border-border bg-surface px-2.5 py-0.5 text-[11px] text-slate-300"
                      >
                        #{tag}
                      </span>
                    ))}
                  </div>
                )}
              </>
            )}
          </section>

          {/* 3. App Health & Verification Diagnostics */}
          <section className="rounded-2xl border border-border bg-panel p-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="flex items-center gap-2 text-sm font-semibold text-white">
                  <HeartPulse className="h-4 w-4 text-emerald-400" />
                  App Health &amp; Integrity Check
                </h2>
                <p className="mt-0.5 text-[11px] text-slate-400">
                  Automated verification of source archive integrity, framework
                  config, security hygiene, and live demo reachability.
                </p>
              </div>

              <div className="flex items-center gap-2">
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold ${healthBadge.className}`}
                >
                  {healthBadge.label}
                  {listing.healthScore > 0 && ` (${listing.healthScore}/100)`}
                </span>
              </div>
            </div>

            {/* Score Progress Bar */}
            {listing.healthScore > 0 && (
              <div className="mt-4">
                <div className="h-2 w-full overflow-hidden rounded-full bg-surface">
                  <div
                    className={`h-full rounded-full transition-all ${
                      listing.healthScore >= 80
                        ? "bg-emerald-500"
                        : listing.healthScore >= 50
                          ? "bg-amber-400"
                          : "bg-rose-500"
                    }`}
                    style={{ width: `${listing.healthScore}%` }}
                  />
                </div>
              </div>
            )}

            {listing.healthReport?.checks &&
            listing.healthReport.checks.length > 0 ? (
              <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {listing.healthReport.checks.map((chk) => (
                  <div
                    key={chk.id}
                    className="flex items-start gap-2.5 rounded-xl border border-border/80 bg-surface/60 p-3"
                  >
                    {chk.status === "pass" ? (
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                    ) : chk.status === "warn" ? (
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
                    ) : (
                      <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
                    )}
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-white">
                        {chk.label}
                      </p>
                      <p className="mt-0.5 text-[11px] text-slate-400">
                        {chk.detail}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="mt-4 rounded-xl border border-dashed border-border bg-surface/40 p-4 text-xs text-slate-400">
                No automated health diagnostics recorded yet.
                {(isAdmin || listing.isOwnedByViewer) && (
                  <button
                    type="button"
                    disabled={checkingHealth}
                    onClick={() => void handleRunHealthCheck()}
                    className="ml-2 font-semibold text-emerald-400 underline hover:text-emerald-300"
                  >
                    Run Health Check now
                  </button>
                )}
              </div>
            )}

            <div className="mt-4 flex flex-wrap items-center gap-4 text-[11px] text-slate-500">
              {listing.healthReport?.snapshotBytes ? (
                <span>
                  Archive size: {formatBytes(listing.healthReport.snapshotBytes)}
                </span>
              ) : null}
              {listing.healthReport?.demoLatencyMs ? (
                <span>
                  Demo latency: {listing.healthReport.demoLatencyMs}ms
                </span>
              ) : null}
              {listing.lastHealthCheckAt && (
                <span className="inline-flex items-center gap-1">
                  <Clock className="h-3 w-3" />
                  Last verified{" "}
                  {new Date(listing.lastHealthCheckAt).toLocaleString()}
                </span>
              )}
            </div>
          </section>

          {/* 4. Star Ratings, Reviews & Comments */}
          <section
            id="reviews"
            className="rounded-2xl border border-border bg-panel p-6"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="flex items-center gap-2 text-base font-semibold text-white">
                  <Star className="h-4 w-4 fill-amber-400 text-amber-400" />
                  Ratings, Reviews &amp; Comments
                </h2>
                <p className="mt-0.5 text-xs text-slate-400">
                  Rate this app, share your experience, or ask questions below.
                </p>
              </div>

              <div className="inline-flex rounded-xl border border-border bg-surface p-1 text-[11px]">
                {(
                  [
                    {
                      id: "all",
                      label: `All (${listing.reviews.length})`,
                    },
                    {
                      id: "reviews",
                      label: `Reviews (${listing.ratingsCount})`,
                    },
                    {
                      id: "comments",
                      label: `Comments (${listing.commentsCount})`,
                    },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setFeedFilter(tab.id)}
                    className={`rounded-lg px-2.5 py-1 font-medium transition ${
                      feedFilter === tab.id
                        ? "bg-accent text-white"
                        : "text-slate-400 hover:text-white"
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Rating Summary & Histogram */}
            <div className="mt-5 grid grid-cols-1 gap-5 rounded-xl border border-border bg-surface/60 p-4 sm:grid-cols-3">
              <div className="flex flex-col items-center justify-center border-b border-border pb-4 text-center sm:border-b-0 sm:border-r sm:pb-0 sm:pr-4">
                <p className="text-3xl font-bold text-white">
                  {listing.averageRating !== null
                    ? listing.averageRating.toFixed(1)
                    : "—"}
                </p>
                <div className="mt-1">
                  <StarRow rating={listing.averageRating ?? 0} size="md" />
                </div>
                <p className="mt-1.5 text-[11px] text-slate-400">
                  {listing.ratingsCount}{" "}
                  {listing.ratingsCount === 1 ? "rating" : "ratings"} ·{" "}
                  {listing.commentsCount}{" "}
                  {listing.commentsCount === 1 ? "comment" : "comments"}
                </p>
              </div>

              <div className="space-y-1.5 sm:col-span-2">
                {([5, 4, 3, 2, 1] as const).map((star) => {
                  const count = listing.ratingDistribution[star] ?? 0;
                  const pct =
                    listing.ratingsCount > 0
                      ? Math.round((count / listing.ratingsCount) * 100)
                      : 0;
                  return (
                    <div
                      key={star}
                      className="flex items-center gap-2 text-[11px]"
                    >
                      <span className="w-10 shrink-0 text-right font-medium text-slate-300">
                        {star} ★
                      </span>
                      <div className="h-2 flex-1 overflow-hidden rounded-full bg-panel">
                        <div
                          className="h-full rounded-full bg-amber-400 transition-all"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      <span className="w-8 shrink-0 text-slate-400">
                        {count}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>

            {!listing.reviewsMigrationReady && (
              <div className="mt-4 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200">
                Run{" "}
                <code className="rounded bg-black/30 px-1.5 py-0.5">
                  supabase/migrations/007_marketplace_health_reviews.sql
                </code>{" "}
                in Supabase SQL Editor to activate persistent stars, reviews,
                comments, views, and saved health diagnostics.
              </div>
            )}

            {/* Review & Comment Composer */}
            <form
              onSubmit={(e) => void handleSubmitReview(e)}
              className="mt-5 rounded-xl border border-border bg-surface/50 p-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex rounded-lg border border-border bg-panel p-0.5 text-xs">
                  <button
                    type="button"
                    onClick={() => {
                      setComposerMode("review");
                      if (listing.viewerExistingStarReview) {
                        setSelectedStars(
                          listing.viewerExistingStarReview.rating ?? 5
                        );
                        setReviewTitle(listing.viewerExistingStarReview.title);
                        setReviewBody(listing.viewerExistingStarReview.body);
                      }
                    }}
                    className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1 font-medium transition ${
                      composerMode === "review"
                        ? "bg-amber-500/20 text-amber-200"
                        : "text-slate-400 hover:text-white"
                    }`}
                  >
                    <Star className="h-3.5 w-3.5" />
                    {listing.viewerExistingStarReview
                      ? "Update Star Review"
                      : "Rate & Review"}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setComposerMode("comment");
                      setReviewBody("");
                    }}
                    className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1 font-medium transition ${
                      composerMode === "comment"
                        ? "bg-indigo-500/20 text-indigo-200"
                        : "text-slate-400 hover:text-white"
                    }`}
                  >
                    <MessageSquare className="h-3.5 w-3.5" />
                    Post Comment
                  </button>
                </div>

                {!authenticated && (
                  <Link
                    href={`/login?next=/marketplace/${encodeURIComponent(
                      listing.id
                    )}`}
                    className="text-[11px] font-medium text-indigo-300 hover:text-indigo-200"
                  >
                    Sign in to post →
                  </Link>
                )}
              </div>

              {composerMode === "review" && (
                <div className="mt-4 space-y-3">
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-slate-400">Your rating:</span>
                    <div className="inline-flex items-center gap-1">
                      {[1, 2, 3, 4, 5].map((n) => {
                        const active = n <= (hoverStars || selectedStars);
                        return (
                          <button
                            key={n}
                            type="button"
                            onMouseEnter={() => setHoverStars(n)}
                            onMouseLeave={() => setHoverStars(0)}
                            onClick={() => setSelectedStars(n)}
                            className="p-0.5 transition hover:scale-110"
                            aria-label={`Rate ${n} stars`}
                          >
                            <Star
                              className={`h-5 w-5 ${
                                active
                                  ? "fill-amber-400 text-amber-400"
                                  : "text-slate-600"
                              }`}
                            />
                          </button>
                        );
                      })}
                    </div>
                    <span className="text-xs font-medium text-amber-300">
                      {STAR_LABELS[hoverStars || selectedStars]}
                    </span>
                  </div>

                  <input
                    type="text"
                    value={reviewTitle}
                    onChange={(e) => setReviewTitle(e.target.value)}
                    placeholder="Headline (optional) — e.g. Clean architecture and fast setup!"
                    maxLength={120}
                    className="w-full rounded-xl border border-border bg-panel px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none"
                  />
                </div>
              )}

              <textarea
                rows={3}
                value={reviewBody}
                onChange={(e) => setReviewBody(e.target.value)}
                placeholder={
                  composerMode === "review"
                    ? "Share what you liked, how the code runs, or suggestions..."
                    : "Ask a question about this app or leave a public comment..."
                }
                maxLength={2000}
                className="mt-3 w-full rounded-xl border border-border bg-panel px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none"
              />

              {reviewFeedback && (
                <p
                  className={`mt-2 text-xs ${
                    reviewFeedback.kind === "ok"
                      ? "text-emerald-300"
                      : "text-rose-300"
                  }`}
                >
                  {reviewFeedback.text}
                </p>
              )}

              <div className="mt-3 flex items-center justify-end">
                <button
                  type="submit"
                  disabled={submittingReview || !listing.reviewsMigrationReady}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-accent px-4 py-2 text-xs font-semibold text-white transition hover:bg-indigo-500 disabled:opacity-50"
                >
                  {submittingReview ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Send className="h-3.5 w-3.5" />
                  )}
                  {composerMode === "review"
                    ? listing.viewerExistingStarReview
                      ? "Update Review"
                      : "Submit Review"
                    : "Post Comment"}
                </button>
              </div>
            </form>

            {/* Reviews & Comments List */}
            <div className="mt-5 space-y-3">
              {filteredFeed.length === 0 ? (
                <div className="rounded-xl border border-dashed border-border bg-surface/40 p-8 text-center text-xs text-slate-500">
                  No {feedFilter === "all" ? "reviews or comments" : feedFilter}{" "}
                  yet. Be the first to share feedback!
                </div>
              ) : (
                filteredFeed.map((rev) => (
                  <div
                    key={rev.id}
                    className="rounded-xl border border-border bg-surface/50 p-4"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2.5">
                        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-indigo-500/20 text-xs font-bold uppercase text-indigo-200">
                          {rev.authorHandle.slice(0, 2)}
                        </div>
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-xs font-semibold text-white">
                              @{rev.authorHandle}
                            </span>
                            {rev.isVerifiedBuyer && (
                              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-medium text-emerald-300">
                                <CheckCircle2 className="h-2.5 w-2.5" />
                                Verified User
                              </span>
                            )}
                            {rev.rating !== null ? (
                              <StarRow rating={rev.rating} size="xs" />
                            ) : (
                              <span className="rounded-full bg-slate-700/70 px-2 py-0.5 text-[10px] text-slate-300">
                                Comment
                              </span>
                            )}
                          </div>
                          <p className="text-[10px] text-slate-500">
                            {new Date(rev.createdAt).toLocaleDateString()}
                          </p>
                        </div>
                      </div>

                      {rev.canDelete && (
                        <button
                          type="button"
                          disabled={deletingReviewId === rev.id}
                          onClick={() => void handleDeleteReview(rev)}
                          className="rounded-lg p-1.5 text-slate-500 transition hover:bg-rose-500/15 hover:text-rose-300"
                          title="Delete"
                        >
                          {deletingReviewId === rev.id ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Trash2 className="h-3.5 w-3.5" />
                          )}
                        </button>
                      )}
                    </div>

                    {rev.title && (
                      <h3 className="mt-2.5 text-xs font-semibold text-white">
                        {rev.title}
                      </h3>
                    )}
                    <p className="mt-1.5 whitespace-pre-line text-xs leading-relaxed text-slate-300">
                      {rev.body}
                    </p>
                  </div>
                ))
              )}
            </div>
          </section>
        </div>

        {/* RIGHT STICKY SIDEBAR: Purchase/Clone Card + Metadata */}
        <aside className="space-y-4">
          <div className="sticky top-20 space-y-4">
            <div className="rounded-2xl border border-border bg-panel p-5 shadow-xl shadow-black/20">
              <div className="flex items-baseline justify-between">
                <span className="text-xs text-slate-400">License</span>
                <span className="text-2xl font-bold text-white">
                  {isPaid ? formatUsd(listing.priceCents) : "Free"}
                </span>
              </div>
              <p className="mt-1 text-[11px] text-slate-400">
                {isPaid
                  ? "One-time purchase • instant private clone + full source code"
                  : "Free clone into your AppForge Studio workspace"}
              </p>

              <button
                type="button"
                disabled={buying}
                onClick={() => void handleBuyOrOpen()}
                className={`mt-4 inline-flex w-full items-center justify-center gap-2 rounded-xl px-4 py-3 text-sm font-semibold text-white transition disabled:opacity-50 ${
                  alreadyPurchased
                    ? "bg-indigo-600 hover:bg-indigo-500"
                    : isPaid
                      ? "bg-emerald-600 hover:bg-emerald-500"
                      : "bg-accent hover:bg-indigo-500"
                }`}
              >
                {buying ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : alreadyPurchased ? (
                  <PackageCheck className="h-4 w-4" />
                ) : isPaid ? (
                  <Lock className="h-4 w-4" />
                ) : (
                  <GitFork className="h-4 w-4" />
                )}
                {buying
                  ? "Preparing Checkout..."
                  : alreadyPurchased
                    ? "Open My Purchased Copy"
                    : isPaid
                      ? `Pay ${formatUsd(listing.priceCents)} to Unlock & Clone`
                      : "Clone Free into Studio"}
              </button>

              {isPaid && !alreadyPurchased && (
                <p className="mt-2 flex items-center justify-center gap-1.5 text-center text-[11px] text-amber-300/90">
                  <Lock className="h-3 w-3 shrink-0" />
                  Payment required — source code &amp; cloning are locked until paid.
                </p>
              )}

              {(listing.isOwnedByViewer || isAdmin) && (
                <div className="mt-3 border-t border-border/70 pt-3 text-center">
                  <Link
                    href={`/project/${encodeURIComponent(listing.projectId)}`}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-indigo-300 hover:text-indigo-200"
                  >
                    <Store className="h-3 w-3" />
                    Admin Only: Edit Source in Studio →
                  </Link>
                </div>
              )}

              <ul className="mt-5 space-y-2.5 border-t border-border pt-4 text-xs text-slate-300">
                {[
                  "Complete source code cloned to your private workspace",
                  "Edit & customize visually with Auto (RouteLLM)",
                  "Instant live E2B cloud sandbox & SQLite DB",
                  "1-click deploy to Vercel or export full ZIP",
                ].map((perk) => (
                  <li key={perk} className="flex items-start gap-2">
                    <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0 text-indigo-400" />
                    <span>{perk}</span>
                  </li>
                ))}
              </ul>
            </div>

            {/* Technical Specs Box */}
            <div className="rounded-2xl border border-border bg-panel p-5 text-xs">
              <h3 className="font-semibold text-white">App Details</h3>
              <dl className="mt-3 space-y-2.5 text-[11px]">
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-500">Category</dt>
                  <dd className="font-medium text-slate-200">{preset.label}</dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-500">Stack</dt>
                  <dd className="font-medium text-slate-200">
                    {listing.framework || "Next.js + Tailwind"}
                  </dd>
                </div>
                {listing.importedFileCount ? (
                  <div className="flex justify-between gap-2">
                    <dt className="text-slate-500">Files Included</dt>
                    <dd className="font-medium text-slate-200">
                      {listing.importedFileCount} files
                    </dd>
                  </div>
                ) : null}
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-500">Snapshot Status</dt>
                  <dd className="font-medium text-emerald-300">
                    {listing.hasSnapshot ? "Cloud Verified" : "Pending"}
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-500">Updated</dt>
                  <dd className="font-medium text-slate-200">
                    {new Date(listing.updatedAt).toLocaleDateString()}
                  </dd>
                </div>
                {listing.supportEmail && (
                  <div className="flex justify-between gap-2 border-t border-border pt-2.5">
                    <dt className="inline-flex items-center gap-1 text-slate-500">
                      <Mail className="h-3 w-3" />
                      Support
                    </dt>
                    <dd className="truncate font-medium text-indigo-300">
                      <a href={`mailto:${listing.supportEmail}`}>
                        {listing.supportEmail}
                      </a>
                    </dd>
                  </div>
                )}
              </dl>
            </div>
          </div>
        </aside>
      </div>
    </main>
  );
}
