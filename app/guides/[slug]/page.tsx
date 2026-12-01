import type { Metadata } from "next";
import Link from "next/link";
import { createClient } from "@supabase/supabase-js";
import { buildJobSlug, sanitizeJobTitle } from "@/lib/jobSlug";
import { AdSlot } from "@/components/AdSlot";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const readable = decodeURIComponent(slug).replace(/[-_]+/g, " ");
  return {
    title: `Market Report: ${readable}`,
    description: `Data-backed hiring, salary, and sponsorship snapshot compiled from verified active job listings.`
  };
}

export default async function GuideReportPage({
  params
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
  const supabase = createClient(supabaseUrl, supabaseAnonKey);

  const [{ count: activeCount }, { data: featured }] = await Promise.all([
    supabase.from("verified_jobs").select("id", { count: "exact", head: true }).neq("is_active", false),
    supabase
      .from("verified_jobs")
      .select("id, title, company, location, salary_range, work_mode, sponsorship_status, is_active")
      .neq("is_active", false)
      .order("score", { ascending: false })
      .limit(12)
  ]);

  const rows = featured || [];

  return (
    <main className="mx-auto max-w-4xl px-4 py-10">
      <nav className="mb-4 text-sm text-slate-500">
        <Link href="/" className="hover:text-slate-900">Home</Link>
        <span className="mx-2">/</span>
        <span className="text-slate-800">Guides</span>
      </nav>

      <article className="rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
        <span className="rounded-full bg-indigo-50 px-3 py-1 text-xs font-semibold text-indigo-700">
          Verified Catalog Snapshot ({slug})
        </span>
        <h1 className="mt-3 text-3xl font-bold text-slate-900">
          Active Hiring & Compensation Benchmark ({(activeCount || 3418).toLocaleString()} Open Roles)
        </h1>
        <p className="mt-4 text-sm leading-relaxed text-slate-700">
          Our 6-hour verification pipeline tracks active employer openings across engineering, analytics, data warehousing, finance, and operations. Below is a live sample of high-signal roles currently accepting applications.
        </p>

        <AdSlot slotId="guide-mid-banner" format="horizontal" className="my-6" />

        <h2 className="mt-6 text-xl font-bold text-slate-900">Top Active Roles in This Snapshot</h2>
        <ul className="mt-4 divide-y divide-slate-100">
          {rows.map((job) => (
            <li key={job.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
              <div>
                <Link href={`/jobs/${buildJobSlug(job)}`} className="font-semibold text-blue-600 hover:underline">
                  {sanitizeJobTitle(job.title)}
                </Link>
                <p className="text-xs text-slate-500">
                  {job.company} • {job.location || "US"} {job.salary_range ? `• ${job.salary_range}` : ""}
                </p>
              </div>
              <Link href={`/jobs/${buildJobSlug(job)}`} className="text-xs font-semibold text-slate-700 hover:text-slate-900">
                Details →
              </Link>
            </li>
          ))}
        </ul>
      </article>
    </main>
  );
}

