import { NextResponse } from "next/server";
import { z } from "zod";
import { VALID_APP_TYPES, type AppBuildType } from "@/lib/app-types";
import {
  requireAuthenticatedUser,
  UUID_REGEX,
  verifyProjectAndSandboxOwnership,
} from "@/lib/auth/api-guard";

const upsertListingSchema = z.object({
  projectId: z.string().regex(UUID_REGEX, "Invalid project ID"),
  title: z.string().trim().min(2).max(120),
  tagline: z.string().trim().max(180).default(""),
  description: z.string().trim().max(2500).default(""),
  listingType: z.enum(["free", "one_time"]).default("one_time"),
  priceUsd: z.number().min(0).max(999).default(19),
  supportEmail: z.string().trim().email().optional().or(z.literal("")),
  tags: z.array(z.string().trim().min(1).max(24)).max(6).default([]),
});

export async function GET(request: Request) {
  const auth = await requireAuthenticatedUser(
    "Please sign in to inspect your marketplace listing."
  );
  if (!auth.ok) return auth.response;

  if (!auth.isAdmin) {
    return NextResponse.json(
      { error: "Only platform administrators can manage Marketplace listings." },
      { status: 403 }
    );
  }

  const { searchParams } = new URL(request.url);
  const projectId = searchParams.get("projectId")?.trim() || "";
  if (!UUID_REGEX.test(projectId) || !auth.supabase || !auth.userId) {
    return NextResponse.json({ listing: null, connectOnboarded: false });
  }

  const [{ data: listing, error }, { data: profile }] = await Promise.all([
    auth.supabase
      .from("marketplace_listings")
      .select("*")
      .eq("project_id", projectId)
      .eq("seller_id", auth.userId)
      .maybeSingle(),
    auth.supabase
      .from("profiles")
      .select("stripe_connect_onboarded, email")
      .eq("id", auth.userId)
      .single(),
  ]);

  if (error) {
    return NextResponse.json({
      migrationRequired: true,
      listing: null,
      connectOnboarded: false,
      defaultEmail: profile?.email ?? null,
    });
  }

  return NextResponse.json({
    migrationRequired: false,
    listing: listing ?? null,
    connectOnboarded: Boolean(profile?.stripe_connect_onboarded),
    defaultEmail: profile?.email ?? null,
  });
}

export async function POST(request: Request) {
  const auth = await requireAuthenticatedUser(
    "Please sign in to publish your app on the Marketplace."
  );
  if (!auth.ok) return auth.response;

  if (!auth.isAdmin) {
    return NextResponse.json(
      { error: "Only platform administrators can publish apps to the Marketplace." },
      { status: 403 }
    );
  }

  if (!auth.supabase || !auth.userId) {
    return NextResponse.json(
      { error: "Supabase is required to publish marketplace listings." },
      { status: 400 }
    );
  }

  const body = await request.json().catch(() => null);
  const parsed = upsertListingSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error:
          parsed.error.issues[0]?.message || "Invalid marketplace listing data.",
      },
      { status: 400 }
    );
  }

  const input = parsed.data;
  const ownership = await verifyProjectAndSandboxOwnership({
    supabase: auth.supabase,
    userId: auth.userId,
    isAdmin: auth.isAdmin,
    projectId: input.projectId,
  });
  if (!ownership.ok) return ownership.response;

  const priceCents =
    input.listingType === "free" ? 0 : Math.round(input.priceUsd * 100);
  if (input.listingType === "one_time" && priceCents < 100) {
    return NextResponse.json(
      { error: "Paid listings must be priced at least $1.00." },
      { status: 400 }
    );
  }

  const { data: proj } = await auth.supabase
    .from("projects")
    .select("id, name, initial_prompt, deploy_url, preview_url, snapshot_key, spec_json")
    .eq("id", input.projectId)
    .eq("user_id", auth.userId)
    .single();

  if (!proj) {
    return NextResponse.json({ error: "Project not found." }, { status: 404 });
  }

  if (input.listingType === "one_time" && !proj.deploy_url && !proj.snapshot_key) {
    return NextResponse.json(
      {
        error:
          "Save a cloud snapshot or deploy your app live before listing it for sale so buyers receive a complete working app.",
      },
      { status: 400 }
    );
  }

  const specObj =
    proj.spec_json && typeof proj.spec_json === "object"
      ? { ...(proj.spec_json as Record<string, unknown>) }
      : {};
  const rawType = typeof specObj.appType === "string" ? specObj.appType : "web-app";
  const appType: AppBuildType = VALID_APP_TYPES.includes(rawType as AppBuildType)
    ? (rawType as AppBuildType)
    : "web-app";

  const { data: saved, error: upsertErr } = await auth.supabase
    .from("marketplace_listings")
    .upsert(
      {
        project_id: input.projectId,
        seller_id: auth.userId,
        title: input.title,
        tagline: input.tagline || proj.initial_prompt.slice(0, 140),
        description: input.description || proj.initial_prompt,
        app_type: appType,
        listing_type: input.listingType,
        price_cents: priceCents,
        preview_url: proj.deploy_url || proj.preview_url || null,
        support_email: input.supportEmail || auth.userEmail || null,
        tags: input.tags,
        status: "published",
        updated_at: new Date().toISOString(),
      },
      { onConflict: "project_id" }
    )
    .select("*")
    .single();

  if (upsertErr) {
    return NextResponse.json(
      {
        error: upsertErr.message.includes("marketplace_listings")
          ? "Run migration 005_marketplace.sql in Supabase SQL Editor first to enable Marketplace listings."
          : upsertErr.message,
      },
      { status: 500 }
    );
  }

  // Keep project spec_json synced with marketplace metadata
  specObj.isPublic = input.listingType === "free";
  specObj.marketplaceListed = true;
  specObj.marketplacePriceCents = priceCents;
  await auth.supabase
    .from("projects")
    .update({
      spec_json: specObj,
      updated_at: new Date().toISOString(),
    })
    .eq("id", input.projectId)
    .eq("user_id", auth.userId);

  return NextResponse.json({ ok: true, listing: saved });
}

export async function DELETE(request: Request) {
  const auth = await requireAuthenticatedUser(
    "Please sign in to unlist a marketplace item."
  );
  if (!auth.ok) return auth.response;

  if (!auth.isAdmin) {
    return NextResponse.json(
      { error: "Only platform administrators can remove Marketplace listings." },
      { status: 403 }
    );
  }

  const { searchParams } = new URL(request.url);
  const projectId = searchParams.get("projectId")?.trim() || "";
  if (!UUID_REGEX.test(projectId) || !auth.supabase || !auth.userId) {
    return NextResponse.json({ error: "Invalid project ID." }, { status: 400 });
  }

  const { error } = await auth.supabase
    .from("marketplace_listings")
    .update({ status: "archived", updated_at: new Date().toISOString() })
    .eq("project_id", projectId)
    .eq("seller_id", auth.userId);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const { data: proj } = await auth.supabase
    .from("projects")
    .select("spec_json")
    .eq("id", projectId)
    .eq("user_id", auth.userId)
    .single();
  if (proj) {
    const specObj =
      proj.spec_json && typeof proj.spec_json === "object"
        ? { ...(proj.spec_json as Record<string, unknown>) }
        : {};
    specObj.marketplaceListed = false;
    delete specObj.marketplacePriceCents;
    await auth.supabase
      .from("projects")
      .update({ spec_json: specObj })
      .eq("id", projectId)
      .eq("user_id", auth.userId);
  }

  return NextResponse.json({ ok: true });
}
