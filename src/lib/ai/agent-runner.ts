import { generateText, stepCountIs } from "ai";
import type { Sandbox } from "e2b";
import {
  createSandboxAgentTools,
  type SandboxAgentToolsState,
} from "@/lib/ai/agent-tools";
import {
  buildModelMessages,
  type SimpleChatMessage,
} from "@/lib/ai/failover";
import { extractErrorMessage } from "@/lib/ai/file-parser";
import { getFallbackModels, type ResolvedModel } from "@/lib/ai/models";
import { extractTokenUsage } from "@/lib/billing/credits";
import { SANDBOX_TIMEOUT_MS } from "@/lib/sandbox/e2b";
import type { AgentToolStep } from "@/lib/types";

export interface ToolCallingAgentParams {
  sandbox: Sandbox;
  primary: ResolvedModel;
  system: string;
  messages: SimpleChatMessage[];
  images?: string[];
  maxSteps?: number;
  emitStep: (step: AgentToolStep) => void;
  onFileMutated: (filePath: string, content: string) => void;
  onFileDeleted: (filePath: string) => void;
  onSwitch: (candidate: ResolvedModel, reason: string) => void;
}

export interface ToolCallingAgentResult {
  ok: boolean;
  text: string;
  resolved: ResolvedModel;
  inputTokens: number;
  outputTokens: number;
  toolCallsCount: number;
  mutationsCount: number;
  lastTscPassed: boolean;
  lastPrismaSynced: boolean;
  stepsCompleted: number;
  fallbackReason?: string;
}

/**
 * Runs a true multi-step native tool-calling coding agent loop (list_files, grep_search,
 * read_file, patch_file, write_file, delete_file, run_command) with cross-provider failover
 * and safe fallback signaling when no provider supports reliable tool execution.
 */
export async function runToolCallingAgent(
  params: ToolCallingAgentParams
): Promise<ToolCallingAgentResult> {
  const {
    sandbox,
    primary,
    system,
    messages,
    images,
    maxSteps = 14,
    emitStep,
    onFileMutated,
    onFileDeleted,
    onSwitch,
  } = params;

  const hasImages = Boolean(images && images.length > 0);
  const rawCandidates = [primary, ...getFallbackModels(primary)];
  const isVisionProvider = (p: ResolvedModel["provider"]) =>
    p === "anthropic" || p === "openai" || p === "gemini";

  // Native tool-calling priority: flagship Anthropic/OpenAI/Gemini first, then Groq/Grok
  const candidates = hasImages
    ? [
        ...rawCandidates.filter((c) => isVisionProvider(c.provider)),
        ...rawCandidates.filter((c) => !isVisionProvider(c.provider)),
      ]
    : rawCandidates;

  let totalInputTokens = 0;
  let totalOutputTokens = 0;
  let lastError = "Native tool-calling agent did not complete.";
  let lastResolved: ResolvedModel = primary;

  const { tools, state: toolState } = createSandboxAgentTools({
    sandbox,
    emitStep,
    onFileMutated,
    onFileDeleted,
  });

  for (let i = 0; i < candidates.length; i++) {
    const candidate = candidates[i];
    lastResolved = candidate;
    if (i > 0) {
      onSwitch(candidate, lastError);
    }

    const mutationsBeforeCandidate = toolState.mutationsCount;
    let stepsForCandidate = 0;

    try {
      const effectiveMessages =
        candidate.provider === "groq" ? messages.slice(-4) : messages.slice(-8);
      const modelMessages = buildModelMessages(
        effectiveMessages,
        isVisionProvider(candidate.provider) ? images : undefined
      );

      const isGemini3 =
        candidate.provider === "gemini" &&
        /^gemini-3/i.test(candidate.modelId);

      const maxOutputTokens =
        candidate.provider === "groq"
          ? 6000
          : candidate.provider === "gemini"
            ? 16384
            : 12288;

      const res = await generateText({
        model: candidate.model,
        system,
        messages: modelMessages,
        tools,
        stopWhen: stepCountIs(maxSteps),
        maxOutputTokens,
        maxRetries: 1,
        abortSignal: AbortSignal.timeout(165_000),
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
        onStepFinish: async () => {
          stepsForCandidate++;
          // Keep the E2B sandbox alive across long multi-step reasoning loops
          await sandbox.setTimeout(SANDBOX_TIMEOUT_MS).catch(() => {});
        },
      });

      const inputChars =
        system.length +
        effectiveMessages.reduce((sum, m) => sum + m.content.length, 0);
      const usage = extractTokenUsage(res, {
        inputChars: inputChars * Math.max(1, stepsForCandidate),
        outputChars: Math.max(res.text.length, toolState.toolCallsCount * 350),
      });
      totalInputTokens += usage.inputTokens;
      totalOutputTokens += usage.outputTokens;

      const finalText = res.text?.trim() || "";

      // If the model finished with zero tool calls AND zero useful text, try next candidate
      if (toolState.toolCallsCount === 0 && finalText.length < 30) {
        lastError = `Agent returned empty response without tool calls (finishReason: ${String(
          res.finishReason ?? "unknown"
        )}).`;
        continue;
      }

      return {
        ok: true,
        text: finalText,
        resolved: candidate,
        inputTokens: totalInputTokens,
        outputTokens: totalOutputTokens,
        toolCallsCount: toolState.toolCallsCount,
        mutationsCount: toolState.mutationsCount,
        lastTscPassed: toolState.lastTscPassed,
        lastPrismaSynced: toolState.lastPrismaSynced,
        stepsCompleted: stepsForCandidate,
      };
    } catch (err) {
      lastError = extractErrorMessage(err);
      console.error(
        `Tool-calling agent failed on ${candidate.provider}/${candidate.modelId}:`,
        lastError
      );

      // Estimate partial token burn if multiple steps executed before the error
      if (stepsForCandidate > 0) {
        totalInputTokens += Math.max(800, stepsForCandidate * 1800);
        totalOutputTokens += Math.max(200, stepsForCandidate * 450);
      }

      // If this candidate ALREADY mutated files in the sandbox before failing mid-loop,
      // stop retrying from scratch and hand off to the deterministic verify & self-heal loop!
      if (toolState.mutationsCount > mutationsBeforeCandidate) {
        return {
          ok: true,
          text: "",
          resolved: candidate,
          inputTokens: totalInputTokens,
          outputTokens: totalOutputTokens,
          toolCallsCount: toolState.toolCallsCount,
          mutationsCount: toolState.mutationsCount,
          lastTscPassed: false,
          lastPrismaSynced: toolState.lastPrismaSynced,
          stepsCompleted: stepsForCandidate,
          fallbackReason: `Mid-loop handoff after ${toolState.mutationsCount} file edit(s): ${lastError}`,
        };
      }
    }
  }

  return buildFailedResult(
    lastResolved,
    totalInputTokens,
    totalOutputTokens,
    toolState,
    lastError
  );
}

function buildFailedResult(
  resolved: ResolvedModel,
  inputTokens: number,
  outputTokens: number,
  state: SandboxAgentToolsState,
  fallbackReason: string
): ToolCallingAgentResult {
  return {
    ok: false,
    text: "",
    resolved,
    inputTokens,
    outputTokens,
    toolCallsCount: state.toolCallsCount,
    mutationsCount: state.mutationsCount,
    lastTscPassed: state.lastTscPassed,
    lastPrismaSynced: state.lastPrismaSynced,
    stepsCompleted: 0,
    fallbackReason,
  };
}
