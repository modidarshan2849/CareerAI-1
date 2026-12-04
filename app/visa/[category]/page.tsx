import type { Metadata } from "next";
import Link from "next/link";
import { createClient } from "@supabase/supabase-js";
import { buildCompanySlug, buildJobSlug, sanitizeJobTitle } from "@/lib/jobSlug";
import { AdSlot } from "@/components/AdSlot";

export const dynamic = "force-dynamic";

const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL || "https://careerai.careerai-intel.workers.dev").replace(/\/$/, "");

function resolveVisaFilter(category: string): { label: string; dbStatus: string; description: string } {
  const slug = decodeURIComponent(category).toLowerCase();
  if (/green|citizen|clear/.test(slug)) {
    return {
      label: slug.includes("clear") ? "US Citizen & Security Clearance Jobs" : "Green Card & US Citizen Eligible Jobs",
      dbStatus: "GC / Citizen Required",
      description: "Verified direct employer roles open to US Citizens, Permanent Residents (Green Card), and security-cleared candidates.",
    };
  }
  return {
    label: slug.includes("opt") ? "OPT / CPT & Visa Sponsorship Jobs" : "H1B & Work Visa Sponsorship Jobs",
    dbStatus: "Sponsorship Available",
    description: "Verified direct employer roles explicitly offering H1B, O-1, TN, or work visa sponsorship.",
  };
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ category: string }>;
}): Promise<Metadata> {
  const { category } = await params;
  const info = resolveVisaFilter(category);
  const canonical = `${siteUrl}/visa/${category}`;
  return {
    title: `${info.label} (2026) | CareerAI`,
    description: info.description,
    alternates: { canonical },
  };
}

export default async function VisaHubPage({
  params,
}: {
  params: Promise<{ category: string }>;
}) {
  const { category } = await params;
  const info = resolveVisaFilter(category);

  const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!);
  const { data: jobs } = await supabase
    .from("verified_jobs")
    .select("id, title, company, location, salary_range, work_mode, sponsorship_status, is_active")
    .neq("is_active", false)
    .eq("sponsorship_status", info.dbStatus)
    .order("last_verified_at", { ascending: false })
    .limit(50);

  const list = jobs || [];

  return (
    <main className="mx-auto max-w-6xl px-4 py-8 space-y-6">
      <nav className="text-sm text-slate-500">
        <Link href="/" className="hover:text-slate-900">Home</Link>
        <span className="mx-2">/</span>
        <Link href="/search" className="hover:text-slate-900">Search</Link>
        <span className="mx-2">/</span>
        <span className="text-slate-800">{info.label}</span>
      </nav>

      <header className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm space-y-2">
        <h1 className="text-2xl font-bold text-slate-900 sm:text-3xl">{info.label}</h1>
        <p className="text-sm text-slate-600">
          Showing {list.length} active verified openings ({info.dbStatus}). {info.description}
        </p>
        <div className="flex flex-wrap gap-2 pt-2 text-xs">
          <Link href="/visa/h1b-sponsorship" className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 font-medium text-slate-700 hover:border-indigo-400">H1B Sponsorship</Link>
          <Link href="/visa/green-card" className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 font-medium text-slate-700 hover:border-indigo-400">Green Card / US Citizen</Link>
          <Link href="/companies" className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 font-medium text-slate-700 hover:border-indigo-400">All Verified Employers</Link>
        </div>
      </header>

      <AdSlot slotId="visa-hub-top" format="horizontal" />

      <div className="space-y-3">
        {list.map((job) => (
          <div key={job.id} className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <div>
              <Link href={`/jobs/${buildJobSlug(job)}`} className="text-base font-bold text-slate-900 hover:text-indigo-600">
                {sanitizeJobTitle(job.title)}
              </Link>
              <p className="text-xs text-slate-600">
                <Link href={`/companies/${buildCompanySlug(job.company || "")}`} className="font-semibold text-indigo-600 hover:underline">{job.company}</Link> • {job.location || "United States"} • {job.sponsorship_status}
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
