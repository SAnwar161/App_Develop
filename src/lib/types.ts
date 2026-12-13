export type ModelChoice =
  | "auto"
  | "gemini-flash"
  | "gemini-pro"
  | "grok-fast"
  | "grok-pro";

export type TaskKind = "interview" | "scaffold" | "edit" | "debug";

export interface ModelOption {
  id: ModelChoice;
  label: string;
  provider: "auto" | "gemini" | "grok";
  tier: "auto" | "fast" | "pro";
  description: string;
}

export interface InterviewQuestion {
  id: string;
  question: string;
  options: string[];
}

export interface AgentToolStep {
  id: string;
  toolName: string;
  label: string;
  status: "running" | "done" | "error";
  detail?: string;
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  images?: string[];
  providerUsed?: string;
  modelUsed?: string;
  toolSteps?: AgentToolStep[];
  createdAt: string;
}

export interface ProjectRecord {
  id: string;
  name: string;
  initial_prompt: string;
  status: "draft" | "interviewing" | "building" | "ready" | "deployed" | "error";
  sandbox_id?: string | null;
  preview_url: string | null;
  deploy_url: string | null;
  spec_json?: Record<string, unknown> | null;
  updated_at: string;
}

export interface WorkspaceFile {
  path: string;
  language: string;
  content: string;
}

export interface GitCheckpoint {
  hash: string;
  message: string;
  relativeTime: string;
}

export interface DatabaseTableInfo {
  name: string;
  columns: string[];
  rowCount: number;
  rows: Array<Record<string, unknown>>;
}
