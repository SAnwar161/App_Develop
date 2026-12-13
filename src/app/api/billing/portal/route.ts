import { NextResponse } from "next/server";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export async function POST(request: Request) {
  const stripeKey = process.env.STRIPE_SECRET_KEY?.trim();
  if (!stripeKey) {
    return NextResponse.json(
      { error: "Stripe is not configured yet (missing STRIPE_SECRET_KEY)." },
      { status: 400 }
    );
  }

  const supabase = await createServerSupabaseClient();
  if (!supabase) {
    return NextResponse.json(
      { error: "Supabase auth is required for billing portal." },
      { status: 400 }
    );
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json(
      { error: "Sign in to manage your subscription." },
      { status: 401 }
    );
  }

  let stripeCustomerId: string | null = null;
  try {
    const { data: profile } = await supabase
      .from("profiles")
      .select("stripe_customer_id")
      .eq("id", user.id)
      .single();
    stripeCustomerId =
      (profile as { stripe_customer_id?: string | null } | null)
        ?.stripe_customer_id ?? null;
  } catch {
    // Column may not exist if 003 migration wasn't run yet; fall back to email lookup
  }

  if (!stripeCustomerId && user.email) {
    const searchRes = await fetch(
      `https://api.stripe.com/v1/customers?email=${encodeURIComponent(user.email)}&limit=1`,
      {
        headers: {
          Authorization: `Bearer ${stripeKey}`,
        },
      }
    );
    const searchData = (await searchRes.json().catch(() => ({}))) as {
      data?: Array<{ id: string }>;
    };
    stripeCustomerId = searchData.data?.[0]?.id ?? null;
  }

  if (!stripeCustomerId) {
    return NextResponse.json(
      {
        error:
          "No Stripe customer record found for this account yet. Complete a Pro checkout first.",
      },
      { status: 404 }
    );
  }

  const origin =
    process.env.NEXT_PUBLIC_APP_URL?.trim() || new URL(request.url).origin;

  const params = new URLSearchParams({
    customer: stripeCustomerId,
    return_url: `${origin}/billing`,
  });

  const portalRes = await fetch(
    "https://api.stripe.com/v1/billing_portal/sessions",
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${stripeKey}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: params.toString(),
    }
  );

  const portalData = (await portalRes.json()) as {
    url?: string;
    error?: { message?: string };
  };

  if (!portalRes.ok || !portalData.url) {
    return NextResponse.json(
      {
        error:
          portalData.error?.message ||
          "Failed to open Stripe Customer Portal.",
      },
      { status: 500 }
    );
  }

  return NextResponse.json({ url: portalData.url });
}
