import Link from "next/link";
import { TopNav } from "@/components/TopNav";
import { UpgradeButton } from "@/components/billing/UpgradeButton";
import {
  FREE_STARTER_CREDITS,
  PRO_MONTHLY_CREDITS,
} from "@/lib/billing/credits";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { Check, Coins, CreditCard, ShieldCheck } from "lucide-react";

interface LedgerRow {
  id: string;
  provider: string;
  model: string;
  input_tokens: number;
  output_tokens: number;
  credits_delta: number;
  created_at: string;
}

export const dynamic = "force-dynamic";

export default async function BillingPage({
  searchParams,
}: {
  searchParams: Promise<{ upgraded?: string; canceled?: string }>;
}) {
  const query = await searchParams;
  const supabase = await createServerSupabaseClient();

  let userEmail: string | null = null;
  let plan = "free";
  let creditBalance = FREE_STARTER_CREDITS;
  let trialEndsAt: string | null = null;
  let ledger: LedgerRow[] = [];

  if (supabase) {
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (user) {
      userEmail = user.email ?? null;
      const [{ data: profile }, { data: rows }] = await Promise.all([
        supabase
          .from("profiles")
          .select("plan, credit_balance, trial_ends_at")
          .eq("id", user.id)
          .single(),
        supabase
          .from("credit_ledger")
          .select(
            "id, provider, model, input_tokens, output_tokens, credits_delta, created_at"
          )
          .order("created_at", { ascending: false })
          .limit(25),
      ]);

      if (profile) {
        plan = profile.plan ?? "free";
        if (typeof profile.credit_balance === "number") {
          creditBalance = profile.credit_balance;
        }
        trialEndsAt = profile.trial_ends_at ?? null;
      }
      ledger = (rows as LedgerRow[] | null) ?? [];
    }
  }

  const isPro = plan === "pro";
  const maxCredits = isPro ? PRO_MONTHLY_CREDITS : FREE_STARTER_CREDITS;
  const pct = Math.min(100, Math.round((creditBalance / maxCredits) * 100));
  const stripeConfigured = Boolean(process.env.STRIPE_SECRET_KEY?.trim());

  return (
    <div className="flex min-h-screen flex-col">
      <TopNav />

      <main className="mx-auto w-full max-w-5xl flex-1 space-y-8 px-4 py-10 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-white">Billing &amp; Credits</h1>
            <p className="mt-1 text-xs text-slate-400">
              {userEmail
                ? `Account: ${userEmail}`
                : "Sign in to view your live credit balance and usage ledger."}
            </p>
          </div>
          {!userEmail && (
            <Link
              href="/login"
              className="rounded-xl bg-accent px-4 py-2 text-xs font-semibold text-white hover:bg-accent-hover"
            >
              Sign in
            </Link>
          )}
        </div>

        {query.upgraded === "1" && (
          <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4 text-xs text-emerald-200">
            Payment received! Your Pro plan and 30,000 monthly credits will activate
            automatically once the Stripe webhook finishes processing.
          </div>
        )}

        {query.canceled === "1" && (
          <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-xs text-amber-200">
            Checkout was canceled. You can upgrade anytime below.
          </div>
        )}

        {/* Current Balance Banner */}
        <section className="rounded-2xl border border-border bg-panel p-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-accent-soft text-indigo-300">
                <Coins className="h-5 w-5" />
              </div>
              <div>
                <p className="text-xs text-slate-400">Available Build Credits</p>
                <p className="text-2xl font-bold text-white">
                  {creditBalance.toLocaleString()}{" "}
                  <span className="text-xs font-normal text-slate-400">
                    / {maxCredits.toLocaleString()} credits
                  </span>
                </p>
              </div>
            </div>

            <div className="text-right text-xs">
              <span
                className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 font-semibold uppercase ${
                  isPro
                    ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                    : "border-indigo-500/30 bg-accent-soft text-indigo-300"
                }`}
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                {plan} plan
              </span>
              {!isPro && trialEndsAt && (
                <p className="mt-1.5 text-[11px] text-slate-400">
                  Free hosting trial ends{" "}
                  {new Date(trialEndsAt).toLocaleDateString()}
                </p>
              )}
            </div>
          </div>

          <div className="mt-4 h-2 w-full overflow-hidden rounded-full bg-surface">
            <div
              className={`h-full rounded-full transition-all ${
                creditBalance === 0 ? "bg-rose-500" : "bg-indigo-500"
              }`}
              style={{ width: `${pct}%` }}
            />
          </div>
        </section>

        {/* Plans Grid */}
        <section className="grid grid-cols-1 gap-5 md:grid-cols-2">
          <div className="flex flex-col justify-between rounded-2xl border border-border bg-panel p-6">
            <div>
              <h2 className="text-base font-semibold text-white">Free Trial</h2>
              <p className="mt-1 text-3xl font-bold text-white">
                $0 <span className="text-xs font-normal text-slate-400">/ month</span>
              </p>
              <ul className="mt-5 space-y-2.5 text-xs text-slate-300">
                {[
                  "5,000 starter build credits",
                  "Auto (RouteLLM) intelligent AI routing",
                  "2 GB RAM live E2B cloud sandboxes",
                  "Supabase cloud snapshots & ZIP export",
                  "7-day trial Vercel hosting (auto-cleaned on expiry)",
                ].map((f) => (
                  <li key={f} className="flex items-center gap-2">
                    <Check className="h-4 w-4 shrink-0 text-slate-400" />
                    {f}
                  </li>
                ))}
              </ul>
            </div>

            <div className="mt-6 rounded-xl border border-border bg-surface py-2.5 text-center text-xs text-slate-400">
              {isPro ? "Included in Pro" : "Current Plan"}
            </div>
          </div>

          <div className="flex flex-col justify-between rounded-2xl border border-indigo-500/50 bg-panel p-6 shadow-xl shadow-indigo-950/20">
            <div>
              <div className="flex items-center justify-between">
                <h2 className="text-base font-semibold text-white">Pro Studio</h2>
                <span className="rounded-full bg-accent-soft px-2.5 py-0.5 text-[10px] font-semibold uppercase text-indigo-300">
                  Recommended
                </span>
              </div>
              <p className="mt-1 text-3xl font-bold text-white">
                $19 <span className="text-xs font-normal text-slate-400">/ month</span>
              </p>
              <ul className="mt-5 space-y-2.5 text-xs text-slate-200">
                {[
                  "30,000 monthly build credits",
                  "Permanent Vercel hosting under your grouped project",
                  "Persistent PostgreSQL (Neon / custom DB) support",
                  "Custom subdomain aliases (<app>.yourdomain.com)",
                  "Priority Auto (RouteLLM) high-speed routing",
                ].map((f) => (
                  <li key={f} className="flex items-center gap-2">
                    <Check className="h-4 w-4 shrink-0 text-emerald-400" />
                    {f}
                  </li>
                ))}
              </ul>
            </div>

            <div className="mt-6">
              <UpgradeButton isPro={isPro} stripeConfigured={stripeConfigured} />
            </div>
          </div>
        </section>

        {/* Credit Usage Ledger */}
        <section className="rounded-2xl border border-border bg-panel p-6">
          <div className="mb-4 flex items-center gap-2">
            <CreditCard className="h-4 w-4 text-indigo-400" />
            <h2 className="text-sm font-semibold text-white">
              Recent Credit Activity
            </h2>
          </div>

          {ledger.length === 0 ? (
            <p className="text-xs text-slate-500">
              No credit activity recorded yet. Build an app to see live token and
              credit deductions here.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-border text-[11px] uppercase text-slate-500">
                  <tr>
                    <th className="py-2 pr-4">Date</th>
                    <th className="py-2 pr-4">Engine</th>
                    <th className="py-2 pr-4">Tokens (In / Out)</th>
                    <th className="py-2 text-right">Credits</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/50 text-slate-300">
                  {ledger.map((row) => (
                    <tr key={row.id}>
                      <td className="py-2.5 pr-4 text-slate-400">
                        {new Date(row.created_at).toLocaleString()}
                      </td>
                      <td className="py-2.5 pr-4 font-mono text-[11px]">
                        {row.provider === "billing"
                          ? "Pro Plan Credit Grant"
                          : "Auto (RouteLLM)"}
                      </td>
                      <td className="py-2.5 pr-4 font-mono text-[11px] text-slate-400">
                        {row.input_tokens.toLocaleString()} /{" "}
                        {row.output_tokens.toLocaleString()}
                      </td>
                      <td
                        className={`py-2.5 text-right font-mono font-semibold ${
                          row.credits_delta > 0
                            ? "text-emerald-400"
                            : "text-amber-300"
                        }`}
                      >
                        {row.credits_delta > 0 ? "+" : ""}
                        {row.credits_delta}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
