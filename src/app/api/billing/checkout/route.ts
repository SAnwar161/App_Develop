import { NextResponse } from "next/server";
import {
  CREDIT_TOPUP_PACKS,
  type CreditTopUpPackId,
} from "@/lib/billing/credits";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export async function POST(request: Request) {
  const stripeKey = process.env.STRIPE_SECRET_KEY?.trim();
  if (!stripeKey) {
    return NextResponse.json(
      {
        error:
          "Stripe is not configured yet. Add STRIPE_SECRET_KEY to your environment variables.",
      },
      { status: 400 }
    );
  }

  const supabase = await createServerSupabaseClient();
  if (!supabase) {
    return NextResponse.json(
      { error: "Supabase auth is required for billing." },
      { status: 400 }
    );
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json(
      { error: "Please sign in before subscribing to a plan." },
      { status: 401 }
    );
  }

  const body = (await request.json().catch(() => ({}))) as {
    tier?: string;
    pack?: string;
  };

  const origin =
    process.env.NEXT_PUBLIC_APP_URL?.trim() || new URL(request.url).origin;

  const isTopUp =
    typeof body.pack === "string" && body.pack in CREDIT_TOPUP_PACKS;

  let params: URLSearchParams;

  if (isTopUp) {
    const pack = CREDIT_TOPUP_PACKS[body.pack as CreditTopUpPackId];
    params = new URLSearchParams({
      mode: "payment",
      success_url: `${origin}/billing?topup=1&credits=${pack.credits}`,
      cancel_url: `${origin}/billing?canceled=1`,
      client_reference_id: user.id,
      "metadata[kind]": "topup",
      "metadata[userId]": user.id,
      "metadata[pack]": pack.id,
      "metadata[credits]": String(pack.credits),
    });

    if (user.email) {
      params.set("customer_email", user.email);
    }

    params.set("line_items[0][price_data][currency]", "usd");
    params.set("line_items[0][price_data][unit_amount]", String(pack.priceCents));
    params.set(
      "line_items[0][price_data][product_data][name]",
      `AppForge Studio — ${pack.name}`
    );
    params.set(
      "line_items[0][price_data][product_data][description]",
      pack.tagline
    );
    params.set("line_items[0][quantity]", "1");
  } else {
    const tier: "hosting" | "pro" =
      body.tier === "hosting" ? "hosting" : "pro";

    const priceId =
      tier === "hosting"
        ? process.env.STRIPE_HOSTING_PRICE_ID?.trim()
        : process.env.STRIPE_PRO_PRICE_ID?.trim();

    params = new URLSearchParams({
      mode: "subscription",
      success_url: `${origin}/billing?upgraded=1&plan=${tier}`,
      cancel_url: `${origin}/billing?canceled=1`,
      client_reference_id: user.id,
      "metadata[kind]": "subscription",
      "metadata[userId]": user.id,
      "metadata[plan]": tier,
      "subscription_data[metadata][userId]": user.id,
      "subscription_data[metadata][plan]": tier,
    });

    if (user.email) {
      params.set("customer_email", user.email);
    }

    if (priceId) {
      params.set("line_items[0][price]", priceId);
      params.set("line_items[0][quantity]", "1");
    } else if (tier === "hosting") {
      // Dynamic $9/mo "Keep Apps Live" Hosting Plan
      params.set("line_items[0][price_data][currency]", "usd");
      params.set("line_items[0][price_data][unit_amount]", "900");
      params.set("line_items[0][price_data][recurring][interval]", "month");
      params.set(
        "line_items[0][price_data][product_data][name]",
        "AppForge Hosting — Keep Apps Live (3,000 monthly credits)"
      );
      params.set("line_items[0][quantity]", "1");
    } else {
      // Dynamic $19/mo Pro Studio Plan
      params.set("line_items[0][price_data][currency]", "usd");
      params.set("line_items[0][price_data][unit_amount]", "1900");
      params.set("line_items[0][price_data][recurring][interval]", "month");
      params.set(
        "line_items[0][price_data][product_data][name]",
        "AppForge Studio Pro (30,000 monthly credits + Full Code & Expo Export)"
      );
      params.set("line_items[0][quantity]", "1");
    }
  }

  const res = await fetch("https://api.stripe.com/v1/checkout/sessions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${stripeKey}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: params.toString(),
  });

  const data = (await res.json()) as {
    url?: string;
    error?: { message?: string };
  };

  if (!res.ok || !data.url) {
    return NextResponse.json(
      {
        error:
          data.error?.message || "Failed to create Stripe checkout session.",
      },
      { status: 500 }
    );
  }

  return NextResponse.json({ url: data.url });
}
