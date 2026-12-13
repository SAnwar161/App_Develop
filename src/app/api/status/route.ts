import { NextResponse } from "next/server";
import { getProviderStatus } from "@/lib/ai/models";
import { isSupabaseConfigured } from "@/lib/supabase/config";

export async function GET() {
  const ai = getProviderStatus();
  return NextResponse.json({
    gemini: ai.hasGemini,
    grok: ai.hasGrok,
    supabase: isSupabaseConfigured(),
    e2b: Boolean(process.env.E2B_API_KEY),
    vercel: Boolean(process.env.VERCEL_API_TOKEN),
  });
}
