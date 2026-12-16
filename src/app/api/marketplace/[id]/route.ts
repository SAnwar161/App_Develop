import { NextResponse } from "next/server";
import { getAdminAccess } from "@/lib/admin/auth";
import { VALID_APP_TYPES, type AppBuildType } from "@/lib/app-types";
import { UUID_REGEX } from "@/lib/auth/api-guard";
import type { AppHealthReport, AppHealthStatus } from "@/lib/marketplace/health";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export interface MarketplaceReviewDTO {
  id: string;
  listingId: string;
  userId: string;
  authorHandle: string;
  rating: number | null;
  title: string;
  body: string;
  isVerifiedBuyer: boolean;
  isOwn: boolean;
  canDelete: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface MarketplaceDetailDTO {
  id: string;
  projectId: string;
  sellerId: string;
  sellerHandle: string;
  title: string;
  tagline: string;
  description: string;
  appType: AppBuildType;
  listingType: "free" | "one_time";
  priceCents: number;
  previewUrl: string | null;
  supportEmail: string | null;
  tags: string[];
  salesCount: number;
  viewsCount: number;
  status: string;
  createdAt: string;
  updatedAt: string;
  isOwnedByViewer: boolean;
  purchasedClonedProjectId: string | null;
  hasSnapshot: boolean;
  importedFromComputer: boolean;
  importedFileCount: number | null;
  framework: string | null;
  healthStatus: AppHealthStatus;
  healthScore: number;
  healthReport: AppHealthReport | null;
  lastHealthCheckAt: string | null;
  averageRating: number | null;
  ratingsCount: number;
  commentsCount: number;
  ratingDistribution: Record<1 | 2 | 3 | 4 | 5, number>;
  reviews: MarketplaceReviewDTO[];
  viewerExistingStarReview: MarketplaceReviewDTO | null;
  reviewsMigrationReady: boolean;
}

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  if (!UUID_REGEX.test(id)) {
    return NextResponse.json({ error: "Invalid listing ID." }, { status: 400 });
  }

  const admin = createAdminSupabaseClient();
  if (!admin) {
    return NextResponse.json(
      { error: "Supabase service client not configured." },
      { status: 500 }
    );
  }

  let viewerId: string | null = null;
  let viewerIsAdmin = false;
  const supabase = await createServerSupabaseClient();
  if (supabase) {
    const [{ data: authData }, adminAccess] = await Promise.all([
      supabase.auth.getUser(),
      getAdminAccess(),
    ]);
    viewerId = authData.user?.id ?? null;
    viewerIsAdmin = adminAccess.isAdmin;
  }

  // Try selecting extended migration-007 columns first, falling back cleanly if not migrated yet
  let hasExtendedCols = true;
  let listingRow: Record<string, unknown> | null = null;

  const extRes = await admin
    .from("marketplace_listings")
    .select(
      "id, project_id, seller_id, title, tagline, description, app_type, listing_type, price_cents, preview_url, support_email, tags, sales_count, views_count, health_status, health_score, health_report_json, last_health_check_at, status, created_at, updated_at"
    )
    .eq("id", id)
    .single();

  if (extRes.error) {
    hasExtendedCols = false;
    const baseRes = await admin
      .from("marketplace_listings")
      .select(
        "id, project_id, seller_id, title, tagline, description, app_type, listing_type, price_cents, preview_url, support_email, tags, sales_count, status, created_at, updated_at"
      )
      .eq("id", id)
      .single();
    if (baseRes.error || !baseRes.data) {
      return NextResponse.json({ error: "Listing not found." }, { status: 404 });
    }
    listingRow = baseRes.data as Record<string, unknown>;
  } else {
    listingRow = extRes.data as Record<string, unknown>;
  }

  const sellerId = String(listingRow.seller_id || "");
  const status = String(listingRow.status || "published");
  if (status !== "published" && !viewerIsAdmin && viewerId !== sellerId) {
    return NextResponse.json({ error: "Listing not found." }, { status: 404 });
  }

  // Optional view counter increment
  const { searchParams } = new URL(request.url);
  const trackView = searchParams.get("trackView") === "1";
  let viewsCount =
    typeof listingRow.views_count === "number" ? listingRow.views_count : 0;

  if (trackView && hasExtendedCols && status === "published") {
    const { data: rpcViews, error: rpcErr } = await admin.rpc(
      "increment_listing_views",
      { p_listing_id: id }
    );
    if (!rpcErr && typeof rpcViews === "number") {
      viewsCount = rpcViews;
    } else {
      viewsCount += 1;
      await admin
        .from("marketplace_listings")
        .update({ views_count: viewsCount })
        .eq("id", id);
    }
  }

  const projectId = String(listingRow.project_id || "");

  const [
    { data: sellerProfile },
    { data: projectRow },
    purchaseRes,
    reviewsRes,
  ] = await Promise.all([
    admin.from("profiles").select("email").eq("id", sellerId).single(),
    admin
      .from("projects")
      .select("id, snapshot_key, deploy_url, preview_url, spec_json")
      .eq("id", projectId)
      .single(),
    viewerId
      ? admin
          .from("marketplace_purchases")
          .select("cloned_project_id")
          .eq("listing_id", id)
          .eq("buyer_id", viewerId)
          .eq("status", "paid")
          .maybeSingle()
      : Promise.resolve({ data: null }),
    admin
      .from("marketplace_reviews")
      .select(
        "id, listing_id, user_id, rating, title, body, is_verified_buyer, created_at, updated_at"
      )
      .eq("listing_id", id)
      .order("created_at", { ascending: false })
      .limit(100),
  ]);

  const sellerHandle =
    typeof sellerProfile?.email === "string" && sellerProfile.email.includes("@")
      ? sellerProfile.email.split("@")[0]
      : "Creator";

  const reviewsMigrationReady = !reviewsRes.error;
  const rawReviews = !reviewsRes.error && Array.isArray(reviewsRes.data)
    ? reviewsRes.data
    : [];

  const authorIds = Array.from(
    new Set(rawReviews.map((r) => r.user_id).filter(Boolean))
  );
  const authorHandles = new Map<string, string>();
  if (authorIds.length > 0) {
    const { data: profiles } = await admin
      .from("profiles")
      .select("id, email")
      .in("id", authorIds);
    for (const p of profiles ?? []) {
      const handle =
        typeof p.email === "string" && p.email.includes("@")
          ? p.email.split("@")[0]
          : "Member";
      authorHandles.set(p.id, handle);
    }
  }

  const distribution: Record<1 | 2 | 3 | 4 | 5, number> = {
    1: 0,
    2: 0,
    3: 0,
    4: 0,
    5: 0,
  };
  let ratingSum = 0;
  let ratingsCount = 0;
  let commentsCount = 0;

  const reviews: MarketplaceReviewDTO[] = rawReviews.map((r) => {
    const ratingNum =
      typeof r.rating === "number" && r.rating >= 1 && r.rating <= 5
        ? (r.rating as 1 | 2 | 3 | 4 | 5)
        : null;
    if (ratingNum !== null) {
      distribution[ratingNum] += 1;
      ratingSum += ratingNum;
      ratingsCount += 1;
    } else {
      commentsCount += 1;
    }
    const isOwn = Boolean(viewerId && r.user_id === viewerId);
    return {
      id: r.id,
      listingId: r.listing_id,
      userId: r.user_id,
      authorHandle: authorHandles.get(r.user_id) || "Member",
      rating: ratingNum,
      title: r.title ?? "",
      body: r.body,
      isVerifiedBuyer: Boolean(r.is_verified_buyer),
      isOwn,
      canDelete: isOwn || viewerIsAdmin,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    };
  });

  const viewerExistingStarReview =
    reviews.find((r) => r.isOwn && r.rating !== null) ?? null;

  const specJson = (projectRow?.spec_json as Record<string, unknown> | null) ?? {};
  const rawAppType = String(listingRow.app_type || "web-app");
  const appType: AppBuildType = VALID_APP_TYPES.includes(
    rawAppType as AppBuildType
  )
    ? (rawAppType as AppBuildType)
    : "web-app";

  const healthReport =
    (listingRow.health_report_json as AppHealthReport | null) ?? null;
  const rawHealthStatus = String(listingRow.health_status || "unknown");
  const healthStatus: AppHealthStatus =
    rawHealthStatus === "healthy" ||
    rawHealthStatus === "degraded" ||
    rawHealthStatus === "unhealthy"
      ? rawHealthStatus
      : "unknown";

  const detail: MarketplaceDetailDTO = {
    id: String(listingRow.id),
    projectId,
    sellerId,
    sellerHandle,
    title: String(listingRow.title || "Untitled App"),
    tagline: String(listingRow.tagline || ""),
    description: String(listingRow.description || ""),
    appType,
    listingType: listingRow.listing_type === "free" ? "free" : "one_time",
    priceCents: Number(listingRow.price_cents ?? 0),
    previewUrl:
      (typeof listingRow.preview_url === "string" && listingRow.preview_url) ||
      projectRow?.deploy_url ||
      null,
    supportEmail:
      typeof listingRow.support_email === "string"
        ? listingRow.support_email
        : null,
    tags: Array.isArray(listingRow.tags)
      ? listingRow.tags.filter((t): t is string => typeof t === "string")
      : [],
    salesCount: Number(listingRow.sales_count ?? 0),
    viewsCount,
    status,
    createdAt: String(listingRow.created_at || ""),
    updatedAt: String(listingRow.updated_at || ""),
    isOwnedByViewer: Boolean(viewerId && sellerId === viewerId),
    purchasedClonedProjectId:
      purchaseRes.data?.cloned_project_id ?? null,
    hasSnapshot: Boolean(projectRow?.snapshot_key),
    importedFromComputer: Boolean(specJson.importedFromComputer),
    importedFileCount:
      typeof specJson.importedFileCount === "number"
        ? specJson.importedFileCount
        : healthReport?.fileCount ?? null,
    framework:
      (typeof specJson.framework === "string" && specJson.framework) ||
      healthReport?.framework ||
      "Next.js + Tailwind CSS",
    healthStatus,
    healthScore: Number(listingRow.health_score ?? 0),
    healthReport,
    lastHealthCheckAt:
      typeof listingRow.last_health_check_at === "string"
        ? listingRow.last_health_check_at
        : null,
    averageRating:
      ratingsCount > 0 ? Math.round((ratingSum / ratingsCount) * 10) / 10 : null,
    ratingsCount,
    commentsCount,
    ratingDistribution: distribution,
    reviews,
    viewerExistingStarReview,
    reviewsMigrationReady,
  };

  return NextResponse.json(
    {
      ok: true,
      authenticated: Boolean(viewerId),
      isAdmin: viewerIsAdmin,
      listing: detail,
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}
