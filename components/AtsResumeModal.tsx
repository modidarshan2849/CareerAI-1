"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";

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

function escapeHtml(val: string): string {
  return String(val || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

let profileSyncTimer: any = null;
function persistLocalProfilePatch(patch: Record<string, any>) {
  try {
    const cur = JSON.parse(localStorage.getItem("careerai_master_profile_v27") || "{}");
    const next = { ...cur, ...patch };
    localStorage.setItem("careerai_master_profile_v27", JSON.stringify(next));
    if (profileSyncTimer) clearTimeout(profileSyncTimer);
    profileSyncTimer = setTimeout(() => {
      fetch("/api/profile", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(next),
      }).catch(() => {});
    }, 600);
  } catch {}
}

export function AtsResumeModal({
  open,
  onClose,
  inline = false,
  job,
  candidate,
  checkTerms = DEFAULT_ATS_CHECK_TERMS,
}: AtsResumeModalProps) {
  const [draftName, setDraftName] = useState<string>(candidate.candidateName || "");
  const [draftHeadline, setDraftHeadline] = useState<string>(candidate.candidateHeadline || "");
  const [draftContact, setDraftContact] = useState<string>(candidate.candidateContact || "");
  const [draftSummary, setDraftSummary] = useState<string>(candidate.executiveSummary || "");
  const [draftSkillsText, setDraftSkillsText] = useState<string>(candidate.profileSkillsText || "");
  const [draftRoles, setDraftRoles] = useState<ResumeExperienceRole[]>(candidate.roles || []);
  const [draftEdu, setDraftEdu] = useState<string[]>(candidate.educationAndCerts || []);
  const [draftAwards, setDraftAwards] = useState<string[]>(candidate.awardsAndImpact || []);
  const [activeRoleIdx, setActiveRoleIdx] = useState<number>(0);
  const [uploading, setUploading] = useState<boolean>(false);
  const [uploadMsg, setUploadMsg] = useState<string | null>(null);

  const lastSyncKeyRef = useRef<string>("");

  useEffect(() => {
    if (!open && !inline) return;
    const incomingRoles = Array.isArray(candidate.roles) ? candidate.roles : [];
    const key = `${job?.id || ""}::${open ? "1" : "0"}`;
    const incomingBullets = incomingRoles.reduce((s, r) => s + (r.bullets?.length || 0), 0);
    const currentBullets = draftRoles.reduce((s, r) => s + (r.bullets?.length || 0), 0);
    if (lastSyncKeyRef.current !== key || incomingBullets > currentBullets || (!draftName && candidate.candidateName)) {
      lastSyncKeyRef.current = key;
      if (candidate.candidateName) setDraftName(candidate.candidateName);
      if (candidate.candidateHeadline) setDraftHeadline(candidate.candidateHeadline);
      if (candidate.candidateContact) setDraftContact(candidate.candidateContact);
      if (candidate.executiveSummary || !draftSummary) setDraftSummary(candidate.executiveSummary || "");
      if (candidate.profileSkillsText || !draftSkillsText) setDraftSkillsText(candidate.profileSkillsText || "");
      if (incomingRoles.length > 0 || draftRoles.length === 0) setDraftRoles(incomingRoles);
      if (Array.isArray(candidate.educationAndCerts) && candidate.educationAndCerts.length > 0) setDraftEdu(candidate.educationAndCerts);
      if (Array.isArray(candidate.awardsAndImpact) && candidate.awardsAndImpact.length > 0) setDraftAwards(candidate.awardsAndImpact);
    }
  }, [open, inline, job?.id, candidate]);

  const effectiveSummary = useMemo(() => {
    if (draftSummary.trim()) return draftSummary.trim();
    const skillPreview = (draftSkillsText || "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 6)
      .join(", ");
    const leadOrg = draftRoles[0]?.org || "";
    const orgClause = leadOrg ? ` with experience across ${leadOrg}` : "";
    const skillClause = skillPreview ? `, bringing proven strengths in ${skillPreview}` : "";
    const roleTarget = job?.title
      ? ` Aligned for ${job.title}${job.company ? ` at ${job.company}` : ""}, focusing on measurable outcomes and cross-functional execution.`
      : "";
    return `${draftHeadline || draftRoles[0]?.title || "Experienced Professional"}${orgClause}${skillClause}.${roleTarget}`.trim();
  }, [draftSummary, draftHeadline, draftSkillsText, draftRoles, job?.title, job?.company]);

  const atsAudit = useMemo(() => {
    const jobText = `${job?.title || ""} ${job?.description || ""} ${(job?.keywords || []).join(" ")}`.toLowerCase();
    const resumeBlob = [
      draftHeadline || "",
      effectiveSummary,
      draftSkillsText || "",
      ...draftRoles.flatMap((r) => [r.title, r.org, r.period, ...(r.bullets || [])]),
      ...draftEdu,
      ...draftAwards,
    ]
      .join(" ")
      .toLowerCase();

    const skillsList = (draftSkillsText || "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const hasProfileContent = draftRoles.length > 0 || skillsList.length > 0;
    const dynamicTerms = Array.from(
      new Set([
        ...checkTerms,
        ...(Array.isArray(job?.keywords) ? job.keywords.map((k) => String(k || "").trim()).filter((k) => k.length >= 2) : []),
      ])
    );
    const matched = hasProfileContent
      ? dynamicTerms.filter((t) => jobText.includes(t.toLowerCase()) && resumeBlob.includes(t.toLowerCase()))
      : [];
    const missing = dynamicTerms.filter(
      (t) => jobText.includes(t.toLowerCase()) && (!hasProfileContent || !resumeBlob.includes(t.toLowerCase()))
    );
    const denom = matched.length + missing.length;
    const pct = !hasProfileContent ? 0 : denom > 0 ? Math.round((matched.length / denom) * 100) : 0;

    return { matched, missing, pct, skillsList };
  }, [job, draftHeadline, effectiveSummary, draftSkillsText, draftRoles, draftEdu, draftAwards, checkTerms]);

  if (!open && !inline) return null;

  const handleModalUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setUploadMsg(`Parsing "${file.name}"...`);
    try {
      const formData = new FormData();
      formData.append("file", file);
      const upRes = await fetch("/api/resume/upload", { method: "POST", body: formData });
      if (upRes.status === 401) {
        setUploadMsg("Please sign in first to parse and save your resume.");
        setUploading(false);
        return;
      }
      if (!upRes.ok) {
        setUploadMsg("Could not parse that file. Try a standard .pdf, .docx, or .txt resume.");
        setUploading(false);
        return;
      }
      const upJson = await upRes.json().catch(() => null);
      let p = upJson?.profile || null;
      if (!p) {
        const profRes = await fetch("/api/profile", { cache: "no-store" });
        const profJson = profRes.ok ? await profRes.json().catch(() => null) : null;
        p = profJson?.profile || null;
      }
      if (p) {
        if (p.candidateName) setDraftName(p.candidateName);
        if (p.candidateHeadline) setDraftHeadline(p.candidateHeadline);
        if (p.candidateContact) setDraftContact(p.candidateContact);
        if (p.profileSkillsText) setDraftSkillsText(p.profileSkillsText);
        if (p.executiveSummary) setDraftSummary(p.executiveSummary);
        if (Array.isArray(p.roles)) setDraftRoles(p.roles);
        if (Array.isArray(p.educationAndCerts)) setDraftEdu(p.educationAndCerts);
        if (Array.isArray(p.awardsAndImpact)) setDraftAwards(p.awardsAndImpact);
        setActiveRoleIdx(0);
        persistLocalProfilePatch(p);
        setUploadMsg(`Loaded ${p.roles?.length || 0} roles & ${p.skills?.length || 0} skills from "${file.name}".`);
      } else {
        setUploadMsg("Resume uploaded. Open /profile/review to verify details.");
      }
    } catch {
      setUploadMsg("Upload failed — please try again.");
    } finally {
      setUploading(false);
    }
  };

  const buildHtmlDocument = (autoPrint: boolean) => {
    const skillsHtml = atsAudit.skillsList
      .map((s) => `<span class="pill">${escapeHtml(s)}</span>`)
      .join(" ");
    const rolesHtml = draftRoles
      .map(
        (r) => `
        <div class="role">
          <div class="role-top">
            <span class="role-title">${escapeHtml(r.title)}</span>
            <span class="role-period">${escapeHtml(r.period)}</span>
          </div>
          <div class="role-org">${escapeHtml(r.org)}</div>
          <ul>${(r.bullets || []).map((b) => `<li>${escapeHtml(b)}</li>`).join("")}</ul>
        </div>`
      )
      .join("");
    const eduHtml = draftEdu.length
      ? `<h2>Education &amp; Certifications</h2><ul>${draftEdu.map((e) => `<li>${escapeHtml(e)}</li>`).join("")}</ul>`
      : "";
    const awardsHtml = draftAwards.length
      ? `<h2>Awards &amp; Achievements</h2><ul>${draftAwards.map((a) => `<li>${escapeHtml(a)}</li>`).join("")}</ul>`
      : "";

    return `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(draftName || "Resume")} - ATS Resume</title><style>
      @page{size:letter;margin:0.48in;}
      body{font-family:Inter,-apple-system,Arial,sans-serif;color:#14261E;line-height:1.45;margin:0;padding:18px;}
      .hdr{border-bottom:2px solid #0F766E;padding-bottom:8px;margin-bottom:12px;}
      .name{font-size:22px;font-weight:800;letter-spacing:-0.02em;}
      .hl{font-size:11.5px;font-weight:700;color:#0F766E;margin-top:2px;}
      .ct{font-size:10px;color:#64748b;margin-top:2px;}
      h2{font-size:10px;font-weight:800;text-transform:uppercase;letter-spacing:0.08em;color:#64748b;border-bottom:1px solid #e2e8f0;padding-bottom:3px;margin:12px 0 6px;}
      p{font-size:10.5px;margin:0 0 8px;color:#334155;}
      .pill{display:inline-block;padding:2px 7px;margin:0 4px 4px 0;border-radius:4px;background:#FAF8F5;border:1px solid #e2e8f0;font-size:10px;color:#1e293b;}
      .role{margin-bottom:9px;break-inside:avoid;}
      .role-top{display:flex;justify-content:space-between;align-items:baseline;gap:8px;}
      .role-title{font-size:11px;font-weight:700;color:#14261E;}
      .role-period{font-size:10px;font-weight:600;color:#0F766E;background:#eef2ff;padding:1px 6px;border-radius:4px;}
      .role-org{font-size:10px;font-style:italic;color:#64748b;margin-bottom:3px;}
      ul{margin:3px 0 6px 16px;padding:0;}
      li{font-size:10.2px;margin-bottom:3px;color:#334155;}
    </style></head><body>
      <div class="hdr">
        <div class="name">${escapeHtml(draftName || "Your Name")}</div>
        <div class="hl">${escapeHtml(draftHeadline)}</div>
        <div class="ct">${escapeHtml(draftContact)}</div>
      </div>
      <h2>Professional Summary</h2>
      <p>${escapeHtml(effectiveSummary)}</p>
      ${atsAudit.skillsList.length ? `<h2>Key Skills</h2><div>${skillsHtml}</div>` : ""}
      <h2>Professional Experience</h2>
      ${rolesHtml}
      ${eduHtml}
      ${awardsHtml}
      ${autoPrint ? "<script>window.onload = () => window.print();</script>" : ""}
    </body></html>`;
  };

  const downloadWordDoc = () => {
    const html = buildHtmlDocument(false);
    const blob = new Blob([html], { type: "application/msword" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const slug = (job?.company || "Tailored").replace(/[^a-z0-9]+/gi, "_");
    a.href = url;
    a.download = `${(draftName || "Resume").replace(/\s+/g, "_")}_${slug}_ATS_Resume.doc`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const exportPdf = () => {
    const win = window.open("", "_blank", "width=940,height=1180");
    if (!win) {
      window.print();
      return;
    }
    win.document.write(buildHtmlDocument(true));
    win.document.close();
  };

  const safeIdx = Math.min(activeRoleIdx, Math.max(0, draftRoles.length - 1));
  const activeRole = draftRoles[safeIdx];
  const updateActiveRole = (patch: Partial<ResumeExperienceRole>) => {
    const updated = [...draftRoles];
    updated[safeIdx] = { ...updated[safeIdx], ...patch };
    setDraftRoles(updated);
    persistLocalProfilePatch({ roles: updated });
  };

  return (
    <div
      className={
        inline
          ? "w-full"
          : "fixed inset-0 z-[80] bg-[#14261E]/70 backdrop-blur-xs flex items-center justify-center p-2 sm:p-6"
      }
      onClick={() => {
        if (!inline) onClose?.();
      }}
    >
      <div
        className={
          inline
            ? "bg-white w-full rounded-2xl border border-slate-200 flex flex-col overflow-hidden"
            : "bg-white w-full max-w-6xl max-h-[92vh] rounded-2xl border border-slate-300 shadow-2xl flex flex-col overflow-hidden"
        }
        onClick={(e) => e.stopPropagation()}
      >
        <div className="bg-[#14261E] text-white px-4 sm:px-6 py-3.5 flex flex-wrap items-center justify-between gap-3 shrink-0">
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
                {job?.title ? `${job.title} — ${job.company || "Verified Employer"}` : "Tailored Application"}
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
            {!inline && (
              <button
                type="button"
                onClick={() => onClose?.()}
                className="px-3.5 py-1.5 rounded-lg bg-rose-600/90 hover:bg-rose-600 text-white text-xs font-semibold"
              >
                ✕ Close
              </button>
            )}
          </div>
        </div>

        <div
          className={
            inline
              ? "p-4 sm:p-6 grid grid-cols-1 lg:grid-cols-12 gap-5 items-start bg-[#FAF8F5]"
              : "p-4 sm:p-6 overflow-y-auto grid grid-cols-1 lg:grid-cols-12 gap-6 items-start bg-[#FAF8F5]"
          }
        >
          <div className="lg:col-span-4 space-y-3.5 text-xs bg-white p-4 rounded-xl border border-slate-200">
            <div className="font-extrabold uppercase tracking-wider text-slate-500 border-b border-slate-100 pb-2">
              Customize &amp; Keyword Check
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-[#FAF8F5] px-2.5 py-1.5 text-[11px] font-bold text-slate-800 hover:bg-slate-100">
                <span>{uploading ? "Parsing Resume..." : "Upload / Refresh Resume"}</span>
                <input
                  type="file"
                  accept=".pdf,.doc,.docx,.txt"
                  onChange={handleModalUpload}
                  disabled={uploading}
                  className="hidden"
                />
              </label>
              <button
                type="button"
                onClick={() => {
                  const next = [
                    ...draftRoles,
                    { title: "Role Title", org: "Company Name", period: "2024 - Present", bullets: ["Delivered measurable outcomes..."] },
                  ];
                  setDraftRoles(next);
                  setActiveRoleIdx(next.length - 1);
                  persistLocalProfilePatch({ roles: next });
                }}
                className="rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 text-[11px] font-bold text-[#0F766E] hover:bg-indigo-100"
              >
                + Add Role
              </button>
            </div>

            {uploadMsg && (
              <div className="rounded-lg border border-slate-200 bg-[#FAF8F5] px-2.5 py-1.5 text-[11px] text-slate-700">
                {uploadMsg}
              </div>
            )}

            <div>
              <label className="block font-bold text-slate-700 mb-1">Professional Summary</label>
              <textarea
                rows={4}
                value={effectiveSummary}
                onChange={(e) => {
                  setDraftSummary(e.target.value);
                  persistLocalProfilePatch({ executiveSummary: e.target.value });
                }}
                className="w-full rounded-lg border border-slate-300 bg-white p-2.5 text-slate-800 leading-relaxed focus:border-[#0F766E] focus:outline-none"
              />
            </div>

            {activeRole ? (
              <div className="space-y-2">
                {draftRoles.length > 1 && (
                  <select
                    value={safeIdx}
                    onChange={(e) => setActiveRoleIdx(Number(e.target.value))}
                    className="w-full rounded-lg border border-slate-300 bg-[#FAF8F5] px-2.5 py-1.5 text-xs font-semibold text-slate-800"
                  >
                    {draftRoles.map((r, i) => (
                      <option key={i} value={i}>
                        {r.title || `Role ${i + 1}`} {r.org ? `— ${r.org.slice(0, 32)}` : ""}
                      </option>
                    ))}
                  </select>
                )}
                <input
                  type="text"
                  value={activeRole.title}
                  onChange={(e) => updateActiveRole({ title: e.target.value })}
                  placeholder="Job Title"
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800"
                />
                <div className="grid grid-cols-2 gap-1.5">
                  <input
                    type="text"
                    value={activeRole.org}
                    onChange={(e) => updateActiveRole({ org: e.target.value })}
                    placeholder="Company"
                    className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1 text-[11px] text-slate-700"
                  />
                  <input
                    type="text"
                    value={activeRole.period}
                    onChange={(e) => updateActiveRole({ period: e.target.value })}
                    placeholder="Dates"
                    className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1 text-[11px] text-slate-700"
                  />
                </div>
                <label className="block font-bold text-slate-700">Role Bullets (one per line)</label>
                <textarea
                  rows={6}
                  value={(activeRole.bullets || []).join("\n")}
                  onChange={(e) =>
                    updateActiveRole({ bullets: e.target.value.split("\n").filter((l) => l.trim().length > 0) })
                  }
                  className="w-full rounded-lg border border-slate-300 bg-white p-2.5 text-slate-800 leading-relaxed focus:border-[#0F766E] focus:outline-none"
                />
              </div>
            ) : (
              <div className="rounded-lg border border-indigo-200 bg-indigo-50/70 p-3 text-[11px] text-slate-700 space-y-2">
                <p className="font-semibold text-slate-900">No work history loaded yet.</p>
                <p>Click <strong>Upload / Refresh Resume</strong> above (or <strong>+ Add Role</strong>) to populate your verified roles, skills, and education.</p>
              </div>
            )}

            {atsAudit.matched.length > 0 && (
              <div className="bg-emerald-50 border border-emerald-200 rounded-lg p-2.5 text-[11px] text-emerald-950">
                <strong>Matched ATS Terms ({atsAudit.matched.length}):</strong> {atsAudit.matched.join(", ")}
              </div>
            )}

            {atsAudit.missing.length > 0 && (
              <div className="bg-amber-50 border border-amber-200 rounded-lg p-2.5 text-[11px] text-amber-950 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <strong>Missing ATS Keywords ({atsAudit.missing.length})</strong>
                  <button
                    type="button"
                    onClick={() => {
                      const merged = Array.from(new Set([...atsAudit.skillsList, ...atsAudit.missing])).join(", ");
                      setDraftSkillsText(merged);
                      persistLocalProfilePatch({ profileSkillsText: merged, skills: merged.split(",").map((s) => s.trim()).filter(Boolean) });
                    }}
                    className="rounded bg-amber-600 px-2 py-0.5 text-[10px] font-bold text-white hover:bg-amber-700"
                  >
                    + Add All to Skills
                  </button>
                </div>
                <div className="flex flex-wrap gap-1">
                  {atsAudit.missing.map((kw) => (
                    <button
                      key={kw}
                      type="button"
                      onClick={() => {
                        const merged = Array.from(new Set([...atsAudit.skillsList, kw])).join(", ");
                        setDraftSkillsText(merged);
                        persistLocalProfilePatch({ profileSkillsText: merged, skills: merged.split(",").map((s) => s.trim()).filter(Boolean) });
                      }}
                      className="rounded border border-amber-300 bg-white px-2 py-0.5 text-[10px] font-semibold text-amber-900 hover:bg-amber-100"
                    >
                      + {kw}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          <article className="lg:col-span-8 bg-white rounded-xl border border-slate-300 p-5 sm:p-8 shadow-sm space-y-4">
            <div className="border-b-2 border-[#0F766E] pb-3">
              <h2 className="text-xl sm:text-2xl font-extrabold tracking-tight text-[#14261E]">
                {draftName || "Your Name"}
              </h2>
              {draftHeadline && <div className="text-xs font-bold text-[#0F766E] mt-0.5">{draftHeadline}</div>}
              {draftContact && <div className="text-[11px] text-slate-500 mt-0.5">{draftContact}</div>}
            </div>

            <div>
              <h3 className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500 mb-1">
                Professional Summary
              </h3>
              <p className="text-xs text-slate-700 leading-relaxed">{effectiveSummary}</p>
            </div>

            {atsAudit.skillsList.length > 0 && (
              <div>
                <h3 className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500 mb-1.5">
                  Key Skills
                </h3>
                <div className="flex flex-wrap gap-1.5">
                  {atsAudit.skillsList.map((skill) => (
                    <span
                      key={skill}
                      className="px-2 py-0.5 rounded bg-[#FAF8F5] text-slate-800 border border-slate-200 text-[11px] font-medium"
                    >
                      {skill}
                    </span>
                  ))}
                </div>
              </div>
            )}

            <div className="space-y-3.5 pt-1">
              <h3 className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500 border-b border-slate-100 pb-1">
                Professional Experience
              </h3>

              {draftRoles.length === 0 ? (
                <p className="text-xs text-slate-500 italic">
                  Upload your resume on the left (or click + Add Role) to populate your verified work experience here.
                </p>
              ) : (
                draftRoles.map((role, rIdx) => (
                  <div key={rIdx} className="space-y-1">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <div className="text-xs font-bold text-[#14261E]">{role.title}</div>
                      {role.period && (
                        <span className="text-[11px] font-semibold text-[#0F766E] bg-indigo-50 px-2 py-0.5 rounded">
                          {role.period}
                        </span>
                      )}
                    </div>
                    {role.org && <div className="text-[11px] italic text-slate-500">{role.org}</div>}
                    <ul className="mt-1 space-y-1.5 list-disc pl-4 text-xs text-slate-700 leading-relaxed">
                      {(role.bullets || []).map((b, bIdx) => (
                        <li key={bIdx}>{b}</li>
                      ))}
                    </ul>
                  </div>
                ))
              )}
            </div>

            {draftEdu.length > 0 && (
              <div className="space-y-1.5 pt-1">
                <h3 className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500 border-b border-slate-100 pb-1">
                  Education &amp; Certifications
                </h3>
                <ul className="space-y-1.5 list-disc pl-4 text-xs text-slate-700 leading-relaxed">
                  {draftEdu.map((b, idx) => (
                    <li key={idx}>{b}</li>
                  ))}
                </ul>
              </div>
            )}

            {draftAwards.length > 0 && (
              <div className="space-y-1.5 pt-1">
                <h3 className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500 border-b border-slate-100 pb-1">
                  Awards &amp; Achievements
                </h3>
                <ul className="space-y-1.5 list-disc pl-4 text-xs text-slate-700 leading-relaxed">
                  {draftAwards.map((b, idx) => (
                    <li key={idx}>{b}</li>
                  ))}
                </ul>
              </div>
            )}
          </article>
        </div>
      </div>
    </div>
  );
}
