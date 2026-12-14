import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { runTrialCleanup } from "@/lib/admin/cleanup";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const cleanupSchema = z.object({
  dryRun: z.boolean().default(true),
  userId: z.string().uuid().optional(),
});

function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function isAuthorized(request: Request): boolean {
  const authHeader = request.headers.get("authorization") || "";
  const token = authHeader.replace(/^Bearer\s+/i, "").trim();
  if (!token) return false;

  const validSecrets = [
    process.env.CRON_SECRET?.trim(),
    process.env.ADMIN_CLEANUP_SECRET?.trim(),
    process.env.SUPABASE_SERVICE_ROLE_KEY?.trim(),
  ].filter((s): s is string => Boolean(s));

  return validSecrets.some((secret) => safeEqual(token, secret));
}

/**
 * Vercel Cron entrypoint (GET /api/admin/cleanup-trials).
 * Runs nightly at 03:00 UTC via vercel.json using Authorization: Bearer $CRON_SECRET.
 */
export async function GET(request: Request) {
  if (!isAuthorized(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { searchParams } = new URL(request.url);
  const dryRun = searchParams.get("dryRun") === "true";
  const result = await runTrialCleanup({ dryRun });
  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: result.status });
  }
  const ranAt = new Date().toISOString();
  console.log(
    `[cron:cleanup-trials] ranAt=${ranAt} dryRun=${dryRun} cleaned=${result.data.cleanedCount ?? 0} matched=${result.data.matchedUsers ?? 0}`
  );
  return NextResponse.json({ ...result.data, ranAt });
}

/**
 * Manual / Admin API entrypoint (POST /api/admin/cleanup-trials).
 */
export async function POST(request: Request) {
  if (!isAuthorized(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await request.json().catch(() => ({}));
    const parsed = cleanupSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid cleanup payload." },
        { status: 400 }
      );
    }
    const result = await runTrialCleanup(parsed.data);
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }
    return NextResponse.json(result.data);
  } catch (error) {
    console.error("Trial cleanup error:", error);
    return NextResponse.json(
      {
        error:
          error instanceof Error ? error.message : "Failed to run trial cleanup.",
      },
      { status: 500 }
    );
  }
}
