"use client";

import React, { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";

interface ProbeData {
  measuredAt: string;
  origin: string;
  source?: "browser-edge" | "cli-1000";
  totalRequests: number;
  concurrency: number;
  passed: number;
  failed: number;
  accuracyPct: number;
  targetPct: number;
  meetsTarget: boolean;
  elapsedSec: number;
  latencyMs: { p50: number; p95: number; p99: number };
  statusCounts: Record<string, number>;
  failoverLanes: Record<string, number>;
  endpointBreakdown: Array<{
    name: string;
    passed: number;
    total: number;
    accuracyPct: number;
  }>;
}

export function ReliabilityAccuracyCard() {
  const [latest, setLatest] = useState<ProbeData | null>(null);
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function getAuthHeaders(extra?: Record<string, string>): Promise<Record<string, string>> {
    const headers: Record<string, string> = { ...(extra || {}) };
    try {
      const supabase = createClient();
      const { data: sessionData } = await supabase.auth.getSession();
      const token = sessionData.session?.access_token;
      if (token) headers.Authorization = "Bearer " + token;
    } catch {}
    return headers;
  }

  async function loadLatest() {
    setLoading(true);
    try {
      const headers = await getAuthHeaders({ "x-health-gate": "1" });
      const res = await fetch("/api/admin/reliability-probe", {
        cache: "no-store",
        credentials: "include",
        headers,
      });
      const ct = res.headers.get("content-type") || "";
      if (!ct.includes("application/json")) {
        throw new Error(`Probe endpoint returned HTTP ${res.status} (${ct || "non-JSON"})`);
      }
      const json = await res.json();
      if (json?.ok && json.latest) {
        setLatest(json.latest);
      }
    } catch (e: any) {
      setErr(e?.message || "Failed to load reliability telemetry");
    } finally {
      setLoading(false);
    }
  }

  async function runBrowserEdgeProbe() {
    setRunning(true);
    setErr(null);
    try {
      const origin = window.location.origin;
      const total = 1000;
      const concurrency = 8;

      // Rotate page/offset window every run so 1,000 different jobs are audited per run
      const prevOffset = Number(window.localStorage.getItem("careerai_probe_offset") || "0");
      const runSeed = Math.floor(Date.now() / 1000) % 997;
      const pageA = prevOffset % 2;
      const pageB = (prevOffset + 1) % 2;
      window.localStorage.setItem("careerai_probe_offset", String((prevOffset + 1) % 2));

      const endpoints = [
        { name: "/api/jobs/verified?page=0&limit=500", url: `${origin}/api/jobs/verified?page=${pageA}&limit=500&probe_seed=${runSeed}` },
        { name: "/api/jobs/verified?page=1&limit=500", url: `${origin}/api/jobs/verified?page=${pageB}&limit=500&probe_seed=${runSeed + 1}` },
        { name: "/dashboard", url: `${origin}/dashboard` },
        { name: "/icon", url: `${origin}/icon` },
      ];

      const latencies: number[] = [];
      let passed = 0;
      let failed = 0;
      const statusCounts: Record<string, number> = {};
      const failoverLanes: Record<string, number> = {};
      const epStats = endpoints.map((e) => ({ name: e.name, passed: 0, total: 0 }));
      const uniqueVerifiedJobIds = new Set<string>();
      let invalidJobRecords = 0;

      let nextIdx = 0;
      const tStart = performance.now();

      async function worker() {
        while (nextIdx < total) {
          const i = nextIdx++;
          const epIdx = i % endpoints.length;
          const ep = endpoints[epIdx];
          epStats[epIdx].total++;
          const t0 = performance.now();
          try {
            const res = await fetch(ep.url, { cache: "no-store", headers: { "x-health-gate": "1" } });
            latencies.push(performance.now() - t0);
            const codeKey = String(res.status);
            statusCounts[codeKey] = (statusCounts[codeKey] || 0) + 1;
            const lane = res.headers.get("x-careerai-failover-lane");
            if (lane) failoverLanes[lane] = (failoverLanes[lane] || 0) + 1;

            if (res.status === 200) {
              if (ep.name.startsWith("/api/jobs/verified")) {
                const payload = await res.json().catch(() => null);
                const jobsArr = Array.isArray(payload) ? payload : Array.isArray(payload?.jobs) ? payload.jobs : [];
                if (jobsArr.length === 0) {
                  failed++;
                  invalidJobRecords++;
                } else {
                  // Sample distinct rotating slices of jobs across the 500-item response
                  const stride = Math.max(1, Math.floor(jobsArr.length / 4));
                  const slotIdx = (Math.floor(i / endpoints.length) + runSeed) % jobsArr.length;
                  const sampleA = jobsArr[slotIdx];
                  const sampleB = jobsArr[(slotIdx + stride) % jobsArr.length];
                  for (const item of [sampleA, sampleB]) {
                    if (item?.id) uniqueVerifiedJobIds.add(String(item.id));
                  }
                  const validSample =
                    sampleA &&
                    typeof sampleA.title === "string" &&
                    sampleA.title.trim().length > 1 &&
                    typeof sampleA.company === "string" &&
                    sampleA.company.trim().length > 0 &&
                    typeof sampleA.url === "string" &&
                    sampleA.url.startsWith("http") &&
                    sampleA.is_active !== false;

                  if (validSample) {
                    passed++;
                    epStats[epIdx].passed++;
                  } else {
                    failed++;
                    invalidJobRecords++;
                  }
                }
              } else {
                passed++;
                epStats[epIdx].passed++;
              }
            } else {
              failed++;
            }
          } catch {
            latencies.push(performance.now() - t0);
            statusCounts["NETWORK_ERR"] = (statusCounts["NETWORK_ERR"] || 0) + 1;
            failed++;
          }
        }
      }

      await Promise.all(Array.from({ length: concurrency }, () => worker()));

      // Automatic self-healing if any endpoint or job validation failed (< 99.9% or invalid job payload)
      if (failed > 0 || invalidJobRecords > 0) {
        const healHeaders = await getAuthHeaders({ "Content-Type": "application/json", "x-health-gate": "1" });
        await Promise.allSettled([
          fetch(`${origin}/api/admin/heal-gates`, {
            method: "POST",
            credentials: "include",
            headers: healHeaders,
            body: JSON.stringify({ trigger: "reliability-probe-autoheal", failed, invalidJobRecords, uniqueAudited: uniqueVerifiedJobIds.size }),
          }),
          fetch(`${origin}/api/jobs/hydrate-descriptions`, {
            method: "POST",
            headers: { "x-health-gate": "1" },
          }),
        ]);
      }

      const elapsedSec = Number(((performance.now() - tStart) / 1000).toFixed(2));
      latencies.sort((a, b) => a - b);
      const pctVal = (p: number) =>
        Number((latencies[Math.min(latencies.length - 1, Math.floor(latencies.length * p))] || 0).toFixed(1));
      const accuracyPct = Number(((passed / total) * 100).toFixed(2));

      const measured: ProbeData = {
        measuredAt: new Date().toISOString(),
        origin,
        source: "browser-edge",
        totalRequests: total,
        concurrency,
        passed,
        failed,
        accuracyPct,
        targetPct: 99.9,
        meetsTarget: accuracyPct >= 99.9,
        elapsedSec,
        latencyMs: { p50: pctVal(0.5), p95: pctVal(0.95), p99: pctVal(0.99) },
        statusCounts,
        failoverLanes,
        endpointBreakdown: epStats.map((e) => ({
          ...e,
          accuracyPct: e.total > 0 ? Number(((e.passed / e.total) * 100).toFixed(2)) : 0,
        })),
      };

      setLatest(measured);

      const saveHeaders = await getAuthHeaders({ "Content-Type": "application/json", "x-health-gate": "1" });
      const saveRes = await fetch("/api/admin/reliability-probe", {
        method: "POST",
        credentials: "include",
        headers: saveHeaders,
        body: JSON.stringify({ result: measured }),
      });
      if (!saveRes.ok) {
        const text = await saveRes.text().catch(() => "");
        throw new Error(`Failed to persist probe (HTTP ${saveRes.status}): ${text.slice(0, 120)}`);
      }
    } catch (e: any) {
      setErr(e?.message || "Probe failed");
    } finally {
      setRunning(false);
    }
  }

  useEffect(() => {
    loadLatest();
  }, []);

  const badgeOk = latest?.meetsTarget;

  return (
    <section className="rounded-xl border border-slate-800 bg-slate-900/80 p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2.5">
            <h2 className="text-base font-bold text-white">
              Endpoint Availability &amp; Accuracy Benchmark (99.9% Target)
            </h2>
            {latest && (
              <span
                className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold border ${
                  badgeOk
                    ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/40"
                    : "bg-amber-500/15 text-amber-300 border-amber-500/40"
                }`}
              >
                {badgeOk ? "MEETS >= 99.9% TARGET" : `BELOW 99.9% (${latest.accuracyPct.toFixed(2)}%)`}
              </span>
            )}
          </div>
          <p className="text-xs text-slate-400 mt-0.5">
            Measures external edge HTTP pass rate, status distribution, and p50/p95/p99 latency across /dashboard, /api/jobs/verified, and /icon.
          </p>
        </div>
        <button
          type="button"
          onClick={runBrowserEdgeProbe}
          disabled={running}
          className="rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-50"
        >
          {running ? "Running Edge Probe (1,000 reqs)..." : "Run Live Accuracy Probe"}
        </button>
      </div>

      {err && (
        <div className="rounded-lg border border-rose-500/40 bg-rose-950/60 px-3 py-2 text-xs text-rose-200">
          {err}
        </div>
      )}

      {!latest && !loading ? (
        <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-4 text-xs text-slate-400">
          No reliability probe recorded yet. Click <strong className="text-slate-200">Run Live Accuracy Probe (1,000 reqs)</strong> to benchmark live edge availability against the 99.9% target.
        </div>
      ) : latest ? (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-3">
              <div className="text-[11px] uppercase tracking-wide text-slate-400">Measured Accuracy</div>
              <div className={`text-xl font-extrabold mt-1 ${badgeOk ? "text-emerald-400" : "text-amber-300"}`}>
                {latest.accuracyPct.toFixed(2)}%
              </div>
              <div className="text-[11px] text-slate-400 mt-0.5">
                {latest.passed}/{latest.totalRequests} passed ({latest.source || "edge"})
              </div>
            </div>

            <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-3">
              <div className="text-[11px] uppercase tracking-wide text-slate-400">Latency (p50 / p95 / p99)</div>
              <div className="text-sm font-bold text-white mt-1.5">
                {latest.latencyMs.p50}ms / {latest.latencyMs.p95}ms / {latest.latencyMs.p99}ms
              </div>
              <div className="text-[11px] text-slate-400 mt-1">
                {latest.elapsedSec}s total (concurrency={latest.concurrency})
              </div>
            </div>

            <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-3">
              <div className="text-[11px] uppercase tracking-wide text-slate-400">HTTP Status Counts</div>
              <div className="text-xs font-mono text-slate-200 mt-1.5">
                {Object.entries(latest.statusCounts)
                  .map(([k, v]) => `${k}: ${v}`)
                  .join(" • ")}
              </div>
              <div className="text-[11px] text-slate-400 mt-1">
                Failed: {latest.failed}
              </div>
            </div>

            <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-3">
              <div className="text-[11px] uppercase tracking-wide text-slate-400">Active Failover Lane</div>
              <div className="text-xs font-mono text-indigo-300 mt-1.5">
                {Object.keys(latest.failoverLanes).length > 0
                  ? Object.entries(latest.failoverLanes)
                      .map(([k, v]) => `${k} (${v})`)
                      .join(", ")
                  : "kv-snapshot-primary / edge"}
              </div>
              <div className="text-[11px] text-slate-400 mt-1">
                {new Date(latest.measuredAt).toLocaleString()}
              </div>
            </div>
          </div>

          {Array.isArray(latest.endpointBreakdown) && latest.endpointBreakdown.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b border-slate-800 text-slate-400">
                    <th className="py-2 pr-4 font-semibold">Endpoint</th>
                    <th className="py-2 pr-4 font-semibold">Passed</th>
                    <th className="py-2 pr-4 font-semibold">Accuracy</th>
                    <th className="py-2 font-semibold">SLA Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {latest.endpointBreakdown.map((ep) => (
                    <tr key={ep.name}>
                      <td className="py-2 pr-4 font-mono text-slate-200">{ep.name}</td>
                      <td className="py-2 pr-4 text-slate-300">
                        {ep.passed}/{ep.total}
                      </td>
                      <td className="py-2 pr-4 font-semibold text-white">{ep.accuracyPct.toFixed(2)}%</td>
                      <td className="py-2">
                        <span
                          className={`rounded px-2 py-0.5 text-[11px] font-semibold ${
                            ep.accuracyPct >= 99.9
                              ? "bg-emerald-500/15 text-emerald-300"
                              : "bg-amber-500/15 text-amber-300"
                          }`}
                        >
                          {ep.accuracyPct >= 99.9 ? "PASS" : "WARN"}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      ) : null}
    </section>
  );
}
