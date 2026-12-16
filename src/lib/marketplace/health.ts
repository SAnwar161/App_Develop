import zlib from "node:zlib";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { ImportedProjectFile } from "@/lib/marketplace/local-import";

export type AppHealthStatus = "healthy" | "degraded" | "unhealthy" | "unknown";

export interface HealthCheckItem {
  id: string;
  label: string;
  status: "pass" | "warn" | "fail";
  detail: string;
}

export interface AppHealthReport {
  status: AppHealthStatus;
  score: number;
  framework: string;
  fileCount: number;
  hasPackageJson: boolean;
  hasPrisma: boolean;
  hasSnapshot: boolean;
  snapshotBytes: number;
  demoUrl: string | null;
  demoHttpStatus: number | null;
  demoLatencyMs: number | null;
  checks: HealthCheckItem[];
  checkedAt: string;
}

const SNAPSHOT_BUCKET = "project-snapshots";

/**
 * Probes an external Live Demo URL (if provided) for reachability, HTTP status,
 * response latency, and rendered Next.js error markers.
 */
export async function probeLiveDemoUrl(demoUrl: string): Promise<{
  ok: boolean;
  httpStatus: number | null;
  latencyMs: number;
  detail: string;
}> {
  const started = Date.now();
  try {
    const parsed = new URL(demoUrl);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return {
        ok: false,
        httpStatus: null,
        latencyMs: 0,
        detail: "Demo URL must use http:// or https://",
      };
    }

    const res = await fetch(parsed.toString(), {
      method: "GET",
      redirect: "follow",
      signal: AbortSignal.timeout(6500),
      headers: {
        "User-Agent": "AppForge-HealthCheck/1.0",
        Accept: "text/html,application/xhtml+xml,*/*",
      },
    });
    const latencyMs = Date.now() - started;
    const status = res.status;

    if (status >= 500) {
      return {
        ok: false,
        httpStatus: status,
        latencyMs,
        detail: `Live demo returned HTTP ${status} (${latencyMs}ms)`,
      };
    }
    if (status >= 400) {
      return {
        ok: false,
        httpStatus: status,
        latencyMs,
        detail: `Live demo returned HTTP ${status} (${latencyMs}ms)`,
      };
    }

    const bodySnippet = (await res.text().catch(() => "")).slice(0, 12_000);
    if (
      /Application error: a client-side exception|Unhandled Runtime Error|__next_error__|NEXT_HTTP_ERROR_FALLBACK/i.test(
        bodySnippet
      )
    ) {
      return {
        ok: false,
        httpStatus: status,
        latencyMs,
        detail: `HTTP ${status}, but page rendered a Next.js runtime error screen`,
      };
    }

    return {
      ok: true,
      httpStatus: status,
      latencyMs,
      detail: `Live & responding HTTP ${status} in ${latencyMs}ms`,
    };
  } catch (err) {
    return {
      ok: false,
      httpStatus: null,
      latencyMs: Date.now() - started,
      detail:
        err instanceof Error
          ? `Unreachable (${err.message.slice(0, 80)})`
          : "Live demo could not be reached",
    };
  }
}

/**
 * Inspects a list of uploaded/extracted files to produce an instant health report
 * during local app upload or snapshot inspection.
 */
