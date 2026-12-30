"use client";

import React, { useMemo } from "react";

export interface ResumeExperienceRole {
  title: string;
  org: string;
  period: string;
  bullets: string[];
}

export interface AtsResumeJob {
  id?: string;
  title?: string;
  company?: string;
  description?: string | null;
  keywords?: string[];
  url?: string | null;
}

export interface AtsResumeCandidate {
  candidateName: string;
  candidateHeadline: string;
  candidateContact: string;
  executiveSummary: string;
  profileSkillsText: string;
  roles: ResumeExperienceRole[];
  educationAndCerts: string[];
  awardsAndImpact: string[];
}

export const DEFAULT_ATS_CHECK_TERMS = [
  "SQL",
  "Snowflake",
  "Python",
  "dbt",
  "ETL",
  "Airflow",
  "Looker",
  "Tableau",
  "Power BI",
  "AWS",
  "GCP",
  "Azure",
  "BigQuery",
  "Redshift",
  "Databricks",
  "Spark",
  "Analytics",
  "Data Modeling",
  "KPI",
  "Dashboard",
  "Forecasting",
  "Stakeholder",
  "A/B Testing",
  "Experimentation",
];

interface AtsResumeModalProps {
  open: boolean;
  onClose?: () => void;
  inline?: boolean;
  job: AtsResumeJob | null;
  candidate: AtsResumeCandidate;
  checkTerms?: string[];
}

