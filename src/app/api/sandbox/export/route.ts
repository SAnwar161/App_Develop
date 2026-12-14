import { NextResponse } from "next/server";
import {
  getUserPlanAccess,
  PRO_EXPORT_GATE_MESSAGE,
} from "@/lib/billing/plan-access";
import {
  connectExistingSandbox,
  createProjectZipBuffer,
  isE2BConfigured,
} from "@/lib/sandbox/e2b";

export const maxDuration = 60;

export async function GET(request: Request) {
  const access = await getUserPlanAccess();
  if (!access.canExportCode) {
    return NextResponse.json(
      { error: PRO_EXPORT_GATE_MESSAGE, code: "PRO_REQUIRED" },
      { status: 403 }
    );
  }

  if (!isE2BConfigured()) {
    return NextResponse.json(
      { error: "E2B_API_KEY is not configured." },
      { status: 400 }
    );
  }

  const { searchParams } = new URL(request.url);
  const sandboxId = searchParams.get("sandboxId")?.trim();
  const rawName = searchParams.get("name")?.trim() || "appforge-app";

  if (!sandboxId) {
    return NextResponse.json(
      { error: "Missing sandboxId query parameter." },
      { status: 400 }
    );
  }

  const safeSlug =
    rawName
      .toLowerCase()
      .replace(/[^a-z0-9-_]+/g, "-")
      .replace(/^-+|-+$/g, "") || "appforge-app";

  try {
    const session = await connectExistingSandbox(sandboxId);
    if (!session) {
      return NextResponse.json(
        { error: "Sandbox expired or unreachable. Reload the workspace first." },
        { status: 404 }
      );
    }

    const zipBuffer = await createProjectZipBuffer(session.sandbox);

    return new Response(new Uint8Array(zipBuffer), {
      headers: {
        "Content-Type": "application/zip",
        "Content-Disposition": `attachment; filename="${safeSlug}.zip"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    console.error("ZIP export error:", error);
    return NextResponse.json(
      {
        error:
          error instanceof Error ? error.message : "Failed to create ZIP export.",
      },
      { status: 500 }
    );
  }
}
