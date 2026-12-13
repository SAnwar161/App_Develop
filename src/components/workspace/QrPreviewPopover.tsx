"use client";

import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { Check, Copy, ExternalLink, QrCode, Smartphone } from "lucide-react";

interface QrPreviewPopoverProps {
  previewUrl: string | null;
  deployUrl: string | null;
  highlight?: boolean;
}

export function QrPreviewPopover({
  previewUrl,
  deployUrl,
  highlight = false,
}: QrPreviewPopoverProps) {
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<"preview" | "deploy">(
    deployUrl ? "deploy" : "preview"
  );
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const activeUrl =
    mode === "deploy" && deployUrl ? deployUrl : previewUrl || deployUrl;

  useEffect(() => {
    if (!open || !activeUrl) return;
    let cancelled = false;
    QRCode.toDataURL(activeUrl, {
      width: 220,
      margin: 2,
      color: { dark: "#090b10", light: "#ffffff" },
    })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl(null);
      });
    return () => {
      cancelled = true;
    };
  }, [open, activeUrl]);

  async function handleCopy() {
    if (!activeUrl) return;
    try {
      await navigator.clipboard.writeText(activeUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Ignore clipboard failures
    }
  }

  if (!previewUrl && !deployUrl) return null;

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition ${
          open || highlight
            ? "border border-indigo-500/40 bg-accent-soft text-indigo-200 hover:text-white"
            : "text-slate-400 hover:bg-surface hover:text-white"
        }`}
        title="Scan QR code to open live preview on your phone"
      >
        <QrCode className="h-3.5 w-3.5" />
        <span className="hidden sm:inline">Phone QR</span>
      </button>

      {open && (
        <div className="absolute right-0 top-9 z-50 w-64 rounded-xl border border-border bg-panel p-3.5 shadow-2xl">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-white">
              <Smartphone className="h-3.5 w-3.5 text-indigo-400" />
              Open on Your Phone
            </span>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="text-xs text-slate-500 hover:text-white"
            >
              ✕
            </button>
          </div>

          {previewUrl && deployUrl && (
            <div className="mt-2.5 grid grid-cols-2 gap-1 rounded-lg border border-border bg-canvas p-0.5 text-[11px]">
              <button
                type="button"
                onClick={() => setMode("preview")}
                className={`rounded-md py-1 font-medium transition ${
                  mode === "preview"
                    ? "bg-surface text-white"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                Sandbox
              </button>
              <button
                type="button"
                onClick={() => setMode("deploy")}
                className={`rounded-md py-1 font-medium transition ${
                  mode === "deploy"
                    ? "bg-surface text-emerald-300"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                Vercel Live
              </button>
            </div>
          )}

          <div className="mt-3 flex justify-center rounded-xl bg-white p-2.5">
            {qrDataUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={qrDataUrl}
                alt="QR code for live app preview"
                className="h-44 w-44"
              />
            ) : (
              <div className="flex h-44 w-44 items-center justify-center text-xs text-slate-400">
                Generating QR...
              </div>
            )}
          </div>

          <p className="mt-2 text-center text-[11px] text-slate-400">
            Scan with iPhone or Android camera to test live.
          </p>

          {activeUrl && (
            <div className="mt-2.5 flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleCopy}
                className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-border bg-surface py-1.5 text-[11px] font-medium text-slate-200 hover:border-slate-500"
              >
                {copied ? (
                  <>
                    <Check className="h-3 w-3 text-emerald-400" />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy className="h-3 w-3" />
                    Copy URL
                  </>
                )}
              </button>
              <a
                href={activeUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center justify-center rounded-lg border border-border bg-surface p-1.5 text-slate-300 hover:text-white"
                title="Open in new tab"
              >
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
