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
  const [tailoredObj, setTailoredObj] = useState<any>(null);
  const [tailoredText, setTailoredText] = useState("");
  const [errorMsg, setErrorMsg] = useState("");

  async function handleTailorResume() {
    setTailoring(true);
    setErrorMsg("");
    try {
      let profileData: Record<string, any> = {};
      try {
        profileData = JSON.parse(
          localStorage.getItem("careerai_master_profile") ||
            localStorage.getItem("careerai_profile") ||
            "{}"
        );
      } catch {}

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
          profile: profileData,
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg(data?.error || "Unable to tailor resume right now. Please try again.");
        return;
      }

      const structured = data?.resume || data?.tailoredResume || data?.tailored_resume || null;
      setTailoredObj(structured);

      const formatted =
        typeof structured === "string"
          ? structured
          : structured
          ? [
              structured.headline ? `Headline: ${structured.headline}` : null,
              structured.summary ? `Summary: ${structured.summary}` : null,
              Array.isArray(structured.bullets) && structured.bullets.length > 0
                ? `Key Tailored Bullets:\n- ${structured.bullets.join("\n- ")}`
                : null,
              Array.isArray(structured.matchedSkills) && structured.matchedSkills.length > 0
                ? `Matched Skills: ${structured.matchedSkills.join(", ")}`
                : null,
            ]
              .filter(Boolean)
              .join("\n\n")
          : data?.text || data?.message || `Tailored ATS resume ready for ${title} at ${company}.`;

      setTailoredText(formatted);
    } catch {
      setErrorMsg("Network error while tailoring resume. Please try again.");
    } finally {
      setTailoring(false);
    }
  }

  async function handleDownloadDocx() {
    if (!tailoredObj && !tailoredText) return;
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
          resume: tailoredObj || { summary: tailoredText },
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
          className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-500 disabled:opacity-60 focus:outline-none focus:ring-2 focus:ring-indigo-400"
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

        {(tailoredObj || tailoredText) && (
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

      {tailoredText && (
        <div className="rounded-xl border border-indigo-200 bg-indigo-50/60 p-4 text-xs text-slate-800 whitespace-pre-wrap leading-relaxed">
          {tailoredText}
        </div>
      )}
    </div>
  );
}
