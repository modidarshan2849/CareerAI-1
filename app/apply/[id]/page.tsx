import React from "react";
import Link from "next/link";
import { FormattedJobDescription } from "@/components/FormattedJobDescription";
import { matchCoursesForJob } from "@/lib/affiliateCourses";

export const dynamic = "force-dynamic";

interface VerifiedJobRow {
  id: string;
  req_id?: string | null;
  title: string;
  company: string;
  location?: string | null;
  url: string;
  work_mode?: string | null;
  salary_range?: string | null;
  description?: string | null;
  sponsorship_status?: string | null;
  experience_level?: string | null;
  job_type?: string | null;
  date_posted?: string | null;
  first_seen_at?: string | null;
  view_count?: number | null;
  is_active?: boolean | null;
  skills_extracted?: string[] | null;
}

function cleanDescription(raw?: string | null): string {
  if (!raw) return "";
  const stripped = raw
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>|<\/div>|<\/li>|<\/h[1-6]>/gi, "\n")
    .replace(/<li[^>]*>/gi, "• ")
    .replace(/<(?:[^>"']|"[^"]*"|'[^']*')*>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&#x27;/gi, "'")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  if (/availableJobTitleOptions|location-dropdown-new-look-input|x-on:keydown|x-ref=|searchedLocationResults/i.test(stripped)) {
    return "";
  }
  return stripped;
}

export default async function ApplyPreCheckPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const supabaseUrl =
    process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseKey =
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  let job: VerifiedJobRow | null = null;
  let similarJobs: VerifiedJobRow[] = [];
  let popularJobs: VerifiedJobRow[] = [];

  if (supabaseUrl && supabaseKey) {
    const headers = {
      apikey: supabaseKey,
      Authorization: `Bearer ${supabaseKey}`,
    };

    let jobRes = await fetch(
      `${supabaseUrl}/rest/v1/verified_jobs?select=*&id=eq.${encodeURIComponent(id)}&limit=1`,
      { headers, cache: "no-store" }
    );
    let rows = jobRes.ok ? await jobRes.json() : [];
    if (!Array.isArray(rows) || rows.length === 0) {
      jobRes = await fetch(
        `${supabaseUrl}/rest/v1/verified_jobs?select=*&slug=eq.${encodeURIComponent(id)}&limit=1`,
        { headers, cache: "no-store" }
      );
      rows = jobRes.ok ? await jobRes.json() : [];
    }
    if (Array.isArray(rows) && rows.length > 0) {
      job = rows[0];

      // Increment view_count on every internal /apply/[id] pageview
      const nextViews = Number(job?.view_count || 0) + 1;
      await fetch(
        `${supabaseUrl}/rest/v1/verified_jobs?id=eq.${encodeURIComponent(id)}`,
        {
          method: "PATCH",
          headers: { ...headers, "Content-Type": "application/json" },
          body: JSON.stringify({ view_count: nextViews }),
        }
      ).catch(() => {});
      if (job) job.view_count = nextViews;

      // Fetch similar jobs & most popular jobs
      const keyword = encodeURIComponent(
        (job?.title || "Data").split(/\s+/)[0]
      );
      const [simRes, popRes] = await Promise.all([
        fetch(
          `${supabaseUrl}/rest/v1/verified_jobs?select=id,title,company,location,work_mode,salary_range,view_count&is_active=neq.false&id=neq.${encodeURIComponent(id)}&title=ilike.*${keyword}*&order=last_verified_at.desc.nullslast&limit=4`,
          { headers, cache: "no-store" }
        ),
        fetch(
          `${supabaseUrl}/rest/v1/verified_jobs?select=id,title,company,location,work_mode,salary_range,view_count&is_active=neq.false&id=neq.${encodeURIComponent(id)}&order=view_count.desc.nullslast&limit=4`,
          { headers, cache: "no-store" }
        ),
      ]);
      if (simRes.ok) similarJobs = await simRes.json();
      if (popRes.ok) popularJobs = await popRes.json();
    }
  }

  if (!job) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6 text-center">
        <div className="max-w-md rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
          <h1 className="text-2xl font-bold text-slate-900 mb-2">
            Requisition Closed or Unavailable
          </h1>
          <p className="text-sm text-slate-600 mb-6">
            This posting is no longer active on the employer ATS. Browse fresh verified openings on your dashboard.
          </p>
          <Link
            href="/dashboard"
            className="inline-flex items-center justify-center rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700"
          >
            Back to Jobs Dashboard
          </Link>
        </div>
      </div>
    );
  }

  const formattedDescription = cleanDescription(job.description);

  return (
    <div className="min-h-screen bg-slate-100 text-slate-900">
      {/* Top Bar */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-slate-950 text-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-3.5">
          <div className="flex items-center gap-3">
            <Link
              href="/dashboard"
              className="rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-700 transition"
            >
              &larr; Back to Jobs
            </Link>
            <span className="text-xs font-semibold text-slate-400">
              CareerAI Verified Application Gateway
            </span>
          </div>
          <span className="rounded-full bg-emerald-500/15 px-3 py-1 text-xs font-semibold text-emerald-300 ring-1 ring-emerald-400/30">
            Active ATS Requisition &middot; {Number(job.view_count || 1).toLocaleString()} views
          </span>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-6 py-8 space-y-6">
        {job.is_active === false && similarJobs.length > 0 && (
          <section className="rounded-2xl border border-amber-300 bg-amber-50/90 p-5 shadow-sm space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <span className="rounded bg-rose-100 px-2 py-0.5 text-[11px] font-bold text-rose-800 mr-2">Expired Role</span>
                <span className="text-sm font-bold text-slate-900">Relevant Open Roles You Can Apply To Now</span>
              </div>
              <Link href="/dashboard" className="text-xs font-semibold text-indigo-700 hover:underline">
                Browse all open jobs &rarr;
              </Link>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {similarJobs.map((item) => (
                <Link
                  key={item.id}
                  href={`/apply/${item.id}`}
                  className="rounded-xl border border-amber-200 bg-white p-3.5 hover:border-indigo-400 transition block"
                >
                  <div className="text-[11px] font-bold text-indigo-600 truncate">{item.company}</div>
                  <div className="text-xs font-bold text-slate-900 line-clamp-2 mt-0.5">{item.title}</div>
                  <div className="text-[11px] text-slate-500 mt-1 truncate">{item.location || "United States"}</div>
                </Link>
              ))}
            </div>
          </section>
        )}
        {/* Step 1 Conversion Card */}
        <section className="rounded-2xl border border-slate-200 bg-white p-6 sm:p-8 shadow-sm space-y-6">
          <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-6 border-b border-slate-200 pb-6">
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="font-bold text-indigo-600 uppercase tracking-wider">
                  {job.company}
                </span>
                {job.work_mode && (
                  <span className="rounded-md bg-slate-100 px-2.5 py-0.5 font-medium text-slate-700">
                    {job.work_mode}
                  </span>
                )}
                {job.job_type && (
                  <span className="rounded-md bg-slate-100 px-2.5 py-0.5 font-medium text-slate-700">
                    {job.job_type}
                  </span>
                )}
                {job.req_id && (
                  <span className="rounded-md bg-slate-100 px-2.5 py-0.5 font-mono text-slate-600">
                    Req #{job.req_id}
                  </span>
                )}
              </div>

              <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
                {job.title}
              </h1>

              <div className="flex flex-wrap items-center gap-3 text-sm text-slate-600">
                <span>{job.location || "United States"}</span>
                {job.salary_range && (
                  <>
                    <span className="text-slate-300">&bull;</span>
                    <span className="font-mono font-bold text-emerald-700">
                      {job.salary_range}
                    </span>
                  </>
                )}
                {job.sponsorship_status && (
                  <>
                    <span className="text-slate-300">&bull;</span>
                    <span className="rounded-md bg-indigo-50 px-2 py-0.5 text-xs font-medium text-indigo-800">
                      {job.sponsorship_status}
                    </span>
                  </>
                )}
              </div>
            </div>

            <div className="flex flex-col sm:flex-row lg:flex-col gap-2.5 shrink-0">
              {job.is_active === false ? (
                <>
                  <span className="inline-flex items-center justify-center rounded-xl bg-rose-50 border border-rose-200 px-4 py-1.5 text-xs font-bold text-rose-700">
                    Expired Role
                  </span>
                  <button
                    type="button"
                    disabled
                    className="inline-flex items-center justify-center rounded-xl bg-slate-200 px-6 py-3 text-sm font-bold text-slate-500 cursor-not-allowed"
                  >
                    Apply Disabled (Expired)
                  </button>
                  <Link
                    href={`/dashboard?tailor=${encodeURIComponent(job.id)}`}
                    className="inline-flex items-center justify-center rounded-xl border border-indigo-200 bg-indigo-50 px-5 py-2.5 text-xs font-bold text-indigo-700 hover:bg-indigo-100 transition"
                  >
                    Tailor ATS Resume
                  </Link>
                  <Link
                    href={`/dashboard?applied=${encodeURIComponent(job.id)}`}
                    className="inline-flex items-center justify-center rounded-xl border border-slate-300 bg-white px-5 py-2.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 transition"
                  >
                    Mark Applied
                  </Link>
                </>
              ) : (
                <>
                  <a
                    href={job.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center justify-center rounded-xl bg-indigo-600 px-6 py-3 text-sm font-bold text-white shadow-sm hover:bg-indigo-700 transition"
                  >
                    Continue to {job.company} Application &rarr;
                  </a>
                  <Link
                    href={`/dashboard?tailor=${encodeURIComponent(job.id)}`}
                    className="inline-flex items-center justify-center rounded-xl border border-slate-300 bg-white px-5 py-2.5 text-xs font-bold text-slate-800 hover:bg-slate-50 transition"
                  >
                    Tailor ATS Resume Before Applying
                  </Link>
                </>
              )}
            </div>
          </div>

          {/* Skills & Requisition Details */}
          {Array.isArray(job.skills_extracted) && job.skills_extracted.length > 0 && (
            <div className="space-y-2">
              <div className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Extracted Key Skills
              </div>
              <div className="flex flex-wrap gap-1.5">
                {job.skills_extracted.slice(0, 14).map((skill) => (
                  <span
                    key={skill}
                    className="rounded-md border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-xs font-medium text-indigo-900"
                  >
                    {skill}
                  </span>
                ))}
              </div>
            </div>
          )}

          <div className="space-y-2">
            <div className="text-xs font-bold uppercase tracking-wider text-slate-500">
              Full Requisition Description
            </div>
            {formattedDescription ? (
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-5 max-h-[560px] overflow-y-auto">
                <FormattedJobDescription text={formattedDescription} />
              </div>
            ) : (
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-5 text-sm text-slate-600">
                Click <strong>Continue to {job.company} Application &rarr;</strong> above to view full role details on the official career site.
              </div>
            )}
          </div>
        </section>

        {/* Contextual Affiliate Courses */}
        <section className="rounded-2xl border border-indigo-200/80 bg-white p-6 shadow-sm space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                Recommended Courses to Close Skill Gaps
              </h2>
              <p className="text-xs text-slate-500">
                Matched to {job.title} &middot; Partner affiliate links (at no extra cost to you)
              </p>
            </div>
            <Link href="/courses" className="text-xs font-semibold text-indigo-600 hover:underline">
              Browse all courses &rarr;
            </Link>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {matchCoursesForJob(job.title, job.skills_extracted, formattedDescription, 3).map((course) => (
              <a
                key={course.id}
                href={`/api/out/course?id=${encodeURIComponent(course.id)}&src=job_detail`}
                target="_blank"
                rel="noopener noreferrer"
                className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 hover:border-indigo-300 hover:bg-indigo-50/30 transition flex flex-col justify-between gap-3"
              >
                <div className="space-y-1.5">
                  <span className="inline-block rounded-md bg-indigo-100 px-2 py-0.5 text-[10px] font-bold text-indigo-800">
                    {course.provider}
                  </span>
                  <div className="text-xs font-bold text-slate-900 leading-snug">{course.title}</div>
                  <div className="text-[11px] text-slate-500">{course.duration} &middot; {course.level}</div>
                </div>
                <span className="text-xs font-bold text-indigo-600">View Course &rarr;</span>
              </a>
            ))}
          </div>
        </section>

        {/* Discovery Rails: Similar Jobs + Most Popular Roles */}
        <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h2 className="text-sm font-bold text-slate-900">
                Jobs You May Also Be Interested In
              </h2>
              <Link href="/dashboard" className="text-xs font-semibold text-indigo-600 hover:underline">
                View all &rarr;
              </Link>
            </div>
            <div className="divide-y divide-slate-100">
              {similarJobs.length > 0 ? (
                similarJobs.map((item) => (
                  <Link
                    key={item.id}
                    href={`/apply/${item.id}`}
                    className="block py-3 hover:bg-slate-50 rounded-lg px-2 transition"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <div className="text-xs font-bold text-indigo-600">{item.company}</div>
                        <div className="text-sm font-bold text-slate-900">{item.title}</div>
                        <div className="text-xs text-slate-500 mt-0.5">
                          {item.location || "United States"} &middot; {item.work_mode || "Remote"}
                          {item.salary_range ? ` · ${item.salary_range}` : ""}
                        </div>
                      </div>
                      <span className="shrink-0 rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700">
                        View &rarr;
                      </span>
                    </div>
                  </Link>
                ))
              ) : (
                <p className="text-xs text-slate-500 py-4">Explore more matching roles on your dashboard.</p>
              )}
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h2 className="text-sm font-bold text-slate-900">
                Most Popular Roles Right Now
              </h2>
              <span className="text-[11px] font-semibold text-amber-700 bg-amber-50 px-2 py-0.5 rounded">
                Trending
              </span>
            </div>
            <div className="divide-y divide-slate-100">
              {popularJobs.map((item) => (
                <Link
                  key={item.id}
                  href={`/apply/${item.id}`}
                  className="block py-3 hover:bg-slate-50 rounded-lg px-2 transition"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="text-xs font-bold text-slate-700">{item.company}</div>
                      <div className="text-sm font-bold text-slate-900">{item.title}</div>
                      <div className="text-xs text-slate-500 mt-0.5">
                        {item.location || "United States"}
                        {item.salary_range ? ` · ${item.salary_range}` : ""}
                      </div>
                    </div>
                    <span className="shrink-0 rounded-lg bg-indigo-50 px-2.5 py-1 text-xs font-semibold text-indigo-700">
                      {Number(item.view_count || 1).toLocaleString()} views
                    </span>
                  </div>
                </Link>
              ))}
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}
