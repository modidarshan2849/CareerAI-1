"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import type { StoredUserProfile } from "@/lib/userProfileStore";

function normalizeProfile(p: any): StoredUserProfile | null {
  if (!p || typeof p !== "object") return null;
  const rawRoles = Array.isArray(p.roles)
    ? p.roles
    : Array.isArray(p.work_experience || p.experience)
    ? (p.work_experience || p.experience).map((r: any) => ({
        title: String(r?.title || r?.position || r?.job_title || "").trim(),
        org: String(r?.org || r?.company || r?.employer || "").trim(),
        period: String(
          r?.period ||
            [r?.start_date || r?.startDate, r?.is_current ? "Present" : r?.end_date || r?.endDate]
              .filter(Boolean)
              .join(" - ")
        ).trim(),
        bullets: Array.isArray(r?.bullets)
          ? r.bullets.map(String).filter(Boolean)
          : Array.isArray(r?.achievements)
          ? r.achievements.map(String).filter(Boolean)
          : [],
      }))
    : [];

  const skills = Array.isArray(p.skills)
    ? p.skills
        .map((sk: any) => (typeof sk === "string" ? sk.trim() : String(sk?.skill_name || sk?.name || "").trim()))
        .filter(Boolean)
    : typeof p.profileSkillsText === "string"
    ? p.profileSkillsText
        .split(/[,;|]+/)
        .map((s: string) => s.trim())
        .filter(Boolean)
    : [];

  const candidateName = String(p.candidateName || p.fullName || p.full_name || "").trim();
  const candidateHeadline = String(p.candidateHeadline || p.headline || p.title || "").trim();
  const candidateContact = String(p.candidateContact || p.location || "").trim();
  const executiveSummary = String(p.executiveSummary || p.summary || "").trim();
  const educationAndCerts = Array.isArray(p.educationAndCerts) ? p.educationAndCerts.map(String).filter(Boolean) : [];
  const awardsAndImpact = Array.isArray(p.awardsAndImpact) ? p.awardsAndImpact.map(String).filter(Boolean) : [];

  if (!candidateName && rawRoles.length === 0 && skills.length === 0) return null;
  return {
    candidateName,
    candidateHeadline,
    candidateContact,
    executiveSummary,
    profileSkillsText: skills.join(", "),
    skills,
    roles: rawRoles,
    educationAndCerts,
    awardsAndImpact,
    activeResumeFilename: p.activeResumeFilename || p.attachedResume?.fileName || null,
  };
}

export function ProfileLocalFallback({
  hasServerData,
  serverProfile,
}: {
  hasServerData: boolean;
  serverProfile?: StoredUserProfile | null;
}) {
  const [profile, setProfile] = useState<StoredUserProfile | null>(() => normalizeProfile(serverProfile));

  useEffect(() => {
    const normalizedServer = normalizeProfile(serverProfile);
    if (normalizedServer) {
      setProfile(normalizedServer);
      try {
        localStorage.setItem("careerai_master_profile_v27", JSON.stringify(normalizedServer));
      } catch {}
      return;
    }

    try {
      const raw =
        localStorage.getItem("careerai_master_profile_v27") ||
        localStorage.getItem("careerai_master_profile") ||
        localStorage.getItem("careerai_profile");
      if (raw) {
        const localNorm = normalizeProfile(JSON.parse(raw));
        if (localNorm) setProfile(localNorm);
      }
    } catch {}

    fetch("/api/profile", { cache: "no-store", credentials: "include" })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        const apiNorm = normalizeProfile(data?.profile);
        if (apiNorm) {
          setProfile(apiNorm);
          try {
            localStorage.setItem("careerai_master_profile_v27", JSON.stringify(apiNorm));
          } catch {}
          return;
        }
        if (data?.authenticated && data?.source === "empty") {
          setProfile(null);
        }
      })
      .catch(() => {});
  }, [serverProfile]);

  if (!profile) {
    if (hasServerData) return null;
    return (
      <div className="rounded-2xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-900 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="font-bold">No Master Resume Uploaded Yet</div>
          <div className="text-xs text-amber-800 mt-0.5">
            Upload your resume (.PDF or .DOCX) to populate verified roles, tenure, and skill evidence.
          </div>
        </div>
        <Link href="/profile/upload" className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white hover:bg-indigo-700">
          Upload Resume Now →
        </Link>
      </div>
    );
  }

  return (
    <section className="rounded-2xl border border-indigo-200 bg-white p-6 shadow-xs space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <span className="text-[11px] font-bold uppercase tracking-wider text-indigo-600">
            {serverProfile ? "Verified Master Profile (Cloud KV)" : "Synced Master Profile"}
          </span>
          <h2 className="text-lg font-extrabold text-slate-900">
            {profile.candidateName || "Candidate Profile"}
          </h2>
          {profile.candidateHeadline && (
            <p className="text-sm font-semibold text-slate-700">{profile.candidateHeadline}</p>
          )}
          {profile.candidateContact && (
            <p className="text-xs text-slate-500 mt-0.5">{profile.candidateContact}</p>
          )}
          {profile.activeResumeFilename && (
            <p className="text-[11px] text-emerald-700 font-medium mt-1">
              Active file: {profile.activeResumeFilename}
            </p>
          )}
        </div>
        <Link href="/profile/upload" className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50">
          Re-Upload / Update Resume
        </Link>
      </div>

      {profile.executiveSummary && (
        <p className="text-xs leading-relaxed text-slate-700 bg-slate-50 rounded-xl p-3 border border-slate-100">
          {profile.executiveSummary}
        </p>
      )}

      {profile.skills.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {profile.skills.map((sk, idx) => (
            <span key={idx} className="rounded-full bg-indigo-50 border border-indigo-200 px-2.5 py-0.5 text-xs font-semibold text-indigo-700">
              {sk}
            </span>
          ))}
        </div>
      )}

      {profile.roles.length > 0 && (
        <div className="space-y-2.5 pt-2 border-t border-slate-100">
          {profile.roles.map((r, idx) => (
            <div key={idx} className="rounded-xl bg-slate-50 p-3 text-xs space-y-1">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <div className="font-bold text-slate-900">
                  {r.title}{r.org ? ` — ${r.org}` : ""}
                </div>
                {r.period && <span className="text-slate-500 font-medium">{r.period}</span>}
              </div>
              {Array.isArray(r.bullets) && r.bullets.length > 0 && (
                <ul className="list-disc pl-4 space-y-0.5 text-slate-600">
                  {r.bullets.slice(0, 4).map((b, bi) => (
                    <li key={bi}>{b}</li>
                  ))}
                </ul>
              )}
            </div>
          ))}
        </div>
      )}

      {profile.educationAndCerts.length > 0 && (
        <div className="pt-2 border-t border-slate-100 text-xs">
          <div className="font-bold uppercase tracking-wider text-slate-500 text-[10px] mb-1">
            Education &amp; Certifications
          </div>
          <ul className="space-y-0.5 text-slate-700">
            {profile.educationAndCerts.map((ed, idx) => (
              <li key={idx}>• {ed}</li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
