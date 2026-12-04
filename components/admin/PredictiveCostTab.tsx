"use client";

import React, { useMemo, useState } from "react";

interface CostLine {
  service: string;
  category: string;
  monthlyCost: number;
  quotaLabel: string;
  quotaPct: number;
  notes: string;
}

export function PredictiveCostTab() {
  const [monthlyVisits, setMonthlyVisits] = useState(25000);
  const [dbSizeGb, setDbSizeGb] = useState(1.5);
  const [mauCount, setMauCount] = useState(1200);
  const [dailyAlerts, setDailyAlerts] = useState(80);
  const [searchQueriesPerDay, setSearchQueriesPerDay] = useState(40);
  const [computeTier, setComputeTier] = useState<"micro" | "small" | "medium">("micro");

  const breakdown = useMemo(() => {
    const uncachedEgressGb = Number(((monthlyVisits * 0.45) / 1024).toFixed(1));
    const cachedEgressGb = Number(((monthlyVisits * 0.35) / 1024).toFixed(1));

    const supabaseBase = 25;
    const computeGross = computeTier === "micro" ? 10 : computeTier === "small" ? 15 : 60;
    const computeNet = Math.max(0, computeGross - 10);
    const egressOverage = Math.max(0, uncachedEgressGb - 250) * 0.09;
    const cachedEgressOverage = Math.max(0, cachedEgressGb - 250) * 0.03;
    const dbOverage = Math.max(0, dbSizeGb - 8) * 0.125;
    const mauOverage = Math.max(0, mauCount - 100000) * 0.00325;
    const supabaseTotal = Number(
      (supabaseBase + computeNet + egressOverage + cachedEgressOverage + dbOverage + mauOverage).toFixed(2)
    );

    const workerReqs = monthlyVisits * 3;
    const workerReqOverage = Math.max(0, (workerReqs - 10_000_000) / 1_000_000) * 0.3;
    const cpuMs = workerReqs * 4;
    const workerCpuOverage = Math.max(0, (cpuMs - 30_000_000) / 1_000_000) * 0.02;
    const workerTotal = Number(Math.max(5, 5 + workerReqOverage + workerCpuOverage).toFixed(2));

    const monthlyEmails = dailyAlerts * 30;
    const resendTotal = monthlyEmails <= 3000 && dailyAlerts <= 100 ? 0 : 20;

    const monthlySearchCalls = searchQueriesPerDay * 30;
    const searchApiTotal =
      monthlySearchCalls <= 2500 ? 0 : Number((((monthlySearchCalls - 2500) / 1000) * 1).toFixed(2));

    const githubActionsCost = 0;
    const stripeFixedCost = 0;

    const lines: CostLine[] = [
      {
        service: "Supabase Pro + Compute",
        category: "Database & Auth",
        monthlyCost: supabaseTotal,
        quotaLabel: `Egress ${uncachedEgressGb}/250GB · DB ${dbSizeGb}/8GB · MAU ${mauCount.toLocaleString()}/100k`,
        quotaPct: Math.min(
          100,
          Math.round(Math.max((uncachedEgressGb / 250) * 100, (dbSizeGb / 8) * 100, (mauCount / 100000) * 100))
        ),
        notes:
          computeTier === "micro"
            ? "$10 Micro compute covered by Pro credit"
            : `Includes +${computeTier} compute adjustment`,
      },
      {
        service: "Cloudflare Workers Paid",
        category: "Edge Compute & Cron",
        monthlyCost: workerTotal,
        quotaLabel: `${(workerReqs / 1_000_000).toFixed(2)}M / 10M req · ${Math.round(cpuMs / 1_000_000)}M / 30M CPU ms`,
        quotaPct: Math.min(
          100,
          Math.round(Math.max((workerReqs / 10_000_000) * 100, (cpuMs / 30_000_000) * 100))
        ),
        notes: "Covers Next.js 15 SSR, API routes, and 5-minute scheduled cron",
      },
      {
        service: "Resend Transactional Email",
        category: "Alerts & Watchdog",
        monthlyCost: resendTotal,
        quotaLabel: `${monthlyEmails.toLocaleString()} emails/mo (${dailyAlerts}/day)`,
        quotaPct: Math.min(100, Math.round((monthlyEmails / (resendTotal === 0 ? 3000 : 50000)) * 100)),
        notes: resendTotal === 0 ? "Within 3,000/mo & 100/day Free tier" : "Pro tier ($20/mo for up to 50,000 emails/mo)",
      },
      {
        service: "Search & ATS Ingestion APIs",
        category: "Job Discovery",
        monthlyCost: searchApiTotal,
        quotaLabel: `${monthlySearchCalls.toLocaleString()} calls/mo`,
        quotaPct: Math.min(100, Math.round((monthlySearchCalls / 50000) * 100)),
        notes: "Direct ATS feeds run at $0; metered search used selectively",
      },
      {
        service: "GitHub Actions & Stripe",
        category: "CI/Cron & Billing",
        monthlyCost: githubActionsCost + stripeFixedCost,
        quotaLabel: "Scheduled workflows + pay-as-you-go checkout",
        quotaPct: 5,
        notes: "$0 fixed monthly fee; Stripe charges per completed payment",
      },
    ];

    const totalMonthly = Number(lines.reduce((acc, item) => acc + item.monthlyCost, 0).toFixed(2));
    return { lines, totalMonthly };
  }, [monthlyVisits, dbSizeGb, mauCount, dailyAlerts, searchQueriesPerDay, computeTier]);

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-slate-800 bg-slate-950 p-6 text-white flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="font-mono text-[11px] font-bold uppercase tracking-wider text-emerald-400">
            Full-Stack Predictive Cost Model
          </p>
          <h2 className="text-2xl font-extrabold mt-1">
            Estimated Monthly Spend: ${breakdown.totalMonthly.toFixed(2)} / mo
          </h2>
          <p className="text-xs text-slate-300 mt-1">
            Models Supabase Pro, Cloudflare Workers Paid, Resend alerts, search APIs, GitHub Actions, and Stripe.
          </p>
        </div>
        <div className="flex items-center gap-2 text-xs">
          {(["micro", "small", "medium"] as const).map((tier) => (
            <button
              key={tier}
              type="button"
              onClick={() => setComputeTier(tier)}
              className={
                computeTier === tier
                  ? "rounded-lg bg-indigo-600 px-3 py-1.5 font-bold text-white uppercase"
                  : "rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 font-semibold text-slate-300 uppercase"
              }
            >
              {tier} DB
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-4 space-y-1">
          <div className="font-mono text-[11px] font-bold uppercase tracking-wider text-amber-800">
            Free-Tier Watch · Supabase DB &amp; Egress
          </div>
          <div className="text-sm font-bold text-slate-900">
            DB {dbSizeGb.toFixed(1)} / 0.5 GB Free · Egress {((monthlyVisits * 0.8) / 1024).toFixed(1)} GB/mo est.
          </div>
          <p className="text-[11px] text-slate-700">
            Watch 500 MB DB cap &amp; 5 GB Free egress limits so $0 hosting stays uninterrupted.
          </p>
        </div>

        <div className="rounded-2xl border border-indigo-200 bg-indigo-50/60 p-4 space-y-1">
          <div className="font-mono text-[11px] font-bold uppercase tracking-wider text-indigo-800">
            Free-Tier Watch · Cloudflare Workers
          </div>
          <div className="text-sm font-bold text-slate-900">
            ~{Math.round((monthlyVisits * 3) / 30).toLocaleString()} req/day est. (100k/day Free cap)
          </div>
          <p className="text-[11px] text-slate-700">
            Keep cron &amp; route CPU lightweight to stay inside 100k req/day and 10 ms CPU limits.
          </p>
        </div>

        <div className="rounded-2xl border border-emerald-200 bg-emerald-50/60 p-4 space-y-1">
          <div className="font-mono text-[11px] font-bold uppercase tracking-wider text-emerald-800">
            Free-Tier Watch · Resend &amp; Ingestion APIs
          </div>
          <div className="text-sm font-bold text-slate-900">
            {dailyAlerts}/day ({(dailyAlerts * 30).toLocaleString()}/mo) · {searchQueriesPerDay * 30}/mo search
          </div>
          <p className="text-[11px] text-slate-700">
            Stay under 100/day &amp; 3,000/mo Resend Free emails and lean on direct ATS feeds.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-4 rounded-2xl border border-slate-200 bg-white p-5">
        <label className="space-y-1.5 text-xs font-semibold text-slate-700">
          <span>Monthly Visits: {monthlyVisits.toLocaleString()}</span>
          <input type="range" min={5000} max={250000} step={5000} value={monthlyVisits} onChange={(e) => setMonthlyVisits(Number(e.target.value))} className="w-full" />
        </label>
        <label className="space-y-1.5 text-xs font-semibold text-slate-700">
          <span>DB Disk Size: {dbSizeGb.toFixed(1)} GB</span>
          <input type="range" min={0.5} max={16} step={0.5} value={dbSizeGb} onChange={(e) => setDbSizeGb(Number(e.target.value))} className="w-full" />
        </label>
        <label className="space-y-1.5 text-xs font-semibold text-slate-700">
          <span>Monthly Active Users: {mauCount.toLocaleString()}</span>
          <input type="range" min={100} max={50000} step={100} value={mauCount} onChange={(e) => setMauCount(Number(e.target.value))} className="w-full" />
        </label>
        <label className="space-y-1.5 text-xs font-semibold text-slate-700">
          <span>Daily Digest Emails: {dailyAlerts}/day</span>
          <input type="range" min={0} max={500} step={10} value={dailyAlerts} onChange={(e) => setDailyAlerts(Number(e.target.value))} className="w-full" />
        </label>
        <label className="space-y-1.5 text-xs font-semibold text-slate-700">
          <span>Search API Calls/Day: {searchQueriesPerDay}/day</span>
          <input type="range" min={0} max={500} step={10} value={searchQueriesPerDay} onChange={(e) => setSearchQueriesPerDay(Number(e.target.value))} className="w-full" />
        </label>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {breakdown.lines.map((line) => (
          <div key={line.service} className="rounded-2xl border border-slate-200 bg-white p-5 space-y-2.5 shadow-xs">
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="text-xs font-bold uppercase tracking-wider text-indigo-600">{line.category}</div>
                <div className="text-base font-bold text-slate-900">{line.service}</div>
              </div>
              <div className="font-mono text-lg font-extrabold text-slate-900">${line.monthlyCost.toFixed(2)}</div>
            </div>
            <div className="text-xs text-slate-600 font-mono">{line.quotaLabel}</div>
            <div className="w-full h-2 rounded-full bg-slate-100 overflow-hidden">
              <div className="h-full bg-indigo-600 rounded-full" style={{ width: `${line.quotaPct}%` }} />
            </div>
            <div className="flex items-center justify-between text-[11px] text-slate-500">
              <span>{line.notes}</span>
              <span className="font-mono font-bold text-slate-700">{line.quotaPct}% quota</span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
