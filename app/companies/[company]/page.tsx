import type { Metadata } from "next";
import Link from "next/link";
import { createClient } from "@supabase/supabase-js";
import { buildCompanySlug, buildJobSlug, sanitizeJobTitle } from "@/lib/jobSlug";
import { AdSlot } from "@/components/AdSlot";

export const revalidate = 600;

const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL || "https://careerai.careerai-intel.workers.dev").replace(/\/$/, "");

function labelFromSlug(slug: string): string {
  return decodeURIComponent(slug)
    .replace(/[-_]+/g, " ")
    .replace(/\band\b/gi, "&")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

async function getCompanyJobs(slug: string) {
  const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!);
  const token = decodeURIComponent(slug).split("-").filter((w) => w.length > 2 && w !== "and")[0] || slug;

  const { data } = await supabase
    .from("verified_jobs")
    .select("id, title, company, location, salary_range, work_mode, job_type, sponsorship_status, is_active, last_verified_at")
    .neq("is_active", false)
    .ilike("company", `%${token}%`)
    .order("last_verified_at", { ascending: false })
    .limit(250);

  const matched = (data || []).filter((j) => buildCompanySlug(j.company || "") === slug);
  return matched.length > 0 ? matched : (data || []).slice(0, 50);
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ company: string }>;
}): Promise<Metadata> {
  const { company } = await params;
  const jobs = await getCompanyJobs(company);
  const displayName = jobs[0]?.company || labelFromSlug(company);
  const canonical = `${siteUrl}/companies/${company}`;
  const title = `${displayName} Careers & Verified Jobs (${jobs.length} Open Roles) | CareerAI`;
  const description = `Apply directly to ${jobs.length} verified open jobs at ${displayName}. View disclosed salary ranges, Remote/Hybrid roles, and visa sponsorship status.`;

  return {
    title,
    description,
    alternates: { canonical },
    openGraph: { title, description, url: canonical, type: "website" },
  };
}

export default async function CompanyHubPage({
  params,
}: {
  params: Promise<{ company: string }>;
}) {
  const { company } = await params;
  const jobs = await getCompanyJobs(company);
  const displayName = jobs[0]?.company || labelFromSlug(company);
  const remoteCount = jobs.filter((j) => j.work_mode === "Remote").length;
  const salaryDisclosedCount = jobs.filter((j) => j.salary_range && !/not disclosed/i.test(j.salary_range)).length;

  const itemListJsonLd = {
    "@context": "https://schema.org",
    "@type": "ItemList",
    name: `${displayName} Open Jobs`,
    numberOfItems: jobs.length,
    itemListElement: jobs.slice(0, 25).map((j, idx) => ({
      "@type": "ListItem",
      position: idx + 1,
      url: `${siteUrl}/jobs/${buildJobSlug(j)}`,
      name: sanitizeJobTitle(j.title),
    })),
  };

  return (
    <main className="mx-auto max-w-6xl px-4 py-8 space-y-6">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(itemListJsonLd) }} />

      <nav className="text-sm text-slate-500">
        <Link href="/" className="hover:text-slate-900">Home</Link>
        <span className="mx-2">/</span>
        <Link href="/companies" className="hover:text-slate-900">Companies</Link>
        <span className="mx-2">/</span>
        <span className="text-slate-800">{displayName}</span>
      </nav>

      <header className="rounded-2xl border border-slate-800 bg-slate-950 p-6 sm:p-7 text-white shadow-sm space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1.5">
            <p className="font-mono text-[11px] font-bold uppercase tracking-wider text-indigo-300">
              Direct ATS Employer Hub
            </p>
            <h1 className="text-2xl font-extrabold tracking-tight sm:text-3xl">
              {displayName} Careers &amp; Open Roles
            </h1>
            <p className="text-sm text-slate-300 max-w-2xl">
              Verified direct-employer requisitions at {displayName} with live ATS status, compensation transparency, and one-click apply gateway.
            </p>
          </div>
          <span className="rounded-full bg-emerald-500/15 border border-emerald-400/30 px-3.5 py-1.5 text-xs font-bold text-emerald-300">
            {jobs.length} Verified Active Roles
          </span>
        </div>
        <div className="grid grid-cols-3 gap-3 pt-1 max-w-lg text-xs">
          <div className="rounded-xl bg-slate-900 border border-slate-800 px-3.5 py-2.5">
            <div className="text-slate-400 font-medium">Active Roles</div>
            <div className="text-base font-extrabold text-white font-mono mt-0.5">{jobs.length}</div>
          </div>
          <div className="rounded-xl bg-slate-900 border border-slate-800 px-3.5 py-2.5">
            <div className="text-slate-400 font-medium">Remote Ready</div>
            <div className="text-base font-extrabold text-indigo-300 font-mono mt-0.5">{remoteCount}</div>
          </div>
          <div className="rounded-xl bg-slate-900 border border-slate-800 px-3.5 py-2.5">
            <div className="text-slate-400 font-medium">Pay Disclosed</div>
            <div className="text-base font-extrabold text-emerald-300 font-mono mt-0.5">{salaryDisclosedCount}</div>
          </div>
        </div>
        <div className="flex flex-wrap gap-2 pt-1 text-xs">
          <Link href="/roles/data-analyst" className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 font-medium text-slate-200 hover:border-indigo-400">Data Analyst Jobs</Link>
          <Link href="/roles/data-engineer" className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 font-medium text-slate-200 hover:border-indigo-400">Data Engineer Jobs</Link>
          <Link href="/salaries/data-analyst" className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 font-medium text-slate-200 hover:border-indigo-400">Salary Benchmarks</Link>
          <Link href="/skills/sql" className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 font-medium text-slate-200 hover:border-indigo-400">SQL &amp; Warehouse Roles</Link>
          <Link href="/visa/h1b-sponsorship" className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 font-medium text-slate-200 hover:border-indigo-400">H1B &amp; Visa Sponsorship</Link>
        </div>
      </header>

      <AdSlot slotId="company-hub-top" format="horizontal" />

      <div className="space-y-3">
        {jobs.map((job) => (
          <div
            key={job.id}
            className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm hover:border-indigo-300 transition"
          >
            <div>
              <Link href={`/jobs/${buildJobSlug(job)}`} className="text-base font-bold text-slate-900 hover:text-indigo-600">
                {sanitizeJobTitle(job.title)}
              </Link>
              <p className="text-xs text-slate-600 mt-0.5">
                {job.company} • {job.location || "United States"}
              </p>
              <div className="mt-2 flex flex-wrap gap-2 text-[11px] font-medium">
                {job.salary_range && <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-emerald-700">{job.salary_range}</span>}
                {job.work_mode && <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-slate-700">{job.work_mode}</span>}
                {job.job_type && <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-indigo-700">{job.job_type}</span>}
                {job.sponsorship_status && <span className="rounded-full bg-sky-50 px-2.5 py-0.5 text-sky-700">{job.sponsorship_status}</span>}
              </div>
            </div>

            <Link href={`/jobs/${buildJobSlug(job)}`} className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-600 transition">
              View &amp; Apply Direct →
            </Link>
          </div>
        ))}
      </div>
    </main>
  );
}
