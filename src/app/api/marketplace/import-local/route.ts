import zlib from "node:zlib";
import { NextResponse } from "next/server";
import { VALID_APP_TYPES, type AppBuildType } from "@/lib/app-types";
import { requireAuthenticatedUser } from "@/lib/auth/api-guard";
import {
  buildTarGzSnapshot,
  extractFilesFromZipBuffer,
  isAllowedProjectRelativePath,
  stripCommonRootFolder,
  type ImportedProjectFile,
} from "@/lib/marketplace/local-import";
import { evaluateUploadedBundleHealth } from "@/lib/marketplace/health";
import {
  APPFORGE_BRIDGE_SCRIPT_CONTENT,
  APPFORGE_BRIDGE_SCRIPT_PATH,
} from "@/lib/sandbox/starter-template";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";

export const maxDuration = 60;

const SNAPSHOT_BUCKET = "project-snapshots";

interface BundleJsonEntry {
  path: string;
  base64: string;
}

export async function POST(request: Request) {
  const auth = await requireAuthenticatedUser(
    "Please sign in as a platform administrator to import local apps."
  );
  if (!auth.ok) return auth.response;

  if (!auth.isAdmin) {
    return NextResponse.json(
      { error: "Only platform administrators can import apps from a computer." },
      { status: 403 }
    );
  }

  if (!auth.supabase || !auth.userId) {
    return NextResponse.json(
      { error: "Supabase is required to import and save local apps." },
      { status: 400 }
    );
  }

  const admin = createAdminSupabaseClient();
  if (!admin) {
    return NextResponse.json(
      { error: "Supabase service role key is required to upload snapshots." },
      { status: 500 }
    );
  }

  try {
    const form = await request.formData();

    const title = String(form.get("title") || "").trim().slice(0, 120);
    const tagline = String(form.get("tagline") || "").trim().slice(0, 180);
    const description = String(form.get("description") || "")
      .trim()
      .slice(0, 2500);
    const rawAppType = String(form.get("appType") || "web-app").trim();
    const appType: AppBuildType = VALID_APP_TYPES.includes(
      rawAppType as AppBuildType
    )
      ? (rawAppType as AppBuildType)
      : "web-app";
    const liveDemoUrl = String(form.get("liveDemoUrl") || "").trim() || null;
    const publishToMarketplace =
      String(form.get("publishToMarketplace") || "false") === "true";
    const listingType: "free" | "one_time" =
      String(form.get("listingType") || "one_time") === "free"
        ? "free"
        : "one_time";
    const priceUsd = Math.max(
      0,
      Math.min(999, Number(form.get("priceUsd") || "0") || 0)
    );
    const priceCents =
      listingType === "free" ? 0 : Math.round(priceUsd * 100);
    const supportEmail =
      String(form.get("supportEmail") || "").trim() || auth.userEmail || null;
    const tags = String(form.get("tags") || "")
      .split(",")
      .map((t) => t.trim())
      .filter(Boolean)
      .slice(0, 6);

    if (!title || title.length < 2) {
      return NextResponse.json(
        { error: "Enter an app name of at least 2 characters." },
        { status: 400 }
      );
    }

    if (publishToMarketplace && listingType === "one_time" && priceCents < 100) {
      return NextResponse.json(
        { error: "Paid Marketplace listings must be at least $1.00." },
        { status: 400 }
      );
    }

    // Parse uploaded files from either a `.zip` file OR a folder JSON/gzip bundle
    let importedFiles: ImportedProjectFile[] = [];
    const zipEntry = form.get("zipFile");
    const bundleEntry = form.get("filesBundle");

    if (zipEntry instanceof File && zipEntry.size > 0) {
      const zipBuf = Buffer.from(await zipEntry.arrayBuffer());
      importedFiles = extractFilesFromZipBuffer(zipBuf);
    } else if (bundleEntry instanceof File && bundleEntry.size > 0) {
      const rawBuf = Buffer.from(await bundleEntry.arrayBuffer());
      // Auto-detect gzip magic bytes (0x1f 0x8b)
      const jsonText =
        rawBuf.length >= 2 && rawBuf[0] === 0x1f && rawBuf[1] === 0x8b
          ? zlib.gunzipSync(rawBuf).toString("utf8")
          : rawBuf.toString("utf8");
      const parsed = JSON.parse(jsonText) as { files?: BundleJsonEntry[] };
      const rawEntries: ImportedProjectFile[] = [];
      for (const item of parsed.files ?? []) {
        if (typeof item.path !== "string" || typeof item.base64 !== "string") {
          continue;
        }
        rawEntries.push({
          path: item.path,
          data: Buffer.from(item.base64, "base64"),
        });
      }
      const unwrapped = stripCommonRootFolder(rawEntries);
      const seen = new Set<string>();
      for (const f of unwrapped) {
        const safePath = isAllowedProjectRelativePath(f.path);
        if (!safePath || seen.has(safePath)) continue;
        seen.add(safePath);
        importedFiles.push({ path: safePath, data: f.data });
      }
    } else {
      return NextResponse.json(
        { error: "Please select a local project folder or upload a .zip archive." },
        { status: 400 }
      );
    }

    if (importedFiles.length === 0) {
      return NextResponse.json(
        {
          error:
            "No valid source files found in the uploaded folder or ZIP (node_modules, .next, .git, and .env files are skipped automatically).",
        },
        { status: 400 }
      );
    }

    // Ensure the preview bridge script is present for Visual Click-to-Edit & live error capture
    const hasBridge = importedFiles.some(
      (f) => f.path === APPFORGE_BRIDGE_SCRIPT_PATH
    );
    if (!hasBridge) {
      importedFiles.push({
        path: APPFORGE_BRIDGE_SCRIPT_PATH,
        data: Buffer.from(APPFORGE_BRIDGE_SCRIPT_CONTENT, "utf8"),
      });
    }

    // Inject bridge <script> into Next.js App Router layout if present
    for (const f of importedFiles) {
      if (f.path === "src/app/layout.tsx" || f.path === "app/layout.tsx") {
        const txt = f.data.toString("utf8");
        if (!txt.includes("__appforge-bridge.js") && txt.includes("</body>")) {
          f.data = Buffer.from(
            txt.replace(
              "</body>",
              '        <script src="/__appforge-bridge.js" async />\n      </body>'
            ),
            "utf8"
          );
        }
      }
    }

    // 1. Create project record in Supabase
    const initialPrompt =
      description || tagline || `Imported local ${appType} app: ${title}`;

    const { data: createdProject, error: projErr } = await admin
      .from("projects")
      .insert({
        user_id: auth.userId,
        name: title,
        initial_prompt: initialPrompt,
        deploy_url: liveDemoUrl,
        status: liveDemoUrl ? "deployed" : "ready",
        spec_json: {
          appType,
          importedFromComputer: true,
          importedFileCount: importedFiles.length,
          isPublic: publishToMarketplace && listingType === "free",
          marketplaceListed: publishToMarketplace,
          marketplacePriceCents: publishToMarketplace ? priceCents : undefined,
        },
      })
      .select("id")
      .single();

    if (projErr || !createdProject) {
      return NextResponse.json(
        { error: projErr?.message || "Failed to create project record." },
        { status: 500 }
      );
    }

    // 2. Pack into USTAR .tar.gz and upload to Supabase Storage `project-snapshots`
    const tarGz = buildTarGzSnapshot(importedFiles);
    const snapshotKey = `${auth.userId}/${createdProject.id}/latest.tar.gz`;

    // Run automatic bundle & live-demo health audit on every uploaded app
    const healthReport = await evaluateUploadedBundleHealth({
      files: importedFiles,
      snapshotBytes: tarGz.length,
      demoUrl: liveDemoUrl,
    });

    const { error: uploadErr } = await admin.storage
      .from(SNAPSHOT_BUCKET)
      .upload(snapshotKey, tarGz, {
        contentType: "application/gzip",
        upsert: true,
      });

    if (uploadErr) {
      // Roll back project row if snapshot upload failed
      await admin.from("projects").delete().eq("id", createdProject.id);
      return NextResponse.json(
        { error: `Failed to upload snapshot archive: ${uploadErr.message}` },
        { status: 500 }
      );
    }

    await admin
      .from("projects")
      .update({
        snapshot_key: snapshotKey,
        spec_json: {
          appType,
          importedFromComputer: true,
          importedFileCount: importedFiles.length,
          framework: healthReport.framework,
          hasPrisma: healthReport.hasPrisma,
          isPublic: publishToMarketplace && listingType === "free",
          marketplaceListed: publishToMarketplace,
          marketplacePriceCents: publishToMarketplace ? priceCents : undefined,
        },
        updated_at: new Date().toISOString(),
      })
      .eq("id", createdProject.id);

    // 3. Optionally publish immediately to AppForge Marketplace
    let listingId: string | null = null;
    if (publishToMarketplace) {
      const { data: listingRow, error: listingErr } = await admin
        .from("marketplace_listings")
        .insert({
          project_id: createdProject.id,
          seller_id: auth.userId,
          title,
          tagline: tagline || initialPrompt.slice(0, 140),
          description: description || initialPrompt,
          app_type: appType,
          listing_type: listingType,
          price_cents: priceCents,
          preview_url: liveDemoUrl,
          support_email: supportEmail,
          tags,
          status: "published",
        })
        .select("id")
        .single();

      if (listingErr) {
        console.warn("Imported project saved, but marketplace publish failed:", listingErr.message);
      } else {
        listingId = listingRow?.id ?? null;
        if (listingId) {
          // Persist initial health check report (gracefully no-ops if migration 007 not yet run)
          await admin
            .from("marketplace_listings")
            .update({
              health_status: healthReport.status,
              health_score: healthReport.score,
              health_report_json: healthReport,
              last_health_check_at: healthReport.checkedAt,
            })
            .eq("id", listingId);
        }
      }
    }

    return NextResponse.json({
      ok: true,
      projectId: createdProject.id,
      listingId,
      fileCount: importedFiles.length,
      snapshotBytes: tarGz.length,
      healthReport,
    });
  } catch (error) {
    console.error("Local app import error:", error);
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Failed to import local app.",
      },
      { status: 500 }
    );
  }
}
