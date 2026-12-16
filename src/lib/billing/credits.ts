import { createAdminSupabaseClient } from "@/lib/supabase/admin";

export const PRO_MONTHLY_CREDITS = 30_000;
export const HOSTING_MONTHLY_CREDITS = 3_000;
export const FREE_STARTER_CREDITS = 1_200;

/**
 * Margin-protected credit unit: 1 credit = $0.00025 raw API cost ($0.25 per 1,000 credits).
 * - Pro $19/mo (30,000 credits) hard-caps max raw AI cost at $7.50 -> ~47% worst-case / ~68% blended gross margin.
 * - Free Trial (1,200 credits) hard-caps raw AI cost at $0.30 per free signup.
 * - $5 Top-Up (5,000 credits) hard-caps AI cost at $1.25 (~66% margin); $12 Top-Up (15,000) at $3.75 (~60% margin).
 */
export const USD_COST_PER_CREDIT = 0.00025;

interface ModelTokenPricing {
  inputPer1M: number;
  cachedInputPer1M: number;
  outputPer1M: number;
}

export function getModelTokenPricing(
  provider?: string,
  model?: string
): ModelTokenPricing {
  const p = (provider || "").toLowerCase();
  const m = (model || "").toLowerCase();

  if (p === "anthropic" || m.includes("claude")) {
    if (m.includes("opus")) {
      return { inputPer1M: 15.0, cachedInputPer1M: 1.5, outputPer1M: 75.0 };
    }
    if (m.includes("haiku")) {
      return { inputPer1M: 0.8, cachedInputPer1M: 0.08, outputPer1M: 4.0 };
    }
    // Claude Sonnet 4.5 / 3.7 / 3.5
    return { inputPer1M: 3.0, cachedInputPer1M: 0.3, outputPer1M: 15.0 };
  }

  if (p === "openai" || m.startsWith("gpt-")) {
    if (m.includes("nano")) {
      return { inputPer1M: 0.1, cachedInputPer1M: 0.025, outputPer1M: 0.4 };
    }
    if (m.includes("mini")) {
      return { inputPer1M: 0.4, cachedInputPer1M: 0.1, outputPer1M: 1.6 };
    }
    // GPT-4.1 / GPT-4o / flagship OpenAI
    return { inputPer1M: 2.0, cachedInputPer1M: 0.5, outputPer1M: 8.0 };
  }

  if (p === "gemini" || m.includes("gemini")) {
    if (m.includes("lite")) {
      return { inputPer1M: 0.1, cachedInputPer1M: 0.025, outputPer1M: 0.4 };
    }
    if (m.includes("pro") && !m.includes("flash")) {
      return { inputPer1M: 1.25, cachedInputPer1M: 0.125, outputPer1M: 10.0 };
    }
    // Gemini 3 Flash / 2.5 Flash
    return { inputPer1M: 0.5, cachedInputPer1M: 0.05, outputPer1M: 3.0 };
  }

  if (p === "groq") {
    return { inputPer1M: 0.2, cachedInputPer1M: 0.1, outputPer1M: 0.6 };
  }

  if (p === "grok" || m.includes("grok")) {
    if (m.includes("non-reasoning") || m.includes("fast") || m.includes("mini")) {
      return { inputPer1M: 0.5, cachedInputPer1M: 0.125, outputPer1M: 2.0 };
    }
    return { inputPer1M: 3.0, cachedInputPer1M: 0.75, outputPer1M: 15.0 };
  }

  // Conservative default fallback rate
  return { inputPer1M: 1.0, cachedInputPer1M: 0.25, outputPer1M: 4.0 };
}

export function estimateApiCostUsd(params: {
  provider?: string;
  model?: string;
  inputTokens: number;
  outputTokens: number;
  cachedInputTokens?: number;
}): number {
  const rates = getModelTokenPricing(params.provider, params.model);
  const safeInput = Math.max(0, params.inputTokens);
  const safeCached = Math.min(safeInput, Math.max(0, params.cachedInputTokens ?? 0));
  const uncachedInput = safeInput - safeCached;
  const safeOutput = Math.max(0, params.outputTokens);

  return (
    (uncachedInput * rates.inputPer1M +
      safeCached * rates.cachedInputPer1M +
      safeOutput * rates.outputPer1M) /
    1_000_000
  );
}

export const CREDIT_TOPUP_PACKS = {
  "starter-5k": {
    id: "starter-5k" as const,
    name: "5,000 Build Credits Pack",
    credits: 5_000,
    priceCents: 500,
    priceLabel: "$5",
    tagline: "One-time top-up • credits never expire",
  },
  "builder-15k": {
    id: "builder-15k" as const,
    name: "15,000 Build Credits Pack",
    credits: 15_000,
    priceCents: 1200,
    priceLabel: "$12",
    tagline: "Save 20% • one-time top-up, never expires",
  },
} as const;

export type CreditTopUpPackId = keyof typeof CREDIT_TOPUP_PACKS;

