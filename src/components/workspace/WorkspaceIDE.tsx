"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowLeft,
  Bug,
  Check,
  CheckCircle2,
  ChevronDown,
  Cloud,
  Code2,
  Cpu,
  Database,
  Download,
  ExternalLink,
  Eye,
  FileCode2,
  GitBranch,
  Globe,
  History,
  ImagePlus,
  KeyRound,
  Loader2,
  Lock,
  Monitor,
  Package,
  RefreshCw,
  Rocket,
  RotateCcw,
  Save,
  Send,
  Server,
  Smartphone,
  Sparkles,
  Tablet,
  Terminal,
  Trash2,
  Wrench,
  X,
} from "lucide-react";
import { getAppTypePreset, type AppBuildType } from "@/lib/app-types";
import { compressImageFile } from "@/lib/image-utils";
import { STARTER_WORKSPACE_FILES } from "@/lib/starter-files";
import { EnvVarsModal } from "@/components/workspace/EnvVarsModal";
import { ExpoExportModal } from "@/components/workspace/ExpoExportModal";
import { GitHubPushModal } from "@/components/workspace/GitHubPushModal";
import { GuidedNextStepBar } from "@/components/workspace/GuidedNextStepBar";
import { QrPreviewPopover } from "@/components/workspace/QrPreviewPopover";
import type {
  AgentToolStep,
  ChatMessage,
  DatabaseTableInfo,
  GitCheckpoint,
  InterviewQuestion,
  ModelChoice,
  TaskKind,
} from "@/lib/types";

interface WorkspaceIDEProps {
  projectId: string;
  initialName: string;
  initialPrompt: string;
  initialModelChoice: ModelChoice;
  initialMessages?: ChatMessage[];
  initialSandboxId?: string | null;
  initialPreviewUrl?: string | null;
  initialSnapshotKey?: string | null;
  initialDeployUrl?: string | null;
  initialDeploymentId?: string | null;
  initialVercelProjectName?: string | null;
  initialAppType?: AppBuildType;
  canExportCode?: boolean;
  e2bEnabled: boolean;
  vercelEnabled: boolean;
}

type RightTab = "preview" | "code" | "db" | "logs";
type ViewportSize = "desktop" | "tablet" | "mobile";
type SandboxState = "idle" | "booting" | "ready" | "error";

interface CapturedRuntimeError {
  summary: string;
  details: string;
  httpStatus: number;
  fingerprint: string;
  source?: "server" | "client";
}

const FOLLOW_UP_CHIPS_BY_TYPE: Record<
  AppBuildType,
  Array<{ label: string; prompt: string }>
> = {
  "web-app": [
    {
      label: "+ User Login",
      prompt:
        "Add working email/password sign-up, sign-in, and sign-out using the built-in src/lib/auth.ts cookie auth helper, with a Demo Account 1-click fill button.",
    },
    {
      label: "+ CSV Export",
      prompt:
        "Add a 1-click Export CSV button on the main view that downloads all current records cleanly.",
    },
    {
      label: "+ Analytics Charts",
      prompt:
        "Add an interactive Recharts analytics panel showing trends, category breakdowns, and summary KPIs.",
    },
    {
      label: "+ Dark/Light Toggle",
      prompt:
        "Add a crisp dark/light theme toggle in the header persisted in localStorage with clean contrast in both modes.",
    },
  ],
  "mobile-app": [
    {
      label: "+ Smooth Bottom Sheet",
      prompt:
        "Upgrade the create/edit forms into animated mobile bottom sheets with haptic-style button feedback and swipe-friendly spacing.",
    },
    {
      label: "+ Offline-Feel Toast & Undo",
      prompt:
        "Add instant optimistic updates with undoable snackbar toasts whenever the user completes or deletes an item.",
    },
    {
      label: "+ Streaks & Progress Ring",
      prompt:
        "Add a prominent animated SVG daily progress ring, streak counter, and weekly activity heatmap on the home tab.",
    },
    {
      label: "+ Profile & Settings Tab",
      prompt:
        "Add a complete Profile & Settings bottom tab with goal customization, dark/light toggle, and demo account login.",
    },
  ],
  "ai-agent": [
    {
      label: "+ Prompt Templates",
      prompt:
        "Add 4 clickable starter prompt presets and a persona selector so users can test the AI agent in 1 click.",
    },
    {
      label: "+ Save & History Sidebar",
      prompt:
        "Persist every AI agent run and conversation thread in Prisma SQLite with a searchable history sidebar and delete button.",
    },
    {
      label: "+ Copy & Export Markdown",
      prompt:
        "Add 1-click Copy Response and Download Markdown Report buttons to every AI agent output.",
    },
    {
      label: "+ Structured Tool Cards",
      prompt:
        "Render AI outputs as rich structured cards with confidence badges, action checklists, and expandable details.",
    },
  ],
  "saas-app": [
    {
      label: "+ Team Auth & Roles",
      prompt:
        "Add email/password authentication using src/lib/auth.ts with a Demo Login button, workspace switcher, and member role badges.",
    },
    {
      label: "+ Billing & Plan Page",
      prompt:
        "Add a sleek Billing & Usage tab with monthly/annual pricing toggle, feature comparison, and usage meter.",
    },
    {
      label: "+ CSV Import / Export",
      prompt:
        "Add 1-click Export CSV and quick search + multi-filter toolbar to the primary workspace table.",
    },
    {
      label: "+ Revenue & KPI Charts",
      prompt:
        "Add an executive Recharts dashboard view with MRR/activity area charts, conversion funnels, and KPI delta pills.",
    },
  ],
  dashboard: [
    {
      label: "+ Date Range Filter",
      prompt:
        "Add an interactive date range selector (7D / 30D / 90D / All) that dynamically recalculates all KPI cards and charts.",
    },
    {
      label: "+ Export CSV Report",
      prompt:
        "Add a 1-click Export CSV report button and printable summary view in the top toolbar.",
    },
    {
      label: "+ Drill-Down Drawer",
      prompt:
        "Clicking any table row or chart item should open a slide-over detail drawer with edit and status controls.",
    },
    {
      label: "+ Live Goal Targets",
      prompt:
        "Add editable target goals with visual progress bars and automated alert badges when metrics fall behind target.",
    },
  ],
  "landing-page": [
    {
      label: "+ Interactive ROI Calculator",
      prompt:
        "Add an interactive pricing or ROI calculator widget with live sliders so visitors can estimate their value.",
    },
    {
      label: "+ Waitlist & Lead Capture",
      prompt:
        "Wire the CTA and waitlist forms to a real Prisma SQLite API route with instant confirmation toast and live signup counter.",
    },
    {
      label: "+ Testimonials & FAQ",
      prompt:
        "Add a customer testimonials carousel with avatars and an animated expandable FAQ accordion section.",
    },
    {
      label: "+ Pricing Toggle",
      prompt:
        "Add a 3-tier pricing section with Monthly / Annual (Save 20%) toggle and highlighted recommended tier.",
    },
  ],
  "game-2d-3d": [
    {
      label: "+ Sound Effects (WebAudio)",
      prompt:
        "Add synthesized Web Audio API sound effects (jump/hit/score/game-over) with a Mute/Unmute toggle button (zero external audio files needed).",
    },
    {
      label: "+ High Score Leaderboard",
      prompt:
        "Persist top 10 player high scores in Prisma SQLite via /api/scores and display a sleek leaderboard modal on Game Over.",
    },
    {
      label: "+ Power-Ups & Combos",
      prompt:
        "Add collectible power-ups, combo score multipliers, particle burst effects, and progressive difficulty levels.",
    },
    {
      label: "+ Mobile Touch Controls",
      prompt:
        "Add responsive on-screen touch / swipe controls so the game plays smoothly on phones and tablets as well as desktop.",
    },
  ],
};

