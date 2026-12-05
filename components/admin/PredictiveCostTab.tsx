"use client";

import React, { useMemo, useState } from "react";

export interface LiveTelemetryInput {
  totalJobsCount?: number;
  activeJobsCount?: number;
  expiredJobsCount?: number;
  registeredUsersCount?: number;
  active24hUsersCount?: number;
  estimatedDbGb?: number;
  estMonthlyVisits?: number;
  estMau?: number;
  estDailyAlerts?: number;
  estDailySearchCalls?: number;
  portfolioBoardCount?: number;
}

interface CostLine {
  service: string;
  category: string;
  currentFreeCost: number;
  projectedCost: number;
  quotaLabel: string;
  quotaPct: number;
  notes: string;
}

export function PredictiveCostTab({ live }: { live?: LiveTelemetryInput }) {
  const [growthMultiplier, setGrowthMultiplier] = useState<number>(1);
  const [computeTier, setComputeTier] = useState<"micro" | "small" | "medium">("micro");

  const actualDbGb = live?.estimatedDbGb ?? 0.114;
  const actualUsers = live?.registeredUsersCount ?? 0;
  const actualMau = Math.max(actualUsers, live?.estMau ?? actualUsers);
  const actualMonthlyVisits = live?.estMonthlyVisits ?? 0;
  const actualDailyAlerts = live?.estDailyAlerts ?? 0;
  const actualDailySearchCalls = live?.estDailySearchCalls ?? 0;
  const activeJobs = live?.activeJobsCount ?? 0;
  const expiredJobs = live?.expiredJobsCount ?? 0;
  const boardsCount = live?.portfolioBoardCount ?? 0;

  const breakdown = useMemo(() => {
    const dbSizeGb = Number((actualDbGb * Math.sqrt(growthMultiplier)).toFixed(3));
    const mauCount = Math.round(actualMau * growthMultiplier);
    const monthlyVisits = Math.round(actualMonthlyVisits * growthMultiplier);
    const dailyAlerts = Math.round(actualDailyAlerts * growthMultiplier);
    const searchQueriesPerDay = Math.round(actualDailySearchCalls * growthMultiplier);

    const uncachedEgressGb = Number(((monthlyVisits * 0.45) / 1024).toFixed(2));
    const cachedEgressGb = Number(((monthlyVisits * 0.35) / 1024).toFixed(2));

    // Current $0 Free-Tier footprint (Supabase Free: 5GB egress, 0.5GB DB; CF Free: 100k req/day; Resend Free: 100/day, 3k/mo)
    const freeTierOverLimit =
      dbSizeGb > 0.5 ||
      uncachedEgressGb + cachedEgressGb > 5 ||
      dailyAlerts > 100 ||
      dailyAlerts * 30 > 3000;

    // Projected paid tier estimate at current or scaled volume
    const supabaseBase = 25;
    const computeGross = computeTier === "micro" ? 10 : computeTier === "small" ? 15 : 60;
    const computeNet = Math.max(0, computeGross - 10);
    const egressOverage = Math.max(0, uncachedEgressGb - 250) * 0.09;
    const cachedEgressOverage = Math.max(0, cachedEgressGb - 250) * 0.03;
    const dbOverage = Math.max(0, dbSizeGb - 8) * 0.125;
    const mauOverage = Math.max(0, mauCount - 100000) * 0.00325;
    const supabaseProjected = Number(
      (supabaseBase + computeNet + egressOverage + cachedEgressOverage + dbOverage + mauOverage).toFixed(2)
    );

    const workerReqs = monthlyVisits * 3;
    const workerReqOverage = Math.max(0, (workerReqs - 10_000_000) / 1_000_000) * 0.3;
    const cpuMs = workerReqs * 4;
    const workerCpuOverage = Math.max(0, (cpuMs - 30_000_000) / 1_000_000) * 0.02;
    const workerProjected = Number(Math.max(5, 5 + workerReqOverage + workerCpuOverage).toFixed(2));

    const monthlyEmails = dailyAlerts * 30;
    const resendProjected = monthlyEmails <= 3000 && dailyAlerts <= 100 ? 0 : 20;

    const monthlySearchCalls = searchQueriesPerDay * 30;
    const searchApiProjected =
      monthlySearchCalls <= 2500 ? 0 : Number((((monthlySearchCalls - 2500) / 1000) * 1).toFixed(2));

    const lines: CostLine[] = [
      {
        service: "Supabase Database & Auth",
        category: "Live Storage & Users",
        currentFreeCost: dbSizeGb <= 0.5 && uncachedEgressGb + cachedEgressGb <= 5 ? 0 : supabaseProjected,
        projectedCost: supabaseProjected,
        quotaLabel: `DB ${dbSizeGb.toFixed(2)} GB (0.5 GB Free / 8 GB Pro) · ${mauCount.toLocaleString()} users · Egress ${(uncachedEgressGb + cachedEgressGb).toFixed(2)} GB`,
        quotaPct: Math.min(100, Math.max(1, Math.round((dbSizeGb / 0.5) * 100))),
        notes: `${activeJobs.toLocaleString()} active + ${expiredJobs.toLocaleString()} archived jobs · ${actualUsers.toLocaleString()} registered accounts`,
      },
      {
        service: "Cloudflare Workers & Cron",
        category: "Live Edge Traffic",
        currentFreeCost: 0,
        projectedCost: workerProjected,
        quotaLabel: `${monthlyVisits.toLocaleString()} est. visits/mo · ${(workerReqs / 1_000_000).toFixed(2)}M Worker reqs/mo`,
        quotaPct: Math.min(100, Math.max(1, Math.round((workerReqs / 3_000_000) * 100))),
        notes: `5-min cron + SSR + ${boardsCount} tracked ATS boards`,
      },
      {
        service: "Resend Alerts & Watchdog",
        category: "Live Alert Rules",
        currentFreeCost: dailyAlerts <= 100 && monthlyEmails <= 3000 ? 0 : 20,
        projectedCost: resendProjected,
        quotaLabel: `${dailyAlerts}/day (${monthlyEmails.toLocaleString()}/mo) across ${actualDailyAlerts} active alert rules`,
        quotaPct: Math.min(100, Math.max(1, Math.round((monthlyEmails / 3000) * 100))),
        notes: "Free up to 100/day & 3,000/mo; $20/mo Pro above free cap",
      },
      {
        service: "Ingestion & Discovery Lanes",
        category: "Live API Telemetry",
        currentFreeCost: 0,
        projectedCost: searchApiProjected,
        quotaLabel: `${searchQueriesPerDay}/day (${monthlySearchCalls.toLocaleString()}/mo) logged events`,
        quotaPct: Math.min(100, Math.max(1, Math.round((monthlySearchCalls / 50000) * 100))),
        notes: "Direct ATS boards & GitHub Actions run at $0",
      },
    ];

    const currentActualSpend = Number(lines.reduce((acc, item) => acc + item.currentFreeCost, 0).toFixed(2));
    const totalProjectedSpend = Number(lines.reduce((acc, item) => acc + item.projectedCost, 0).toFixed(2));
    return { lines, currentActualSpend, totalProjectedSpend, freeTierOverLimit, dbSizeGb, mauCount, monthlyVisits };
  }, [
    actualDbGb,
    actualMau,
    actualMonthlyVisits,
    actualDailyAlerts,
    actualDailySearchCalls,
    activeJobs,
    expiredJobs,
    boardsCount,
    actualUsers,
    growthMultiplier,
    computeTier,
  ]);

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-slate-800 bg-slate-950 p-6 text-white flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="font-mono text-[11px] font-bold uppercase tracking-wider text-emerald-400">
            Live Telemetry Cost &amp; Capacity Model (Zero Manual Sliders Needed)
          </p>
          <h2 className="text-2xl font-extrabold mt-1">
            Current Spend: ${breakdown.currentActualSpend.toFixed(2)}/mo · Paid-Tier Projection: ${breakdown.totalProjectedSpend.toFixed(2)}/mo
          </h2>
          <p className="text-xs text-slate-300 mt-1">
            Pulled live from Supabase: {breakdown.dbSizeGb.toFixed(2)} GB DB · {actualUsers.toLocaleString()} users · {activeJobs.toLocaleString()} active roles · {breakdown.monthlyVisits.toLocaleString()} est. monthly visits.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          {[
            { mult: 1, label: "1x Live" },
            { mult: 5, label: "5x Growth" },
            { mult: 20, label: "20x Scale" },
          ].map((opt) => (
            <button
              key={opt.mult}
              type="button"
              onClick={() => setGrowthMultiplier(opt.mult)}
              className={
                growthMultiplier === opt.mult
                  ? "rounded-lg bg-emerald-600 px-3 py-1.5 font-bold text-white"
                  : "rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 font-semibold text-slate-300"
              }
            >
              {opt.label}
            </button>
          ))}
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
              {tier}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {breakdown.lines.map((line) => (
          <div key={line.service} className="rounded-2xl border border-slate-200 bg-white p-5 space-y-2.5 shadow-xs">
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="text-xs font-bold uppercase tracking-wider text-indigo-600">{line.category}</div>
                <div className="text-base font-bold text-slate-900">{line.service}</div>
              </div>
              <div className="text-right">
                <div className="font-mono text-base font-extrabold text-emerald-700">Now: ${line.currentFreeCost.toFixed(2)}</div>
                <div className="font-mono text-xs text-slate-500">Paid est: ${line.projectedCost.toFixed(2)}/mo</div>
              </div>
            </div>
            <div className="text-xs text-slate-600 font-mono">{line.quotaLabel}</div>
            <div className="w-full h-2 rounded-full bg-slate-100 overflow-hidden">
              <div className="h-full bg-indigo-600 rounded-full" style={{ width: `${line.quotaPct}%` }} />
            </div>
            <div className="flex items-center justify-between text-[11px] text-slate-500">
              <span>{line.notes}</span>
              <span className="font-mono font-bold text-slate-700">{line.quotaPct}% free cap</span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
