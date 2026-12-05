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
            let savedProfile: any = null;
      let storedResumeText = "";
      try {
        storedResumeText =
          localStorage.getItem("careerai_master_resume_text") ||
          localStorage.getItem("careerai_resume_text") ||
          "";
        savedProfile = JSON.parse(
          localStorage.getItem("careerai_master_profile") ||
            localStorage.getItem("careerai_profile") ||
            "null"
        );
      } catch {}

      const masterResume =
        storedResumeText.trim() ||
        (savedProfile
          ? JSON.stringify(savedProfile)
          : "Candidate profile with analytics, data engineering, reporting, and cross-functional delivery experience.");

      const targetJobDescription = [
        `Role: ${title}`,
        `Company: ${company}`,
        location ? `Location: ${location}` : null,
        workMode ? `Work Mode: ${workMode}` : null,
        skills.length ? `Key Skills: ${skills.join(", ")}` : null,
        description || "",
      ]
        .filter(Boolean)
        .join("\n");

      const res = await fetch("/api/tailor", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          jobId,
          jobTitle: title,
          company,
          location: location || "",
          masterResume,
          targetJobDescription,
          jobDescription: targetJobDescription,
          requiredSkills: skills,
          profile: savedProfile,
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg(data?.error || "Could not tailor resume right now. Please try again.");
        return;
      }

      setTailoredResume(data.data ?? data.resume ?? data.tailoredResume ?? data);
    } catch {
      setErrorMsg("Network error while tailoring resume. Please try again.");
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
    <div className="space-y-4">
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
        <div className="rounded-2xl border border-indigo-200 bg-indigo-50/70 p-5 text-slate-800 space-y-4">
          {tailoredResume.summary && (
            <div>
              <div className="text-[11px] font-bold uppercase tracking-wider text-indigo-700 mb-1">
                Tailored Executive Summary
              </div>
              <p className="text-xs leading-relaxed text-slate-800">{tailoredResume.summary}</p>
            </div>
          )}

          {Array.isArray(tailoredResume.coreCompetencies) && tailoredResume.coreCompetencies.length > 0 && (
            <div>
              <div className="text-[11px] font-bold uppercase tracking-wider text-indigo-700 mb-1.5">
                Core Competencies
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {tailoredResume.coreCompetencies.map((grp: any, idx: number) => (
                  <div key={idx} className="rounded-lg bg-white/80 border border-indigo-100 px-3 py-2 text-xs">
                    <span className="font-semibold text-slate-900">{grp.category}: </span>
                    <span className="text-slate-700">
                      {Array.isArray(grp.skills) ? grp.skills.join(", ") : ""}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {Array.isArray(tailoredResume.tailoredExperience) && tailoredResume.tailoredExperience.length > 0 && (
            <div className="space-y-3">
              <div className="text-[11px] font-bold uppercase tracking-wider text-indigo-700">
                Aligned Experience Highlights
              </div>
              {tailoredResume.tailoredExperience.map((exp: any, idx: number) => (
                <div key={idx} className="rounded-xl bg-white/90 border border-indigo-100 p-3.5 text-xs space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-1 font-semibold text-slate-900">
                    <span>{exp.position} — {exp.company}</span>
                    <span className="text-[11px] font-normal text-slate-500">{exp.period}</span>
                  </div>
                  {Array.isArray(exp.alignedBullets) && (
                    <ul className="list-disc pl-4 space-y-1 text-slate-700 leading-relaxed">
                      {exp.alignedBullets.map((b: string, bi: number) => (
                        <li key={bi}>{b}</li>
                      ))}
                    </ul>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