/**
 * Cost-weighted credit metering: converts actual model USD API cost into credits
 * at USD_COST_PER_CREDIT ($0.00025/credit) so gross margin stays protected across
 * both budget engines (Gemini Flash / Groq) and flagship engines (Claude / GPT-4.1).
 */
export function calculateCreditsFromTokens(
  inputTokens: number,
  outputTokens: number,
  options?: {
    provider?: string;
    model?: string;
    cachedInputTokens?: number;
  }
): number {
  const usdCost = estimateApiCostUsd({
    provider: options?.provider,
    model: options?.model,
    inputTokens,
    outputTokens,
    cachedInputTokens: options?.cachedInputTokens,
  });
  return Math.max(1, Math.ceil(usdCost / USD_COST_PER_CREDIT));
}

/**
 * Safely extracts input, cached-input, and output token counts from AI SDK v6
 * generateText/generateObject results, falling back to ~4 chars/token estimation
 * if a provider omits usage metadata.
 */
export function extractTokenUsage(
  result: {
    totalUsage?: {
      inputTokens?: number;
      outputTokens?: number;
      cachedInputTokens?: number;
      inputTokenDetails?: { cacheReadTokens?: number };
    };
    usage?: {
      inputTokens?: number;
      outputTokens?: number;
      cachedInputTokens?: number;
      inputTokenDetails?: { cacheReadTokens?: number };
      promptTokens?: number;
      completionTokens?: number;
    };
    providerMetadata?: Record<string, Record<string, unknown>>;
  },
  fallbackChars?: { inputChars: number; outputChars: number }
): { inputTokens: number; outputTokens: number; cachedInputTokens: number } {
  let inputTokens =
    result.totalUsage?.inputTokens ??
    result.usage?.inputTokens ??
    result.usage?.promptTokens ??
    0;
  let outputTokens =
    result.totalUsage?.outputTokens ??
    result.usage?.outputTokens ??
    result.usage?.completionTokens ??
    0;

  const anthropicCacheRead =
    typeof result.providerMetadata?.anthropic?.cacheReadInputTokens === "number"
      ? (result.providerMetadata.anthropic.cacheReadInputTokens as number)
      : 0;
  let cachedInputTokens =
    result.totalUsage?.inputTokenDetails?.cacheReadTokens ??
    result.totalUsage?.cachedInputTokens ??
    result.usage?.inputTokenDetails?.cacheReadTokens ??
    result.usage?.cachedInputTokens ??
    anthropicCacheRead ??
    0;

  if (!Number.isFinite(inputTokens) || inputTokens < 0) inputTokens = 0;
  if (!Number.isFinite(outputTokens) || outputTokens < 0) outputTokens = 0;
  if (!Number.isFinite(cachedInputTokens) || cachedInputTokens < 0) {
    cachedInputTokens = 0;
  }

  if (inputTokens === 0 && fallbackChars && fallbackChars.inputChars > 0) {
    inputTokens = Math.max(1, Math.ceil(fallbackChars.inputChars / 4));
  }
  if (outputTokens === 0 && fallbackChars && fallbackChars.outputChars > 0) {
    outputTokens = Math.max(1, Math.ceil(fallbackChars.outputChars / 4));
  }
  cachedInputTokens = Math.min(inputTokens, cachedInputTokens);

  return {
    inputTokens: Math.round(inputTokens),
    outputTokens: Math.round(outputTokens),
    cachedInputTokens: Math.round(cachedInputTokens),
  };
}

export async function getUserCreditBalance(userId: string): Promise<{
  creditBalance: number;
  plan: string;
} | null> {
  const admin = createAdminSupabaseClient();
  if (!admin) return null;

  const { data } = await admin
    .from("profiles")
    .select("credit_balance, plan")
    .eq("id", userId)
    .single();

  if (!data) return null;
  return {
    creditBalance:
      typeof data.credit_balance === "number" ? data.credit_balance : 0,
    plan: data.plan ?? "free",
  };
}

/**
 * Atomically deducts credits from profiles.credit_balance and writes an audit row in credit_ledger.
 * Falls back gracefully to direct update + insert if migration 003 RPC hasn't been applied yet.
 */
