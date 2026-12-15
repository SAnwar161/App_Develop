"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  ChevronDown,
  CreditCard,
  LayoutGrid,
  LogIn,
  LogOut,
  Shield,
  Sparkles,
  Store,
  Zap,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";

interface MeSummary {
  supabaseConfigured: boolean;
  authenticated: boolean;
  userId: string | null;
  email: string | null;
  creditBalance: number | null;
  plan: "free" | "hosting" | "pro";
  isAdmin: boolean;
}

export function TopNav() {
  const pathname = usePathname();
  const router = useRouter();
  const [me, setMe] = useState<MeSummary | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let active = true;
    fetch("/api/me", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: MeSummary | null) => {
        if (active && data) {
          setMe(data);
        }
      })
      .catch(() => {
        // Ignore transient network errors in header fetch
      });
    return () => {
      active = false;
    };
  }, [pathname]);

  useEffect(() => {
    if (!menuOpen) return;
    function handleOutsideClick(e: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    }
    document.addEventListener("mousedown", handleOutsideClick);
    return () => document.removeEventListener("mousedown", handleOutsideClick);
  }, [menuOpen]);

  async function handleSignOut() {
    setSigningOut(true);
    try {
      const supabase = createClient();
      if (supabase) {
        await supabase.auth.signOut();
      }
      setMe((prev) =>
        prev
          ? {
              ...prev,
              authenticated: false,
              userId: null,
              email: null,
              creditBalance: null,
              plan: "free",
              isAdmin: false,
            }
          : null
      );
      setMenuOpen(false);
      router.push("/login");
      router.refresh();
    } finally {
      setSigningOut(false);
    }
  }

  const displayName = me?.email ? me.email.split("@")[0] : "Account";
  const initial = (me?.email?.[0] ?? "U").toUpperCase();
  const planBadge =
    me?.plan === "pro"
      ? { label: "PRO", cls: "bg-indigo-500/20 text-indigo-300 border-indigo-500/30" }
      : me?.plan === "hosting"
      ? { label: "HOSTING", cls: "bg-emerald-500/20 text-emerald-300 border-emerald-500/30" }
      : { label: "FREE", cls: "bg-slate-700/60 text-slate-300 border-slate-600/50" };

  const creditPillTone =
    typeof me?.creditBalance === "number" && me.creditBalance <= 0
      ? "border-rose-500/40 bg-rose-500/10 text-rose-300 hover:bg-rose-500/20"
      : typeof me?.creditBalance === "number" && me.creditBalance < 250
      ? "border-amber-500/40 bg-amber-500/10 text-amber-300 hover:bg-amber-500/20"
      : "border-indigo-500/30 bg-indigo-500/10 text-indigo-200 hover:border-indigo-400/50 hover:bg-indigo-500/15";

  return (
    <header className="sticky top-0 z-30 border-b border-border/80 bg-canvas/90 backdrop-blur">
      <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-2 px-4 sm:px-6">
        <Link href="/" className="flex shrink-0 items-center gap-2.5 font-semibold">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-accent text-white shadow-sm shadow-indigo-500/30">
            <Sparkles className="h-4 w-4" />
          </span>
          <span className="text-sm tracking-tight text-slate-100">
            AppForge <span className="text-xs font-normal text-slate-400">Studio</span>
          </span>
        </Link>

        <nav className="flex items-center gap-1.5 text-sm sm:gap-2">
          <Link
            href="/gallery"
            className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 transition sm:px-3 ${
              pathname === "/gallery" || pathname === "/marketplace"
                ? "bg-surface text-white"
                : "text-slate-300 hover:bg-surface hover:text-white"
            }`}
          >
            <Store className="h-4 w-4 text-emerald-400" />
            <span className="hidden sm:inline">Marketplace</span>
          </Link>
          <Link
            href="/dashboard"
            className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 transition sm:px-3 ${
              pathname === "/dashboard"
                ? "bg-surface text-white"
                : "text-slate-300 hover:bg-surface hover:text-white"
            }`}
          >
            <LayoutGrid className="h-4 w-4" />
            <span className="hidden sm:inline">Projects</span>
          </Link>
          <Link
            href="/billing"
            className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 transition sm:px-3 ${
              pathname === "/billing"
                ? "bg-surface text-white"
                : "text-slate-300 hover:bg-surface hover:text-white"
            }`}
          >
            <CreditCard className="h-4 w-4" />
            <span className="hidden md:inline">Billing</span>
          </Link>

          {me?.isAdmin && (
            <Link
              href="/admin"
              className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 transition sm:px-3 ${
                pathname === "/admin"
                  ? "bg-surface text-white"
                  : "text-slate-300 hover:bg-surface hover:text-white"
              }`}
            >
              <Shield className="h-4 w-4 text-amber-400" />
              <span className="hidden md:inline">Admin</span>
            </Link>
          )}

          {me?.authenticated ? (
            <>
              {typeof me.creditBalance === "number" && (
                <Link
                  href="/billing"
                  title="Live build credits remaining — click to manage billing"
                  className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold transition ${creditPillTone}`}
                >
                  <Zap className="h-3.5 w-3.5" />
                  <span>{me.creditBalance.toLocaleString()}</span>
                  <span className="hidden text-[10px] font-normal opacity-80 lg:inline">
                    credits
                  </span>
                </Link>
              )}

              <div className="relative" ref={menuRef}>
                <button
                  type="button"
                  onClick={() => setMenuOpen((v) => !v)}
                  className="inline-flex items-center gap-2 rounded-lg border border-border bg-panel px-2.5 py-1.5 text-xs font-medium text-slate-200 transition hover:border-slate-500 hover:text-white"
                >
                  <span className="flex h-5 w-5 items-center justify-center rounded-full bg-accent text-[11px] font-bold text-white">
                    {initial}
                  </span>
                  <span className="hidden max-w-[110px] truncate sm:inline">
                    {displayName}
                  </span>
                  <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
                </button>

                {menuOpen && (
                  <div className="absolute right-0 top-11 z-50 w-64 rounded-xl border border-border bg-panel p-2 shadow-2xl">
                    <div className="border-b border-border/70 px-2.5 py-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-xs font-semibold text-white">
                          {displayName}
                        </span>
                        <span
                          className={`rounded-full border px-1.5 py-0.5 text-[10px] font-semibold ${planBadge.cls}`}
                        >
                          {planBadge.label}
                        </span>
                      </div>
                      {me.email && (
                        <p className="mt-0.5 truncate text-[11px] text-slate-400">
                          {me.email}
                        </p>
                      )}
                      {typeof me.creditBalance === "number" && (
                        <p className="mt-1.5 text-[11px] text-indigo-300">
                          {me.creditBalance.toLocaleString()} credits available
                        </p>
                      )}
                    </div>

                    <div className="mt-1 space-y-0.5">
                      <Link
                        href="/dashboard"
                        onClick={() => setMenuOpen(false)}
                        className="flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs text-slate-300 transition hover:bg-surface hover:text-white"
                      >
                        <LayoutGrid className="h-3.5 w-3.5" />
                        My Projects
                      </Link>
                      <Link
                        href="/billing"
                        onClick={() => setMenuOpen(false)}
                        className="flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs text-slate-300 transition hover:bg-surface hover:text-white"
                      >
                        <CreditCard className="h-3.5 w-3.5" />
                        Billing & Plan
                      </Link>
                      {me.isAdmin && (
                        <Link
                          href="/admin"
                          onClick={() => setMenuOpen(false)}
                          className="flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs text-amber-300 transition hover:bg-surface"
                        >
                          <Shield className="h-3.5 w-3.5" />
                          Admin Operations
                        </Link>
                      )}
                    </div>

                    <div className="mt-1 border-t border-border/70 pt-1">
                      <button
                        type="button"
                        disabled={signingOut}
                        onClick={handleSignOut}
                        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs text-rose-300 transition hover:bg-rose-500/10 hover:text-rose-200 disabled:opacity-50"
                      >
                        <LogOut className="h-3.5 w-3.5" />
                        {signingOut ? "Signing out..." : "Sign out"}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </>
          ) : (
            <Link
              href="/login"
              className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-panel px-3 py-1.5 text-slate-200 transition hover:border-slate-500 hover:text-white"
            >
              <LogIn className="h-4 w-4" />
              Sign in
            </Link>
          )}
        </nav>
      </div>
    </header>
  );
}
