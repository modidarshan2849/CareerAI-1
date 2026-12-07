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
  dailySeries: Array<{
    date: string;
    newUsers: number;
    jobsIngested: number;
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

  useEffect(() => {
    async function load() {
      setLoading(true);
      setError(null);
      try {
        const { data: sessionRes } = await supabase.auth.getSession();
        const token = sessionRes?.session?.access_token;
        if (!token) {
          setError("Please sign in with your admin account to view production telemetry.");
          setLoading(false);
          return;
        }

        const res = await fetch("/api/admin/telemetry", {
          headers: { Authorization: `Bearer ${token}` }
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
    load();
  }, [supabase]);

  if (loading) {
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
        </div>
      </main>
    );
  }

  const maxIngested = Math.max(1, ...data.dailySeries.map((d) => d.jobsIngested));

  return (
    <main className="mx-auto max-w-7xl px-4 py-8">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Production Telemetry & Ops</h1>
          <p className="mt-1 text-xs text-slate-500">
            Signed in as {data.adminEmail} • Snapshot: {new Date(data.generatedAt).toLocaleString()}
          </p>
        </div>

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

      <section className="sticky top-0 z-40 shadow-sm grid grid-cols-2 gap-4 rounded-2xl bg-slate-50/95 p-2 backdrop-blur sm:grid-cols-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <p className="text-xs font-medium text-slate-500">Active Verified Jobs</p>
          <p className="mt-1 text-2xl font-bold text-slate-900">{data.kpis.activeJobs.toLocaleString()}</p>
          <p className="mt-1 text-[11px] text-slate-400">
            {data.kpis.archivedJobs.toLocaleString()} archived / {data.kpis.totalJobs.toLocaleString()} total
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
          <p className="text-xs font-medium text-slate-500">Active Trials & Pro</p>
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
          <p className="mt-1 text-[11px] text-slate-400">Dispatched via 6h cron</p>
        </div>
      </section>

      <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <h2 className="text-base font-bold text-slate-900">Production APIs & Secret Vault Status</h2>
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

      <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-bold text-slate-900">
            Job Ingestion & User Activity ({timeframe})
          </h2>
          <span className="text-xs text-slate-400">Last 14 Days</span>
        </div>

        <div className="mt-6 grid grid-cols-14 items-end gap-2 h-40">
          {data.dailySeries.map((day) => {
            const pct = Math.max(8, Math.round((day.jobsIngested / maxIngested) * 100));
            return (
              <div key={day.date} className="flex flex-col items-center gap-1">
                <span className="text-[10px] font-medium text-slate-500">{day.jobsIngested}</span>
                <div
                  title={`${day.date}: ${day.jobsIngested} jobs, ${day.newUsers} new users`}
                  style={{ height: `${pct}%` }}
                  className="w-full rounded-t-md bg-indigo-500 transition-all"
                />
                <span className="text-[9px] text-slate-400">{day.date.slice(5)}</span>
              </div>
            );
          })}
        </div>
      </section>
    </main>
  );
}

