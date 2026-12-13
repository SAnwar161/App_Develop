import { NextResponse } from "next/server";
import { getProviderStatus } from "@/lib/ai/models";
import { isNeonConfigured } from "@/lib/deploy/neon";
import { isVercelConfigured } from "@/lib/deploy/vercel";
import { isE2BConfigured } from "@/lib/sandbox/e2b";
import { isSupabaseAdminConfigured } from "@/lib/supabase/admin";
import { isSupabaseConfigured } from "@/lib/supabase/config";

export async function GET() {
  const ai = getProviderStatus();
  return NextResponse.json({
    ok: true,
    timestamp: new Date().toISOString(),
    integrations: {
      gemini: ai.hasGemini,
      groqOrGrok: ai.hasGrok,
      secondaryProvider: ai.secondaryKind,
      supabase: isSupabaseConfigured(),
      supabaseAdmin: isSupabaseAdminConfigured(),
      e2b: isE2BConfigured(),
      e2bPrewarmedTemplate: Boolean(process.env.E2B_TEMPLATE_ID),
      vercelDeploy: isVercelConfigured(),
      cronSecret: Boolean(process.env.CRON_SECRET),
      stripe: Boolean(process.env.STRIPE_SECRET_KEY),
      neonAutoDb: isNeonConfigured(),
      customSubdomains: Boolean(process.env.VERCEL_ROOT_DOMAIN),
    },
  });
}
