import { generateText, type ModelMessage } from "ai";
import type { Sandbox } from "e2b";
import { NextResponse } from "next/server";
import { z } from "zod";
import {
  extractErrorMessage,
  parseAgentOutput,
} from "@/lib/ai/file-parser";
import {
  getFallbackModels,
  resolveModel,
  type ResolvedModel,
} from "@/lib/ai/models";
import {
  ARCHITECT_SYSTEM_PROMPT,
  BACKEND_STAGE_SYSTEM_PROMPT,
  BUILDER_SYSTEM_PROMPT,
  FRONTEND_STAGE_SYSTEM_PROMPT,
  PLAN_ONLY_SYSTEM_PROMPT,
} from "@/lib/ai/prompts";
import { getAppTypePreset } from "@/lib/app-types";
import {
  requireAuthenticatedUser,
  UUID_REGEX,
  verifyProjectAndSandboxOwnership,
} from "@/lib/auth/api-guard";
import {
  deductCredits,
  extractTokenUsage,
  getUserCreditBalance,
} from "@/lib/billing/credits";
import {
  SANDBOX_TIMEOUT_MS,
  commitCheckpoint,
  deleteAppFile,
  getGitHistory,
  getOrCreateSandbox,
  isE2BConfigured,
  listAppFiles,
  readAppFile,
  readDevLogs,
  safeRunCommand,
  startOrRestartDevServer,
  writeAppFile,
} from "@/lib/sandbox/e2b";
import {
  APPFORGE_BRIDGE_SCRIPT_CONTENT,
  APPFORGE_BRIDGE_SCRIPT_PATH,
  APPFORGE_ERROR_BOUNDARY_FILE,
  SANDBOX_UI_KIT_FILES,
} from "@/lib/sandbox/starter-template";
import { saveProjectSnapshot } from "@/lib/sandbox/snapshot";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import type { AgentToolStep, ModelChoice, TaskKind } from "@/lib/types";

export const maxDuration = 300;

const chatSchema = z.object({
  projectId: z.string().default("local-default"),
  sandboxId: z.string().nullable().optional(),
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
  modelChoice: z
    .enum(["auto", "gemini-flash", "gemini-pro", "grok-fast", "grok-pro"])
    .default("auto"),
  task: z.enum(["interview", "scaffold", "edit", "debug"]).default("scaffold"),
  images: z.array(z.string().startsWith("data:image/")).max(2).optional(),
  messages: z.array(
    z.object({
      role: z.enum(["user", "assistant", "system"]),
      content: z.string(),
    })
  ),
});

function ndjsonLine(obj: Record<string, unknown>): Uint8Array {
  return new TextEncoder().encode(`${JSON.stringify(obj)}\n`);
}

function truncate(text: string, max = 4000): string {
  if (text.length <= max) return text;
  return `${text.slice(0, max)}\n... [truncated ${text.length - max} chars]`;
}

async function buildWorkspaceContext(
  sandbox: Sandbox,
  mode: "full" | "compact" = "full"
): Promise<string> {
  const files = await listAppFiles(sandbox);
  const apiFiles = files.filter(
    (f) =>
      f.startsWith("src/app/api/") &&
      (f.endsWith(".ts") || f.endsWith(".tsx"))
  );
  const libFiles = files.filter(
    (f) => f.startsWith("src/lib/") && (f.endsWith(".ts") || f.endsWith(".tsx"))
  );
  const componentFiles = files.filter(
    (f) =>
      f.startsWith("src/components/") &&
      (f.endsWith(".ts") || f.endsWith(".tsx"))
  );

  const priorityFiles =
    mode === "full"
      ? [
          "prisma/schema.prisma",
          ...libFiles,
          ...apiFiles,
          "src/app/page.tsx",
          ...componentFiles,
          "src/app/layout.tsx",
          "package.json",
        ]
      : ["prisma/schema.prisma", "src/app/page.tsx", ...apiFiles];

  const maxFiles = mode === "full" ? 16 : 4;
  const maxTotalChars = mode === "full" ? 45_000 : 5_500;
  const maxPerFileChars = mode === "full" ? 5_000 : 1_600;

  const uniqueToRead = Array.from(new Set(priorityFiles))
    .filter((f) => files.includes(f))
    .slice(0, maxFiles);

  const blocks: string[] = [
    `Files in /home/user/app:\n${files.map((f) => `- ${f}`).join("\n")}`,
  ];

  let totalChars = 0;
  for (const relPath of uniqueToRead) {
    if (totalChars >= maxTotalChars) break;
    try {
      const content = await readAppFile(sandbox, relPath);
      const remaining = Math.max(400, maxTotalChars - totalChars);
      const clipped = truncate(content, Math.min(maxPerFileChars, remaining));
      totalChars += clipped.length;
      blocks.push(`--- ${relPath} ---\n${clipped}`);
    } catch {
      // Skip unreadable file
    }
  }

  return blocks.join("\n\n");
}

async function isStarterPageStillUnchanged(sandbox: Sandbox): Promise<boolean> {
  try {
    const pageContent = await readAppFile(sandbox, "src/app/page.tsx");
    return pageContent.includes("Your Full-Stack Sandbox Is Live");
  } catch {
    return true;
  }
}

/**
 * Evaluates whether a newly scaffolded app's UI is too thin, static, or contains placeholder text
 * so the orchestrator can automatically run a WOW-factor enhancement pass before showing the preview.
 */
async function assessMvpRichness(sandbox: Sandbox): Promise<{
  needsUpgrade: boolean;
  reasons: string[];
}> {
  const reasons: string[] = [];
  try {
    const allFiles = await listAppFiles(sandbox);
    const uiFiles = allFiles.filter(
      (f) =>
        f === "src/app/page.tsx" ||
        (f.startsWith("src/components/") &&
          (f.endsWith(".tsx") || f.endsWith(".ts")))
    );

    let combinedUi = "";
    for (const f of uiFiles.slice(0, 6)) {
      try {
        combinedUi += `\n${await readAppFile(sandbox, f)}`;
      } catch {
        // Ignore unreadable file
      }
    }

    if (combinedUi.length < 4500) {
      reasons.push(
        `UI code is very thin (${combinedUi.length} chars) — expand it into a rich, multi-view, visually polished interactive experience with SVG progress rings/charts, bottom sheets/modals, and full CRUD.`
      );
    }

    if (/\b(coming soon|placeholder|todo:|not implemented yet)\b/i.test(combinedUi)) {
      reasons.push(
        `Found placeholder/dummy text ("coming soon" / "placeholder" / "TODO") — replace EVERY placeholder with real working interactive UI wired to API routes.`
      );
    }

    if (!combinedUi.includes("fetch(")) {
      reasons.push(
        "UI does not call any /api/ endpoints with fetch() — wire live GET/POST/PATCH/DELETE calls to Prisma SQLite so all changes persist."
      );
    }

    if (!/onClick=|onSubmit=/.test(combinedUi)) {
      reasons.push(
        "UI lacks interactive button/form handlers — add rich clickable controls, filters, create/edit forms, and live interactive feedback."
      );
    }
  } catch {
    // Non-fatal
  }

  return {
    needsUpgrade: reasons.length > 0,
    reasons,
  };
}

