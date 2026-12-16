import { createAnthropic } from "@ai-sdk/anthropic";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createGroq } from "@ai-sdk/groq";
import { createOpenAI } from "@ai-sdk/openai";
import { createXai } from "@ai-sdk/xai";
import type { LanguageModel } from "ai";
import type { ModelChoice, ModelOption, TaskKind } from "@/lib/types";

export const MODEL_OPTIONS: ModelOption[] = [
  {
    id: "auto",
    label: "Auto (RouteLLM)",
    provider: "auto",
    tier: "auto",
    description: "Automatically selects the best AI engine for every build step",
  },
];

export type InternalProvider =
  | "anthropic"
  | "openai"
  | "gemini"
  | "groq"
  | "grok";

export type RoutingTier = "free" | "paid";

type InternalTarget =
  | "anthropic-pro"
  | "anthropic-fast"
  | "openai-pro"
  | "openai-fast"
  | "gemini-pro"
  | "gemini-flash"
  | "grok-pro"
  | "grok-fast";

export interface ResolvedModel {
  model: LanguageModel;
  provider: InternalProvider;
  modelId: string;
  choiceUsed: InternalTarget;
}

function getSecondaryKeyInfo() {
  const groqEnv = process.env.GROQ_API_KEY?.trim() || "";
  const xaiEnv = process.env.XAI_API_KEY?.trim() || "";

  // Auto-detect Groq keys (gsk_...) even if placed in XAI_API_KEY
  if (groqEnv) {
    return { kind: "groq" as const, apiKey: groqEnv };
  }
  if (xaiEnv.startsWith("gsk_")) {
    return { kind: "groq" as const, apiKey: xaiEnv };
  }
  if (xaiEnv) {
    return { kind: "grok" as const, apiKey: xaiEnv };
  }
  return { kind: null, apiKey: "" };
}

function getConfiguredProviders() {
  const secondary = getSecondaryKeyInfo();
  const hasAnthropic = Boolean(process.env.ANTHROPIC_API_KEY?.trim());
  const hasOpenAI = Boolean(process.env.OPENAI_API_KEY?.trim());
  const hasGemini = Boolean(process.env.GOOGLE_GENERATIVE_AI_API_KEY?.trim());
  const hasGrok = Boolean(secondary.kind);

  return {
    hasAnthropic,
    hasOpenAI,
    hasGemini,
    hasGrok,
    hasAny: hasAnthropic || hasOpenAI || hasGemini || hasGrok,
    secondaryKind: secondary.kind,
  };
}

function getModelIds() {
  return {
    anthropicPro:
      process.env.ANTHROPIC_PRO_MODEL?.trim() || "claude-sonnet-4-5",
    anthropicFast:
      process.env.ANTHROPIC_FAST_MODEL?.trim() || "claude-haiku-4-5",
    openaiPro: process.env.OPENAI_PRO_MODEL?.trim() || "gpt-4.1",
    openaiFast: process.env.OPENAI_FAST_MODEL?.trim() || "gpt-4.1-mini",
    geminiFast:
      process.env.GEMINI_FAST_MODEL?.trim() || "gemini-3.5-flash-lite",
    geminiPro:
      process.env.GEMINI_PRO_MODEL?.trim() || "gemini-3-flash-preview",
    groqFast: process.env.GROQ_FAST_MODEL?.trim() || "qwen/qwen3.8-27b",
    groqPro: process.env.GROQ_PRO_MODEL?.trim() || "openai/gpt-oss-120b",
    grokFast: process.env.GROK_FAST_MODEL?.trim() || "grok-4.20-non-reasoning",
    grokPro: process.env.GROK_PRO_MODEL?.trim() || "grok-4.7",
  };
}

function instantiateTarget(target: InternalTarget): ResolvedModel | null {
  const ids = getModelIds();

  if (target === "anthropic-pro" || target === "anthropic-fast") {
    const apiKey = process.env.ANTHROPIC_API_KEY?.trim() || "";
    if (!apiKey) return null;
    const anthropic = createAnthropic({ apiKey });
    const modelId =
      target === "anthropic-fast" ? ids.anthropicFast : ids.anthropicPro;
    return {
      model: anthropic(modelId),
      provider: "anthropic",
      modelId,
      choiceUsed: target,
    };
  }

  if (target === "openai-pro" || target === "openai-fast") {
    const apiKey = process.env.OPENAI_API_KEY?.trim() || "";
    if (!apiKey) return null;
    const openai = createOpenAI({ apiKey });
    const modelId =
      target === "openai-fast" ? ids.openaiFast : ids.openaiPro;
    return {
      model: openai(modelId),
      provider: "openai",
      modelId,
      choiceUsed: target,
    };
  }

  if (target === "gemini-flash" || target === "gemini-pro") {
    const geminiKey = process.env.GOOGLE_GENERATIVE_AI_API_KEY?.trim() || "";
    if (!geminiKey) return null;
    const google = createGoogleGenerativeAI({ apiKey: geminiKey });
    const modelId = target === "gemini-flash" ? ids.geminiFast : ids.geminiPro;
    return {
      model: google(modelId),
      provider: "gemini",
      modelId,
      choiceUsed: target,
    };
  }

  const secondary = getSecondaryKeyInfo();
  if (!secondary.kind || !secondary.apiKey) return null;

  if (secondary.kind === "groq") {
    const groq = createGroq({ apiKey: secondary.apiKey });
    const modelId = target === "grok-fast" ? ids.groqFast : ids.groqPro;
    return {
      model: groq(modelId),
      provider: "groq",
      modelId,
      choiceUsed: target,
    };
  }

  const xai = createXai({ apiKey: secondary.apiKey });
  const modelId = target === "grok-fast" ? ids.grokFast : ids.grokPro;
  return {
    model: xai(modelId),
    provider: "grok",
    modelId,
    choiceUsed: target,
  };
}

