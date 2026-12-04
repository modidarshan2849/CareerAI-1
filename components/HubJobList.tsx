import React from "react";
import Link from "next/link";
import { buildCompanySlug, buildJobSlug, sanitizeJobTitle } from "@/lib/jobSlug";

export interface HubJobItem {
  id: string | number;
  title: string | null;
  company: string | null;
  location?: string | null;
  salary_range?: string | null;
  work_mode?: string | null;
  job_type?: string | null;
  sponsorship_status?: string | null;
}

function isCleanValue(val?: string | null): boolean {
  if (!val) return false;
  return !/not disclosed|not specified|unknown|n\/a|none/i.test(val.trim());
}

export function HubJobList({
  jobs,
  emptyMessage = "No active verified roles matched this filter right now.",
}: {
  jobs: HubJobItem[];
  emptyMessage?: string;
}) {
  if (!jobs || jobs.length === 0) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center space-y-3">
        <p className="text-sm font-medium text-slate-600">{emptyMessage}</p>
        <Link
          href="/search"
          className="inline-flex items-center justify-center rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white hover:bg-indigo-700"
        >
          Search All Verified Openings →
        </Link>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 gap-3.5">
      {jobs.map((job) => {
        const companyName = String(job.company || "Verified Employer").trim();
        const initials = companyName
          .split(/\s+/)
          .slice(0, 2)
          .map((w) => w[0] || "")
          .join("")
          .toUpperCase();
        const hasSalary = isCleanValue(job.salary_range);
        const hasWorkMode = isCleanValue(job.work_mode);
        const hasJobType = isCleanValue(job.job_type);
        const hasSponsor = isCleanValue(job.sponsorship_status);
        const jobHref = `/jobs/${buildJobSlug(job)}`;
        const applyHref = `/apply/${encodeURIComponent(String(job.id))}`;

        return (
          <article
            key={String(job.id)}
            className="group rounded-2xl border border-slate-200/90 bg-white p-5 shadow-xs hover:border-indigo-400 hover:shadow-md transition"
          >
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div className="flex items-start gap-3.5 min-w-0">
                <div className="h-11 w-11 shrink-0 rounded-xl bg-slate-900 text-white font-mono text-xs font-extrabold flex items-center justify-center tracking-wider">
                  {initials || "CA"}
                </div>
                <div className="min-w-0 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <Link
                      href={`/companies/${buildCompanySlug(companyName)}`}
                      className="font-bold text-indigo-600 hover:underline"
                    >
                      {companyName}
                    </Link>
                    <span className="text-slate-300">&bull;</span>
                    <span className="text-slate-600 truncate">{job.location || "United States"}</span>
                  </div>

                  <h2 className="text-base sm:text-lg font-bold text-slate-900 group-hover:text-indigo-700 transition leading-snug">
                    <Link href={jobHref}>{sanitizeJobTitle(job.title)}</Link>
                  </h2>

                  {(hasSalary || hasWorkMode || hasJobType || hasSponsor) && (
                    <div className="flex flex-wrap items-center gap-2 pt-0.5 text-[11px] font-semibold">
                      {hasSalary && (
                        <span className="rounded-md bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 font-mono text-emerald-800">
                          {job.salary_range}
                        </span>
                      )}
                      {hasWorkMode && (
                        <span className="rounded-md bg-slate-100 px-2.5 py-0.5 text-slate-700">
                          {job.work_mode}
                        </span>
                      )}
                      {hasJobType && (
                        <span className="rounded-md bg-slate-100 px-2.5 py-0.5 text-slate-700">
                          {job.job_type}
                        </span>
                      )}
                      {hasSponsor && (
                        <span className="rounded-md bg-indigo-50 border border-indigo-200/80 px-2.5 py-0.5 text-indigo-700">
                          {job.sponsorship_status}
                        </span>
                      )}
                    </div>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-2.5 shrink-0 pt-2 lg:pt-0 border-t lg:border-t-0 border-slate-100">
                <Link
                  href={jobHref}
                  className="rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-bold text-slate-800 hover:bg-slate-50 transition"
                >
                  Role Brief
                </Link>
                <Link
                  href={applyHref}
                  className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white hover:bg-indigo-600 transition"
                >
                  Apply Direct &rarr;
                </Link>
              </div>
            </div>
          </article>
        );
      })}
    </div>
  );
}
