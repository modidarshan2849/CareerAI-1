import type { Metadata } from "next";
import Link from "next/link";
import { createClient } from "@supabase/supabase-js";
import { GatedSearchClient, type SearchJobRow } from "@/components/GatedSearchClient";

export const metadata: Metadata = {
  title: "Search Verified Jobs | CareerAI FinTech Ledger",
  description:
    "Search verified direct-ATS requisitions with sharp filtering by role, company, location, work mode, and compensation.",
  robots: {
    index: false,
    follow: true,
  },
};

export const dynamic = "force-dynamic";

export default async function SearchPage() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
  const supabase = createClient(supabaseUrl, supabaseAnonKey);

  const [{ data: jobs }, { count }] = await Promise.all([
    supabase
      .from("verified_jobs")
      .select(
        "id, title, company, location, city, state, country_code, is_remote, work_mode, experience_level, salary_range, sponsorship_status, first_seen_at, date_posted, is_active, url, description, keywords"
      )
      .neq("is_active", false)
      .order("first_seen_at", { ascending: false })
      .limit(5000),
    supabase
      .from("verified_jobs")
      .select("id", { count: "exact", head: true })
      .neq("is_active", false),
  ]);

  const activeCount = count || 3418;

  return (
    <main className="min-h-screen bg-[#F8FAFC] text-slate-900">
      <div className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-6 py-3.5">
          <div className="flex items-center gap-3">
            <Link
              href="/"
              className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-950 font-mono text-xs font-bold text-white"
            >
              CA
            </Link>
            <div>
              <span className="text-sm font-bold text-slate-950">CareerAI Search Ledger</span>
              <span className="ml-2.5 rounded-md bg-emerald-50 px-2 py-0.5 font-mono text-[11px] font-semibold text-emerald-700 ring-1 ring-inset ring-emerald-600/20 tabular-nums">
                {activeCount.toLocaleString()} ACTIVE ROWS
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2.5 text-xs font-semibold">
            <Link
              href="/dashboard"
              className="rounded-lg bg-indigo-600 px-3.5 py-2 text-white transition hover:bg-indigo-700"
            >
              Split-Pane Hub →
            </Link>
            <Link
              href="/pricing"
              className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2 text-slate-800 transition hover:bg-slate-100"
            >
              Pro Plans
            </Link>
          </div>
        </div>
      </div>

      <GatedSearchClient
        initialJobs={(jobs as SearchJobRow[]) || []}
        totalActiveCount={activeCount}
      />
    </main>
  );
}
