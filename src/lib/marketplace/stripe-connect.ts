import { copyProjectSnapshot } from "@/lib/sandbox/snapshot";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";

/** 15% platform commission (85% goes directly to the creator via Stripe Connect Express) */
export const MARKETPLACE_PLATFORM_FEE_RATE = 0.15;

export function calculateMarketplaceSplit(priceCents: number): {
  amountCents: number;
  platformFeeCents: number;
  sellerPayoutCents: number;
} {
  const safeAmount = Math.max(0, Math.round(priceCents));
  const platformFeeCents = Math.round(safeAmount * MARKETPLACE_PLATFORM_FEE_RATE);
  const sellerPayoutCents = Math.max(0, safeAmount - platformFeeCents);
  return {
    amountCents: safeAmount,
    platformFeeCents,
    sellerPayoutCents,
  };
}

export function isStripeConfigured(): boolean {
  return Boolean(process.env.STRIPE_SECRET_KEY?.trim());
}

function getStripeKey(): string {
  const key = process.env.STRIPE_SECRET_KEY?.trim();
  if (!key) {
    throw new Error(
      "STRIPE_SECRET_KEY is not configured. Add it to your environment variables."
    );
  }
  return key;
}

async function stripeApi<T>(
  path: string,
  options: { method?: "GET" | "POST"; form?: URLSearchParams } = {}
): Promise<T> {
  const key = getStripeKey();
  const res = await fetch(`https://api.stripe.com/v1${path}`, {
    method: options.method ?? "GET",
    headers: {
      Authorization: `Bearer ${key}`,
      ...(options.form
        ? { "Content-Type": "application/x-www-form-urlencoded" }
        : {}),
    },
    body: options.form ? options.form.toString() : undefined,
  });

  const data = (await res.json().catch(() => ({}))) as T & {
    error?: { message?: string };
  };
  if (!res.ok) {
    throw new Error(
      data?.error?.message || `Stripe API error (${res.status}) on ${path}`
    );
  }
  return data;
}

/**
 * Ensures the creator has a Stripe Connect Express account and returns its accountId.
 */
export async function ensureSellerConnectAccount(params: {
  userId: string;
  email: string | null;
  existingAccountId?: string | null;
}): Promise<string> {
  if (params.existingAccountId) {
    return params.existingAccountId;
  }

  const form = new URLSearchParams({
    type: "express",
    "capabilities[card_payments][requested]": "true",
    "capabilities[transfers][requested]": "true",
    "metadata[userId]": params.userId,
  });
  if (params.email) {
    form.set("email", params.email);
  }

  const account = await stripeApi<{ id: string }>("/accounts", {
    method: "POST",
    form,
  });

  const admin = createAdminSupabaseClient();
  if (admin) {
    await admin
      .from("profiles")
      .update({
        stripe_connect_account_id: account.id,
        stripe_connect_onboarded: false,
        updated_at: new Date().toISOString(),
      })
      .eq("id", params.userId);
  }

  return account.id;
}

/**
 * Checks whether a seller's Stripe Connect Express account has completed onboarding
 * (charges & payouts enabled) and syncs the flag in Supabase.
 */
export async function syncSellerConnectStatus(params: {
  userId: string;
  accountId: string;
}): Promise<{ onboarded: boolean; chargesEnabled: boolean; payoutsEnabled: boolean }> {
  const account = await stripeApi<{
    charges_enabled?: boolean;
    payouts_enabled?: boolean;
    details_submitted?: boolean;
  }>(`/accounts/${encodeURIComponent(params.accountId)}`);

  const chargesEnabled = Boolean(account.charges_enabled);
  const payoutsEnabled = Boolean(account.payouts_enabled);
  const onboarded = Boolean(
    account.details_submitted && (chargesEnabled || payoutsEnabled)
  );

  const admin = createAdminSupabaseClient();
  if (admin) {
    await admin
      .from("profiles")
      .update({
        stripe_connect_onboarded: onboarded,
        updated_at: new Date().toISOString(),
      })
      .eq("id", params.userId);
  }

  return { onboarded, chargesEnabled, payoutsEnabled };
}

