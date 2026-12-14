"use client";

import { RefreshCw } from "lucide-react";

interface LogsPanelProps {
  sandboxId: string | null;
  logs: string[];
  devLogs: string[];
  onRefreshLogs: () => void;
}

export function LogsPanel({
  sandboxId,
  logs,
  devLogs,
  onRefreshLogs,
}: LogsPanelProps) {
  return (
    <div className="flex h-full flex-col gap-3">
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold text-slate-300">
          Orchestrator &amp; Sandbox Dev Logs
        </span>
        {sandboxId && (
          <button
            type="button"
            onClick={onRefreshLogs}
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
  );
}
