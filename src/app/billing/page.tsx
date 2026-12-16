import Link from "next/link";
import { TopNav } from "@/components/TopNav";
import { TopUpButton } from "@/components/billing/TopUpButton";
import { UpgradeButton } from "@/components/billing/UpgradeButton";
import {
  CREDIT_TOPUP_PACKS,
  FREE_STARTER_CREDITS,
  HOSTING_MONTHLY_CREDITS,
  PRO_MONTHLY_CREDITS,
} from "@/lib/billing/credits";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { Check, Coins, CreditCard, Lock, ShieldCheck, Zap } from "lucide-react";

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
  searchParams: Promise<{
    upgraded?: string;
    canceled?: string;
    plan?: string;
    topup?: string;
    credits?: string;
  }>;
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
  const isHosting = plan === "hosting";
  const isPaid = isPro || isHosting;
  const maxCredits = isPro
    ? PRO_MONTHLY_CREDITS
    : isHosting
      ? HOSTING_MONTHLY_CREDITS
      : FREE_STARTER_CREDITS;
  const pct = Math.min(100, Math.round((creditBalance / maxCredits) * 100));
  const stripeConfigured = Boolean(process.env.STRIPE_SECRET_KEY?.trim());

  return (
    <div className="flex min-h-screen flex-col">
      <TopNav />

      <main className="mx-auto w-full max-w-6xl flex-1 space-y-8 px-4 py-10 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-white">Billing &amp; Plans</h1>
            <p className="mt-1 text-xs text-slate-400">
              {userEmail
                ? `Account: ${userEmail}`
                : "Sign in to view your live credit balance, plans, and usage ledger."}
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
            Payment received! Your{" "}
            <strong>
              {query.plan === "hosting" ? "Hosting ($9/mo)" : "Pro Studio ($19/mo)"}
            </strong>{" "}
            plan and monthly credits will activate automatically once the Stripe
            webhook finishes processing.
          </div>
        )}

        {query.topup === "1" && (
          <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4 text-xs text-emerald-200">
            Top-up payment received!{" "}
            <strong>
              +{Number(query.credits || 5000).toLocaleString()} build credits
            </strong>{" "}
            are being credited to your account automatically.
          </div>
        )}

        {query.canceled === "1" && (
          <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-xs text-amber-200">
            Checkout was canceled. You can choose a plan anytime below.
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
                  isPaid
                    ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                    : "border-indigo-500/30 bg-accent-soft text-indigo-300"
                }`}
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                {plan === "hosting" ? "Hosting Plan" : `${plan} plan`}
              </span>
              {!isPaid && trialEndsAt && (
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

        {/* 3-Tier Plans Grid */}
        <section className="grid grid-cols-1 gap-5 lg:grid-cols-3">
          {/* Free Trial */}
          <div className="flex flex-col justify-between rounded-2xl border border-border bg-panel p-6">
            <div>
              <h2 className="text-base font-semibold text-white">Free Trial</h2>
              <p className="mt-1 text-3xl font-bold text-white">
                $0{" "}
                <span className="text-xs font-normal text-slate-400">
                  / month
                </span>
              </p>
              <p className="mt-1.5 text-[11px] text-slate-400">
                Build, test &amp; preview apps before going live.
              </p>
              <ul className="mt-5 space-y-2.5 text-xs text-slate-300">
                {[
                  `${FREE_STARTER_CREDITS.toLocaleString()} starter build credits`,
                  "Auto (RouteLLM) intelligent AI routing",
                  "2 GB RAM live E2B cloud sandboxes",
                  "7-day trial Vercel hosting (auto-cleaned on expiry)",
                  "2D / 3D games, mobile PWAs & AI Agents",
                ].map((f) => (
                  <li key={f} className="flex items-center gap-2">
                    <Check className="h-4 w-4 shrink-0 text-slate-400" />
                    {f}
                  </li>
                ))}
                <li className="flex items-center gap-2 text-slate-500">
                  <Lock className="h-3.5 w-3.5 shrink-0" />
                  ZIP, GitHub &amp; Expo store export on Pro
                </li>
              </ul>
            </div>

            <div className="mt-6 rounded-xl border border-border bg-surface py-2.5 text-center text-xs text-slate-400">
              {isPaid ? "Included in your plan" : "Current Plan"}
            </div>
          </div>

          {/* Keep Apps Live — $9/mo Hosting Plan */}
          <div className="flex flex-col justify-between rounded-2xl border border-emerald-500/40 bg-panel p-6">
            <div>
              <div className="flex items-center justify-between">
                <h2 className="text-base font-semibold text-white">
                  Keep Apps Live
                </h2>
                <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[10px] font-semibold uppercase text-emerald-300">
                  Hosting
                </span>
              </div>
              <p className="mt-1 text-3xl font-bold text-white">
                $9{" "}
                <span className="text-xs font-normal text-slate-400">
                  / month
                </span>
              </p>
              <p className="mt-1.5 text-[11px] text-slate-400">
                Ideal once your app is built and you just want it online 24/7.
              </p>
              <ul className="mt-5 space-y-2.5 text-xs text-slate-200">
                {[
                  "Permanent live hosting under your Vercel project",
                  "Protected from 7-day trial cleanup",
                  "3,000 monthly maintenance & AI Proxy credits",
                  "Persistent PostgreSQL database support",
                  "Live URL & instant updates for mobile apps",
                ].map((f) => (
                  <li key={f} className="flex items-center gap-2">
                    <Check className="h-4 w-4 shrink-0 text-emerald-400" />
                    {f}
                  </li>
                ))}
                <li className="flex items-center gap-2 text-slate-500">
                  <Lock className="h-3.5 w-3.5 shrink-0" />
                  ZIP, GitHub &amp; Expo store export on Pro
                </li>
              </ul>
            </div>

            <div className="mt-6">
              <UpgradeButton
                tier="hosting"
                currentPlan={plan}
                stripeConfigured={stripeConfigured}
              />
            </div>
          </div>

          {/* Pro Studio — $19/mo */}
          <div className="flex flex-col justify-between rounded-2xl border border-indigo-500/60 bg-panel p-6 shadow-xl shadow-indigo-950/20">
            <div>
              <div className="flex items-center justify-between">
                <h2 className="text-base font-semibold text-white">
                  Pro Studio
                </h2>
                <span className="rounded-full bg-accent-soft px-2.5 py-0.5 text-[10px] font-semibold uppercase text-indigo-300">
                  Recommended
                </span>
              </div>
              <p className="mt-1 text-3xl font-bold text-white">
                $19{" "}
                <span className="text-xs font-normal text-slate-400">
                  / month
                </span>
              </p>
              <p className="mt-1.5 text-[11px] text-slate-400">
                Full power for building, hosting &amp; owning your code.
              </p>
              <ul className="mt-5 space-y-2.5 text-xs text-slate-200">
                {[
                  "30,000 monthly build & AI Proxy credits",
                  "Permanent Vercel hosting + custom subdomains",
                  "Persistent PostgreSQL (Neon / custom DB)",
                  "Export full Next.js + Prisma source ZIP",
                  "1-Click Push Generated Apps to GitHub",
                  "Expo Play Store (.aab) & iOS (.ipa) Store Export",
                  "Priority Auto (RouteLLM) high-speed routing",
                ].map((f) => (
                  <li key={f} className="flex items-center gap-2">
                    <Check className="h-4 w-4 shrink-0 text-indigo-400" />
                    {f}
                  </li>
                ))}
              </ul>
            </div>

            <div className="mt-6">
              <UpgradeButton
                tier="pro"
                currentPlan={plan}
                stripeConfigured={stripeConfigured}
              />
            </div>
          </div>
        </section>

        {/* One-Time Credit Top-Up Packs */}
        <section className="rounded-2xl border border-border bg-panel p-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="flex items-center gap-2 text-sm font-semibold text-white">
                <Zap className="h-4 w-4 text-amber-400" />
                Need Extra Build Credits? (One-Time Top-Up Packs)
              </h2>
              <p className="mt-1 text-xs text-slate-400">
                Top up anytime without changing your plan — purchased credits
                stack on top of your balance and never expire.
              </p>
            </div>
            {!stripeConfigured && (
              <span className="rounded-full border border-amber-500/30 bg-amber-500/10 px-2.5 py-0.5 text-[10px] text-amber-300">
                Add STRIPE_SECRET_KEY to enable checkout
              </span>
            )}
          </div>

          <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
            {Object.values(CREDIT_TOPUP_PACKS).map((pack) => (
              <div
                key={pack.id}
                className="flex flex-col justify-between gap-3 rounded-xl border border-border bg-surface/60 p-4 sm:flex-row sm:items-center"
              >
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-semibold text-white">
                      +{pack.credits.toLocaleString()} Credits
                    </span>
                    <span className="rounded-full bg-indigo-500/20 px-2 py-0.5 text-xs font-bold text-indigo-200">
                      {pack.priceLabel}
                    </span>
                  </div>
                  <p className="mt-0.5 text-[11px] text-slate-400">
                    {pack.tagline}
                  </p>
                </div>
                <div className="sm:w-44">
                  <TopUpButton
                    packId={pack.id}
                    label={`Buy for ${pack.priceLabel}`}
                    stripeConfigured={stripeConfigured}
                  />
                </div>
              </div>
            ))}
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
              No credit activity recorded yet. Build an app to see live token
              and credit deductions here.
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
                          ? row.model === "stripe_hosting_plan"
                            ? "Hosting Plan Credit Grant"
                            : row.model.startsWith("stripe_topup")
                            ? "One-Time Credit Top-Up"
                            : "Pro Plan Credit Grant"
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
