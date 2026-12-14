import { NextResponse } from "next/server";
import { z } from "zod";
import { createServerSupabaseClient } from "@/lib/supabase/server";

const createProjectSchema = z.object({
  name: z.string().min(1).max(120),
  initialPrompt: z.string().min(3),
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
  const supabase = await createServerSupabaseClient();
  if (!supabase) {
    return NextResponse.json({ projects: [], mode: "local" });
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ projects: [], mode: "unauthenticated" });
  }

  const { data, error } = await supabase
    .from("projects")
    .select("id, name, initial_prompt, status, preview_url, deploy_url, updated_at")
    .order("updated_at", { ascending: false });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ projects: data ?? [], mode: "supabase" });
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const parsed = createProjectSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid project payload." },
        { status: 400 }
      );
    }

    const supabase = await createServerSupabaseClient();
    if (!supabase) {
      return NextResponse.json({
        mode: "local",
        project: {
          id: `local-${Date.now()}`,
          name: parsed.data.name,
          initial_prompt: parsed.data.initialPrompt,
          status: "interviewing",
          preview_url: null,
          deploy_url: null,
          updated_at: new Date().toISOString(),
        },
      });
    }

    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({
        mode: "local",
        project: {
          id: `local-${Date.now()}`,
          name: parsed.data.name,
          initial_prompt: parsed.data.initialPrompt,
          status: "interviewing",
          preview_url: null,
          deploy_url: null,
          updated_at: new Date().toISOString(),
        },
      });
    }

    const { data, error } = await supabase
      .from("projects")
      .insert({
        user_id: user.id,
        name: parsed.data.name,
        initial_prompt: parsed.data.initialPrompt,
        spec_json: { appType: parsed.data.appType },
        status: "interviewing",
      })
      .select("id, name, initial_prompt, status, preview_url, deploy_url, updated_at")
      .single();

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    return NextResponse.json({ mode: "supabase", project: data }, { status: 201 });
  } catch (error) {
    console.error("Projects POST error:", error);
    return NextResponse.json(
      { error: "Unable to create project." },
      { status: 500 }
    );
  }
}
