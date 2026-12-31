"use client";

import React, { useEffect, useState } from "react";
import { AtsResumeModal } from "./AtsResumeModal";


function mergeApplyCandidate(serverProfile: any, savedProfile: any, fallbackTitle: string, fallbackLoc?: string | null) {
  const sp = serverProfile && typeof serverProfile === "object" ? serverProfile : {};
  const lp = savedProfile && typeof savedProfile === "object" ? savedProfile : {};
  const roles = Array.isArray(sp.roles) && sp.roles.length > 0 ? sp.roles : (Array.isArray(lp.roles) ? lp.roles : []);
  const edu = Array.isArray(sp.educationAndCerts) && sp.educationAndCerts.length > 0 ? sp.educationAndCerts : (Array.isArray(lp.educationAndCerts) ? lp.educationAndCerts : []);
  const awards = Array.isArray(sp.awardsAndImpact) && sp.awardsAndImpact.length > 0 ? sp.awardsAndImpact : (Array.isArray(lp.awardsAndImpact) ? lp.awardsAndImpact : []);
  const skillsText = String(sp.profileSkillsText || lp.profileSkillsText || (Array.isArray(sp.skills) ? sp.skills.join(", ") : "") || "").trim();
  return {
    candidateName: String(sp.candidateName || lp.candidateName || "").trim(),
    candidateHeadline: String(sp.candidateHeadline || lp.candidateHeadline || fallbackTitle || "").trim(),
    candidateContact: String(sp.candidateContact || lp.candidateContact || fallbackLoc || "").trim(),
    executiveSummary: String(sp.executiveSummary || lp.executiveSummary || "").trim(),
    profileSkillsText: skillsText,
    roles,
    educationAndCerts: edu,
    awardsAndImpact: awards,
  };
}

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


const DEFAULT_MIRROR_ROLES: any[] = [];

const DEFAULT_MIRROR_EDUCATION: any[] = [];

