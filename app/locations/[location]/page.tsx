import type { Metadata } from "next";
import Link from "next/link";
import { createClient } from "@supabase/supabase-js";
import { buildCompanySlug, buildJobSlug, sanitizeJobTitle } from "@/lib/jobSlug";
import { AdSlot } from "@/components/AdSlot";

export const dynamic = "force-dynamic";

const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL || "https://careerai.careerai-intel.workers.dev").replace(/\/$/, "");

function formatLocationLabel(slug: string): string {
  return decodeURIComponent(slug)
    .replace(/[-_]+/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ location: string }>;
}): Promise<Metadata> {
  const { location } = await params;
  const label = formatLocationLabel(location);
  const canonical = `${siteUrl}/locations/${location}`;
  return {
    title: `Verified ${label} Jobs & Direct ATS Openings (2026) | CareerAI`,
    description: `Explore active verified job openings in ${label} with compensation details, work mode, and visa sponsorship signals.`,
    alternates: { canonical },
  };
}

export default async function LocationHubPage({
  params,
}: {
  params: Promise<{ location: string }>;
}) {
  const { location } = await params;
  const label = formatLocationLabel(location);
  const isRemoteSlug = location.toLowerCase() === "remote";
  const term = label.replace(/Washington Dc/i, "Washington").trim() || "Remote";

  const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!);
  const query = supabase
    .from("verified_jobs")
    .select("id, title, company, location, salary_range, work_mode, sponsorship_status, is_active")
    .neq("is_active", false)
    .order("last_verified_at", { ascending: false })
    .limit(50);

  const { data: jobs } = isRemoteSlug
    ? await query.eq("work_mode", "Remote")
    : await query.ilike("location", `%${term}%`);

  const list = jobs || [];

  return (
    <main className="mx-auto max-w-6xl px-4 py-8 space-y-6">
      <nav className="text-sm text-slate-500">
        <Link href="/" className="hover:text-slate-900">Home</Link>
        <span className="mx-2">/</span>
        <Link href="/search" className="hover:text-slate-900">Search</Link>
        <span className="mx-2">/</span>
        <span className="text-slate-800">{label}</span>
      </nav>

      <header className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm space-y-2">
        <h1 className="text-2xl font-bold text-slate-900 sm:text-3xl">
          Verified {label} Jobs
        </h1>
        <p className="text-sm text-slate-600">
          Showing {list.length} active verified roles in {label} directly from employer ATS portals.
        </p>
      </header>

      <AdSlot slotId="location-hub-top" format="horizontal" />

      <div className="space-y-3">
        {list.map((job) => (
          <div key={job.id} className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <div>
              <Link href={`/jobs/${buildJobSlug(job)}`} className="text-base font-bold text-slate-900 hover:text-indigo-600">
                {sanitizeJobTitle(job.title)}
              </Link>
              <p className="text-xs text-slate-600">
                <Link href={`/companies/${buildCompanySlug(job.company || "")}`} className="font-semibold text-indigo-600 hover:underline">{job.company}</Link> • {job.location || label}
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
