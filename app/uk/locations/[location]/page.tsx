import type { Metadata } from "next";
import Link from "next/link";
import { createClient } from "@supabase/supabase-js";
import { GatedRoleViewMore } from "@/components/GatedRoleViewMore";
import { absoluteUrl, cleanPageTitle } from "@/lib/seo";
import { formatSalaryDisplay, normalizeLocationDisplay } from "@/lib/displayFormat";
import { isUkJob } from "@/lib/regionFilters";

export const revalidate = 3600;

function formatLocationLabel(slug: string): string {
  return decodeURIComponent(slug).replace(/[-_]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

export async function generateMetadata({ params }: { params: Promise<{ location: string }> }): Promise<Metadata> {
  const { location } = await params;
  const label = formatLocationLabel(location);
  const title = cleanPageTitle(`Verified UK ${label} Jobs & Direct ATS Openings (2026)`);
  const description = `Explore active verified UK job openings in ${label} with GBP salary details and direct employer ATS links.`;
  const canonical = absoluteUrl(`/uk/locations/${location}`);

  return {
    title,
    description,
    alternates: { canonical },
  };
}

export default async function UkLocationHubPage({ params }: { params: Promise<{ location: string }> }) {
  const { location } = await params;
  const label = formatLocationLabel(location);
  const isRemoteUk = location.toLowerCase() === "remote" || location.toLowerCase() === "remote-uk";

  const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!);
  const query = supabase
    .from("verified_jobs")
    .select("id, title, company, location, salary_range, work_mode, job_type, sponsorship_status")
    .neq("is_active", false)
    .order("last_verified_at", { ascending: false })
    .limit(120);

  const { data } = isRemoteUk
    ? await query.eq("work_mode", "Remote")
    : await query.ilike("location", `%${label}%`);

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
          <h1 className="text-2xl font-extrabold sm:text-3xl">Verified UK {label} Jobs</h1>
          <span className="rounded-full bg-emerald-500/15 border border-emerald-400/30 px-3.5 py-1 text-xs font-bold text-emerald-300">
            {list.length} Active UK Roles
          </span>
        </div>
        <p className="text-sm text-slate-300">
          Direct UK employer ATS openings in {label} verified for active requisition status.
        </p>
      </header>

      <GatedRoleViewMore initialJobs={(list).slice(0, 10)} extraJobs={(list).slice(10)} />
    </main>
  );
}
