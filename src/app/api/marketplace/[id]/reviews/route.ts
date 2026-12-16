import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuthenticatedUser, UUID_REGEX } from "@/lib/auth/api-guard";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";

const reviewPayloadSchema = z.object({
  mode: z.enum(["review", "comment"]).default("review"),
  rating: z.number().int().min(1).max(5).nullable().optional(),
  title: z.string().max(120).optional().default(""),
  body: z.string().trim().min(2, "Please write at least 2 characters.").max(2000),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id: listingId } = await context.params;
  if (!UUID_REGEX.test(listingId)) {
    return NextResponse.json({ error: "Invalid listing ID." }, { status: 400 });
  }

  const auth = await requireAuthenticatedUser(
    "Please sign in to post a review, rating, or comment."
  );
  if (!auth.ok) return auth.response;

  if (!auth.userId) {
    return NextResponse.json(
      { error: "Sign in to submit reviews and comments." },
      { status: 401 }
    );
  }

  const admin = createAdminSupabaseClient();
  if (!admin) {
    return NextResponse.json(
      { error: "Supabase service client not configured." },
      { status: 500 }
    );
  }

  const rawBody = await request.json().catch(() => null);
  const parsed = reviewPayloadSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error:
          parsed.error.issues[0]?.message ||
          "Invalid review or comment payload.",
      },
      { status: 400 }
    );
  }

  const { mode, rating, title, body } = parsed.data;
  const effectiveRating = mode === "review" ? (rating ?? 5) : null;

  if (mode === "review" && (!effectiveRating || effectiveRating < 1 || effectiveRating > 5)) {
    return NextResponse.json(
      { error: "Select a star rating from 1 to 5 stars." },
      { status: 400 }
    );
  }

  // Verify listing exists and check if this user is a verified buyer/cloner
  const [{ data: listing }, { data: purchase }] = await Promise.all([
    admin
      .from("marketplace_listings")
      .select("id, status")
      .eq("id", listingId)
      .single(),
    admin
      .from("marketplace_purchases")
      .select("id")
      .eq("listing_id", listingId)
      .eq("buyer_id", auth.userId)
      .eq("status", "paid")
      .maybeSingle(),
  ]);

  if (!listing || listing.status !== "published") {
    return NextResponse.json(
      { error: "Marketplace listing not found." },
      { status: 404 }
    );
  }

  const isVerifiedBuyer = Boolean(purchase);

  if (effectiveRating !== null) {
    // Check if user already has a star review on this listing — update it cleanly!
    const { data: existing, error: lookupErr } = await admin
      .from("marketplace_reviews")
      .select("id")
      .eq("listing_id", listingId)
      .eq("user_id", auth.userId)
      .not("rating", "is", null)
      .maybeSingle();

    if (lookupErr) {
      return NextResponse.json(
        {
          error:
            "Reviews table is not initialized yet. Run migration 007_marketplace_health_reviews.sql in Supabase SQL Editor.",
        },
        { status: 503 }
      );
    }

    if (existing?.id) {
      const { data: updated, error: updErr } = await admin
        .from("marketplace_reviews")
        .update({
          rating: effectiveRating,
          title: title.trim(),
          body: body.trim(),
          is_verified_buyer: isVerifiedBuyer,
          updated_at: new Date().toISOString(),
        })
        .eq("id", existing.id)
        .select("id")
        .single();

      if (updErr) {
        return NextResponse.json(
          { error: updErr.message || "Failed to update review." },
          { status: 500 }
        );
      }

      return NextResponse.json({ ok: true, id: updated?.id, updated: true });
    }
  }

  const { data: inserted, error: insErr } = await admin
    .from("marketplace_reviews")
    .insert({
      listing_id: listingId,
      user_id: auth.userId,
      rating: effectiveRating,
      title: title.trim(),
      body: body.trim(),
      is_verified_buyer: isVerifiedBuyer,
    })
    .select("id")
    .single();

  if (insErr) {
    return NextResponse.json(
      {
        error:
          insErr.code === "42P01"
            ? "Reviews table is not initialized yet. Run migration 007_marketplace_health_reviews.sql in Supabase SQL Editor."
            : insErr.message || "Failed to post review.",
      },
      { status: 500 }
    );
  }

  return NextResponse.json({ ok: true, id: inserted?.id, updated: false }, { status: 201 });
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id: listingId } = await context.params;
  if (!UUID_REGEX.test(listingId)) {
    return NextResponse.json({ error: "Invalid listing ID." }, { status: 400 });
  }

  const auth = await requireAuthenticatedUser(
    "Sign in to delete a review or comment."
  );
  if (!auth.ok) return auth.response;

  const { searchParams } = new URL(request.url);
  const reviewId = searchParams.get("reviewId") || "";
  if (!UUID_REGEX.test(reviewId)) {
    return NextResponse.json({ error: "Invalid reviewId." }, { status: 400 });
  }

  const admin = createAdminSupabaseClient();
  if (!admin) {
    return NextResponse.json(
      { error: "Supabase service client not configured." },
      { status: 500 }
    );
  }

  const { data: existing } = await admin
    .from("marketplace_reviews")
    .select("id, user_id, listing_id")
    .eq("id", reviewId)
    .eq("listing_id", listingId)
    .single();

  if (!existing) {
    return NextResponse.json({ error: "Review not found." }, { status: 404 });
  }

  if (!auth.isAdmin && existing.user_id !== auth.userId) {
    return NextResponse.json(
      { error: "You can only delete your own reviews or comments." },
      { status: 403 }
    );
  }

  await admin.from("marketplace_reviews").delete().eq("id", reviewId);
  return NextResponse.json({ ok: true });
}
