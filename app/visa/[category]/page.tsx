import type { Metadata } from "next";
import Link from "next/link";
import { createClient } from "@supabase/supabase-js";
import { AdSlot } from "@/components/AdSlot";
import { GatedRoleViewMore } from "@/components/GatedRoleViewMore";

export const revalidate = 3600;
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

export async function generateMetadata({ params }: { params: Promise<{ category: string }> }): Promise<Metadata> {
  const { category } = await params;
  const info = resolveVisaFilter(category);
  const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!);
  const { count } = await supabase
    .from("verified_jobs")
    .select("id", { count: "exact", head: true })
    .neq("is_active", false)
    .eq("sponsorship_status", info.dbStatus);

  return {
    title: `${info.label} (2026) | CareerAI`,
    description: info.description,
    alternates: { canonical: `${siteUrl}/visa/${category}` },
    ...((count ?? 0) < 3 ? { robots: { index: false, follow: true } } : {}),
  };
}

export default async function VisaHubPage({ params }: { params: Promise<{ category: string }> }) {
  const { category } = await params;
  const info = resolveVisaFilter(category);

  const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!);
  const { data: jobs } = await supabase
    .from("verified_jobs")
    .select("id, title, company, location, salary_range, work_mode, job_type, sponsorship_status")
    .neq("is_active", false)
    .eq("sponsorship_status", info.dbStatus)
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
        <span className="text-slate-800">{info.label}</span>
      </nav>

      <header className="rounded-2xl border border-slate-800 bg-slate-950 p-6 sm:p-7 text-white shadow-sm space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-2xl font-extrabold sm:text-3xl">{info.label}</h1>
          <span className="rounded-full bg-indigo-500/20 border border-indigo-400/30 px-3.5 py-1 text-xs font-bold text-indigo-200">
            {list.length} Active Roles
          </span>
        </div>
        <p className="text-sm text-slate-300">{info.description}</p>
        <div className="flex flex-wrap gap-2 pt-1 text-xs">
          <Link href="/visa/h1b-sponsorship" className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 font-medium text-slate-200 hover:border-indigo-400">H1B Sponsorship</Link>
          <Link href="/visa/green-card" className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 font-medium text-slate-200 hover:border-indigo-400">Green Card / US Citizen</Link>
          <Link href="/companies" className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 font-medium text-slate-200 hover:border-indigo-400">All Verified Employers</Link>
        </div>
      </header>

      <AdSlot slotId="visa-hub-top" format="horizontal" />
      <GatedRoleViewMore initialJobs={(list).slice(0, 10)} extraJobs={(list).slice(10)} />
    </main>
  );
}
