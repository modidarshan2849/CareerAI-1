import type { Metadata } from "next";
import Link from "next/link";
import { createClient } from "@supabase/supabase-js";
import { HubJobList } from "@/components/HubJobList";
import { buildRouteMetadata } from "@/lib/seo";
import { formatSalaryDisplay, normalizeLocationDisplay } from "@/lib/displayFormat";
import { isUkJob } from "@/lib/regionFilters";

export const revalidate = 3600;

export const metadata: Metadata = buildRouteMetadata({
  title: "Verified UK Jobs & Direct Employer ATS Openings (2026)",
  description:
    "Browse verified United Kingdom (GB) jobs across London, Manchester, Edinburgh, and Remote UK with GBP (£) salary transparency.",
  path: "/uk",
});

export default async function UkHomeHubPage() {
  const supabase = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  );

  const { data } = await supabase
    .from("verified_jobs")
    .select("id, title, company, location, salary_range, work_mode, job_type, sponsorship_status")
    .neq("is_active", false)
    .or("location.ilike.%London%,location.ilike.%United Kingdom%,location.ilike.%UK%,location.ilike.%Manchester%,location.ilike.%Edinburgh%")
    .order("last_verified_at", { ascending: false })
    .limit(120);

  const ukJobs = (data || [])
    .filter(isUkJob)
    .slice(0, 40)
    .map((job) => ({
      ...job,
      location: normalizeLocationDisplay(job.location),
      salary_range: formatSalaryDisplay(job.salary_range, {
        employmentType: job.job_type,
        currency: "GBP",
      }),
    }));

  return (
    <main className="mx-auto max-w-6xl px-4 py-8 space-y-6">
      <nav className="text-sm text-slate-500">
        <Link href="/" className="hover:text-slate-900">US Home</Link>
        <span className="mx-2">/</span>
        <span className="text-slate-800">United Kingdom (GB)</span>
      </nav>

      <header className="rounded-2xl border border-slate-800 bg-slate-950 p-6 sm:p-7 text-white shadow-sm space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-2xl font-extrabold sm:text-3xl">Verified UK (GB) Jobs &amp; Direct ATS Roles</h1>
          <span className="rounded-full bg-emerald-500/15 border border-emerald-400/30 px-3.5 py-1 text-xs font-bold text-emerald-300">
            {ukJobs.length}+ Active UK Roles
          </span>
        </div>
        <p className="text-sm text-slate-300">
          Dedicated United Kingdom career hub with direct employer ATS links, London &amp; UK regional filters, and GBP (£) pay ranges.
        </p>
        <div className="flex flex-wrap gap-2 pt-1 text-xs">
          <Link href="/uk/roles/data-analyst" className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 font-medium text-emerald-300 hover:border-emerald-400">UK Data Analyst Jobs</Link>
          <Link href="/uk/roles/software-engineer" className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 font-medium text-slate-200 hover:border-indigo-400">UK Software Engineer Jobs</Link>
          <Link href="/uk/salaries/data-analyst" className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 font-medium text-slate-200 hover:border-indigo-400">UK Data Analyst Salaries (£)</Link>
          <Link href="/uk/locations/london" className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 font-medium text-slate-200 hover:border-indigo-400">London Jobs</Link>
          <Link href="/" className="rounded-lg border border-indigo-500/40 bg-indigo-950/60 px-3 py-1.5 font-medium text-indigo-200 hover:border-indigo-400">Switch to US Jobs &rarr;</Link>
        </div>
      </header>

      <HubJobList jobs={ukJobs} />
    </main>
  );
}