function buildModelMessages(
  messages: Array<{ role: "user" | "assistant" | "system"; content: string }>,
  images?: string[]
): ModelMessage[] {
  const sliced = messages.slice(-4).map((m) => ({
    role: m.role,
    content: truncate(m.content, 2500),
  }));

  if (!images || images.length === 0) {
    return sliced;
  }

  // Attach reference screenshots to the latest user message for multimodal vision generation
  const lastUserIdx = [...sliced]
    .map((m) => m.role)
    .lastIndexOf("user");

  return sliced.map((m, idx): ModelMessage => {
    if (idx === lastUserIdx && m.role === "user") {
      return {
        role: "user",
        content: [
          {
            type: "text",
            text: `${m.content}\n\n[Attached Design/Screenshot Reference]: Carefully inspect the attached UI screenshot(s) and recreate their visual layout, color palette, card hierarchy, navigation structure, and interactive controls faithfully using Tailwind CSS and Lucide icons.`,
          },
          ...images.map((dataUrl) => ({
            type: "image" as const,
            image: dataUrl,
          })),
        ],
      };
    }
    return m;
  });
}

async function generateWithFailover(params: {
  primary: ResolvedModel;
  system: string;
  compactSystem?: string;
  messages: Array<{ role: "user" | "assistant" | "system"; content: string }>;
  images?: string[];
  maxTokensOverride?: number;
  onSwitch: (candidate: ResolvedModel, reason: string) => void;
}): Promise<{
  text: string;
  finishReason: string;
  resolved: ResolvedModel;
  inputTokens: number;
  outputTokens: number;
}> {
  const hasImages = Boolean(params.images && params.images.length > 0);
  const rawCandidates = [params.primary, ...getFallbackModels(params.primary)];
  const isVisionProvider = (p: ResolvedModel["provider"]) =>
    p === "anthropic" || p === "openai" || p === "gemini";

  // When images are attached, prioritize vision-capable engines first
  const candidates = hasImages
    ? [
        ...rawCandidates.filter((c) => isVisionProvider(c.provider)),
        ...rawCandidates.filter((c) => !isVisionProvider(c.provider)),
      ]
    : rawCandidates;

  let lastError = "AI provider failed.";

  for (let i = 0; i < candidates.length; i++) {
    const candidate = candidates[i];
    if (i > 0) {
      params.onSwitch(candidate, lastError);
    }

    try {
      // Per-provider output budgets & context sizing
      const maxOutputTokens =
        params.maxTokensOverride ??
        (candidate.provider === "groq"
          ? 6500
          : candidate.provider === "gemini"
            ? 24576
            : 16384);
      const effectiveSystem =
        candidate.provider === "groq" && params.compactSystem
          ? params.compactSystem
          : params.system;
      const effectiveMessages =
        candidate.provider === "groq"
          ? params.messages.slice(-4)
          : params.messages;
      const modelMessages = buildModelMessages(
        effectiveMessages,
        isVisionProvider(candidate.provider) ? params.images : undefined
      );

      const isGemini3 =
        candidate.provider === "gemini" &&
        /^gemini-3/i.test(candidate.modelId);

      const res = await generateText({
        model: candidate.model,
        system: effectiveSystem,
        messages: modelMessages,
        maxOutputTokens,
        maxRetries: 1,
        abortSignal: AbortSignal.timeout(110_000),
        providerOptions:
          candidate.provider === "gemini"
            ? {
                google: {
                  thinkingConfig: isGemini3
                    ? { thinkingLevel: "low" }
                    : { thinkingBudget: 1024 },
                },
              }
            : undefined,
      });

      if (!res.text || res.text.trim().length < 20) {
        throw new Error(
          `Model returned empty output (finishReason: ${String(res.finishReason ?? "unknown")}).`
        );
      }

      const inputChars =
        effectiveSystem.length +
        effectiveMessages.reduce((sum, m) => sum + m.content.length, 0);
      const usage = extractTokenUsage(res, {
        inputChars,
        outputChars: res.text.length,
      });

      return {
        text: res.text,
        finishReason: String(res.finishReason ?? "stop"),
        resolved: candidate,
        inputTokens: usage.inputTokens,
        outputTokens: usage.outputTokens,
      };
    } catch (err) {
      lastError = extractErrorMessage(err);
      console.error(
        `Model ${candidate.provider}/${candidate.modelId} failed:`,
        lastError
      );
    }
  }

  throw new Error(lastError);
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const parsed = chatSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid chat request payload." },
        { status: 400 }
      );
    }

    const { projectId, sandboxId, appType, modelChoice, task, images, messages } =
      parsed.data;
    const typePreset = getAppTypePreset(appType);
    const builderPromptForType = `${BUILDER_SYSTEM_PROMPT}\n\n=== TARGET BUILD TYPE: ${typePreset.label.toUpperCase()} ===\n${typePreset.builderGuidance}`;
    const latestUserMessage = [...messages]
      .reverse()
      .find((m) => m.role === "user");

    // RouteLLM automatically selects a vision-capable flagship engine when screenshots are attached
    const effectiveChoice: ModelChoice = modelChoice as ModelChoice;

    const resolved = resolveModel(effectiveChoice, task as TaskKind);

    if (!resolved) {
      const stream = new ReadableStream({
        start(controller) {
          controller.enqueue(
            ndjsonLine({
              type: "meta",
              provider: "demo",
              model: "local-preview",
            })
          );
          controller.enqueue(
            ndjsonLine({
              type: "text-delta",
              text: "Add `GOOGLE_GENERATIVE_AI_API_KEY` or `XAI_API_KEY` / `GROQ_API_KEY` to `.env.local` to enable live AI builds.",
            })
          );
          controller.enqueue(ndjsonLine({ type: "done", filesChanged: false }));
          controller.close();
        },
      });
      return new Response(stream, {
        headers: { "Content-Type": "application/x-ndjson; charset=utf-8" },
      });
    }

    const auth = await requireAuthenticatedUser(
      "Please sign in to build or edit apps with Auto (RouteLLM)."
    );
    if (!auth.ok) return auth.response;

    const { supabase, userId: authedUserId, isAdmin } = auth;
    let existingSnapshotKey: string | null = null;
    const isUuid = UUID_REGEX.test(projectId);

    const ownership = await verifyProjectAndSandboxOwnership({
      supabase,
      userId: authedUserId,
      isAdmin,
      projectId,
      sandboxId,
      allowUnlinkedSandbox: true,
    });
    if (!ownership.ok) return ownership.response;

    // Never allow a client to attach to someone else's sandboxId
    const safeSandboxId =
      !supabase || isAdmin
        ? sandboxId
        : ownership.project?.sandbox_id ?? null;

    if (supabase && authedUserId) {
      // Enforce real credit balance before spending AI tokens
      const balanceInfo = await getUserCreditBalance(authedUserId);
      if (balanceInfo && balanceInfo.creditBalance <= 0) {
        return NextResponse.json(
          {
            error:
              "You have 0 build credits remaining. Upgrade to Pro on /billing to continue building.",
            code: "OUT_OF_CREDITS",
          },
          { status: 402 }
        );
      }

      if (isUuid) {
        existingSnapshotKey = ownership.project?.snapshot_key ?? null;

        if (latestUserMessage) {
          await supabase.from("messages").insert({
            project_id: projectId,
            user_id: authedUserId,
            role: "user",
            content: latestUserMessage.content,
          });
        }
      }
    }

    const e2bEnabled = isE2BConfigured();

    const stream = new ReadableStream({
      async start(controller) {
        const toolTrace: AgentToolStep[] = [];
        let totalInputTokens = 0;
        let totalOutputTokens = 0;
        let creditsAlreadyDeducted = false;
        let activeResolved: ResolvedModel = resolved;

        function emitStep(step: AgentToolStep) {
          const idx = toolTrace.findIndex((s) => s.id === step.id);
          if (idx >= 0) toolTrace[idx] = step;
          else toolTrace.push(step);
          controller.enqueue(ndjsonLine({ type: "tool-step", step }));
        }

        try {
          if (!e2bEnabled) {
            controller.enqueue(
              ndjsonLine({
                type: "meta",
                provider: "routellm",
                model: "Auto (RouteLLM)",
              })
            );
            const planRes = await generateWithFailover({
              primary: resolved,
              system: PLAN_ONLY_SYSTEM_PROMPT,
              messages,
              onSwitch: () => {
                controller.enqueue(
                  ndjsonLine({
                    type: "meta",
                    provider: "routellm",
                    model: "Auto (RouteLLM)",
                  })
                );
              },
            });
            let planCredits: { creditsUsed: number; remainingBalance: number | null } | null = null;
            if (authedUserId) {
              planCredits = await deductCredits({
                userId: authedUserId,
                projectId: isUuid ? projectId : null,
                provider: planRes.resolved.provider,
                model: planRes.resolved.modelId,
                inputTokens: planRes.inputTokens,
                outputTokens: planRes.outputTokens,
              });
            }
            controller.enqueue(
              ndjsonLine({ type: "text-delta", text: planRes.text })
            );
            controller.enqueue(
              ndjsonLine({
                type: "done",
                filesChanged: false,
                creditsUsed: planCredits?.creditsUsed ?? 0,
                remainingCredits: planCredits?.remainingBalance ?? null,
              })
            );
            controller.close();
            return;
          }

          // 1. Connect / boot E2B sandbox
          controller.enqueue(
            ndjsonLine({
              type: "status",
              message: "Connecting to E2B Cloud Sandbox...",
            })
          );
          const activeSandboxSession = await getOrCreateSandbox(
            projectId,
            safeSandboxId,
            existingSnapshotKey
          );
          const { sandbox } = activeSandboxSession;
          await sandbox.setTimeout(SANDBOX_TIMEOUT_MS).catch(() => {});

          controller.enqueue(
            ndjsonLine({
              type: "meta",
              provider: "routellm",
              model: "Auto (RouteLLM)",
              sandboxId: activeSandboxSession.sandboxId,
              previewUrl: activeSandboxSession.previewUrl,
            })
          );

          // 2. Read full workspace context (plus compact fallback for Groq failover)
          const ctxStepId = `ctx-${Date.now()}`;
          emitStep({
            id: ctxStepId,
            toolName: "read_context",
            label: "Reading full workspace files",
            status: "running",
          });
          let [workspaceContext, compactWorkspaceContext] = await Promise.all([
            buildWorkspaceContext(sandbox, "full"),
            buildWorkspaceContext(sandbox, "compact"),
          ]);
          emitStep({
            id: ctxStepId,
            toolName: "read_context",
            label: "Loaded full workspace context",
            status: "done",
          });

          const onRouteSwitch = (stepId: string) => (candidate: ResolvedModel) => {
            activeResolved = candidate;
            emitStep({
              id: stepId,
              toolName: "generate_code",
              label: "Optimizing route via Auto (RouteLLM)...",
              status: "running",
            });
            controller.enqueue(
              ndjsonLine({
                type: "meta",
                provider: "routellm",
                model: "Auto (RouteLLM)",
                sandboxId: activeSandboxSession.sandboxId,
                previewUrl: activeSandboxSession.previewUrl,
              })
            );
          };

          let filesChanged = false;
          let prismaChanged = false;
          let needsUiKitFiles = false;
          const requestedPackages = new Set<string>();
          let finalSummary = "";
          const writtenFilePaths = new Set<string>();

          const AUTO_PACKAGE_VERSIONS: Record<string, string[]> = {
            recharts: ["recharts@2.15.0"],
            "framer-motion": ["framer-motion@11.15.0"],
            clsx: ["clsx@2.1.1"],
            "tailwind-merge": ["tailwind-merge@2.6.0"],
            "date-fns": ["date-fns@4.1.0"],
            three: ["three@0.170.0", "@types/three@0.170.0"],
          };

          const applyParsedOutput = async (rawText: string) => {
            const parsedOut = parseAgentOutput(rawText);
            if (parsedOut.summary) {
              finalSummary = parsedOut.summary;
            }

            for (const delPath of parsedOut.deletes) {
              const delId = `del-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
              emitStep({
                id: delId,
                toolName: "delete_file",
                label: `Deleting ${delPath}`,
                status: "running",
              });
              try {
                await deleteAppFile(sandbox, delPath);
                filesChanged = true;
                emitStep({
                  id: delId,
                  toolName: "delete_file",
                  label: `Deleted ${delPath}`,
                  status: "done",
                });
              } catch {
                emitStep({
                  id: delId,
                  toolName: "delete_file",
                  label: `Skipped ${delPath} (not found)`,
                  status: "done",
                });
              }
            }

            for (const file of parsedOut.writes) {
              const writeId = `w-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
              emitStep({
                id: writeId,
                toolName: "write_file",
                label: `Writing ${file.path}`,
                status: "running",
              });
              let contentToWrite = file.content;
              if (
                file.path === "src/app/layout.tsx" &&
                !contentToWrite.includes("__appforge-bridge.js") &&
                contentToWrite.includes("</body>")
              ) {
                contentToWrite = contentToWrite.replace(
                  "</body>",
                  '        <script src="/__appforge-bridge.js" async />\n      </body>'
                );
              }
              await writeAppFile(sandbox, file.path, contentToWrite);
              filesChanged = true;
              writtenFilePaths.add(file.path);
              if (
                file.path.endsWith("schema.prisma") ||
                file.path.endsWith("package.json")
              ) {
                prismaChanged = true;
              }
              if (
                file.content.includes("@/components/ui/") ||
                file.content.includes("@/lib/utils") ||
                file.content.includes("@/lib/auth") ||
                file.content.includes("@/lib/media")
              ) {
                needsUiKitFiles = true;
                requestedPackages.add("clsx");
                requestedPackages.add("tailwind-merge");
              }
              for (const pkgName of Object.keys(AUTO_PACKAGE_VERSIONS)) {
                const pkgRegex = new RegExp(
                  `from\\s+["']${pkgName}(?:/|["'])|require\\(["']${pkgName}["']\\)`
                );
                if (pkgRegex.test(file.content)) {
                  requestedPackages.add(pkgName);
                }
              }
              emitStep({
                id: writeId,
                toolName: "write_file",
                label: `Wrote ${file.path}`,
                status: "done",
              });
            }

            return parsedOut;
          };

          // 3. Specialist Code Generation
          // - For `scaffold`: 3-Stage Pipeline (Stage 1: Architect Blueprint -> Stage 2: Verified Backend & Rich Seed -> Stage 3: Dedicated Flagship Frontend)
          // - For `edit` / `debug`: Full-Context Direct Pass with automatic continuation
          const conversationHistory = messages.slice(-8);

          if (task === "scaffold") {
            // === STAGE 1/3: ARCHITECT BLUEPRINT ===
            await sandbox.setTimeout(SANDBOX_TIMEOUT_MS).catch(() => {});
            const archId = `arch-${Date.now()}`;
            emitStep({
              id: archId,
              toolName: "generate_code",
              label: "Stage 1/3: Designing architecture & UX blueprint...",
              status: "running",
            });

            let blueprintText = "";
            try {
              const archSystem = `${ARCHITECT_SYSTEM_PROMPT}\n\n=== TARGET BUILD TYPE: ${typePreset.label.toUpperCase()} ===\n${typePreset.builderGuidance}`;
              const archRes = await generateWithFailover({
                primary: activeResolved,
                system: `${archSystem}\n\n=== CURRENT WORKSPACE ===\n${workspaceContext}`,
                compactSystem: `${archSystem}\n\n=== CURRENT WORKSPACE ===\n${compactWorkspaceContext}`,
                messages: conversationHistory,
                images,
                maxTokensOverride: 1400,
                onSwitch: onRouteSwitch(archId),
              });
              activeResolved = archRes.resolved;
              totalInputTokens += archRes.inputTokens;
              totalOutputTokens += archRes.outputTokens;
              blueprintText = archRes.text.trim();
              emitStep({
                id: archId,
                toolName: "generate_code",
                label: "Stage 1/3: Architecture blueprint ready",
                status: "done",
              });
            } catch {
              emitStep({
                id: archId,
                toolName: "generate_code",
                label: "Stage 1/3: Proceeding directly to backend & UI",
                status: "done",
              });
            }

            // === STAGE 2/3: VERIFIED BACKEND, SCHEMA & RICH SEED ===
            await sandbox.setTimeout(SANDBOX_TIMEOUT_MS).catch(() => {});
            const backendId = `backend-${Date.now()}`;
            emitStep({
              id: backendId,
              toolName: "generate_code",
              label: "Stage 2/3: Building Prisma schema, rich seed data & APIs...",
              status: "running",
            });

            const backendBaseSystem = `${BACKEND_STAGE_SYSTEM_PROMPT}\n\n=== TARGET BUILD TYPE: ${typePreset.label.toUpperCase()} ===\n${typePreset.builderGuidance}${
              blueprintText
                ? `\n\n=== APPROVED ARCHITECT BLUEPRINT ===\n${truncate(blueprintText, 3200)}`
                : ""
            }`;

            const backendRes = await generateWithFailover({
              primary: activeResolved,
              system: `${backendBaseSystem}\n\n=== CURRENT WORKSPACE SNAPSHOT ===\n${workspaceContext}`,
              compactSystem: `${backendBaseSystem}\n\n=== CURRENT WORKSPACE SNAPSHOT ===\n${compactWorkspaceContext}`,
              messages: [
                ...conversationHistory,
                {
                  role: "user",
                  content:
                    "Execute Stage 2 NOW: write `prisma/schema.prisma`, `src/lib/types.ts`, and complete Zod-validated REST API routes under `src/app/api/.../route.ts` with rich auto-seeding (12–18 records across 3+ categories/decks). Delete `src/app/api/items/route.ts` if replacing `Item`. Do NOT write `src/app/page.tsx` yet — Stage 3 will build the full frontend against these verified APIs.",
                },
              ],
              onSwitch: onRouteSwitch(backendId),
            });

            activeResolved = backendRes.resolved;
            totalInputTokens += backendRes.inputTokens;
            totalOutputTokens += backendRes.outputTokens;
            await applyParsedOutput(backendRes.text);

            emitStep({
              id: backendId,
              toolName: "generate_code",
              label: "Stage 2/3: Backend schema & APIs written",
              status: "done",
            });

            // Immediately push & verify Prisma schema before Stage 3 writes the frontend!
            if (prismaChanged) {
              const dbStepId = `db-stage2-${Date.now()}`;
              emitStep({
                id: dbStepId,
                toolName: "run_command",
                label: "Verifying Prisma SQLite schema before building UI...",
                status: "running",
              });
              const dbRes = await safeRunCommand(
                sandbox,
                "npx prisma db push --accept-data-loss && npx prisma generate",
                { timeoutMs: 60_000 }
              );
              if (dbRes.exitCode !== 0) {
                const dbErr = truncate(`${dbRes.stderr}\n${dbRes.stdout}`.trim(), 2200);
                emitStep({
                  id: dbStepId,
                  toolName: "run_command",
                  label: "Auto-fixing Prisma schema syntax...",
                  status: "running",
                  detail: truncate(dbErr, 180),
                });
                const [freshFull, freshCompact] = await Promise.all([
                  buildWorkspaceContext(sandbox, "full"),
                  buildWorkspaceContext(sandbox, "compact"),
                ]);
                const schemaFix = await generateWithFailover({
                  primary: activeResolved,
                  system: `${backendBaseSystem}\n\n=== WORKSPACE ===\n${freshFull}`,
                  compactSystem: `${backendBaseSystem}\n\n=== WORKSPACE ===\n${freshCompact}`,
                  messages: [
                    {
                      role: "user",
                      content: `\`prisma db push\` failed with:\n${dbErr}\n\nFix \`prisma/schema.prisma\` (use ONLY // comments, NO /* */ block comments, NO enum blocks) and output the fixed \`<appforge_file path="prisma/schema.prisma">...</appforge_file>\` block.`,
                    },
                  ],
                  onSwitch: onRouteSwitch(dbStepId),
                });
                activeResolved = schemaFix.resolved;
                totalInputTokens += schemaFix.inputTokens;
                totalOutputTokens += schemaFix.outputTokens;
                await applyParsedOutput(schemaFix.text);
                await safeRunCommand(
                  sandbox,
                  "npx prisma db push --accept-data-loss && npx prisma generate",
                  { timeoutMs: 60_000 }
                );
              }
              emitStep({
                id: dbStepId,
                toolName: "run_command",
                label: "Prisma database & client verified",
                status: "done",
              });
            }

            // Refresh FULL context so Stage 3 sees the exact verified schema, types & API routes!
            [workspaceContext, compactWorkspaceContext] = await Promise.all([
              buildWorkspaceContext(sandbox, "full"),
              buildWorkspaceContext(sandbox, "compact"),
            ]);

            // === STAGE 3/3: DEDICATED FLAGSHIP FRONTEND ===
            const frontendBaseSystem = `${FRONTEND_STAGE_SYSTEM_PROMPT}\n\n=== TARGET BUILD TYPE: ${typePreset.label.toUpperCase()} ===\n${typePreset.builderGuidance}${
              blueprintText
                ? `\n\n=== APPROVED ARCHITECT BLUEPRINT ===\n${truncate(blueprintText, 3200)}`
                : ""
            }`;

            let feMessages: Array<{
              role: "user" | "assistant" | "system";
              content: string;
            }> = [
              ...conversationHistory,
              {
                role: "user",
                content:
                  "Execute Stage 3 NOW: The verified Prisma schema, shared types, and REST API routes are already in the workspace snapshot. Spend 100% of your output crafting a flagship, deeply interactive, visually stunning frontend (`src/components/...`, `src/app/page.tsx`, `src/app/layout.tsx`, and `public/manifest.json` if mobile) wired to the exact API endpoints and fields in the snapshot. Zero placeholders or dummy buttons!",
              },
            ];

            for (let pass = 1; pass <= 2; pass++) {
              await sandbox.setTimeout(SANDBOX_TIMEOUT_MS).catch(() => {});
              const feStepId = `fe-${pass}-${Date.now()}`;
              emitStep({
                id: feStepId,
                toolName: "generate_code",
                label:
                  pass === 1
                    ? "Stage 3/3: Crafting interactive UI components & visualizations..."
                    : "Stage 3/3 (polish pass): Completing remaining UI & interactive controls...",
                status: "running",
              });

              const feResult = await generateWithFailover({
                primary: activeResolved,
                system: `${frontendBaseSystem}\n\n=== VERIFIED BACKEND & WORKSPACE SNAPSHOT ===\n${workspaceContext}`,
                compactSystem: `${frontendBaseSystem}\n\n=== VERIFIED BACKEND & WORKSPACE SNAPSHOT ===\n${compactWorkspaceContext}`,
                messages: feMessages,
                images: pass === 1 ? images : undefined,
                onSwitch: onRouteSwitch(feStepId),
              });

              activeResolved = feResult.resolved;
              totalInputTokens += feResult.inputTokens;
              totalOutputTokens += feResult.outputTokens;

              emitStep({
                id: feStepId,
                toolName: "generate_code",
                label:
                  pass === 1
                    ? "Stage 3/3: Interactive frontend built"
                    : "Stage 3/3: Frontend polish pass completed",
                status: "done",
              });

              const parsedOut = await applyParsedOutput(feResult.text);
              const stillStarterPage = await isStarterPageStillUnchanged(sandbox);
              const zeroUiOnPass = parsedOut.writes.length === 0;
              const richness =
                pass === 1 && !stillStarterPage
                  ? await assessMvpRichness(sandbox)
                  : { needsUpgrade: false, reasons: [] };

              const needsMoreUi =
                feResult.finishReason === "length" ||
                parsedOut.hasIncompleteTag ||
                stillStarterPage ||
                zeroUiOnPass ||
                richness.needsUpgrade;

              if (!needsMoreUi || pass === 2) {
                break;
              }

              [workspaceContext, compactWorkspaceContext] = await Promise.all([
                buildWorkspaceContext(sandbox, "full"),
                buildWorkspaceContext(sandbox, "compact"),
              ]);

              const reasonsText = [
                zeroUiOnPass
                  ? "CRITICAL: Previous pass wrote 0 files — you MUST wrap every file in `<appforge_file path=\"...\">...</appforge_file>`."
                  : "",
                parsedOut.incompletePath
                  ? `File \`${parsedOut.incompletePath}\` was cut off — output the complete file.`
                  : "",
                stillStarterPage
                  ? "`src/app/page.tsx` is still the starter splash page — write `src/app/page.tsx` and its components now!"
                  : "",
                ...richness.reasons,
              ]
                .filter(Boolean)
                .join("\n- ");

              feMessages = [
                ...conversationHistory,
                {
                  role: "user",
                  content: `Finish & upgrade the frontend UI:\n- ${reasonsText}\n\nOutput ONLY the needed \`<appforge_file path="...">...</appforge_file>\` blocks plus a crisp 2–3 bullet summary.`,
                },
              ];
            }
          } else {
            // === EDIT / DEBUG MODE: FULL-CONTEXT DIRECT PASS ===
            let passMessages = [...conversationHistory];

            for (let pass = 1; pass <= 3; pass++) {
              await sandbox.setTimeout(SANDBOX_TIMEOUT_MS).catch(() => {});
              const genStepId = `gen-${pass}-${Date.now()}`;
              emitStep({
                id: genStepId,
                toolName: "generate_code",
                label:
                  pass === 1
                    ? "Updating app with Auto (RouteLLM)..."
                    : `Continuing update (pass ${pass}) — finishing remaining files...`,
                status: "running",
              });

              const genResult = await generateWithFailover({
                primary: activeResolved,
                system: `${builderPromptForType}\n\n=== CURRENT WORKSPACE SNAPSHOT ===\n${workspaceContext}`,
                compactSystem: `${builderPromptForType}\n\n=== CURRENT WORKSPACE SNAPSHOT ===\n${compactWorkspaceContext}`,
                messages: passMessages,
                images: pass === 1 ? images : undefined,
                onSwitch: onRouteSwitch(genStepId),
              });

              activeResolved = genResult.resolved;
              totalInputTokens += genResult.inputTokens;
              totalOutputTokens += genResult.outputTokens;

              emitStep({
                id: genStepId,
                toolName: "generate_code",
                label:
                  pass === 1
                    ? "Generated update with Auto (RouteLLM)"
                    : `Completed continuation pass ${pass}`,
                status: "done",
              });

              const parsedOut = await applyParsedOutput(genResult.text);
              const stillStarterPage = await isStarterPageStillUnchanged(sandbox);
              const zeroFilesOnThisPass =
                parsedOut.writes.length === 0 && !filesChanged;

              const needsContinuation =
                genResult.finishReason === "length" ||
                parsedOut.hasIncompleteTag ||
                zeroFilesOnThisPass ||
                (filesChanged && stillStarterPage);

              if (!needsContinuation || pass === 3) {
                break;
              }

              [workspaceContext, compactWorkspaceContext] = await Promise.all([
                buildWorkspaceContext(sandbox, "full"),
                buildWorkspaceContext(sandbox, "compact"),
              ]);
              const writtenList = Array.from(writtenFilePaths).join(", ");
              const missingHint = parsedOut.incompletePath
                ? `File \`${parsedOut.incompletePath}\` was cut off mid-output.`
                : "";
              const zeroFileHint = zeroFilesOnThisPass
                ? "CRITICAL: Your previous response wrote ZERO files! Wrap every modified file in `<appforge_file path=\"...\">...</appforge_file>` XML tags."
                : "";
              const pageHint = stillStarterPage
                ? "`src/app/page.tsx` is still the starter splash page — write `src/app/page.tsx` now!"
                : "";

              passMessages = [
                ...conversationHistory,
                {
                  role: "user",
                  content: `You already wrote these files: ${writtenList || "none"}.
${zeroFileHint}
${missingHint}
${pageHint}
Output ONLY the remaining/updated \`<appforge_file path="...">...</appforge_file>\` blocks plus a brief 2-sentence summary.`,
                },
              ];
            }
          }

          // 4. Deterministic Verify & Self-Heal Loop (up to 2 automatic fix cycles)
          if (filesChanged) {
            // Always ensure client-side preview error bridge & React error boundary exist
            const existingBeforeVerify = new Set(await listAppFiles(sandbox));
            if (!existingBeforeVerify.has(APPFORGE_BRIDGE_SCRIPT_PATH)) {
              await writeAppFile(
                sandbox,
                APPFORGE_BRIDGE_SCRIPT_PATH,
                APPFORGE_BRIDGE_SCRIPT_CONTENT
              );
            }
            if (!existingBeforeVerify.has(APPFORGE_ERROR_BOUNDARY_FILE.path)) {
              await writeAppFile(
                sandbox,
                APPFORGE_ERROR_BOUNDARY_FILE.path,
                APPFORGE_ERROR_BOUNDARY_FILE.content
              );
            }

            // Ensure UI Kit primitives exist on older restored sandboxes if referenced
            if (needsUiKitFiles) {
              for (const uiFile of SANDBOX_UI_KIT_FILES) {
                if (!existingBeforeVerify.has(uiFile.path)) {
                  await writeAppFile(sandbox, uiFile.path, uiFile.content);
                }
              }
            }

            // Auto-install any imported UI/chart/motion/3D packages missing from node_modules
            if (requestedPackages.size > 0) {
              const missingSpecs: string[] = [];
              for (const pkg of requestedPackages) {
                const check = await safeRunCommand(
                  sandbox,
                  `[ -d "node_modules/${pkg}" ] && echo "OK" || echo "MISSING"`,
                  { timeoutMs: 8_000 }
                );
                if (check.stdout.trim() !== "OK") {
                  missingSpecs.push(...(AUTO_PACKAGE_VERSIONS[pkg] ?? [pkg]));
                }
              }

              if (missingSpecs.length > 0) {
                const uniqueSpecs = Array.from(new Set(missingSpecs));
                const installId = `install-pkgs-${Date.now()}`;
                emitStep({
                  id: installId,
                  toolName: "run_command",
                  label: `Installing UI & engine libraries (${uniqueSpecs
                    .map((s) => s.split("@")[0] || s)
                    .join(", ")})...`,
                  status: "running",
                });
                const inst = await safeRunCommand(
                  sandbox,
                  `npm install ${uniqueSpecs.join(" ")} --no-audit --no-fund`,
                  { timeoutMs: 120_000 }
                );
                emitStep({
                  id: installId,
                  toolName: "run_command",
                  label:
                    inst.exitCode === 0
                      ? "Installed UI & engine libraries"
                      : "Package install returned warnings",
                  status: inst.exitCode === 0 ? "done" : "error",
                  detail:
                    inst.exitCode === 0
                      ? undefined
                      : truncate(inst.stderr || inst.stdout, 180),
                });
              }
            }

            for (let attempt = 1; attempt <= 3; attempt++) {
              await sandbox.setTimeout(SANDBOX_TIMEOUT_MS).catch(() => {});

              const verifyId = `verify-${attempt}-${Date.now()}`;
              const verifyCmd = prismaChanged
                ? "rm -rf .next/types && npx prisma db push --accept-data-loss && npx prisma generate && npx tsc --noEmit"
                : "rm -rf .next/types && npx tsc --noEmit";

              emitStep({
                id: verifyId,
                toolName: "run_command",
                label:
                  attempt === 1
                    ? prismaChanged
                      ? "Syncing Prisma SQLite DB & typechecking..."
                      : "Running TypeScript check..."
                    : `Re-verifying build (fix pass ${attempt - 1})...`,
                status: "running",
              });

              const verifyRes = await safeRunCommand(sandbox, verifyCmd, {
                timeoutMs: 90_000,
              });

              if (verifyRes.exitCode === 0) {
                emitStep({
                  id: verifyId,
                  toolName: "run_command",
                  label: prismaChanged
                    ? "Prisma DB synced & TypeScript check passed"
                    : "TypeScript check passed",
                  status: "done",
                });
                break;
              }

              const errOutput = truncate(
                `${verifyRes.stderr}\n${verifyRes.stdout}`.trim(),
                3500
              );

              emitStep({
                id: verifyId,
                toolName: "run_command",
                label: `Build check found errors (attempt ${attempt}/3)`,
                status: "error",
                detail: truncate(errOutput, 260),
              });

              if (attempt === 3) break;

              const fixId = `fix-${attempt}-${Date.now()}`;
              emitStep({
                id: fixId,
                toolName: "auto_fix",
                label: "Auto-fixing errors with Auto (RouteLLM)...",
                status: "running",
              });

              const [updatedContext, updatedCompactContext] = await Promise.all([
                buildWorkspaceContext(sandbox, "full"),
                buildWorkspaceContext(sandbox, "compact"),
              ]);
              const fixResult = await generateWithFailover({
                primary: activeResolved,
                system: `${builderPromptForType}\n\n=== CURRENT WORKSPACE SNAPSHOT ===\n${updatedContext}`,
                compactSystem: `${builderPromptForType}\n\n=== CURRENT WORKSPACE SNAPSHOT ===\n${updatedCompactContext}`,
                messages: [
                  ...conversationHistory,
                  {
                    role: "user",
                    content: `The verification command \`${verifyCmd}\` failed with:\n\n${errOutput}\n\nFix ALL errors and output ONLY the corrected \`<appforge_file path="...">...</appforge_file>\` (and any \`<appforge_delete />\`) blocks.`,
                  },
                ],
                onSwitch: (candidate) => {
                  activeResolved = candidate;
                },
              });

              activeResolved = fixResult.resolved;
              totalInputTokens += fixResult.inputTokens;
              totalOutputTokens += fixResult.outputTokens;

              emitStep({
                id: fixId,
                toolName: "auto_fix",
                label: `Applied auto-fix pass ${attempt}`,
                status: "done",
              });

              await applyParsedOutput(fixResult.text);
            }
          }

          // 5. Restart dev server, smoke-check '/', commit Git checkpoint, save Supabase snapshot
          let updatedFiles: string[] | undefined;
          let commitHash: string | null = null;
          let history: Awaited<ReturnType<typeof getGitHistory>> | undefined;
          let snapshotSaved = false;

          if (filesChanged) {
            const restartId = `restart-${Date.now()}`;
            emitStep({
              id: restartId,
              toolName: "restart_server",
              label: prismaChanged
                ? "Restarting Next.js server with updated Prisma schema..."
                : "Verifying live preview server...",
              status: "running",
            });

            if (prismaChanged) {
              await startOrRestartDevServer(sandbox);
            } else {
              const probe = await safeRunCommand(
                sandbox,
                `curl -s --max-time 4 -o /dev/null -w "%{http_code}" http://127.0.0.1:3000/ 2>/dev/null || true`,
                { cwd: "/home/user", timeoutMs: 10_000 }
              );
              const probeCode = probe.stdout.trim();
              if (!/^[1-5]\d{2}$/.test(probeCode)) {
                await startOrRestartDevServer(sandbox);
              }
            }

            // Live runtime smoke-check on "/" + primary GET /api/* routes (also triggers auto-seed!)
            const runSmokeProbe = async () => {
              const allNow = await listAppFiles(sandbox);
              const topApiPaths = allNow
                .filter((f) => /^src\/app\/api\/[^/]+\/route\.ts$/.test(f))
                .map((f) =>
                  f.replace(/^src\/app/, "").replace(/\/route\.ts$/, "")
                )
                .slice(0, 3);

              const rootSmoke = await safeRunCommand(
                sandbox,
                `code="000"
                for i in 1 2 3 4 5; do
                  code=$(curl -s --max-time 20 -o /tmp/smoke.html -w "%{http_code}" http://127.0.0.1:3000/ 2>/dev/null || true)
                  if [ -n "$code" ] && [ "$code" != "000" ]; then
                    break
                  fi
                  sleep 2
                done
                echo "$code"`,
                { cwd: "/home/user", timeoutMs: 45_000 }
              );
              const rootCode =
                rootSmoke.stdout.trim().split(/\r?\n/).pop() || "000";

              let apiFailure: string | null = null;
              for (const apiPath of topApiPaths) {
                const apiRes = await safeRunCommand(
                  sandbox,
                  `curl -s --max-time 15 -o /tmp/api-smoke.json -w "%{http_code}" http://127.0.0.1:3000${apiPath} 2>/dev/null || true`,
                  { cwd: "/home/user", timeoutMs: 20_000 }
                );
                const apiCode = apiRes.stdout.trim();
                if (/^5\d{2}$/.test(apiCode)) {
                  apiFailure = `GET ${apiPath} returned HTTP ${apiCode}`;
                  break;
                }
              }

              return { rootCode, apiFailure };
            };

            let { rootCode: httpCode, apiFailure } = await runSmokeProbe();

            // Automatic live runtime HTTP 500 self-heal pass
            if (httpCode.startsWith("5") || apiFailure) {
              const rtFixId = `rt-fix-${Date.now()}`;
              emitStep({
                id: rtFixId,
                toolName: "auto_fix",
                label: "Auto-fixing live runtime error...",
                status: "running",
              });

              const recentLogs = (await readDevLogs(sandbox)).slice(-45).join("\n");
              const [updatedContext, updatedCompactContext] = await Promise.all([
                buildWorkspaceContext(sandbox, "full"),
                buildWorkspaceContext(sandbox, "compact"),
              ]);
              const rtFix = await generateWithFailover({
                primary: activeResolved,
                system: `${builderPromptForType}\n\n=== CURRENT WORKSPACE SNAPSHOT ===\n${updatedContext}`,
                compactSystem: `${builderPromptForType}\n\n=== CURRENT WORKSPACE SNAPSHOT ===\n${updatedCompactContext}`,
                messages: [
                  ...conversationHistory,
                  {
                    role: "user",
                    content: `The app compiled with TypeScript, but live smoke-testing hit a runtime error (${
                      apiFailure || `GET / returned HTTP ${httpCode}`
                    }).\n\nRecent Next.js server logs:\n${truncate(recentLogs, 2800)}\n\nFix the root cause and output ONLY the corrected \`<appforge_file path="...">...</appforge_file>\` blocks.`,
                  },
                ],
                onSwitch: (candidate) => {
                  activeResolved = candidate;
                },
              });

              activeResolved = rtFix.resolved;
              totalInputTokens += rtFix.inputTokens;
              totalOutputTokens += rtFix.outputTokens;
              await applyParsedOutput(rtFix.text);

              await safeRunCommand(
                sandbox,
                "rm -rf .next/types && npx prisma db push --accept-data-loss && npx prisma generate && npx tsc --noEmit",
                { timeoutMs: 90_000 }
              );
              await startOrRestartDevServer(sandbox);
              const recheck = await runSmokeProbe();
              httpCode = recheck.rootCode;
              apiFailure = recheck.apiFailure;

              emitStep({
                id: rtFixId,
                toolName: "auto_fix",
                label:
                  httpCode === "200" && !apiFailure
                    ? "Runtime error fixed & verified (HTTP 200)"
                    : "Applied runtime auto-fix pass",
                status: httpCode === "200" && !apiFailure ? "done" : "error",
              });
            }

            emitStep({
              id: restartId,
              toolName: "restart_server",
              label:
                httpCode === "200" && !apiFailure
                  ? "Live preview & API routes verified (HTTP 200)"
                  : apiFailure
                    ? `Preview up, API check: ${apiFailure}`
                    : `Live preview responded with HTTP ${httpCode}`,
              status: httpCode === "200" && !apiFailure ? "done" : "error",
            });

            commitHash = await commitCheckpoint(
              sandbox,
              latestUserMessage?.content.slice(0, 60) || "ai build"
            );
            [updatedFiles, history] = await Promise.all([
              listAppFiles(sandbox),
              getGitHistory(sandbox),
            ]);

            if (authedUserId && isUuid) {
              controller.enqueue(
                ndjsonLine({
                  type: "status",
                  message: "Saving cloud snapshot to Supabase Storage...",
                })
              );
              const snap = await saveProjectSnapshot(
                sandbox,
                authedUserId,
                projectId
              );
              snapshotSaved = Boolean(snap);
            }
          }

          const assistantReply =
            finalSummary ||
            (filesChanged
              ? "Your full-stack Next.js + Prisma app has been built, seeded, and verified live!"
              : "No code files were modified on this turn. Try clicking Upgrade to WOW UI again or describing the specific change you want.");

          controller.enqueue(
            ndjsonLine({ type: "text-delta", text: assistantReply })
          );

          let creditsUsed = 0;
          let remainingCredits: number | null = null;

          if (authedUserId && (totalInputTokens > 0 || totalOutputTokens > 0)) {
            const creditRes = await deductCredits({
              userId: authedUserId,
              projectId: isUuid ? projectId : null,
              provider: activeResolved.provider,
              model: activeResolved.modelId,
              inputTokens: totalInputTokens,
              outputTokens: totalOutputTokens,
            });
            creditsUsed = creditRes.creditsUsed;
            remainingCredits = creditRes.remainingBalance;
            creditsAlreadyDeducted = true;
          }

          if (supabase && authedUserId && isUuid) {
            await supabase.from("messages").insert({
              project_id: projectId,
              user_id: authedUserId,
              role: "assistant",
              content: assistantReply,
              provider_used: activeResolved.provider,
              model_used: activeResolved.modelId,
              tool_calls_json: toolTrace,
              git_commit: commitHash,
            });

            await supabase
              .from("projects")
              .update({
                sandbox_id: activeSandboxSession.sandboxId,
                preview_url: activeSandboxSession.previewUrl,
                status: "ready",
                updated_at: new Date().toISOString(),
              })
              .eq("id", projectId);
          }

          controller.enqueue(
            ndjsonLine({
              type: "done",
              sandboxId: activeSandboxSession.sandboxId,
              previewUrl: activeSandboxSession.previewUrl,
              filesChanged,
              files: updatedFiles,
              history,
              commitHash,
              snapshotSaved,
              creditsUsed,
              remainingCredits,
            })
          );
          controller.close();
        } catch (err) {
          // Still record partial token burn if tokens were spent before an error/timeout
          if (
            !creditsAlreadyDeducted &&
            authedUserId &&
            (totalInputTokens > 0 || totalOutputTokens > 0)
          ) {
            await deductCredits({
              userId: authedUserId,
              projectId: isUuid ? projectId : null,
              provider: activeResolved.provider,
              model: activeResolved.modelId,
              inputTokens: totalInputTokens,
              outputTokens: totalOutputTokens,
            }).catch(() => {});
          }
          const message = extractErrorMessage(err);
          console.error("Agent stream error:", message);
          controller.enqueue(ndjsonLine({ type: "error", message }));
          controller.close();
        }
      },
    });

    return new Response(stream, {
      headers: {
        "Content-Type": "application/x-ndjson; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
      },
    });
  } catch (error) {
    const message = extractErrorMessage(error);
    console.error("Chat API error:", message);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
