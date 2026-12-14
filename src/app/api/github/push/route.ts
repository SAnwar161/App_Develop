import { NextResponse } from "next/server";
import { z } from "zod";
import {
  requireAuthenticatedUser,
  UUID_REGEX,
  verifyProjectAndSandboxOwnership,
} from "@/lib/auth/api-guard";
import {
  getUserPlanAccess,
  PRO_EXPORT_GATE_MESSAGE,
} from "@/lib/billing/plan-access";
import { loadProjectEncryptedEnvVars } from "@/lib/env/project-env";
import {
  collectSandboxFilesForGitHub,
  pushSandboxToGitHub,
} from "@/lib/github/push";
import { connectExistingSandbox, isE2BConfigured } from "@/lib/sandbox/e2b";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export const maxDuration = 120;

const pushSchema = z.object({
  projectId: z.string().min(1),
  sandboxId: z.string().min(1),
  repoName: z.string().min(1).max(100),
  description: z.string().max(200).optional(),
  isPrivate: z.boolean().default(true),
  commitMessage: z.string().max(140).optional(),
  githubToken: z.string().optional(),
});

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const projectId = searchParams.get("projectId")?.trim() || "";
  let savedRepoUrl: string | null = null;

  if (UUID_REGEX.test(projectId)) {
    const supabase = await createServerSupabaseClient();
    if (supabase) {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (user) {
        const { data } = await supabase
          .from("projects")
          .select("spec_json")
          .eq("id", projectId)
          .eq("user_id", user.id)
          .single();
        if (
          data?.spec_json &&
          typeof data.spec_json === "object" &&
          typeof (data.spec_json as Record<string, unknown>).githubRepoUrl ===
            "string"
        ) {
          savedRepoUrl = (data.spec_json as Record<string, unknown>)
            .githubRepoUrl as string;
        }
      }
    }
  }

  return NextResponse.json({
    hasServerToken: Boolean(process.env.GITHUB_TOKEN?.trim()),
    savedRepoUrl,
  });
}

export async function POST(request: Request) {
  const auth = await requireAuthenticatedUser(
    "Please sign in to push your project to GitHub."
  );
  if (!auth.ok) return auth.response;

  const access = await getUserPlanAccess();
  if (!access.canExportCode) {
    return NextResponse.json(
      { error: PRO_EXPORT_GATE_MESSAGE, code: "PRO_REQUIRED" },
      { status: 403 }
    );
  }

  if (!isE2BConfigured()) {
    return NextResponse.json(
      { error: "E2B_API_KEY is not configured." },
      { status: 400 }
    );
  }

  try {
    const body = await request.json();
    const parsed = pushSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid GitHub push request." },
        { status: 400 }
      );
    }

    const token =
      parsed.data.githubToken?.trim() || process.env.GITHUB_TOKEN?.trim() || "";
    if (!token) {
      return NextResponse.json(
        {
          error:
            "Provide a GitHub Personal Access Token (with repo access) or set GITHUB_TOKEN in .env.local.",
        },
        { status: 400 }
      );
    }

    const ownership = await verifyProjectAndSandboxOwnership({
      supabase: auth.supabase,
      userId: auth.userId,
      isAdmin: auth.isAdmin,
      projectId: parsed.data.projectId,
      sandboxId: parsed.data.sandboxId,
    });
    if (!ownership.ok) return ownership.response;

    const session = await connectExistingSandbox(parsed.data.sandboxId);
    if (!session) {
      return NextResponse.json(
        { error: "Sandbox expired. Reload the workspace before pushing." },
        { status: 404 }
      );
    }

    // Collect only key names (never secret values) for .env.example
    const envMeta = await loadProjectEncryptedEnvVars(parsed.data.projectId);
    const envKeys = envMeta.map((item) => item.key);

    const files = await collectSandboxFilesForGitHub(session.sandbox, envKeys);
    const result = await pushSandboxToGitHub({
      token,
      repoName: parsed.data.repoName,
      description: parsed.data.description,
      isPrivate: parsed.data.isPrivate,
      commitMessage:
        parsed.data.commitMessage || "Push generated app from AppForge Studio",
      files,
    });

    // Save linked GitHub repo URL on the project metadata (non-fatal)
    if (UUID_REGEX.test(parsed.data.projectId)) {
      const supabase = await createServerSupabaseClient();
      if (supabase) {
        const {
          data: { user },
        } = await supabase.auth.getUser();
        if (user) {
          const { data: existing } = await supabase
            .from("projects")
            .select("spec_json")
            .eq("id", parsed.data.projectId)
            .eq("user_id", user.id)
            .single();
          const baseSpec =
            existing?.spec_json && typeof existing.spec_json === "object"
              ? { ...(existing.spec_json as Record<string, unknown>) }
              : {};
          baseSpec.githubRepoUrl = result.repoUrl;
          await supabase
            .from("projects")
            .update({
              spec_json: baseSpec,
              updated_at: new Date().toISOString(),
            })
            .eq("id", parsed.data.projectId)
            .eq("user_id", user.id);
        }
      }
    }

    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    console.error("GitHub push error:", error);
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Failed to push project to GitHub.",
      },
      { status: 500 }
    );
  }
}
