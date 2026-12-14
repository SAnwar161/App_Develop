import { NextResponse } from "next/server";
import { z } from "zod";
import {
  requireAuthenticatedUser,
  UUID_REGEX,
  verifyProjectAndSandboxOwnership,
} from "@/lib/auth/api-guard";
import {
  CUSTOM_DOMAIN_GATE_MESSAGE,
  getUserPlanAccess,
} from "@/lib/billing/plan-access";
import {
  attachCustomDomainToProject,
  getCustomDomainStatus,
  isVercelConfigured,
  normalizeCustomDomain,
  removeCustomDomainFromVercel,
  verifyCustomDomainOnVercel,
} from "@/lib/deploy/vercel";

interface RouteContext {
  params: Promise<{ id: string }>;
}

const domainPostSchema = z.object({
  action: z.enum(["connect", "verify"]).default("connect"),
  domain: z.string().min(3).max(253).optional(),
});

export async function GET(_request: Request, context: RouteContext) {
  const auth = await requireAuthenticatedUser(
    "Please sign in to manage custom domains."
  );
  if (!auth.ok) return auth.response;

  const { id: projectId } = await context.params;
  if (!UUID_REGEX.test(projectId) || !auth.supabase || !auth.userId) {
    return NextResponse.json({
      domain: null,
      status: null,
      canUseCustomDomain: false,
      vercelConfigured: isVercelConfigured(),
      hasDeployment: false,
    });
  }

  const ownership = await verifyProjectAndSandboxOwnership({
    supabase: auth.supabase,
    userId: auth.userId,
    isAdmin: auth.isAdmin,
    projectId,
  });
  if (!ownership.ok) return ownership.response;

  const [access, { data: proj }, { data: profile }] = await Promise.all([
    getUserPlanAccess(),
    auth.supabase
      .from("projects")
      .select("spec_json, vercel_deployment_id")
      .eq("id", projectId)
      .single(),
    auth.supabase
      .from("profiles")
      .select("vercel_project_id")
      .eq("id", auth.userId)
      .single(),
  ]);

  const savedDomain =
    proj?.spec_json &&
    typeof proj.spec_json === "object" &&
    typeof (proj.spec_json as Record<string, unknown>).customDomain === "string"
      ? ((proj.spec_json as Record<string, unknown>).customDomain as string)
      : null;

  let domainStatus = null;
  if (savedDomain && profile?.vercel_project_id && isVercelConfigured()) {
    try {
      domainStatus = await getCustomDomainStatus({
        vercelProjectId: profile.vercel_project_id,
        domain: savedDomain,
      });
    } catch (err) {
      console.warn("Failed fetching custom domain status:", err);
    }
  }

  return NextResponse.json({
    domain: savedDomain,
    status: domainStatus,
    canUseCustomDomain: access.canUseCustomDomain,
    vercelConfigured: isVercelConfigured(),
    hasDeployment: Boolean(proj?.vercel_deployment_id),
  });
}

