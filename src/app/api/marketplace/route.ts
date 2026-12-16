import { NextResponse } from "next/server";
import { getAdminAccess } from "@/lib/admin/auth";
import { VALID_APP_TYPES, type AppBuildType } from "@/lib/app-types";
import {
  isStripeConfigured,
  syncSellerConnectStatus,
} from "@/lib/marketplace/stripe-connect";
import type { AppHealthStatus } from "@/lib/marketplace/health";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export interface MarketplaceListingDTO {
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
  coverImage: string | null;
  supportEmail: string | null;
  tags: string[];
  salesCount: number;
  viewsCount: number;
  healthStatus: AppHealthStatus;
  healthScore: number;
  lastHealthCheckAt: string | null;
  averageRating: number | null;
  ratingsCount: number;
  commentsCount: number;
  status: string;
  updatedAt: string;
  isOwnedByViewer: boolean;
  purchasedClonedProjectId: string | null;
}

export interface MarketplacePurchaseDTO {
  id: string;
  listingId: string;
  projectId: string;
  title: string;
  tagline: string;
  appType: AppBuildType;
  previewUrl: string | null;
  amountCents: number;
  clonedProjectId: string | null;
  createdAt: string;
}

export async function GET(request: Request) {
  const admin = createAdminSupabaseClient();
  const stripeConfigured = isStripeConfigured();

  if (!admin) {
    return NextResponse.json({
      migrationReady: false,
      stripeConfigured,
      listings: [],
      purchases: [],
      seller: null,
    });
  }

  // Optional signed-in viewer context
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

  const { searchParams } = new URL(request.url);
  const syncConnect = searchParams.get("syncConnect") === "1";

  // Check if migration 005 (+ optional 007 health/views columns) has been applied cleanly
  let listingRows: Array<Record<string, unknown>> = [];
  const extListingsRes = await admin
    .from("marketplace_listings")
    .select(
      "id, project_id, seller_id, title, tagline, description, app_type, listing_type, price_cents, preview_url, support_email, tags, sales_count, views_count, health_status, health_score, last_health_check_at, status, updated_at"
    )
    .eq("status", "published")
    .order("sales_count", { ascending: false })
    .order("updated_at", { ascending: false })
    .limit(100);

  if (extListingsRes.error) {
    const baseListingsRes = await admin
      .from("marketplace_listings")
      .select(
        "id, project_id, seller_id, title, tagline, description, app_type, listing_type, price_cents, preview_url, support_email, tags, sales_count, status, updated_at"
      )
      .eq("status", "published")
      .order("sales_count", { ascending: false })
      .order("updated_at", { ascending: false })
      .limit(100);

    if (baseListingsRes.error) {
      return NextResponse.json({
        migrationReady: false,
        stripeConfigured,
        listings: [],
        purchases: [],
        seller: null,
      });
    }
    listingRows = (baseListingsRes.data ?? []) as Array<Record<string, unknown>>;
  } else {
    listingRows = (extListingsRes.data ?? []) as Array<Record<string, unknown>>;
  }

  // Aggregate ratings & comment counts across published listings (gracefully skipped before migration 007)
  const reviewStatsByListing = new Map<
    string,
    { ratingSum: number; ratingsCount: number; commentsCount: number }
  >();
  const listingIds = listingRows.map((r) => String(r.id)).filter(Boolean);
  if (listingIds.length > 0) {
    const { data: reviewAggRows, error: revAggErr } = await admin
      .from("marketplace_reviews")
      .select("listing_id, rating")
      .in("listing_id", listingIds);

    if (!revAggErr && Array.isArray(reviewAggRows)) {
      for (const rev of reviewAggRows) {
        const lid = String(rev.listing_id);
        const cur = reviewStatsByListing.get(lid) ?? {
          ratingSum: 0,
          ratingsCount: 0,
          commentsCount: 0,
        };
        if (typeof rev.rating === "number" && rev.rating >= 1 && rev.rating <= 5) {
          cur.ratingSum += rev.rating;
          cur.ratingsCount += 1;
        } else {
          cur.commentsCount += 1;
        }
        reviewStatsByListing.set(lid, cur);
      }
    }
  }

  const normalizeHealth = (raw: unknown): AppHealthStatus =>
    raw === "healthy" || raw === "degraded" || raw === "unhealthy"
      ? raw
      : "unknown";

  const sellerIds = Array.from(
    new Set(listingRows.map((r) => String(r.seller_id || "")).filter(Boolean))
  );

  // Fetch optional cover screenshot from each project's spec_json
  const projectIds = Array.from(
    new Set(listingRows.map((r) => String(r.project_id || "")).filter(Boolean))
  );
  const coverImageByProject = new Map<string, string>();
  if (projectIds.length > 0) {
    const { data: projSpecs } = await admin
      .from("projects")
      .select("id, spec_json")
      .in("id", projectIds);
    for (const p of projSpecs ?? []) {
      const spec = p.spec_json as { marketplaceScreenshots?: unknown } | null;
      if (
        Array.isArray(spec?.marketplaceScreenshots) &&
        typeof spec.marketplaceScreenshots[0] === "string"
      ) {
        coverImageByProject.set(p.id, spec.marketplaceScreenshots[0]);
      }
    }
  }
  const sellerHandles = new Map<string, string>();
  if (sellerIds.length > 0) {
    const { data: sellerProfiles } = await admin
      .from("profiles")
      .select("id, email")
      .in("id", sellerIds);
    for (const sp of sellerProfiles ?? []) {
      const handle =
        typeof sp.email === "string" && sp.email.includes("@")
          ? sp.email.split("@")[0]
          : "Creator";
      sellerHandles.set(sp.id, handle);
    }
  }

  // Load viewer's purchases & seller dashboard data if authenticated
  const purchasedByListing = new Map<string, string | null>();
  const purchases: MarketplacePurchaseDTO[] = [];
  let seller: {
    authenticated: boolean;
    connectAccountId: string | null;
    connectOnboarded: boolean;
    totalSales: number;
    grossRevenueCents: number;
    netEarningsCents: number;
    myListings: MarketplaceListingDTO[];
  } | null = null;

  if (viewerId) {
    const [
      { data: buyerRows },
      { data: sellerSalesRows },
      { data: myListingRows },
      { data: profileRow },
    ] = await Promise.all([
      admin
        .from("marketplace_purchases")
        .select(
          "id, listing_id, project_id, amount_cents, cloned_project_id, created_at, marketplace_listings(title, tagline, app_type, preview_url)"
        )
        .eq("buyer_id", viewerId)
        .eq("status", "paid")
        .order("created_at", { ascending: false }),
      admin
        .from("marketplace_purchases")
        .select("amount_cents, seller_payout_cents")
        .eq("seller_id", viewerId)
        .eq("status", "paid"),
      admin
        .from("marketplace_listings")
        .select(
          "id, project_id, seller_id, title, tagline, description, app_type, listing_type, price_cents, preview_url, support_email, tags, sales_count, status, updated_at"
        )
        .eq("seller_id", viewerId)
        .order("updated_at", { ascending: false }),
      admin
        .from("profiles")
        .select("stripe_connect_account_id, stripe_connect_onboarded, email")
        .eq("id", viewerId)
        .single(),
    ]);

    for (const p of buyerRows ?? []) {
      purchasedByListing.set(p.listing_id, p.cloned_project_id ?? null);
      const rel = Array.isArray(p.marketplace_listings)
        ? p.marketplace_listings[0]
        : (p.marketplace_listings as {
            title?: string;
            tagline?: string;
            app_type?: string;
            preview_url?: string | null;
          } | null);
      const rawType = rel?.app_type || "web-app";
      const appType: AppBuildType = VALID_APP_TYPES.includes(
        rawType as AppBuildType
      )
        ? (rawType as AppBuildType)
        : "web-app";

      purchases.push({
        id: p.id,
        listingId: p.listing_id,
        projectId: p.project_id,
        title: rel?.title || "Purchased App",
        tagline: rel?.tagline || "",
        appType,
        previewUrl: rel?.preview_url ?? null,
        amountCents: p.amount_cents,
        clonedProjectId: p.cloned_project_id ?? null,
        createdAt: p.created_at,
      });
    }

    let connectAccountId = profileRow?.stripe_connect_account_id ?? null;
    let connectOnboarded = Boolean(profileRow?.stripe_connect_onboarded);

    if (syncConnect && connectAccountId && stripeConfigured) {
      try {
        const synced = await syncSellerConnectStatus({
          userId: viewerId,
          accountId: connectAccountId,
        });
        connectOnboarded = synced.onboarded;
      } catch {
        // Non-fatal
      }
    }

    const grossRevenueCents = (sellerSalesRows ?? []).reduce(
      (sum, r) => sum + (r.amount_cents ?? 0),
      0
    );
    const netEarningsCents = (sellerSalesRows ?? []).reduce(
      (sum, r) => sum + (r.seller_payout_cents ?? 0),
      0
    );

    const viewerHandle =
      typeof profileRow?.email === "string" && profileRow.email.includes("@")
        ? profileRow.email.split("@")[0]
        : "You";

    if (viewerIsAdmin) {
      seller = {
        authenticated: true,
        connectAccountId,
        connectOnboarded,
        totalSales: (sellerSalesRows ?? []).length,
        grossRevenueCents,
        netEarningsCents,
        myListings: (myListingRows ?? []).map((row) => {
          const st = reviewStatsByListing.get(row.id);
          return {
            id: row.id,
            projectId: row.project_id,
            sellerId: row.seller_id,
            sellerHandle: viewerHandle,
            title: row.title,
            tagline: row.tagline ?? "",
            description: row.description ?? "",
            appType: VALID_APP_TYPES.includes(row.app_type as AppBuildType)
              ? (row.app_type as AppBuildType)
              : "web-app",
            listingType: row.listing_type === "free" ? "free" : "one_time",
            priceCents: row.price_cents ?? 0,
            previewUrl: row.preview_url ?? null,
            coverImage: coverImageByProject.get(row.project_id) ?? null,
            supportEmail: row.support_email ?? null,
            tags: Array.isArray(row.tags) ? row.tags : [],
            salesCount: row.sales_count ?? 0,
            viewsCount: 0,
            healthStatus: "unknown" as AppHealthStatus,
            healthScore: 0,
            lastHealthCheckAt: null,
            averageRating:
              st && st.ratingsCount > 0
                ? Math.round((st.ratingSum / st.ratingsCount) * 10) / 10
                : null,
            ratingsCount: st?.ratingsCount ?? 0,
            commentsCount: st?.commentsCount ?? 0,
            status: row.status,
            updatedAt: row.updated_at,
            isOwnedByViewer: true,
            purchasedClonedProjectId: null,
          };
        }),
      };
    }
  }

  const listings: MarketplaceListingDTO[] = listingRows.map((row) => {
    const id = String(row.id);
    const sellerId = String(row.seller_id || "");
    const st = reviewStatsByListing.get(id);
    const rawAppType = String(row.app_type || "web-app");
    return {
      id,
      projectId: String(row.project_id || ""),
      sellerId,
      sellerHandle: sellerHandles.get(sellerId) || "Creator",
      title: String(row.title || "Untitled App"),
      tagline: String(row.tagline || ""),
      description: String(row.description || ""),
      appType: VALID_APP_TYPES.includes(rawAppType as AppBuildType)
        ? (rawAppType as AppBuildType)
        : "web-app",
      listingType: row.listing_type === "free" ? "free" : "one_time",
      priceCents: Number(row.price_cents ?? 0),
      previewUrl:
        typeof row.preview_url === "string" ? row.preview_url : null,
      coverImage: coverImageByProject.get(String(row.project_id || "")) ?? null,
      supportEmail:
        typeof row.support_email === "string" ? row.support_email : null,
      tags: Array.isArray(row.tags)
        ? row.tags.filter((t): t is string => typeof t === "string")
        : [],
      salesCount: Number(row.sales_count ?? 0),
      viewsCount: Number(row.views_count ?? 0),
      healthStatus: normalizeHealth(row.health_status),
      healthScore: Number(row.health_score ?? 0),
      lastHealthCheckAt:
        typeof row.last_health_check_at === "string"
          ? row.last_health_check_at
          : null,
      averageRating:
        st && st.ratingsCount > 0
          ? Math.round((st.ratingSum / st.ratingsCount) * 10) / 10
          : null,
      ratingsCount: st?.ratingsCount ?? 0,
      commentsCount: st?.commentsCount ?? 0,
      status: String(row.status || "published"),
      updatedAt: String(row.updated_at || ""),
      isOwnedByViewer: Boolean(viewerId && sellerId === viewerId),
      purchasedClonedProjectId: purchasedByListing.get(id) ?? null,
    };
  });

  return NextResponse.json(
    {
      migrationReady: true,
      stripeConfigured,
      authenticated: Boolean(viewerId),
      isAdmin: viewerIsAdmin,
      listings,
      purchases,
      seller,
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}
