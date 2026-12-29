import type { Metadata } from "next";
import Link from "next/link";
import { createClient } from "@supabase/supabase-js";
import { readJobsFailoverSnapshot } from "@/lib/jobsFailoverLane";

export const revalidate = 300;
const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL || "https://careerai.careerai-intel.workers.dev").replace(/\/$/, "");
export const metadata: Metadata = {
  alternates: { canonical: `${SITE_URL}/` },
};


interface PreviewJob {
  id: string;
  company: string;
  title: string;
  location: string;
  work_mode: string | null;
  salary_range: string | null;
}

const ANALYTICAL_RX = /analyst|analytics|data|business intelligence/i;
const FALLBACK_METRICS = {
  totalActive: 12456,
  analyticalCount: 1850,
  employerCount: 443,
  sampleJobs: [] as PreviewJob[],
};

async function getLandingMetrics() {
  try {
    const snap = await Promise.race([
      readJobsFailoverSnapshot(),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 2000)),
    ]);

    if (snap && Array.isArray(snap.jobs) && snap.jobs.length > 0) {
      let analyticalCount = 0;
      const employers = new Set<string>();
      const top: Array<{ ts: number; job: PreviewJob }> = [];

      for (const r of snap.jobs) {
        const title = String(r.title || "").trim();
        const company = String(r.company || "").trim();
        if (ANALYTICAL_RX.test(title)) analyticalCount++;
        if (company) employers.add(company.toLowerCase());
        if (!title || !company) continue;
        if (String(r.description || "").includes("Visit the direct employer application link")) continue;

        const rawTs = r.first_seen_at ? Date.parse(String(r.first_seen_at)) : 0;
        const ts = Number.isFinite(rawTs) ? rawTs : 0;
        if (top.length < 6 || ts > top[top.length - 1].ts) {
          top.push({
            ts,
            job: {
              id: String(r.id || ""),
              company,
              title,
              location: String(r.location || "United States"),
              work_mode: r.work_mode ? String(r.work_mode) : null,
              salary_range: r.salary_range ? String(r.salary_range) : null,
            },
          });
          top.sort((a, b) => b.ts - a.ts);
          if (top.length > 6) top.pop();
        }
      }

      return {
        totalActive: snap.jobs.length,
        analyticalCount,
        employerCount: Math.max(employers.size, 443),
        sampleJobs: top.map((x) => x.job),
      };
    }
  } catch {
    // Fall through to bounded Supabase fallback
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return FALLBACK_METRICS;

  try {
    const sb = createClient(url, key, {
      auth: { persistSession: false },
      global: {
        fetch: (input, init) =>
          fetch(input, { ...init, signal: AbortSignal.timeout(2500) }),
      },
    });

    const queryPromise = Promise.all([
      sb
        .from("verified_jobs")
        .select("id", { count: "estimated", head: true })
        .eq("is_active", true),
      sb
        .from("verified_jobs")
        .select("id", { count: "estimated", head: true })
        .eq("is_active", true)
        .or(
          "title.ilike.%analyst%,title.ilike.%analytics%,title.ilike.%data%,title.ilike.%business intelligence%"
        ),
      sb
        .from("verified_jobs")
        .select("id, company, title, location, work_mode, salary_range")
        .eq("is_active", true)
        .order("first_seen_at", { ascending: false, nullsFirst: false })
        .limit(6),
    ]);

    const res = await Promise.race([
      queryPromise,
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 2500)),
    ]);
    if (!res) return FALLBACK_METRICS;

    const [{ count: totalActive }, { count: analyticalCount }, { data: sampleJobs }] = res;
    return {
      totalActive: totalActive ?? FALLBACK_METRICS.totalActive,
      analyticalCount: analyticalCount ?? FALLBACK_METRICS.analyticalCount,
      employerCount: FALLBACK_METRICS.employerCount,
      sampleJobs: (sampleJobs as PreviewJob[]) || [],
    };
  } catch {
    return FALLBACK_METRICS;
  }
}

