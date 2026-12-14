import { getAdminAccess } from "@/lib/admin/auth";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export type UserPlanTier = "free" | "hosting" | "pro";

export interface UserPlanAccess {
  userId: string | null;
  plan: UserPlanTier;
  isAdmin: boolean;
  canExportCode: boolean;
  canUseCustomDomain: boolean;
}

export const PRO_EXPORT_GATE_MESSAGE =
  "Exporting source code (ZIP, GitHub Push, and Expo Play Store / iOS packages) is a Pro Studio feature. Upgrade to Pro ($19/mo) on /billing to unlock full code ownership.";

export const CUSTOM_DOMAIN_GATE_MESSAGE =
  "Custom domains are included with Keep Apps Live ($9/mo) and Pro Studio ($19/mo). Upgrade on /billing to connect your own domain.";

/**
 * Resolves the current user's subscription tier and feature permissions.
 * Pro subscribers and platform admins (owner) can export ZIP, push to GitHub, and export Expo store packages.
 * Hosting ($9/mo), Pro ($19/mo), and admins can connect custom domains.
 */
export async function getUserPlanAccess(): Promise<UserPlanAccess> {
  const supabase = await createServerSupabaseClient();
  if (!supabase) {
    // Local dev without Supabase configured
    return {
      userId: null,
      plan: "free",
      isAdmin: true,
      canExportCode: true,
      canUseCustomDomain: true,
    };
  }

  const [{ data: authData }, adminAccess] = await Promise.all([
    supabase.auth.getUser(),
    getAdminAccess(),
  ]);

  const user = authData.user;
  if (!user) {
    return {
      userId: null,
      plan: "free",
      isAdmin: false,
      canExportCode: false,
      canUseCustomDomain: false,
    };
  }

  const { data: profile } = await supabase
    .from("profiles")
    .select("plan")
    .eq("id", user.id)
    .single();

  const rawPlan = profile?.plan ?? "free";
  const plan: UserPlanTier =
    rawPlan === "pro" || rawPlan === "hosting" ? rawPlan : "free";

  return {
    userId: user.id,
    plan,
    isAdmin: adminAccess.isAdmin,
    canExportCode: plan === "pro" || adminAccess.isAdmin,
    canUseCustomDomain:
      plan === "hosting" || plan === "pro" || adminAccess.isAdmin,
  };
}