/**
 * Generates either a Stripe Connect Express onboarding URL (if not onboarded yet)
 * or a Stripe Express Payout Dashboard login link (if already onboarded).
 */
export async function createSellerConnectUrl(params: {
  accountId: string;
  alreadyOnboarded: boolean;
  origin: string;
}): Promise<string> {
  if (params.alreadyOnboarded) {
    const login = await stripeApi<{ url: string }>(
      `/accounts/${encodeURIComponent(params.accountId)}/login_links`,
      { method: "POST" }
    );
    return login.url;
  }

  const form = new URLSearchParams({
    account: params.accountId,
    refresh_url: `${params.origin}/gallery?tab=seller&connect=refresh`,
    return_url: `${params.origin}/gallery?tab=seller&connect=done`,
    type: "account_onboarding",
  });

  const link = await stripeApi<{ url: string }>("/account_links", {
    method: "POST",
    form,
  });
  return link.url;
}

/**
 * Creates a one-time Stripe Checkout session for a Marketplace listing.
 * Automatically routes 85% to the seller's Stripe Connect Express account when onboarded
 * and keeps 15% as the AppForge platform fee.
 */
export async function createMarketplaceCheckoutSession(params: {
  listingId: string;
  projectId: string;
  title: string;
  tagline: string;
  priceCents: number;
  buyerId: string;
  buyerEmail: string | null;
  sellerId: string;
  sellerConnectAccountId?: string | null;
  sellerConnectOnboarded?: boolean;
  origin: string;
}): Promise<string> {
  const split = calculateMarketplaceSplit(params.priceCents);

  const form = new URLSearchParams({
    mode: "payment",
    success_url: `${params.origin}/gallery?tab=purchases&purchased=1&listing=${encodeURIComponent(
      params.listingId
    )}`,
    cancel_url: `${params.origin}/gallery?canceled=1`,
    client_reference_id: params.buyerId,
    "metadata[kind]": "marketplace_purchase",
    "metadata[listingId]": params.listingId,
    "metadata[projectId]": params.projectId,
    "metadata[buyerId]": params.buyerId,
    "metadata[sellerId]": params.sellerId,
    "metadata[amountCents]": String(split.amountCents),
    "metadata[platformFeeCents]": String(split.platformFeeCents),
    "metadata[sellerPayoutCents]": String(split.sellerPayoutCents),
  });

  if (params.buyerEmail) {
    form.set("customer_email", params.buyerEmail);
  }

  form.set("line_items[0][price_data][currency]", "usd");
  form.set("line_items[0][price_data][unit_amount]", String(split.amountCents));
  form.set(
    "line_items[0][price_data][product_data][name]",
    `${params.title} — AppForge Marketplace`
  );
  form.set(
    "line_items[0][price_data][product_data][description]",
    params.tagline || "Full-stack app source clone & 1-click studio remix"
  );
  form.set("line_items[0][quantity]", "1");

  // Automatic 85/15 Stripe Connect split payout when seller is onboarded
  if (params.sellerConnectAccountId && params.sellerConnectOnboarded) {
    form.set(
      "payment_intent_data[application_fee_amount]",
      String(split.platformFeeCents)
    );
    form.set(
      "payment_intent_data[transfer_data][destination]",
      params.sellerConnectAccountId
    );
  }

  const session = await stripeApi<{ url: string }>("/checkout/sessions", {
    method: "POST",
    form,
  });

  if (!session.url) {
    throw new Error("Stripe did not return a checkout URL.");
  }
  return session.url;
}

/**
 * Clones a purchased marketplace app (including its saved Supabase Storage snapshot
 * containing full code, SQLite DB & Git history) directly into the buyer's workspace.
 */
