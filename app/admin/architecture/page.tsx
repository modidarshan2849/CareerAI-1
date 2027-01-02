"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { ReliabilityAccuracyCard } from "@/components/admin/ReliabilityAccuracyCard";
import type {
  ArchitectureScheduleConfig,
  ConfigRecommendation,
  KvDailyUsageStats,
} from "@/lib/architectureConfig";

interface ArchResponse {
  ok: boolean;
  kvBound: boolean;
  config: ArchitectureScheduleConfig;
  stats: KvDailyUsageStats;
  recommendation: ConfigRecommendation;
  laneSnapshots: Record<string, any>;
  utcNow: string;
}

const FAILOVER_MATRIX = [
  {
    subsystem: "Job Catalog Read (/api/jobs/verified)",
    primary: "Cloudflare Workers KV (JOBS_FAILOVER_KV shards 0..5)",
    fallback: "Supabase Postgres (verified_jobs via service role)",
    emergency: "Browser localStorage + SSR initialJobs",
    laneKey: "Snapshot-Refresh",
  },
  {
    subsystem: "Job Discovery & Ingestion",
    primary: "ATS-Portfolio (/api/jobs/sync-portfolio — Greenhouse/Lever/Ashby)",
    fallback: "Live-Discovery (/api/jobs/live-sync — Serper web tracks)",
    emergency: "Manual Refresh & Sync Jobs on /dashboard",
    laneKey: "ATS-Portfolio",
  },
  {
    subsystem: "Description & Salary Hydration",
    primary: "Bulk-Hydrate-Agent (GitHub Actions · Every 4h · $0 · ?content=true)",
    fallback: "Worker Hydrate-Descriptions (/api/jobs/hydrate-descriptions?limit=15)",
    emergency: "On-Click Single-Job Hydration & /apply/[id] On-Demand Fetch",
    laneKey: "Bulk-Hydrate-Agent",
  },
  {
    subsystem: "Link & Expiry Hygiene",
    primary: "Sweep-Active (/api/jobs/sweep-active)",
    fallback: "Auto-Heal 38 Gates (/api/admin/heal-gates)",
    emergency: "Hygiene-Alerts (/api/cron/sync-jobs)",
    laneKey: "Auto-Heal-26-Gates",
  },
  {
    subsystem: "38-Gate Agent Fleet & Canary CI (G32–G38)",
    primary: "Manager Orchestrator (SRE, Hygiene, SEO, UI, Employer Growth · Daily GH Actions)",
    fallback: "Cloudflare Canary CI (0% -> 10% Smoke -> 100% / Auto-Rollback)",
    emergency: "Clean-Slate Gemini PR Reviewer + Tier-0 Safe Auto-Merge",
    laneKey: "Auto-Heal-26-Gates",
  },
  {
    subsystem: "Telemetry & Schedule Config",
    primary: "Consolidated KV Key (ops:architecture:* + cron:lane:*)",
    fallback: "Supabase api_usage_logs",
    emergency: "In-memory defaults (graceful 429 skip)",
    laneKey: "Hygiene-Alerts",
  },
];

const PLATFORM_QUOTAS = [
  {
    platform: "Cloudflare Workers (Requests)",
    freeLimit: "100,000 / day",
    paidRate: "$5/mo (10M/mo, +$0.30/M)",
    freeCapacity: "~15,000–25,000 visits/day",
    cost5kDau: "$5.00 / mo (bundle)",
  },
  {
    platform: "Cloudflare Workers (CPU Time)",
    freeLimit: "10 ms CPU / request",
    paidRate: "Included in $5/mo (30M CPU-ms, +$0.02/M)",
    freeCapacity: "~2,000–5,000 DAU (pre-built KV)",
    cost5kDau: "Included",
  },
  {
    platform: "Cloudflare KV (Writes / put)",
    freeLimit: "1,000 / day (resets 00:00 UTC)",
    paidRate: "Included in $5/mo (1M/mo, +$5.00/M)",
    freeCapacity: "Cron-driven (~250 puts/day throttled)",
    cost5kDau: "Included",
  },
  {
    platform: "Cloudflare KV (Reads / get)",
    freeLimit: "100,000 / day; 1 GB storage",
    paidRate: "Included in $5/mo (10M/mo, +$0.50/M)",
    freeCapacity: "~20,000–30,000 DAU",
    cost5kDau: "Included",
  },
  {
    platform: "Supabase (Postgres + Auth)",
    freeLimit: "50K MAU; 500 MB DB; 5 GB egress",
    paidRate: "$25/mo Pro (100K MAU, 8 GB DB, 250 GB egress)",
    freeCapacity: "~2,500–5,000 MAU",
    cost5kDau: "$25.00 / mo",
  },
  {
    platform: "GitHub (Actions & Repo)",
    freeLimit: "2,000 min/mo (private)",
    paidRate: "$4/user/mo Team (3,000 min/mo)",
    freeCapacity: "CI/CD only (0 min on local wrangler deploy)",
    cost5kDau: "$0.00 – $4.00 / mo",
  },
];

