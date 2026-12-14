"use client";

import Link from "next/link";
import { Check, Lock, Sparkles, X } from "lucide-react";

interface ProGateModalProps {
  featureName: string | null;
  onClose: () => void;
}

export function ProGateModal({ featureName, onClose }: ProGateModalProps) {
  if (!featureName) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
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
                Unlock {featureName}
              </h2>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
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
            onClick={onClose}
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
  );
}
