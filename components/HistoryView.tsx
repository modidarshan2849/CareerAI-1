"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";

export interface HistoryViewItem {
  id: string;
  title: string;
  company: string;
  location?: string | null;
  workMode?: string | null;
  workStatus?: string | null;
  reqId?: string | null;
  url: string;
  status: "APPLIED" | "VIEWED";
  timestamp: string;
}

interface HistoryViewProps {
  historyLog: HistoryViewItem[];
  onBackToHub: () => void;
  onRemoveEntry?: (id: string) => void;
  onClearAll?: () => void;
  formatDate: (ts: string) => string;
}

function getInitials(company: string): string {
  const parts = String(company || "J").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

export function HistoryView({
  historyLog,
  onBackToHub,
  onRemoveEntry,
  onClearAll,
  formatDate,
}: HistoryViewProps) {
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<"ALL" | "APPLIED" | "VIEWED">("ALL");

  const stats = useMemo(() => {
    const total = historyLog.length;
    const applied = historyLog.filter((h) => h.status === "APPLIED").length;
    const viewed = total - applied;
    const rate = total > 0 ? Math.round((applied / total) * 100) : 0;
    return { total, applied, viewed, rate };
  }, [historyLog]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return historyLog.filter((item) => {
      if (statusFilter !== "ALL" && item.status !== statusFilter) return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.company.toLowerCase().includes(q) ||
        String(item.location || "").toLowerCase().includes(q)
      );
    });
  }, [historyLog, query, statusFilter]);

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-extrabold tracking-tight text-slate-900">
              Application &amp; Activity History
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Track every role you have inspected or applied to in one timeline.
            </p>
          </div>
          <div className="flex items-center gap-2">
            {historyLog.length > 0 && onClearAll && (
              <button
                type="button"
                onClick={onClearAll}
                className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-bold text-rose-700 hover:bg-rose-100 transition"
              >
                Clear History
              </button>
            )}
            <button
              type="button"
              onClick={onBackToHub}
              className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white hover:bg-indigo-700 transition"
            >
              &larr; Back to Requisition Hub
            </button>
          </div>
        </div>

        {/* KPI Cards */}
        <div className="mt-5 grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Total Tracked</div>
            <div className="mt-1 font-mono text-2xl font-extrabold text-slate-900">{stats.total}</div>
          </div>
          <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5">
            <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-700">Applied</div>
            <div className="mt-1 font-mono text-2xl font-extrabold text-emerald-800">{stats.applied}</div>
          </div>
          <div className="rounded-xl border border-indigo-200 bg-indigo-50/70 p-3.5">
            <div className="text-[11px] font-bold uppercase tracking-wider text-indigo-700">Viewed</div>
            <div className="mt-1 font-mono text-2xl font-extrabold text-indigo-800">{stats.viewed}</div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Apply Rate</div>
            <div className="mt-1 font-mono text-2xl font-extrabold text-slate-900">{stats.rate}%</div>
          </div>
        </div>

        {/* Search & Filter Bar */}
        <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by job title, company, or location..."
            className="w-full sm:w-80 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs text-slate-900 placeholder-slate-400 focus:border-indigo-500 focus:bg-white focus:outline-none"
          />
          <div className="flex items-center gap-1.5">
            {(["ALL", "APPLIED", "VIEWED"] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setStatusFilter(tab)}
                className={
                  statusFilter === tab
                    ? "rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-bold text-white"
                    : "rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                }
              >
                {tab === "ALL" ? `All (${stats.total})` : tab === "APPLIED" ? `Applied (${stats.applied})` : `Viewed (${stats.viewed})`}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Timeline List */}
      {filtered.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-12 text-center space-y-2">
          <div className="text-sm font-bold text-slate-900">
            {historyLog.length === 0 ? "No activity recorded yet" : "No matching history entries"}
          </div>
          <p className="text-xs text-slate-500">
            {historyLog.length === 0
              ? "Inspect any role or click Apply Now in the Requisition Hub to start building your timeline."
              : "Try clearing your search or switching the status filter."}
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {filtered.map((item) => (
            <div
              key={item.id}
              className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs hover:border-indigo-200 transition flex flex-wrap items-center justify-between gap-4"
            >
              <div className="flex items-start gap-3.5 min-w-0 flex-1">
                <div className="h-10 w-10 shrink-0 rounded-xl border border-slate-200 bg-slate-100 flex items-center justify-center text-xs font-extrabold text-slate-700">
                  {getInitials(item.company)}
                </div>
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span
                      className={
                        item.status === "APPLIED"
                          ? "rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700"
                          : "rounded-md border border-slate-200 bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600"
                      }
                    >
                      {item.status}
                    </span>
                    <span className="font-bold text-slate-900">{item.company}</span>
                    <span className="text-slate-300">&bull;</span>
                    <span className="text-slate-500">{formatDate(item.timestamp)}</span>
                  </div>
                  <div className="text-sm font-bold text-slate-900 truncate">{item.title}</div>
                  <div className="text-xs text-slate-500">
                    {item.location || "United States"} &middot; {item.workMode || "Hybrid"}
                    {item.workStatus ? ` · ${item.workStatus}` : ""}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <Link href={`/apply/${encodeURIComponent(item.id)}`} target="_blank" rel="noopener noreferrer"
                  className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white hover:bg-indigo-700 transition"
                >
                  Apply Now &rarr;
                </Link>
                {onRemoveEntry && (
                  <button
                    type="button"
                    onClick={() => onRemoveEntry(item.id)}
                    className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-500 hover:text-rose-600 hover:border-rose-200 transition"
                  >
                    Remove
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
