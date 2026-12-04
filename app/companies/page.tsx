import type { Metadata } from "next";
import Link from "next/link";
import { createClient } from "@supabase/supabase-js";
import { buildCompanySlug } from "@/lib/jobSlug";

export const revalidate = 3600;

const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL || "https://careerai.careerai-intel.workers.dev").replace(/\/$/, "");

export const metadata: Metadata = {
  title: "Verified Hiring Companies & Direct ATS Career Pages | CareerAI",
  description: "Explore verified employers hiring directly through Greenhouse, Ashby, Lever, Workday, and Jibe with transparent salaries and visa signals.",
  alternates: { canonical: `${siteUrl}/companies` },
};

export default async function CompaniesDirectoryPage() {
  const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!);
  const { data } = await supabase
    .from("verified_jobs")
    .select("company, work_mode, sponsorship_status")
    .neq("is_active", false)
    .limit(10000);

  const map = new Map<string, { name: string; count: number; remoteCount: number; sponsorCount: number }>();
  for (const row of data || []) {
    const name = String(row.company || "").trim();
    if (!name) continue;
    const entry = map.get(name) || { name, count: 0, remoteCount: 0, sponsorCount: 0 };
    entry.count += 1;
    if (row.work_mode === "Remote") entry.remoteCount += 1;
    if (row.sponsorship_status === "Sponsorship Available") entry.sponsorCount += 1;
    map.set(name, entry);
  }

  const companies = Array.from(map.values()).sort((a, b) => b.count - a.count);

  return (
    <main className="mx-auto max-w-6xl px-4 py-8 space-y-6">
      <nav className="text-sm text-slate-500">
        <Link href="/" className="hover:text-slate-900">Home</Link>
        <span className="mx-2">/</span>
        <span className="text-slate-800">Verified Employers</span>
      </nav>

      <header className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <h1 className="text-2xl font-bold text-slate-900 sm:text-3xl">
          Verified Hiring Companies ({companies.length})
        </h1>
        <p className="mt-2 text-sm text-slate-600">
          Direct employer Applicant Tracking System (ATS) portals — zero third-party recruiters, zero expired ghost jobs.
        </p>
      </header>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {companies.map((c) => (
          <Link
            key={c.name}
            href={`/companies/${buildCompanySlug(c.name)}`}
            className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm hover:border-indigo-400 transition block"
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-bold text-slate-900 truncate">{c.name}</h2>
              <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-bold text-indigo-700 shrink-0">
                {c.count} {c.count === 1 ? "role" : "roles"}
              </span>
            </div>
            <div className="mt-2 flex flex-wrap gap-2 text-[11px] text-slate-500">
              {c.remoteCount > 0 && <span className="rounded bg-emerald-50 px-2 py-0.5 text-emerald-700">{c.remoteCount} Remote</span>}
              {c.sponsorCount > 0 && <span className="rounded bg-sky-50 px-2 py-0.5 text-sky-700">{c.sponsorCount} Sponsorship</span>}
            </div>
          </Link>
        ))}
      </div>
    </main>
  );
}
