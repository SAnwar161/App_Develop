import { generateText, type ModelMessage } from "ai";
import { extractErrorMessage } from "@/lib/ai/file-parser";
import {
  getFallbackModels,
  type ResolvedModel,
  type RoutingTier,
} from "@/lib/ai/models";
import { truncateText } from "@/lib/ai/workspace-context";
import { extractTokenUsage } from "@/lib/billing/credits";

export interface SimpleChatMessage {
  role: "user" | "assistant" | "system";
  content: string;
}

export function buildModelMessages(
  messages: SimpleChatMessage[],
  images?: string[]
): ModelMessage[] {
  const sliced = messages.slice(-6).map((m) => ({
    role: m.role,
    content: truncateText(m.content, 4000),
  }));

  if (!images || images.length === 0) {
    return sliced;
  }

  // Attach reference screenshots to the latest user message for multimodal vision generation
  const lastUserIdx = [...sliced].map((m) => m.role).lastIndexOf("user");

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

export async function generateWithFailover(params: {
  primary: ResolvedModel;
  tier?: RoutingTier;
  system: string;
  compactSystem?: string;
  messages: SimpleChatMessage[];
  images?: string[];
  maxTokensOverride?: number;
  onSwitch: (candidate: ResolvedModel, reason: string) => void;
}): Promise<{
  text: string;
  finishReason: string;
  resolved: ResolvedModel;
  inputTokens: number;
  outputTokens: number;
  cachedInputTokens: number;
}> {
  const hasImages = Boolean(params.images && params.images.length > 0);
  const rawCandidates = [
    params.primary,
    ...getFallbackModels(params.primary, { tier: params.tier }),
  ];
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

      // Enable Anthropic ephemeral prompt caching on the system prompt (90% off cached input reads!)
      const useAnthropicCaching = candidate.provider === "anthropic";
      const finalMessages: ModelMessage[] = useAnthropicCaching
        ? [
            {
              role: "system",
              content: effectiveSystem,
              providerOptions: {
                anthropic: { cacheControl: { type: "ephemeral" } },
              },
            },
            ...modelMessages,
          ]
        : modelMessages;

      const isGemini3 =
        candidate.provider === "gemini" &&
        /^gemini-3/i.test(candidate.modelId);

      const res = await generateText({
        model: candidate.model,
        system: useAnthropicCaching ? undefined : effectiveSystem,
        messages: finalMessages,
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
          `Model returned empty output (finishReason: ${String(
            res.finishReason ?? "unknown"
          )}).`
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
        cachedInputTokens: usage.cachedInputTokens,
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
