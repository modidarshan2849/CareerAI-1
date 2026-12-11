import type { Metadata } from "next";
import Link from "next/link";
import { createClient } from "@supabase/supabase-js";
import { buildCompanySlug, buildJobSlug, sanitizeJobTitle } from "@/lib/jobSlug";
import { absoluteUrl, cleanPageTitle } from "@/lib/seo";
import { formatSalaryDisplay, normalizeLocationDisplay } from "@/lib/displayFormat";
import { isUkJob } from "@/lib/regionFilters";

export const revalidate = 3600;

function formatLabel(slug: string): string {
  return decodeURIComponent(slug).replace(/[-_]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

export async function generateMetadata({ params }: { params: Promise<{ role: string }> }): Promise<Metadata> {
  const { role } = await params;
  const label = formatLabel(role);
  const canonical = absoluteUrl(`/uk/salaries/${role}`);
  const title = cleanPageTitle(`2026 UK ${label} Salary & GBP Pay Ranges`);
  const description = `Real 2026 UK ${label} GBP (£) salary ranges sourced from verified United Kingdom employer ATS postings.`;

  return {
    title,
    description,
    alternates: {
      canonical,
      languages: {
        "en-GB": canonical,
        "en-US": absoluteUrl(`/salaries/${role}`),
        "x-default": absoluteUrl(`/salaries/${role}`),
      },
    },
  };
}

export default async function UkSalaryHubPage({ params }: { params: Promise<{ role: string }> }) {
  const { role } = await params;
  const label = formatLabel(role);
  const phrase = label.replace(/^Senior\s+/i, "").trim() || "Data Analyst";

  const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!);
  const { data } = await supabase
    .from("verified_jobs")
    .select("id, title, company, location, salary_range, work_mode, sponsorship_status")
    .neq("is_active", false)
    .ilike("title", `%${phrase}%`)
    .not("salary_range", "is", null)
    .limit(150);

  const jobs = (data || [])
    .filter((j) => isUkJob(j) && j.salary_range && !/not disclosed/i.test(j.salary_range))
    .map((j) => ({
      ...j,
      cleanLocation: normalizeLocationDisplay(j.location),
      cleanSalary: formatSalaryDisplay(j.salary_range, { currency: "GBP" }),
    }))
    .filter((j) => j.cleanSalary && j.cleanSalary !== "Compensation on request");

  return (
    <main className="mx-auto max-w-6xl px-4 py-8 space-y-6">
      <nav className="text-sm text-slate-500">
        <Link href="/uk" className="hover:text-slate-900">UK Jobs</Link>
        <span className="mx-2">/</span>
        <span className="text-slate-800">{label} GBP Salaries</span>
      </nav>

      <header className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-2xl font-bold text-slate-900 sm:text-3xl">
            2026 UK {label} Salaries &amp; GBP (£) Pay Ranges
          </h1>
          <Link
            href={`/salaries/${role}`}
            className="rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
          >
            Switch to US ($) Salaries &rarr;
          </Link>
        </div>
        <p className="text-sm text-slate-600">
          Showing {jobs.length} active UK {label} openings with transparent GBP compensation.
        </p>
      </header>

      <div className="space-y-3">
        {jobs.map((job) => (
          <div key={job.id} className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <div>
              <Link href={`/jobs/${buildJobSlug(job)}`} className="text-base font-bold text-slate-900 hover:text-indigo-600">
                {sanitizeJobTitle(job.title)}
              </Link>
              <p className="text-xs text-slate-600">
                <Link href={`/companies/${buildCompanySlug(job.company || "")}`} className="font-semibold text-indigo-600 hover:underline">{job.company}</Link> • {job.cleanLocation}
              </p>
            </div>
            <div className="flex items-center gap-3">
              <span className="rounded-full bg-emerald-50 border border-emerald-200 px-3 py-1 font-mono text-xs font-bold text-emerald-800">
                {job.cleanSalary}
              </span>
              <Link href={`/jobs/${buildJobSlug(job)}`} className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-600">
                View Role →
              </Link>
            </div>
          </div>
        ))}
      </div>
    </main>
  );
}
