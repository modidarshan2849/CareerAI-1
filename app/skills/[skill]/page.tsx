import type { Metadata } from "next";
import Link from "next/link";
import { createClient } from "@supabase/supabase-js";
import { buildCompanySlug, buildJobSlug, sanitizeJobTitle } from "@/lib/jobSlug";
import { AdSlot } from "@/components/AdSlot";

export const revalidate = 3600;
const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL || "https://careerai.careerai-intel.workers.dev").replace(/\/$/, "");

function formatSkill(slug: string): string {
  const s = decodeURIComponent(slug).toLowerCase();
  if (s === "sql") return "SQL";
  if (s === "power-bi") return "Power BI";
  if (s === "aws") return "AWS";
  if (s === "dbt") return "dbt";
  return s.replace(/[-_]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

export async function generateMetadata({ params }: { params: Promise<{ skill: string }> }): Promise<Metadata> {
  const { skill } = await params;
  const label = formatSkill(skill);
  const canonical = `${siteUrl}/skills/${skill}`;
  const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!);
  const { count } = await supabase
    .from("verified_jobs")
    .select("id", { count: "exact", head: true })
    .neq("is_active", false)
    .ilike("description", `%${label}%`);

  return {
    title: `Verified ${label} Jobs & Hiring Companies (2026) | CareerAI`,
    description: `Browse active verified roles requiring ${label} with direct ATS links, salary transparency, and visa sponsorship status.`,
    alternates: { canonical },
    ...((count ?? 0) < 3 ? { robots: { index: false, follow: true } } : {}),
  };
}

export default async function SkillHubPage({ params }: { params: Promise<{ skill: string }> }) {
  const { skill } = await params;
  const label = formatSkill(skill);

  const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!);
  const { data } = await supabase
    .from("verified_jobs")
    .select("id, title, company, location, salary_range, work_mode, sponsorship_status")
    .neq("is_active", false)
    .ilike("description", `%${label}%`)
    .order("last_verified_at", { ascending: false })
    .limit(50);

  const jobs = data || [];

  return (
    <main className="mx-auto max-w-6xl px-4 py-8 space-y-6">
      <nav className="text-sm text-slate-500">
        <Link href="/" className="hover:text-slate-900">Home</Link>
        <span className="mx-2">/</span>
        <Link href="/companies" className="hover:text-slate-900">Companies</Link>
        <span className="mx-2">/</span>
        <span className="text-slate-800">{label} Jobs</span>
      </nav>

      <header className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm space-y-2">
        <h1 className="text-2xl font-bold text-slate-900 sm:text-3xl">
          Verified {label} Jobs
        </h1>
        <p className="text-sm text-slate-600">
          Showing {jobs.length} active verified openings mentioning {label} across direct employer ATS boards.
        </p>
      </header>

      <AdSlot slotId="skill-hub-top" format="horizontal" />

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
            <Link href={`/jobs/${buildJobSlug(job)}`} className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-600">
              View Role →
            </Link>
          </div>
        ))}
      </div>
    </main>
  );
}