export function WorkspaceIDE({
  projectId,
  initialName,
  initialPrompt,
  initialModelChoice,
  initialMessages = [],
  initialSandboxId = null,
  initialPreviewUrl = null,
  initialSnapshotKey = null,
  initialDeployUrl = null,
  initialDeploymentId = null,
  initialVercelProjectName = null,
  initialAppType = "web-app",
  canExportCode = false,
  e2bEnabled,
  vercelEnabled,
}: WorkspaceIDEProps) {
  const router = useRouter();
  const appTypePreset = getAppTypePreset(initialAppType);
  const [projectName, setProjectName] = useState(initialName);
  const [showDeleteMenu, setShowDeleteMenu] = useState(false);
  const [deletingProject, setDeletingProject] = useState(false);
  const modelChoice: ModelChoice = "auto";
  const [messages, setMessages] = useState<ChatMessage[]>(initialMessages);
  const [input, setInput] = useState("");
  const [attachedImages, setAttachedImages] = useState<string[]>([]);
  const [initialImages, setInitialImages] = useState<string[]>([]);
  const [isStreaming, setIsStreaming] = useState(false);
  const [agentStatus, setAgentStatus] = useState<string | null>(null);
  const streamAbortRef = useRef<AbortController | null>(null);
  const chatFileInputRef = useRef<HTMLInputElement>(null);
  const chatInputRef = useRef<HTMLTextAreaElement>(null);

  // Clarifying interview state
  const [interviewLoading, setInterviewLoading] = useState(false);
  const [questions, setQuestions] = useState<InterviewQuestion[]>([]);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [interviewDone, setInterviewDone] = useState(
    initialMessages.length > 0 || !initialPrompt
  );

  // Live E2B Sandbox state
  const [sandboxState, setSandboxState] = useState<SandboxState>(
    initialPreviewUrl ? "ready" : "idle"
  );
  const [sandboxId, setSandboxId] = useState<string | null>(initialSandboxId);
  const [previewUrl, setPreviewUrl] = useState<string | null>(initialPreviewUrl);
  const [sandboxError, setSandboxError] = useState<string | null>(null);
  const [iframeKey, setIframeKey] = useState(0);
  const [restartingServer, setRestartingServer] = useState(false);

  // Phase 3: Snapshots, Git History & Live Code Editor
  const [history, setHistory] = useState<GitCheckpoint[]>([]);
  const [showHistoryMenu, setShowHistoryMenu] = useState(false);
  const [undoLoading, setUndoLoading] = useState(false);
  const [snapshotSaving, setSnapshotSaving] = useState(false);
  const [lastSnapshotSaved, setLastSnapshotSaved] = useState(
    Boolean(initialSnapshotKey)
  );
  const [exportingZip, setExportingZip] = useState(false);
  const [showEnvModal, setShowEnvModal] = useState(false);
  const [envVarCount, setEnvVarCount] = useState(0);
  const [showGitHubModal, setShowGitHubModal] = useState(false);
  const [showExpoModal, setShowExpoModal] = useState(false);
  const [proGateFeature, setProGateFeature] = useState<string | null>(null);

  // Phase 4: 1-Vercel-Project-per-User deployment state
  const [showShipMenu, setShowShipMenu] = useState(false);
  const shipMenuRef = useRef<HTMLDivElement>(null);
  const [showDeployMenu, setShowDeployMenu] = useState(false);
  const [deploying, setDeploying] = useState(false);
  const [unpublishing, setUnpublishing] = useState(false);
  const [deployUrl, setDeployUrl] = useState<string | null>(initialDeployUrl);
  const [deploymentId, setDeploymentId] = useState<string | null>(
    initialDeploymentId
  );
  const [vercelProjectName, setVercelProjectName] = useState<string | null>(
    initialVercelProjectName
  );
  const [deployReadyState, setDeployReadyState] = useState<string | null>(
    initialDeployUrl ? "READY" : null
  );
  const [deployInspectorUrl, setDeployInspectorUrl] = useState<string | null>(
    null
  );
  const [deployError, setDeployError] = useState<string | null>(null);
  const [prodDatabaseUrl, setProdDatabaseUrl] = useState("");
  const [outOfCredits, setOutOfCredits] = useState(false);

  // Right pane tabs & live code editor
  const [activeTab, setActiveTab] = useState<RightTab>("preview");
  const [viewport, setViewport] = useState<ViewportSize>(
    appTypePreset.defaultViewport
  );
  const [liveFiles, setLiveFiles] = useState<string[]>(
    STARTER_WORKSPACE_FILES.map((f) => f.path)
  );
  const [selectedFilePath, setSelectedFilePath] = useState(
    STARTER_WORKSPACE_FILES[0].path
  );
  const [savedFileContent, setSavedFileContent] = useState(
    STARTER_WORKSPACE_FILES[0].content
  );
  const [draftFileContent, setDraftFileContent] = useState(
    STARTER_WORKSPACE_FILES[0].content
  );
  const [loadingFile, setLoadingFile] = useState(false);
  const [savingFile, setSavingFile] = useState(false);

  // Live SQLite Database Viewer state
  const [dbTables, setDbTables] = useState<DatabaseTableInfo[]>([]);
  const [selectedTableName, setSelectedTableName] = useState<string | null>(
    null
  );
  const [dbLoading, setDbLoading] = useState(false);
  const [dbResetting, setDbResetting] = useState(false);
  const [deletingRowId, setDeletingRowId] = useState<string | null>(null);

  const [logs, setLogs] = useState<string[]>([
    "[studio] Workspace initialized (Phase 3 — Snapshots, Live Editor, Undo & ZIP Export)",
  ]);
  const [devLogs, setDevLogs] = useState<string[]>([]);
  const [runtimeError, setRuntimeError] = useState<CapturedRuntimeError | null>(
    null
  );
  const [dismissedErrorFp, setDismissedErrorFp] = useState<string | null>(null);
  const [showErrorTrace, setShowErrorTrace] = useState(false);
  const [checkingErrors, setCheckingErrors] = useState(false);
  const lastHealthCheckAtRef = useRef<number>(0);
  const [toast, setToast] = useState<string | null>(null);

  const chatEndRef = useRef<HTMLDivElement>(null);
  const chatScrollRef = useRef<HTMLDivElement>(null);
  const interviewStartedRef = useRef(false);
  const sandboxBootStartedRef = useRef(false);

  const isFileDirty = draftFileContent !== savedFileContent;

  const showToast = useCallback((text: string) => {
    setToast(text);
    setTimeout(() => setToast(null), 3500);
  }, []);

  useEffect(() => {
    if (!showShipMenu) return;
    function handleOutside(e: MouseEvent) {
      if (shipMenuRef.current && !shipMenuRef.current.contains(e.target as Node)) {
        setShowShipMenu(false);
      }
    }
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, [showShipMenu]);

  const handleEnvSynced = useCallback(
    ({ count, restartedServer }: { count: number; restartedServer: boolean }) => {
      setEnvVarCount(count);
      if (restartedServer) {
        setIframeKey((k) => k + 1);
        showToast("Env vars synced to sandbox & preview reloaded");
      }
    },
    [showToast]
  );

  const appendLog = useCallback((line: string) => {
    setLogs((prev) => [...prev, `[${new Date().toLocaleTimeString()}] ${line}`]);
  }, []);

  // Capture live client-side React/JS & API 500 errors posted from the preview iframe bridge
  useEffect(() => {
    function handlePreviewMessage(event: MessageEvent) {
      const payload = event.data as
        | {
            source?: string;
            summary?: string;
            details?: string;
            httpStatus?: number;
            fingerprint?: string;
          }
        | undefined;
      if (!payload || payload.source !== "appforge-preview-error") return;

      if (previewUrl) {
        try {
          const expectedOrigin = new URL(previewUrl).origin;
          if (event.origin && event.origin !== expectedOrigin) return;
        } catch {
          // Ignore malformed previewUrl
        }
      }

      if (isStreaming) return;
      const summary = String(payload.summary || "Client runtime error").slice(
        0,
        160
      );
      const details = String(payload.details || summary).slice(0, 2000);
      const httpStatus =
        typeof payload.httpStatus === "number" ? payload.httpStatus : 0;
      const fingerprint = String(
        payload.fingerprint || `client:${summary.slice(0, 80)}`
      );

      setRuntimeError({
        summary,
        details,
        httpStatus,
        fingerprint,
        source: "client",
      });
      appendLog(`[preview-error] ${summary}`);
    }

    window.addEventListener("message", handlePreviewMessage);
    return () => window.removeEventListener("message", handlePreviewMessage);
  }, [appendLog, isStreaming, previewUrl]);

  // Keep the interview panel scrolled to the top when questions appear;
  // only auto-scroll to bottom once chat messages start streaming.
  useEffect(() => {
    if (messages.length === 0) {
      chatScrollRef.current?.scrollTo({ top: 0 });
      return;
    }
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, agentStatus]);

  useEffect(() => {
    if (questions.length > 0 && messages.length === 0) {
      chatScrollRef.current?.scrollTo({ top: 0 });
    }
  }, [questions.length, messages.length]);

  const fetchSandboxFile = useCallback(
    async (activeSandboxId: string, filePath: string) => {
      setSelectedFilePath(filePath);
      setLoadingFile(true);
      try {
        const res = await fetch("/api/sandbox", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "read",
            sandboxId: activeSandboxId,
            path: filePath,
          }),
        });
        const data = await res.json();
        if (res.ok && typeof data.content === "string") {
          setSavedFileContent(data.content);
          setDraftFileContent(data.content);
        } else {
          const errText = `// Unable to read ${filePath}: ${data.error || "error"}`;
          setSavedFileContent(errText);
          setDraftFileContent(errText);
        }
      } catch {
        const errText = `// Network error reading ${filePath}`;
        setSavedFileContent(errText);
        setDraftFileContent(errText);
      } finally {
        setLoadingFile(false);
      }
    },
    []
  );

  const refreshSandboxLogs = useCallback(async (activeSandboxId: string) => {
    try {
      const res = await fetch("/api/sandbox", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "logs", sandboxId: activeSandboxId }),
      });
      const data = await res.json();
      if (res.ok && Array.isArray(data.logs)) {
        setDevLogs(data.logs);
      }
    } catch {
      // Ignore transient log polling error
    }
  }, []);

  const checkRuntimeError = useCallback(
    async (
      activeSandboxId: string,
      options?: { silent?: boolean; force?: boolean }
    ) => {
      const now = Date.now();
      if (!options?.force && now - lastHealthCheckAtRef.current < 4000) {
        return;
      }
      lastHealthCheckAtRef.current = now;
      setCheckingErrors(true);
      try {
        const res = await fetch("/api/sandbox", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "health",
            sandboxId: activeSandboxId,
          }),
        });
        const data = await res.json();
        if (!res.ok) return;
        if (Array.isArray(data.logs)) {
          setDevLogs(data.logs);
        }
        if (data.runtimeError) {
          setRuntimeError(data.runtimeError as CapturedRuntimeError);
          if (!options?.silent) {
            appendLog(
              `Runtime error captured (HTTP ${data.runtimeError.httpStatus}): ${data.runtimeError.summary}`
            );
          }
        } else {
          setRuntimeError(null);
          setDismissedErrorFp(null);
          setShowErrorTrace(false);
          if (!options?.silent) {
            showToast("No runtime errors detected (HTTP 200 OK).");
          }
        }
      } catch {
        // Ignore transient health probe errors
      } finally {
        setCheckingErrors(false);
      }
    },
    [appendLog, showToast]
  );

  const refreshSandboxDb = useCallback(
    async (activeSandboxId: string) => {
      setDbLoading(true);
      try {
        const res = await fetch("/api/sandbox", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "db", sandboxId: activeSandboxId }),
        });
        const data = await res.json();
        if (res.ok && Array.isArray(data.tables)) {
          const tables = data.tables as DatabaseTableInfo[];
          setDbTables(tables);
          setSelectedTableName((prev) =>
            prev && tables.some((t) => t.name === prev)
              ? prev
              : tables[0]?.name ?? null
          );
        }
      } catch {
        // Ignore transient DB inspection error
      } finally {
        setDbLoading(false);
      }
    },
    []
  );

  async function handleDeleteDbRow(tableName: string, rowId: string) {
    if (!sandboxId || deletingRowId) return;
    setDeletingRowId(`${tableName}:${rowId}`);
    try {
      const res = await fetch("/api/sandbox", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "db-delete",
          sandboxId,
          table: tableName,
          id: rowId,
        }),
      });
      const data = await res.json();
      if (res.ok && Array.isArray(data.tables)) {
        setDbTables(data.tables);
        setIframeKey((k) => k + 1);
        showToast(`Deleted row from ${tableName}.`);
      } else {
        showToast(data.error || "Could not delete row.");
      }
    } finally {
      setDeletingRowId(null);
    }
  }

  async function handleResetSandboxDb() {
    if (!sandboxId || dbResetting) return;
    setDbResetting(true);
    appendLog("Resetting SQLite tables and re-seeding fresh demo data...");
    try {
      const res = await fetch("/api/sandbox", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "db-reset", sandboxId }),
      });
      const data = await res.json();
      if (res.ok && Array.isArray(data.tables)) {
        const tables = data.tables as DatabaseTableInfo[];
        setDbTables(tables);
        setSelectedTableName((prev) =>
          prev && tables.some((t) => t.name === prev)
            ? prev
            : tables[0]?.name ?? null
        );
        setIframeKey((k) => k + 1);
        appendLog(
          `Database reset (${data.clearedTables ?? 0} tables cleared & re-seeded).`
        );
        showToast("Demo data reset & preview refreshed!");
      } else {
        showToast(data.error || "Could not reset demo data.");
      }
    } catch {
      showToast("Network error resetting demo data.");
    } finally {
      setDbResetting(false);
    }
  }

  const bootSandbox = useCallback(
    async (forceNew = false) => {
      if (!e2bEnabled) return;
      setSandboxState("booting");
      setSandboxError(null);
      appendLog(
        initialSnapshotKey
          ? "Booting E2B Sandbox and restoring saved Supabase cloud snapshot..."
          : "Booting E2B Cloud Sandbox (installing Next.js + Tailwind + Prisma on first boot)..."
      );

      let storedId: string | null = forceNew ? null : sandboxId;
      if (!storedId && !forceNew) {
        try {
          storedId = sessionStorage.getItem(`sandbox:${projectId}`);
        } catch {
          storedId = null;
        }
      }

      try {
        const res = await fetch("/api/sandbox", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "boot",
            projectId,
            sandboxId: storedId,
            snapshotKey: initialSnapshotKey,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || "Failed to boot E2B sandbox");
        }

        setSandboxId(data.sandboxId);
        setPreviewUrl(data.previewUrl);
        setSandboxState("ready");
        setIframeKey((k) => k + 1);

        try {
          sessionStorage.setItem(`sandbox:${projectId}`, data.sandboxId);
        } catch {
          // Ignore storage quota issues
        }

        if (Array.isArray(data.files) && data.files.length > 0) {
          setLiveFiles(data.files);
          const preferred =
            data.files.find((f: string) => f === "src/app/page.tsx") ||
            data.files[0];
          fetchSandboxFile(data.sandboxId, preferred);
        }
        if (Array.isArray(data.logs)) {
          setDevLogs(data.logs);
        }
        if (Array.isArray(data.history)) {
          setHistory(data.history);
        }

        if (data.restoredFromSnapshot) {
          appendLog("Restored code, SQLite database & Git history from Supabase snapshot!");
          showToast("Restored project from Supabase cloud snapshot.");
        } else {
          appendLog(`E2B Sandbox online: ${data.previewUrl}`);
        }
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : "Failed to start E2B sandbox.";
        setSandboxState("error");
        setSandboxError(msg);
        appendLog(`Sandbox error: ${msg}`);
      }
    },
    [
      appendLog,
      e2bEnabled,
      fetchSandboxFile,
      initialSnapshotKey,
      projectId,
      sandboxId,
      showToast,
    ]
  );

  // Load any initial screenshot attached on the home launcher
  useEffect(() => {
    try {
      const raw = sessionStorage.getItem(`project-images:${projectId}`);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) {
          setInitialImages(parsed);
        }
      }
    } catch {
      // Ignore storage read errors
    }
  }, [projectId]);

  async function addChatImageFiles(files: FileList | File[]) {
    const remaining = 2 - attachedImages.length;
    if (remaining <= 0) {
      showToast("Up to 2 screenshots can be attached per message.");
      return;
    }
    const list = Array.from(files).slice(0, remaining);
    const urls: string[] = [];
    for (const file of list) {
      try {
        urls.push(await compressImageFile(file));
      } catch (err) {
        showToast(err instanceof Error ? err.message : "Invalid image file.");
      }
    }
    if (urls.length > 0) {
      setAttachedImages((prev) => [...prev, ...urls].slice(0, 2));
    }
  }

  // Auto-boot E2B sandbox on mount
  useEffect(() => {
    if (!e2bEnabled || sandboxBootStartedRef.current) return;
    sandboxBootStartedRef.current = true;
    bootSandbox(false);
  }, [bootSandbox, e2bEnabled]);

  // Run clarifying interview automatically for brand-new projects
  useEffect(() => {
    if (interviewDone || !initialPrompt || interviewStartedRef.current) return;
    interviewStartedRef.current = true;

    async function fetchInterview() {
      setInterviewLoading(true);
      appendLog("Generating clarifying interview questions...");
      try {
        const res = await fetch("/api/interview", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            prompt: initialPrompt,
            modelChoice: initialModelChoice,
            appType: initialAppType,
          }),
        });
        const data = await res.json();
        if (res.ok && Array.isArray(data.questions)) {
          if (data.appName) setProjectName(data.appName);
          setQuestions(data.questions);
          appendLog("Interview ready via Auto (RouteLLM)");
        } else {
          setInterviewDone(true);
        }
      } catch {
        setInterviewDone(true);
      } finally {
        setInterviewLoading(false);
      }
    }

    fetchInterview();
  }, [appendLog, initialModelChoice, initialPrompt, interviewDone]);

  const handleSaveCurrentFile = useCallback(async () => {
    if (!sandboxId || !isFileDirty || savingFile) return;
    setSavingFile(true);
    appendLog(`Saving manual edits to ${selectedFilePath}...`);
    try {
      const res = await fetch("/api/sandbox", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "write",
          projectId,
          sandboxId,
          path: selectedFilePath,
          content: draftFileContent,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to save file");
      }
      setSavedFileContent(draftFileContent);
      if (Array.isArray(data.history)) setHistory(data.history);
      if (data.snapshotSaved) setLastSnapshotSaved(true);
      setIframeKey((k) => k + 1);
      appendLog(
        `Saved ${selectedFilePath}${data.commitHash ? ` (git ${data.commitHash})` : ""}.`
      );
      showToast(`Saved ${selectedFilePath} & refreshed preview.`);
      setTimeout(() => {
        void checkRuntimeError(sandboxId, { silent: true, force: true });
      }, 1500);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to save file.";
      appendLog(`Save error: ${msg}`);
      showToast(msg);
    } finally {
      setSavingFile(false);
    }
  }, [
    appendLog,
    draftFileContent,
    isFileDirty,
    projectId,
    sandboxId,
    savingFile,
    selectedFilePath,
    showToast,
    checkRuntimeError,
  ]);

  async function handleUndo(commitHash?: string) {
    if (!sandboxId || undoLoading) return;
    setUndoLoading(true);
    setShowHistoryMenu(false);
    appendLog(
      commitHash
        ? `Rolling back sandbox to commit ${commitHash}...`
        : "Undoing last change via Git checkpoint..."
    );
    try {
      const res = await fetch("/api/sandbox", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "undo",
          projectId,
          sandboxId,
          commitHash,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Rollback failed");
      }
      if (Array.isArray(data.files) && data.files.length > 0) {
        setLiveFiles(data.files);
        const target = data.files.includes(selectedFilePath)
          ? selectedFilePath
          : data.files[0];
        fetchSandboxFile(sandboxId, target);
      }
      if (Array.isArray(data.history)) setHistory(data.history);
      if (Array.isArray(data.logs)) setDevLogs(data.logs);
      if (data.snapshotSaved) setLastSnapshotSaved(true);
      setIframeKey((k) => k + 1);
      appendLog(`Rolled back to commit ${data.commitHash}.`);
      showToast(`Restored checkpoint ${data.commitHash}.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Undo failed.";
      appendLog(`Undo error: ${msg}`);
      showToast(msg);
    } finally {
      setUndoLoading(false);
    }
  }

  async function handleManualSnapshot() {
    if (!sandboxId || snapshotSaving) return;
    setSnapshotSaving(true);
    appendLog("Uploading snapshot archive to Supabase Storage...");
    try {
      const res = await fetch("/api/sandbox", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "snapshot",
          projectId,
          sandboxId,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Snapshot failed");
      }
      setLastSnapshotSaved(true);
      const kb = Math.max(1, Math.round((data.bytes ?? 0) / 1024));
      appendLog(`Cloud snapshot saved (${kb} KB) to Supabase Storage.`);
      showToast(`Saved cloud snapshot (${kb} KB).`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Snapshot failed.";
      appendLog(`Snapshot error: ${msg}`);
      showToast(msg);
    } finally {
      setSnapshotSaving(false);
    }
  }

  async function handleDeployToVercel() {
    if (!sandboxId || deploying) return;
    if (!vercelEnabled) {
      showToast("Add VERCEL_API_TOKEN to .env.local to deploy.");
      return;
    }

    setDeploying(true);
    setDeployError(null);
    setDeployReadyState("UPLOADING");
    setShowDeployMenu(true);
    appendLog("Packaging E2B files and deploying under your single Vercel project...");

    try {
      const res = await fetch("/api/deploy", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          projectId,
          sandboxId,
          appName: projectName,
          databaseUrl: prodDatabaseUrl.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Vercel deploy failed");
      }

      setVercelProjectName(data.vercelProjectName ?? null);
      setDeploymentId(data.deploymentId);
      setDeployUrl(data.deployUrl);
      setDeployReadyState(data.readyState || "BUILDING");
      setDeployInspectorUrl(data.inspectorUrl ?? null);
      appendLog(
        `Uploaded ${data.fileCount} files to Vercel project "${data.vercelProjectName}" (${data.deploymentId}). Waiting for build...`
      );

      // Poll Vercel deployment status until READY or ERROR
      for (let attempt = 0; attempt < 60; attempt++) {
        await new Promise((r) => setTimeout(r, 3000));
        const pollRes = await fetch(
          `/api/deploy?deploymentId=${encodeURIComponent(
            data.deploymentId
          )}&projectId=${encodeURIComponent(projectId)}`
        );
        const pollData = await pollRes.json();
        if (!pollRes.ok) continue;

        const state = String(pollData.readyState || "BUILDING");
        setDeployReadyState(state);
        if (pollData.deployUrl) setDeployUrl(pollData.deployUrl);
        if (pollData.inspectorUrl) setDeployInspectorUrl(pollData.inspectorUrl);

        if (state === "READY") {
          appendLog(`Deployment READY: ${pollData.deployUrl}`);
          showToast("App deployed live to Vercel!");
          return;
        }
        if (state === "ERROR" || state === "CANCELED") {
          const msg =
            pollData.errorMessage || `Vercel build finished with status ${state}.`;
          setDeployError(msg);
          appendLog(`Deploy failed: ${msg}`);
          return;
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Deployment failed.";
      setDeployError(msg);
      setDeployReadyState("ERROR");
      appendLog(`Deploy error: ${msg}`);
      showToast(msg);
    } finally {
      setDeploying(false);
    }
  }

  async function handleUnpublishDeployment() {
    if (!deploymentId || unpublishing) return;
    setUnpublishing(true);
    appendLog(`Deleting Vercel deployment ${deploymentId}...`);
    try {
      const res = await fetch("/api/deploy", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ projectId, deploymentId }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Could not delete deployment");
      }
      setDeploymentId(null);
      setDeployUrl(null);
      setDeployReadyState(null);
      setDeployInspectorUrl(null);
      appendLog("Unpublished deployment from Vercel.");
      showToast("App unpublished (your other apps remain untouched).");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Unpublish failed.";
      showToast(msg);
    } finally {
      setUnpublishing(false);
    }
  }

  async function handleDeleteProject() {
    if (deletingProject) return;
    setDeletingProject(true);
    appendLog("Deleting app, stopping sandbox, and cleaning up cloud resources...");
    try {
      const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sandboxId,
          deploymentId,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || "Failed to delete app");
      }

      try {
        sessionStorage.removeItem(`sandbox:${projectId}`);
        sessionStorage.removeItem(`project:${projectId}`);
      } catch {
        // Ignore storage errors
      }

      router.push("/dashboard");
      router.refresh();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Could not delete app.";
      appendLog(`Delete error: ${msg}`);
      showToast(msg);
      setDeletingProject(false);
      setShowDeleteMenu(false);
    }
  }

  async function handleExportZip() {
    if (!sandboxId || exportingZip) return;
    setExportingZip(true);
    appendLog("Packaging project into a downloadable ZIP archive...");
    try {
      const params = new URLSearchParams({
        projectId,
        sandboxId,
        name: projectName,
      });
      const res = await fetch(`/api/sandbox/export?${params.toString()}`);
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || "ZIP export failed");
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      const safeName =
        projectName
          .toLowerCase()
          .replace(/[^a-z0-9-_]+/g, "-")
          .replace(/^-+|-+$/g, "") || "appforge-app";
      a.download = `${safeName}.zip`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      appendLog(`Exported ${safeName}.zip.`);
      showToast(`Downloaded ${safeName}.zip!`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Export failed.";
      appendLog(`Export error: ${msg}`);
      showToast(msg);
    } finally {
      setExportingZip(false);
    }
  }

  async function handleRestartServer() {
    if (!sandboxId || restartingServer) return;
    setRestartingServer(true);
    appendLog("Restarting Next.js dev server inside E2B sandbox...");
    try {
      const res = await fetch("/api/sandbox", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "restart", sandboxId }),
      });
      const data = await res.json();
      if (res.ok) {
        if (Array.isArray(data.logs)) setDevLogs(data.logs);
        setIframeKey((k) => k + 1);
        appendLog("Next.js dev server restarted.");
        showToast("Dev server restarted & preview refreshed.");
      } else {
        showToast(data.error || "Could not restart dev server.");
      }
    } finally {
      setRestartingServer(false);
    }
  }

  async function sendMessageToAgent(
    content: string,
    task: TaskKind,
    imagesToSend?: string[]
  ) {
    const activeImages = imagesToSend && imagesToSend.length > 0 ? imagesToSend : undefined;
    const userMsg: ChatMessage = {
      id: `user-${Date.now()}`,
      role: "user",
      content,
      images: activeImages,
      createdAt: new Date().toISOString(),
    };

    const assistantId = `assistant-${Date.now() + 1}`;
    const placeholderAssistant: ChatMessage = {
      id: assistantId,
      role: "assistant",
      content: "",
      toolSteps: [],
      createdAt: new Date().toISOString(),
    };

    const nextHistory = [...messages, userMsg];
    setMessages([...nextHistory, placeholderAssistant]);
    setIsStreaming(true);
    setAgentStatus(
      activeImages
        ? "Analyzing attached screenshot with Auto (RouteLLM)..."
        : "Routing request via Auto (RouteLLM)..."
    );
    appendLog(
      `Dispatching "${task}" task${activeImages ? ` with ${activeImages.length} screenshot(s)` : ""} via Auto (RouteLLM)...`
    );

    const controller = new AbortController();
    streamAbortRef.current = controller;

    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        signal: controller.signal,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          projectId,
          sandboxId,
          appType: initialAppType,
          modelChoice,
          task,
          images: activeImages,
          messages: nextHistory.map((m) => ({
            role: m.role,
            content: m.content,
          })),
        }),
      });

      if (!res.ok || !res.body) {
        const errData = await res.json().catch(() => ({}));
        if (res.status === 402 || errData.code === "OUT_OF_CREDITS") {
          setOutOfCredits(true);
        }
        throw new Error(errData.error || "Failed to start AI agent stream");
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";

        for (const rawLine of lines) {
          const line = rawLine.trim();
          if (!line) continue;

          let event: Record<string, unknown>;
          try {
            event = JSON.parse(line);
          } catch {
            continue;
          }

          if (event.type === "status" && typeof event.message === "string") {
            setAgentStatus(event.message);
            appendLog(event.message);
          } else if (event.type === "meta") {
            setAgentStatus("Building with Auto (RouteLLM)...");
            appendLog("Agent active: Auto (RouteLLM)");

            if (typeof event.sandboxId === "string" && event.sandboxId) {
              setSandboxId(event.sandboxId);
              try {
                sessionStorage.setItem(`sandbox:${projectId}`, event.sandboxId);
              } catch {
                // Ignore
              }
            }
            if (typeof event.previewUrl === "string" && event.previewUrl) {
              setPreviewUrl(event.previewUrl);
              setSandboxState("ready");
            }

            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId
                  ? { ...m, providerUsed: "routellm", modelUsed: "Auto (RouteLLM)" }
                  : m
              )
            );
          } else if (event.type === "tool-step" && event.step) {
            const step = event.step as AgentToolStep;
            setAgentStatus(step.label);
            appendLog(`[tool:${step.toolName}] ${step.label}`);
            setMessages((prev) =>
              prev.map((m) => {
                if (m.id !== assistantId) return m;
                const existing = m.toolSteps ?? [];
                const idx = existing.findIndex((s) => s.id === step.id);
                const updatedSteps =
                  idx >= 0
                    ? existing.map((s, i) => (i === idx ? step : s))
                    : [...existing, step];
                return { ...m, toolSteps: updatedSteps };
              })
            );
          } else if (event.type === "text-delta" && typeof event.text === "string") {
            const delta = event.text;
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId
                  ? { ...m, content: m.content + delta }
                  : m
              )
            );
          } else if (event.type === "error" && typeof event.message === "string") {
            const errMsg = event.message;
            appendLog(`Agent error: ${errMsg}`);
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId
                  ? {
                      ...m,
                      content: m.content
                        ? `${m.content}\n\nError: ${errMsg}`
                        : `Error: ${errMsg}`,
                    }
                  : m
              )
            );
          } else if (event.type === "done") {
            const activeId =
              typeof event.sandboxId === "string" ? event.sandboxId : sandboxId;
            if (typeof event.previewUrl === "string" && event.previewUrl) {
              setPreviewUrl(event.previewUrl);
              setSandboxState("ready");
            }
            if (Array.isArray(event.history)) {
              setHistory(event.history as GitCheckpoint[]);
            }
            if (event.snapshotSaved) {
              setLastSnapshotSaved(true);
            }
            if (Array.isArray(event.files) && event.files.length > 0) {
              const filePaths = event.files as string[];
              setLiveFiles(filePaths);
              if (activeId) {
                const target = filePaths.includes(selectedFilePath)
                  ? selectedFilePath
                  : filePaths.find((f) => f === "src/app/page.tsx") ||
                    filePaths[0];
                fetchSandboxFile(activeId, target);
              }
            }
            if (
              typeof event.creditsUsed === "number" &&
              event.creditsUsed > 0
            ) {
              const rem =
                typeof event.remainingCredits === "number"
                  ? ` (${event.remainingCredits.toLocaleString()} left)`
                  : "";
              appendLog(
                `Credits used: -${event.creditsUsed} credits${rem}`
              );
            }
            if (event.filesChanged) {
              setIframeKey((k) => k + 1);
              appendLog(
                `Build synced${event.commitHash ? ` (git ${event.commitHash})` : ""}${
                  event.snapshotSaved ? " + Supabase snapshot saved" : ""
                } — preview refreshed.`
              );
              if (activeId) {
                refreshSandboxLogs(activeId);
                setTimeout(() => {
                  void checkRuntimeError(activeId, { silent: true, force: true });
                }, 1500);
              }
            }
          }
        }
      }
    } catch (err) {
      const isAbort = err instanceof Error && err.name === "AbortError";
      const msg = isAbort
        ? "Stopped by user."
        : err instanceof Error
        ? err.message
        : "Error contacting AI.";
      appendLog(isAbort ? "Build stopped by user." : `Error: ${msg}`);
      setMessages((prev) =>
        prev.map((m) =>
          m.id === assistantId
            ? {
                ...m,
                content: m.content ? `${m.content}\n\n${msg}` : msg,
                providerUsed: isAbort ? m.providerUsed : "error",
              }
            : m
        )
      );
    } finally {
      streamAbortRef.current = null;
      setIsStreaming(false);
      setAgentStatus(null);
    }
  }

  async function handleConfirmInterview(skip = false) {
    setInterviewDone(true);
    const summaryLines = skip
      ? "Use sensible full-stack defaults (Next.js App Router, Tailwind CSS, Prisma + SQLite)."
      : questions
          .map((q) => `- ${q.question} -> ${answers[q.id] || q.options[0]}`)
          .join("\n");

    const promptText = `Build a complete, flagship, immediately testable WOW-factor ${appTypePreset.label} inside /home/user/app:
"${initialPrompt}"

Requirements from interview:
${summaryLines}

Must include:
- Clean Prisma SQLite schema (use ONLY // comments, no /* */ block comments) + full CRUD API routes that auto-seed 10–15 rich, domain-authentic sample records across multiple categories/decks on first load.
- Modular interactive client UI components (src/components/...) rendered on src/app/page.tsx where EVERY tab, button, modal/bottom-sheet, search/filter, visual SVG chart/progress ring, and interactive workflow works end-to-end with instant optimistic feedback and toast notifications (ZERO dummy or "coming soon" placeholders).
- Verify cleanly with \`npx tsc --noEmit\`.`;

    const imgs = initialImages.length > 0 ? [...initialImages] : undefined;
    if (imgs) {
      setInitialImages([]);
      try {
        sessionStorage.removeItem(`project-images:${projectId}`);
      } catch {
        // Ignore
      }
    }

    await sendMessageToAgent(promptText, "scaffold", imgs);
  }

  async function handleChatSubmit(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = input.trim();
    if ((!trimmed && attachedImages.length === 0) || isStreaming) return;
    const text =
      trimmed ||
      "Update the UI to closely match the attached reference screenshot.";
    const imgs = attachedImages.length > 0 ? [...attachedImages] : undefined;
    setInput("");
    setAttachedImages([]);
    await sendMessageToAgent(
      text,
      messages.length === 0 ? "scaffold" : "edit",
      imgs
    );
  }

  async function handleAutoFixRuntimeError() {
    if (!runtimeError || isStreaming) return;
    const errSnapshot = runtimeError;
    setRuntimeError(null);
    setDismissedErrorFp(null);
    setShowErrorTrace(false);

    const fixPrompt = `Fix this live runtime/compile error captured from the running Next.js app (HTTP ${errSnapshot.httpStatus}):

Summary: ${errSnapshot.summary}

Server log / stack trace:
\`\`\`
${errSnapshot.details}
\`\`\`

Inspect the affected files, fix the root cause (including Prisma schema/db sync if it is a database error), verify with \`npx tsc --noEmit\`, and confirm the app returns HTTP 200.`;

    await sendMessageToAgent(fixPrompt, "debug");
  }

  const activeRuntimeError =
    runtimeError && runtimeError.fingerprint !== dismissedErrorFp
      ? runtimeError
      : null;

  const viewportWidthClass =
    viewport === "mobile"
      ? "max-w-[390px]"
      : viewport === "tablet"
      ? "max-w-[768px]"
      : "max-w-full";

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-canvas">
      {/* Workspace Top Bar */}
      <header className="relative z-20 flex h-13 shrink-0 items-center justify-between border-b border-border bg-panel px-4 py-2">
        <div className="flex items-center gap-3">
          <Link
            href="/dashboard"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-border bg-surface text-slate-300 hover:text-white"
            title="Back to Projects"
          >
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-sm font-semibold text-white">{projectName}</h1>
              <span className="rounded-full border border-indigo-500/30 bg-accent-soft px-2 py-0.5 text-[10px] font-medium text-indigo-200">
                {appTypePreset.label}
              </span>
            </div>
            <p className="flex items-center gap-1.5 text-[11px] text-slate-400">
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  sandboxState === "ready"
                    ? "bg-emerald-400"
                    : sandboxState === "booting"
                    ? "animate-pulse bg-amber-400"
                    : sandboxState === "error"
                    ? "bg-rose-400"
                    : "bg-slate-500"
                }`}
              />
              {sandboxState === "ready"
                ? "E2B Sandbox Live"
                : sandboxState === "booting"
                ? "Booting E2B Sandbox..."
                : sandboxState === "error"
                ? "Sandbox Error"
                : "Next.js + Tailwind + Prisma"}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {/* Undo + Version History */}
          <div className="relative flex items-center">
            <button
              type="button"
              disabled={!sandboxId || undoLoading || history.length < 2}
              onClick={() => handleUndo()}
              className="inline-flex items-center gap-1.5 rounded-l-lg border border-border bg-surface px-2.5 py-1.5 text-xs text-slate-300 transition hover:text-white disabled:opacity-50"
              title="Undo last AI or manual edit"
            >
              {undoLoading ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <RotateCcw className="h-3.5 w-3.5" />
              )}
              <span className="hidden sm:inline">Undo</span>
            </button>
            <button
              type="button"
              disabled={!sandboxId || history.length === 0}
              onClick={() => {
                setShowShipMenu(false);
                setShowDeployMenu(false);
                setShowDeleteMenu(false);
                setShowHistoryMenu((v) => !v);
              }}
              className="inline-flex items-center rounded-r-lg border border-l-0 border-border bg-surface px-2 py-1.5 text-xs text-slate-300 transition hover:text-white disabled:opacity-50"
              title="View Git version checkpoints"
            >
              <History className="h-3.5 w-3.5" />
            </button>

            {showHistoryMenu && (
              <div className="absolute right-0 top-10 z-50 w-72 rounded-xl border border-border bg-panel p-2 shadow-2xl">
                <div className="flex items-center justify-between px-2 py-1 text-[11px] font-semibold text-slate-300">
                  <span>Git Checkpoints ({history.length})</span>
                  <button
                    type="button"
                    onClick={() => setShowHistoryMenu(false)}
                    className="text-slate-500 hover:text-white"
                  >
                    ✕
                  </button>
                </div>
                <div className="mt-1 max-h-60 space-y-1 overflow-y-auto">
                  {history.map((item, idx) => (
                    <button
                      key={item.hash}
                      type="button"
                      disabled={idx === 0 || undoLoading}
                      onClick={() => handleUndo(item.hash)}
                      className={`flex w-full items-start justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-xs transition ${
                        idx === 0
                          ? "bg-accent-soft text-indigo-200"
                          : "text-slate-300 hover:bg-surface hover:text-white"
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-medium">{item.message}</p>
                        <p className="text-[10px] text-slate-500">
                          {item.hash} • {item.relativeTime}
                        </p>
                      </div>
                      <span className="shrink-0 text-[10px] text-indigo-400">
                        {idx === 0 ? "Current" : "Restore"}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Unified Export, Secrets & App Tools Menu */}
          <div className="relative" ref={shipMenuRef}>
            <button
              type="button"
              onClick={() => {
                setShowHistoryMenu(false);
                setShowDeployMenu(false);
                setShowDeleteMenu(false);
                setShowShipMenu((v) => !v);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface px-2.5 py-1.5 text-xs font-medium text-slate-200 transition hover:border-slate-500 hover:text-white"
              title="Snapshots, Secrets, ZIP, GitHub, Expo Mobile & App Settings"
            >
              {exportingZip || snapshotSaving ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-400" />
              ) : (
                <Package className="h-3.5 w-3.5 text-indigo-400" />
              )}
              <span>Export &amp; Ship</span>
              {envVarCount > 0 && (
                <span className="rounded-full bg-indigo-500/25 px-1.5 py-0.5 text-[10px] font-semibold leading-none text-indigo-200">
                  {envVarCount}
                </span>
              )}
              <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
            </button>

            {showShipMenu && (
              <div className="absolute right-0 top-10 z-50 w-72 rounded-xl border border-border bg-panel p-1.5 shadow-2xl">
                <p className="px-2.5 pb-1 pt-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                  Workspace &amp; Config
                </p>

                <button
                  type="button"
                  disabled={!sandboxId || snapshotSaving}
                  onClick={() => {
                    setShowShipMenu(false);
                    void handleManualSnapshot();
                  }}
                  className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs text-slate-200 transition hover:bg-surface disabled:opacity-50"
                >
                  <span className="flex items-center gap-2">
                    <Cloud
                      className={`h-3.5 w-3.5 ${
                        lastSnapshotSaved ? "text-emerald-400" : "text-slate-400"
                      }`}
                    />
                    <span>
                      <span className="block font-medium">
                        {lastSnapshotSaved ? "Snapshot Saved" : "Save Cloud Snapshot"}
                      </span>
                      <span className="block text-[10px] text-slate-400">
                        Back up code, SQLite DB &amp; Git history
                      </span>
                    </span>
                  </span>
                  {lastSnapshotSaved && (
                    <Check className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setShowShipMenu(false);
                    setShowEnvModal(true);
                  }}
                  className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs text-slate-200 transition hover:bg-surface"
                >
                  <span className="flex items-center gap-2">
                    <KeyRound className="h-3.5 w-3.5 text-amber-400" />
                    <span>
                      <span className="block font-medium">Secrets &amp; API Keys</span>
                      <span className="block text-[10px] text-slate-400">
                        Synced to sandbox .env &amp; Vercel
                      </span>
                    </span>
                  </span>
                  {envVarCount > 0 && (
                    <span className="rounded-full bg-indigo-500/25 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-200">
                      {envVarCount}
                    </span>
                  )}
                </button>

                <div className="my-1.5 border-t border-border/70" />
                <p className="px-2.5 pb-1 pt-0.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                  Export Code &amp; Mobile
                </p>

                <button
                  type="button"
                  disabled={!sandboxId || exportingZip}
                  onClick={() => {
                    setShowShipMenu(false);
                    if (!canExportCode) {
                      setProGateFeature("Export Source Code (ZIP)");
                      return;
                    }
                    void handleExportZip();
                  }}
                  className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs text-slate-200 transition hover:bg-surface disabled:opacity-50"
                >
                  <span className="flex items-center gap-2">
                    {!canExportCode ? (
                      <Lock className="h-3.5 w-3.5 text-amber-400" />
                    ) : (
                      <Download className="h-3.5 w-3.5 text-indigo-400" />
                    )}
                    <span>
                      <span className="block font-medium">Download Source ZIP</span>
                      <span className="block text-[10px] text-slate-400">
                        Full Next.js + Prisma codebase
                      </span>
                    </span>
                  </span>
                  {!canExportCode && (
                    <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[9px] font-semibold uppercase text-amber-300">
                      PRO
                    </span>
                  )}
                </button>

                <button
                  type="button"
                  disabled={!sandboxId}
                  onClick={() => {
                    setShowShipMenu(false);
                    if (!canExportCode) {
                      setProGateFeature("1-Click Push to GitHub");
                      return;
                    }
                    setShowGitHubModal(true);
                  }}
                  className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs text-slate-200 transition hover:bg-surface disabled:opacity-50"
                >
                  <span className="flex items-center gap-2">
                    {!canExportCode ? (
                      <Lock className="h-3.5 w-3.5 text-amber-400" />
                    ) : (
                      <GitBranch className="h-3.5 w-3.5 text-sky-400" />
                    )}
                    <span>
                      <span className="block font-medium">Push to GitHub</span>
                      <span className="block text-[10px] text-slate-400">
                        Create or sync a GitHub repo
                      </span>
                    </span>
                  </span>
                  {!canExportCode && (
                    <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[9px] font-semibold uppercase text-amber-300">
                      PRO
                    </span>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setShowShipMenu(false);
                    if (!canExportCode) {
                      setProGateFeature("Expo Play Store & iOS App Store Export");
                      return;
                    }
                    setShowExpoModal(true);
                  }}
                  className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs text-slate-200 transition hover:bg-surface"
                >
                  <span className="flex items-center gap-2">
                    {!canExportCode ? (
                      <Lock className="h-3.5 w-3.5 text-amber-400" />
                    ) : (
                      <Smartphone className="h-3.5 w-3.5 text-emerald-400" />
                    )}
                    <span>
                      <span className="block font-medium">Expo Play Store &amp; iOS</span>
                      <span className="block text-[10px] text-slate-400">
                        EAS Build package for mobile stores
                      </span>
                    </span>
                  </span>
                  {!canExportCode && (
                    <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[9px] font-semibold uppercase text-amber-300">
                      PRO
                    </span>
                  )}
                </button>

                <div className="my-1.5 border-t border-border/70" />

                <button
                  type="button"
                  onClick={() => {
                    setShowShipMenu(false);
                    setShowDeleteMenu(true);
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs text-rose-300 transition hover:bg-rose-500/10 hover:text-rose-200"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Delete App...</span>
                </button>
              </div>
            )}

            {showDeleteMenu && (
              <div className="absolute right-0 top-10 z-50 w-72 rounded-xl border border-rose-500/30 bg-panel p-3.5 shadow-2xl">
                <p className="text-xs font-semibold text-white">
                  Delete &ldquo;{projectName}&rdquo;?
                </p>
                <p className="mt-1 text-[11px] leading-relaxed text-slate-400">
                  Permanently removes this app, stops its E2B sandbox, deletes
                  its cloud snapshot, and unpublishes its Vercel deployment
                  (without affecting your other apps).
                </p>
                <div className="mt-3 flex items-center justify-end gap-2">
                  <button
                    type="button"
                    disabled={deletingProject}
                    onClick={() => setShowDeleteMenu(false)}
                    className="rounded-lg border border-border bg-surface px-3 py-1.5 text-xs text-slate-300 hover:text-white disabled:opacity-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={deletingProject}
                    onClick={handleDeleteProject}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-500 disabled:opacity-50"
                  >
                    {deletingProject ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Trash2 className="h-3.5 w-3.5" />
                    )}
                    {deletingProject ? "Deleting..." : "Delete App"}
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Phase 4: 1-Vercel-Project-per-User Deploy */}
          <div className="relative">
            <button
              type="button"
              disabled={!sandboxId}
              onClick={() => {
                setShowHistoryMenu(false);
                setShowShipMenu(false);
                setShowDeleteMenu(false);
                setShowDeployMenu((v) => !v);
              }}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold text-white transition disabled:opacity-50 ${
                deployReadyState === "READY"
                  ? "bg-emerald-600 hover:bg-emerald-500"
                  : "bg-accent hover:bg-accent-hover"
              }`}
            >
              {deploying ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : deployReadyState === "READY" ? (
                <Globe className="h-3.5 w-3.5" />
              ) : (
                <Rocket className="h-3.5 w-3.5" />
              )}
              {deploying
                ? deployReadyState || "Deploying..."
                : deployReadyState === "READY"
                ? "Deployed"
                : "Deploy to Vercel"}
            </button>

            {showDeployMenu && (
              <div className="absolute right-0 top-10 z-50 w-80 rounded-xl border border-border bg-panel p-3.5 shadow-2xl">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-white">
                    Vercel Deployment
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowDeployMenu(false)}
                    className="text-xs text-slate-500 hover:text-white"
                  >
                    ✕
                  </button>
                </div>

                <p className="mt-1 text-[11px] leading-relaxed text-slate-400">
                  Deploys as an independent app under your single user project
                  {vercelProjectName ? (
                    <>
                      :{" "}
                      <code className="rounded bg-surface px-1 py-0.5 text-indigo-300">
                        {vercelProjectName}
                      </code>
                    </>
                  ) : (
                    " (1 Vercel Project per User ID)."
                  )}
                </p>

                {deployUrl && (
                  <div className="mt-3 rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-2.5 text-xs">
                    <div className="flex items-center justify-between text-[10px] uppercase tracking-wide text-emerald-300">
                      <span>Status: {deployReadyState || "READY"}</span>
                      {deployInspectorUrl && (
                        <a
                          href={deployInspectorUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="underline hover:text-white"
                        >
                          Build Logs
                        </a>
                      )}
                    </div>
                    <a
                      href={deployUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="mt-1.5 flex items-center justify-between gap-2 font-mono text-[11px] text-white hover:text-emerald-200"
                    >
                      <span className="truncate">{deployUrl}</span>
                      <ExternalLink className="h-3.5 w-3.5 shrink-0" />
                    </a>
                  </div>
                )}

                <div className="mt-3">
                  <label className="mb-1 block text-[10px] font-medium uppercase tracking-wide text-slate-400">
                    Production Postgres URL (optional)
                  </label>
                  <input
                    type="password"
                    value={prodDatabaseUrl}
                    onChange={(e) => setProdDatabaseUrl(e.target.value)}
                    placeholder="postgresql://user:pass@host/db"
                    className="w-full rounded-lg border border-border bg-surface px-2.5 py-1.5 font-mono text-[11px] text-slate-200 placeholder:text-slate-500 focus:border-accent focus:outline-none"
                  />
                  <p className="mt-1 text-[10px] text-slate-500">
                    Paste a Neon/Supabase Postgres URI to auto-switch Prisma from
                    SQLite to persistent PostgreSQL on deploy.
                  </p>
                </div>

                {deployError && (
                  <div className="mt-3 rounded-lg border border-rose-500/30 bg-rose-500/10 p-2.5 text-[11px] text-rose-300">
                    {deployError}
                  </div>
                )}

                <div className="mt-3 flex items-center gap-2">
                  <button
                    type="button"
                    disabled={deploying || !sandboxId}
                    onClick={handleDeployToVercel}
                    className="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-accent py-2 text-xs font-semibold text-white transition hover:bg-accent-hover disabled:opacity-50"
                  >
                    {deploying ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        {deployReadyState || "Deploying..."}
                      </>
                    ) : (
                      <>
                        <Rocket className="h-3.5 w-3.5" />
                        {deployUrl ? "Redeploy App" : "Deploy Now"}
                      </>
                    )}
                  </button>

                  {deploymentId && (
                    <button
                      type="button"
                      disabled={unpublishing || deploying}
                      onClick={handleUnpublishDeployment}
                      className="inline-flex items-center gap-1 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-2 text-xs text-rose-300 hover:bg-rose-500/20 disabled:opacity-50"
                      title="Delete only this app deployment"
                    >
                      {unpublishing ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Trash2 className="h-3.5 w-3.5" />
                      )}
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Guided Step-by-Step Progress & Next Step Bar */}
      <GuidedNextStepBar
        interviewDone={interviewDone}
        hasMessages={messages.length > 0}
        isStreaming={isStreaming}
        sandboxReady={sandboxState === "ready"}
        hasRuntimeError={Boolean(activeRuntimeError)}
        deployUrl={deployReadyState === "READY" ? deployUrl : null}
        deploying={deploying}
        onStartBuilding={() => {
          setInterviewDone(true);
          void sendMessageToAgent(
            `Build the complete full-stack Next.js + Tailwind + Prisma app now: "${initialPrompt}"`,
            "scaffold"
          );
        }}
        onFixError={() => void handleAutoFixRuntimeError()}
        onOpenSecrets={() => setShowEnvModal(true)}
        onOpenDeploy={() => setShowDeployMenu(true)}
        onOpenGitHub={() => {
          if (!canExportCode) {
            setProGateFeature("1-Click Push to GitHub");
            return;
          }
          setShowGitHubModal(true);
        }}
        onOpenExpo={() => {
          if (!canExportCode) {
            setProGateFeature("Expo Play Store & iOS App Store Export");
            return;
          }
          setShowExpoModal(true);
        }}
        onFocusChat={() => chatInputRef.current?.focus()}
      />

      {/* Split-Pane Main Body */}
      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        {/* LEFT PANE: Chat & Clarifying Interview */}
        <section className="flex h-1/2 w-full flex-col border-b border-border bg-panel/60 lg:h-full lg:w-[440px] lg:shrink-0 lg:border-b-0 lg:border-r">
          <div ref={chatScrollRef} className="flex-1 space-y-4 overflow-y-auto p-4">
            {/* Initial Prompt Card */}
            {initialPrompt && (
              <div className="rounded-xl border border-indigo-500/25 bg-accent-soft p-3 text-xs text-indigo-100">
                <div className="mb-1 flex items-center gap-1.5 font-semibold text-indigo-300">
                  <Sparkles className="h-3.5 w-3.5" />
                  Initial Prompt
                </div>
                <p className="leading-relaxed">{initialPrompt}</p>
                {initialImages.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-2">
                    {initialImages.map((src, i) => (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        key={i}
                        src={src}
                        alt={`Design reference ${i + 1}`}
                        className="h-14 w-20 rounded-md border border-indigo-400/40 object-cover"
                      />
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Clarifying Interview Card */}
            {!interviewDone && (
              <div className="rounded-xl border border-border bg-surface p-4">
                <div className="flex items-center justify-between">
                  <h2 className="text-xs font-semibold uppercase tracking-wide text-indigo-300">
                    Quick Clarifying Interview
                  </h2>
                  {interviewLoading && (
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-400" />
                  )}
                </div>

                {interviewLoading ? (
                  <p className="mt-2 text-xs text-slate-400">
                    Analyzing your prompt to ask 3 quick architecture questions...
                  </p>
                ) : (
                  <div className="mt-3 space-y-4">
                    {questions.map((q) => (
                      <div key={q.id}>
                        <p className="text-xs font-medium text-slate-200">
                          {q.question}
                        </p>
                        <div className="mt-2 flex flex-col gap-1.5">
                          {q.options.map((option) => {
                            const selected = answers[q.id] === option;
                            return (
                              <button
                                key={option}
                                type="button"
                                onClick={() =>
                                  setAnswers((prev) => ({
                                    ...prev,
                                    [q.id]: option,
                                  }))
                                }
                                className={`flex items-center justify-between rounded-lg border px-2.5 py-2 text-left text-xs transition ${
                                  selected
                                    ? "border-accent bg-accent-soft text-white"
                                    : "border-border bg-panel text-slate-300 hover:border-slate-500"
                                }`}
                              >
                                <span>{option}</span>
                                {selected && (
                                  <Check className="h-3.5 w-3.5 shrink-0 text-indigo-400" />
                                )}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    ))}

                    <div className="flex items-center gap-2 pt-2">
                      <button
                        type="button"
                        onClick={() => handleConfirmInterview(false)}
                        className="flex-1 rounded-lg bg-accent py-2 text-xs font-semibold text-white hover:bg-accent-hover"
                      >
                        Start Building
                      </button>
                      <button
                        type="button"
                        onClick={() => handleConfirmInterview(true)}
                        className="rounded-lg border border-border bg-panel px-3 py-2 text-xs text-slate-300 hover:text-white"
                      >
                        Skip
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Fallback Build Trigger if interview was skipped/closed before building */}
            {interviewDone &&
              messages.length === 0 &&
              initialPrompt &&
              !isStreaming && (
                <div className="rounded-xl border border-indigo-500/30 bg-surface p-4">
                  <p className="text-xs text-slate-300">
                    Your sandbox is ready! Click below to let the AI generate
                    your full-stack Next.js + Prisma app now.
                  </p>
                  <button
                    type="button"
                    onClick={() => handleConfirmInterview(true)}
                    className="mt-3 flex w-full items-center justify-center gap-2 rounded-lg bg-accent py-2 text-xs font-semibold text-white hover:bg-accent-hover"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    Start Building App Now
                  </button>
                </div>
              )}

            {/* Chat Messages */}
            {messages.map((msg, msgIdx) => {
              const isActivelyStreamingThisMsg =
                isStreaming &&
                msg.role === "assistant" &&
                msgIdx === messages.length - 1;

              return (
                <div
                  key={msg.id}
                  className={`rounded-xl p-3 text-xs leading-relaxed ${
                    msg.role === "user"
                      ? "ml-6 border border-indigo-500/30 bg-indigo-500/15 text-slate-100"
                      : "border border-border bg-surface text-slate-200"
                  }`}
                >
                  <div className="mb-1.5 flex items-center justify-between text-[10px] uppercase tracking-wide text-slate-400">
                    <span>{msg.role === "user" ? "You" : "AppForge Agent"}</span>
                    {msg.role === "assistant" && (
                      <span className="rounded bg-panel px-1.5 py-0.5 font-mono text-[10px] normal-case text-indigo-300">
                        Auto (RouteLLM)
                      </span>
                    )}
                  </div>

                  {/* Live Agent Tool Steps */}
                  {msg.toolSteps && msg.toolSteps.length > 0 && (
                    <div className="mb-2.5 space-y-1 rounded-lg border border-border/80 bg-panel/80 p-2">
                      {msg.toolSteps.map((step) => (
                        <div
                          key={step.id}
                          className="flex items-start gap-2 font-mono text-[11px]"
                        >
                          {step.status === "running" && isActivelyStreamingThisMsg ? (
                            <Loader2 className="mt-0.5 h-3 w-3 shrink-0 animate-spin text-indigo-400" />
                          ) : step.status === "done" ? (
                            <CheckCircle2 className="mt-0.5 h-3 w-3 shrink-0 text-emerald-400" />
                          ) : (
                            <AlertCircle className="mt-0.5 h-3 w-3 shrink-0 text-rose-400" />
                          )}
                          <div className="min-w-0 flex-1">
                            <span
                              className={
                                step.status === "error"
                                  ? "text-rose-300"
                                  : "text-slate-300"
                              }
                            >
                              {step.label}
                            </span>
                            {step.detail && (
                              <p className="mt-0.5 truncate text-[10px] text-rose-400/90">
                                {step.detail}
                              </p>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="whitespace-pre-wrap break-words">
                    {msg.images && msg.images.length > 0 && (
                      <div className="mb-2 flex flex-wrap gap-2">
                        {msg.images.map((src, idx) => (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            key={idx}
                            src={src}
                            alt={`Attached screenshot ${idx + 1}`}
                            className="h-16 w-24 rounded-lg border border-indigo-400/40 object-cover"
                          />
                        ))}
                      </div>
                    )}
                    {msg.content ? (
                      msg.content
                    ) : isActivelyStreamingThisMsg ? (
                      <span className="inline-flex items-center gap-1.5 text-slate-400">
                        <Loader2 className="h-3 w-3 animate-spin" />
                        {agentStatus || "Working inside E2B sandbox..."}
                      </span>
                    ) : (
                      <div className="flex items-center justify-between gap-2 text-amber-300">
                        <span>
                          Previous turn ended before completing (e.g. quota or
                          restart).
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            sendMessageToAgent(
                              `Please build the full-stack app now: "${initialPrompt}"`,
                              "scaffold"
                            )
                          }
                          className="shrink-0 rounded-md bg-accent px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-accent-hover"
                        >
                          Retry Build
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
            {interviewDone &&
              !isStreaming &&
              messages.length > 0 &&
              messages[messages.length - 1]?.role === "assistant" && (
                <div className="rounded-xl border border-indigo-500/25 bg-indigo-500/5 p-3 text-xs">
                  <p className="font-semibold text-indigo-200">
                    What to do next:
                  </p>
                  <p className="mt-1 text-[11px] leading-relaxed text-slate-300">
                    {activeRuntimeError
                      ? "1) Click Fix Error Automatically above to resolve the runtime issue, then test your preview."
                      : !deployUrl
                        ? "1) Test your live preview on the right. 2) Ask chat below for any design/feature tweaks or add API keys in Secrets. 3) When happy, click Deploy Live to publish a permanent URL."
                        : "Your app is live! Open your deployed link, scan the QR code to preview on your phone, push your code to GitHub, or click Expo iOS/Android to package for Play Store & App Store."}
                  </p>
                  <div className="mt-2.5 flex flex-wrap gap-1.5">
                    {!deployUrl ? (
                      <>
                        <button
                          type="button"
                          onClick={() => setShowDeployMenu(true)}
                          className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-500"
                        >
                          <Rocket className="h-3 w-3" />
                          Deploy Live
                        </button>
                        <button
                          type="button"
                          onClick={() => setShowEnvModal(true)}
                          className="inline-flex items-center gap-1 rounded-lg border border-border bg-surface px-2.5 py-1 text-[11px] text-slate-200 hover:border-slate-500"
                        >
                          <KeyRound className="h-3 w-3 text-amber-400" />
                          Add Secrets
                        </button>
                      </>
                    ) : (
                      <>
                        <a
                          href={deployUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-500"
                        >
                          Open Live App
                          <ExternalLink className="h-3 w-3" />
                        </a>
                        <button
                          type="button"
                          onClick={() => {
                            if (!canExportCode) {
                              setProGateFeature(
                                "Expo Play Store & iOS App Store Export"
                              );
                              return;
                            }
                            setShowExpoModal(true);
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1 text-[11px] font-semibold text-emerald-200 hover:bg-emerald-500/25"
                        >
                          <Smartphone className="h-3 w-3" />
                          Expo iOS/Android
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (!canExportCode) {
                              setProGateFeature("1-Click Push to GitHub");
                              return;
                            }
                            setShowGitHubModal(true);
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-border bg-surface px-2.5 py-1 text-[11px] text-slate-200 hover:border-slate-500"
                        >
                          <GitBranch className="h-3 w-3 text-sky-400" />
                          Push GitHub
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() => chatInputRef.current?.focus()}
                      className="rounded-lg border border-border bg-surface px-2.5 py-1 text-[11px] text-slate-300 hover:text-white"
                    >
                      Request a Tweak
                    </button>
                  </div>
                </div>
              )}
            <div ref={chatEndRef} />
          </div>

          {/* Out of Credits Banner */}
          {outOfCredits && (
            <div className="flex items-center justify-between gap-2 border-t border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200">
              <span>You&apos;ve used all build credits.</span>
              <Link
                href="/billing"
                className="shrink-0 rounded-md bg-accent px-2.5 py-1 font-semibold text-white hover:bg-accent-hover"
              >
                Upgrade to Pro
              </Link>
            </div>
          )}

          {/* Live Status Bar */}
          {agentStatus && (
            <div className="flex items-center gap-2 border-t border-border/60 bg-surface/80 px-3 py-1.5 text-[11px] text-indigo-300">
              <Wrench className="h-3 w-3 shrink-0 animate-pulse" />
              <span className="truncate">{agentStatus}</span>
            </div>
          )}

          {/* 1-Click Quick Actions (Continue / Finish / Fix) */}
          {interviewDone && !isStreaming && (
            <div className="flex flex-wrap items-center gap-1.5 border-t border-border/60 bg-panel/80 px-3 py-2">
              <button
                type="button"
                onClick={() =>
                  sendMessageToAgent(
                    messages.length === 0
                      ? `Build the complete full-stack Next.js + Tailwind + Prisma app now: "${initialPrompt}"`
                      : `Continue building and finish any remaining API routes, components, and src/app/page.tsx so the complete working app renders on "/".`,
                    "scaffold"
                  )
                }
                className="inline-flex items-center gap-1 rounded-lg bg-accent px-2.5 py-1 text-[11px] font-semibold text-white transition hover:bg-accent-hover"
              >
                <Sparkles className="h-3 w-3" />
                {messages.length === 0 ? "Start Building" : "Continue / Finish Build"}
              </button>
              <button
                type="button"
                onClick={() =>
                  sendMessageToAgent(
                    `Check all routes, Prisma queries, and src/app/page.tsx for any runtime or UI issues, fix them, and ensure the app loads cleanly with sample data.`,
                    "debug"
                  )
                }
                className="rounded-lg border border-border bg-surface px-2.5 py-1 text-[11px] text-slate-300 transition hover:border-slate-500 hover:text-white"
              >
                Fix Errors
              </button>
              <button
                type="button"
                onClick={() =>
                  sendMessageToAgent(
                    `Upgrade this app to a flagship WOW-factor interactive MVP: replace any thin or placeholder sections with rich working workflows, animated SVG progress rings/charts, smooth create/edit modals or bottom sheets, 10+ realistic auto-seeded sample records, tactile micro-interactions, and toast notifications wired to Prisma SQLite.`,
                    "scaffold"
                  )
                }
                className="rounded-lg border border-indigo-500/40 bg-indigo-500/10 px-2.5 py-1 text-[11px] font-medium text-indigo-200 transition hover:bg-indigo-500/20 hover:text-white"
              >
                Upgrade to WOW UI
              </button>
            </div>
          )}

          {/* Contextual 1-Click Follow-Up Feature Chips */}
          {interviewDone && !isStreaming && messages.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 border-t border-border/40 bg-canvas/50 px-3 py-1.5">
              <span className="text-[10px] font-medium text-slate-500">
                Quick add:
              </span>
              {(
                FOLLOW_UP_CHIPS_BY_TYPE[initialAppType] ??
                FOLLOW_UP_CHIPS_BY_TYPE["web-app"]
              ).map((chip) => (
                <button
                  key={chip.label}
                  type="button"
                  onClick={() => sendMessageToAgent(chip.prompt, "edit")}
                  className="rounded-full border border-border/80 bg-surface/80 px-2.5 py-0.5 text-[10px] font-medium text-slate-300 transition hover:border-indigo-500/50 hover:bg-indigo-500/10 hover:text-indigo-200"
                >
                  {chip.label}
                </button>
              ))}
            </div>
          )}

          {/* Chat Composer */}
          <form
            onSubmit={handleChatSubmit}
            className="border-t border-border bg-panel p-3"
          >
            {attachedImages.length > 0 && (
              <div className="mb-2 flex flex-wrap items-center gap-2">
                {attachedImages.map((imgUrl, idx) => (
                  <div
                    key={idx}
                    className="relative h-12 w-18 overflow-hidden rounded-lg border border-indigo-500/40 bg-canvas"
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={imgUrl}
                      alt={`Chat screenshot ${idx + 1}`}
                      className="h-full w-full object-cover"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setAttachedImages((prev) =>
                          prev.filter((_, i) => i !== idx)
                        )
                      }
                      className="absolute right-0.5 top-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-black/80 text-white hover:bg-rose-600"
                    >
                      <X className="h-2.5 w-2.5" />
                    </button>
                  </div>
                ))}
                <span className="text-[10px] text-indigo-300">
                  Vision active
                </span>
              </div>
            )}

            <input
              ref={chatFileInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              multiple
              className="hidden"
              onChange={(e) => {
                if (e.target.files?.length) {
                  addChatImageFiles(e.target.files);
                  e.target.value = "";
                }
              }}
            />

            {activeRuntimeError && !isStreaming && (
              <div className="mb-2 flex items-center justify-between gap-2 rounded-xl border border-rose-500/40 bg-rose-500/10 px-2.5 py-2 text-[11px] text-rose-200">
                <div className="flex min-w-0 items-center gap-1.5">
                  <Bug className="h-3.5 w-3.5 shrink-0 text-rose-400" />
                  <span className="truncate font-medium">
                    {activeRuntimeError.summary}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={handleAutoFixRuntimeError}
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-rose-600 px-2.5 py-1 text-[11px] font-semibold text-white transition hover:bg-rose-500"
                >
                  <Wrench className="h-3 w-3" />
                  Fix Error
                </button>
              </div>
            )}

            <div className="mb-2 flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => chatFileInputRef.current?.click()}
                  className="inline-flex items-center gap-1 rounded-md border border-border bg-surface px-2 py-1 text-[11px] text-slate-300 transition hover:border-indigo-500/60 hover:text-white"
                  title="Attach UI screenshot (or Ctrl+V paste)"
                >
                  <ImagePlus className="h-3 w-3 text-indigo-400" />
                  <span>Image</span>
                </button>
                <span className="inline-flex items-center gap-1 rounded-md border border-border bg-surface px-2 py-1 text-[11px] font-medium text-slate-200">
                  <Cpu className="h-3 w-3 text-indigo-400" />
                  Auto (RouteLLM)
                </span>
              </div>
              <span className="text-[10px] text-slate-500">
                Vision + Auto-Verify
              </span>
            </div>

            <div className="flex items-end gap-2">
              <textarea
                ref={chatInputRef}
                rows={2}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onPaste={(e) => {
                  const items = e.clipboardData?.items;
                  if (!items) return;
                  const imageFiles: File[] = [];
                  for (const item of Array.from(items)) {
                    if (item.type.startsWith("image/")) {
                      const file = item.getAsFile();
                      if (file) imageFiles.push(file);
                    }
                  }
                  if (imageFiles.length > 0) {
                    e.preventDefault();
                    addChatImageFiles(imageFiles);
                  }
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    handleChatSubmit(e);
                  }
                }}
                placeholder="Ask to add a feature, tweak UI, or paste a screenshot..."
                className="flex-1 resize-none rounded-xl border border-border bg-surface px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-accent focus:outline-none"
              />
              {isStreaming ? (
                <button
                  type="button"
                  onClick={() => streamAbortRef.current?.abort()}
                  className="inline-flex h-9 shrink-0 items-center justify-center rounded-xl border border-rose-500/40 bg-rose-500/15 px-3 text-xs font-semibold text-rose-300 transition hover:bg-rose-500/25"
                  title="Stop generation"
                >
                  Stop
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={!input.trim() && attachedImages.length === 0}
                  className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-accent text-white transition hover:bg-accent-hover disabled:opacity-50"
                  title="Send prompt"
                >
                  <Send className="h-4 w-4" />
                </button>
              )}
            </div>
          </form>
        </section>

        {/* RIGHT PANE: Live Preview / Editable Code Explorer / Terminal Logs */}
        <section className="flex min-h-0 flex-1 flex-col bg-canvas">
          {/* Right Pane Toolbar */}
          <div className="flex h-11 shrink-0 items-center justify-between border-b border-border bg-panel/60 px-3">
            <div className="flex items-center gap-1">
              {(
                [
                  { id: "preview", label: "Live Preview", icon: Eye },
                  { id: "code", label: "Code Editor", icon: Code2 },
                  { id: "db", label: "Database", icon: Database },
                  { id: "logs", label: "Logs", icon: Terminal },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setActiveTab(tab.id);
                    if (tab.id === "logs" && sandboxId) {
                      refreshSandboxLogs(sandboxId);
                    }
                    if (tab.id === "db" && sandboxId) {
                      refreshSandboxDb(sandboxId);
                    }
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                    activeTab === tab.id
                      ? "bg-surface text-white"
                      : "text-slate-400 hover:text-slate-200"
                  }`}
                >
                  <tab.icon className="h-3.5 w-3.5" />
                  {tab.label}
                  {tab.id === "code" && isFileDirty && (
                    <span className="h-1.5 w-1.5 rounded-full bg-amber-400" />
                  )}
                </button>
              ))}
            </div>

            {activeTab === "preview" && (
              <div className="flex items-center gap-1">
                {sandboxId && (
                  <>
                    <button
                      type="button"
                      onClick={() => setIframeKey((k) => k + 1)}
                      className="rounded-md p-1.5 text-slate-400 transition hover:bg-surface hover:text-white"
                      title="Reload preview"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={handleRestartServer}
                      disabled={restartingServer}
                      className="rounded-md p-1.5 text-slate-400 transition hover:bg-surface hover:text-white disabled:opacity-50"
                      title="Restart Next.js dev server inside E2B"
                    >
                      <Server
                        className={`h-3.5 w-3.5 ${
                          restartingServer ? "animate-pulse text-amber-300" : ""
                        }`}
                      />
                    </button>
                  </>
                )}

                <div className="mx-1 h-4 w-px bg-border" />

                <QrPreviewPopover
                  previewUrl={previewUrl}
                  deployUrl={deployUrl}
                  highlight={
                    initialAppType === "mobile-app" || viewport === "mobile"
                  }
                />

                <div className="mx-1 h-4 w-px bg-border" />

                {(
                  [
                    { id: "desktop", icon: Monitor },
                    { id: "tablet", icon: Tablet },
                    { id: "mobile", icon: Smartphone },
                  ] as const
                ).map((vp) => (
                  <button
                    key={vp.id}
                    type="button"
                    onClick={() => setViewport(vp.id)}
                    className={`rounded-md p-1.5 transition ${
                      viewport === vp.id
                        ? "bg-surface text-indigo-300"
                        : "text-slate-500 hover:text-slate-300"
                    }`}
                    title={`${vp.id} viewport`}
                  >
                    <vp.icon className="h-3.5 w-3.5" />
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Right Pane Content */}
          <div className="min-h-0 flex-1 overflow-auto p-4">
            {activeTab === "preview" && (
              <div
                className={`mx-auto flex h-full w-full flex-col overflow-hidden rounded-xl border border-border bg-panel transition-all ${viewportWidthClass}`}
              >
                {/* Browser Address Bar */}
                <div className="flex items-center justify-between gap-2 border-b border-border bg-surface px-3 py-2 text-[11px] text-slate-400">
                  <span className="truncate font-mono text-slate-300">
                    {previewUrl || "Provisioning E2B sandbox preview URL..."}
                  </span>
                  <div className="flex shrink-0 items-center gap-2.5">
                    {sandboxId && sandboxState === "ready" && (
                      <button
                        type="button"
                        disabled={checkingErrors}
                        onClick={() =>
                          void checkRuntimeError(sandboxId, {
                            silent: false,
                            force: true,
                          })
                        }
                        className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] transition disabled:opacity-50 ${
                          activeRuntimeError
                            ? "border-rose-500/40 bg-rose-500/15 text-rose-200 hover:bg-rose-500/25"
                            : "border-border bg-panel text-slate-300 hover:border-slate-500 hover:text-white"
                        }`}
                        title="Check Next.js server logs and HTTP status for runtime errors"
                      >
                        {checkingErrors ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : (
                          <Bug className="h-3 w-3" />
                        )}
                        <span>
                          {activeRuntimeError ? "Error Found" : "Scan Errors"}
                        </span>
                      </button>
                    )}
                    {previewUrl ? (
                      <a
                        href={previewUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex shrink-0 items-center gap-1 text-emerald-400 hover:text-emerald-300"
                      >
                        Open Live
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    ) : (
                      <span className="text-amber-300">
                        {sandboxState === "booting"
                          ? "Booting..."
                          : e2bEnabled
                          ? "Standby"
                          : "E2B key missing"}
                      </span>
                    )}
                  </div>
                </div>

                {/* Auto-Captured Runtime Error Banner */}
                {activeRuntimeError && (
                  <div className="border-b border-rose-500/40 bg-rose-950/70 px-3.5 py-2.5 text-xs text-rose-100">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex min-w-0 flex-1 items-center gap-2">
                        <span className="shrink-0 rounded bg-rose-500/25 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-rose-200">
                          {activeRuntimeError.source === "client"
                            ? activeRuntimeError.httpStatus >= 500
                              ? `API ${activeRuntimeError.httpStatus}`
                              : "CLIENT ERROR"
                            : activeRuntimeError.httpStatus === 0
                              ? "SERVER DOWN"
                              : `HTTP ${activeRuntimeError.httpStatus}`}
                        </span>
                        <span className="truncate font-medium text-rose-100">
                          {activeRuntimeError.summary}
                        </span>
                      </div>

                      <div className="flex shrink-0 items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setShowErrorTrace((v) => !v)}
                          className="rounded-md border border-rose-400/30 bg-rose-900/40 px-2 py-1 text-[11px] text-rose-200 transition hover:bg-rose-900/70"
                        >
                          {showErrorTrace ? "Hide Trace" : "View Trace"}
                        </button>
                        <button
                          type="button"
                          disabled={isStreaming}
                          onClick={handleAutoFixRuntimeError}
                          className="inline-flex items-center gap-1 rounded-md bg-rose-600 px-2.5 py-1 text-[11px] font-semibold text-white transition hover:bg-rose-500 disabled:opacity-50"
                        >
                          <Wrench className="h-3 w-3" />
                          Fix Error Automatically
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setDismissedErrorFp(activeRuntimeError.fingerprint)
                          }
                          className="rounded p-1 text-rose-300 hover:bg-rose-900/60 hover:text-white"
                          title="Dismiss error banner"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    {showErrorTrace && (
                      <pre className="mt-2 max-h-40 overflow-auto whitespace-pre-wrap break-words rounded-lg border border-rose-500/30 bg-black/50 p-2.5 font-mono text-[11px] text-rose-200">
                        {activeRuntimeError.details}
                      </pre>
                    )}
                  </div>
                )}

                {/* Live iframe or Status View */}
                {previewUrl && sandboxState === "ready" ? (
                  <iframe
                    key={iframeKey}
                    src={previewUrl}
                    title="Live E2B App Preview"
                    className="h-full w-full flex-1 bg-white"
                    onLoad={() => {
                      if (sandboxId && !isStreaming) {
                        setTimeout(() => {
                          void checkRuntimeError(sandboxId, { silent: true });
                        }, 1200);
                      }
                    }}
                  />
                ) : sandboxState === "booting" ? (
                  <div className="flex flex-1 flex-col items-center justify-center p-8 text-center">
                    <Loader2 className="h-10 w-10 animate-spin text-indigo-400" />
                    <h3 className="mt-4 text-base font-semibold text-white">
                      {initialSnapshotKey
                        ? "Waking Sandbox & Restoring Snapshot..."
                        : "Booting Your E2B Cloud Sandbox..."}
                    </h3>
                    <p className="mt-2 max-w-md text-xs leading-relaxed text-slate-400">
                      {initialSnapshotKey
                        ? "Spinning up a fresh E2B container and restoring your saved code, SQLite database, and Git checkpoints from Supabase Storage."
                        : "Provisioning an isolated Ubuntu Linux VM, installing Next.js + Tailwind + Prisma + SQLite, and starting the live dev server (~25–40s on first boot)."}
                    </p>
                  </div>
                ) : sandboxState === "error" ? (
                  <div className="flex flex-1 flex-col items-center justify-center p-8 text-center">
                    <AlertCircle className="h-10 w-10 text-rose-400" />
                    <h3 className="mt-4 text-base font-semibold text-white">
                      Sandbox Boot Failed
                    </h3>
                    <p className="mt-2 max-w-md text-xs text-rose-300">
                      {sandboxError}
                    </p>
                    <button
                      type="button"
                      onClick={() => bootSandbox(true)}
                      className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-accent px-3.5 py-2 text-xs font-semibold text-white hover:bg-accent-hover"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      Retry Sandbox Boot
                    </button>
                  </div>
                ) : (
                  <div className="flex flex-1 flex-col items-center justify-center p-8 text-center">
                    <Sparkles className="h-10 w-10 text-indigo-400" />
                    <h3 className="mt-4 text-base font-semibold text-white">
                      Add E2B_API_KEY for Live Previews
                    </h3>
                    <p className="mt-2 max-w-md text-xs text-slate-400">
                      Configure{" "}
                      <code className="rounded bg-surface px-1 py-0.5 text-indigo-300">
                        E2B_API_KEY
                      </code>{" "}
                      in <code>.env.local</code> and restart to boot live
                      full-stack sandboxes automatically.
                    </p>
                  </div>
                )}
              </div>
            )}

            {activeTab === "code" && (
              <div className="flex h-full overflow-hidden rounded-xl border border-border bg-panel">
                <aside className="w-56 shrink-0 overflow-y-auto border-r border-border bg-surface/60 p-2">
                  <div className="flex items-center justify-between px-2 py-1">
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                      {sandboxId ? "Live Sandbox Files" : "Starter Template"}
                    </p>
                    {sandboxId && (
                      <button
                        type="button"
                        onClick={async () => {
                          const res = await fetch("/api/sandbox", {
                            method: "POST",
                            headers: { "Content-Type": "application/json" },
                            body: JSON.stringify({ action: "files", sandboxId }),
                          });
                          const data = await res.json();
                          if (res.ok && Array.isArray(data.files)) {
                            setLiveFiles(data.files);
                            showToast("File tree refreshed.");
                          }
                        }}
                        className="text-slate-400 hover:text-white"
                        title="Refresh file list"
                      >
                        <RefreshCw className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                  <div className="mt-1 space-y-1">
                    {liveFiles.map((filePath) => (
                      <button
                        key={filePath}
                        type="button"
                        onClick={() => {
                          if (sandboxId) {
                            fetchSandboxFile(sandboxId, filePath);
                          } else {
                            setSelectedFilePath(filePath);
                            const found = STARTER_WORKSPACE_FILES.find(
                              (f) => f.path === filePath
                            );
                            if (found) {
                              setSavedFileContent(found.content);
                              setDraftFileContent(found.content);
                            }
                          }
                        }}
                        className={`flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs transition ${
                          filePath === selectedFilePath
                            ? "bg-accent-soft text-indigo-200"
                            : "text-slate-400 hover:bg-panel hover:text-slate-200"
                        }`}
                      >
                        <FileCode2 className="h-3.5 w-3.5 shrink-0" />
                        <span className="truncate">{filePath}</span>
                      </button>
                    ))}
                  </div>
                </aside>

                <div className="flex min-w-0 flex-1 flex-col overflow-hidden p-3">
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 font-mono text-xs text-slate-300">
                      <span>{selectedFilePath}</span>
                      {loadingFile && (
                        <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-400" />
                      )}
                      {isFileDirty && (
                        <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] text-amber-300">
                          Unsaved
                        </span>
                      )}
                    </div>

                    {sandboxId && (
                      <div className="flex items-center gap-1.5">
                        {isFileDirty && (
                          <button
                            type="button"
                            onClick={() => setDraftFileContent(savedFileContent)}
                            className="rounded-md border border-border bg-surface px-2 py-1 text-[11px] text-slate-300 hover:text-white"
                          >
                            Discard
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={!isFileDirty || savingFile}
                          onClick={handleSaveCurrentFile}
                          className="inline-flex items-center gap-1 rounded-md bg-accent px-2.5 py-1 text-[11px] font-semibold text-white transition hover:bg-accent-hover disabled:opacity-50"
                          title="Save to live E2B sandbox (Ctrl+S)"
                        >
                          {savingFile ? (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          ) : (
                            <Save className="h-3 w-3" />
                          )}
                          Save &amp; Sync
                        </button>
                      </div>
                    )}
                  </div>

                  <textarea
                    value={draftFileContent}
                    onChange={(e) => setDraftFileContent(e.target.value)}
                    onKeyDown={(e) => {
                      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
                        e.preventDefault();
                        handleSaveCurrentFile();
                      }
                    }}
                    readOnly={!sandboxId}
                    spellCheck={false}
                    className="h-full w-full flex-1 resize-none rounded-lg border border-border bg-canvas p-4 font-mono text-xs leading-relaxed text-slate-200 focus:border-accent focus:outline-none"
                  />
                </div>
              </div>
            )}

            {activeTab === "db" && (() => {
              const activeTable =
                dbTables.find((t) => t.name === selectedTableName) ??
                dbTables[0] ??
                null;
              return (
                <div className="flex h-full overflow-hidden rounded-xl border border-border bg-panel">
                  <aside className="w-52 shrink-0 overflow-y-auto border-r border-border bg-surface/60 p-2">
                    <div className="flex items-center justify-between px-2 py-1">
                      <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                        SQLite Tables ({dbTables.length})
                      </p>
                      {sandboxId && (
                        <button
                          type="button"
                          onClick={() => refreshSandboxDb(sandboxId)}
                          className="text-slate-400 hover:text-white"
                          title="Refresh live tables"
                        >
                          <RefreshCw
                            className={`h-3 w-3 ${dbLoading ? "animate-spin" : ""}`}
                          />
                        </button>
                      )}
                    </div>

                    {dbTables.length === 0 ? (
                      <p className="px-2 py-3 text-[11px] text-slate-500">
                        {dbLoading
                          ? "Loading tables..."
                          : "No tables found yet. Build an app or click Refresh."}
                      </p>
                    ) : (
                      <div className="mt-1 space-y-1">
                        {dbTables.map((tbl) => (
                          <button
                            key={tbl.name}
                            type="button"
                            onClick={() => setSelectedTableName(tbl.name)}
                            className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition ${
                              tbl.name === activeTable?.name
                                ? "bg-accent-soft text-indigo-200"
                                : "text-slate-400 hover:bg-panel hover:text-slate-200"
                            }`}
                          >
                            <span className="truncate font-mono">{tbl.name}</span>
                            <span className="rounded bg-canvas px-1.5 py-0.5 text-[10px] text-slate-400">
                              {tbl.rowCount}
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                  </aside>

                  <div className="flex min-w-0 flex-1 flex-col overflow-hidden p-3">
                    {!activeTable ? (
                      <div className="flex flex-1 flex-col items-center justify-center text-center text-xs text-slate-400">
                        <Database className="mb-2 h-8 w-8 text-slate-600" />
                        <p>
                          {sandboxId
                            ? "Click Refresh to inspect live Prisma SQLite tables."
                            : "Boot the E2B sandbox to inspect its database."}
                        </p>
                      </div>
                    ) : (
                      <>
                        <div className="mb-2 flex items-center justify-between">
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-xs font-semibold text-white">
                              {activeTable.name}
                            </span>
                            <span className="rounded bg-surface px-2 py-0.5 text-[10px] text-slate-400">
                              {activeTable.rowCount} total rows
                              {activeTable.rowCount > 50 ? " (showing 50)" : ""}
                            </span>
                          </div>
                          {sandboxId && (
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={dbResetting || dbLoading}
                                onClick={() => void handleResetSandboxDb()}
                                className="inline-flex items-center gap-1 rounded-lg border border-amber-500/35 bg-amber-500/10 px-2.5 py-1 text-[11px] font-medium text-amber-200 transition hover:bg-amber-500/20 disabled:opacity-50"
                                title="Clear all rows and re-seed clean demo records"
                              >
                                {dbResetting ? (
                                  <Loader2 className="h-3 w-3 animate-spin" />
                                ) : (
                                  <RotateCcw className="h-3 w-3" />
                                )}
                                {dbResetting ? "Resetting..." : "Reset Demo Data"}
                              </button>
                              <button
                                type="button"
                                disabled={dbLoading || dbResetting}
                                onClick={() => refreshSandboxDb(sandboxId)}
                                className="inline-flex items-center gap-1 rounded-lg border border-border bg-surface px-2.5 py-1 text-[11px] text-slate-300 hover:text-white disabled:opacity-50"
                              >
                                <RefreshCw
                                  className={`h-3 w-3 ${dbLoading ? "animate-spin" : ""}`}
                                />
                                Refresh
                              </button>
                            </div>
                          )}
                        </div>

                        <div className="min-h-0 flex-1 overflow-auto rounded-lg border border-border bg-canvas">
                          {activeTable.rows.length === 0 ? (
                            <div className="p-6 text-center text-xs text-slate-500">
                              Table is empty. Interact with your Live Preview to
                              insert records!
                            </div>
                          ) : (
                            <table className="w-full border-collapse text-left font-mono text-[11px]">
                              <thead className="sticky top-0 border-b border-border bg-surface text-[10px] uppercase text-slate-400">
                                <tr>
                                  {activeTable.columns.map((col) => (
                                    <th key={col} className="whitespace-nowrap px-3 py-2">
                                      {col}
                                    </th>
                                  ))}
                                  {activeTable.columns.includes("id") && (
                                    <th className="w-10 px-2 py-2 text-right">
                                      Del
                                    </th>
                                  )}
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-border/50 text-slate-300">
                                {activeTable.rows.map((row, rIdx) => {
                                  const rowId =
                                    typeof row.id === "string" ||
                                    typeof row.id === "number"
                                      ? String(row.id)
                                      : null;
                                  return (
                                    <tr
                                      key={rowId ?? rIdx}
                                      className="hover:bg-panel/60"
                                    >
                                      {activeTable.columns.map((col) => {
                                        const val = row[col];
                                        const display =
                                          val === null || val === undefined
                                            ? "null"
                                            : String(val);
                                        return (
                                          <td
                                            key={col}
                                            title={display}
                                            className="max-w-[200px] truncate px-3 py-2"
                                          >
                                            {val === null || val === undefined ? (
                                              <span className="text-slate-600">
                                                null
                                              </span>
                                            ) : (
                                              display
                                            )}
                                          </td>
                                        );
                                      })}
                                      {activeTable.columns.includes("id") && (
                                        <td className="px-2 py-1.5 text-right">
                                          {rowId && (
                                            <button
                                              type="button"
                                              disabled={
                                                deletingRowId ===
                                                `${activeTable.name}:${rowId}`
                                              }
                                              onClick={() =>
                                                handleDeleteDbRow(
                                                  activeTable.name,
                                                  rowId
                                                )
                                              }
                                              className="rounded p-1 text-slate-500 hover:bg-rose-500/15 hover:text-rose-400 disabled:opacity-50"
                                              title="Delete row"
                                            >
                                              <Trash2 className="h-3 w-3" />
                                            </button>
                                          )}
                                        </td>
                                      )}
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                          )}
                        </div>
                      </>
                    )}
                  </div>
                </div>
              );
            })()}

            {activeTab === "logs" && (
              <div className="flex h-full flex-col gap-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-300">
                    Orchestrator &amp; Sandbox Dev Logs
                  </span>
                  {sandboxId && (
                    <button
                      type="button"
                      onClick={() => refreshSandboxLogs(sandboxId)}
                      className="inline-flex items-center gap-1 rounded-lg border border-border bg-surface px-2.5 py-1 text-xs text-slate-300 hover:text-white"
                    >
                      <RefreshCw className="h-3 w-3" />
                      Refresh Logs
                    </button>
                  )}
                </div>

                <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 lg:grid-cols-2">
                  <div className="overflow-auto rounded-xl border border-border bg-panel p-3 font-mono text-xs text-slate-300">
                    <div className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-indigo-300">
                      AppForge Agent Log
                    </div>
                    {logs.map((line, idx) => (
                      <div key={idx} className="py-0.5">
                        {line}
                      </div>
                    ))}
                  </div>
                  <div className="overflow-auto rounded-xl border border-border bg-panel p-3 font-mono text-xs text-slate-300">
                    <div className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-emerald-300">
                      E2B Next.js Server (/tmp/next-dev.log)
                    </div>
                    {devLogs.length === 0 ? (
                      <div className="text-slate-500">
                        Waiting for E2B dev server output...
                      </div>
                    ) : (
                      devLogs.map((line, idx) => (
                        <div key={idx} className="py-0.5">
                          {line}
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>
        </section>
      </div>

      {/* Per-App Secrets / Environment Variables Modal */}
      <EnvVarsModal
        open={showEnvModal}
        onClose={() => setShowEnvModal(false)}
        projectId={projectId}
        sandboxId={sandboxId}
        onSynced={handleEnvSynced}
      />

      {/* 1-Click Push to GitHub Modal */}
      <GitHubPushModal
        open={showGitHubModal}
        onClose={() => setShowGitHubModal(false)}
        projectId={projectId}
        projectName={projectName}
        sandboxId={sandboxId}
        onPushed={(repoUrl) => {
          appendLog(`Pushed generated app to GitHub: ${repoUrl}`);
          showToast("Pushed app to GitHub repository!");
        }}
      />

      {/* Expo Play Store & iOS App Store Export Modal */}
      <ExpoExportModal
        open={showExpoModal}
        onClose={() => setShowExpoModal(false)}
        projectName={projectName}
        deployUrl={deployUrl}
        previewUrl={previewUrl}
        isGame={initialAppType === "game-2d-3d"}
        onSuccess={(msg) => {
          appendLog(msg);
          showToast(msg);
        }}
      />

      {/* Pro Feature Upgrade Modal (Export ZIP / GitHub / Expo) */}
      {proGateFeature && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
          onClick={(e) => {
            if (e.target === e.currentTarget) setProGateFeature(null);
          }}
        >
          <div className="w-full max-w-md rounded-2xl border border-indigo-500/40 bg-panel p-6 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-500/15 text-amber-300">
                  <Lock className="h-4 w-4" />
                </div>
                <div>
                  <span className="rounded-full bg-amber-500/20 px-2 py-0.5 text-[10px] font-semibold uppercase text-amber-300">
                    Pro Studio Feature
                  </span>
                  <h2 className="mt-1 text-base font-semibold text-white">
                    Unlock {proGateFeature}
                  </h2>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setProGateFeature(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-surface hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <p className="mt-3 text-xs leading-relaxed text-slate-300">
              Free &amp; Hosting plans include live cloud preview and hosting.
              Upgrade to <strong className="text-white">Pro Studio ($19/mo)</strong>{" "}
              for full source code ownership &amp; app-store builds:
            </p>

            <ul className="mt-3 space-y-1.5 text-xs text-slate-300">
              <li className="flex items-center gap-2">
                <Check className="h-3.5 w-3.5 text-emerald-400" />
                Download full Next.js + Prisma source ZIP
              </li>
              <li className="flex items-center gap-2">
                <Check className="h-3.5 w-3.5 text-emerald-400" />
                1-Click Push generated apps to GitHub
              </li>
              <li className="flex items-center gap-2">
                <Check className="h-3.5 w-3.5 text-emerald-400" />
                Expo Play Store (.aab) &amp; iOS App Store (.ipa) Export
              </li>
              <li className="flex items-center gap-2">
                <Check className="h-3.5 w-3.5 text-emerald-400" />
                30,000 monthly build credits + permanent hosting
              </li>
            </ul>

            <div className="mt-5 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setProGateFeature(null)}
                className="rounded-lg border border-border bg-surface px-3.5 py-2 text-xs text-slate-300 hover:text-white"
              >
                Maybe Later
              </button>
              <Link
                href="/billing"
                className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-4 py-2 text-xs font-semibold text-white transition hover:bg-indigo-500"
              >
                <Sparkles className="h-3.5 w-3.5" />
                View Plans on /billing
              </Link>
            </div>
          </div>
        </div>
      )}

      {/* Toast Notification */}
      {toast && (
        <div className="fixed bottom-4 right-4 z-50 rounded-xl border border-indigo-500/40 bg-panel px-4 py-2.5 text-xs text-slate-100 shadow-lg">
          {toast}
        </div>
      )}
    </div>
  );
}
