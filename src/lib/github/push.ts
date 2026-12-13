import type { Sandbox } from "e2b";
import { APP_DIR, safeRunCommand } from "@/lib/sandbox/e2b";

const GITHUB_API_BASE = "https://api.github.com";

export interface SandboxRepoFile {
  path: string;
  base64: string;
}

export interface GitHubPushResult {
  owner: string;
  repoName: string;
  branch: string;
  repoUrl: string;
  commitSha: string;
  commitUrl: string;
  fileCount: number;
  created: boolean;
}

export function sanitizeRepoName(raw: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
  return cleaned || "appforge-app";
}

async function githubRequest<T>(
  token: string,
  pathname: string,
  init?: RequestInit
): Promise<{ status: number; data: T }> {
  const res = await fetch(`${GITHUB_API_BASE}${pathname}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "AppForge-Studio",
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
  });

  const text = await res.text();
  let parsed: unknown = {};
  try {
    parsed = text ? JSON.parse(text) : {};
  } catch {
    parsed = { message: text };
  }

  if (!res.ok) {
    const errObj = parsed as {
      message?: string;
      errors?: Array<{ message?: string }>;
    };
    const detail = errObj.errors?.map((e) => e.message).filter(Boolean).join("; ");
    const msg =
      [errObj.message, detail].filter(Boolean).join(" — ") ||
      `GitHub API error (${res.status})`;
    const err = new Error(msg) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }

  return { status: res.status, data: parsed as T };
}

/**
 * Collects clean source files from /home/user/app inside E2B while strictly excluding
 * secrets (.env*), dependencies (node_modules), build artifacts (.next), and local SQLite DBs.
 */
export async function collectSandboxFilesForGitHub(
  sandbox: Sandbox,
  envExampleKeys: string[] = []
): Promise<SandboxRepoFile[]> {
  const pyScript = `
import os, json, base64
root = "${APP_DIR}"
skip_dirs = {"node_modules", ".next", ".git"}
skip_exts = (".db", ".db-journal", ".docx")
max_bytes = 5 * 1024 * 1024
files = []
for dirpath, dirnames, filenames in os.walk(root):
    dirnames[:] = [d for d in dirnames if d not in skip_dirs]
    for f in filenames:
        if (
            f == "package-lock.json"
            or f == ".env"
            or f.startswith(".env.") and f != ".env.example"
            or f.endswith(skip_exts)
        ):
            continue
        full = os.path.join(dirpath, f)
        try:
            if os.path.getsize(full) > max_bytes:
                continue
            rel = os.path.relpath(full, root).replace("\\\\", "/")
            with open(full, "rb") as fp:
                raw = fp.read()
            files.append({
                "path": rel,
                "base64": base64.b64encode(raw).decode("ascii"),
            })
        except Exception:
            pass
print(json.dumps(files))
`.trim();

  const res = await safeRunCommand(
    sandbox,
    `python3 - <<'PY'\n${pyScript}\nPY`,
    { cwd: "/home/user", timeoutMs: 45_000 }
  );

  if (res.exitCode !== 0 || !res.stdout.trim()) {
    throw new Error(
      res.stderr || "Failed to read project files from E2B sandbox."
    );
  }

  const files = JSON.parse(res.stdout.trim()) as SandboxRepoFile[];
  if (!Array.isArray(files) || files.length === 0) {
    throw new Error("No files found in sandbox to push.");
  }

  // Ensure a safe .env.example exists with placeholder keys (never secret values)
  const hasEnvExample = files.some((f) => f.path === ".env.example");
  if (!hasEnvExample) {
    const lines = ['DATABASE_URL="file:./prisma/dev.db"'];
    for (const key of [...new Set(envExampleKeys)].sort()) {
      if (key && key !== "DATABASE_URL") {
        lines.push(`${key}=`);
      }
    }
    files.push({
      path: ".env.example",
      base64: Buffer.from(`${lines.join("\n")}\n`, "utf8").toString("base64"),
    });
  }

  return files;
}

async function waitForBranchRef(
  token: string,
  owner: string,
  repo: string,
  branch: string
): Promise<string> {
  let lastErr: unknown;
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      const { data } = await githubRequest<{ object: { sha: string } }>(
        token,
        `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/ref/heads/${encodeURIComponent(branch)}`
      );
      return data.object.sha;
    } catch (err) {
      lastErr = err;
      await new Promise((r) => setTimeout(r, 700));
    }
  }
  throw lastErr instanceof Error
    ? lastErr
    : new Error("Timed out waiting for GitHub repository branch initialization.");
}

export async function pushSandboxToGitHub(params: {
  token: string;
  repoName: string;
  description?: string;
  isPrivate: boolean;
  commitMessage: string;
  files: SandboxRepoFile[];
}): Promise<GitHubPushResult> {
  const token = params.token.trim();
  const repoName = sanitizeRepoName(params.repoName);

  // 1. Identify authenticated GitHub account
  const { data: user } = await githubRequest<{ login: string }>(token, "/user");
  const owner = user.login;

  // 2. Find or create repository
  let created = false;
  let defaultBranch = "main";
  let repoUrl = `https://github.com/${owner}/${repoName}`;

  try {
    const { data: existing } = await githubRequest<{
      html_url: string;
      default_branch: string;
    }>(
      token,
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repoName)}`
    );
    repoUrl = existing.html_url;
    defaultBranch = existing.default_branch || "main";
  } catch (err) {
    if ((err as { status?: number }).status !== 404) {
      throw err;
    }
    const { data: createdRepo } = await githubRequest<{
      html_url: string;
      default_branch: string;
    }>(token, "/user/repos", {
      method: "POST",
      body: JSON.stringify({
        name: repoName,
        description:
          params.description?.trim().slice(0, 200) ||
          "Generated with AppForge Studio",
        private: params.isPrivate,
        auto_init: true,
      }),
    });
    created = true;
    repoUrl = createdRepo.html_url;
    defaultBranch = createdRepo.default_branch || "main";
  }

  // 3. Get current HEAD commit SHA on default branch
  const parentCommitSha = await waitForBranchRef(
    token,
    owner,
    repoName,
    defaultBranch
  );

  // 4. Upload all file blobs in controlled batches of 8
  const treeEntries: Array<{
    path: string;
    mode: "100644";
    type: "blob";
    sha: string;
  }> = [];

  const batchSize = 8;
  for (let i = 0; i < params.files.length; i += batchSize) {
    const slice = params.files.slice(i, i + batchSize);
    const createdBlobs = await Promise.all(
      slice.map(async (file) => {
        const { data: blob } = await githubRequest<{ sha: string }>(
          token,
          `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repoName)}/git/blobs`,
          {
            method: "POST",
            body: JSON.stringify({
              content: file.base64,
              encoding: "base64",
            }),
          }
        );
        return {
          path: file.path,
          mode: "100644" as const,
          type: "blob" as const,
          sha: blob.sha,
        };
      })
    );
    treeEntries.push(...createdBlobs);
  }

  // 5. Create new root tree matching the exact sandbox files
  const { data: tree } = await githubRequest<{ sha: string }>(
    token,
    `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repoName)}/git/trees`,
    {
      method: "POST",
      body: JSON.stringify({
        tree: treeEntries,
      }),
    }
  );

  // 6. Create commit pointing to parentCommitSha
  const { data: commit } = await githubRequest<{ sha: string }>(
    token,
    `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repoName)}/git/commits`,
    {
      method: "POST",
      body: JSON.stringify({
        message:
          params.commitMessage.trim().slice(0, 140) ||
          "Push generated app from AppForge Studio",
        tree: tree.sha,
        parents: [parentCommitSha],
      }),
    }
  );

  // 7. Fast-forward branch ref
  await githubRequest(
    token,
    `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repoName)}/git/refs/heads/${encodeURIComponent(defaultBranch)}`,
    {
      method: "PATCH",
      body: JSON.stringify({
        sha: commit.sha,
        force: false,
      }),
    }
  );

  return {
    owner,
    repoName,
    branch: defaultBranch,
    repoUrl,
    commitSha: commit.sha,
    commitUrl: `${repoUrl}/commit/${commit.sha}`,
    fileCount: params.files.length,
    created,
  };
}
