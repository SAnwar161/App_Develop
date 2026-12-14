import { NextResponse } from "next/server";
import { z } from "zod";
import { isNeonConfigured, provisionNeonDatabase } from "@/lib/deploy/neon";
import {
  assignCustomSubdomainAlias,
  bindCustomDomainAliasToDeployment,
  collectSandboxFilesForVercel,
  deleteSingleAppDeployment,
  deployAppToUserProject,
  ensureUserVercelProject,
  getVercelDeploymentStatus,
  isPostgresUrl,
  isVercelConfigured,
} from "@/lib/deploy/vercel";
import { connectExistingSandbox, isE2BConfigured } from "@/lib/sandbox/e2b";
import { getProjectEnvMap } from "@/lib/env/project-env";
import { getRuntimeAiProxyEnv } from "@/lib/runtime/ai-proxy";
import {
  requireAuthenticatedUser,
  UUID_REGEX,
  verifyProjectAndSandboxOwnership,
} from "@/lib/auth/api-guard";

export const maxDuration = 120;

const deployPostSchema = z.object({
  projectId: z.string().min(1),
  sandboxId: z.string().min(1),
  appName: z.string().min(1).default("AppForge App"),
  databaseUrl: z.string().optional(),
});

const deployDeleteSchema = z.object({
  projectId: z.string().min(1),
  deploymentId: z.string().min(1),
});

export async function POST(request: Request) {
  const auth = await requireAuthenticatedUser(
    "Please sign in to deploy your app to Vercel."
  );
  if (!auth.ok) return auth.response;

  if (!isVercelConfigured()) {
    return NextResponse.json(
      { error: "VERCEL_API_TOKEN is not configured in environment variables." },
      { status: 400 }
    );
  }
  if (!isE2BConfigured()) {
    return NextResponse.json(
      { error: "E2B_API_KEY is not configured in environment variables." },
      { status: 400 }
    );
  }

  try {
    const body = await request.json();
    const parsed = deployPostSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid deploy request payload." },
        { status: 400 }
      );
    }

    const { projectId, sandboxId, appName } = parsed.data;
    let resolvedDbUrl = parsed.data.databaseUrl?.trim() || "";

    const ownership = await verifyProjectAndSandboxOwnership({
      supabase: auth.supabase,
      userId: auth.userId,
      isAdmin: auth.isAdmin,
      projectId,
      sandboxId,
    });
    if (!ownership.ok) return ownership.response;

    // 1. Connect to live E2B sandbox
    const session = await connectExistingSandbox(sandboxId);
    if (!session) {
      return NextResponse.json(
        { error: "Sandbox expired. Reload the workspace before deploying." },
        { status: 404 }
      );
    }

    // 2. Auto-provision a persistent Neon Postgres branch if configured and user didn't supply a custom DB URL
    if (!resolvedDbUrl && isNeonConfigured()) {
      const neonUri = await provisionNeonDatabase(projectId);
      if (neonUri) {
        resolvedDbUrl = neonUri;
      }
    }

    const usePostgres = isPostgresUrl(resolvedDbUrl);

    // 3. Resolve user's single Vercel Project
    const supabase = auth.supabase;
    const authedUserId = auth.userId;
    let existingVercelProjectId: string | null = null;

    if (supabase && authedUserId) {
      const { data: profile } = await supabase
        .from("profiles")
        .select("vercel_project_id")
        .eq("id", authedUserId)
        .single();
      existingVercelProjectId = profile?.vercel_project_id ?? null;
    }

    const ownerKey = authedUserId ?? "local-dev";
    const userProject = await ensureUserVercelProject(
      ownerKey,
      existingVercelProjectId
    );

    if (supabase && authedUserId) {
      await supabase
        .from("profiles")
        .update({
          vercel_project_id: userProject.projectId,
          vercel_project_name: userProject.projectName,
          updated_at: new Date().toISOString(),
        })
        .eq("id", authedUserId);
    }

    // 4. Load per-app env vars + built-in AI proxy credentials, upload files & deploy
    const projectEnvVars = await getProjectEnvMap(projectId);
    const runtimeProxyEnv = getRuntimeAiProxyEnv(
      projectId,
      new URL(request.url).origin
    );
    const mergedDeployEnv = {
      ...runtimeProxyEnv,
      ...projectEnvVars,
    };
    const files = await collectSandboxFilesForVercel(session.sandbox, {
      convertPrismaToPostgres: usePostgres,
    });
    const deployment = await deployAppToUserProject({
      vercelProjectId: userProject.projectId,
      vercelProjectName: userProject.projectName,
      appId: projectId,
      appName,
      files,
      databaseUrl: resolvedDbUrl || undefined,
      envVars: mergedDeployEnv,
    });

    if (supabase && authedUserId && UUID_REGEX.test(projectId)) {
      await supabase
        .from("projects")
        .update({
          vercel_deployment_id: deployment.deploymentId,
          deploy_url: deployment.deployUrl,
          has_prod_db: usePostgres,
          status: deployment.readyState === "READY" ? "deployed" : "building",
          updated_at: new Date().toISOString(),
        })
        .eq("id", projectId)
        .eq("user_id", authedUserId);
    }

    return NextResponse.json({
      ok: true,
      vercelProjectId: userProject.projectId,
      vercelProjectName: userProject.projectName,
      deploymentId: deployment.deploymentId,
      deployUrl: deployment.deployUrl,
      readyState: deployment.readyState,
      inspectorUrl: deployment.inspectorUrl,
      fileCount: files.length,
      envVarCount: Object.keys(projectEnvVars).length,
      prodDatabase: usePostgres ? "postgresql" : "ephemeral-sqlite",
    });
  } catch (error) {
    console.error("Deploy POST error:", error);
    return NextResponse.json(
      {
        error:
          error instanceof Error ? error.message : "Failed to deploy to Vercel.",
      },
      { status: 500 }
    );
  }
}

