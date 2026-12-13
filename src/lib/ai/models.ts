import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createGroq } from "@ai-sdk/groq";
import { createXai } from "@ai-sdk/xai";
import type { LanguageModel } from "ai";
import type { ModelChoice, ModelOption, TaskKind } from "@/lib/types";

export const MODEL_OPTIONS: ModelOption[] = [
  {
    id: "auto",
    label: "Auto (RouteLLM)",
    provider: "auto",
    tier: "auto",
    description: "Automatically routes across Gemini & Groq/Grok by task complexity",
  },
  {
    id: "gemini-pro",
    label: "Gemini Pro",
    provider: "gemini",
    tier: "pro",
    description: "Best for full-stack architecture & Prisma schemas",
  },
  {
    id: "gemini-flash",
    label: "Gemini Flash",
    provider: "gemini",
    tier: "fast",
    description: "Fast & high-quota for quick edits & fallbacks",
  },
  {
    id: "grok-pro",
    label: "Groq / Grok Pro",
    provider: "grok",
    tier: "pro",
    description: "Ultra-fast LPU coding & debugging (gpt-oss-120b / Grok 4)",
  },
  {
    id: "grok-fast",
    label: "Groq / Grok Fast",
    provider: "grok",
    tier: "fast",
    description: "Sub-second responses for interviews & lightweight edits",
  },
];

export interface ResolvedModel {
  model: LanguageModel;
  provider: "gemini" | "groq" | "grok";
  modelId: string;
  choiceUsed: Exclude<ModelChoice, "auto">;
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
  return {
    hasGemini: Boolean(process.env.GOOGLE_GENERATIVE_AI_API_KEY?.trim()),
    hasGrok: Boolean(secondary.kind),
    secondaryKind: secondary.kind,
  };
}

function getModelIds() {
  return {
    geminiFast: process.env.GEMINI_FAST_MODEL?.trim() || "gemini-3.5-flash-lite",
    geminiPro: process.env.GEMINI_PRO_MODEL?.trim() || "gemini-3-flash-preview",
    groqFast: process.env.GROQ_FAST_MODEL?.trim() || "qwen/qwen3.8-27b",
    groqPro: process.env.GROQ_PRO_MODEL?.trim() || "openai/gpt-oss-120b",
    grokFast: process.env.GROK_FAST_MODEL?.trim() || "grok-4.20-non-reasoning",
    grokPro: process.env.GROK_PRO_MODEL?.trim() || "grok-4.7",
  };
}

function instantiateChoice(
  target: Exclude<ModelChoice, "auto">
): ResolvedModel | null {
  const ids = getModelIds();
  const geminiKey = process.env.GOOGLE_GENERATIVE_AI_API_KEY?.trim() || "";
  const secondary = getSecondaryKeyInfo();

  if (target === "gemini-flash" || target === "gemini-pro") {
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
 * RouteLLM-lite router across Google Gemini and Groq/xAI Grok.
 * - Uses Groq/Grok for fast interviews, quick edits, and second-opinion debugging to save Gemini daily quota.
 * - Uses Gemini Pro (or Groq Pro) for full-stack scaffolding.
 * - Gracefully falls back if only one provider key is configured.
 */
export function resolveModel(
  choice: ModelChoice,
  task: TaskKind
): ResolvedModel | null {
  const { hasGemini, hasGrok } = getConfiguredProviders();
  if (!hasGemini && !hasGrok) {
    return null;
  }

  let target: Exclude<ModelChoice, "auto">;

  if (choice === "auto") {
    switch (task) {
      case "interview":
        // Route interviews to fast Groq/Grok first so Gemini quota is preserved for full-stack builds
        target = hasGrok ? "grok-fast" : "gemini-flash";
        break;
      case "edit":
        target = hasGrok ? "grok-pro" : "gemini-flash";
        break;
      case "debug":
        target = hasGrok ? "grok-pro" : "gemini-pro";
        break;
      case "scaffold":
      default:
        // Prefer ultra-fast Groq Pro (openai/gpt-oss-120b, ~700ms) when configured; falls back to Gemini automatically
        target = hasGrok ? "grok-pro" : "gemini-pro";
        break;
    }
  } else {
    target = choice;
    if (target.startsWith("gemini") && !hasGemini && hasGrok) {
      target = target === "gemini-flash" ? "grok-fast" : "grok-pro";
    } else if (target.startsWith("grok") && !hasGrok && hasGemini) {
      target = target === "grok-fast" ? "gemini-flash" : "gemini-pro";
    }
  }

  return instantiateChoice(target);
}

/**
 * Ordered cross-provider fallback list when a model hits 429 / quota limits.
 */
export function getFallbackModels(primary: ResolvedModel): ResolvedModel[] {
  const order: Exclude<ModelChoice, "auto">[] =
    primary.provider === "gemini"
      ? ["grok-pro", "gemini-flash", "grok-fast"]
      : ["gemini-pro", "gemini-flash", "grok-fast"];

  const results: ResolvedModel[] = [];
  for (const choice of order) {
    const candidate = instantiateChoice(choice);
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