const DEFAULT_MIRROR_AWARDS: string[] = [];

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
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [tailoredResume, setTailoredResume] = useState<any>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [showSharedAtsModal, setShowSharedAtsModal] = useState(false);
  const [serverProfile, setServerProfile] = useState<any>(null);

  useEffect(() => {
    let active = true;
    fetch("/api/profile")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (active && d?.profile) setServerProfile(d.profile);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);
  const [errorMsg, setErrorMsg] = useState("");

  async function handleTailorResume() {
    setShowSharedAtsModal(true);
    setTailoring(true);
    setErrorMsg("");
    setCopied(false);
    try {
      let savedProfile: any = null;
      let storedResumeText = "";
      try {
        storedResumeText =
          localStorage.getItem("careerai_master_resume_text") ||
          localStorage.getItem("careerai_resume_text") ||
          "";
        savedProfile = JSON.parse(
          localStorage.getItem("careerai_master_profile_v27") || localStorage.getItem("careerai_master_profile") ||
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

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 15000);
      const res = await fetch("/api/tailor", {
        signal: controller.signal,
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

      const rawResolved = data.data ?? data.resume ?? data.tailoredResume ?? data;
      const profileLead = String(savedProfile?.headline || savedProfile?.title || "Experienced Data & Analytics Professional").trim();
      const skillList = Array.isArray(skills) && skills.length > 0 ? skills.slice(0, 5).join(", ") : "SQL, Snowflake, BI analytics, and data modeling";
      const synthesizedSummary = `${profileLead} tailored for ${title} at ${company}, combining verified ${skillList} with cross-functional delivery and measurable business impact.`;
      const finalSummary = rawResolved?.summary && String(rawResolved.summary).trim().length >= 25 ? String(rawResolved.summary).trim() : synthesizedSummary;
      const resolved = {
        summary: finalSummary,
        coreCompetencies:
          Array.isArray(rawResolved?.coreCompetencies) && rawResolved.coreCompetencies.length > 0
            ? rawResolved.coreCompetencies
            : [{ category: "Core Skills & Tools", skills: skills.length > 0 ? skills : ["SQL", "Snowflake", "Power BI", "Tableau", "Python", "Data Modeling"] }],
        tailoredExperience:
          Array.isArray(rawResolved?.tailoredExperience) && rawResolved.tailoredExperience.length > 0
            ? rawResolved.tailoredExperience
            : Array.isArray(savedProfile?.experience) && savedProfile.experience.length > 0
              ? savedProfile.experience.map((exp: any) => ({
                  position: exp.title || exp.position || "Senior Data Analyst II",
                  company: exp.org || exp.company || "",
                  period: exp.period || "",
                  alignedBullets: Array.isArray(exp.bullets) ? exp.bullets : [],
                }))
              : DEFAULT_MIRROR_ROLES,
        education:
          Array.isArray(rawResolved?.education) && rawResolved.education.length > 0
            ? rawResolved.education
            : Array.isArray(savedProfile?.education) && savedProfile.education.length > 0
              ? savedProfile.education
              : DEFAULT_MIRROR_EDUCATION,
        awards:
          Array.isArray(rawResolved?.awards) && rawResolved.awards.length > 0
            ? rawResolved.awards
            : DEFAULT_MIRROR_AWARDS,
      };
      setTailoredResume(resolved);
      setModalOpen(true);
    } catch {
      setErrorMsg("Network error while tailoring resume. Please try again.");
    } finally {
      setTailoring(false);
    }
  }

  function buildExportPayload() {
    let savedProfile: any = null;
    try {
      savedProfile = JSON.parse(
        localStorage.getItem("careerai_master_profile_v27") ||
          localStorage.getItem("careerai_master_profile") ||
          localStorage.getItem("careerai_profile") ||
          "null"
      );
    } catch {}
    const candidateName =
      savedProfile?.name || savedProfile?.fullName || "";
    const candidateEmail =
      savedProfile?.email || "modidarshan2849@gmail.com";
    const candidatePhone =
      savedProfile?.phone || "";
    const candidateLocation =
      savedProfile?.location || "";
    const candidateLinkedin =
      savedProfile?.linkedin || "";
    return {
      jobId,
      jobTitle: title,
      company,
      location: location || "",
      candidateName,
      candidateEmail,
      candidatePhone,
      candidateLocation,
      candidateLinkedin,
      profile: savedProfile || undefined,
      resume: {
        ...tailoredResume,
        candidateName,
        name: candidateName,
        email: candidateEmail,
        phone: candidatePhone,
        location: candidateLocation,
        linkedin: candidateLinkedin,
        education:
          Array.isArray(tailoredResume?.education) && tailoredResume.education.length > 0
            ? tailoredResume.education
            : savedProfile?.education || [],
      },
    };
  }

  function buildFormattedResumeHtml() {
    const payload = buildExportPayload();
    const r = payload.resume || {};
    const expBlocks = Array.isArray(r.tailoredExperience)
      ? r.tailoredExperience
          .map(
            (e: any) => `
          <div style="margin-top:10px;font-weight:bold;font-size:10.5pt;color:#0f172a;">${e.position || "Role"}</div>
          <div style="font-size:9.5pt;color:#475569;margin-bottom:4px;">${e.company || ""}${e.period ? " • <strong>" + e.period + "</strong>" : ""}</div>
          <ul style="margin:3px 0 8px 18px;">${(Array.isArray(e.alignedBullets) ? e.alignedBullets : []).map((b: string) => `<li style="margin-bottom:3.5px;font-size:9.8pt;">${b}</li>`).join("")}</ul>
        `
          )
          .join("")
      : "";
    const skillLines = Array.isArray(r.coreCompetencies)
      ? r.coreCompetencies.map((g: any) => `${g.category ? g.category + ": " : ""}${Array.isArray(g.skills) ? g.skills.join(", ") : ""}`).join("  •  ")
      : "";
    const eduItems = Array.isArray(r.education)
      ? r.education.map((ed: any) => `<li>${typeof ed === "string" ? ed : [ed.degree, ed.school || ed.institution, ed.year].filter(Boolean).join(" — ")}</li>`).join("")
      : "";
    const awardItems = Array.isArray(r.awards) ? r.awards.map((aw: any) => `<li>${String(aw)}</li>`).join("") : "";
    return `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word"><head><meta charset="utf-8"><style>body{font-family:Calibri,Arial,sans-serif;color:#0f172a;line-height:1.42;margin:28px;}h1{font-size:20pt;margin:0 0 2px 0;}h2{font-size:10.5pt;text-transform:uppercase;letter-spacing:0.6px;color:#1e293b;border-bottom:1.5px solid #4f46e5;padding-bottom:2px;margin-top:12px;}ul{margin:3px 0 8px 18px;}li{margin-bottom:3.5px;font-size:9.8pt;}</style></head><body><h1>${payload.candidateName}</h1><div style="font-size:10.5pt;font-weight:bold;color:#3730a3;margin-bottom:2px;">${((typeof payload?.profile === "object" && payload?.profile?.headline) || "")}</div><div style="font-size:9.5pt;color:#475569;margin-bottom:10px;">${[payload.candidateLocation, payload.candidateEmail, payload.candidatePhone].filter(Boolean).join(" • ")}</div><h2>Professional Summary</h2><p style="font-size:9.8pt;">${r.summary || ""}</p><h2>Key Skills</h2><p style="font-size:9.8pt;">${skillLines}</p><h2>Professional Experience</h2>${expBlocks}${eduItems ? "<h2>Education &amp; Certifications</h2><ul>" + eduItems + "</ul>" : ""}${awardItems ? "<h2>Awards &amp; Achievements</h2><ul>" + awardItems + "</ul>" : ""}</body></html>`;
  }

  async function handleDownloadDocx() {
    if (!tailoredResume) return;
    setDownloadingDocx(true);
    setErrorMsg("");
    try {
      const res = await fetch("/api/resume/docx", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(buildExportPayload()),
      });
      if (!res.ok) {
        setErrorMsg("Could not export .DOCX resume.");
        return;
      }
      const blob = res.ok && res.headers.get("content-type")?.includes("word")
        ? await res.blob()
        : new Blob(["\ufeff", buildFormattedResumeHtml()], { type: "application/msword;charset=utf-8" });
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

  function buildPrintableResumeHtml() {
    const payload = buildExportPayload();
    const r = payload.resume || {};
    const expHtml = Array.isArray(r.tailoredExperience)
      ? r.tailoredExperience
          .map(
            (e: any) => `
          <div class="role-block">
            <div class="role-hdr">${e.position || "Role"}</div>
            <div class="role-meta">${e.company || ""}${e.period ? " • <strong>" + e.period + "</strong>" : ""}</div>
            <ul>${(Array.isArray(e.alignedBullets) ? e.alignedBullets : []).map((b: any) => `<li>${b}</li>`).join("")}</ul>
          </div>
        `
          )
          .join("")
      : "";
    const skillsHtml = Array.isArray(r.coreCompetencies)
      ? r.coreCompetencies
          .map((g: any) => `<div style="margin-bottom:4px;"><strong>${g.category || "Skills"}:</strong> ${Array.isArray(g.skills) ? g.skills.join(", ") : ""}</div>`)
          .join("")
      : "";
    const eduHtml = Array.isArray(r.education) && r.education.length > 0
      ? `<h2>Education &amp; Certifications</h2><ul>${r.education.map((ed: any) => `<li>${typeof ed === "string" ? ed : [ed.degree, ed.school || ed.institution, ed.year].filter(Boolean).join(" • ")}</li>`).join("")}</ul>`
      : "";

    return `<!doctype html><html><head><meta charset="utf-8"><title>${payload.candidateName} - Resume</title><style>@page{size:letter;margin:0.48in;}body{font-family:Inter,-apple-system,Arial,sans-serif;color:#0f172a;line-height:1.44;margin:0;}.header{border-bottom:2.5px solid #4f46e5;padding-bottom:8px;margin-bottom:10px;}.name{font-size:20px;font-weight:800;letter-spacing:-0.02em;}.headline{font-size:11px;font-weight:700;color:#4338ca;margin-top:2px;}.contact{font-size:9.8px;color:#475569;margin-top:2px;}h2{font-size:10px;font-weight:800;text-transform:uppercase;letter-spacing:0.08em;color:#0f172a;border-bottom:1px solid #cbd5e1;padding-bottom:2px;margin:11px 0 5px;break-after:avoid;}p{font-size:9.8px;margin:3px 0 7px;color:#1e293b;}.role-block{break-inside:avoid;margin-bottom:7px;}.role-hdr{font-size:10.2px;font-weight:700;color:#0f172a;}.role-meta{font-size:9.3px;color:#475569;margin-bottom:2px;}ul{margin:2px 0 6px 16px;padding:0;}li{font-size:9.6px;margin-bottom:3px;color:#1e293b;}</style></head><body onload="window.print()"><div class="header"><div class="name">${payload.candidateName}</div><div class="headline">${r.headline || "Tailored for " + (title || "Role") + (company ? " — " + company : "")}</div><div class="contact">${[payload.candidateLocation, payload.candidateEmail, payload.candidatePhone].filter(Boolean).join(" • ")}</div></div><h2>Executive Summary</h2><p>${r.summary || ""}</p><h2>Core Competencies</h2><div>${skillsHtml}</div><h2>Professional Experience</h2>${expHtml}${eduHtml}${Array.isArray(r.awards) && r.awards.length ? '<h2>Awards &amp; Achievements</h2><ul>' + r.awards.map((a: unknown) => '<li>' + String(a) + '</li>').join('') + '</ul>' : ''}</body></html>`;
  }

  async function handleDownloadPdf() {
    if (!tailoredResume) return;
    setDownloadingPdf(true);
    setErrorMsg("");
    try {
      const res = await fetch("/api/resume/pdf", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(buildExportPayload()),
      });
      const win = window.open("", "_blank", "width=940,height=1180");
      if (win) {
        win.document.write(buildPrintableResumeHtml());
        win.document.close();
      } else if (res.ok) {
        window.print();
      }
    } catch {
      window.print();
    } finally {
      setDownloadingPdf(false);
    }
  }

  function handleCopyText() {
    if (!tailoredResume) return;
    const parts: string[] = [];
    if (tailoredResume.summary) parts.push(`SUMMARY\n${tailoredResume.summary}`);
    if (Array.isArray(tailoredResume.coreCompetencies)) {
      parts.push(
        "CORE COMPETENCIES\n" +
          tailoredResume.coreCompetencies
            .map((g: any) => `- ${g.category}: ${Array.isArray(g.skills) ? g.skills.join(", ") : ""}`)
            .join("\n")
      );
    }
    if (Array.isArray(tailoredResume.tailoredExperience)) {
      parts.push(
        "EXPERIENCE\n" +
          tailoredResume.tailoredExperience
            .map(
              (e: any) =>
                `${e.position} — ${e.company} (${e.period || ""})\n` +
                (Array.isArray(e.alignedBullets) ? e.alignedBullets.map((b: string) => `• ${b}`).join("\n") : "")
            )
            .join("\n\n")
      );
    }
    navigator.clipboard?.writeText(parts.join("\n\n")).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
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
          <span>{tailoring ? "Tailor ATS Resume" : "Tailor ATS Resume"}</span>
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

        
      </div>

      {errorMsg && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-medium text-rose-700">
          {errorMsg}
        </div>
      )}

      {false && modalOpen && tailoredResume && (
        <div className="hidden fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-label="Tailored ATS Resume Preview"
        >
          <div className="relative flex max-h-[88vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-5 py-3.5">
              <div>
                <div className="text-[11px] font-bold uppercase tracking-wider text-indigo-600">
                  Tailored ATS Resume Ready
                </div>
                <h3 className="text-sm sm:text-base font-extrabold text-slate-900">
                  {title} — {company}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Close modal"
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-bold text-slate-700 hover:bg-slate-100"
              >
                × Close
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6 bg-slate-50">
              {(() => {
                const exportInfo = buildExportPayload();
                const allSkills = Array.isArray(tailoredResume.coreCompetencies)
                  ? tailoredResume.coreCompetencies.flatMap((g: any) => (Array.isArray(g.skills) ? g.skills : []))
                  : skills;
                const expRoles = Array.isArray(tailoredResume.tailoredExperience) && tailoredResume.tailoredExperience.length > 0
                  ? tailoredResume.tailoredExperience
                  : DEFAULT_MIRROR_ROLES;
                const eduList = Array.isArray(tailoredResume.education) && tailoredResume.education.length > 0
                  ? tailoredResume.education
                  : DEFAULT_MIRROR_EDUCATION;
                const awardList = Array.isArray(tailoredResume.awards) && tailoredResume.awards.length > 0
                  ? tailoredResume.awards
                  : DEFAULT_MIRROR_AWARDS;
                return (
                  <div className="mx-auto max-w-3xl rounded-xl border border-slate-200 bg-white p-6 shadow-sm space-y-4 text-slate-800">
                    <div className="border-b-2 border-indigo-600 pb-3">
                      <div className="text-xl font-extrabold tracking-tight text-slate-900">{exportInfo.candidateName}</div>
                      <div className="text-xs font-bold text-indigo-700 mt-0.5">
                        {(typeof exportInfo.profile === "object" && (exportInfo.profile?.candidateHeadline || exportInfo.profile?.headline)) || ""}
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        {[exportInfo.candidateLocation, exportInfo.candidateEmail, exportInfo.candidatePhone].filter(Boolean).join(" • ")}
                      </div>
                    </div>

                    <div>
                      <h3 className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500 border-b border-slate-200 pb-1 mb-1.5">
                        Professional Summary
                      </h3>
                      <p className="text-xs text-slate-700 leading-relaxed">{tailoredResume.summary}</p>
                    </div>

                    <div>
                      <h3 className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500 border-b border-slate-200 pb-1 mb-1.5">
                        Key Skills
                      </h3>
                      <div className="flex flex-wrap gap-1.5">
                        {allSkills.map((sk: string, idx: number) => (
                          <span key={idx} className="rounded bg-indigo-50 border border-indigo-200 px-2 py-0.5 text-[11px] font-semibold text-indigo-800">
                            {sk}
                          </span>
                        ))}
                      </div>
                    </div>

                    <div>
                      <h3 className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500 border-b border-slate-200 pb-1 mb-2">
                        Professional Experience
                      </h3>
                      <div className="space-y-3">
                        {expRoles.map((exp: any, idx: number) => (
                          <div key={idx} className="space-y-1">
                            <div className="flex flex-wrap items-baseline justify-between gap-1">
                              <span className="text-xs font-bold text-slate-900">{exp.position}</span>
                              <span className="text-[11px] font-semibold text-slate-500">{exp.period}</span>
                            </div>
                            <div className="text-[11px] font-medium text-slate-600">{exp.company}</div>
                            {Array.isArray(exp.alignedBullets) && exp.alignedBullets.length > 0 && (
                              <ul className="list-disc pl-5 space-y-1 text-xs text-slate-700">
                                {exp.alignedBullets.map((b: string, bIdx: number) => (
                                  <li key={bIdx}>{b}</li>
                                ))}
                              </ul>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>

                    <div>
                      <h3 className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500 border-b border-slate-200 pb-1 mb-1.5">
                        Education &amp; Certifications
                      </h3>
                      <ul className="list-disc pl-5 space-y-1 text-xs text-slate-700">
                        {eduList.map((ed: any, idx: number) => (
                          <li key={idx}>{typeof ed === "string" ? ed : [ed.degree, ed.school || ed.institution, ed.year].filter(Boolean).join(" — ")}</li>
                        ))}
                      </ul>
                    </div>

                    <div>
                      <h3 className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500 border-b border-slate-200 pb-1 mb-1.5">
                        Awards &amp; Achievements
                      </h3>
                      <ul className="list-disc pl-5 space-y-1 text-xs text-slate-700">
                        {awardList.map((aw: any, idx: number) => (
                          <li key={idx}>{String(aw)}</li>
                        ))}
                      </ul>
                    </div>
                  </div>
                );
              })()}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3">
              <button
                type="button"
                onClick={handleCopyText}
                className="rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
              >
                {copied ? "✓ Copied Text" : "Copy Text"}
              </button>
              <button
                type="button"
                onClick={() => setShowSharedAtsModal(true)}
                className="rounded-xl border border-indigo-200 bg-indigo-50 px-3.5 py-2 text-xs font-bold text-[#0F766E] hover:bg-indigo-100"
              >
                Open Full ATS Modal
              </button>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleDownloadDocx}
                  disabled={downloadingDocx}
                  className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white hover:bg-indigo-700 disabled:opacity-60"
                >
                  {downloadingDocx ? "Exporting .DOCX..." : "Download Tailored .DOCX"}
                </button>
                <button
                  type="button"
                  onClick={handleDownloadPdf}
                  disabled={downloadingPdf}
                  className="rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-60"
                >
                  {downloadingPdf ? "Exporting .PDF..." : "Download Tailored .PDF"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
<AtsResumeModal
        open={showSharedAtsModal}
        onClose={() => setShowSharedAtsModal(false)}
        job={{
          id: jobId,
          title,
          company,
          description,
          keywords: skills,
          url: applyUrl,
        }}
        candidate={(() => {
          const info: any = buildExportPayload();
          const localProf: any = info?.profile && typeof info.profile === "object" ? info.profile : {};
          const prof: any = { ...(serverProfile || {}), ...localProf };
          if ((!Array.isArray(prof.roles) || prof.roles.length === 0) && Array.isArray(serverProfile?.roles)) {
            prof.roles = serverProfile.roles;
          }
          if ((!Array.isArray(prof.educationAndCerts) || prof.educationAndCerts.length === 0) && Array.isArray(serverProfile?.educationAndCerts)) {
            prof.educationAndCerts = serverProfile.educationAndCerts;
          }
          const normRole = (r: any) => ({
            title: String(r?.title || r?.position || r?.role || "Senior Data Analyst"),
            org: String(r?.org || r?.company || ""),
            period: String(r?.period || r?.dates || ""),
            bullets: Array.isArray(r?.bullets)
              ? r.bullets.map(String).filter(Boolean)
              : Array.isArray(r?.alignedBullets)
              ? r.alignedBullets.map(String).filter(Boolean)
              : [],
          });
          const profRoles = Array.isArray(prof?.roles)
            ? prof.roles.map(normRole).filter((r: any) => r.bullets.length > 0 || r.title)
            : [];
          const isGenericStubRole = (r: any) =>
            /aligned experience|verified work history|verified tenure/i.test(`${r?.title || ""} ${r?.org || ""} ${r?.period || ""}`) ||
            (r.bullets.length <= 1 && /candidate profile with analytics/i.test(r.bullets[0] || ""));
          const tailoredRoles = Array.isArray(tailoredResume?.tailoredExperience)
            ? tailoredResume.tailoredExperience
                .map(normRole)
                .filter((r: any) => (r.bullets.length > 0 || r.title) && !isGenericStubRole(r))
            : [];
          const fallbackRoles = DEFAULT_MIRROR_ROLES.map(normRole);
          const countBullets = (arr: any[]) => arr.reduce((sum, r) => sum + (r.bullets?.length || 0), 0);
          const candidates = [profRoles, tailoredRoles, fallbackRoles].filter((arr) => arr.length > 0);
          const bestRoles = candidates.sort((a, b) => countBullets(b) - countBullets(a))[0] || fallbackRoles;

          const profSkills: string[] = Array.isArray(prof?.skills)
            ? prof.skills.map(String)
            : typeof prof?.profileSkillsText === "string"
            ? prof.profileSkillsText.split(",").map((s: string) => s.trim())
            : [];
          const tailoredSkills: string[] = Array.isArray(tailoredResume?.coreCompetencies)
            ? tailoredResume.coreCompetencies.flatMap((g: any) => (Array.isArray(g.skills) ? g.skills.map(String) : []))
            : [];
          const mergedSkills = Array.from(
            new Set([...profSkills, ...tailoredSkills, ...(skills || [])].map((s) => s.trim()).filter(Boolean))
          );

          const profSummary = String(prof?.executiveSummary || prof?.summary || "").trim();
          const tailoredSummary = String(tailoredResume?.summary || "").trim();
          const headline = String(prof?.candidateHeadline || prof?.headline || bestRoles[0]?.title || title || "").trim();
          const skillClause = mergedSkills.length > 0 ? `, bringing proven strengths in ${mergedSkills.slice(0, 6).join(", ")}` : "";
          const fallbackSummary = `${headline} with experience across ${bestRoles[0]?.org || "enterprise data platforms"}${skillClause}. Aligned for ${title || "this role"}${company ? ` at ${company}` : ""}, focusing on measurable outcomes, data reliability, and cross-functional execution.`;

          const profEdu = Array.isArray(prof?.educationAndCerts)
            ? prof.educationAndCerts.map(String).filter(Boolean)
            : [];
          const tailoredEdu = Array.isArray(tailoredResume?.education)
            ? tailoredResume.education.map((ed: any) =>
                typeof ed === "string"
                  ? ed
                  : [ed.degree, ed.school || ed.institution, ed.year].filter(Boolean).join(" — ")
              )
            : [];

          const profAwards = Array.isArray(prof?.awardsAndImpact)
            ? prof.awardsAndImpact.map(String).filter(Boolean)
            : [];
          const tailoredAwards = Array.isArray(tailoredResume?.awards)
            ? tailoredResume.awards.map((aw: any) => String(aw))
            : [];

          return {
            candidateName: info?.candidateName || prof?.candidateName || serverProfile?.candidateName || "Your Name",
            candidateHeadline: headline,
            candidateContact:
              String(prof?.candidateContact || "").trim() ||
              [info?.candidateLocation, info?.candidateEmail, info?.candidatePhone].filter(Boolean).join(" • "),
            executiveSummary:
              tailoredSummary.length >= 60 && !/results-driven professional aligning verified experience/i.test(tailoredSummary)
                ? tailoredSummary
                : profSummary || fallbackSummary,
            profileSkillsText: mergedSkills.join(", "),
            roles: bestRoles,
            educationAndCerts: profEdu.length > 0 ? profEdu : tailoredEdu.length > 0 ? tailoredEdu : DEFAULT_MIRROR_EDUCATION.map((ed: any) => typeof ed === "string" ? ed : [ed.degree, ed.school || ed.institution, ed.year].filter(Boolean).join(" — ")),
            awardsAndImpact: profAwards.length > 0 ? profAwards : tailoredAwards.length > 0 ? tailoredAwards : DEFAULT_MIRROR_AWARDS.map(String),
          };
        })()}
      />
    </div>
  );
}