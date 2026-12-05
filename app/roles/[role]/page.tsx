import type { Metadata } from "next";
import Link from "next/link";
import { createClient } from "@supabase/supabase-js";
import { AdSlot } from "@/components/AdSlot";
import { HubJobList } from "@/components/HubJobList";

export const revalidate = 3600;
const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL || "https://careerai.careerai-intel.workers.dev").replace(/\/$/, "");

function formatSlugLabel(slug: string): string {
  return decodeURIComponent(slug).replace(/[-_]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

export async function generateMetadata({ params }: { params: Promise<{ role: string }> }): Promise<Metadata> {
  const { role } = await params;
  const label = formatSlugLabel(role);
  const phrase = label.replace(/^Senior\s+/i, "").trim() || "Data Analyst";
  const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!);
  const { count } = await supabase
    .from("verified_jobs")
    .select("id", { count: "exact", head: true })
    .neq("is_active", false)
    .ilike("title", `%${phrase}%`);

  return {
    title: `Verified ${label} Jobs & Salaries (2026) | CareerAI`,
    description: `Browse active verified ${label} roles with direct employer ATS links and salary transparency.`,
    alternates: { canonical: `${siteUrl}/roles/${role}` },
    ...((count ?? 0) < 3 ? { robots: { index: false, follow: true } } : {}),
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
    .limit(45);

  const list = jobs || [];

  return (
    <main className="mx-auto max-w-6xl px-4 py-8 space-y-6">
      <nav className="text-sm text-slate-500">
        <Link href="/" className="hover:text-slate-900">Home</Link>
        <span className="mx-2">/</span>
        <Link href="/companies" className="hover:text-slate-900">Companies</Link>
        <span className="mx-2">/</span>
        <span className="text-slate-800">{label}</span>
      </nav>

      <header className="rounded-2xl border border-slate-800 bg-slate-950 p-6 sm:p-7 text-white shadow-sm space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-2xl font-extrabold sm:text-3xl">Verified {label} Openings</h1>
          <span className="rounded-full bg-emerald-500/15 border border-emerald-400/30 px-3.5 py-1 text-xs font-bold text-emerald-300">
            {list.length} Active Roles
          </span>
        </div>
        <p className="text-sm text-slate-300">
          Direct employer ATS openings matching &ldquo;{label}&rdquo; with verified career site links.
        </p>
        <div className="flex flex-wrap gap-2 pt-1 text-xs">
          <Link href={`/salaries/${role}`} className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 font-medium text-emerald-300 hover:border-emerald-400">
            {label} Salary Benchmarks &rarr;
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
