import type { Metadata } from "next";
import Link from "next/link";
import { createClient } from "@supabase/supabase-js";
import { AdSlot } from "@/components/AdSlot";
import { GatedRoleViewMore } from "@/components/GatedRoleViewMore";
import { absoluteUrl, cleanPageTitle } from "@/lib/seo";
import { formatSalaryDisplay, normalizeLocationDisplay } from "@/lib/displayFormat";
import { isUsOrRemoteUsJob } from "@/lib/regionFilters";

export const revalidate = 3600;

function formatSlugLabel(slug: string): string {
  return decodeURIComponent(slug).replace(/[-_]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

export async function generateMetadata({ params }: { params: Promise<{ role: string }> }): Promise<Metadata> {
  const { role } = await params;
  const label = formatSlugLabel(role);
  const phrase = label.replace(/^Senior\s+/i, "").trim() || "Data Analyst";
  const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!);
  const { data } = await supabase
    .from("verified_jobs")
    .select("id, location, salary_range")
    .neq("is_active", false)
    .ilike("title", `%${phrase}%`)
    .limit(60);

  const usCount = (data || []).filter(isUsOrRemoteUsJob).length;
  const title = cleanPageTitle(`Verified US ${label} Jobs & Salaries (2026)`);
  const description = `Browse ${usCount > 0 ? usCount : "active"} verified US ${label} roles with direct employer ATS links and normalized USD salary transparency.`;
  const canonical = absoluteUrl(`/roles/${role}`);

  return {
    title,
    description,
    alternates: {
      canonical,
      languages: {
        "en-US": canonical,
        "en-GB": absoluteUrl(`/uk/roles/${role}`),
        "x-default": canonical,
      },
    },
    openGraph: {
      title: `${title} | CareerAI`,
      description,
      url: canonical,
      siteName: "CareerAI",
      locale: "en_US",
      type: "website",
    },
    ...(usCount < 3 ? { robots: { index: false, follow: true } } : {}),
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
    .limit(80);

  const list = (jobs || [])
    .filter(isUsOrRemoteUsJob)
    .slice(0, 45)
    .map((job) => ({
      ...job,
      location: normalizeLocationDisplay(job.location),
      salary_range: formatSalaryDisplay(job.salary_range, { employmentType: job.job_type, currency: "USD" }),
    }));

  return (
    <main className="mx-auto max-w-6xl px-4 py-8 space-y-6">
      <nav className="text-sm text-slate-500">
        <Link href="/" className="hover:text-slate-900">Home</Link>
        <span className="mx-2">/</span>
        <Link href="/companies" className="hover:text-slate-900">Companies</Link>
        <span className="mx-2">/</span>
        <span className="text-slate-800">US {label}</span>
      </nav>

      <header className="rounded-2xl border border-slate-800 bg-slate-950 p-6 sm:p-7 text-white shadow-sm space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-2xl font-extrabold sm:text-3xl">Verified US {label} Openings</h1>
          <span className="rounded-full bg-emerald-500/15 border border-emerald-400/30 px-3.5 py-1 text-xs font-bold text-emerald-300">
            {list.length} Active US Roles
          </span>
        </div>
        <p className="text-sm text-slate-300">
          Direct US employer ATS openings matching &ldquo;{label}&rdquo; with verified career site links and normalized USD compensation.
        </p>
        <div className="flex flex-wrap gap-2 pt-1 text-xs">
          <Link href={`/salaries/${role}`} className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 font-medium text-emerald-300 hover:border-emerald-400">
            US {label} Salary Benchmarks &rarr;
          </Link>
          <Link href={`/uk/roles/${role}`} className="rounded-lg border border-indigo-500/40 bg-indigo-950/60 px-3 py-1.5 font-medium text-indigo-200 hover:border-indigo-400">
            View UK ({label}) Jobs &rarr;
          </Link>
          <Link href="/skills/sql" className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 font-medium text-slate-200 hover:border-indigo-400">SQL Jobs</Link>
          <Link href="/skills/snowflake" className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 font-medium text-slate-200 hover:border-indigo-400">Snowflake Jobs</Link>
          <Link href="/locations/remote" className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 font-medium text-slate-200 hover:border-indigo-400">Remote US</Link>
          <Link href="/roles/project-manager" className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 font-medium text-slate-200 hover:border-indigo-400">Project Manager</Link>
          <Link href="/roles/product-manager" className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 font-medium text-slate-200 hover:border-indigo-400">Product Manager</Link>
        </div>
      </header>

      {(() => {
        const remoteCount = list.filter((j) => /remote/i.test(`${j.location || ""} ${j.work_mode || ""}`)).length;
        const salaryDisclosedCount = list.filter((j) => j.salary_range && !/not disclosed/i.test(String(j.salary_range))).length;
        const topEmployers = Array.from(new Set(list.map((j) => String(j.company || "").trim()).filter(Boolean))).slice(0, 5);
        const remotePct = list.length > 0 ? Math.round((remoteCount / list.length) * 100) : 0;
        const faqJsonLd = {
          "@context": "https://schema.org",
          "@type": "FAQPage",
          mainEntity: [
            {
              "@type": "Question",
              name: `How many active US ${label} jobs are currently verified on CareerAI?`,
              acceptedAnswer: {
                "@type": "Answer",
                text: `CareerAI currently tracks ${list.length} active, direct-ATS US ${label} openings, with ${remotePct}% offering remote flexibility and ${salaryDisclosedCount} listing transparent compensation ranges.`,
              },
            },
            {
              "@type": "Question",
              name: `Which companies are actively hiring for US ${label} roles?`,
              acceptedAnswer: {
                "@type": "Answer",
                text: topEmployers.length > 0
                  ? `Active employers hiring US ${label} candidates include ${topEmployers.join(", ")}, with direct links to official company career portals.`
                  : `CareerAI indexes direct employer ATS boards across US technology, finance, healthcare, and enterprise organizations.`,
              },
            },
          ],
        };
        return (
          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-3">
            <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(faqJsonLd) }} />
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 text-xs">
              <div className="rounded-xl bg-slate-50 p-3.5 border border-slate-200">
                <div className="text-slate-500 font-medium">Remote Availability</div>
                <div className="mt-1 text-lg font-extrabold text-slate-900">{remotePct}% Remote ({remoteCount})</div>
              </div>
              <div className="rounded-xl bg-slate-50 p-3.5 border border-slate-200">
                <div className="text-slate-500 font-medium">Salary Transparency</div>
                <div className="mt-1 text-lg font-extrabold text-slate-900">{salaryDisclosedCount} Disclosed Ranges</div>
              </div>
              <div className="rounded-xl bg-slate-50 p-3.5 border border-slate-200">
                <div className="text-slate-500 font-medium">Top Hiring Employers</div>
                <div className="mt-1 font-semibold text-slate-800 truncate">{topEmployers.slice(0, 3).join(", ") || "Verified Direct ATS"}</div>
              </div>
            </div>
          </section>
        );
      })()}

      <AdSlot slotId="role-hub-top" format="horizontal" />
      <GatedRoleViewMore initialJobs={list.slice(0, 10)} extraJobs={list.slice(10)} />
    </main>
  );
}
