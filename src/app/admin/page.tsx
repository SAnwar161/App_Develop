import Link from "next/link";
import { ShieldAlert, LogIn } from "lucide-react";
import { TopNav } from "@/components/TopNav";
import { AdminDashboardClient } from "@/components/admin/AdminDashboardClient";
import { getAdminAccess } from "@/lib/admin/auth";

export const dynamic = "force-dynamic";

export default async function AdminPage() {
  const access = await getAdminAccess();

  return (
    <div className="min-h-screen bg-canvas text-slate-100">
      <TopNav />
      {access.isAdmin && access.userEmail ? (
        <AdminDashboardClient adminEmail={access.userEmail} />
      ) : (
        <main className="mx-auto max-w-lg px-4 py-20 text-center">
          <div className="rounded-2xl border border-border bg-panel p-8">
            <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-amber-500/15 text-amber-300">
              <ShieldAlert className="h-6 w-6" />
            </div>
            <h1 className="text-xl font-semibold text-white">
              Admin Access Required
            </h1>
            <p className="mt-2 text-sm text-slate-400">
              {access.userEmail
                ? `Signed in as ${access.userEmail}, which is not listed in ADMIN_EMAILS.`
                : "Sign in with the platform owner account or an email listed in ADMIN_EMAILS to view operations metrics."}
            </p>
            <div className="mt-6 flex items-center justify-center gap-3">
              <Link
                href="/login"
                className="inline-flex items-center gap-2 rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white transition hover:bg-indigo-500"
              >
                <LogIn className="h-4 w-4" />
                Sign in
              </Link>
              <Link
                href="/dashboard"
                className="rounded-lg border border-border bg-surface px-4 py-2 text-sm text-slate-300 transition hover:text-white"
              >
                Back to Projects
              </Link>
            </div>
          </div>
        </main>
      )}
    </div>
  );
}