function estimateLocalPuts(cfg: ArchitectureScheduleConfig): number {
  const perDay = (m: number) => Math.floor(1440 / Math.max(5, m));
  return (
    perDay(cfg.snapshotIntervalMin) * 6 +
    perDay(cfg.autoHealIntervalMin) +
    perDay(cfg.liveDiscoveryIntervalMin) +
    perDay(cfg.atsPortfolioIntervalMin) +
    perDay(cfg.hydrateIntervalMin) +
    perDay(cfg.hygieneIntervalMin) +
    perDay(cfg.sweepIntervalMin) +
    2
  );
}

export default function AdminArchitecturePage() {
  const [data, setData] = useState<ArchResponse | null>(null);
  const [overviewChecks, setOverviewChecks] = useState<any[]>([]);
  const [userExpectedActual, setUserExpectedActual] = useState<Array<{ email: string; expectedJobs: number; actualJobs: number; delta: number; usExpected?: number; usActual?: number; ukExpected?: number; ukActual?: number; accuracyPct?: number; preferencesSummary?: string }>>([]);
  const [countryValidation, setCountryValidation] = useState<{
    usPct: string;
    usValid: number;
    usTotal: number;
    gbPct: string;
    gbValid: number;
    gbTotal: number;
  }>({ usPct: "0.0", usValid: 0, usTotal: 0, gbPct: "0.0", gbValid: 0, gbTotal: 0 });

  const [draft, setDraft] = useState<ArchitectureScheduleConfig | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [banner, setBanner] = useState<string | null>(null);

  const loadData = async () => {
    setLoading(true);
    try {
      const headers: Record<string, string> = {};
      try {
        const supabase = createClient();
        const { data: sessionData } = await supabase.auth.getSession();
        const token = sessionData.session?.access_token;
        if (token) headers.Authorization = "Bearer " + token;
      } catch {}
      const res = await fetch("/api/admin/architecture", {
        cache: "no-store",
        credentials: "include",
        headers,
      });
      const json = await res.json();
      (async () => {
        try {
          let ovRes = await fetch("/api/admin/overview", {
            cache: "no-store",
            credentials: "include",
            headers,
          });
          if (ovRes.status === 502 || ovRes.status === 503 || ovRes.status === 504) {
            await new Promise((r) => setTimeout(r, 800));
            ovRes = await fetch("/api/admin/overview", {
              cache: "no-store",
              credentials: "include",
              headers,
            });
          }
          if (ovRes.ok) {
            const j = await ovRes.json();
            if (Array.isArray(j?.validationChecks)) setOverviewChecks(j.validationChecks);
            if (Array.isArray(j?.userExpectedActualByEmail)) setUserExpectedActual(j.userExpectedActualByEmail);
          }
        } catch {}
      })();
      Promise.all([
        fetch("/api/jobs/verified?country=US&page=0&limit=500").then((r) => (r.ok ? r.json() : [])).catch(() => []),
        fetch("/api/jobs/verified?country=GB&page=0&limit=500").then((r) => (r.ok ? r.json() : [])).catch(() => []),
      ]).then(([usRows, gbRows]) => {
        const calcCountry = (rows: any[]) => {
          const list = Array.isArray(rows) ? rows : [];
          const valid = list.filter((j) => Boolean(j?.title && j?.company && j?.url)).length;
          const total = list.length;
          const pct = total > 0 ? ((valid / total) * 100).toFixed(1) : "0.0";
          return { pct, valid, total };
        };
        const us = calcCountry(usRows);
        const gb = calcCountry(gbRows);
        setCountryValidation({
          usPct: us.pct,
          usValid: us.valid,
          usTotal: us.total,
          gbPct: gb.pct,
          gbValid: gb.valid,
          gbTotal: gb.total,
        });
      });
      if (json?.ok) {
        setData(json);
        setDraft(json.config);
      } else {
        setBanner(`Error loading architecture data: ${json?.error || res.status}`);
      }
    } catch (e: any) {
      setBanner(`Network error: ${e?.message || e}`);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const saveConfig = async (cfgToSave: ArchitectureScheduleConfig) => {
    setSaving(true);
    setBanner(null);
    try {
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      try {
        const supabase = createClient();
        const { data: sessionData } = await supabase.auth.getSession();
        const token = sessionData.session?.access_token;
        if (token) headers.Authorization = "Bearer " + token;
      } catch {}
      const res = await fetch("/api/admin/architecture", {
        method: "POST",
        credentials: "include",
        headers,
        body: JSON.stringify(cfgToSave),
      });
      const json = await res.json();
      if (json?.ok) {
        setBanner("Schedule configuration saved to KV. Active on next 5-minute cron tick.");
        await loadData();
      } else {
        setBanner(`Save failed: ${json?.error || res.status}`);
      }
    } catch (e: any) {
      setBanner(`Save error: ${e?.message || e}`);
    } finally {
      setSaving(false);
    }
  };

  if (loading && !data) {
    return (
      <div className="min-h-screen bg-slate-950 text-slate-100 p-8">
        <p className="text-slate-400">Loading CareerAI Architecture & Quota Command Center...</p>
      </div>
    );
  }

  const stats = data?.stats;
  const rec = data?.recommendation;
  const limit = draft?.dailyKvPutLimit || 1000;
  const todayPct = Math.min(100, Math.round(((stats?.todayPuts || 0) / limit) * 100));
  const yestPct = Math.min(100, Math.round(((stats?.yesterdayPuts || 0) / limit) * 100));
  const archValidationPassed = overviewChecks.filter((c: any) => Boolean(c?.passed)).length;
  const archValidationTotal = overviewChecks.length;
  const validationPassPct =
    archValidationTotal > 0 ? ((archValidationPassed / archValidationTotal) * 100).toFixed(1) : "0.0";
  const draftProjected = draft ? estimateLocalPuts(draft) : 0;

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 p-6 md:p-8 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">CareerAI Architecture &amp; Quota Command Center</h1>
          <p className="text-sm text-slate-400">
            Multi-lane failover visibility, Today vs. Yesterday (UTC) KV write tracking, and live schedule controls.
          </p>
        </div>
        <div className="flex items-center gap-3 text-sm">
          <Link href="/admin" className="px-3 py-1.5 rounded bg-slate-800 hover:bg-slate-700">Admin Home</Link>
          <Link href="/admin/telemetry" className="px-3 py-1.5 rounded bg-slate-800 hover:bg-slate-700">Telemetry</Link>
          <Link href="/admin/tasks" className="px-3 py-1.5 rounded bg-slate-800 hover:bg-slate-700">Ops Tasks</Link>
          <button
            onClick={loadData}
            className="px-3 py-1.5 rounded bg-indigo-600 hover:bg-indigo-500 font-medium"
          >
            Refresh
          </button>
        </div>
      </div>

        <div className="mb-4 rounded-xl border border-slate-700/80 bg-slate-900/70 p-4 text-sm">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-300">
              Expected vs. Actual Jobs — Top 5 Users by Email
            </span>
            <span className="text-xs font-semibold text-emerald-300">
              Gate Pass: {validationPassPct}% ({archValidationPassed}/{archValidationTotal})
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-800 text-slate-400">
                  <th className="py-1.5 pr-4">User Email</th>
                  <th className="py-1.5 px-3">Expected</th>
                  <th className="py-1.5 px-3">Actual</th>
                  <th className="py-1.5 px-3">US (Exp/Act)</th>
                  <th className="py-1.5 px-3">UK (Exp/Act)</th>
                  <th className="py-1.5 px-3">Delta</th>
                  <th className="py-1.5 px-3">Accuracy %</th>
                  <th className="py-1.5 pl-3">Active Preferences</th>
                </tr>
              </thead>
              <tbody>
                {userExpectedActual.slice(0, 5).map((row) => (
                  <tr key={row.email} className="border-b border-slate-800/60 text-slate-200">
                    <td className="py-1.5 pr-4 font-mono">{row.email}</td>
                    <td className="py-1.5 px-3 font-mono">{row.expectedJobs}</td>
                    <td className="py-1.5 px-3 font-mono">{row.actualJobs}</td>
                    <td className="py-1.5 px-3 font-mono text-slate-300">{row.usExpected ?? "—"} / {row.usActual ?? "—"}</td>
                    <td className="py-1.5 px-3 font-mono text-slate-300">{row.ukExpected ?? "—"} / {row.ukActual ?? "—"}</td>
                    <td className="py-1.5 px-3 font-mono font-semibold text-amber-300">{row.delta}</td>
                    <td className="py-1.5 px-3 font-mono font-semibold text-emerald-300">{typeof row.accuracyPct === "number" ? `${row.accuracyPct.toFixed(1)}%` : "—"}</td>
                    <td className="py-1.5 pl-3 text-slate-300">{row.preferencesSummary || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
        {/* AUTOMATION_HEALTH_VISUAL_V1 */}
        <div className="rounded-2xl border border-slate-800 bg-slate-900/90 p-5 shadow-lg">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <div>
              <h2 className="text-base font-bold text-white">End-to-End Automation Health Map</h2>
              <p className="text-xs text-slate-400">
                Single-glance status of all automated Cloudflare cron lanes and KV failover. Green tick = fully automated &amp; healthy; red cross = manual check guide shown.
              </p>
            </div>
            <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-xs font-semibold text-emerald-300">
              Cron: */5 * * * * (Zero-Touch)
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {[
              { key: "Live-Discovery", label: "Live Discovery", cadence: "Every 30m (:00/:30)", maxAgeMin: 75, fix: "Run POST /api/jobs/live-sync or check Serper quota." },
              { key: "ATS-Portfolio", label: "ATS Portfolio", cadence: "Every 30m (:05/:35)", maxAgeMin: 75, fix: "Run GET /api/jobs/sync-portfolio to refresh ATS boards." },
              { key: "Snapshot-Refresh", label: "KV Snapshot", cadence: "Every 60m (:10)", maxAgeMin: 120, fix: "Verify JOBS_FAILOVER_KV binding and run /api/admin/heal-gates." },
              { key: "Auto-Heal-26-Gates", label: "Auto-Heal 38 Gates", cadence: "Every 15m (:15/:45)", maxAgeMin: 45, fix: "Trigger GET /api/admin/heal-gates to clear stale gates." },
              { key: "Hydrate-Descriptions", label: "Hydrate Descriptions", cadence: "Every 60m (:20)", maxAgeMin: 120, fix: "Trigger POST /api/jobs/hydrate-descriptions (short-circuits at 0 placeholders)." },
              { key: "Bulk-Hydrate-Agent", label: "Bulk Hydrate Agent", cadence: "Every 4h (:15 UTC · GH Actions, $0)", maxAgeMin: 300, fix: "Open GitHub Actions -> CareerAI Bulk ATS Hydration Agent -> Run workflow (or npm run agent:hydrate)." },
              { key: "Sweep-Active", label: "Sweep Active", cadence: "Every 60m (:25)", maxAgeMin: 120, fix: "Trigger GET /api/jobs/sweep-active to prune expired roles." },
              { key: "Hygiene-Alerts", label: "Hygiene Alerts", cadence: "Every 60m (:55)", maxAgeMin: 120, fix: "Trigger GET /api/cron/sync-jobs; verify worker-entry.ts :55 slot." },
              { key: "__KV__", label: "KV Failover Binding", cadence: "Always On", maxAgeMin: 9999, fix: "Check wrangler.jsonc JOBS_FAILOVER_KV namespace binding." },
            ].map((item) => {
              const snap = item.key === "__KV__" ? null : data?.laneSnapshots?.[item.key];
              const lastIso = snap?.ranAt || snap?.timestamp || snap?.updatedAt || null;
              const ageMin = lastIso ? Math.round((Date.now() - Date.parse(lastIso)) / 60000) : null;
              const isHealthy =
                item.key === "__KV__"
                  ? Boolean(data?.kvBound)
                  : Boolean(snap && (snap.ok !== false && (snap.status === 200 || snap.status === undefined)) && (ageMin === null || ageMin <= item.maxAgeMin));
              return (
                <div
                  key={item.key}
                  className={`rounded-xl border p-3.5 transition ${
                    isHealthy
                      ? "border-emerald-500/30 bg-emerald-950/20"
                      : "border-rose-500/40 bg-rose-950/30"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-sm font-semibold text-white">{item.label}</div>
                      <div className="text-[11px] text-slate-400">{item.cadence}</div>
                    </div>
                    <span
                      className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                        isHealthy
                          ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/40"
                          : "bg-rose-500/20 text-rose-300 border border-rose-500/40"
                      }`}
                      title={isHealthy ? "Automated & Healthy" : "Needs Attention"}
                    >
                      {isHealthy ? "✓" : "✗"}
                    </span>
                  </div>
                  <div className="mt-2 text-[11px] font-mono text-slate-300">
                    {item.key === "__KV__"
                      ? data?.kvBound ? "Bound & Active" : "Not Bound"
                      : ageMin !== null ? `Last run: ${ageMin}m ago` : item.key === "Bulk-Hydrate-Agent" ? "Awaiting 1st live run" : "Awaiting next cron tick"}
                  </div>
                  {item.key === "Bulk-Hydrate-Agent" && (
                    <div className="mt-1 space-y-1 text-[10px] font-mono text-slate-400">
                      {snap?.detail && <div className="truncate" title={snap.detail}>{snap.detail}</div>}
                      <a
                        href="https://github.com/modidarshan2849/CareerAI-1/actions/workflows/bulk-hydrate-agent.yml"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-block text-indigo-300 hover:underline"
                      >
                        GitHub Actions Workflow ↗
                      </a>
                    </div>
                  )}
                  {!isHealthy && (
                    <div className="mt-2 rounded-lg border border-rose-500/30 bg-rose-950/50 p-2 text-[11px] text-rose-200">
                      <span className="font-semibold">Manual Check: </span>
                      {item.fix}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
<ReliabilityAccuracyCard />

      {banner && (
        <div className="p-3 rounded-lg bg-slate-900 border border-indigo-500/40 text-sm text-indigo-200">
          {banner}
        </div>
      )}

      {/* Auto-Advisor Banner */}
      {rec && (
        <div
          className={`p-4 rounded-xl border flex flex-wrap items-center justify-between gap-4 ${
            rec.status === "critical"
              ? "bg-red-950/40 border-red-500/50"
              : rec.status === "warning"
              ? "bg-amber-950/40 border-amber-500/50"
              : "bg-emerald-950/30 border-emerald-500/40"
          }`}
        >
          <div>
            <div className="text-xs uppercase tracking-wider font-semibold opacity-80">
              Auto-Advisor Status: {rec.status.toUpperCase()}
            </div>
            <p className="text-sm mt-1">{rec.reason}</p>
          </div>
          {rec.suggestedConfig && (
            <button
              disabled={saving}
              onClick={() => saveConfig(rec.suggestedConfig!)}
              className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-sm font-semibold"
            >
              {saving ? "Applying..." : `Apply Suggested Config (~${rec.suggestedDailyPuts} puts/day)`}
            </button>
          )}
        </div>
      )}

      {/* Today vs Yesterday KV Usage */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="p-5 rounded-xl bg-slate-900 border border-slate-800 space-y-3">
          <div className="flex justify-between items-center">
            <h2 className="font-semibold">Today&apos;s KV Writes ({stats?.todayDateUtc || "UTC"})</h2>
            <span className="text-sm font-mono">
              {stats?.todayPuts || 0} / {limit} ({todayPct}%)
            </span>
          </div>
          <div className="w-full h-3 bg-slate-800 rounded-full overflow-hidden">
            <div
              className={`h-full ${todayPct >= 85 ? "bg-red-500" : todayPct >= 65 ? "bg-amber-500" : "bg-emerald-500"}`}
              style={{ width: `${todayPct}%` }}
            />
          </div>
          <div className="text-xs text-slate-400 flex flex-wrap gap-2">
            {Object.entries(stats?.todayByLane || {}).length === 0 ? (
              <span>No tracked KV writes yet today (resets 00:00 UTC).</span>
            ) : (
              Object.entries(stats?.todayByLane || {}).map(([lane, count]) => (
                <span key={lane} className="px-2 py-0.5 rounded bg-slate-800 font-mono">
                  {lane}: {count}
                </span>
              ))
            )}
          </div>
        </div>

        <div className="p-5 rounded-xl bg-slate-900 border border-slate-800 space-y-3">
          <div className="flex justify-between items-center">
            <h2 className="font-semibold">Yesterday&apos;s KV Writes ({stats?.yesterdayDateUtc || "UTC"})</h2>
            <span className="text-sm font-mono">
              {stats?.yesterdayPuts || 0} / {limit} ({yestPct}%)
            </span>
          </div>
          <div className="w-full h-3 bg-slate-800 rounded-full overflow-hidden">
            <div
              className={`h-full ${yestPct >= 85 ? "bg-red-500" : yestPct >= 65 ? "bg-amber-500" : "bg-sky-500"}`}
              style={{ width: `${yestPct}%` }}
            />
          </div>
          <div className="text-xs text-slate-400 flex flex-wrap gap-2">
            {Object.entries(stats?.yesterdayByLane || {}).length === 0 ? (
              <span>No recorded writes for previous UTC day.</span>
            ) : (
              Object.entries(stats?.yesterdayByLane || {}).map(([lane, count]) => (
                <span key={lane} className="px-2 py-0.5 rounded bg-slate-800 font-mono">
                  {lane}: {count}
                </span>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Live Supabase Catalog Reads Toggle (Lane-X vs KV-Only) */}
      {draft && (
        <div className="p-5 rounded-xl bg-slate-900 border border-slate-800 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1 max-w-2xl">
            <div className="flex items-center gap-2.5">
              <h2 className="font-semibold text-base">Supabase Catalog Reads</h2>
              <span
                className={`px-2.5 py-0.5 rounded-full text-xs font-bold ${
                  (draft.supabaseReadMode || "lane-x") !== "off"
                    ? "bg-emerald-950 text-emerald-300 border border-emerald-500/40"
                    : "bg-slate-800 text-slate-300 border border-slate-700"
                }`}
              >
                {(draft.supabaseReadMode || "lane-x") === "off"
                  ? "OFF (KV-Only Failover)"
                  : (draft.supabaseReadMode || "lane-x") === "primary"
                  ? "ON (Primary)"
                  : "ON (Lane-X Recommended)"}
              </span>
            </div>
            <p className="text-xs text-slate-400">
              In <strong>Lane-X</strong> mode, <code>/dashboard</code> SSR queries Supabase Postgres directly for the newest jobs while <code>/api/jobs/verified</code> serves KV shards + delta buffer first to stay safely within Supabase&apos;s 5 GB Free egress limit. Toggle anytime without redeploying.
            </p>
          </div>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              disabled={saving}
              onClick={() => {
                const currentlyOn = (draft.supabaseReadMode || "lane-x") !== "off";
                const nextMode = currentlyOn ? "off" : "lane-x";
                const updated = { ...draft, supabaseReadMode: nextMode as "lane-x" | "off" };
                setDraft(updated);
                saveConfig(updated);
              }}
              className={`px-4 py-2 rounded-lg text-sm font-semibold transition disabled:opacity-50 ${
                (draft.supabaseReadMode || "lane-x") !== "off"
                  ? "bg-amber-600 hover:bg-amber-500 text-white"
                  : "bg-emerald-600 hover:bg-emerald-500 text-white"
              }`}
            >
              {saving
                ? "Updating..."
                : (draft.supabaseReadMode || "lane-x") !== "off"
                ? "Turn Off (Switch to KV-Only)"
                : "Turn On (Enable Lane-X)"}
            </button>
          </div>
        </div>
      )}

      {(data as any)?.stats?.lastError && (
        <div className="p-3.5 sm:p-4 rounded-xl bg-amber-950/50 border border-amber-500/40 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div>
            <span className="font-bold text-amber-300">Latest Guard / Lane Event: </span>
            <span className="font-mono text-amber-200">{(data as any).stats.lastError.lane}</span>
            <span className="text-amber-100/90"> — {(data as any).stats.lastError.message}</span>
          </div>
          <span className="font-mono text-[11px] text-amber-300/80">{(data as any).stats.lastError.at}</span>
        </div>
      )}

      {/* Daily Catalog Usage & "From Today" Aggregated Overuse View */}
      {draft && (
        <div className="p-4 sm:p-5 rounded-xl bg-slate-900 border border-slate-800 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-semibold text-base sm:text-lg">Daily Supabase Catalog Usage &amp; From-Today View</h2>
              <p className="text-xs text-slate-400">
                Aggregated from today (<code>{(data as any)?.catalogUsage?.fromTodayUtc || new Date().toISOString().slice(0, 10) + "T00:00:00Z"}</code>) against Supabase&apos;s 5 GB Free monthly egress limit.
              </p>
            </div>
            <span
              className={`px-2.5 py-1 rounded-full text-xs font-bold ${
                (data as any)?.catalogUsage?.isOveruse
                  ? "bg-rose-950 text-rose-300 border border-rose-500/40"
                  : "bg-emerald-950 text-emerald-300 border border-emerald-500/40"
              }`}
            >
              {(data as any)?.catalogUsage?.isOveruse ? "Overuse Alert (From Today)" : "Within Daily Budget"}
            </span>
          </div>

          {(data as any)?.catalogUsage?.isOveruse && (
            <div className="rounded-xl border border-rose-500/40 bg-rose-950/50 p-3.5 space-y-2">
              <div className="text-xs sm:text-sm font-bold text-rose-200">
                From Today Aggregated View — Overuse Detected
              </div>
              <ul className="list-disc pl-5 text-xs text-rose-100/90 space-y-1">
                {((data as any)?.catalogUsage?.overuseReasons || []).map((r: string, idx: number) => (
                  <li key={idx}>{r}</li>
                ))}
              </ul>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="rounded-xl bg-slate-950/80 border border-slate-800 p-3.5">
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">From Today Egress</div>
              <div className="mt-1 text-xl font-extrabold tabular-nums text-white">
                {Number((data as any)?.catalogUsage?.todayMb ?? 0).toFixed(2)} MB
              </div>
              <div className="mt-0.5 text-[11px] text-slate-400">
                {Number((data as any)?.catalogUsage?.todayUsagePct ?? 0).toFixed(1)}% of ~{Number((data as any)?.catalogUsage?.dailyBudgetMb ?? 170.7).toFixed(1)} MB/day
              </div>
            </div>

            <div className="rounded-xl bg-slate-950/80 border border-slate-800 p-3.5">
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Catalog Reads Today</div>
              <div className="mt-1 text-xl font-extrabold tabular-nums text-indigo-300">
                {Number((data as any)?.catalogUsage?.todayReads ?? 0).toLocaleString()}
              </div>
              <div className="mt-0.5 text-[11px] text-slate-400">
                {Number((data as any)?.catalogUsage?.todayRows ?? 0).toLocaleString()} rows returned
              </div>
            </div>

            <div className="rounded-xl bg-slate-950/80 border border-slate-800 p-3.5">
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Projected Monthly</div>
              <div
                className={`mt-1 text-xl font-extrabold tabular-nums ${
                  (data as any)?.catalogUsage?.isOveruse ? "text-rose-300" : "text-emerald-300"
                }`}
              >
                {Number((data as any)?.catalogUsage?.projectedMonthlyGb ?? 0).toFixed(2)} GB
              </div>
              <div className="mt-0.5 text-[11px] text-slate-400">
                vs. {Number((data as any)?.catalogUsage?.monthlyLimitGb ?? 5).toFixed(1)} GB Free tier
              </div>
            </div>

            <div className="rounded-xl bg-slate-950/80 border border-slate-800 p-3.5">
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Active Read Lane</div>
              <div className="mt-1 text-base font-extrabold text-slate-100">
                {(draft.supabaseReadMode || "lane-x") === "off"
                  ? "KV-Only Failover"
                  : (draft.supabaseReadMode || "lane-x") === "primary"
                  ? "Supabase Primary"
                  : "Lane-X (SSR + KV)"}
              </div>
              <div className="mt-0.5 text-[11px] text-slate-400">
                {(data as any)?.catalogUsage?.isOveruse ? "Consider switching to KV-Only" : "KV shard + delta buffer protected"}
              </div>
            </div>
          </div>

          <div className="overflow-x-auto rounded-xl border border-slate-800">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-950 text-slate-400 uppercase tracking-wider">
                <tr>
                  <th className="px-3 py-2">UTC Date</th>
                  <th className="px-3 py-2">Reads</th>
                  <th className="px-3 py-2">Rows</th>
                  <th className="px-3 py-2">Egress (MB)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80 text-slate-200">
                {(((data as any)?.catalogUsage?.dailyHistory as any[]) || []).map((day: any, i: number) => (
                  <tr key={day.dateUtc || i} className={i === 0 ? "bg-indigo-950/20 font-medium" : ""}>
                    <td className="px-3 py-2 whitespace-nowrap font-mono">{day.dateUtc}{i === 0 ? " (Today)" : ""}</td>
                    <td className="px-3 py-2 whitespace-nowrap font-mono">{Number(day.reads || 0).toLocaleString()}</td>
                    <td className="px-3 py-2 whitespace-nowrap font-mono">{Number(day.rowsReturned || 0).toLocaleString()}</td>
                    <td className="px-3 py-2 whitespace-nowrap font-mono">{(Number(day.approxBytes || 0) / (1024 * 1024)).toFixed(2)} MB</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Editable Schedule Configuration */}
      {draft && (
        <div className="p-5 rounded-xl bg-slate-900 border border-slate-800 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-semibold text-lg">Live Cron Schedule &amp; Quota Guard Configuration</h2>
              <p className="text-xs text-slate-400">
                Projected daily KV writes with current settings:{" "}
                <strong className={draftProjected > draft.dailyKvPutSoftCap ? "text-red-400" : "text-emerald-400"}>
                  ~{draftProjected} puts/day
                </strong>{" "}
                (Soft cap: {draft.dailyKvPutSoftCap} / Limit: {draft.dailyKvPutLimit})
              </p>
            </div>
            <button
              disabled={saving}
              onClick={() => saveConfig(draft)}
              className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-sm font-semibold"
            >
              {saving ? "Saving..." : "Save Schedule"}
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-sm">
            <label className="space-y-1">
              <span className="text-slate-400 block">Cloudflare Plan Tier</span>
              <select
                value={draft.planTier}
                onChange={(e) => {
                  const tier = e.target.value === "paid" ? "paid" : "free";
                  setDraft({
                    ...draft,
                    planTier: tier,
                    dailyKvPutLimit: tier === "paid" ? 33000 : 1000,
                    dailyKvPutSoftCap: tier === "paid" ? 30000 : 850,
                  });
                }}
                className="w-full rounded bg-slate-950 border border-slate-700 px-3 py-2"
              >
                <option value="free">Free ($0/mo — 1,000 puts/day)</option>
                <option value="paid">Workers Paid ($5/mo — ~33k puts/day)</option>
              </select>
            </label>

            <label className="space-y-1">
              <span className="text-slate-400 block">Daily KV Put Soft Cap</span>
              <input
                type="number"
                value={draft.dailyKvPutSoftCap}
                onChange={(e) => setDraft({ ...draft, dailyKvPutSoftCap: Number(e.target.value) || 850 })}
                className="w-full rounded bg-slate-950 border border-slate-700 px-3 py-2"
              />
            </label>

            {(
              [
                ["snapshotIntervalMin", "Snapshot-Refresh (min)"],
                ["autoHealIntervalMin", "Auto-Heal 38 Gates (min)"],
                ["liveDiscoveryIntervalMin", "Live-Discovery (min)"],
                ["atsPortfolioIntervalMin", "ATS-Portfolio (min)"],
                ["hydrateIntervalMin", "Hydrate-Descriptions (min)"],
                ["hygieneIntervalMin", "Hygiene-Alerts (min)"],
                ["sweepIntervalMin", "Sweep-Active (min)"],
              ] as Array<[keyof ArchitectureScheduleConfig, string]>
            ).map(([key, label]) => (
              <label key={key} className="space-y-1">
                <span className="text-slate-400 block">{label}</span>
                <select
                  value={Number(draft[key])}
                  onChange={(e) => setDraft({ ...draft, [key]: Number(e.target.value) })}
                  className="w-full rounded bg-slate-950 border border-slate-700 px-3 py-2"
                >
                  {[5, 10, 15, 30, 60, 120, 180].map((m) => (
                    <option key={m} value={m}>Every {m}m</option>
                  ))}
                </select>
              </label>
            ))}
          </div>
        </div>
      )}

      {/* Multi-Lane Failover Matrix */}
      <div className="p-5 rounded-xl bg-slate-900 border border-slate-800 space-y-3 overflow-x-auto">
        <h2 className="font-semibold text-lg">Multi-Lane Failover Architecture</h2>
        <table className="w-full text-left text-sm border-collapse">
          <thead>
            <tr className="border-b border-slate-800 text-slate-400">
              <th className="py-2 pr-4">Subsystem</th>
              <th className="py-2 pr-4">Lane 1 (Primary)</th>
              <th className="py-2 pr-4">Lane 2 (Fallback)</th>
              <th className="py-2 pr-4">Lane 3 (Emergency)</th>
              <th className="py-2">Live Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/70">
            {FAILOVER_MATRIX.map((row) => {
              const snap = data?.laneSnapshots?.[row.laneKey];
              const ok = snap ? snap.ok !== false : null;
              return (
                <tr key={row.subsystem}>
                  <td className="py-2.5 pr-4 font-medium">{row.subsystem}</td>
                  <td className="py-2.5 pr-4 text-slate-300">{row.primary}</td>
                  <td className="py-2.5 pr-4 text-slate-300">{row.fallback}</td>
                  <td className="py-2.5 pr-4 text-slate-400">{row.emergency}</td>
                  <td className="py-2.5">
                    {ok === null ? (
                      <span className="px-2 py-0.5 rounded bg-slate-800 text-slate-400 text-xs">No data</span>
                    ) : ok ? (
                      <span className="px-2 py-0.5 rounded bg-emerald-950 text-emerald-300 text-xs">
                        Healthy ({snap?.status || 200})
                      </span>
                    ) : (
                      <span className="px-2 py-0.5 rounded bg-red-950 text-red-300 text-xs">
                        Error ({snap?.status || 500})
                      </span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Platform Quotas & 5,000 DAU Cost Table */}
      <div className="p-5 rounded-xl bg-slate-900 border border-slate-800 space-y-3 overflow-x-auto">
        <h2 className="font-semibold text-lg">Platform Free Limits, Overages &amp; 5,000 DAU Sustainability</h2>
        <table className="w-full text-left text-sm border-collapse">
          <thead>
            <tr className="border-b border-slate-800 text-slate-400">
              <th className="py-2 pr-4">Platform / Resource</th>
              <th className="py-2 pr-4">Free Allowance</th>
              <th className="py-2 pr-4">Paid Tier &amp; Overage Rate</th>
              <th className="py-2 pr-4">Sustainable on Free</th>
              <th className="py-2">Est. Cost at 5,000 DAU</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/70">
            {PLATFORM_QUOTAS.map((q) => (
              <tr key={q.platform}>
                <td className="py-2.5 pr-4 font-medium">{q.platform}</td>
                <td className="py-2.5 pr-4 text-slate-300">{q.freeLimit}</td>
                <td className="py-2.5 pr-4 text-slate-300">{q.paidRate}</td>
                <td className="py-2.5 pr-4 text-slate-400">{q.freeCapacity}</td>
                <td className="py-2.5 font-mono text-emerald-300">{q.cost5kDau}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
