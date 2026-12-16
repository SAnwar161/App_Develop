import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuthenticatedUser, UUID_REGEX } from "@/lib/auth/api-guard";
import {
  clonePurchasedProjectForBuyer,
  createMarketplaceCheckoutSession,
  isStripeConfigured,
} from "@/lib/marketplace/stripe-connect";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";

const checkoutSchema = z.object({
  listingId: z.string().regex(UUID_REGEX, "Invalid listing ID"),
});

export async function POST(request: Request) {
  const auth = await requireAuthenticatedUser(
    "Please sign in to purchase or clone apps from the Marketplace."
  );
  if (!auth.ok) return auth.response;

  if (!auth.userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = await request.json().catch(() => null);
  const parsed = checkoutSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid marketplace checkout request." },
      { status: 400 }
    );
  }

  const admin = createAdminSupabaseClient();
  if (!admin) {
    return NextResponse.json(
      { error: "Supabase admin client is required." },
      { status: 500 }
    );
  }

  const { data: listing } = await admin
    .from("marketplace_listings")
    .select(
      "id, project_id, seller_id, title, tagline, listing_type, price_cents, status"
    )
    .eq("id", parsed.data.listingId)
    .eq("status", "published")
    .single();

  if (!listing) {
    return NextResponse.json(
      { error: "Marketplace listing not found." },
      { status: 404 }
    );
  }

  // Free listing: clone snapshot directly into buyer's workspace
  if (listing.listing_type === "free" || listing.price_cents <= 0) {
    if (listing.seller_id === auth.userId) {
      return NextResponse.json({
        ok: true,
        alreadyOwned: true,
        clonedProjectId: listing.project_id,
      });
    }
    const clonedProjectId = await clonePurchasedProjectForBuyer({
      sourceProjectId: listing.project_id,
      buyerId: auth.userId,
      listingTitle: `${listing.title} (Remix)`,
    });
    if (!clonedProjectId) {
      return NextResponse.json(
        { error: "Could not clone this app into your workspace." },
        { status: 500 }
      );
    }
    return NextResponse.json({
      ok: true,
      freeClone: true,
      clonedProjectId,
    });
  }

  // Strictly enforce payment on all paid listings ($1+): never bypass checkout to clone/open
  if (listing.seller_id === auth.userId) {
    return NextResponse.json(
      {
        error:
          "This is a paid listing — buyers must complete payment before unlocking or cloning source code. Use your Admin Studio link to manage your own source project.",
      },
      { status: 400 }
    );
  }

  // Check if buyer already purchased this listing
  const { data: existingPurchase } = await admin
    .from("marketplace_purchases")
    .select("id, cloned_project_id")
    .eq("listing_id", listing.id)
    .eq("buyer_id", auth.userId)
    .eq("status", "paid")
    .maybeSingle();

  if (existingPurchase) {
    let clonedId = existingPurchase.cloned_project_id;
    if (!clonedId) {
      clonedId = await clonePurchasedProjectForBuyer({
        sourceProjectId: listing.project_id,
        buyerId: auth.userId,
        listingTitle: listing.title,
      });
      if (clonedId) {
        await admin
          .from("marketplace_purchases")
          .update({ cloned_project_id: clonedId })
          .eq("id", existingPurchase.id);
      }
    }
    return NextResponse.json({
      ok: true,
      alreadyOwned: true,
      clonedProjectId: clonedId,
    });
  }

  if (!isStripeConfigured()) {
    return NextResponse.json(
      {
        error:
          "Payment is required to unlock and clone this app. Checkout is currently being finalized by the store admin — please check back soon.",
      },
      { status: 402 }
    );
  }

  const { data: sellerProfile } = await admin
    .from("profiles")
    .select("stripe_connect_account_id, stripe_connect_onboarded")
    .eq("id", listing.seller_id)
    .single();

  try {
    const origin =
      process.env.NEXT_PUBLIC_APP_URL?.trim() || new URL(request.url).origin;

    const url = await createMarketplaceCheckoutSession({
      listingId: listing.id,
      projectId: listing.project_id,
      title: listing.title,
      tagline: listing.tagline ?? "",
      priceCents: listing.price_cents,
      buyerId: auth.userId,
      buyerEmail: auth.userEmail,
      sellerId: listing.seller_id,
      sellerConnectAccountId: sellerProfile?.stripe_connect_account_id ?? null,
      sellerConnectOnboarded: Boolean(sellerProfile?.stripe_connect_onboarded),
      origin,
    });

    return NextResponse.json({ ok: true, url });
  } catch (error) {
    console.error("Marketplace checkout error:", error);
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Could not start Marketplace checkout.",
      },
      { status: 500 }
    );
  }
}