export async function evaluateUploadedBundleHealth(params: {
  files: ImportedProjectFile[];
  snapshotBytes?: number;
  demoUrl?: string | null;
}): Promise<AppHealthReport> {
  const { files, snapshotBytes = 0, demoUrl = null } = params;
  const checks: HealthCheckItem[] = [];
  let score = 0;

  const fileMap = new Map<string, Buffer>();
  for (const f of files) {
    fileMap.set(f.path, f.data);
  }

  // 1. Archive & file count check (20 pts)
  const sourceFiles = files.filter((f) =>
    /\.(tsx?|jsx?|html|css|prisma|vue|svelte|py)$/i.test(f.path)
  );
  if (files.length >= 2 && sourceFiles.length >= 1) {
    score += 20;
    checks.push({
      id: "files",
      label: "Source Bundle Integrity",
      status: "pass",
      detail: `${files.length} files packed (${sourceFiles.length} source files)`,
    });
  } else {
    checks.push({
      id: "files",
      label: "Source Bundle Integrity",
      status: "warn",
      detail: `Only ${files.length} file(s) detected in archive`,
    });
    score += 8;
  }

  // 2. package.json & framework detection (25 pts)
  const pkgBuf = fileMap.get("package.json");
  let framework = "Static / Custom";
  let hasPackageJson = false;
  if (pkgBuf) {
    try {
      const pkg = JSON.parse(pkgBuf.toString("utf8")) as {
        dependencies?: Record<string, string>;
        devDependencies?: Record<string, string>;
        scripts?: Record<string, string>;
      };
      hasPackageJson = true;
      const deps = { ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) };
      if (deps.next) framework = `Next.js ${deps.next.replace(/^[\^~]/, "")}`;
      else if (deps.expo) framework = `Expo / React Native`;
      else if (deps.vite && deps.react) framework = "React + Vite";
      else if (deps.react) framework = "React";
      else if (deps.vue) framework = "Vue";
      else if (deps.svelte) framework = "Svelte";
      else framework = "Node.js App";

      const hasDevScript = Boolean(pkg.scripts?.dev || pkg.scripts?.start);
      score += hasDevScript ? 25 : 18;
      checks.push({
        id: "package",
        label: "Package & Framework",
        status: hasDevScript ? "pass" : "warn",
        detail: hasDevScript
          ? `Valid package.json (${framework}, runnable scripts)`
          : `Valid package.json (${framework}), no dev/start script found`,
      });
    } catch {
      checks.push({
        id: "package",
        label: "Package & Framework",
        status: "fail",
        detail: "package.json contains invalid JSON syntax",
      });
    }
  } else {
    const hasIndexHtml = fileMap.has("index.html") || fileMap.has("public/index.html");
    if (hasIndexHtml) {
      framework = "Static HTML/JS";
      score += 18;
      checks.push({
        id: "package",
        label: "Package & Framework",
        status: "warn",
        detail: "Static HTML app (no package.json)",
      });
    } else {
      checks.push({
        id: "package",
        label: "Package & Framework",
        status: "fail",
        detail: "Missing package.json manifest",
      });
    }
  }

  // 3. Entry screen / route presence (20 pts)
  const entryCandidates = [
    "src/app/page.tsx",
    "src/app/page.jsx",
    "app/page.tsx",
    "app/page.jsx",
    "src/pages/index.tsx",
    "pages/index.tsx",
    "src/App.tsx",
    "src/App.jsx",
    "index.html",
  ];
  const foundEntry = entryCandidates.find((p) => fileMap.has(p));
  if (foundEntry) {
    score += 20;
    checks.push({
      id: "entry",
      label: "App Entry Point",
      status: "pass",
      detail: `Verified entry file: ${foundEntry}`,
    });
  } else {
    score += 6;
    checks.push({
      id: "entry",
      label: "App Entry Point",
      status: "warn",
      detail: "Standard page entry (src/app/page.tsx) not found",
    });
  }

  // 4. Security & Database Hygiene (15 pts)
  const hasLeakedEnv = files.some((f) => /(^|\/)\.env(\.|$)/i.test(f.path));
  const hasPrisma = fileMap.has("prisma/schema.prisma");
  if (hasLeakedEnv) {
    checks.push({
      id: "security",
      label: "Secrets & Config Hygiene",
      status: "fail",
      detail: "Detected .env file inside bundle",
    });
  } else {
    score += 15;
    checks.push({
      id: "security",
      label: "Secrets & Config Hygiene",
      status: "pass",
      detail: hasPrisma
        ? "Clean bundle (no .env secrets) • Prisma schema included"
        : "Clean bundle (no .env secrets)",
    });
  }

  // 5. Live Demo URL Probe (20 pts)
  let demoHttpStatus: number | null = null;
  let demoLatencyMs: number | null = null;

  if (demoUrl) {
    const probe = await probeLiveDemoUrl(demoUrl);
    demoHttpStatus = probe.httpStatus;
    demoLatencyMs = probe.latencyMs;
    if (probe.ok) {
      score += 20;
      checks.push({
        id: "demo",
        label: "Live Demo Reachability",
        status: "pass",
        detail: probe.detail,
      });
    } else {
      checks.push({
        id: "demo",
        label: "Live Demo Reachability",
        status: "fail",
        detail: probe.detail,
      });
    }
  } else {
    score += 15;
    checks.push({
      id: "demo",
      label: "Cloud Sandbox Readiness",
      status: "pass",
      detail: "Ready to boot & preview on demand in E2B Cloud Sandbox",
    });
  }

  const finalScore = Math.max(0, Math.min(100, score));
  const hasFail = checks.some((c) => c.status === "fail");
  const status: AppHealthStatus =
    finalScore >= 80 && !hasFail
      ? "healthy"
      : finalScore >= 50
        ? "degraded"
        : "unhealthy";

  return {
    status,
    score: finalScore,
    framework,
    fileCount: files.length,
    hasPackageJson,
    hasPrisma,
    hasSnapshot: true,
    snapshotBytes,
    demoUrl,
    demoHttpStatus,
    demoLatencyMs,
    checks,
    checkedAt: new Date().toISOString(),
  };
}

