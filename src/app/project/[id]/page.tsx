import { WorkspaceIDE } from "@/components/workspace/WorkspaceIDE";
import { VALID_APP_TYPES, type AppBuildType } from "@/lib/app-types";
import { getUserPlanAccess } from "@/lib/billing/plan-access";
import { isVercelConfigured } from "@/lib/deploy/vercel";
import { isE2BConfigured } from "@/lib/sandbox/e2b";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import type { AgentToolStep, ChatMessage, ModelChoice } from "@/lib/types";

interface ProjectPageProps {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ prompt?: string; model?: string; type?: string }>;
}

const VALID_MODELS: ModelChoice[] = [
  "auto",
  "gemini-flash",
  "gemini-pro",
  "grok-fast",
  "grok-pro",
];

export const dynamic = "force-dynamic";

export default async function ProjectPage({
  params,
  searchParams,
}: ProjectPageProps) {
  const { id } = await params;
  const query = await searchParams;

  let projectName = "New Web App";
  let initialPrompt = query.prompt ?? "";
  let initialMessages: ChatMessage[] = [];
  let initialSandboxId: string | null = null;
  let initialPreviewUrl: string | null = null;
  let initialSnapshotKey: string | null = null;
  let initialDeployUrl: string | null = null;
  let initialDeploymentId: string | null = null;
  let initialVercelProjectName: string | null = null;
  let initialCustomDomain: string | null = null;
  let initialCreditBalance: number | null = null;
  let appType: AppBuildType = VALID_APP_TYPES.includes(
    query.type as AppBuildType
  )
    ? (query.type as AppBuildType)
    : "web-app";

  const modelChoice: ModelChoice = VALID_MODELS.includes(
    query.model as ModelChoice
  )
    ? (query.model as ModelChoice)
    : "auto";

  const isUuid =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);

  if (isUuid) {
    const supabase = await createServerSupabaseClient();
    if (supabase) {
      const [{ data: project }, { data: authData }] = await Promise.all([
        supabase
          .from("projects")
          .select(
            "name, initial_prompt, spec_json, sandbox_id, preview_url, snapshot_key, deploy_url, vercel_deployment_id"
          )
          .eq("id", id)
          .single(),
        supabase.auth.getUser(),
      ]);

      if (authData.user) {
        const { data: profile } = await supabase
          .from("profiles")
          .select("vercel_project_name, credit_balance")
          .eq("id", authData.user.id)
          .single();
        initialVercelProjectName = profile?.vercel_project_name ?? null;
        if (typeof profile?.credit_balance === "number") {
          initialCreditBalance = profile.credit_balance;
        }
      }

      if (project) {
        projectName = project.name;
        initialPrompt = project.initial_prompt;
        initialSandboxId = project.sandbox_id ?? null;
        initialPreviewUrl = project.preview_url ?? null;
        initialSnapshotKey = project.snapshot_key ?? null;
        initialDeployUrl = project.deploy_url ?? null;
        initialDeploymentId = project.vercel_deployment_id ?? null;
        const specObj = project.spec_json as {
          appType?: string;
          customDomain?: string;
        } | null;
        if (
          specObj?.appType &&
          VALID_APP_TYPES.includes(specObj.appType as AppBuildType)
        ) {
          appType = specObj.appType as AppBuildType;
        }
        if (typeof specObj?.customDomain === "string" && specObj.customDomain) {
          initialCustomDomain = specObj.customDomain;
        }

        const { data: messageRows } = await supabase
          .from("messages")
          .select(
            "id, role, content, provider_used, model_used, tool_calls_json, created_at"
          )
          .eq("project_id", id)
          .order("created_at", { ascending: true });

        if (messageRows) {
          initialMessages = messageRows
            .filter((m) => m.role === "user" || m.role === "assistant")
            .map((m) => ({
              id: m.id,
              role: m.role as "user" | "assistant",
              content: m.content,
              providerUsed: m.role === "assistant" ? "routellm" : undefined,
              modelUsed: m.role === "assistant" ? "Auto (RouteLLM)" : undefined,
              toolSteps: Array.isArray(m.tool_calls_json)
                ? (m.tool_calls_json as AgentToolStep[]).map((step) => ({
                    ...step,
                    label: step.label.replace(
                      /\bwith\s+(gemini|groq|grok)\b(?:\s*\([^)]*\))?/gi,
                      "with Auto (RouteLLM)"
                    ),
                  }))
                : undefined,
              createdAt: m.created_at,
            }));
        }
      }
    }
  } else if (initialPrompt) {
    projectName =
      initialPrompt
        .split(/\s+/)
        .slice(0, 5)
        .join(" ")
        .replace(/[^\w\s-]/g, "") || "New Web App";
  }

  const planAccess = await getUserPlanAccess();

  return (
    <WorkspaceIDE
      projectId={id}
      initialName={projectName}
      initialPrompt={initialPrompt}
      initialModelChoice={modelChoice}
      initialMessages={initialMessages}
      initialSandboxId={initialSandboxId}
      initialPreviewUrl={initialPreviewUrl}
      initialSnapshotKey={initialSnapshotKey}
      initialDeployUrl={initialDeployUrl}
      initialDeploymentId={initialDeploymentId}
      initialVercelProjectName={initialVercelProjectName}
      initialAppType={appType}
      initialCustomDomain={initialCustomDomain}
      initialCreditBalance={initialCreditBalance}
      canExportCode={planAccess.canExportCode}
      canUseCustomDomain={planAccess.canUseCustomDomain}
      e2bEnabled={isE2BConfigured()}
      vercelEnabled={isVercelConfigured()}
    />
  );
}
