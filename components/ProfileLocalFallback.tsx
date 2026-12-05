"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";

export function ProfileLocalFallback({ hasServerData }: { hasServerData: boolean }) {
  const [localProfile, setLocalProfile] = useState<any>(null);

  useEffect(() => {
    try {
      const raw =
        localStorage.getItem("careerai_master_profile") ||
        localStorage.getItem("careerai_profile");
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === "object") setLocalProfile(parsed);
      }
    } catch {}
  }, []);

  if (hasServerData) return null;

  if (!localProfile) {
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

  const roles = Array.isArray(localProfile.work_experience || localProfile.experience)
    ? localProfile.work_experience || localProfile.experience
    : [];
  const skills = Array.isArray(localProfile.skills) ? localProfile.skills : [];

  return (
    <section className="rounded-2xl border border-indigo-200 bg-white p-6 shadow-xs space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <span className="text-[11px] font-bold uppercase tracking-wider text-indigo-600">Synced Local Master Profile</span>
          <h2 className="text-lg font-extrabold text-slate-900">{localProfile.fullName || localProfile.full_name || "Candidate Profile"}</h2>
          {(localProfile.headline || localProfile.title) && (
            <p className="text-xs text-slate-500">{localProfile.headline || localProfile.title}</p>
          )}
        </div>
        <Link href="/profile/upload" className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50">
          Re-Upload / Update Resume
        </Link>
      </div>
      {skills.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {skills.map((sk: any, idx: number) => (
            <span key={idx} className="rounded-full bg-indigo-50 border border-indigo-200 px-2.5 py-0.5 text-xs font-semibold text-indigo-700">
              {typeof sk === "string" ? sk : sk.skill_name || sk.name}
            </span>
          ))}
        </div>
      )}
      {roles.length > 0 && (
        <div className="space-y-2.5 pt-2 border-t border-slate-100">
          {roles.map((r: any, idx: number) => (
            <div key={idx} className="rounded-xl bg-slate-50 p-3 text-xs">
              <div className="font-bold text-slate-900">{r.position || r.title} — {r.company}</div>
              <div className="text-slate-500">{r.start_date || r.startDate || ""} {r.end_date || r.endDate ? `– ${r.end_date || r.endDate}` : ""}</div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
