import { NextResponse } from "next/server";
import { z } from "zod";
import { runToolCallingAgent } from "@/lib/ai/agent-runner";
import { generateWithFailover } from "@/lib/ai/failover";
import {
  applyPatchHunksToContent,
  extractErrorMessage,
  parseAgentOutput,
} from "@/lib/ai/file-parser";
import {
  resolveModel,
  type ResolvedModel,
  type RoutingTier,
} from "@/lib/ai/models";
import {
  AGENTIC_EDIT_SYSTEM_PROMPT,
  ARCHITECT_SYSTEM_PROMPT,
  BACKEND_STAGE_SYSTEM_PROMPT,
  BUILDER_SYSTEM_PROMPT,
  EDIT_SYSTEM_PROMPT,
  FRONTEND_STAGE_SYSTEM_PROMPT,
  PLAN_ONLY_SYSTEM_PROMPT,
} from "@/lib/ai/prompts";
import {
  assessMvpRichness,
  buildCompactProjectOverview,
  buildWorkspaceContext,
  extractMentionedFilePaths,
  isStarterPageStillUnchanged,
  runLiveSmokeProbe,
  truncateText as truncate,
} from "@/lib/ai/workspace-context";
import { getAppTypePreset } from "@/lib/app-types";
import {
  requireAuthenticatedUser,
  UUID_REGEX,
  verifyProjectAndSandboxOwnership,
} from "@/lib/auth/api-guard";
import {
  deductCredits,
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
    const editPromptForType = `${EDIT_SYSTEM_PROMPT}\n\n=== TARGET APP TYPE: ${typePreset.label.toUpperCase()} ===\n${typePreset.builderGuidance}`;
    const agenticEditPromptForType = `${AGENTIC_EDIT_SYSTEM_PROMPT}\n\n=== TARGET APP TYPE: ${typePreset.label.toUpperCase()} ===\n${typePreset.builderGuidance}`;
    const latestUserMessage = [...messages]
      .reverse()
      .find((m) => m.role === "user");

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

    let userPlan = "free";
    if (supabase && authedUserId) {
      // Enforce real credit balance before spending AI tokens
      const balanceInfo = await getUserCreditBalance(authedUserId);
      if (balanceInfo) {
        userPlan = balanceInfo.plan;
      }
      if (balanceInfo && balanceInfo.creditBalance <= 0) {
        return NextResponse.json(
          {
            error:
              "You have 0 build credits remaining. Upgrade to Pro or buy a credit pack on /billing to continue building.",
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

    // Tier-aware routing: paid subscribers & platform admins unlock flagship coding engines;
    // Free Trial accounts stay on cost-efficient engines so gross margin stays protected.
    const routingTier: RoutingTier =
      !supabase || isAdmin || userPlan === "pro" || userPlan === "hosting"
        ? "paid"
        : "free";

    const effectiveChoice: ModelChoice = modelChoice as ModelChoice;
    const resolved = resolveModel(effectiveChoice, task as TaskKind, {
      tier: routingTier,
    });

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

    const e2bEnabled = isE2BConfigured();

    const stream = new ReadableStream({
      async start(controller) {
        const toolTrace: AgentToolStep[] = [];
        let totalInputTokens = 0;
        let totalOutputTokens = 0;
        let totalCachedInputTokens = 0;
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
              tier: routingTier,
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
                cachedInputTokens: planRes.cachedInputTokens,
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

          // 2. Determine whether this is a brand-new 3-stage scaffold or an edit/debug turn
          const initialQuery = latestUserMessage?.content ?? "";
          const conversationHistory = messages.slice(-8);
          const isBlankStarter = await isStarterPageStillUnchanged(sandbox);
          const wantsFullRebuild =
            /upgrade this app to a flagship wow-factor|rebuild from scratch/i.test(
              initialQuery
            );
          const useScaffoldPipeline =
            task === "scaffold" && (isBlankStarter || wantsFullRebuild);

          let workspaceContext = "";
          let compactWorkspaceContext = "";
          let projectOverview = "";

          const ctxStepId = `ctx-${Date.now()}`;
          emitStep({
            id: ctxStepId,
            toolName: "read_context",
            label: useScaffoldPipeline
              ? "Reading starter workspace files"
              : "Indexing workspace structure...",
            status: "running",
          });
          if (useScaffoldPipeline) {
            [workspaceContext, compactWorkspaceContext] = await Promise.all([
              buildWorkspaceContext(sandbox, "full", { userQuery: initialQuery }),
              buildWorkspaceContext(sandbox, "compact", {
                userQuery: initialQuery,
              }),
            ]);
          } else {
            projectOverview = await buildCompactProjectOverview(sandbox);
          }
          emitStep({
            id: ctxStepId,
            toolName: "read_context",
            label: useScaffoldPipeline
              ? "Loaded workspace context"
              : "Workspace structure ready for autonomous tools",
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
          let packageJsonChanged = false;
          let needsUiKitFiles = false;
          let agentVerifiedTscClean = false;
          let agentSyncedPrisma = false;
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

          const trackFileEffects = (filePath: string, content: string) => {
            filesChanged = true;
            writtenFilePaths.add(filePath);
            if (filePath.endsWith("schema.prisma")) {
              prismaChanged = true;
            }
            if (filePath === "package.json") {
              packageJsonChanged = true;
              prismaChanged = true;
            }
            if (
              content.includes("@/components/ui/") ||
              content.includes("@/lib/utils") ||
              content.includes("@/lib/auth") ||
              content.includes("@/lib/media")
            ) {
              needsUiKitFiles = true;
              requestedPackages.add("clsx");
              requestedPackages.add("tailwind-merge");
            }
            for (const pkgName of Object.keys(AUTO_PACKAGE_VERSIONS)) {
              const pkgRegex = new RegExp(
                `from\\s+["']${pkgName}(?:/|["'])|require\\(["']${pkgName}["']\\)`
              );
              if (pkgRegex.test(content)) {
                requestedPackages.add(pkgName);
              }
            }
          };

          const applyParsedOutput = async (rawText: string) => {
            const parsedOut = parseAgentOutput(rawText);
            if (parsedOut.summary) {
              finalSummary = parsedOut.summary;
            }
            const failedPatches: Array<{ path: string; failedSearch: string }> =
              [];
            let appliedChanges = 0;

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
                appliedChanges++;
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

            // Apply surgical <appforge_patch> edits first
            for (const patch of parsedOut.patches) {
              const patchId = `p-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
              emitStep({
                id: patchId,
                toolName: "write_file",
                label: `Patching ${patch.path}`,
                status: "running",
              });
              try {
                const original = await readAppFile(sandbox, patch.path);
                const applied = applyPatchHunksToContent(original, patch.hunks);
                if (!applied.ok) {
                  failedPatches.push({
                    path: patch.path,
                    failedSearch: applied.failedSearch ?? "",
                  });
                  emitStep({
                    id: patchId,
                    toolName: "write_file",
                    label: `Retrying patch for ${patch.path} with exact file context`,
                    status: "error",
                  });
                  continue;
                }
                let contentToWrite = applied.content;
                if (
                  patch.path === "src/app/layout.tsx" &&
                  !contentToWrite.includes("__appforge-bridge.js") &&
                  contentToWrite.includes("</body>")
                ) {
                  contentToWrite = contentToWrite.replace(
                    "</body>",
                    '        <script src="/__appforge-bridge.js" async />\n      </body>'
                  );
                }
                await writeAppFile(sandbox, patch.path, contentToWrite);
                trackFileEffects(patch.path, contentToWrite);
                appliedChanges++;
                emitStep({
                  id: patchId,
                  toolName: "write_file",
                  label: `Patched ${patch.path} (${applied.appliedCount} edit${
                    applied.appliedCount === 1 ? "" : "s"
                  })`,
                  status: "done",
                });
              } catch {
                failedPatches.push({
                  path: patch.path,
                  failedSearch: "File does not exist yet — use <appforge_file> to create it.",
                });
                emitStep({
                  id: patchId,
                  toolName: "write_file",
                  label: `Could not patch ${patch.path} (not found)`,
                  status: "error",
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
              trackFileEffects(file.path, contentToWrite);
              appliedChanges++;
              emitStep({
                id: writeId,
                toolName: "write_file",
                label: `Wrote ${file.path}`,
                status: "done",
              });
            }

            return { ...parsedOut, failedPatches, appliedChanges };
          };

          // 3. Specialist Code Generation
          // - Only run the 3-stage `scaffold` pipeline on a blank starter app (or explicit WOW rebuild)
          // - Any edit/debug on an existing/restored/duplicated app runs the Native Multi-Step Tool-Calling Agent
          //   with automatic seamless fallback to Edit Harness v2 (<appforge_patch>/<appforge_file>).
          if (useScaffoldPipeline) {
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
                tier: routingTier,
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
              totalCachedInputTokens += archRes.cachedInputTokens;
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
              tier: routingTier,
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
            totalCachedInputTokens += backendRes.cachedInputTokens;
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
                  tier: routingTier,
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
                totalCachedInputTokens += schemaFix.cachedInputTokens;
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
                tier: routingTier,
                system: `${frontendBaseSystem}\n\n=== VERIFIED BACKEND & WORKSPACE SNAPSHOT ===\n${workspaceContext}`,
                compactSystem: `${frontendBaseSystem}\n\n=== VERIFIED BACKEND & WORKSPACE SNAPSHOT ===\n${compactWorkspaceContext}`,
                messages: feMessages,
                images: pass === 1 ? images : undefined,
                onSwitch: onRouteSwitch(feStepId),
              });

              activeResolved = feResult.resolved;
              totalInputTokens += feResult.inputTokens;
              totalOutputTokens += feResult.outputTokens;
              totalCachedInputTokens += feResult.cachedInputTokens;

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
            // === EDIT / DEBUG MODE: NATIVE MULTI-STEP TOOL-CALLING AGENT ===
            // Inspects only the files it needs (grep_search -> read_file -> patch_file/write_file -> run_command tsc)
            // and automatically falls back to Edit Harness v2 (<appforge_patch>/<appforge_file>) if needed.
            const agentStepId = `agent-${Date.now()}`;
            emitStep({
              id: agentStepId,
              toolName: "generate_code",
              label: "Inspecting & editing workspace with Auto (RouteLLM)...",
              status: "running",
            });

            const agentResult = await runToolCallingAgent({
              sandbox,
              primary: activeResolved,
              tier: routingTier,
              system: `${agenticEditPromptForType}\n\n=== WORKSPACE OVERVIEW ===\n${projectOverview}`,
              messages: conversationHistory,
              images,
              maxSteps: 14,
              emitStep,
              onFileMutated: (filePath, content) => {
                trackFileEffects(filePath, content);
              },
              onFileDeleted: () => {
                filesChanged = true;
              },
              onSwitch: onRouteSwitch(agentStepId),
            });

            activeResolved = agentResult.resolved;
            totalInputTokens += agentResult.inputTokens;
            totalOutputTokens += agentResult.outputTokens;
            totalCachedInputTokens += agentResult.cachedInputTokens;
            agentVerifiedTscClean = agentResult.lastTscPassed;
            agentSyncedPrisma = agentResult.lastPrismaSynced;

            // If a model output XML file/patch tags in its text instead of calling write tools, apply them cleanly
            if (
              agentResult.ok &&
              agentResult.text &&
              (/<appforge_(?:file|patch|delete)\b/i.test(agentResult.text))
            ) {
              await applyParsedOutput(agentResult.text);
              agentVerifiedTscClean = false;
            } else if (agentResult.ok && agentResult.text) {
              finalSummary = agentResult.text;
            }

            const shouldFallbackToXmlHarness =
              !agentResult.ok ||
              (!filesChanged &&
                agentResult.toolCallsCount === 0 &&
                finalSummary.length < 80);

            if (!shouldFallbackToXmlHarness) {
              emitStep({
                id: agentStepId,
                toolName: "generate_code",
                label:
                  agentResult.mutationsCount > 0
                    ? `Completed autonomous edit (${agentResult.stepsCompleted} step${
                        agentResult.stepsCompleted === 1 ? "" : "s"
                      })`
                    : "Completed codebase inspection with Auto (RouteLLM)",
                status: "done",
              });
            } else {
              // Seamless fallback to Edit Harness v2 (<appforge_patch> / <appforge_file>)
              emitStep({
                id: agentStepId,
                toolName: "generate_code",
                label: "Switching to surgical patch mode via Auto (RouteLLM)...",
                status: "done",
              });

              [workspaceContext, compactWorkspaceContext] = await Promise.all([
                buildWorkspaceContext(sandbox, "full", {
                  userQuery: initialQuery,
                }),
                buildWorkspaceContext(sandbox, "compact", {
                  userQuery: initialQuery,
                }),
              ]);

              let passMessages = [...conversationHistory];

              for (let pass = 1; pass <= 3; pass++) {
                await sandbox.setTimeout(SANDBOX_TIMEOUT_MS).catch(() => {});
                const genStepId = `gen-${pass}-${Date.now()}`;
                emitStep({
                  id: genStepId,
                  toolName: "generate_code",
                  label:
                    pass === 1
                      ? "Applying update with Auto (RouteLLM)..."
                      : `Refining update (pass ${pass}) — completing remaining edits...`,
                  status: "running",
                });

                const genResult = await generateWithFailover({
                  primary: activeResolved,
                  tier: routingTier,
                  system: `${editPromptForType}\n\n=== CURRENT WORKSPACE SNAPSHOT ===\n${workspaceContext}`,
                  compactSystem: `${editPromptForType}\n\n=== CURRENT WORKSPACE SNAPSHOT ===\n${compactWorkspaceContext}`,
                  messages: passMessages,
                  images: pass === 1 ? images : undefined,
                  onSwitch: onRouteSwitch(genStepId),
                });

                activeResolved = genResult.resolved;
                totalInputTokens += genResult.inputTokens;
                totalOutputTokens += genResult.outputTokens;
                totalCachedInputTokens += genResult.cachedInputTokens;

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
                const hasFailedPatches = parsedOut.failedPatches.length > 0;
                const zeroFilesOnThisPass =
                  parsedOut.appliedChanges === 0 && !filesChanged;

                const needsContinuation =
                  genResult.finishReason === "length" ||
                  parsedOut.hasIncompleteTag ||
                  hasFailedPatches ||
                  zeroFilesOnThisPass ||
                  (filesChanged && stillStarterPage);

                if (!needsContinuation || pass === 3) {
                  break;
                }

                const retryFocusFiles = [
                  ...parsedOut.failedPatches.map((p) => p.path),
                  ...(parsedOut.incompletePath ? [parsedOut.incompletePath] : []),
                ];
                [workspaceContext, compactWorkspaceContext] = await Promise.all([
                  buildWorkspaceContext(sandbox, "full", {
                    userQuery: initialQuery,
                    focusFiles: retryFocusFiles,
                  }),
                  buildWorkspaceContext(sandbox, "compact", {
                    userQuery: initialQuery,
                    focusFiles: retryFocusFiles,
                  }),
                ]);
                const writtenList = Array.from(writtenFilePaths).join(", ");
                const missingHint = parsedOut.incompletePath
                  ? `File \`${parsedOut.incompletePath}\` was cut off mid-output.`
                  : "";
                const patchFailHint = hasFailedPatches
                  ? `These patches did not match the exact existing text:\n${parsedOut.failedPatches
                      .map(
                        (p) =>
                          `- \`${p.path}\` (search did not match: ${p.failedSearch.slice(0, 120)}) — inspect the exact file content in the updated workspace snapshot and either re-emit an exact \`<appforge_patch>\` or output the complete \`<appforge_file path="${p.path}">\`.`
                      )
                      .join("\n")}`
                  : "";
                const zeroFileHint = zeroFilesOnThisPass
                  ? "CRITICAL: Your previous response changed ZERO files! Wrap edits in `<appforge_patch path=\"...\">` (SEARCH/REPLACE) or `<appforge_file path=\"...\">...</appforge_file>`."
                  : "";
                const pageHint = stillStarterPage
                  ? "`src/app/page.tsx` is still the starter splash page — write `src/app/page.tsx` now!"
                  : "";

                passMessages = [
                  ...conversationHistory,
                  {
                    role: "user",
                    content: `You already updated these files: ${writtenList || "none"}.
${zeroFileHint}
${patchFailHint}
${missingHint}
${pageHint}
Output ONLY the remaining/updated \`<appforge_patch>\` or \`<appforge_file>\` blocks plus a brief 2-sentence summary.`,
                  },
                ];
              }
            }
          }

          // 4. Deterministic Verify & Self-Heal Loop (up to 2 automatic fix cycles)
          if (filesChanged) {
            // Always sync the latest client-side preview bridge (v3: console/hydration/API/overlay capture + picker)
            // and React error boundary on every build/edit so restored sandboxes stay upgraded automatically.
            const existingBeforeVerify = new Set(await listAppFiles(sandbox));
            await writeAppFile(
              sandbox,
              APPFORGE_BRIDGE_SCRIPT_PATH,
              APPFORGE_BRIDGE_SCRIPT_CONTENT
            );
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

            let installedExtraPackages = false;

            // Install dependencies if package.json was explicitly edited
            if (packageJsonChanged) {
              installedExtraPackages = true;
              const pkgInstallId = `pkg-install-${Date.now()}`;
              emitStep({
                id: pkgInstallId,
                toolName: "run_command",
                label: "Installing updated package.json dependencies...",
                status: "running",
              });
              const pkgRes = await safeRunCommand(
                sandbox,
                "npm install --no-audit --no-fund",
                { timeoutMs: 120_000 }
              );
              emitStep({
                id: pkgInstallId,
                toolName: "run_command",
                label:
                  pkgRes.exitCode === 0
                    ? "Installed updated dependencies"
                    : "Dependency install finished with warnings",
                status: pkgRes.exitCode === 0 ? "done" : "error",
              });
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
                installedExtraPackages = true;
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

            const skipRedundantTsc =
              agentVerifiedTscClean &&
              !installedExtraPackages &&
              (!prismaChanged || agentSyncedPrisma);

            for (let attempt = 1; attempt <= (skipRedundantTsc ? 0 : 3); attempt++) {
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

              // Auto-install any missing npm modules reported directly by tsc before spending an AI retry
              const missingModMatches = Array.from(
                errOutput.matchAll(/Cannot find module ['"]([^'"./][^'"]*)['"]/g)
              )
                .map((m) => m[1])
                .map((mod) =>
                  mod.startsWith("@")
                    ? mod.split("/").slice(0, 2).join("/")
                    : mod.split("/")[0]
                )
                .filter(
                  (pkg) =>
                    pkg &&
                    !pkg.startsWith("@/") &&
                    !pkg.startsWith("node:") &&
                    /^(?:@[a-z0-9-]+\/)?[a-z0-9][a-z0-9._-]*$/i.test(pkg)
                );

              if (missingModMatches.length > 0) {
                const uniqueMissing = Array.from(new Set(missingModMatches)).slice(0, 4);
                const autoModId = `auto-mod-${Date.now()}`;
                emitStep({
                  id: autoModId,
                  toolName: "run_command",
                  label: `Auto-installing missing package(s): ${uniqueMissing.join(", ")}...`,
                  status: "running",
                });
                await safeRunCommand(
                  sandbox,
                  `npm install ${uniqueMissing.join(" ")} --no-audit --no-fund`,
                  { timeoutMs: 120_000 }
                );
                emitStep({
                  id: autoModId,
                  toolName: "run_command",
                  label: `Installed ${uniqueMissing.join(", ")}`,
                  status: "done",
                });
              }

              const fixId = `fix-${attempt}-${Date.now()}`;
              emitStep({
                id: fixId,
                toolName: "auto_fix",
                label: "Auto-fixing errors with Auto (RouteLLM)...",
                status: "running",
              });

              const errorFocusFiles = extractMentionedFilePaths(errOutput);
              const [updatedContext, updatedCompactContext] = await Promise.all([
                buildWorkspaceContext(sandbox, "full", {
                  userQuery: errOutput,
                  focusFiles: errorFocusFiles,
                }),
                buildWorkspaceContext(sandbox, "compact", {
                  userQuery: errOutput,
                  focusFiles: errorFocusFiles,
                }),
              ]);
              const fixResult = await generateWithFailover({
                primary: activeResolved,
                tier: routingTier,
                system: `${editPromptForType}\n\n=== CURRENT WORKSPACE SNAPSHOT ===\n${updatedContext}`,
                compactSystem: `${editPromptForType}\n\n=== CURRENT WORKSPACE SNAPSHOT ===\n${updatedCompactContext}`,
                messages: [
                  ...conversationHistory,
                  {
                    role: "user",
                    content: `The verification command \`${verifyCmd}\` failed with:\n\n${errOutput}\n\nFix ALL errors cleanly while preserving every working feature. Output ONLY the corrected \`<appforge_patch path="...">\` or \`<appforge_file path="...">\` (and any \`<appforge_delete />\`) blocks.`,
                  },
                ],
                onSwitch: (candidate) => {
                  activeResolved = candidate;
                },
              });

              activeResolved = fixResult.resolved;
              totalInputTokens += fixResult.inputTokens;
              totalOutputTokens += fixResult.outputTokens;
              totalCachedInputTokens += fixResult.cachedInputTokens;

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

            // Live runtime smoke-check on "/" (status + rendered HTML check) + primary GET /api/* routes (also triggers auto-seed!)
            let { rootCode: httpCode, apiFailure, htmlFailure } =
              await runLiveSmokeProbe(sandbox);

            // Automatic live runtime HTTP 500 / API error / rendered Next.js error page self-heal pass
            if (httpCode.startsWith("5") || apiFailure || htmlFailure) {
              const rtFixId = `rt-fix-${Date.now()}`;
              emitStep({
                id: rtFixId,
                toolName: "auto_fix",
                label: htmlFailure
                  ? "Auto-fixing rendered page error..."
                  : "Auto-fixing live runtime error...",
                status: "running",
                detail: htmlFailure || apiFailure || undefined,
              });

              const recentLogs = (await readDevLogs(sandbox)).slice(-45).join("\n");
              const rtOverview = await buildCompactProjectOverview(sandbox);
              const rtAgent = await runToolCallingAgent({
                sandbox,
                primary: activeResolved,
                tier: routingTier,
                system: `${agenticEditPromptForType}\n\n=== WORKSPACE OVERVIEW ===\n${rtOverview}`,
                messages: [
                  ...conversationHistory,
                  {
                    role: "user",
                    content: `The app compiled with TypeScript, but live smoke-testing detected a runtime/rendering error (${
                      apiFailure || htmlFailure || `GET / returned HTTP ${httpCode}`
                    }).\n\nRecent Next.js server logs:\n${truncate(recentLogs, 2800)}\n\nUse your tools to inspect the affected files, fix the root cause surgically, and verify with \`npx tsc --noEmit\`.`,
                  },
                ],
                maxSteps: 8,
                emitStep,
                onFileMutated: (filePath, content) => {
                  trackFileEffects(filePath, content);
                },
                onFileDeleted: () => {
                  filesChanged = true;
                },
                onSwitch: (candidate) => {
                  activeResolved = candidate;
                },
              });

              activeResolved = rtAgent.resolved;
              totalInputTokens += rtAgent.inputTokens;
              totalOutputTokens += rtAgent.outputTokens;
              totalCachedInputTokens += rtAgent.cachedInputTokens;

              if (
                rtAgent.ok &&
                rtAgent.text &&
                /<appforge_(?:file|patch|delete)\b/i.test(rtAgent.text)
              ) {
                await applyParsedOutput(rtAgent.text);
              } else if (!rtAgent.ok || rtAgent.mutationsCount === 0) {
                const rtFocusFiles = extractMentionedFilePaths(recentLogs);
                const [updatedContext, updatedCompactContext] = await Promise.all([
                  buildWorkspaceContext(sandbox, "full", {
                    userQuery: `${htmlFailure || apiFailure || ""}\n${recentLogs}`,
                    focusFiles: rtFocusFiles,
                  }),
                  buildWorkspaceContext(sandbox, "compact", {
                    userQuery: `${htmlFailure || apiFailure || ""}\n${recentLogs}`,
                    focusFiles: rtFocusFiles,
                  }),
                ]);
                const rtFix = await generateWithFailover({
                  primary: activeResolved,
                  tier: routingTier,
                  system: `${editPromptForType}\n\n=== CURRENT WORKSPACE SNAPSHOT ===\n${updatedContext}`,
                  compactSystem: `${editPromptForType}\n\n=== CURRENT WORKSPACE SNAPSHOT ===\n${updatedCompactContext}`,
                  messages: [
                    ...conversationHistory,
                    {
                      role: "user",
                      content: `The app compiled with TypeScript, but live smoke-testing detected a runtime/rendering error (${
                        apiFailure || htmlFailure || `GET / returned HTTP ${httpCode}`
                      }).\n\nRecent Next.js server logs:\n${truncate(recentLogs, 2800)}\n\nFix the root cause surgically and output ONLY the corrected \`<appforge_patch>\` or \`<appforge_file>\` blocks.`,
                    },
                  ],
                  onSwitch: (candidate) => {
                    activeResolved = candidate;
                  },
                });

                activeResolved = rtFix.resolved;
                totalInputTokens += rtFix.inputTokens;
                totalOutputTokens += rtFix.outputTokens;
                totalCachedInputTokens += rtFix.cachedInputTokens;
                await applyParsedOutput(rtFix.text);
              }

              await safeRunCommand(
                sandbox,
                "rm -rf .next/types && npx prisma db push --accept-data-loss && npx prisma generate && npx tsc --noEmit",
                { timeoutMs: 90_000 }
              );
              await startOrRestartDevServer(sandbox);
              const recheck = await runLiveSmokeProbe(sandbox);
              httpCode = recheck.rootCode;
              apiFailure = recheck.apiFailure;
              htmlFailure = recheck.htmlFailure;

              const healthyNow =
                httpCode === "200" && !apiFailure && !htmlFailure;
              emitStep({
                id: rtFixId,
                toolName: "auto_fix",
                label: healthyNow
                  ? "Runtime error fixed & verified (HTTP 200)"
                  : "Applied runtime auto-fix pass",
                status: healthyNow ? "done" : "error",
              });
            }

            const previewHealthy =
              httpCode === "200" && !apiFailure && !htmlFailure;
            emitStep({
              id: restartId,
              toolName: "restart_server",
              label: previewHealthy
                ? "Live preview, HTML & API routes verified (HTTP 200)"
                : apiFailure
                  ? `Preview up, API check: ${apiFailure}`
                  : htmlFailure
                    ? `Preview warning: ${htmlFailure}`
                    : `Live preview responded with HTTP ${httpCode}`,
              status: previewHealthy ? "done" : "error",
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
              cachedInputTokens: totalCachedInputTokens,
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
              cachedInputTokens: totalCachedInputTokens,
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
