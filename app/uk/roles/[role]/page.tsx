import type { Metadata } from "next";
import Link from "next/link";
import { createClient } from "@supabase/supabase-js";
import { GatedRoleViewMore } from "@/components/GatedRoleViewMore";
import { absoluteUrl, cleanPageTitle } from "@/lib/seo";
import { formatSalaryDisplay, normalizeLocationDisplay } from "@/lib/displayFormat";
import { isUkJob } from "@/lib/regionFilters";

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
    .limit(120);

  const ukCount = (data || []).filter(isUkJob).length;
  const title = cleanPageTitle(`Verified UK ${label} Jobs & GBP Salaries (2026)`);
  const description = `Browse active verified UK ${label} jobs across London and the United Kingdom with direct ATS links and GBP (£) pay ranges.`;
  const canonical = absoluteUrl(`/uk/roles/${role}`);

  return {
    title,
    description,
    alternates: {
      canonical,
      languages: {
        "en-GB": canonical,
        "en-US": absoluteUrl(`/roles/${role}`),
        "x-default": absoluteUrl(`/roles/${role}`),
      },
    },
    ...(ukCount < 2 ? { robots: { index: false, follow: true } } : {}),
  };
}

export default async function UkRoleHubPage({ params }: { params: Promise<{ role: string }> }) {
  const { role } = await params;
  const label = formatSlugLabel(role);
  const phrase = label.replace(/^Senior\s+/i, "").trim() || "Data Analyst";

  const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!);
  const { data } = await supabase
    .from("verified_jobs")
    .select("id, title, company, location, salary_range, work_mode, job_type, sponsorship_status")
    .neq("is_active", false)
    .ilike("title", `%${phrase}%`)
    .order("last_verified_at", { ascending: false })
    .limit(400);

  const list = (data || [])
    .filter(isUkJob)
    .slice(0, 45)
    .map((job) => ({
      ...job,
      location: normalizeLocationDisplay(job.location),
      salary_range: formatSalaryDisplay(job.salary_range, { employmentType: job.job_type, currency: "GBP" }),
    }));

  return (
    <main className="mx-auto max-w-6xl px-4 py-8 space-y-6">
      <nav className="text-sm text-slate-500">
        <Link href="/uk" className="hover:text-slate-900">UK Jobs</Link>
        <span className="mx-2">/</span>
        <span className="text-slate-800">{label}</span>
      </nav>

      <header className="rounded-2xl border border-slate-800 bg-slate-950 p-6 sm:p-7 text-white shadow-sm space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-2xl font-extrabold sm:text-3xl">Verified UK {label} Openings</h1>
          <span className="rounded-full bg-emerald-500/15 border border-emerald-400/30 px-3.5 py-1 text-xs font-bold text-emerald-300">
            {list.length} Active UK Roles
          </span>
        </div>
        <p className="text-sm text-slate-300">
          Direct UK employer ATS openings matching &ldquo;{label}&rdquo; with GBP (£) salary transparency.
        </p>
        <div className="flex flex-wrap gap-2 pt-1 text-xs">
          <Link href={`/uk/salaries/${role}`} className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 font-medium text-emerald-300 hover:border-emerald-400">
            UK {label} Salaries (£) &rarr;
          </Link>
          <Link href={`/roles/${role}`} className="rounded-lg border border-indigo-500/40 bg-indigo-950/60 px-3 py-1.5 font-medium text-indigo-200 hover:border-indigo-400">
            View US ({label}) Jobs &rarr;
          </Link>
        </div>
      </header>

      <GatedRoleViewMore initialJobs={list.slice(0, 10)} extraJobs={list.slice(10)} />
    </main>
  );
}
