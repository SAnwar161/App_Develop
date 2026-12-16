import { NextResponse } from "next/server";
import { requireAuthenticatedUser, UUID_REGEX } from "@/lib/auth/api-guard";
import { runListingHealthCheck } from "@/lib/marketplace/health";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";

export const maxDuration = 30;

export async function POST(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  if (!UUID_REGEX.test(id)) {
    return NextResponse.json({ error: "Invalid listing ID." }, { status: 400 });
  }

  const auth = await requireAuthenticatedUser(
    "Sign in as an administrator to run app health checks."
  );
  if (!auth.ok) return auth.response;

  const admin = createAdminSupabaseClient();
  if (!admin) {
    return NextResponse.json(
      { error: "Supabase service client not configured." },
      { status: 500 }
    );
  }

  const { data: listing } = await admin
    .from("marketplace_listings")
    .select("seller_id")
    .eq("id", id)
    .single();

  if (!listing) {
    return NextResponse.json({ error: "Listing not found." }, { status: 404 });
  }

  if (!auth.isAdmin && listing.seller_id !== auth.userId) {
    return NextResponse.json(
      { error: "Only platform administrators can run manual health checks." },
      { status: 403 }
    );
  }

  const result = await runListingHealthCheck({ admin, listingId: id });
  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: 404 });
  }

  return NextResponse.json({ ok: true, report: result.report });
}
