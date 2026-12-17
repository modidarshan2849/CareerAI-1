"use client";

import React, { useEffect, useMemo, useState } from "react";
import { createClient } from "@supabase/supabase-js";

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;

interface TelemetryPayload {
  generatedAt: string;
  adminEmail: string;
  kpis: {
    totalJobs: number;
    activeJobs: number;
    archivedJobs: number;
    totalUsers: number;
    activeProSubscribers: number;
    activeTrials: number;
    savedJobsTotal: number;
    activeRoleAlerts: number;
  };
  integrations: Array<{
    name: string;
    status: string;
    latencyMs: number | null;
    keyPreview: string;
  }>;
  laneHeartbeats?: Array<{
    label: string;
    path?: string;
    href?: string;
    cadence: string;
    status: number | null;
    ok: boolean | null;
    durationMs?: number;
    detail?: string;
    lastRunAt?: string;
    ageMin: number | null;
    overdue?: boolean;
  }>;
  hourlyPulse?: Array<{
    hourLabel: string;
    added: number;
    verified: number;
  }>;
  dailySeries: Array<{
    date: string;
    newUsers: number;
    jobsIngested: number;
    jobsExpired?: number;
    netDelta?: number;
  }>;
}

async function parseJsonSafe(res: Response): Promise<any> {
  const text = await res.text();
  const trimmed = text.trim();
  if (!trimmed || trimmed.startsWith("<")) {
    return { error: `HTTP ${res.status} — Server returned HTML instead of JSON. Refresh or sign in again.` };
  }
  try {
    return JSON.parse(trimmed);
  } catch {
    return { error: `HTTP ${res.status} — Invalid JSON response from server.` };
  }
}

