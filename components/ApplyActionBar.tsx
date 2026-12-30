"use client";

import React, { useEffect, useState } from "react";

interface ApplyActionBarProps {
  jobId: string;
  title: string;
  company: string;
  applyUrl?: string | null;
  isClosed?: boolean;
}

const SAVED_KEY = "careerai_saved_jobs_v1";
const APPLIED_KEY = "careerai_applied_jobs_v1";

function readIdSet(key: string): Set<string> {
  try {
    const raw = localStorage.getItem(key);
    const arr = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(arr) ? arr.map(String) : []);
  } catch {
    return new Set();
  }
}

function writeIdSet(key: string, set: Set<string>) {
  try {
    localStorage.setItem(key, JSON.stringify(Array.from(set)));
  } catch {}
}

export function ApplyActionBar({
  jobId,
  title,
  company,
  applyUrl,
  isClosed = false,
}: ApplyActionBarProps) {
  const [saved, setSaved] = useState(false);
  const [applied, setApplied] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setSaved(readIdSet(SAVED_KEY).has(jobId));
    setApplied(readIdSet(APPLIED_KEY).has(jobId));
  }, [jobId]);

  const toggleSaved = () => {
    const set = readIdSet(SAVED_KEY);
    if (set.has(jobId)) {
      set.delete(jobId);
      setSaved(false);
    } else {
      set.add(jobId);
      setSaved(true);
    }
    writeIdSet(SAVED_KEY, set);
  };

  const toggleApplied = () => {
    const set = readIdSet(APPLIED_KEY);
    if (set.has(jobId)) {
      set.delete(jobId);
      setApplied(false);
    } else {
      set.add(jobId);
      setApplied(true);
    }
    writeIdSet(APPLIED_KEY, set);
  };

  const handleCopy = async () => {
    const shareUrl = typeof window !== "undefined" ? window.location.href : "";
    if (!shareUrl) return;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {}
  };

  return (
    <div className="fixed bottom-0 inset-x-0 z-40 border-t border-slate-200 bg-white/95 backdrop-blur-sm shadow-[0_-4px_16px_rgba(15,23,42,0.06)]">
      <div className="mx-auto max-w-5xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
        <div className="min-w-0 hidden sm:block">
          <p className="text-xs font-bold text-slate-900 truncate">{title}</p>
          <p className="text-[11px] text-slate-500 truncate">{company}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto justify-end">
          <button
            type="button"
            onClick={toggleSaved}
            className={`rounded-xl border px-3 py-2 text-xs font-semibold transition ${
              saved
                ? "border-amber-300 bg-amber-50 text-amber-800"
                : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
            }`}
          >
            {saved ? "Saved" : "Save"}
          </button>

          <button
            type="button"
            onClick={toggleApplied}
            className={`rounded-xl border px-3 py-2 text-xs font-semibold transition ${
              applied
                ? "border-emerald-300 bg-emerald-50 text-emerald-700"
                : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
            }`}
          >
            {applied ? "Applied ✓" : "Mark Applied"}
          </button>

          <button
            type="button"
            onClick={handleCopy}
            className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition"
          >
            {copied ? "Copied!" : "Copy Link"}
          </button>

          {!isClosed && applyUrl && (
            <a
              href={applyUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="rounded-xl bg-[#0F766E] px-4 py-2 text-xs font-bold text-white hover:bg-[#115E59] transition"
            >
              Apply Now &rarr;
            </a>
          )}
        </div>
      </div>
    </div>
  );
}
