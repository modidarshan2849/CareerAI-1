"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { createClient } from "@supabase/supabase-js";

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;

const PLANS = [
  {
    key: "monthly",
    name: "Pro Monthly",
    price: "$29.99",
    cadence: "/ month",
    trial: "7-Day Free Trial",
    badge: null,
    subtext: "Flexible month-to-month access"
  },
  {
    key: "quarterly",
    name: "Pro Quarterly",
    price: "$69.99",
    cadence: "/ quarter",
    trial: "14-Day Free Trial",
    badge: "Save 22%",
    subtext: "$23.33/mo billed every 3 months"
  },
  {
    key: "annual",
    name: "Pro Annual",
    price: "$149.00",
    cadence: "/ year",
    trial: "14-Day Free Trial",
    badge: "Best Value • Save 59%",
    subtext: "$12.42/mo billed annually"
  }
];

export default function PricingPage() {
  const supabase = useMemo(() => createClient(supabaseUrl, supabaseAnonKey), []);
  const [userId, setUserId] = useState<string | null>(null);
  const [userEmail, setUserEmail] = useState<string | null>(null);
  const [isPro, setIsPro] = useState<boolean>(false);
  const [loadingPlan, setLoadingPlan] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    supabase.auth.getUser().then(async ({ data }) => {
      const user = data?.user;
      if (!user) return;
      setUserId(user.id);
      setUserEmail(user.email || null);

      const { data: prefs } = await supabase
        .from("user_preferences")
        .select("is_pro, trial_ends_at")
        .eq("user_id", user.id)
        .maybeSingle();

      if (prefs) {
        const activeTrial = prefs.trial_ends_at && new Date(prefs.trial_ends_at).getTime() > Date.now();
        setIsPro(Boolean(prefs.is_pro || activeTrial));
      }
    });
  }, [supabase]);

  async function startTrial(planKey: string) {
    setErrorMsg(null);
    if (!userId) {
      window.location.href = `/login?next=/pricing`;
      return;
    }
    setLoadingPlan(planKey);
    try {
      const res = await fetch("/api/stripe/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ plan: planKey, userId, email: userEmail })
      });
      const data = await res.json();
      if (!res.ok || !data.url) {
        setErrorMsg(data.error || "Unable to start trial checkout.");
      } else {
        window.location.href = data.url;
      }
    } catch (e: any) {
      setErrorMsg(e?.message || "Network error starting checkout.");
    } finally {
      setLoadingPlan(null);
    }
  }

  async function openBillingPortal() {
    if (!userId) return;
    setLoadingPlan("portal");
    try {
      const res = await fetch("/api/stripe/portal", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId })
      });
      const data = await res.json();
      if (data.url) window.location.href = data.url;
      else setErrorMsg(data.error || "Could not open billing portal.");
    } finally {
      setLoadingPlan(null);
    }
  }

  return (
    <main className="mx-auto max-w-6xl px-4 py-12">
      <div className="mx-auto max-w-2xl text-center">
        <span className="rounded-full bg-indigo-50 px-3 py-1 text-xs font-semibold text-indigo-700">
          $0 Due Today • Cancel Anytime in 1 Click
        </span>
        <h1 className="mt-3 text-3xl font-bold text-slate-900 sm:text-4xl">
          Unlock Every Verified Role & Instant Job Alerts
        </h1>
        <p className="mt-3 text-base text-slate-600">
          Browse 1 job at a time free forever, or start your 14-day free trial to unlock multi-filter search by City, Title, Experience Level, Posting Age, Salary, and Visa/Clearance.
        </p>
      </div>

      {errorMsg && (
        <div className="mx-auto mt-6 max-w-xl rounded-xl border border-rose-200 bg-rose-50 p-4 text-center text-sm text-rose-800">
          {errorMsg}
        </div>
      )}

      {isPro && (
        <div className="mx-auto mt-6 max-w-xl rounded-2xl border border-emerald-200 bg-emerald-50 p-5 text-center">
          <p className="font-semibold text-emerald-900">Your Pro Membership / Trial is Active</p>
          <div className="mt-3 flex justify-center gap-3">
            <Link
              href="/search"
              className="rounded-xl bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800"
            >
              Open Full Multi-Filter Search
            </Link>
            <button
              type="button"
              onClick={openBillingPortal}
              disabled={loadingPlan === "portal"}
              className="rounded-xl border border-emerald-300 bg-white px-4 py-2 text-xs font-semibold text-emerald-900 hover:bg-emerald-100"
            >
              Manage Billing / Cancel
            </button>
          </div>
        </div>
      )}

      <div className="mt-10 grid grid-cols-1 gap-6 md:grid-cols-3">
        {PLANS.map((plan) => {
          const isFeatured = plan.key === "annual";
          return (
            <div
              key={plan.key}
              className={`flex flex-col justify-between rounded-2xl border p-6 shadow-sm ${
                isFeatured
                  ? "border-2 border-indigo-600 bg-white ring-4 ring-indigo-50"
                  : "border-slate-200 bg-white"
              }`}
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-lg font-bold text-slate-900">{plan.name}</h2>
                  {plan.badge && (
                    <span className="rounded-full bg-indigo-100 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-800">
                      {plan.badge}
                    </span>
                  )}
                </div>

                <div className="mt-4 flex items-baseline gap-1">
                  <span className="text-3xl font-extrabold text-slate-900">{plan.price}</span>
                  <span className="text-sm text-slate-500">{plan.cadence}</span>
                </div>
                <p className="mt-1 text-xs font-semibold text-emerald-700">
                  Includes {plan.trial} ($0 today)
                </p>
                <p className="mt-1 text-xs text-slate-500">{plan.subtext}</p>

                <ul className="mt-6 space-y-2.5 border-t border-slate-100 pt-5 text-sm text-slate-700">
                  <li>✓ Full multi-filter search across 3,400+ active roles</li>
                  <li>✓ Filter by City, Title, Experience & Posting Age</li>
                  <li>✓ Green Card, Citizenship & Clearance filters</li>
                  <li>✓ Instant & Daily Email/Push new-role alerts</li>
                  <li>✓ 100% Ad-Free workspace + unlimited saved jobs</li>
                </ul>
              </div>

              <button
                type="button"
                onClick={() => startTrial(plan.key)}
                disabled={loadingPlan === plan.key}
                className={`mt-6 w-full rounded-xl px-4 py-3 text-sm font-semibold transition ${
                  isFeatured
                    ? "bg-indigo-600 text-white hover:bg-indigo-700"
                    : "bg-slate-900 text-white hover:bg-slate-800"
                } disabled:opacity-50`}
              >
                {loadingPlan === plan.key ? "Redirecting to Stripe..." : `Start ${plan.trial}`}
              </button>
            </div>
          );
        })}
      </div>

      <p className="mt-8 text-center text-xs text-slate-500">
        Card required to activate trial. You will receive an email reminder before your trial ends and can cancel in 1 click anytime from your billing portal.
      </p>
    </main>
  );
}

