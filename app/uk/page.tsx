import type { Metadata } from "next";
import Link from "next/link";
import { createClient } from "@supabase/supabase-js";
import { HubJobList } from "@/components/HubJobList";
import { absoluteUrl, buildRouteMetadata } from "@/lib/seo";
import { formatSalaryDisplay, normalizeLocationDisplay } from "@/lib/displayFormat";
import { isUkJob } from "@/lib/regionFilters";

export const revalidate = 1800;

export const metadata: Metadata = buildRouteMetadata({
  title: "Verified UK Jobs & Direct Employer ATS Openings (2026)",
  description:
    "Browse verified United Kingdom (GB) jobs across London, Manchester, Edinburgh, Bristol, Leeds, and Remote UK with GBP (£) salary transparency.",
  path: "/uk",
});

export default async function UkHomeHubPage() {
  const supabase = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  );

  const [{ count: gbCodeCount }, { data }] = await Promise.all([
    supabase
      .from("verified_jobs")
      .select("id", { count: "exact", head: true })
      .neq("is_active", false)
      .in("country_code", ["GB", "UK"]),
    supabase
      .from("verified_jobs")
      .select("id, title, company, location, salary_range, work_mode, job_type, sponsorship_status, country_code")
      .neq("is_active", false)
      .in("country_code", ["GB", "UK"])
      .order("last_verified_at", { ascending: false, nullsFirst: false })
      .limit(200),
  ]);

  const filteredUk = (data || []).filter((row) => isUkJob(row) || /^(GB|UK)$/i.test(String(row.country_code || "")));
  const totalUkActive = Math.max(Number(gbCodeCount || 0), filteredUk.length);

  const ukJobs = filteredUk.slice(0, 150).map((job) => ({
    ...job,
    location: normalizeLocationDisplay(job.location),
    salary_range: formatSalaryDisplay(job.salary_range, {
      employmentType: job.job_type,
      currency: "GBP",
    }),
  }));

  const ukJsonLd = [
    {
      "@context": "https://schema.org",
      "@type": "CollectionPage",
      name: "Verified UK (GB) Jobs & Direct ATS Roles",
      url: absoluteUrl("/uk"),
      description: `Live catalog of ${totalUkActive.toLocaleString()} verified United Kingdom openings sourced directly from employer ATS boards.`,
    },
    {
      "@context": "https://schema.org",
      "@type": "FAQPage",
      mainEntity: [
        {
          "@type": "Question",
          name: "How many active UK jobs are listed on CareerAI?",
          answer: `CareerAI tracks ${totalUkActive.toLocaleString()} active United Kingdom openings across London, Manchester, Edinburgh, Bristol, Leeds, and Remote UK roles.`,
        },
        {
          "@type": "Question",
          name: "Are UK salaries displayed in GBP (£)?",
          answer: "Yes. UK hub listings normalize United Kingdom compensation bands in GBP (£) alongside direct employer application links.",
        },
      ],
    },
  ];

  return (
    <main className="mx-auto max-w-6xl px-4 py-8 space-y-6">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(ukJsonLd) }} />

      <nav className="text-sm text-slate-500">
        <Link href="/" className="hover:text-slate-900">US Home</Link>
        <span className="mx-2">/</span>
        <span className="text-slate-800">United Kingdom (GB)</span>
      </nav>

      <header className="rounded-2xl border border-slate-800 bg-slate-950 p-6 sm:p-7 text-white shadow-sm space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-2xl font-extrabold sm:text-3xl">Verified UK (GB) Jobs &amp; Direct ATS Roles</h1>
          <span className="rounded-full bg-emerald-500/15 border border-emerald-400/30 px-3.5 py-1 text-xs font-bold text-emerald-300">
            {totalUkActive.toLocaleString()}+ Active UK Roles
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
          <Link href="/guides/2026-uk-data-analytics-market-report" className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 font-medium text-indigo-300 hover:border-indigo-400">2026 UK Analytics Report</Link>
          <Link href="/" className="rounded-lg border border-indigo-500/40 bg-indigo-950/60 px-3 py-1.5 font-medium text-indigo-200 hover:border-indigo-400">Switch to US Jobs &rarr;</Link>
        </div>
      </header>

      <HubJobList jobs={ukJobs} />
    </main>
  );
}