export async function deductCredits(params: {
  userId: string;
  projectId: string | null;
  provider: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
  cachedInputTokens?: number;
}): Promise<{ creditsUsed: number; remainingBalance: number | null }> {
  const creditsUsed = calculateCreditsFromTokens(
    params.inputTokens,
    params.outputTokens,
    {
      provider: params.provider,
      model: params.model,
      cachedInputTokens: params.cachedInputTokens,
    }
  );

  const admin = createAdminSupabaseClient();
  if (!admin) {
    console.warn("deductCredits skipped: Supabase admin client unavailable.");
    return { creditsUsed, remainingBalance: null };
  }

  const safeProjectId =
    params.projectId &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      params.projectId
    )
      ? params.projectId
      : null;

  const { data: rpcBalance, error: rpcError } = await admin.rpc(
    "deduct_user_credits",
    {
      p_user_id: params.userId,
      p_project_id: safeProjectId,
      p_provider: params.provider,
      p_model: params.model,
      p_input_tokens: Math.max(0, Math.round(params.inputTokens)),
      p_output_tokens: Math.max(0, Math.round(params.outputTokens)),
      p_credits: creditsUsed,
    }
  );

  if (!rpcError && typeof rpcBalance === "number") {
    return { creditsUsed, remainingBalance: rpcBalance };
  }

  // Graceful fallback before migration 003 is run
  const current = await getUserCreditBalance(params.userId);
  const nextBalance = Math.max(0, (current?.creditBalance ?? 0) - creditsUsed);

  const { error: updateErr } = await admin
    .from("profiles")
    .update({
      credit_balance: nextBalance,
      updated_at: new Date().toISOString(),
    })
    .eq("id", params.userId);

  if (updateErr) {
    console.error("deductCredits profile update failed:", updateErr.message);
  }

  const { error: insertErr } = await admin.from("credit_ledger").insert({
    user_id: params.userId,
    project_id: safeProjectId,
    provider: params.provider,
    model: params.model,
    input_tokens: Math.max(0, Math.round(params.inputTokens)),
    output_tokens: Math.max(0, Math.round(params.outputTokens)),
    credits_delta: -creditsUsed,
  });

  if (insertErr) {
    console.error("deductCredits ledger insert failed:", insertErr.message);
  }

  return { creditsUsed, remainingBalance: nextBalance };
}

export async function upgradeUserToPro(params: {
  userId: string;
  plan?: "hosting" | "pro";
  stripeCustomerId?: string | null;
  stripeSubscriptionId?: string | null;
  creditsToGrant?: number;
}): Promise<void> {
  const admin = createAdminSupabaseClient();
  if (!admin) return;

  const targetPlan = params.plan === "hosting" ? "hosting" : "pro";
  const grant =
    params.creditsToGrant ??
    (targetPlan === "hosting" ? HOSTING_MONTHLY_CREDITS : PRO_MONTHLY_CREDITS);
  const reason =
    targetPlan === "hosting" ? "stripe_hosting_plan" : "stripe_pro_plan";

  const { error: planErr } = await admin
    .from("profiles")
    .update({
      plan: targetPlan,
      stripe_customer_id: params.stripeCustomerId ?? undefined,
      stripe_subscription_id: params.stripeSubscriptionId ?? undefined,
      subscription_status: "active",
      updated_at: new Date().toISOString(),
    })
    .eq("id", params.userId);

  // If migration 004 hasn't widened the CHECK constraint yet, fall back to 'pro' so paid user isn't left on 'free'
  if (planErr && targetPlan === "hosting") {
    await admin
      .from("profiles")
      .update({
        plan: "pro",
        stripe_customer_id: params.stripeCustomerId ?? undefined,
        stripe_subscription_id: params.stripeSubscriptionId ?? undefined,
        subscription_status: "active",
        updated_at: new Date().toISOString(),
      })
      .eq("id", params.userId);
  }

  const { error: rpcErr } = await admin.rpc("grant_user_credits", {
    p_user_id: params.userId,
    p_credits: grant,
    p_reason: reason,
  });

  if (rpcErr) {
    const current = await getUserCreditBalance(params.userId);
    await admin
      .from("profiles")
      .update({
        credit_balance: (current?.creditBalance ?? 0) + grant,
        updated_at: new Date().toISOString(),
      })
      .eq("id", params.userId);

    await admin.from("credit_ledger").insert({
      user_id: params.userId,
      project_id: null,
      provider: "billing",
      model: reason,
      input_tokens: 0,
      output_tokens: 0,
      credits_delta: grant,
    });
  }
}

export async function grantOneTimeCredits(params: {
  userId: string;
  credits: number;
  reason?: string;
  stripeCustomerId?: string | null;
}): Promise<void> {
  const admin = createAdminSupabaseClient();
  if (!admin || params.credits <= 0) return;

  const reason = params.reason || "stripe_credit_topup";
  if (params.stripeCustomerId) {
    await admin
      .from("profiles")
      .update({
        stripe_customer_id: params.stripeCustomerId,
        updated_at: new Date().toISOString(),
      })
      .eq("id", params.userId)
      .is("stripe_customer_id", null);
  }

  const { error: rpcErr } = await admin.rpc("grant_user_credits", {
    p_user_id: params.userId,
    p_credits: params.credits,
    p_reason: reason,
  });

  if (rpcErr) {
    const current = await getUserCreditBalance(params.userId);
    await admin
      .from("profiles")
      .update({
        credit_balance: (current?.creditBalance ?? 0) + params.credits,
        updated_at: new Date().toISOString(),
      })
      .eq("id", params.userId);

    await admin.from("credit_ledger").insert({
      user_id: params.userId,
      project_id: null,
      provider: "billing",
      model: reason,
      input_tokens: 0,
      output_tokens: 0,
      credits_delta: params.credits,
    });
  }
}
