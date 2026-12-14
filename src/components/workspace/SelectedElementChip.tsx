"use client";

import { Crosshair, Palette, Scaling, Trash2, X } from "lucide-react";

export interface SelectedPreviewElement {
  tagName: string;
  text: string;
  className: string;
  id: string;
  ariaLabel: string;
  placeholder: string;
  href: string;
  selector: string;
  pathname: string;
  outerHtmlSnippet: string;
}

export function buildElementTargetedPrompt(
  el: SelectedPreviewElement,
  userInstruction: string
): string {
  const details = [
    `- Route: ${el.pathname || "/"}`,
    `- Tag: <${el.tagName}>`,
    el.text ? `- Visible text: "${el.text}"` : "",
    el.id ? `- ID: #${el.id}` : "",
    el.ariaLabel ? `- aria-label: "${el.ariaLabel}"` : "",
    el.placeholder ? `- placeholder: "${el.placeholder}"` : "",
    el.href ? `- href: "${el.href}"` : "",
    el.selector ? `- DOM path: ${el.selector}` : "",
    el.className ? `- Current classes: ${el.className}` : "",
    el.outerHtmlSnippet ? `- HTML snippet: ${el.outerHtmlSnippet}` : "",
  ]
    .filter(Boolean)
    .join("\n");

  return `Targeted visual edit on the specific UI element selected by the user in Live Preview:
${details}

Requested change:
${userInstruction}

Make a clean, surgical edit to the exact component/file rendering this element while keeping all other functionality and styling intact.`;
}

interface SelectedElementChipProps {
  element: SelectedPreviewElement;
  disabled?: boolean;
  onQuickEdit: (instruction: string) => void;
  onClear: () => void;
}

export function SelectedElementChip({
  element,
  disabled = false,
  onQuickEdit,
  onClear,
}: SelectedElementChipProps) {
  const label = element.text
    ? `<${element.tagName}> "${element.text.slice(0, 34)}${
        element.text.length > 34 ? "…" : ""
      }"`
    : `<${element.tagName}>${element.id ? `#${element.id}` : ""}`;

  return (
    <div className="mb-2 rounded-xl border border-indigo-500/45 bg-indigo-500/10 p-2 text-[11px] text-indigo-100">
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <Crosshair className="h-3.5 w-3.5 shrink-0 text-indigo-400" />
          <span className="truncate font-mono font-semibold text-indigo-200">
            {label}
          </span>
          {element.pathname && element.pathname !== "/" && (
            <span className="shrink-0 rounded bg-canvas/70 px-1.5 py-0.5 font-mono text-[10px] text-slate-400">
              {element.pathname}
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={onClear}
          className="rounded p-0.5 text-indigo-300 transition hover:bg-indigo-500/20 hover:text-white"
          title="Clear selected element"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="mt-1.5 flex flex-wrap items-center gap-1">
        <span className="mr-0.5 text-[10px] text-indigo-300/80">
          1-click tweak:
        </span>
        <button
          type="button"
          disabled={disabled}
          onClick={() =>
            onQuickEdit(
              "Upgrade this element's visual styling with a sharper accent color, crisp hover/focus feedback, and refined contrast."
            )
          }
          className="inline-flex items-center gap-1 rounded-md border border-indigo-400/30 bg-surface/80 px-2 py-0.5 text-[10px] font-medium text-indigo-200 transition hover:border-indigo-400 hover:bg-indigo-500/20 disabled:opacity-50"
        >
          <Palette className="h-2.5 w-2.5" />
          Restyle
        </button>
        <button
          type="button"
          disabled={disabled}
          onClick={() =>
            onQuickEdit(
              "Make this element slightly larger and more prominent with improved padding, spacing, and typography."
            )
          }
          className="inline-flex items-center gap-1 rounded-md border border-indigo-400/30 bg-surface/80 px-2 py-0.5 text-[10px] font-medium text-indigo-200 transition hover:border-indigo-400 hover:bg-indigo-500/20 disabled:opacity-50"
        >
          <Scaling className="h-2.5 w-2.5" />
          Resize
        </button>
        <button
          type="button"
          disabled={disabled}
          onClick={() =>
            onQuickEdit(
              "Remove this selected element cleanly and adjust surrounding spacing so the layout stays balanced."
            )
          }
          className="inline-flex items-center gap-1 rounded-md border border-rose-400/30 bg-rose-500/10 px-2 py-0.5 text-[10px] font-medium text-rose-200 transition hover:border-rose-400 hover:bg-rose-500/20 disabled:opacity-50"
        >
          <Trash2 className="h-2.5 w-2.5" />
          Remove
        </button>
      </div>
    </div>
  );
}
