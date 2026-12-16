import { generateText } from "ai";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getFallbackModels, resolveModel } from "@/lib/ai/models";
import {
  deductCredits,
  extractTokenUsage,
  getUserCreditBalance,
} from "@/lib/billing/credits";
import { verifyProjectProxyToken } from "@/lib/runtime/ai-proxy";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";

export const maxDuration = 60;

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
};

const runtimeAiSchema = z.object({
  projectId: z.string().min(1).max(120),
  prompt: z.string().max(12_000).optional(),
  system: z.string().max(4_000).optional(),
  messages: z
    .array(
      z.object({
        role: z.enum(["user", "assistant", "system"]),
        content: z.string().max(8_000),
      })
    )
    .max(20)
    .optional(),
  temperature: z.number().min(0).max(1.5).optional(),
  maxOutputTokens: z.number().int().min(32).max(2048).optional(),
});

// Sliding-window rate limiter per projectId (30 requests/minute).
// Uses Supabase credit_ledger when available so limits persist across serverless instances,
// with an in-memory fallback for local dev or non-UUID project IDs.
const rateWindow = new Map<string, number[]>();
const WINDOW_MS = 60_000;
const MAX_REQUESTS_PER_WINDOW = 30;
const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function checkInMemoryRateLimit(projectId: string): boolean {
  const now = Date.now();
  const recent = (rateWindow.get(projectId) ?? []).filter(
    (ts) => now - ts < WINDOW_MS
  );
  if (recent.length >= MAX_REQUESTS_PER_WINDOW) {
    rateWindow.set(projectId, recent);
    return false;
  }
  recent.push(now);
  rateWindow.set(projectId, recent);
  return true;
}

async function checkDistributedRateLimit(projectId: string): Promise<boolean> {
  if (!checkInMemoryRateLimit(projectId)) {
    return false;
  }
  if (!UUID_REGEX.test(projectId)) {
    return true;
  }
  const admin = createAdminSupabaseClient();
  if (!admin) return true;

  const sinceIso = new Date(Date.now() - WINDOW_MS).toISOString();
  const { count, error } = await admin
    .from("credit_ledger")
    .select("id", { count: "exact", head: true })
    .eq("project_id", projectId)
    .gte("created_at", sinceIso);

  if (error || typeof count !== "number") {
    return true;
  }
  return count < MAX_REQUESTS_PER_WINDOW;
}

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}

export async function POST(request: Request) {
  try {
    const authHeader = request.headers.get("authorization") || "";
    const token = authHeader.replace(/^Bearer\s+/i, "").trim();

    const body = await request.json().catch(() => null);
    const parsed = runtimeAiSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid runtime AI request payload." },
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const { projectId, prompt, system, messages, temperature, maxOutputTokens } =
      parsed.data;

    if (!verifyProjectProxyToken(projectId, token)) {
      return NextResponse.json(
        { error: "Unauthorized runtime AI proxy token." },
        { status: 401, headers: CORS_HEADERS }
      );
    }

    if (!(await checkDistributedRateLimit(projectId))) {
      return NextResponse.json(
        { error: "Rate limit exceeded (30 requests/min per app). Try again shortly." },
        { status: 429, headers: CORS_HEADERS }
      );
    }

    if (!prompt && (!messages || messages.length === 0)) {
      return NextResponse.json(
        { error: "Provide either `prompt` or `messages`." },
        { status: 400, headers: CORS_HEADERS }
      );
    }

    // Look up project owner so generated AI Agent apps deduct from the owner's credits
    let ownerUserId: string | null = null;
    if (
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
        projectId
      )
    ) {
      const admin = createAdminSupabaseClient();
      if (admin) {
        const { data: proj } = await admin
          .from("projects")
          .select("user_id")
          .eq("id", projectId)
          .single();
        if (typeof proj?.user_id === "string" && proj.user_id) {
          ownerUserId = proj.user_id;
          const balance = await getUserCreditBalance(proj.user_id);
          if (balance && balance.creditBalance <= 0) {
            return NextResponse.json(
              { error: "Project owner has 0 credits remaining." },
              { status: 402, headers: CORS_HEADERS }
            );
          }
        }
      }
    }

    const primary = resolveModel("auto", "interview", { tier: "free" });
    if (!primary) {
      return NextResponse.json(
        { error: "No AI providers configured on AppForge host." },
        { status: 503, headers: CORS_HEADERS }
      );
    }

    const candidates = [primary, ...getFallbackModels(primary, { tier: "free" })];
    let lastError: unknown = null;

    for (const candidate of candidates) {
      try {
        const result = messages && messages.length > 0
          ? await generateText({
              model: candidate.model,
              system,
              messages,
              temperature: temperature ?? 0.4,
              maxOutputTokens: maxOutputTokens ?? 1024,
            })
          : await generateText({
              model: candidate.model,
              system,
              prompt: prompt ?? "",
              temperature: temperature ?? 0.4,
              maxOutputTokens: maxOutputTokens ?? 1024,
            });

        const inputChars =
          (system?.length ?? 0) +
          (prompt?.length ?? 0) +
          (messages?.reduce((s, m) => s + m.content.length, 0) ?? 0);
        const tokenUsage = extractTokenUsage(result, {
          inputChars,
          outputChars: result.text.length,
        });

        if (ownerUserId) {
          await deductCredits({
            userId: ownerUserId,
            projectId,
            provider: candidate.provider,
            model: candidate.modelId,
            inputTokens: tokenUsage.inputTokens,
            outputTokens: tokenUsage.outputTokens,
            cachedInputTokens: tokenUsage.cachedInputTokens,
          });
        }

        return NextResponse.json(
          {
            ok: true,
            text: result.text,
            engine: "Auto (RouteLLM)",
            usage: tokenUsage,
          },
          { headers: CORS_HEADERS }
        );
      } catch (err) {
        lastError = err;
      }
    }

    return NextResponse.json(
      {
        error:
          lastError instanceof Error
            ? lastError.message
            : "All AI proxy providers failed.",
      },
      { status: 502, headers: CORS_HEADERS }
    );
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof Error ? error.message : "Runtime AI proxy error.",
      },
      { status: 500, headers: CORS_HEADERS }
    );
  }
}
