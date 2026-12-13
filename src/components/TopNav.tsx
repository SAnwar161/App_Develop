"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Sparkles, LayoutGrid, LogIn, CreditCard, Shield, Compass } from "lucide-react";

export function TopNav() {
  const pathname = usePathname();

  return (
    <header className="sticky top-0 z-30 border-b border-border/80 bg-canvas/90 backdrop-blur">
      <div className="mx-auto flex h-14 max-w-6xl items-center justify-between px-4 sm:px-6">
        <Link href="/" className="flex items-center gap-2.5 font-semibold">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-accent text-white shadow-sm shadow-indigo-500/30">
            <Sparkles className="h-4 w-4" />
          </span>
          <span className="text-sm tracking-tight text-slate-100">
            AppForge <span className="text-xs font-normal text-slate-400">Studio</span>
          </span>
        </Link>

        <nav className="flex items-center gap-2 text-sm">
          <Link
            href="/gallery"
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 transition ${
              pathname === "/gallery"
                ? "bg-surface text-white"
                : "text-slate-300 hover:bg-surface hover:text-white"
            }`}
          >
            <Compass className="h-4 w-4" />
            Gallery
          </Link>
          <Link
            href="/dashboard"
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 transition ${
              pathname === "/dashboard"
                ? "bg-surface text-white"
                : "text-slate-300 hover:bg-surface hover:text-white"
            }`}
          >
            <LayoutGrid className="h-4 w-4" />
            Projects
          </Link>
          <Link
            href="/billing"
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 transition ${
              pathname === "/billing"
                ? "bg-surface text-white"
                : "text-slate-300 hover:bg-surface hover:text-white"
            }`}
          >
            <CreditCard className="h-4 w-4" />
            Billing
          </Link>
          <Link
            href="/admin"
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 transition ${
              pathname === "/admin"
                ? "bg-surface text-white"
                : "text-slate-300 hover:bg-surface hover:text-white"
            }`}
          >
            <Shield className="h-4 w-4" />
            Admin
          </Link>
          <Link
            href="/login"
            className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-panel px-3 py-1.5 text-slate-200 transition hover:border-slate-500 hover:text-white"
          >
            <LogIn className="h-4 w-4" />
            Sign in
          </Link>
        </nav>
      </div>
    </header>
  );
}
