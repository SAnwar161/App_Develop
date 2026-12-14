import { NextResponse } from "next/server";
import { getAdminAccess } from "@/lib/admin/auth";
import { getUserCreditBalance } from "@/lib/billing/credits";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export async function GET() {
  const supabase = await createServerSupabaseClient();
  if (!supabase) {
    return NextResponse.json(
      {
        supabaseConfigured: false,
        authenticated: false,
        userId: null,
        email: null,
        creditBalance: null,
        plan: "free",
        isAdmin: false,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json(
      {
        supabaseConfigured: true,
        authenticated: false,
        userId: null,
        email: null,
        creditBalance: null,
        plan: "free",
        isAdmin: false,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  }

  const [balance, admin] = await Promise.all([
    getUserCreditBalance(user.id),
    getAdminAccess(),
  ]);

  return NextResponse.json(
    {
      supabaseConfigured: true,
      authenticated: true,
      userId: user.id,
      email: user.email ?? null,
      creditBalance: balance?.creditBalance ?? null,
      plan: balance?.plan ?? "free",
      isAdmin: admin.isAdmin,
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}