export default function AdminTelemetryPage() {
  const supabase = useMemo(() => createClient(supabaseUrl, supabaseAnonKey), []);
  const [data, setData] = useState<TelemetryPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [timeframe, setTimeframe] = useState<"daily" | "weekly" | "monthly">("daily");

  async function loadTelemetry() {
    setLoading(true);
    setError(null);
    try {
      const { data: sessionRes } = await supabase.auth.getSession().catch(() => ({ data: { session: null } }));
      const token = sessionRes?.session?.access_token;

      const res = await fetch("/api/admin/telemetry", {
        credentials: "include",
        cache: "no-store",
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      });
      const json = await parseJsonSafe(res);
      if (!res.ok) {
        setError(json.error || "Access denied.");
      } else {
        setData(json);
      }
    } catch (e: any) {
      setError(e?.message || "Failed to fetch telemetry.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadTelemetry();
  }, [supabase]);

  if (loading && !data) {
    return (
      <main className="mx-auto max-w-6xl px-4 py-12 text-sm text-slate-500">
        Loading production telemetry...
      </main>
    );
  }

  if (error || !data) {
    return (
      <main className="mx-auto max-w-xl px-4 py-16">
        <div className="rounded-2xl border border-rose-200 bg-rose-50 p-6 text-center">
          <h1 className="text-lg font-bold text-rose-900">Admin Telemetry Restricted</h1>
          <p className="mt-2 text-sm text-rose-700">{error}</p>
          <div className="mt-4 flex justify-center gap-3">
            <a
              href="/login?next=/admin/telemetry"
              className="rounded-lg bg-rose-700 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-rose-600"
            >
              Sign In Again →
            </a>
          </div>
        </div>
      </main>
    );
  }

  const hourly = data.hourlyPulse || [];
  const maxHourly = Math.max(1, ...hourly.map((h) => Math.max(h.added, h.verified)));

  const enriched = data.dailySeries.map((d) => {
    const exp = d.jobsExpired || 0;
    const net = typeof d.netDelta === "number" ? d.netDelta : d.jobsIngested - exp;
    return { ...d, jobsExpired: exp, netDelta: net };
  });

  const buckets =
    timeframe === "daily"
      ? enriched.map((d) => ({
          label: d.date.slice(5),
          title: d.date,
          jobsIngested: d.jobsIngested,
          jobsExpired: d.jobsExpired,
          netDelta: d.netDelta,
          newUsers: d.newUsers,
        }))
      : timeframe === "weekly"
        ? [
            {
              label: "Days 1–7",
              title: `${enriched[0]?.date || ""} to ${enriched[6]?.date || ""}`,
              jobsIngested: enriched.slice(0, 7).reduce((a, b) => a + b.jobsIngested, 0),
              jobsExpired: enriched.slice(0, 7).reduce((a, b) => a + b.jobsExpired, 0),
              netDelta: enriched.slice(0, 7).reduce((a, b) => a + b.netDelta, 0),
              newUsers: enriched.slice(0, 7).reduce((a, b) => a + b.newUsers, 0),
            },
            {
              label: "Days 8–14",
              title: `${enriched[7]?.date || ""} to ${enriched[13]?.date || ""}`,
              jobsIngested: enriched.slice(7, 14).reduce((a, b) => a + b.jobsIngested, 0),
              jobsExpired: enriched.slice(7, 14).reduce((a, b) => a + b.jobsExpired, 0),
              netDelta: enriched.slice(7, 14).reduce((a, b) => a + b.netDelta, 0),
              newUsers: enriched.slice(7, 14).reduce((a, b) => a + b.newUsers, 0),
            },
          ]
        : [
            {
              label: "14-Day Total",
              title: `${enriched[0]?.date || ""} – ${enriched[13]?.date || ""}`,
              jobsIngested: enriched.reduce((a, b) => a + b.jobsIngested, 0),
              jobsExpired: enriched.reduce((a, b) => a + b.jobsExpired, 0),
              netDelta: enriched.reduce((a, b) => a + b.netDelta, 0),
              newUsers: enriched.reduce((a, b) => a + b.newUsers, 0),
            },
          ];

  const peakDaily = Math.max(1, ...buckets.map((b) => Math.max(b.jobsIngested, b.jobsExpired)));

  return (
    <main className="mx-auto max-w-7xl px-4 py-8">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Production Telemetry &amp; Ops</h1>
          <p className="mt-1 text-xs text-slate-500">
            Signed in as {data.adminEmail} • Snapshot: {new Date(data.generatedAt).toLocaleString()}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <a
            href="/admin/tasks"
            className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            ← Ops Tasks
          </a>
          <button
            type="button"
            onClick={loadTelemetry}
            className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            ↻ Refresh
          </button>
          <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1 text-xs font-semibold">
            {(["daily", "weekly", "monthly"] as const).map((tf) => (
              <button
                key={tf}
                type="button"
                onClick={() => setTimeframe(tf)}
                className={`rounded-lg px-3 py-1.5 capitalize ${
                  timeframe === tf ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-100"
                }`}
              >
                {tf}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Top KPI Cards */}
      <section className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <p className="text-xs font-medium text-slate-500">Active Verified Jobs</p>
          <p className="mt-1 text-2xl font-bold text-slate-900">{data.kpis.activeJobs.toLocaleString()}</p>
          <p className="mt-1 text-[11px] text-slate-400">
            {data.kpis.archivedJobs.toLocaleString()} expired/archived · {data.kpis.totalJobs.toLocaleString()} total
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <p className="text-xs font-medium text-slate-500">Registered Users</p>
          <p className="mt-1 text-2xl font-bold text-slate-900">{data.kpis.totalUsers.toLocaleString()}</p>
          <p className="mt-1 text-[11px] text-slate-400">
            {data.kpis.savedJobsTotal.toLocaleString()} saved jobs
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <p className="text-xs font-medium text-slate-500">Active Trials &amp; Pro</p>
          <p className="mt-1 text-2xl font-bold text-indigo-600">
            {(data.kpis.activeTrials + data.kpis.activeProSubscribers).toLocaleString()}
          </p>
          <p className="mt-1 text-[11px] text-slate-400">
            {data.kpis.activeTrials} trialing • {data.kpis.activeProSubscribers} paid active
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <p className="text-xs font-medium text-slate-500">Active Role Alerts</p>
          <p className="mt-1 text-2xl font-bold text-emerald-600">
            {data.kpis.activeRoleAlerts.toLocaleString()}
          </p>
          <p className="mt-1 text-[11px] text-slate-400">Dispatched via scheduled cron</p>
        </div>
      </section>

      {/* 1. 5-Min & 10-Min Pipeline Cadence Matrix */}
      <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              5-Min &amp; 10-Min Pipeline Pulse (Live Worker Lanes)
            </h2>
            <p className="text-xs text-slate-500">
              Validates both alternating 10-minute ingestion lanes (:05/:15 Live-Discovery &amp; :00/:10 ATS-Portfolio) plus 5-minute snapshot/auto-heal lanes.
            </p>
          </div>
          <span className="rounded-full bg-indigo-50 px-3 py-1 text-xs font-semibold text-indigo-700">
            Cloudflare Cron: */5 * * * *
          </span>
        </div>

        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-100 uppercase text-slate-400">
                <th className="pb-2">Pipeline Lane</th>
                <th className="pb-2">Schedule</th>
                <th className="pb-2">Live Health</th>
                <th className="pb-2">Last Run</th>
                <th className="pb-2">Runtime</th>
                <th className="pb-2">Last Output / Response</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {(data.laneHeartbeats || []).map((lane) => {
                const badge =
                  lane.status === null
                    ? { cls: "bg-slate-100 text-slate-600", text: "Awaiting Tick" }
                    : lane.ok && !lane.overdue
                      ? { cls: "bg-emerald-50 text-emerald-700", text: `Healthy (${lane.status})` }
                      : lane.overdue
                        ? { cls: "bg-amber-50 text-amber-800", text: `Overdue (${lane.ageMin}m)` }
                        : { cls: "bg-rose-50 text-rose-700", text: `Error (${lane.status})` };
                return (
                  <tr key={lane.label}>
                    <td className="py-2.5">
                      <div className="font-semibold text-slate-900">{lane.href ? <a href={lane.href} target="_blank" rel="noopener noreferrer" className="text-indigo-700 hover:underline">{lane.label} ↗</a> : lane.label}</div>
                      <div className="font-mono text-[10px] text-slate-400">{lane.path || ""}</div>
                    </td>
                    <td className="py-2.5 font-medium text-slate-700">{lane.cadence}</td>
                    <td className="py-2.5">
                      <span className={`rounded-full px-2.5 py-0.5 font-semibold ${badge.cls}`}>
                        {badge.text}
                      </span>
                    </td>
                    <td className="py-2.5 text-slate-600">
                      {lane.ageMin !== null ? `${lane.ageMin}m ago` : "Pending"}
                    </td>
                    <td className="py-2.5 text-slate-500">
                      {typeof lane.durationMs === "number" && lane.durationMs > 0
                        ? `${lane.durationMs.toLocaleString()} ms`
                        : "-"}
                    </td>
                    <td className="py-2.5 font-mono text-[11px] text-slate-500 max-w-sm truncate" title={lane.detail || ""}>
                      {lane.detail || "-"}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* 2. Hourly 24-Hour Ingestion & Verification Pulse */}
      {hourly.length > 0 && (
        <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                24-Hour Hourly Pipeline Pulse (UTC)
              </h2>
              <p className="text-xs text-slate-500">
                Shows hourly new jobs inserted (indigo) vs. existing jobs re-verified by 5m/10m runs (emerald).
              </p>
            </div>
            <div className="flex items-center gap-3 text-[11px] font-medium">
              <span className="inline-flex items-center gap-1 text-indigo-700">
                <span className="h-2.5 w-2.5 rounded-xs bg-indigo-600 inline-block" /> New Added
              </span>
              <span className="inline-flex items-center gap-1 text-emerald-700">
                <span className="h-2.5 w-2.5 rounded-xs bg-emerald-500 inline-block" /> Re-Verified
              </span>
            </div>
          </div>

          <div className="mt-5 flex items-end gap-1.5 h-36 overflow-x-auto pb-1">
            {hourly.map((h) => {
              const addPct = h.added > 0 ? Math.max(8, Math.round((h.added / maxHourly) * 100)) : 3;
              const verPct = h.verified > 0 ? Math.max(8, Math.round((h.verified / maxHourly) * 100)) : 3;
              return (
                <div key={h.hourLabel} className="flex-1 min-w-[26px] flex flex-col items-center justify-end h-full gap-1">
                  <span className="text-[9px] font-semibold text-slate-600">
                    {h.added > 0 ? h.added : h.verified > 0 ? `${h.verified}v` : "0"}
                  </span>
                  <div className="w-full flex items-end justify-center gap-0.5 flex-1 max-h-24">
                    <div
                      title={`${h.hourLabel} UTC · ${h.added} new added`}
                      style={{ height: `${addPct}%` }}
                      className={`w-1/2 rounded-t ${h.added > 0 ? "bg-indigo-600" : "bg-slate-200"}`}
                    />
                    <div
                      title={`${h.hourLabel} UTC · ${h.verified} re-verified`}
                      style={{ height: `${verPct}%` }}
                      className={`w-1/2 rounded-t ${h.verified > 0 ? "bg-emerald-500" : "bg-slate-100"}`}
                    />
                  </div>
                  <span className="text-[9px] text-slate-400">{h.hourLabel.slice(0, 2)}h</span>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* 3. 14-Day Ingested vs Expired & Net Growth */}
      <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              Jobs Ingested, Expired &amp; User Signups ({timeframe})
            </h2>
            <p className="text-xs text-slate-500">
              Exact un-capped counts: new rows (first_seen_at), expired/inactive rows (last_verified_at), net delta, and new users.
            </p>
          </div>
          <div className="flex items-center gap-3 text-[11px] font-medium">
            <span className="inline-flex items-center gap-1 text-indigo-700">
              <span className="h-2.5 w-2.5 rounded-xs bg-indigo-600 inline-block" /> Ingested
            </span>
            <span className="inline-flex items-center gap-1 text-rose-700">
              <span className="h-2.5 w-2.5 rounded-xs bg-rose-500 inline-block" /> Expired
            </span>
            <span className="inline-flex items-center gap-1 text-emerald-700">
              Net (+/-) &amp; +Users
            </span>
          </div>
        </div>

        <div className="mt-6 flex items-end gap-2 sm:gap-3 h-52 overflow-x-auto pb-1">
          {buckets.map((b) => {
            const ingPct = b.jobsIngested > 0 ? Math.max(10, Math.round((b.jobsIngested / peakDaily) * 100)) : 4;
            const expPct = b.jobsExpired > 0 ? Math.max(10, Math.round((b.jobsExpired / peakDaily) * 100)) : 4;
            const netLabel = `${b.netDelta >= 0 ? "+" : ""}${b.netDelta.toLocaleString()}`;
            return (
              <div
                key={b.label}
                className="flex-1 min-w-[56px] flex flex-col items-center justify-end h-full gap-1"
              >
                <div className="text-[10px] font-bold text-indigo-700 leading-none">
                  {b.jobsIngested.toLocaleString()}
                </div>
                <div className="text-[9px] font-semibold text-rose-600 leading-none">
                  -{b.jobsExpired.toLocaleString()} exp
                </div>
                <div className="w-full flex items-end justify-center gap-0.5 flex-1 max-h-28">
                  <div
                    title={`${b.title} · Ingested: ${b.jobsIngested}, Expired: ${b.jobsExpired}, Net: ${netLabel}, Users: +${b.newUsers}`}
                    style={{ height: `${ingPct}%` }}
                    className={`w-1/2 rounded-t-md transition-all ${b.jobsIngested > 0 ? "bg-indigo-600" : "bg-slate-200"}`}
                  />
                  <div
                    title={`${b.title} · Expired: ${b.jobsExpired}`}
                    style={{ height: `${expPct}%` }}
                    className={`w-1/2 rounded-t-md transition-all ${b.jobsExpired > 0 ? "bg-rose-500" : "bg-slate-100"}`}
                  />
                </div>
                <span className="text-[10px] font-semibold text-slate-700 whitespace-nowrap">{b.label}</span>
                <span
                  className={`text-[9px] font-semibold whitespace-nowrap ${
                    b.netDelta >= 0 ? "text-emerald-700" : "text-rose-700"
                  }`}
                >
                  net {netLabel} · +{b.newUsers}u
                </span>
              </div>
            );
          })}
        </div>
      </section>

      {/* 4. Secret Vault Status */}
      <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <h2 className="text-base font-bold text-slate-900">Production APIs &amp; Secret Vault Status</h2>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-100 text-xs uppercase text-slate-400">
                <th className="pb-2">Service / Integration</th>
                <th className="pb-2">Status</th>
                <th className="pb-2">Latency</th>
                <th className="pb-2">Masked Key</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.integrations.map((item) => (
                <tr key={item.name}>
                  <td className="py-3 font-medium text-slate-900">{item.name}</td>
                  <td className="py-3">
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                        item.status === "healthy"
                          ? "bg-emerald-50 text-emerald-700"
                          : "bg-amber-50 text-amber-800"
                      }`}
                    >
                      {item.status === "healthy" ? "Healthy" : "Pending Key"}
                    </span>
                  </td>
                  <td className="py-3 text-xs text-slate-500">
                    {item.latencyMs !== null ? `${item.latencyMs} ms` : "Webhook / Event"}
                  </td>
                  <td className="py-3 font-mono text-xs text-slate-500">{item.keyPreview}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </main>
  );
}
