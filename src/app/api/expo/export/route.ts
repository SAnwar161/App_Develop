import { NextResponse } from "next/server";
import { z } from "zod";
import {
  getUserPlanAccess,
  PRO_EXPORT_GATE_MESSAGE,
} from "@/lib/billing/plan-access";
import {
  generateExpoStoreProject,
  sanitizeExpoSlug,
} from "@/lib/expo/generator";
import { createZipBuffer } from "@/lib/expo/zip";
import { pushSandboxToGitHub } from "@/lib/github/push";

export const maxDuration = 60;

const expoExportSchema = z.object({
  mode: z.enum(["zip", "github"]).default("zip"),
  appName: z.string().min(1).max(60),
  slug: z.string().max(60).optional(),
  appUrl: z
    .string()
    .url("Enter a valid https:// app URL (deploy to Vercel first for a permanent URL)."),
  androidPackage: z.string().min(3).max(80),
  iosBundleId: z.string().min(3).max(80),
  version: z.string().default("1.0.0"),
  themeColor: z.string().default("#0f172a"),
  orientation: z.enum(["portrait", "default"]).default("portrait"),
  repoName: z.string().max(100).optional(),
  isPrivate: z.boolean().default(true),
  githubToken: z.string().optional(),
});

export async function POST(request: Request) {
  const access = await getUserPlanAccess();
  if (!access.canExportCode) {
    return NextResponse.json(
      { error: PRO_EXPORT_GATE_MESSAGE, code: "PRO_REQUIRED" },
      { status: 403 }
    );
  }

  try {
    const body = await request.json();
    const parsed = expoExportSchema.safeParse(body);
    if (!parsed.success) {
      const issue = parsed.error.issues[0]?.message || "Invalid Expo export settings.";
      return NextResponse.json({ error: issue }, { status: 400 });
    }

    const input = parsed.data;
    const slug = sanitizeExpoSlug(input.slug || input.appName);
    const files = generateExpoStoreProject({
      appName: input.appName,
      slug,
      appUrl: input.appUrl,
      androidPackage: input.androidPackage,
      iosBundleId: input.iosBundleId,
      version: input.version,
      themeColor: input.themeColor,
      orientation: input.orientation,
    });

    if (input.mode === "github") {
      const token =
        input.githubToken?.trim() || process.env.GITHUB_TOKEN?.trim() || "";
      if (!token) {
        return NextResponse.json(
          {
            error:
              "Provide a GitHub Personal Access Token (with repo scope) or set GITHUB_TOKEN in .env.local.",
          },
          { status: 400 }
        );
      }

      const result = await pushSandboxToGitHub({
        token,
        repoName: input.repoName?.trim() || `${slug}-mobile`,
        description: `${input.appName} — Expo Android & iOS Store App (AppForge Studio)`,
        isPrivate: input.isPrivate,
        commitMessage: "feat: scaffold Expo Play Store & iOS App Store build project",
        files: files.map((f) => ({
          path: f.path,
          base64: f.data.toString("base64"),
        })),
      });

      return NextResponse.json({
        ok: true,
        ...result,
      });
    }

    const zipBuffer = createZipBuffer(files);
    return new Response(new Uint8Array(zipBuffer), {
      headers: {
        "Content-Type": "application/zip",
        "Content-Disposition": `attachment; filename="${slug}-expo-mobile.zip"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    console.error("Expo export error:", error);
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Failed to generate Expo mobile package.",
      },
      { status: 500 }
    );
  }
}
