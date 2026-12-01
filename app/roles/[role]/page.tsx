import type { Metadata } from "next";
import Link from "next/link";
import { createClient } from "@supabase/supabase-js";
import { buildJobSlug, sanitizeJobTitle } from "@/lib/jobSlug";
import { AdSlot } from "@/components/AdSlot";

export const dynamic = "force-dynamic";

function formatSlugLabel(slug: string): string {
  return decodeURIComponent(slug)
    .replace(/[-_]+/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export async function generateMetadata({
  params
}: {
  params: Promise<{ role: string }>;
}): Promise<Metadata> {
  const { role } = await params;
  const label = formatSlugLabel(role);
  return {
    title: `Verified ${label} Jobs & Salaries`,
    description: `Browse active verified ${label} roles with direct employer links, salary transparency, and free skill-gap learning paths.`, alternates: { canonical: `${(process.env.NEXT_PUBLIC_SITE_URL || "https://careerai.careerai-intel.workers.dev").replace(/\/$/, "")}/roles/${role}` }
  };
}

export default async function RoleHubPage({
  params
}: {
  params: Promise<{ role: string }>;
}) {
  const { role } = await params;
  const label = formatSlugLabel(role);
  const phrase = label.replace(/^Senior\s+/i, "").trim() || "Data Analyst";

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
  const supabase = createClient(supabaseUrl, supabaseAnonKey);

  const { data: jobs } = await supabase
    .from("verified_jobs")
    .select("id, title, company, location, salary_range, work_mode, sponsorship_status, is_active")
    .neq("is_active", false)
    .ilike("title", `%${phrase}%`)
    .limit(40);

  const list = jobs || [];

  return (
    <main className="mx-auto max-w-6xl px-4 py-8">
      <nav className="mb-4 text-sm text-slate-500">
        <Link href="/" className="hover:text-slate-900">Home</Link>
        <span className="mx-2">/</span>
        <Link href="/search" className="hover:text-slate-900">Search</Link>
        <span className="mx-2">/</span>
        <span className="text-slate-800">{label}</span>
      </nav>

      <header className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <h1 className="text-2xl font-bold text-slate-900 sm:text-3xl">
          Verified {label} Openings
        </h1>
        <p className="mt-2 text-sm text-slate-600">
          Showing {list.length} active roles matching &ldquo;{label}&rdquo;. Every listing links directly to verified employer career pages.
        </p>
      </header>

      <AdSlot slotId="role-hub-top" format="horizontal" className="my-6" />

      <div className="space-y-3">
        {list.map((job) => (
          <div
            key={job.id}
            className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"
          >
            <div>
              <Link
                href={`/jobs/${buildJobSlug(job)}`}
                className="text-base font-bold text-slate-900 hover:text-blue-600"
              >
                {sanitizeJobTitle(job.title)}
              </Link>
              <p className="text-xs text-slate-600">
                {job.company} • {job.location || "United States"}
              </p>
              <div className="mt-2 flex flex-wrap gap-2 text-[11px] font-medium">
                {job.salary_range && (
                  <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-emerald-700">
                    {job.salary_range}
                  </span>
                )}
                {job.work_mode && (
                  <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-slate-700">
                    {job.work_mode}
                  </span>
                )}
                {job.sponsorship_status && (
                  <span className="rounded-full bg-sky-50 px-2.5 py-0.5 text-sky-700">
                    {job.sponsorship_status}
                  </span>
                )}
              </div>
            </div>

            <Link
              href={`/jobs/${buildJobSlug(job)}`}
              className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
            >
              View Role →
            </Link>
          </div>
        ))}
      </div>
    </main>
  );
}

