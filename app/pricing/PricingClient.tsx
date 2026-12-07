"use client";

import React, { useState } from "react";
import Link from "next/link";

type CurrencyCode = "USD" | "GBP";

interface Props {
  initialCurrency: CurrencyCode;
  detectedCountry: string;
}

const PRICE_TABLE: Record<
  CurrencyCode,
  {
    symbol: string;
    starter: string;
    proMonthly: string;
    proAnnual: string;
    executiveMonthly: string;
    executiveAnnual: string;
  }
> = {
  USD: {
    symbol: "$",
    starter: "$0",
    proMonthly: "$19",
    proAnnual: "$149",
    executiveMonthly: "$39",
    executiveAnnual: "$299",
  },
  GBP: {
    symbol: "£",
    starter: "£0",
    proMonthly: "£15",
    proAnnual: "£119",
    executiveMonthly: "£31",
    executiveAnnual: "£239",
  },
};

export default function PricingClient({ initialCurrency, detectedCountry }: Props) {
  const [currency, setCurrency] = useState<CurrencyCode>(initialCurrency);
  const [billingCycle, setBillingCycle] = useState<"monthly" | "annual">("monthly");
  const [loadingPlan, setLoadingPlan] = useState<string | null>(null);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);

  const prices = PRICE_TABLE[currency];
  const isUk = currency === "GBP";

  async function startCheckout(planKey: "pro" | "executive") {
    setCheckoutError(null);
    setLoadingPlan(planKey);
    try {
      const res = await fetch("/api/stripe/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          plan: planKey,
          billingCycle,
          currency: currency.toLowerCase(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (data?.url) {
        window.location.href = data.url;
        return;
      }
      setCheckoutError(data?.error || "Unable to start checkout session right now.");
    } catch {
      setCheckoutError("Network error while starting checkout.");
    } finally {
      setLoadingPlan(null);
    }
  }

  return (
    <main className="min-h-screen bg-slate-950 text-slate-100 py-14 px-4 sm:px-6">
      <div className="max-w-5xl mx-auto space-y-10">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-6">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-2 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-xs font-semibold text-emerald-300">
              <span>{isUk ? "UK Pricing Active (GBP £)" : "Global / US Pricing Active (USD $)"}</span>
              <span className="text-slate-400">· Region: {isUk ? "UK" : detectedCountry || "GLOBAL"}</span>
            </div>
            <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-white">
              Transparent Pricing for {isUk ? "UK" : "US & Global"} Job Seekers
            </h1>
            <p className="text-sm text-slate-400">
              Start free with verified live roles, ATS matching, and career insights. Upgrade anytime for unlimited AI tailoring and alerts.
            </p>
          </div>

          <div className="flex items-center gap-3">
            <div className="inline-flex rounded-xl border border-slate-800 bg-slate-900 p-1 text-xs font-semibold">
              <button
                type="button"
                onClick={() => setCurrency("USD")}
                className={`px-3 py-1.5 rounded-lg transition ${currency === "USD" ? "bg-indigo-600 text-white" : "text-slate-400 hover:text-white"}`}
              >
                USD ($)
              </button>
              <button
                type="button"
                onClick={() => setCurrency("GBP")}
                className={`px-3 py-1.5 rounded-lg transition ${currency === "GBP" ? "bg-indigo-600 text-white" : "text-slate-400 hover:text-white"}`}
              >
                GBP (£)
              </button>
            </div>

            <div className="inline-flex rounded-xl border border-slate-800 bg-slate-900 p-1 text-xs font-semibold">
              <button
                type="button"
                onClick={() => setBillingCycle("monthly")}
                className={`px-3 py-1.5 rounded-lg transition ${billingCycle === "monthly" ? "bg-slate-700 text-white" : "text-slate-400 hover:text-white"}`}
              >
                Monthly
              </button>
              <button
                type="button"
                onClick={() => setBillingCycle("annual")}
                className={`px-3 py-1.5 rounded-lg transition ${billingCycle === "annual" ? "bg-slate-700 text-white" : "text-slate-400 hover:text-white"}`}
              >
                Annual
              </button>
            </div>
          </div>
        </div>

        {checkoutError && (
          <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
            {checkoutError}
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-6 flex flex-col justify-between space-y-6">
            <div className="space-y-3">
              <div className="text-xs font-bold uppercase tracking-wider text-slate-400">Starter</div>
              <div className="text-3xl font-bold text-white">
                {prices.starter} <span className="text-sm font-normal text-slate-400">/ forever</span>
              </div>
              <p className="text-xs text-slate-400">
                Browse verified US &amp; UK roles, check career strength, and build your baseline profile.
              </p>
              <ul className="space-y-2 text-xs text-slate-300 pt-2">
                <li>• Live verified job search &amp; hub explorer</li>
                <li>• Experience, skill &amp; role gap diagnostics</li>
                <li>• Core matching &amp; salary transparency</li>
              </ul>
            </div>
            <Link
              href="/register"
              className="block w-full text-center rounded-xl border border-slate-700 bg-slate-800 hover:bg-slate-700 py-2.5 text-sm font-semibold text-white transition"
            >
              Get Started Free
            </Link>
          </div>

          <div className="rounded-2xl border border-indigo-500/50 bg-slate-900 p-6 flex flex-col justify-between space-y-6 ring-1 ring-indigo-500/30">
            <div className="space-y-3">
              <div className="text-xs font-bold uppercase tracking-wider text-indigo-300">Pro Career AI</div>
              <div className="text-3xl font-bold text-white">
                {billingCycle === "monthly" ? prices.proMonthly : prices.proAnnual}{" "}
                <span className="text-sm font-normal text-slate-400">
                  / {billingCycle === "monthly" ? "month" : "year"}
                </span>
              </div>
              <p className="text-xs text-slate-400">
                Tailored ATS resumes, role-specific interview prep, and automated job alerts.
              </p>
              <ul className="space-y-2 text-xs text-slate-300 pt-2">
                <li>• Unlimited AI resume tailoring per job</li>
                <li>• Interview prep &amp; recruiter outreach drafts</li>
                <li>• Priority daily matching &amp; alert rules</li>
              </ul>
            </div>
            <button
              type="button"
              disabled={loadingPlan === "pro"}
              onClick={() => startCheckout("pro")}
              className="w-full rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-60 py-2.5 text-sm font-semibold text-white transition"
            >
              {loadingPlan === "pro"
                ? "Redirecting..."
                : `Upgrade to Pro (${billingCycle === "monthly" ? prices.proMonthly : prices.proAnnual})`}
            </button>
          </div>

          <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-6 flex flex-col justify-between space-y-6">
            <div className="space-y-3">
              <div className="text-xs font-bold uppercase tracking-wider text-emerald-300">Executive Accelerator</div>
              <div className="text-3xl font-bold text-white">
                {billingCycle === "monthly" ? prices.executiveMonthly : prices.executiveAnnual}{" "}
                <span className="text-sm font-normal text-slate-400">
                  / {billingCycle === "monthly" ? "month" : "year"}
                </span>
              </div>
              <p className="text-xs text-slate-400">
                Full-suite career intelligence for senior, leadership, and cross-border moves.
              </p>
              <ul className="space-y-2 text-xs text-slate-300 pt-2">
                <li>• Everything in Pro Career AI</li>
                <li>• Multi-domain &amp; stretch-role strategy</li>
                <li>• Deep market &amp; compensation insights</li>
              </ul>
            </div>
            <button
              type="button"
              disabled={loadingPlan === "executive"}
              onClick={() => startCheckout("executive")}
              className="w-full rounded-xl border border-emerald-500/40 bg-emerald-600/20 hover:bg-emerald-600/30 disabled:opacity-60 py-2.5 text-sm font-semibold text-emerald-200 transition"
            >
              {loadingPlan === "executive"
                ? "Redirecting..."
                : `Upgrade to Executive (${billingCycle === "monthly" ? prices.executiveMonthly : prices.executiveAnnual})`}
            </button>
          </div>
        </div>
      </div>
    </main>
  );
}