export async function POST(request: Request, context: RouteContext) {
  const auth = await requireAuthenticatedUser(
    "Please sign in to connect a custom domain."
  );
  if (!auth.ok) return auth.response;

  const access = await getUserPlanAccess();
  if (!access.canUseCustomDomain) {
    return NextResponse.json(
      { error: CUSTOM_DOMAIN_GATE_MESSAGE, code: "PLAN_REQUIRED" },
      { status: 403 }
    );
  }

  if (!isVercelConfigured()) {
    return NextResponse.json(
      { error: "VERCEL_API_TOKEN is not configured." },
      { status: 400 }
    );
  }

  const { id: projectId } = await context.params;
  if (!UUID_REGEX.test(projectId) || !auth.supabase || !auth.userId) {
    return NextResponse.json(
      { error: "Invalid project ID." },
      { status: 400 }
    );
  }

  const ownership = await verifyProjectAndSandboxOwnership({
    supabase: auth.supabase,
    userId: auth.userId,
    isAdmin: auth.isAdmin,
    projectId,
  });
  if (!ownership.ok) return ownership.response;

  const body = await request.json().catch(() => null);
  const parsed = domainPostSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid custom domain request." },
      { status: 400 }
    );
  }

  const [{ data: proj }, { data: profile }] = await Promise.all([
    auth.supabase
      .from("projects")
      .select("spec_json, vercel_deployment_id")
      .eq("id", projectId)
      .single(),
    auth.supabase
      .from("profiles")
      .select("vercel_project_id")
      .eq("id", auth.userId)
      .single(),
  ]);

  if (!profile?.vercel_project_id || !proj?.vercel_deployment_id) {
    return NextResponse.json(
      {
        error:
          "Deploy your app to Vercel first before attaching a custom domain.",
      },
      { status: 400 }
    );
  }

  const existingSpec =
    proj.spec_json && typeof proj.spec_json === "object"
      ? { ...(proj.spec_json as Record<string, unknown>) }
      : {};
  const existingDomain =
    typeof existingSpec.customDomain === "string"
      ? existingSpec.customDomain
      : null;

  const rawDomain = parsed.data.domain || existingDomain || "";
  const domain = normalizeCustomDomain(rawDomain);
  if (!domain) {
    return NextResponse.json(
      {
        error:
          "Enter a valid domain such as app.yourdomain.com or yourdomain.com (vercel.app subdomains are not allowed).",
      },
      { status: 400 }
    );
  }

  try {
    const status =
      parsed.data.action === "verify"
        ? await verifyCustomDomainOnVercel({
            vercelProjectId: profile.vercel_project_id,
            deploymentId: proj.vercel_deployment_id,
            domain,
          })
        : await attachCustomDomainToProject({
            vercelProjectId: profile.vercel_project_id,
            deploymentId: proj.vercel_deployment_id,
            domain,
          });

    existingSpec.customDomain = domain;
    const updatePayload: Record<string, unknown> = {
      spec_json: existingSpec,
      updated_at: new Date().toISOString(),
    };
    if (status.verified) {
      updatePayload.deploy_alias = status.liveUrl;
      updatePayload.deploy_url = status.liveUrl;
    }

    await auth.supabase
      .from("projects")
      .update(updatePayload)
      .eq("id", projectId)
      .eq("user_id", auth.userId);

    return NextResponse.json({
      ok: true,
      domain,
      status,
    });
  } catch (error) {
    console.error("Custom domain POST error:", error);
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Could not configure custom domain on Vercel.",
      },
      { status: 500 }
    );
  }
}

export async function DELETE(_request: Request, context: RouteContext) {
  const auth = await requireAuthenticatedUser(
    "Please sign in to remove a custom domain."
  );
  if (!auth.ok) return auth.response;

  const { id: projectId } = await context.params;
  if (!UUID_REGEX.test(projectId) || !auth.supabase || !auth.userId) {
    return NextResponse.json(
      { error: "Invalid project ID." },
      { status: 400 }
    );
  }

  const ownership = await verifyProjectAndSandboxOwnership({
    supabase: auth.supabase,
    userId: auth.userId,
    isAdmin: auth.isAdmin,
    projectId,
  });
  if (!ownership.ok) return ownership.response;

  const [{ data: proj }, { data: profile }] = await Promise.all([
    auth.supabase
      .from("projects")
      .select("spec_json")
      .eq("id", projectId)
      .single(),
    auth.supabase
      .from("profiles")
      .select("vercel_project_id")
      .eq("id", auth.userId)
      .single(),
  ]);

  const existingSpec =
    proj?.spec_json && typeof proj.spec_json === "object"
      ? { ...(proj.spec_json as Record<string, unknown>) }
      : {};
  const savedDomain =
    typeof existingSpec.customDomain === "string"
      ? existingSpec.customDomain
      : null;

  if (savedDomain && profile?.vercel_project_id && isVercelConfigured()) {
    await removeCustomDomainFromVercel({
      vercelProjectId: profile.vercel_project_id,
      domain: savedDomain,
    });
  }

  delete existingSpec.customDomain;
  await auth.supabase
    .from("projects")
    .update({
      spec_json: existingSpec,
      deploy_alias: null,
      updated_at: new Date().toISOString(),
    })
    .eq("id", projectId)
    .eq("user_id", auth.userId);

  return NextResponse.json({ ok: true });
}
