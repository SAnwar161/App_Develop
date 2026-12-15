import { NextResponse } from "next/server";
import { requireAuthenticatedUser } from "@/lib/auth/api-guard";
import {
  createSellerConnectUrl,
  ensureSellerConnectAccount,
  isStripeConfigured,
  syncSellerConnectStatus,
} from "@/lib/marketplace/stripe-connect";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";

export async function POST(request: Request) {
  const auth = await requireAuthenticatedUser(
    "Please sign in to set up Stripe creator payouts."
  );
  if (!auth.ok) return auth.response;

  if (!auth.isAdmin) {
    return NextResponse.json(
      { error: "Only platform administrators can manage Marketplace payouts." },
      { status: 403 }
    );
  }

  if (!isStripeConfigured()) {
    return NextResponse.json(
      {
        error:
          "Stripe Connect requires STRIPE_SECRET_KEY in your environment variables.",
      },
      { status: 400 }
    );
  }

  if (!auth.userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const admin = createAdminSupabaseClient();
  if (!admin) {
    return NextResponse.json(
      { error: "Supabase admin client is required." },
      { status: 500 }
    );
  }

  try {
    const { data: profile } = await admin
      .from("profiles")
      .select("email, stripe_connect_account_id, stripe_connect_onboarded")
      .eq("id", auth.userId)
      .single();

    const accountId = await ensureSellerConnectAccount({
      userId: auth.userId,
      email: profile?.email ?? auth.userEmail,
      existingAccountId: profile?.stripe_connect_account_id ?? null,
    });

    let onboarded = Boolean(profile?.stripe_connect_onboarded);
    if (profile?.stripe_connect_account_id) {
      const synced = await syncSellerConnectStatus({
        userId: auth.userId,
        accountId,
      });
      onboarded = synced.onboarded;
    }

    const origin =
      process.env.NEXT_PUBLIC_APP_URL?.trim() || new URL(request.url).origin;

    const url = await createSellerConnectUrl({
      accountId,
      alreadyOnboarded: onboarded,
      origin,
    });

    return NextResponse.json({ ok: true, url, onboarded });
  } catch (error) {
    console.error("Marketplace Connect error:", error);
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Could not start Stripe Connect onboarding.",
      },
      { status: 500 }
    );
  }
}
