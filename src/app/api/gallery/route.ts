import { NextResponse } from "next/server";
import { z } from "zod";
import { VALID_APP_TYPES, type AppBuildType } from "@/lib/app-types";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export interface GalleryItem {
  id: string;
  name: string;
  prompt: string;
  appType: AppBuildType;
  deployUrl: string | null;
  remixCount: number;
  updatedAt: string;
  source: "community" | "featured";
}

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const remixSchema = z.object({
  sourceProjectId: z.string().optional(),
  name: z.string().min(1).max(120),
  prompt: z.string().min(3).max(4000),
  appType: z
    .enum([
      "web-app",
      "mobile-app",
      "ai-agent",
      "saas-app",
      "dashboard",
      "landing-page",
      "game-2d-3d",
    ])
    .default("web-app"),
});

export async function GET() {
  const admin = createAdminSupabaseClient();
  if (!admin) {
    return NextResponse.json({ items: [] });
  }

  const { data, error } = await admin
    .from("projects")
    .select("id, name, initial_prompt, deploy_url, spec_json, updated_at")
    .order("updated_at", { ascending: false })
    .limit(120);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const items: GalleryItem[] = [];
  for (const row of data ?? []) {
    const spec =
      row.spec_json && typeof row.spec_json === "object"
        ? (row.spec_json as Record<string, unknown>)
        : {};
    if (spec.isPublic !== true) continue;

    const rawType = typeof spec.appType === "string" ? spec.appType : "web-app";
    const appType: AppBuildType = VALID_APP_TYPES.includes(
      rawType as AppBuildType
    )
      ? (rawType as AppBuildType)
      : "web-app";

    items.push({
      id: row.id,
      name: row.name,
      prompt: row.initial_prompt,
      appType,
      deployUrl: row.deploy_url ?? null,
      remixCount: typeof spec.remixCount === "number" ? spec.remixCount : 0,
      updatedAt: row.updated_at,
      source: "community",
    });
  }

  return NextResponse.json({ items });
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const parsed = remixSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid remix payload." },
        { status: 400 }
      );
    }

    const { sourceProjectId, name, prompt, appType } = parsed.data;
    const remixName = name.toLowerCase().includes("remix")
      ? name.slice(0, 120)
      : `${name} (Remix)`.slice(0, 120);

    // Block free remixing of any paid Marketplace app + increment remixCount on free community projects
    if (sourceProjectId && UUID_REGEX.test(sourceProjectId)) {
      const admin = createAdminSupabaseClient();
      if (admin) {
        const { data: paidListing } = await admin
          .from("marketplace_listings")
          .select("id, price_cents, listing_type")
          .eq("project_id", sourceProjectId)
          .eq("status", "published")
          .gt("price_cents", 0)
          .maybeSingle();

        if (paidListing && paidListing.listing_type !== "free") {
          return NextResponse.json(
            {
              error:
                "This is a paid Marketplace app. Purchase it on the Marketplace page to unlock and clone.",
            },
            { status: 402 }
          );
        }

        const { data: src } = await admin
          .from("projects")
          .select("spec_json")
          .eq("id", sourceProjectId)
          .single();
        if (src?.spec_json && typeof src.spec_json === "object") {
          const nextSpec = { ...(src.spec_json as Record<string, unknown>) };
          const prevCount =
            typeof nextSpec.remixCount === "number" ? nextSpec.remixCount : 0;
          nextSpec.remixCount = prevCount + 1;
          await admin
            .from("projects")
            .update({ spec_json: nextSpec })
            .eq("id", sourceProjectId);
        }
      }
    }

    // Create new remixed project for the signed-in user (or local session if guest)
    const supabase = await createServerSupabaseClient();
    if (supabase) {
      const {
        data: { user },
      } = await supabase.auth.getUser();

      if (user) {
        const { data, error } = await supabase
          .from("projects")
          .insert({
            user_id: user.id,
            name: remixName,
            initial_prompt: prompt,
            spec_json: {
              appType,
              remixedFrom: sourceProjectId || null,
            },
            status: "interviewing",
          })
          .select("id, name, initial_prompt")
          .single();

        if (!error && data) {
          return NextResponse.json({
            ok: true,
            mode: "supabase",
            projectId: data.id,
            name: data.name,
            prompt: data.initial_prompt,
            appType,
          });
        }
      }
    }

    return NextResponse.json({
      ok: true,
      mode: "local",
      projectId: `local-${Date.now()}`,
      name: remixName,
      prompt,
      appType,
    });
  } catch (error) {
    console.error("Gallery remix error:", error);
    return NextResponse.json(
      {
        error: error instanceof Error ? error.message : "Failed to remix app.",
      },
      { status: 500 }
    );
  }
}