/**
 * Lightweight USTAR tar.gz parser to inspect file paths & package.json inside a stored snapshot.
 */
function parseTarGzFiles(tarGz: Buffer): ImportedProjectFile[] {
  const tar = zlib.gunzipSync(tarGz);
  const files: ImportedProjectFile[] = [];
  let offset = 0;

  while (offset + 512 <= tar.length) {
    const header = tar.subarray(offset, offset + 512);
    // Two zero blocks signal end of archive
    if (header.every((b) => b === 0)) break;

    const rawName = header.subarray(0, 100).toString("utf8").replace(/\0.*$/, "");
    const rawPrefix = header
      .subarray(345, 500)
      .toString("utf8")
      .replace(/\0.*$/, "");
    const fullName = (rawPrefix ? `${rawPrefix}/${rawName}` : rawName).replace(
      /^\.\//,
      ""
    );
    const sizeOctal = header
      .subarray(124, 136)
      .toString("utf8")
      .replace(/\0.*$/, "")
      .trim();
    const size = parseInt(sizeOctal || "0", 8) || 0;
    const typeFlag = header[156];

    offset += 512;
    const data = tar.subarray(offset, offset + size);
    const paddedSize = Math.ceil(size / 512) * 512;
    offset += paddedSize;

    // Regular file ('0' or 0)
    if (fullName && (typeFlag === 0 || typeFlag === 48)) {
      files.push({
        path: fullName,
        // Keep full bytes only for package.json so memory stays tiny
        data:
          fullName === "package.json"
            ? Buffer.from(data)
            : Buffer.alloc(0),
      });
    }
  }
  return files;
}

/**
 * Runs a full live health check on an existing Marketplace listing:
 * 1. Verifies the Supabase Storage snapshot archive exists and unpacks cleanly.
 * 2. Audits package.json, framework, entry page, and secret hygiene.
 * 3. Probes the Live Demo URL (if set) for HTTP 200, latency, and absence of runtime errors.
 * 4. Persists the health report back to marketplace_listings (gracefully ignoring missing 007 columns).
 */
