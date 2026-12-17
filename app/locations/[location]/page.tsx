import type { Metadata } from "next";
import Link from "next/link";
import { createClient } from "@supabase/supabase-js";
import { AdSlot } from "@/components/AdSlot";
import { GatedRoleViewMore } from "@/components/GatedRoleViewMore";
import { absoluteUrl, cleanPageTitle } from "@/lib/seo";
import { formatSalaryDisplay, normalizeLocationDisplay } from "@/lib/displayFormat";

export const revalidate = 3600;

function formatLocationLabel(slug: string): string {
  return decodeURIComponent(slug).replace(/[-_]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

export async function generateMetadata({ params }: { params: Promise<{ location: string }> }): Promise<Metadata> {
  const { location } = await params;
  const label = formatLocationLabel(location);
  const isRemoteSlug = location.toLowerCase() === "remote";
  const term = label.replace(/Washington Dc/i, "Washington").trim() || "Remote";
  const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!);
  const q = supabase.from("verified_jobs").select("id", { count: "exact", head: true }).neq("is_active", false);
  const { count } = isRemoteSlug ? await q.eq("work_mode", "Remote") : await q.ilike("location", `%${term}%`);

  const title = cleanPageTitle(`Verified ${label} Jobs & Direct ATS Openings (2026)`);
  const description = `Explore active verified job openings in ${label} with compensation details, work mode, and visa sponsorship signals.`;
  const canonical = absoluteUrl(`/locations/${location}`);

  return {
    title,
    description,
    alternates: { canonical },
    openGraph: {
      title: `${title} | CareerAI`,
      description,
      url: canonical,
      siteName: "CareerAI",
      locale: "en_US",
      type: "website",
    },
    ...((count ?? 0) < 3 ? { robots: { index: false, follow: true } } : {}),
  };
}

export default async function LocationHubPage({ params }: { params: Promise<{ location: string }> }) {
  const { location } = await params;
  const label = formatLocationLabel(location);
  const isRemoteSlug = location.toLowerCase() === "remote";
  const term = label.replace(/Washington Dc/i, "Washington").trim() || "Remote";

  const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!);
  const query = supabase
    .from("verified_jobs")
    .select("id, title, company, location, salary_range, work_mode, job_type, sponsorship_status")
    .neq("is_active", false)
    .order("last_verified_at", { ascending: false })
    .limit(45);

  const { data: jobs } = isRemoteSlug
    ? await query.eq("work_mode", "Remote")
    : await query.ilike("location", `%${term}%`);

  const list = (jobs || []).map((job) => ({
    ...job,
    location: normalizeLocationDisplay(job.location),
    salary_range: formatSalaryDisplay(job.salary_range, { employmentType: job.job_type }),
  }));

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
          <h1 className="text-2xl font-extrabold sm:text-3xl">Verified {label} Jobs</h1>
          <span className="rounded-full bg-emerald-500/15 border border-emerald-400/30 px-3.5 py-1 text-xs font-bold text-emerald-300">
            {list.length} Active Roles
          </span>
        </div>
        <p className="text-sm text-slate-300">
          Direct employer ATS openings in {label} verified for active requisition status.
        </p>
      </header>

      <AdSlot slotId="location-hub-top" format="horizontal" />
      <GatedRoleViewMore initialJobs={(list).slice(0, 10)} extraJobs={(list).slice(10)} />
    </main>
  );
}