export async function clonePurchasedProjectForBuyer(params: {
  sourceProjectId: string;
  buyerId: string;
  listingTitle?: string;
}): Promise<string | null> {
  const admin = createAdminSupabaseClient();
  if (!admin) return null;

  const { data: source } = await admin
    .from("projects")
    .select("id, name, initial_prompt, spec_json, snapshot_key")
    .eq("id", params.sourceProjectId)
    .single();

  if (!source) return null;

  const sourceSpec =
    source.spec_json && typeof source.spec_json === "object"
      ? { ...(source.spec_json as Record<string, unknown>) }
      : {};
  delete sourceSpec.isPublic;
  delete sourceSpec.publishedAt;
  delete sourceSpec.githubRepoUrl;
  delete sourceSpec.customDomain;
  sourceSpec.purchasedFromProjectId = source.id;

  const { data: created, error: createErr } = await admin
    .from("projects")
    .insert({
      user_id: params.buyerId,
      name: (params.listingTitle || source.name).slice(0, 120),
      initial_prompt: source.initial_prompt,
      spec_json: sourceSpec,
      status: source.snapshot_key ? "ready" : "interviewing",
    })
    .select("id")
    .single();

  if (createErr || !created) {
    console.error("Failed cloning purchased project:", createErr?.message);
    return null;
  }

  if (source.snapshot_key) {
    const copiedKey = await copyProjectSnapshot(
      source.snapshot_key,
      params.buyerId,
      created.id
    );
    if (copiedKey) {
      await admin
        .from("projects")
        .update({ snapshot_key: copiedKey })
        .eq("id", created.id);
    }
  }

  return created.id;
}

/**
 * Idempotently fulfills a completed Stripe Marketplace Checkout session:
 * records the purchase, increments sales_count, and clones the app + snapshot for the buyer.
 */
export async function fulfillMarketplacePurchase(params: {
  listingId: string;
  projectId: string;
  buyerId: string;
  sellerId: string;
  amountCents: number;
  platformFeeCents: number;
  sellerPayoutCents: number;
  stripeSessionId: string | null;
}): Promise<{ ok: boolean; clonedProjectId: string | null }> {
  const admin = createAdminSupabaseClient();
  if (!admin) return { ok: false, clonedProjectId: null };

  // Idempotency check by Stripe session or (listing_id, buyer_id)
  const { data: existing } = await admin
    .from("marketplace_purchases")
    .select("id, cloned_project_id")
    .eq("listing_id", params.listingId)
    .eq("buyer_id", params.buyerId)
    .maybeSingle();

  if (existing) {
    return {
      ok: true,
      clonedProjectId: existing.cloned_project_id ?? null,
    };
  }

  const { data: listing } = await admin
    .from("marketplace_listings")
    .select("title, sales_count")
    .eq("id", params.listingId)
    .single();

  const clonedProjectId = await clonePurchasedProjectForBuyer({
    sourceProjectId: params.projectId,
    buyerId: params.buyerId,
    listingTitle: listing?.title,
  });

  const { error: insertErr } = await admin
    .from("marketplace_purchases")
    .insert({
      listing_id: params.listingId,
      project_id: params.projectId,
      buyer_id: params.buyerId,
      seller_id: params.sellerId,
      amount_cents: params.amountCents,
      platform_fee_cents: params.platformFeeCents,
      seller_payout_cents: params.sellerPayoutCents,
      stripe_checkout_session_id: params.stripeSessionId,
      cloned_project_id: clonedProjectId,
      status: "paid",
    });

  if (insertErr) {
    console.error("Marketplace purchase insert error:", insertErr.message);
    return { ok: false, clonedProjectId };
  }

  // Increment sales_count best-effort
  await admin
    .from("marketplace_listings")
    .update({
      sales_count: (listing?.sales_count ?? 0) + 1,
      updated_at: new Date().toISOString(),
    })
    .eq("id", params.listingId);

  return { ok: true, clonedProjectId };
}
