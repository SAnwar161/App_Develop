import { createAdminSupabaseClient } from "@/lib/supabase/admin";

export const PRO_MONTHLY_CREDITS = 30_000;
export const FREE_STARTER_CREDITS = 5_000;

export function calculateCreditsFromTokens(
  inputTokens: number,
  outputTokens: number
): number {
  const total = Math.max(0, inputTokens) + Math.max(0, outputTokens);
  return Math.max(1, Math.ceil(total / 250));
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
    creditBalance: typeof data.credit_balance === "number" ? data.credit_balance : 0,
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
}): Promise<{ creditsUsed: number; remainingBalance: number | null }> {
  const creditsUsed = calculateCreditsFromTokens(
    params.inputTokens,
    params.outputTokens
  );

  const admin = createAdminSupabaseClient();
  if (!admin) {
    return { creditsUsed, remainingBalance: null };
  }

  const { data: rpcBalance, error: rpcError } = await admin.rpc(
    "deduct_user_credits",
    {
      p_user_id: params.userId,
      p_project_id: params.projectId,
      p_provider: params.provider,
      p_model: params.model,
      p_input_tokens: params.inputTokens,
      p_output_tokens: params.outputTokens,
      p_credits: creditsUsed,
    }
  );

  if (!rpcError && typeof rpcBalance === "number") {
    return { creditsUsed, remainingBalance: rpcBalance };
  }

  // Graceful fallback before migration 003 is run
  const current = await getUserCreditBalance(params.userId);
  const nextBalance = Math.max(0, (current?.creditBalance ?? 0) - creditsUsed);

  await admin
    .from("profiles")
    .update({
      credit_balance: nextBalance,
      updated_at: new Date().toISOString(),
    })
    .eq("id", params.userId);

  await admin.from("credit_ledger").insert({
    user_id: params.userId,
    project_id: params.projectId,
    provider: params.provider,
    model: params.model,
    input_tokens: params.inputTokens,
    output_tokens: params.outputTokens,
    credits_delta: -creditsUsed,
  });

  return { creditsUsed, remainingBalance: nextBalance };
}

export async function upgradeUserToPro(params: {
  userId: string;
  stripeCustomerId?: string | null;
  stripeSubscriptionId?: string | null;
  creditsToGrant?: number;
}): Promise<void> {
  const admin = createAdminSupabaseClient();
  if (!admin) return;

  const grant = params.creditsToGrant ?? PRO_MONTHLY_CREDITS;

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

  const { error: rpcErr } = await admin.rpc("grant_user_credits", {
    p_user_id: params.userId,
    p_credits: grant,
    p_reason: "stripe_pro_plan",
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
      model: "stripe_pro_plan",
      input_tokens: 0,
      output_tokens: 0,
      credits_delta: grant,
    });
  }
}
