"use client";

import React, { useState } from "react";

interface ApplyTailorPanelProps {
  jobId: string;
  title: string;
  company: string;
  location?: string | null;
  workMode?: string | null;
  description?: string | null;
  skills?: string[];
  applyUrl?: string | null;
}

export function ApplyTailorPanel({
  jobId,
  title,
  company,
  location,
  workMode,
  description,
  skills = [],
  applyUrl,
}: ApplyTailorPanelProps) {
  const [tailoring, setTailoring] = useState(false);
  const [downloadingDocx, setDownloadingDocx] = useState(false);
  const [tailoredResume, setTailoredResume] = useState<any>(null);
  const [errorMsg, setErrorMsg] = useState("");

  async function handleTailorResume() {
    setTailoring(true);
    setErrorMsg("");
    setTailoredResume(null);
    try {
      const res = await fetch("/api/ai/tailor-resume", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          jobId,
          jobTitle: title,
          company,
          location: location || "",
          workMode: workMode || "",
          description: description || "",
          requiredSkills: skills,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg(data?.error || "Could not tailor resume right now.");
        return;
      }
      setTailoredResume(data.resume ?? data);
    } catch {
      setErrorMsg("Network error while tailoring resume.");
    } finally {
      setTailoring(false);
    }
  }

  async function handleDownloadDocx() {
    if (!tailoredResume) return;
    setDownloadingDocx(true);
    setErrorMsg("");
    try {
      const res = await fetch("/api/resume/docx", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          jobId,
          jobTitle: title,
          company,
          resume: tailoredResume,
        }),
      });
      if (!res.ok) {
        setErrorMsg("Could not export .DOCX resume.");
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `Tailored_Resume_${(title || "Role").replace(/[^a-zA-Z0-9]/g, "_")}.docx`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch {
      setErrorMsg("Failed to download .DOCX resume.");
    } finally {
      setDownloadingDocx(false);
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={handleTailorResume}
          disabled={tailoring}
          className="inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-500 disabled:opacity-60"
        >
          <span>{tailoring ? "Tailoring ATS Resume..." : "Tailor ATS Resume Before Applying"}</span>
        </button>

        {applyUrl && (
          <a
            href={applyUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-emerald-700"
          >
            <span>Apply Directly on Employer Website →</span>
          </a>
        )}

        {tailoredResume && (
          <button
            type="button"
            onClick={handleDownloadDocx}
            disabled={downloadingDocx}
            className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-900 shadow-sm transition hover:bg-slate-50 disabled:opacity-60"
          >
            <span>{downloadingDocx ? "Exporting .DOCX..." : "Download Tailored .DOCX"}</span>
          </button>
        )}
      </div>

      {errorMsg && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-medium text-rose-700">
          {errorMsg}
        </div>
      )}

      {tailoredResume && (
        <pre className="rounded-xl border border-indigo-200 bg-indigo-50/60 p-4 text-xs text-slate-800 whitespace-pre-wrap leading-relaxed overflow-x-auto">
          {typeof tailoredResume === "string" ? tailoredResume : JSON.stringify(tailoredResume, null, 2)}
        </pre>
      )}
    </div>
  );
}
