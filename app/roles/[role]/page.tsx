import type { Metadata } from "next";
import Link from "next/link";
import { createClient } from "@supabase/supabase-js";
import { AdSlot } from "@/components/AdSlot";
import { HubJobList } from "@/components/HubJobList";
import { absoluteUrl, cleanPageTitle } from "@/lib/seo";
import { formatSalaryDisplay, normalizeLocationDisplay } from "@/lib/displayFormat";
import { isUsOrRemoteUsJob } from "@/lib/regionFilters";

export const revalidate = 3600;

function formatSlugLabel(slug: string): string {
  return decodeURIComponent(slug).replace(/[-_]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

export async function generateMetadata({ params }: { params: Promise<{ role: string }> }): Promise<Metadata> {
  const { role } = await params;
  const label = formatSlugLabel(role);
  const phrase = label.replace(/^Senior\s+/i, "").trim() || "Data Analyst";
  const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!);
  const { data } = await supabase
    .from("verified_jobs")
    .select("id, location, salary_range")
    .neq("is_active", false)
    .ilike("title", `%${phrase}%`)
    .limit(60);

  const usCount = (data || []).filter(isUsOrRemoteUsJob).length;
  const title = cleanPageTitle(`Verified US ${label} Jobs & Salaries (2026)`);
  const description = `Browse ${usCount > 0 ? usCount : "active"} verified US ${label} roles with direct employer ATS links and normalized USD salary transparency.`;
  const canonical = absoluteUrl(`/roles/${role}`);

  return {
    title,
    description,
    alternates: {
      canonical,
      languages: {
        "en-US": canonical,
        "en-GB": absoluteUrl(`/uk/roles/${role}`),
        "x-default": canonical,
      },
    },
    openGraph: {
      title: `${title} | CareerAI`,
      description,
      url: canonical,
      siteName: "CareerAI",
      locale: "en_US",
      type: "website",
    },
    ...(usCount < 3 ? { robots: { index: false, follow: true } } : {}),
  };
}

export default async function RoleHubPage({ params }: { params: Promise<{ role: string }> }) {
  const { role } = await params;
  const label = formatSlugLabel(role);
  const phrase = label.replace(/^Senior\s+/i, "").trim() || "Data Analyst";

  const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!);
  const { data: jobs } = await supabase
    .from("verified_jobs")
    .select("id, title, company, location, salary_range, work_mode, job_type, sponsorship_status")
    .neq("is_active", false)
    .ilike("title", `%${phrase}%`)
    .order("last_verified_at", { ascending: false })
    .limit(80);

  const list = (jobs || [])
    .filter(isUsOrRemoteUsJob)
    .slice(0, 45)
    .map((job) => ({
      ...job,
      location: normalizeLocationDisplay(job.location),
      salary_range: formatSalaryDisplay(job.salary_range, { employmentType: job.job_type, currency: "USD" }),
    }));

  return (
    <main className="mx-auto max-w-6xl px-4 py-8 space-y-6">
      <nav className="text-sm text-slate-500">
        <Link href="/" className="hover:text-slate-900">Home</Link>
        <span className="mx-2">/</span>
        <Link href="/companies" className="hover:text-slate-900">Companies</Link>
        <span className="mx-2">/</span>
        <span className="text-slate-800">US {label}</span>
      </nav>

      <header className="rounded-2xl border border-slate-800 bg-slate-950 p-6 sm:p-7 text-white shadow-sm space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-2xl font-extrabold sm:text-3xl">Verified US {label} Openings</h1>
          <span className="rounded-full bg-emerald-500/15 border border-emerald-400/30 px-3.5 py-1 text-xs font-bold text-emerald-300">
            {list.length} Active US Roles
          </span>
        </div>
        <p className="text-sm text-slate-300">
          Direct US employer ATS openings matching &ldquo;{label}&rdquo; with verified career site links and normalized USD compensation.
        </p>
        <div className="flex flex-wrap gap-2 pt-1 text-xs">
          <Link href={`/salaries/${role}`} className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 font-medium text-emerald-300 hover:border-emerald-400">
            US {label} Salary Benchmarks &rarr;
          </Link>
          <Link href={`/uk/roles/${role}`} className="rounded-lg border border-indigo-500/40 bg-indigo-950/60 px-3 py-1.5 font-medium text-indigo-200 hover:border-indigo-400">
            View UK ({label}) Jobs &rarr;
          </Link>
          <Link href="/skills/sql" className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 font-medium text-slate-200 hover:border-indigo-400">SQL Jobs</Link>
          <Link href="/skills/snowflake" className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 font-medium text-slate-200 hover:border-indigo-400">Snowflake Jobs</Link>
          <Link href="/locations/remote" className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 font-medium text-slate-200 hover:border-indigo-400">Remote US</Link>
        </div>
      </header>

      <AdSlot slotId="role-hub-top" format="horizontal" />
      <HubJobList jobs={list} />
    </main>
  );
}
