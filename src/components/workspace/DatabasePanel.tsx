"use client";

import { Database, Loader2, RefreshCw, RotateCcw, Trash2 } from "lucide-react";
import type { DatabaseTableInfo } from "@/lib/types";

interface DatabasePanelProps {
  sandboxId: string | null;
  dbTables: DatabaseTableInfo[];
  selectedTableName: string | null;
  dbLoading: boolean;
  dbResetting: boolean;
  deletingRowId: string | null;
  onSelectTable: (tableName: string) => void;
  onRefresh: () => void;
  onResetDemoData: () => void;
  onDeleteRow: (tableName: string, rowId: string) => void;
}

export function DatabasePanel({
  sandboxId,
  dbTables,
  selectedTableName,
  dbLoading,
  dbResetting,
  deletingRowId,
  onSelectTable,
  onRefresh,
  onResetDemoData,
  onDeleteRow,
}: DatabasePanelProps) {
  const activeTable =
    dbTables.find((t) => t.name === selectedTableName) ?? dbTables[0] ?? null;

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
              onClick={onRefresh}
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
                onClick={() => onSelectTable(tbl.name)}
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
                    onClick={onResetDemoData}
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
                    onClick={onRefresh}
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
                  Table is empty. Interact with your Live Preview to insert
                  records!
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
                        <th className="w-10 px-2 py-2 text-right">Del</th>
                      )}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/50 text-slate-300">
                    {activeTable.rows.map((row, rIdx) => {
                      const rowId =
                        typeof row.id === "string" || typeof row.id === "number"
                          ? String(row.id)
                          : null;
                      return (
                        <tr key={rowId ?? rIdx} className="hover:bg-panel/60">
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
                                  <span className="text-slate-600">null</span>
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
                                    onDeleteRow(activeTable.name, rowId)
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
}