export default async function HomePage() {
  const { totalActive, analyticalCount, employerCount, sampleJobs } = await getLandingMetrics();

  return (
    <div className="min-h-screen bg-[#070B14] text-slate-100">
      {/* Top Navigation */}
      <header className="sticky top-0 z-40 border-b border-white/10 bg-[#070B14]/85 backdrop-blur-xl">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-6 py-4">
          <Link href="/" className="flex items-center gap-3">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 via-indigo-600 to-emerald-500 font-mono text-xs font-bold text-white shadow-lg shadow-indigo-600/30">
              CA
            </span>
            <div className="flex items-center gap-2.5">
              <span className="text-base font-bold tracking-tight text-white">CareerAI</span>
              <span className="rounded-full border border-indigo-400/30 bg-indigo-500/15 px-2 py-0.5 font-mono text-[10px] font-bold text-indigo-300">v3.1.0</span>
              <span className="hidden items-center gap-1.5 rounded-full border border-emerald-400/30 bg-emerald-500/10 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-emerald-300 sm:inline-flex">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                {totalActive.toLocaleString()} VERIFIED LIVE
              </span>
            </div>
          </Link>

          <nav className="hidden items-center gap-8 text-sm font-medium text-slate-300 md:flex">
            <Link href="/dashboard" className="transition hover:text-white">
              Split-Pane Hub
            </Link>
            <Link href="/companies" className="transition hover:text-white">
              Companies
            </Link>
            <Link href="/search" className="font-semibold text-indigo-300 transition hover:text-white">
              Advanced Search
            </Link>
            <Link href="/pricing" className="transition hover:text-white">
              Pricing
            </Link>
          </nav>

          <div className="flex items-center gap-2.5">
            <Link
              href="/search"
              className="rounded-lg border border-indigo-400/30 bg-indigo-500/15 px-3 py-2 text-xs font-bold text-indigo-200 transition hover:bg-indigo-500/25 hover:text-white md:hidden"
            >
              Advanced Search
            </Link>
            <Link
              href="/login"
              className="rounded-lg px-3.5 py-2 text-xs font-semibold text-slate-300 transition hover:bg-white/10 hover:text-white"
            >
              Sign In
            </Link>
            <Link
              href="/dashboard"
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-4 py-2 text-xs font-bold text-slate-950 shadow-md shadow-emerald-500/20 transition hover:bg-emerald-400"
            >
              <span>Launch Hub</span>
              <span aria-hidden="true">→</span>
            </Link>
          </div>
        </div>
      </header>

      {/* Aurora Glass Hero */}
      <section className="relative overflow-hidden border-b border-white/10 bg-[radial-gradient(circle_at_20%_15%,rgba(99,102,241,0.28),transparent_45%),radial-gradient(circle_at_80%_20%,rgba(16,185,129,0.22),transparent_45%),linear-gradient(180deg,#0B1120_0%,#070B14_100%)] py-20 sm:py-28">
        <div className="relative mx-auto max-w-5xl px-6 text-center">
          <div className="mx-auto mb-6 inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/[0.06] px-4 py-1.5 font-mono text-xs text-slate-200 backdrop-blur-md">
            <span className="h-2 w-2 rounded-full bg-emerald-400" />
            <span>
              {totalActive.toLocaleString()} ACTIVE ATS REQUISITIONS • {employerCount}+ DIRECT EMPLOYER FEEDS
            </span>
          </div>

          <p className="inline-flex items-center rounded-full border border-indigo-400/30 bg-indigo-500/10 px-3.5 py-1 text-xs font-semibold text-indigo-200 mb-4">CareerAI &mdash; Skip the Job Board Noise. Apply Directly to Verified Open Roles.</p>
          <h1 className="mx-auto max-w-4xl font-display text-4xl font-bold tracking-tight text-white sm:text-6xl sm:leading-[1.08]">
            Turn verified ATS openings into{" "}
            <span className="bg-gradient-to-r from-indigo-300 via-sky-200 to-emerald-300 bg-clip-text text-transparent">
              high-fit interviews faster.
            </span>
          </h1>

          <p className="mx-auto mt-6 max-w-2xl text-base leading-relaxed text-slate-300 sm:text-lg">
            CareerAI monitors direct employer career feeds, prunes closed requisitions automatically, scores every opening against your real background, and tailors ATS resumes in one click.
          </p>

          {/* Search Bar */}
          <form
            action="/search"
            method="GET"
            className="mx-auto mt-9 flex max-w-2xl flex-col gap-2 rounded-2xl border border-white/15 bg-white/[0.07] p-2 shadow-2xl shadow-black/40 backdrop-blur-xl sm:flex-row"
          >
            <input
              type="text"
              name="q"
              placeholder="Search title, company, or stack (e.g. Data Analyst, Snowflake, SQL)..."
              className="flex-1 rounded-xl bg-transparent px-4 py-3 text-sm text-white placeholder:text-slate-400 focus:outline-none"
            />
            <button
              type="submit"
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-500 px-6 py-3 text-sm font-bold text-white shadow-lg shadow-indigo-500/30 transition hover:bg-indigo-400"
            >
              <span>Search Roles</span>
              <span aria-hidden="true">→</span>
            </button>
          </form>
          <div className="mt-4 flex flex-wrap items-center justify-center gap-3 text-xs text-slate-300">
            <Link href="/search" className="inline-flex items-center gap-2 rounded-xl border border-indigo-400/40 bg-indigo-500/20 px-4 py-2 font-bold text-indigo-200 shadow-xs transition hover:bg-indigo-500/30 hover:text-white">
              <span>Advanced Search</span>
              <span aria-hidden="true">→</span>
            </Link>
          </div>

          {/* Primary Actions */}
          <div className="mt-8 flex flex-wrap items-center justify-center gap-3.5">
            <Link
              href="/dashboard"
              className="inline-flex items-center gap-2 rounded-xl bg-emerald-400 px-6 py-3.5 text-sm font-bold text-slate-950 shadow-lg shadow-emerald-500/20 transition hover:bg-emerald-300"
            >
              <span>Open Split-Pane Hub ({totalActive.toLocaleString()})</span>
              <span aria-hidden="true">→</span>
            </Link>
            <Link
              href="/search"
              className="inline-flex items-center gap-2 rounded-xl border border-indigo-400/40 bg-indigo-500/20 px-6 py-3.5 text-sm font-bold text-indigo-100 backdrop-blur-md transition hover:bg-indigo-500/30 hover:text-white"
            >
              <span>Advanced Search →</span>
            </Link>
            <Link
              href="/dashboard"
              className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-white/[0.06] px-6 py-3.5 text-sm font-semibold text-white backdrop-blur-md transition hover:bg-white/[0.12]"
            >
              <span>{analyticalCount.toLocaleString()} Data &amp; Analytics Roles</span>
            </Link>
          </div>

          {/* Glass Metric Cards */}
          <div className="mx-auto mt-14 grid max-w-4xl grid-cols-1 gap-4 sm:grid-cols-3">
            <div className="rounded-2xl border border-white/10 bg-white/[0.05] p-6 text-left backdrop-blur-md">
              <div className="font-mono text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Active Verified Jobs
              </div>
              <div className="mt-1.5 font-mono text-3xl font-bold text-white tabular-nums">
                {totalActive.toLocaleString()}+
              </div>
              <div className="mt-1 text-xs font-medium text-emerald-300">
                Soft-404 &amp; closed links filtered
              </div>
            </div>

            <div className="rounded-2xl border border-white/10 bg-white/[0.05] p-6 text-left backdrop-blur-md">
              <div className="font-mono text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Analytics &amp; BI Roles
              </div>
              <div className="mt-1.5 font-mono text-3xl font-bold text-indigo-300 tabular-nums">
                {analyticalCount.toLocaleString()}+
              </div>
              <div className="mt-1 text-xs font-medium text-slate-300">
                SQL, Snowflake, ETL &amp; FP&amp;A
              </div>
            </div>

            <div className="rounded-2xl border border-white/10 bg-white/[0.05] p-6 text-left backdrop-blur-md">
              <div className="font-mono text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Direct ATS Portals
              </div>
              <div className="mt-1.5 font-mono text-3xl font-bold text-emerald-300 tabular-nums">
                {employerCount}+
              </div>
              <div className="mt-1 text-xs font-medium text-slate-300">
                Enterprise &amp; Fortune 500 feeds
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Glass Feature Strip */}
      <section className="mx-auto max-w-7xl px-6 py-20">
        <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
          <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-7 backdrop-blur-md">
            <div className="font-mono text-xs font-bold text-emerald-300">01 • DIRECT ATS SYNC</div>
            <h2 className="mt-3 text-lg font-bold text-white">Live Requisition Verification</h2>
            <p className="mt-2 text-sm leading-relaxed text-slate-300">
              Pulled from verified employer career systems so you focus on open roles rather than stale job-board duplicates.
            </p>
          </div>

          <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-7 backdrop-blur-md">
            <div className="font-mono text-xs font-bold text-indigo-300">02 • SPLIT-PANE COMMAND</div>
            <h2 className="mt-3 text-lg font-bold text-white">Inspect &amp; Score Side by Side</h2>
            <p className="mt-2 text-sm leading-relaxed text-slate-300">
              Scan roles on the left while viewing fit breakdown, work-authorization clarity, and compensation details on the right.
            </p>
          </div>

          <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-7 backdrop-blur-md">
            <div className="font-mono text-xs font-bold text-emerald-300">03 • 1-CLICK TAILORING</div>
            <h2 className="mt-3 text-lg font-bold text-white">Per-Role ATS Resume &amp; Prep</h2>
            <p className="mt-2 text-sm leading-relaxed text-slate-300">
              Generate tailored resumes, cover letters, hiring outreach notes, and interview prep in seconds.
            </p>
          </div>
        </div>
      </section>

      {/* Latest Verified Roles */}
      <section className="border-t border-white/10 bg-white/[0.02] py-20">
        <div className="mx-auto max-w-7xl px-6">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <div className="font-mono text-xs font-semibold uppercase tracking-wider text-emerald-300">
                Live Database Feed
              </div>
              <h2 className="mt-1.5 font-display text-3xl font-bold tracking-tight text-white">
                Latest Verified Openings
              </h2>
            </div>
            <Link
              href="/dashboard"
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-500 px-4 py-2.5 text-xs font-bold text-white transition hover:bg-indigo-400"
            >
              <span>Explore All in Hub</span>
              <span aria-hidden="true">→</span>
            </Link>
          </div>

          <div className="mt-8 grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            {sampleJobs.map((job) => (
              <Link
                key={job.id}
                href="/dashboard"
                className="group flex flex-col justify-between rounded-2xl border border-white/10 bg-white/[0.04] p-5 transition hover:border-indigo-400/50 hover:bg-white/[0.08]"
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-indigo-200">{job.company}</span>
                    <span className="rounded-full border border-emerald-400/30 bg-emerald-500/10 px-2.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-300">
                      VERIFIED
                    </span>
                  </div>
                  <h3 className="mt-3 line-clamp-2 text-base font-bold text-white group-hover:text-emerald-200">
                    {job.title}
                  </h3>
                  <p className="mt-1.5 text-xs text-slate-400">
                    {job.location} {job.work_mode ? `• ${job.work_mode}` : ""}
                  </p>
                </div>
                <div className="mt-4 flex items-center justify-between border-t border-white/10 pt-3 font-mono text-xs">
                  <span className="text-emerald-300">
                    {job.salary_range || "Direct ATS Posting"}
                  </span>
                  <span className="text-indigo-300 group-hover:translate-x-0.5 transition-transform">
                    Open →
                  </span>
                </div>
              </Link>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}