export async function runListingHealthCheck(params: {
  admin: SupabaseClient;
  listingId: string;
}): Promise<{ ok: true; report: AppHealthReport } | { ok: false; error: string }> {
  const { admin, listingId } = params;

  const { data: listing, error: listingErr } = await admin
    .from("marketplace_listings")
    .select("id, project_id, preview_url")
    .eq("id", listingId)
    .single();

  if (listingErr || !listing) {
    return { ok: false, error: "Marketplace listing not found." };
  }

  const { data: project } = await admin
    .from("projects")
    .select("id, snapshot_key, deploy_url, preview_url")
    .eq("id", listing.project_id)
    .single();

  const demoUrl =
    listing.preview_url || project?.deploy_url || project?.preview_url || null;
  const snapshotKey = project?.snapshot_key ?? null;

  let report: AppHealthReport;

  if (snapshotKey) {
    const { data: blob, error: dlErr } = await admin.storage
      .from(SNAPSHOT_BUCKET)
      .download(snapshotKey);

    if (!dlErr && blob) {
      try {
        const buf = Buffer.from(await blob.arrayBuffer());
        const extracted = parseTarGzFiles(buf);
        report = await evaluateUploadedBundleHealth({
          files: extracted,
          snapshotBytes: buf.length,
          demoUrl,
        });
      } catch {
        const demoProbe = demoUrl ? await probeLiveDemoUrl(demoUrl) : null;
        report = {
          status: "degraded",
          score: demoProbe?.ok ? 65 : 30,
          framework: "Snapshot Archive",
          fileCount: 0,
          hasPackageJson: false,
          hasPrisma: false,
          hasSnapshot: true,
          snapshotBytes: blob.size,
          demoUrl,
          demoHttpStatus: demoProbe?.httpStatus ?? null,
          demoLatencyMs: demoProbe?.latencyMs ?? null,
          checks: [
            {
              id: "snapshot",
              label: "Snapshot Archive",
              status: "warn",
              detail: "Archive stored in cloud, but tar header inspection failed",
            },
            ...(demoProbe
              ? [
                  {
                    id: "demo",
                    label: "Live Demo Reachability",
                    status: demoProbe.ok ? ("pass" as const) : ("fail" as const),
                    detail: demoProbe.detail,
                  },
                ]
              : []),
          ],
          checkedAt: new Date().toISOString(),
        };
      }
    } else {
      const demoProbe = demoUrl ? await probeLiveDemoUrl(demoUrl) : null;
      report = {
        status: "unhealthy",
        score: demoProbe?.ok ? 40 : 10,
        framework: "Unknown",
        fileCount: 0,
        hasPackageJson: false,
        hasPrisma: false,
        hasSnapshot: false,
        snapshotBytes: 0,
        demoUrl,
        demoHttpStatus: demoProbe?.httpStatus ?? null,
        demoLatencyMs: demoProbe?.latencyMs ?? null,
        checks: [
          {
            id: "snapshot",
            label: "Snapshot Archive",
            status: "fail",
            detail: "Cloud snapshot archive missing from storage",
          },
          ...(demoProbe
            ? [
                {
                  id: "demo",
                  label: "Live Demo Reachability",
                  status: demoProbe.ok ? ("pass" as const) : ("fail" as const),
                  detail: demoProbe.detail,
                },
              ]
            : []),
        ],
        checkedAt: new Date().toISOString(),
      };
    }
  } else {
    const demoProbe = demoUrl ? await probeLiveDemoUrl(demoUrl) : null;
    report = {
      status: demoProbe?.ok ? "degraded" : "unhealthy",
      score: demoProbe?.ok ? 55 : 20,
      framework: "Live URL Only",
      fileCount: 0,
      hasPackageJson: false,
      hasPrisma: false,
      hasSnapshot: false,
      snapshotBytes: 0,
      demoUrl,
      demoHttpStatus: demoProbe?.httpStatus ?? null,
      demoLatencyMs: demoProbe?.latencyMs ?? null,
      checks: [
        {
          id: "snapshot",
          label: "Snapshot Archive",
          status: "warn",
          detail: "No saved source snapshot yet (save a snapshot in Workspace IDE)",
        },
        ...(demoProbe
          ? [
              {
                id: "demo",
                label: "Live Demo Reachability",
                status: demoProbe.ok ? ("pass" as const) : ("fail" as const),
                detail: demoProbe.detail,
              },
            ]
          : []),
      ],
      checkedAt: new Date().toISOString(),
    };
  }

  // Persist health report if migration 007 columns are present
  await admin
    .from("marketplace_listings")
    .update({
      health_status: report.status,
      health_score: report.score,
      health_report_json: report,
      last_health_check_at: report.checkedAt,
    })
    .eq("id", listingId);

  return { ok: true, report };
}