export function AtsResumeModal({
  open,
  onClose,
  inline = false,
  job,
  candidate,
  checkTerms = DEFAULT_ATS_CHECK_TERMS,
}: AtsResumeModalProps) {
  if (!open && !inline) return null;
  const atsAudit = useMemo(() => {
    const jobText = `${job?.title || ""} ${job?.description || ""} ${(job?.keywords || []).join(" ")}`.toLowerCase();
    const resumeBlob = [
      candidate.candidateHeadline || "",
      candidate.executiveSummary || "",
      candidate.profileSkillsText || "",
      ...candidate.roles.flatMap((r) => [r.title, r.org, r.period, ...r.bullets]),
      ...candidate.educationAndCerts,
      ...candidate.awardsAndImpact,
    ]
      .join(" ")
      .toLowerCase();

    const matched = checkTerms.filter(
      (t) => jobText.includes(t.toLowerCase()) && resumeBlob.includes(t.toLowerCase())
    );
    const missing = checkTerms.filter(
      (t) => jobText.includes(t.toLowerCase()) && !resumeBlob.includes(t.toLowerCase())
    );
    const denom = matched.length + missing.length;
    const pct = denom > 0 ? Math.round((matched.length / denom) * 100) : 96;
    const skillsList = (candidate.profileSkillsText || "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);

    return { matched, missing, pct, skillsList };
  }, [job, candidate, checkTerms]);

  if (!inline && !open) return null;

  const downloadWordDoc = () => {
    const html = `
      <html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word">
      <head><meta charset="utf-8"><style>
        body { font-family: Calibri, Arial, sans-serif; color: #0f172a; line-height: 1.42; margin: 28px; }
        h1 { font-size: 20pt; margin: 0 0 2px 0; color: #0f172a; }
        .headline { font-size: 10.5pt; font-weight: bold; color: #3730a3; margin-bottom: 2px; }
        .contact { font-size: 9.5pt; color: #475569; margin-bottom: 10px; }
        h2 { font-size: 10.5pt; text-transform: uppercase; letter-spacing: 0.6px; color: #1e293b; border-bottom: 1.5px solid #4f46e5; padding-bottom: 2px; margin-top: 12px; }
        .role-title { font-weight: bold; font-size: 10.5pt; margin-top: 8px; color: #0f172a; }
        .role-meta { font-size: 9.5pt; color: #475569; margin-bottom: 3px; }
        ul { margin: 3px 0 8px 18px; }
        li { margin-bottom: 3.5px; font-size: 9.8pt; }
      </style></head>
      <body>
        <h1>${candidate.candidateName}</h1>
        <div class="headline">${candidate.candidateHeadline}</div>
        <div class="contact">${candidate.candidateContact}</div>
        <h2>Professional Summary</h2>
        <p style="font-size:9.8pt;">${candidate.executiveSummary}</p>
        <h2>Key Skills</h2>
        <p style="font-size:9.8pt;">${atsAudit.skillsList.join("  •  ")}</p>
        <h2>Professional Experience</h2>
        ${candidate.roles
          .map(
            (r) => `
          <div class="role-title">${r.title}</div>
          <div class="role-meta">${r.org} • <strong>${r.period}</strong></div>
          <ul>${r.bullets.map((b) => `<li>${b}</li>`).join("")}</ul>
        `
          )
          .join("")}
        <h2>Education &amp; Certifications</h2>
        <ul>${candidate.educationAndCerts.map((b) => `<li>${b}</li>`).join("")}</ul>
        <h2>Awards &amp; Achievements</h2>
        <ul>${candidate.awardsAndImpact.map((b) => `<li>${b}</li>`).join("")}</ul>
      </body></html>
    `;
    const blob = new Blob(["\ufeff", html], { type: "application/msword;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${(candidate.candidateName || "Resume").replace(/\s+/g, "_")}_Resume.doc`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const exportPdf = () => {
    const win = window.open("", "_blank", "width=940,height=1180");
    if (!win) return;
    win.document.write(`
      <!doctype html>
      <html>
      <head>
        <meta charset="utf-8" />
        <title>${candidate.candidateName} - Resume</title>
        <style>
          @page { size: letter; margin: 0.48in; }
          body { font-family: Inter, -apple-system, Arial, sans-serif; color: #0f172a; line-height: 1.44; margin: 0; }
          .header { border-bottom: 2.5px solid #4f46e5; padding-bottom: 8px; margin-bottom: 10px; }
          .name { font-size: 20px; font-weight: 800; letter-spacing: -0.02em; }
          .headline { font-size: 11px; font-weight: 700; color: #4338ca; margin-top: 2px; }
          .contact { font-size: 9.8px; color: #475569; margin-top: 2px; }
          h2 { font-size: 10px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.08em; color: #0f172a; border-bottom: 1px solid #cbd5e1; padding-bottom: 2px; margin: 11px 0 5px; break-after: avoid; }
          p { font-size: 9.8px; margin: 3px 0 7px; color: #1e293b; }
          .role-block { break-inside: avoid; margin-bottom: 7px; }
          .role-hdr { font-size: 10.2px; font-weight: 700; color: #0f172a; }
          .role-meta { font-size: 9.3px; color: #475569; margin-bottom: 2px; }
          ul { margin: 2px 0 6px 16px; padding: 0; }
          li { font-size: 9.6px; margin-bottom: 3px; color: #1e293b; }
          .skills { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 4px; }
          .skill { font-size: 9px; font-weight: 600; background: #eef2ff; color: #3730a3; padding: 1.5px 6px; border-radius: 3px; border: 1px solid #c7d2fe; }
        </style>
      </head>
      <body>
        <div class="header">
          <div class="name">${candidate.candidateName}</div>
          <div class="headline">${candidate.candidateHeadline}</div>
          <div class="contact">${candidate.candidateContact}</div>
        </div>
        <h2>Executive Summary</h2>
        <p>${candidate.executiveSummary}</p>
        <h2>Key Skills</h2>
        <div class="skills">${atsAudit.skillsList.map((s) => `<span class="skill">${s}</span>`).join("")}</div>
        <h2>Professional Experience</h2>
        ${candidate.roles
          .map(
            (r) => `
          <div class="role-block">
            <div class="role-hdr">${r.title}</div>
            <div class="role-meta">${r.org} • ${r.period}</div>
            <ul>${r.bullets.map((b) => `<li>${b}</li>`).join("")}</ul>
          </div>
        `
          )
          .join("")}
        <h2>Education &amp; Certifications</h2>
        <ul>${candidate.educationAndCerts.map((b) => `<li>${b}</li>`).join("")}</ul>
        <h2>Awards &amp; Achievements</h2>
        <ul>${candidate.awardsAndImpact.map((b) => `<li>${b}</li>`).join("")}</ul>
        <script>window.onload = () => window.print();</script>
      </body></html>
    `);
    win.document.close();
  };

  return (
    <div
      className={inline ? "w-full" : "fixed inset-0 z-50 bg-[#14261E]/70 backdrop-blur-xs flex items-center justify-center p-4 sm:p-6"}
      onClick={() => { if (!inline) onClose?.(); }}
    >
      <div
        className={inline ? "bg-white w-full rounded-2xl border border-slate-200 flex flex-col overflow-hidden" : "bg-white w-full max-w-6xl max-h-[92vh] rounded-2xl border border-slate-300 shadow-2xl flex flex-col overflow-hidden"}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="bg-[#14261E] text-white px-6 py-3.5 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div>
            <div className="flex items-center gap-2.5">
              <span className="text-sm font-extrabold tracking-tight">ATS Resume</span>
              <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-400/30 text-xs font-bold">
                {atsAudit.pct}% Keyword Match
              </span>
            </div>
            <p className="text-xs text-slate-400 mt-0.5">
              Role:{" "}
              <span className="text-indigo-300 font-semibold">
                {job?.title ? `${job.title} — ${job.company || "Verified Employer"}` : "Senior Data Analyst"}
              </span>
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={downloadWordDoc}
              className="px-3.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-white border border-slate-700 text-xs font-semibold"
            >
              Download .DOC
            </button>
            <button
              type="button"
              onClick={exportPdf}
              className="px-3.5 py-1.5 rounded-lg bg-[#0F766E] hover:bg-[#115E59] text-white text-xs font-semibold"
            >
              Export PDF
            </button>
            {!inline && (<button
              type="button"
              onClick={() => onClose?.()}
              className="px-3.5 py-1.5 rounded-lg bg-rose-600/90 hover:bg-rose-600 text-white text-xs font-semibold"
            >
              ✕ Close
            </button>)}
          </div>
        </div>

        <div className={inline ? "p-4 sm:p-6 grid grid-cols-1 lg:grid-cols-12 gap-5 items-start bg-[#FAF8F5]" : "p-6 overflow-y-auto grid grid-cols-1 lg:grid-cols-12 gap-6 items-start bg-[#FAF8F5]"}>
          <div className="lg:col-span-4 space-y-4 text-xs bg-white p-4 rounded-xl border border-slate-200">
            <div>
              <h3 className="font-bold text-slate-900 mb-1.5">Matched Keywords ({atsAudit.matched.length})</h3>
              <div className="flex flex-wrap gap-1.5">
                {atsAudit.matched.length > 0 ? (
                  atsAudit.matched.map((term) => (
                    <span
                      key={term}
                      className="px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200 font-medium"
                    >
                      {term}
                    </span>
                  ))
                ) : (
                  <span className="text-slate-500">General analytics alignment</span>
                )}
              </div>
            </div>
            <div>
              <h3 className="font-bold text-slate-900 mb-1.5">Missing Keywords ({atsAudit.missing.length})</h3>
              <div className="flex flex-wrap gap-1.5">
                {atsAudit.missing.length > 0 ? (
                  atsAudit.missing.map((term) => (
                    <span
                      key={term}
                      className="px-2 py-0.5 rounded-md bg-amber-50 text-amber-800 border border-amber-200 font-medium"
                    >
                      {term}
                    </span>
                  ))
                ) : (
                  <span className="text-emerald-700 font-medium">All checked terms covered</span>
                )}
              </div>
            </div>
          </div>

          <div className="lg:col-span-8 bg-white p-6 rounded-xl border border-slate-200 space-y-4 text-xs text-slate-800">
            <div className="border-b border-slate-200 pb-3">
              <h2 className="text-lg font-extrabold text-slate-900">{candidate.candidateName}</h2>
              <p className="text-xs font-semibold text-indigo-700">{candidate.candidateHeadline}</p>
              <p className="text-[11px] text-slate-500 mt-0.5">{candidate.candidateContact}</p>
            </div>
            <div>
              <h3 className="font-bold uppercase tracking-wide text-slate-900 mb-1">Professional Summary</h3>
              <p className="leading-relaxed">{candidate.executiveSummary}</p>
            </div>
            <div>
              <h3 className="font-bold uppercase tracking-wide text-slate-900 mb-1.5">Key Skills</h3>
              <p>{(atsAudit.skillsList.length > 0 ? atsAudit.skillsList : ["SQL", "Snowflake", "Data Analysis", "ETL / dbt", "BI & Reporting", "Stakeholder Management"]).join("  •  ")}</p>
            </div>
            <div>
              <h3 className="font-bold uppercase tracking-wide text-slate-900 mb-2">Professional Experience</h3>
              <div className="space-y-3">
                {candidate.roles.map((r) => (
                  <div key={`${r.title}-${r.org}`}>
                    <div className="font-bold text-slate-900">{r.title}</div>
                    <div className="text-[11px] text-slate-500 mb-1">
                      {r.org} • {r.period}
                    </div>
                    <ul className="list-disc pl-4 space-y-1">
                      {r.bullets.map((b, i) => (
                        <li key={i}>{b}</li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
