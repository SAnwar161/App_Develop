"use client";

import { FileCode2, Loader2, RefreshCw, Save } from "lucide-react";

interface CodeEditorPanelProps {
  sandboxId: string | null;
  liveFiles: string[];
  selectedFilePath: string;
  draftFileContent: string;
  isFileDirty: boolean;
  loadingFile: boolean;
  savingFile: boolean;
  onRefreshFiles: () => void;
  onSelectFile: (filePath: string) => void;
  onChangeDraft: (content: string) => void;
  onDiscardDraft: () => void;
  onSaveFile: () => void;
}

export function CodeEditorPanel({
  sandboxId,
  liveFiles,
  selectedFilePath,
  draftFileContent,
  isFileDirty,
  loadingFile,
  savingFile,
  onRefreshFiles,
  onSelectFile,
  onChangeDraft,
  onDiscardDraft,
  onSaveFile,
}: CodeEditorPanelProps) {
  return (
    <div className="flex h-full overflow-hidden rounded-xl border border-border bg-panel">
      <aside className="w-56 shrink-0 overflow-y-auto border-r border-border bg-surface/60 p-2">
        <div className="flex items-center justify-between px-2 py-1">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
            {sandboxId ? "Live Sandbox Files" : "Starter Template"}
          </p>
          {sandboxId && (
            <button
              type="button"
              onClick={onRefreshFiles}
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
              onClick={() => onSelectFile(filePath)}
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
                  onClick={onDiscardDraft}
                  className="rounded-md border border-border bg-surface px-2 py-1 text-[11px] text-slate-300 hover:text-white"
                >
                  Discard
                </button>
              )}
              <button
                type="button"
                disabled={!isFileDirty || savingFile}
                onClick={onSaveFile}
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
          onChange={(e) => onChangeDraft(e.target.value)}
          onKeyDown={(e) => {
            if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
              e.preventDefault();
              onSaveFile();
            }
          }}
          readOnly={!sandboxId}
          spellCheck={false}
          className="h-full w-full flex-1 resize-none rounded-lg border border-border bg-canvas p-4 font-mono text-xs leading-relaxed text-slate-200 focus:border-accent focus:outline-none"
        />
      </div>
    </div>
  );
}