/**
 * Auto (RouteLLM) tier-aware multi-provider router across Anthropic, OpenAI, Google Gemini, and Groq/xAI.
 * - "paid" tier (Hosting / Pro / Admin): unlocks flagship coding engines (Anthropic/OpenAI) first.
 * - "free" tier ($0 Free Trial & fast utility tasks): stays on cost-efficient Gemini Flash / Groq engines
 *   to protect gross margin and prevent unmonetized flagship API burn.
 */
export function resolveModel(
  choice: ModelChoice,
  task: TaskKind,
  options?: { tier?: RoutingTier }
): ResolvedModel | null {
  const status = getConfiguredProviders();
  if (!status.hasAny) {
    return null;
  }

  const tier: RoutingTier = options?.tier ?? "paid";

  const priorityOrder: InternalTarget[] =
    choice !== "auto"
      ? [choice]
      : tier === "free"
        ? task === "interview"
          ? ["grok-fast", "gemini-flash", "gemini-pro", "grok-pro"]
          : ["gemini-pro", "grok-pro", "gemini-flash", "grok-fast"]
        : task === "interview"
          ? ["grok-fast", "gemini-flash", "anthropic-fast", "openai-fast", "gemini-pro"]
          : task === "edit" || task === "debug"
            ? ["anthropic-pro", "openai-pro", "gemini-pro", "grok-pro", "gemini-flash"]
            : [
                // scaffold: flagship high-output coding models first for paid/admin tier
                "anthropic-pro",
                "openai-pro",
                "gemini-pro",
                "grok-pro",
                "gemini-flash",
              ];

  for (const target of priorityOrder) {
    const inst = instantiateTarget(target);
    if (inst) return inst;
  }

  // Final safety fallback across every known target (budget-first for free tier)
  const allTargets: InternalTarget[] =
    tier === "free"
      ? [
          "gemini-pro",
          "grok-pro",
          "gemini-flash",
          "grok-fast",
          "openai-fast",
          "anthropic-fast",
          "openai-pro",
          "anthropic-pro",
        ]
      : [
          "anthropic-pro",
          "openai-pro",
          "gemini-pro",
          "grok-pro",
          "anthropic-fast",
          "openai-fast",
          "gemini-flash",
          "grok-fast",
        ];
  for (const target of allTargets) {
    const inst = instantiateTarget(target);
    if (inst) return inst;
  }

  return null;
}

/**
 * Ordered cross-provider fallback chain when a model hits 429 / quota / transient failures.
 * Respects routing tier so Free Trial accounts never accidentally fail over to expensive flagship models.
 */
export function getFallbackModels(
  primary: ResolvedModel,
  options?: { tier?: RoutingTier }
): ResolvedModel[] {
  const tier: RoutingTier = options?.tier ?? "paid";

  const order: InternalTarget[] =
    tier === "free"
      ? ["gemini-pro", "grok-pro", "gemini-flash", "grok-fast"]
      : [
          "anthropic-pro",
          "openai-pro",
          "gemini-pro",
          "grok-pro",
          "anthropic-fast",
          "openai-fast",
          "gemini-flash",
          "grok-fast",
        ];

  // Prioritize distinct providers first before falling back to same-provider fast tier
  const distinctFirst = [
    ...order.filter(
      (t) =>
        !t.startsWith(primary.provider === "groq" ? "grok" : primary.provider)
    ),
    ...order.filter((t) =>
      t.startsWith(primary.provider === "groq" ? "grok" : primary.provider)
    ),
  ];

  const results: ResolvedModel[] = [];
  for (const target of distinctFirst) {
    const candidate = instantiateTarget(target);
    if (
      candidate &&
      candidate.modelId !== primary.modelId &&
      !results.some((r) => r.modelId === candidate.modelId)
    ) {
      results.push(candidate);
    }
  }
  return results;
}

export function getProviderStatus() {
  return getConfiguredProviders();
}
