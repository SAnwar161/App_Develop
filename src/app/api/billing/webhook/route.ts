import crypto from "node:crypto";
import { NextResponse } from "next/server";
import {
  CREDIT_TOPUP_PACKS,
  grantOneTimeCredits,
  HOSTING_MONTHLY_CREDITS,
  PRO_MONTHLY_CREDITS,
  upgradeUserToPro,
  type CreditTopUpPackId,
} from "@/lib/billing/credits";
import { fulfillMarketplacePurchase } from "@/lib/marketplace/stripe-connect";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";

function verifyStripeSignature(
  payload: string,
  sigHeader: string,
  secret: string
): boolean {
  const parts = sigHeader.split(",").reduce<Record<string, string>>((acc, item) => {
    const [k, v] = item.split("=");
    if (k && v) acc[k.trim()] = v.trim();
    return acc;
  }, {});

  const timestamp = parts["t"];
  const signature = parts["v1"];
  if (!timestamp || !signature) return false;

  // Reject replayed webhook events older than 5 minutes
  const tsNum = Number(timestamp);
  if (!Number.isFinite(tsNum) || Math.abs(Date.now() / 1000 - tsNum) > 300) {
    return false;
  }

  const expected = crypto
    .createHmac("sha256", secret)
    .update(`${timestamp}.${payload}`, "utf8")
    .digest("hex");

  const sigBuf = Buffer.from(signature, "hex");
  const expBuf = Buffer.from(expected, "hex");
  if (sigBuf.length !== expBuf.length) return false;
  return crypto.timingSafeEqual(sigBuf, expBuf);
}

export async function POST(request: Request) {
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET?.trim();
  if (!webhookSecret) {
    console.error("STRIPE_WEBHOOK_SECRET is not configured — rejecting webhook.");
    return NextResponse.json(
      { error: "Stripe webhook secret is not configured." },
      { status: 500 }
    );
  }

  const rawBody = await request.text();
  const sigHeader = request.headers.get("stripe-signature") || "";
  if (!verifyStripeSignature(rawBody, sigHeader, webhookSecret)) {
    return NextResponse.json(
      { error: "Invalid Stripe signature." },
      { status: 400 }
    );
  }

  let event: {
    type?: string;
    data?: {
      object?: Record<string, unknown>;
    };
  };

  try {
    event = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  const eventType = event.type;
  const obj = event.data?.object ?? {};

  if (eventType === "checkout.session.completed") {
    const metadata = (obj.metadata as Record<string, string> | undefined) ?? {};
    const userId =
      metadata.userId || (typeof obj.client_reference_id === "string" ? obj.client_reference_id : null);

    if (metadata.kind === "marketplace_purchase") {
      if (
        metadata.listingId &&
        metadata.projectId &&
        metadata.buyerId &&
        metadata.sellerId
      ) {
        await fulfillMarketplacePurchase({
          listingId: metadata.listingId,
          projectId: metadata.projectId,
          buyerId: metadata.buyerId,
          sellerId: metadata.sellerId,
          amountCents: Number(metadata.amountCents) || 0,
          platformFeeCents: Number(metadata.platformFeeCents) || 0,
          sellerPayoutCents: Number(metadata.sellerPayoutCents) || 0,
          stripeSessionId: typeof obj.id === "string" ? obj.id : null,
        });
      }
    } else if (userId) {
      if (metadata.kind === "topup") {
        const packId = metadata.pack as CreditTopUpPackId | undefined;
        const packCredits =
          packId && packId in CREDIT_TOPUP_PACKS
            ? CREDIT_TOPUP_PACKS[packId].credits
            : Number(metadata.credits) || 5_000;
        await grantOneTimeCredits({
          userId,
          credits: packCredits,
          reason: `stripe_topup_${packId || "pack"}`,
          stripeCustomerId:
            typeof obj.customer === "string" ? obj.customer : null,
        });
      } else {
        const targetPlan: "hosting" | "pro" =
          metadata.plan === "hosting" ? "hosting" : "pro";
        await upgradeUserToPro({
          userId,
          plan: targetPlan,
          stripeCustomerId:
            typeof obj.customer === "string" ? obj.customer : null,
          stripeSubscriptionId:
            typeof obj.subscription === "string" ? obj.subscription : null,
          creditsToGrant:
            targetPlan === "hosting"
              ? HOSTING_MONTHLY_CREDITS
              : PRO_MONTHLY_CREDITS,
        });
      }
    }
  } else if (eventType === "customer.subscription.deleted") {
    const customerId = typeof obj.customer === "string" ? obj.customer : null;
    const admin = createAdminSupabaseClient();
    if (admin && customerId) {
      // Downgrade churned subscriber to free & schedule 7-day grace window before Vercel cleanup
      const graceEnd = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
      await admin
        .from("profiles")
        .update({
          plan: "free",
          subscription_status: "canceled",
          trial_ends_at: graceEnd,
          updated_at: new Date().toISOString(),
        })
        .eq("stripe_customer_id", customerId);
    }
  }

  return NextResponse.json({ received: true });
}
