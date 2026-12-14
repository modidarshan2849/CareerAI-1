"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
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

const GUEST_SAMPLE_LIMIT = 10;

export function HubJobList({
  jobs,
  emptyMessage = "No active verified roles matched this filter right now.",
  guestLimit = GUEST_SAMPLE_LIMIT,
}: {
  jobs: HubJobItem[];
  emptyMessage?: string;
  guestLimit?: number;
}) {
  const [isAuthenticated, setIsAuthenticated] = useState(false);

  useEffect(() => {
    let active = true;
    try {
      const supabase = createClient();
      supabase.auth
        .getSession()
        .then(({ data }: { data?: { session?: { user?: unknown } | null } | null }) => {
          if (active && data?.session?.user) {
            setIsAuthenticated(true);
          }
        })
        .catch(() => {});
    } catch {}
    return () => {
      active = false;
    };
  }, []);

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

  const isGated = !isAuthenticated && jobs.length > guestLimit;
  const visibleJobs = isGated ? jobs.slice(0, guestLimit) : jobs;
  const remainingCount = Math.max(0, jobs.length - visibleJobs.length);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-3.5">
        {visibleJobs.map((job) => {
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

      {isGated && (
        <div className="rounded-2xl border border-indigo-200 bg-gradient-to-br from-slate-950 via-slate-900 to-indigo-950 p-6 sm:p-8 text-white shadow-md">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-5">
            <div className="space-y-2 max-w-2xl">
              <div className="inline-flex items-center gap-2 rounded-full bg-emerald-500/15 border border-emerald-400/30 px-3 py-1 text-[11px] font-bold text-emerald-300">
                Sample Preview &bull; Showing {visibleJobs.length} of {jobs.length} Verified Openings
              </div>
              <h3 className="text-xl sm:text-2xl font-extrabold tracking-tight">
                Unlock {remainingCount.toLocaleString()} More Direct-ATS Openings &amp; Full Catalog Access
              </h3>
              <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                Create a free CareerAI account to browse all {jobs.length.toLocaleString()} matching roles in this category, filter 11,400+ verified US &amp; UK requisitions by salary and sponsorship, and tailor your resume per role.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3 shrink-0">
              <Link
                href="/register"
                className="rounded-xl bg-emerald-500 px-5 py-3 text-xs sm:text-sm font-extrabold text-slate-950 hover:bg-emerald-400 transition shadow-sm"
              >
                Create Free Account &rarr;
              </Link>
              <Link
                href="/login"
                className="rounded-xl border border-slate-600 bg-slate-900/80 px-4 py-3 text-xs sm:text-sm font-bold text-white hover:border-slate-400 transition"
              >
                Sign In
              </Link>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
