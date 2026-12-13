import { generateObject } from "ai";
import { NextResponse } from "next/server";
import { z } from "zod";
import { resolveModel } from "@/lib/ai/models";
import { INTERVIEW_SYSTEM_PROMPT } from "@/lib/ai/prompts";
import { getAppTypePreset } from "@/lib/app-types";
import type { InterviewQuestion, ModelChoice } from "@/lib/types";

const requestSchema = z.object({
  prompt: z.string().min(3),
  modelChoice: z
    .enum(["auto", "gemini-flash", "gemini-pro", "grok-fast", "grok-pro"])
    .default("auto"),
  appType: z
    .enum([
      "web-app",
      "mobile-app",
      "ai-agent",
      "saas-app",
      "dashboard",
      "landing-page",
    ])
    .default("web-app"),
});

const interviewResponseSchema = z.object({
  appName: z.string().describe("Short 2-4 word title for the web app"),
  questions: z
    .array(
      z.object({
        id: z.string(),
        question: z.string(),
        options: z.array(z.string()).min(2).max(4),
      })
    )
    .min(2)
    .max(4),
});

function buildFallbackQuestions(prompt: string): {
  appName: string;
  questions: InterviewQuestion[];
} {
  const shortTitle =
    prompt
      .trim()
      .split(/\s+/)
      .slice(0, 4)
      .join(" ")
      .replace(/[^\w\s-]/g, "") || "Custom Web App";

  return {
    appName: shortTitle,
    questions: [
      {
        id: "auth",
        question: "Do users need accounts and personal saved data?",
        options: [
          "Yes — email/password login",
          "Simple workspace without login (fastest v1)",
          "Admin + regular user roles",
        ],
      },
      {
        id: "core-view",
        question: "What should the primary screen focus on?",
        options: [
          "Interactive dashboard with cards & stats",
          "Clean CRUD table + detail drawer",
          "Kanban / visual board layout",
        ],
      },
      {
        id: "theme",
        question: "Which visual aesthetic fits this app best?",
        options: [
          "Modern dark SaaS studio",
          "Minimal light workspace",
          "Bold colorful consumer app",
        ],
      },
    ],
  };
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const parsed = requestSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: "Please enter a prompt of at least 3 characters." },
        { status: 400 }
      );
    }

    const { prompt, modelChoice, appType } = parsed.data;
    const preset = getAppTypePreset(appType);
    const resolved = resolveModel(modelChoice as ModelChoice, "interview");

    if (!resolved) {
      const fallback = buildFallbackQuestions(prompt);
      return NextResponse.json({
        ...fallback,
        mode: "demo",
        providerUsed: "demo",
        modelUsed: "local-fallback",
      });
    }

    try {
      const { object } = await generateObject({
        model: resolved.model,
        schema: interviewResponseSchema,
        system: `${INTERVIEW_SYSTEM_PROMPT}\n\nTarget Project Type: ${preset.label} (${preset.tagline}). ${preset.interviewGuidance}`,
        prompt: `User ${preset.label} idea: "${prompt}"`,
        abortSignal: AbortSignal.timeout(15_000),
      });

      return NextResponse.json({
        ...object,
        mode: "live",
        providerUsed: resolved.provider,
        modelUsed: resolved.modelId,
      });
    } catch (modelErr) {
      console.error("Interview model error, falling back to quick questions:", modelErr);
      const fallback = buildFallbackQuestions(prompt);
      return NextResponse.json({
        ...fallback,
        mode: "fallback",
        providerUsed: "fallback",
        modelUsed: resolved.modelId,
      });
    }
  } catch (error) {
    console.error("Interview API error:", error);
    return NextResponse.json(
      { error: "Failed to generate clarifying questions." },
      { status: 500 }
    );
  }
}
