import { NextResponse } from "next/server";
import { requireAuthenticatedUser, UUID_REGEX } from "@/lib/auth/api-guard";
import { clonePurchasedProjectForBuyer } from "@/lib/marketplace/stripe-connect";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";

interface RouteContext {
  params: Promise<{ id: string }>;
}

/**
 * Allows a verified buyer to re-clone a purchased Marketplace app into a fresh workspace
 * (e.g., if they deleted their previous clone or want a clean starting copy).
 */
export async function POST(_request: Request, context: RouteContext) {
  const auth = await requireAuthenticatedUser(
    "Please sign in to clone your purchased app."
  );
  if (!auth.ok) return auth.response;

  const { id: purchaseId } = await context.params;
  if (!UUID_REGEX.test(purchaseId) || !auth.userId) {
    return NextResponse.json({ error: "Invalid purchase ID." }, { status: 400 });
  }

  const admin = createAdminSupabaseClient();
  if (!admin) {
    return NextResponse.json(
      { error: "Supabase admin client is required." },
      { status: 500 }
    );
  }

  const { data: purchase } = await admin
    .from("marketplace_purchases")
    .select("id, project_id, buyer_id, listing_id, status")
    .eq("id", purchaseId)
    .eq("buyer_id", auth.userId)
    .eq("status", "paid")
    .single();

  if (!purchase) {
    return NextResponse.json(
      { error: "Purchase not found." },
      { status: 404 }
    );
  }

  const { data: listing } = await admin
    .from("marketplace_listings")
    .select("title")
    .eq("id", purchase.listing_id)
    .single();

  const clonedProjectId = await clonePurchasedProjectForBuyer({
    sourceProjectId: purchase.project_id,
    buyerId: auth.userId,
    listingTitle: listing?.title,
  });

  if (!clonedProjectId) {
    return NextResponse.json(
      { error: "Could not clone purchased app snapshot." },
      { status: 500 }
    );
  }

  await admin
    .from("marketplace_purchases")
    .update({ cloned_project_id: clonedProjectId })
    .eq("id", purchase.id);

  return NextResponse.json({ ok: true, clonedProjectId });
}
