import { NextResponse } from "next/server";
import { getAdminAccess } from "@/lib/admin/auth";
import { VALID_APP_TYPES, type AppBuildType } from "@/lib/app-types";
import {
  isStripeConfigured,
  syncSellerConnectStatus,
} from "@/lib/marketplace/stripe-connect";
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
  supportEmail: string | null;
  tags: string[];
  salesCount: number;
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

  // Check if migration 005 has been applied cleanly
  const { data: listingRows, error: listingsErr } = await admin
    .from("marketplace_listings")
    .select(
      "id, project_id, seller_id, title, tagline, description, app_type, listing_type, price_cents, preview_url, support_email, tags, sales_count, status, updated_at"
    )
    .eq("status", "published")
    .order("sales_count", { ascending: false })
    .order("updated_at", { ascending: false })
    .limit(100);

  if (listingsErr) {
    // Gracefully report schema not yet migrated without breaking /gallery
    return NextResponse.json({
      migrationReady: false,
      stripeConfigured,
      listings: [],
      purchases: [],
      seller: null,
    });
  }

  const sellerIds = Array.from(
    new Set((listingRows ?? []).map((r) => r.seller_id).filter(Boolean))
  );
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
        myListings: (myListingRows ?? []).map((row) => ({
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
          supportEmail: row.support_email ?? null,
          tags: Array.isArray(row.tags) ? row.tags : [],
          salesCount: row.sales_count ?? 0,
          status: row.status,
          updatedAt: row.updated_at,
          isOwnedByViewer: true,
          purchasedClonedProjectId: null,
        })),
      };
    }
  }

  const listings: MarketplaceListingDTO[] = (listingRows ?? []).map((row) => ({
    id: row.id,
    projectId: row.project_id,
    sellerId: row.seller_id,
    sellerHandle: sellerHandles.get(row.seller_id) || "Creator",
    title: row.title,
    tagline: row.tagline ?? "",
    description: row.description ?? "",
    appType: VALID_APP_TYPES.includes(row.app_type as AppBuildType)
      ? (row.app_type as AppBuildType)
      : "web-app",
    listingType: row.listing_type === "free" ? "free" : "one_time",
    priceCents: row.price_cents ?? 0,
    previewUrl: row.preview_url ?? null,
    supportEmail: row.support_email ?? null,
    tags: Array.isArray(row.tags) ? row.tags : [],
    salesCount: row.sales_count ?? 0,
    status: row.status,
    updatedAt: row.updated_at,
    isOwnedByViewer: Boolean(viewerId && row.seller_id === viewerId),
    purchasedClonedProjectId: purchasedByListing.get(row.id) ?? null,
  }));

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