export async function GET(request: Request) {
  const auth = await requireAuthenticatedUser(
    "Please sign in to check deployment status."
  );
  if (!auth.ok) return auth.response;

  if (!isVercelConfigured()) {
    return NextResponse.json(
      { error: "VERCEL_API_TOKEN is not configured." },
      { status: 400 }
    );
  }

  const { searchParams } = new URL(request.url);
  const deploymentId = searchParams.get("deploymentId")?.trim();
  const projectId = searchParams.get("projectId")?.trim();

  if (!deploymentId) {
    return NextResponse.json(
      { error: "Missing deploymentId query parameter." },
      { status: 400 }
    );
  }

  if (projectId) {
    const ownership = await verifyProjectAndSandboxOwnership({
      supabase: auth.supabase,
      userId: auth.userId,
      isAdmin: auth.isAdmin,
      projectId,
    });
    if (!ownership.ok) return ownership.response;
  }

  try {
    const status = await getVercelDeploymentStatus(deploymentId);
    let finalUrl = status.deployUrl;
    let aliasUrl: string | null = null;

    if (
      projectId &&
      UUID_REGEX.test(projectId) &&
      (status.readyState === "READY" || status.readyState === "ERROR")
    ) {
      const supabase = auth.supabase;
      const userId = auth.userId;
      if (supabase && userId) {
        if (status.readyState === "READY") {
          const [{ data: profile }, { data: proj }] = await Promise.all([
            supabase
              .from("profiles")
              .select("vercel_project_id")
              .eq("id", userId)
              .single(),
            supabase
              .from("projects")
              .select("name, spec_json")
              .eq("id", projectId)
              .eq("user_id", userId)
              .single(),
          ]);

          const savedCustomDomain =
            proj?.spec_json &&
            typeof proj.spec_json === "object" &&
            typeof (proj.spec_json as Record<string, unknown>).customDomain ===
              "string"
              ? ((proj.spec_json as Record<string, unknown>)
                  .customDomain as string)
              : null;

          if (savedCustomDomain) {
            const bound = await bindCustomDomainAliasToDeployment({
              deploymentId,
              domain: savedCustomDomain,
            });
            if (bound) {
              aliasUrl = `https://${savedCustomDomain}`;
              finalUrl = aliasUrl;
            }
          } else if (
            process.env.VERCEL_ROOT_DOMAIN &&
            profile?.vercel_project_id &&
            proj?.name
          ) {
            aliasUrl = await assignCustomSubdomainAlias({
              vercelProjectId: profile.vercel_project_id,
              deploymentId,
              appName: proj.name,
              appId: projectId,
            });
            if (aliasUrl) finalUrl = aliasUrl;
          }
        }

        await supabase
          .from("projects")
          .update({
            deploy_url: finalUrl,
            deploy_alias: aliasUrl ?? undefined,
            status: status.readyState === "READY" ? "deployed" : "error",
            updated_at: new Date().toISOString(),
          })
          .eq("id", projectId)
          .eq("user_id", userId);
      }
    }

    return NextResponse.json({
      ...status,
      deployUrl: finalUrl,
      aliasUrl,
    });
  } catch (error) {
    console.error("Deploy GET status error:", error);
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Failed to check Vercel deployment status.",
      },
      { status: 500 }
    );
  }
}

export async function DELETE(request: Request) {
  const auth = await requireAuthenticatedUser(
    "Please sign in to delete deployments."
  );
  if (!auth.ok) return auth.response;

  if (!isVercelConfigured()) {
    return NextResponse.json(
      { error: "VERCEL_API_TOKEN is not configured." },
      { status: 400 }
    );
  }

  try {
    const body = await request.json();
    const parsed = deployDeleteSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid delete payload." },
        { status: 400 }
      );
    }

    const { projectId, deploymentId } = parsed.data;
    const ownership = await verifyProjectAndSandboxOwnership({
      supabase: auth.supabase,
      userId: auth.userId,
      isAdmin: auth.isAdmin,
      projectId,
    });
    if (!ownership.ok) return ownership.response;

    if (
      ownership.project?.vercel_deployment_id &&
      ownership.project.vercel_deployment_id !== deploymentId &&
      !auth.isAdmin
    ) {
      return NextResponse.json(
        { error: "Deployment does not belong to this project." },
        { status: 403 }
      );
    }

    await deleteSingleAppDeployment(deploymentId);

    if (UUID_REGEX.test(projectId) && auth.supabase && auth.userId) {
      await auth.supabase
        .from("projects")
        .update({
          vercel_deployment_id: null,
          deploy_alias: null,
          deploy_url: null,
          status: "ready",
          updated_at: new Date().toISOString(),
        })
        .eq("id", projectId)
        .eq("user_id", auth.userId);
    }

    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("Deploy DELETE error:", error);
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Failed to delete Vercel deployment.",
      },
      { status: 500 }
    );
  }
}
