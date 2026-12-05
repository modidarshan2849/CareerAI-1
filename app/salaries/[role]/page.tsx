import type { Metadata } from "next";
import Link from "next/link";
import { createClient } from "@supabase/supabase-js";
import { buildCompanySlug, buildJobSlug, sanitizeJobTitle } from "@/lib/jobSlug";
import { AdSlot } from "@/components/AdSlot";

export const revalidate = 3600;
const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL || "https://careerai.careerai-intel.workers.dev").replace(/\/$/, "");

function formatLabel(slug: string): string {
  return decodeURIComponent(slug).replace(/[-_]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

export async function generateMetadata({ params }: { params: Promise<{ role: string }> }): Promise<Metadata> {
  const { role } = await params;
  const label = formatLabel(role);
  const phrase = label.replace(/^Senior\s+/i, "").trim() || "Data Analyst";
  const canonical = `${siteUrl}/salaries/${role}`;
  const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!);
  const { count } = await supabase
    .from("verified_jobs")
    .select("id", { count: "exact", head: true })
    .neq("is_active", false)
    .ilike("title", `%${phrase}%`)
    .not("salary_range", "is", null);

  return {
    title: `2026 ${label} Salary & Verified Disclosed Compensation | CareerAI`,
    description: `Real 2026 ${label} salary ranges sourced directly from verified employer ATS postings across the United States.`,
    alternates: { canonical },
    ...((count ?? 0) < 3 ? { robots: { index: false, follow: true } } : {}),
  };
}

export default async function SalaryHubPage({ params }: { params: Promise<{ role: string }> }) {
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
    .limit(60);

  const jobs = (data || []).filter((j) => j.salary_range && !/not disclosed/i.test(j.salary_range));

  return (
    <main className="mx-auto max-w-6xl px-4 py-8 space-y-6">
      <nav className="text-sm text-slate-500">
        <Link href="/" className="hover:text-slate-900">Home</Link>
        <span className="mx-2">/</span>
        <Link href="/companies" className="hover:text-slate-900">Companies</Link>
        <span className="mx-2">/</span>
        <span className="text-slate-800">{label} Salaries</span>
      </nav>

      <header className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm space-y-2">
        <h1 className="text-2xl font-bold text-slate-900 sm:text-3xl">
          2026 {label} Salaries &amp; Verified Pay Ranges
        </h1>
        <p className="text-sm text-slate-600">
          Showing {jobs.length} active {label} openings with transparent employer-disclosed compensation.
        </p>
      </header>

      <AdSlot slotId="salary-hub-top" format="horizontal" />

      <div className="space-y-3">
        {jobs.map((job) => (
          <div key={job.id} className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <div>
              <Link href={`/jobs/${buildJobSlug(job)}`} className="text-base font-bold text-slate-900 hover:text-indigo-600">
                {sanitizeJobTitle(job.title)}
              </Link>
              <p className="text-xs text-slate-600">
                <Link href={`/companies/${buildCompanySlug(job.company || "")}`} className="font-semibold text-indigo-600 hover:underline">{job.company}</Link> • {job.location || "United States"}
              </p>
            </div>
            <div className="flex items-center gap-3">
              <span className="rounded-full bg-emerald-50 border border-emerald-200 px-3 py-1 font-mono text-xs font-bold text-emerald-800">
                {job.salary_range}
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
