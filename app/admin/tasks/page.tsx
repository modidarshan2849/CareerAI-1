"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { Nav } from "@/components/Nav";
import { createClient } from "@/lib/supabase/client";

interface OpsTaskItem {
  id: string;
  cadence: "Weekly" | "Monthly";
  title: string;
  area: string;
  severity: "red" | "amber" | "green";
  status: "red" | "amber" | "green";
  detail: string;
  steps: string[];
  passCriteria: string;
  quickLink?: string;
  quickLinkLabel?: string;
  learningHint: string;
  resolvedAt?: string;
  resolvedNote?: string;
}

interface LearningLogEntry {
  id: string;
  taskId: string;
  area: string;
  pattern: string;
  note: string;
  createdAt: string;
}

export default function AdminTasksReviewPage() {
  const [tasks, setTasks] = useState<OpsTaskItem[]>([]);
  const [learningLog, setLearningLog] = useState<LearningLogEntry[]>([]);
  const [summary, setSummary] = useState({ red: 0, amber: 0, green: 0 });
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);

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

  async function loadData() {
    setLoading(true);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch("/api/ops/tasks", {
        cache: "no-store",
        credentials: "include",
        headers,
      });
      const json = await res.json();
      if (json?.ok) {
        setTasks(json.tasks || []);
        setLearningLog(json.learningLog || []);
        setSummary(json.summary || { red: 0, amber: 0, green: 0 });
      }
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadData();
  }, []);

  async function handleMarkGreen(taskId: string, runHeal = false) {
    setBusyId(taskId);
    try {
      const headers = await getAuthHeaders({ "Content-Type": "application/json" });
      const res = await fetch("/api/ops/tasks/resolve", {
        method: "POST",
        credentials: "include",
        headers,
        body: JSON.stringify({
          taskId,
          note: notes[taskId] || "Verified against pass criteria and marked green",
          runHeal,
        }),
      });
      if (res.ok) {
        await loadData();
      }
    } finally {
      setBusyId(null);
    }
  }

  const badgeStyle = (status: string) => {
    if (status === "green") return "bg-emerald-100 text-emerald-800 border-emerald-300";
    if (status === "red") return "bg-rose-100 text-rose-800 border-rose-300";
    return "bg-amber-100 text-amber-800 border-amber-300";
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <Nav active="/admin" />
      <main className="mx-auto max-w-5xl px-6 py-8 space-y-8">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="font-mono text-xs font-bold uppercase tracking-wider text-indigo-600">
              Semi-Automated Ops &amp; Learning Loop (&lt; 2 Hrs/Month)
            </p>
            <h1 className="text-2xl font-extrabold text-slate-950">
              Weekly &amp; Monthly Task &amp; Gate Review
            </h1>
            <p className="text-sm text-slate-600">
              Gates turn <strong>Amber/Red</strong> only when live database or cron checks detect an issue. Follow the numbered steps on any card, type a 1-line note, and click <strong>Mark Green &amp; Learn</strong>.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Link
              href="/admin/telemetry"
              className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-800 hover:bg-slate-100"
            >
              Telemetry
            </Link>
            <Link
              href="/admin"
              className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-800 hover:bg-slate-100"
            >
              &larr; Admin Home
            </Link>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-4">
          <div className="rounded-2xl border border-rose-200 bg-white p-4">
            <div className="text-xs font-bold uppercase text-rose-700">Red Gates</div>
            <div className="text-2xl font-extrabold text-slate-900 mt-1">{summary.red}</div>
          </div>
          <div className="rounded-2xl border border-amber-200 bg-white p-4">
            <div className="text-xs font-bold uppercase text-amber-700">Action Needed</div>
            <div className="text-2xl font-extrabold text-slate-900 mt-1">{summary.amber}</div>
          </div>
          <div className="rounded-2xl border border-emerald-200 bg-white p-4">
            <div className="text-xs font-bold uppercase text-emerald-700">Green / Healthy</div>
            <div className="text-2xl font-extrabold text-slate-900 mt-1">{summary.green}</div>
          </div>
        </div>

        {loading ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-500">
            Running live gate checks across Supabase &amp; Cloudflare KV...
          </div>
        ) : (
          <div className="space-y-4">
            {tasks.map((task) => (
              <div
                key={task.id}
                className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`rounded-full border px-3 py-0.5 text-xs font-extrabold uppercase ${badgeStyle(
                        task.status
                      )}`}
                    >
                      {task.status}
                    </span>
                    <span className="rounded-md bg-slate-100 px-2.5 py-0.5 text-xs font-bold text-slate-700">
                      {task.cadence}
                    </span>
                    <h2 className="text-base font-bold text-slate-900">{task.title}</h2>
                  </div>
                  {task.quickLink && (
                    <a
                      href={task.quickLink}
                      target="_blank"
                      rel="noreferrer"
                      className="rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1 text-xs font-bold text-indigo-700 hover:bg-indigo-100"
                    >
                      {task.quickLinkLabel || "Open Tool"} ↗
                    </a>
                  )}
                </div>

                <p className="text-xs font-mono text-slate-700 bg-slate-50 rounded-lg px-3 py-1.5 border border-slate-200">
                  <strong>Live Check:</strong> {task.detail}
                </p>

                <div className="space-y-1">
                  <div className="text-xs font-bold uppercase tracking-wide text-slate-500">
                    Step-by-Step User Action:
                  </div>
                  <ol className="list-decimal pl-5 space-y-1 text-sm text-slate-800">
                    {(task.steps || []).map((step, i) => (
                      <li key={i}>{step}</li>
                    ))}
                  </ol>
                </div>

                <div className="grid sm:grid-cols-2 gap-2 text-xs">
                  <div className="rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-2 text-emerald-900">
                    <strong>What &ldquo;Good&rdquo; Looks Like:</strong> {task.passCriteria}
                  </div>
                  <div className="rounded-lg bg-indigo-50 border border-indigo-200 px-3 py-2 text-indigo-900">
                    <strong>Learning Rule:</strong> {task.learningHint}
                  </div>
                </div>

                {task.resolvedAt && (
                  <p className="text-xs text-emerald-700 font-medium">
                    Last signed off at {new Date(task.resolvedAt).toLocaleString()} — {task.resolvedNote}
                  </p>
                )}

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <input
                    type="text"
                    placeholder="Enter 1-line note on what you checked or fixed..."
                    value={notes[task.id] || ""}
                    onChange={(e) => setNotes({ ...notes, [task.id]: e.target.value })}
                    className="flex-1 min-w-[220px] rounded-xl border border-slate-300 px-3 py-2 text-xs text-slate-900"
                  />
                  <button
                    type="button"
                    disabled={busyId === task.id}
                    onClick={() => handleMarkGreen(task.id, task.area === "hygiene" || task.area === "quarantine")}
                    className="rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-500 disabled:opacity-50"
                  >
                    {busyId === task.id ? "Saving..." : "Mark Green & Learn"}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        <section className="rounded-2xl border border-slate-200 bg-white p-6 space-y-3">
          <h2 className="text-base font-bold text-slate-900">
            Learning Log ({learningLog.length})
          </h2>
          {learningLog.length === 0 ? (
            <p className="text-xs text-slate-500">
              No entries yet. Click <strong>Mark Green &amp; Learn</strong> on any card above to record your first audit/resolution entry.
            </p>
          ) : (
            <div className="space-y-2">
              {learningLog.map((item) => (
                <div
                  key={item.id}
                  className="rounded-xl border border-slate-100 bg-slate-50 px-4 py-2.5 text-xs flex flex-wrap items-center justify-between gap-2"
                >
                  <div>
                    <span className="font-mono font-bold text-indigo-700">{item.taskId}</span>
                    <span className="mx-2 text-slate-400">·</span>
                    <span className="text-slate-800">{item.note}</span>
                  </div>
                  <span className="text-slate-400">
                    {new Date(item.createdAt).toLocaleString()}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
