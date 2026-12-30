"use client";

import { useEffect, useState } from "react";

interface AuditSnapshot {
  generatedAt: string;
  totalActiveJobs: number;
  byCountry: Record<string, number>;
  byCountryMetrics?: Record<string, {
    total: number;
    exactUrlDuplicates: number;
    multiLocationGroups: number;
    missingDescriptionCount: number;
    stubDescriptionCount: number;
    missingSalaryCount: number;
    gcCitizenRequiredCount: number;
    geoMixedCount: number;
    stackedCurrencyCount: number;
    expiredDashboardVsDetailDrift: number;
    accuracyPct: number;
  }>;
  exactUrlDuplicates: number;
  multiLocationGroups: number;
  missingDescriptionCount: number;
  stubDescriptionCount?: number;
  missingSalaryCount: number;
  gcCitizenRequiredCount: number;
  geoMixedCount: number;
  stackedCurrencyCount: number;
  expiredDashboardVsDetailDrift: number;
  accuracyPct: number;
  slaTargetPct: number;
  slaMet: boolean;
}

export function AdminCatalogAuditCard() {
  const [data, setData] = useState<AuditSnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch("/audit-snapshot.json", { cache: "no-store" })
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
      })
      .then(setData)
      .catch((err) => setError(err.message));
  }, []);

  if (error) {
    return (
      <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
        Failed to load audit snapshot: {error}
      </div>
    );
  }

  if (!data) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-500">
        Loading catalog audit snapshot…
      </div>
    );
  }

  const rows = [
    { label: "Total Active Jobs", value: data.totalActiveJobs.toLocaleString(), note: "Active baseline" },
    { label: "Exact URL Duplicates", value: data.exactUrlDuplicates.toLocaleString(), note: "Target: 0" },
    { label: "Multi-Location Groups", value: data.multiLocationGroups.toLocaleString(), note: "Distinct city URLs" },
    { label: "Missing Job Descriptions", value: data.missingDescriptionCount.toLocaleString(), note: "Target: 0" },
    { label: "Stub Descriptions (<150 chars)", value: (data.stubDescriptionCount ?? 0).toLocaleString(), note: "Workday CF-gated stubs · SLA_DRIFT_NOTE: debounce single-tick probes" },
    { label: "Missing Salary Count", value: data.missingSalaryCount.toLocaleString(), note: "ATS omitted / Not Disclosed" },
    { label: "GC / Citizen / ITAR", value: data.gcCitizenRequiredCount.toLocaleString(), note: "Auth-gated roles" },
    { label: "Geo-Mixed Leaks", value: data.geoMixedCount.toLocaleString(), note: "Target: 0" },
    { label: "Stacked Currency", value: data.stackedCurrencyCount.toLocaleString(), note: "Target: 0" },
    { label: "Expired Drift (Dash vs. Detail)", value: data.expiredDashboardVsDetailDrift.toLocaleString(), note: "Target: 0" },
  ];

  const isZeroBaseline = !data.totalActiveJobs || data.totalActiveJobs <= 0;
  const ageHours = data.generatedAt ? (Date.now() - new Date(data.generatedAt).getTime()) / 3_600_000 : Infinity;
  const isStale = ageHours > 24;
  const effectiveSlaMet = !isZeroBaseline && !isStale && data.slaMet;
  const countries = Object.entries(data.byCountry).sort((a, b) => b[1] - a[1]);

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold text-slate-900">Catalog & Sync Audit</h2>
          <p className="text-xs text-slate-500">
            Last verified: {new Date(data.generatedAt).toLocaleString()}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-sm font-semibold text-slate-900">
            {data.accuracyPct.toFixed(3)}%
          </span>
          <span
            className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${
              effectiveSlaMet
                ? "bg-emerald-100 text-emerald-800"
                : "bg-amber-100 text-amber-800"
            }`}
          >
            {isZeroBaseline ? "Zero Baseline (Rebuild Needed)" : isStale ? "Stale Snapshot (>24h)" : data.slaMet ? `SLA Met (≥${data.slaTargetPct}%)` : `Below ${data.slaTargetPct}% SLA`}
          </span>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b border-slate-200 text-xs text-slate-500">
              <th className="py-2 pr-4 font-medium">Metric</th>
              <th className="py-2 pr-4 font-medium">Count</th>
              <th className="py-2 font-medium">Notes</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.label} className="border-b border-slate-100 last:border-0">
                <td className="py-2 pr-4 font-medium text-slate-800">{row.label}</td>
                <td className="py-2 pr-4 tabular-nums text-slate-900">{row.value}</td>
                <td className="py-2 text-xs text-slate-500">{row.note}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="mt-4 flex flex-wrap gap-2 border-t border-slate-100 pt-3">
        {countries.map(([cc, count]) => (
          <span
            key={cc}
            className="rounded-md bg-slate-100 px-2 py-0.5 text-xs text-slate-700 tabular-nums"
          >
            {cc}: {count.toLocaleString()}
          </span>
        ))}
      </div>
    
      {data.byCountryMetrics && (data.byCountryMetrics.US || data.byCountryMetrics.GB) && (
        <div className="mt-5 border-t border-slate-100 pt-4">
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
            US vs. UK Breakdown
          </h3>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-1.5 pr-3 font-medium">Metric</th>
                  <th className="py-1.5 px-3 font-medium">US</th>
                  <th className="py-1.5 px-3 font-medium">UK (GB)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-slate-700">
                {[
                  ["Active Jobs", (m: any) => m?.total?.toLocaleString() ?? "0"],
                  ["Exact URL Duplicates", (m: any) => m?.exactUrlDuplicates?.toLocaleString() ?? "0"],
                  ["Multi-Location Groups", (m: any) => m?.multiLocationGroups?.toLocaleString() ?? "0"],
                  ["Missing Descriptions", (m: any) => m?.missingDescriptionCount?.toLocaleString() ?? "0"],
                  ["Stub Descriptions (<150 chars)", (m: any) => m?.stubDescriptionCount?.toLocaleString() ?? "0"],
                  ["Missing Salary", (m: any) => m?.missingSalaryCount?.toLocaleString() ?? "0"],
                  ["GC / Citizen / ITAR", (m: any) => m?.gcCitizenRequiredCount?.toLocaleString() ?? "0"],
                  ["Geo-Mixed Leaks", (m: any) => m?.geoMixedCount?.toLocaleString() ?? "0"],
                  ["Stacked Currency", (m: any) => m?.stackedCurrencyCount?.toLocaleString() ?? "0"],
                  ["Expired Drift", (m: any) => m?.expiredDashboardVsDetailDrift?.toLocaleString() ?? "0"],
                  ["Accuracy %", (m: any) => m ? `${m.accuracyPct.toFixed(3)}%` : "—"],
                ].map(([label, fmt]: any) => (
                  <tr key={label}>
                    <td className="py-1.5 pr-3 font-medium text-slate-800">{label}</td>
                    <td className="py-1.5 px-3">{fmt(data.byCountryMetrics?.US)}</td>
                    <td className="py-1.5 px-3">{fmt(data.byCountryMetrics?.GB)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
}
