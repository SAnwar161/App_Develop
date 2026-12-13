import { NextResponse } from "next/server";
import { createServerSupabaseClient } from "@/lib/supabase/server";

function sanitizeNextPath(raw: string | null): string {
  if (!raw || !raw.startsWith("/") || raw.startsWith("//")) {
    return "/dashboard";
  }
  return raw;
}

function getRedirectOrigin(request: Request, fallbackOrigin: string): string {
  const forwardedHost = request.headers.get("x-forwarded-host");
  const forwardedProto = request.headers.get("x-forwarded-proto") || "https";
  if (forwardedHost && process.env.NODE_ENV !== "development") {
    return `${forwardedProto}://${forwardedHost}`;
  }
  return fallbackOrigin;
}

export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get("code");
  const next = sanitizeNextPath(searchParams.get("next"));
  const oauthError =
    searchParams.get("error_description") || searchParams.get("error");
  const redirectOrigin = getRedirectOrigin(request, origin);

  if (oauthError) {
    return NextResponse.redirect(
      `${redirectOrigin}/login?error=${encodeURIComponent(oauthError)}`
    );
  }

  if (code) {
    const supabase = await createServerSupabaseClient();
    if (!supabase) {
      return NextResponse.redirect(
        `${redirectOrigin}/login?error=${encodeURIComponent("Supabase is not configured.")}`
      );
    }

    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) {
      return NextResponse.redirect(`${redirectOrigin}${next}`);
    }

    return NextResponse.redirect(
      `${redirectOrigin}/login?error=${encodeURIComponent(error.message)}`
    );
  }

  return NextResponse.redirect(
    `${redirectOrigin}/login?error=${encodeURIComponent("Missing OAuth authorization code.")}`
  );
}
