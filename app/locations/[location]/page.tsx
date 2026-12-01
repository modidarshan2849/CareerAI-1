import type { Metadata } from "next";
import Link from "next/link";
import { createClient } from "@supabase/supabase-js";
import { buildJobSlug, sanitizeJobTitle } from "@/lib/jobSlug";
import { AdSlot } from "@/components/AdSlot";

export const dynamic = "force-dynamic";

function formatLocationLabel(slug: string): string {
  return decodeURIComponent(slug)
    .replace(/[-_]+/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export async function generateMetadata({
  params
}: {
  params: Promise<{ location: string }>;
}): Promise<Metadata> {
  const { location } = await params;
  const label = formatLocationLabel(location);
  return {
    title: `Verified Jobs in ${label}`,
    description: `Explore active verified job openings in ${label} with compensation details, work mode, and visa sponsorship signals.`, alternates: { canonical: `${(process.env.NEXT_PUBLIC_SITE_URL || "https://careerai.careerai-intel.workers.dev").replace(/\/$/, "")}/locations/${location}` }
  };
}

export default async function LocationHubPage({
  params
}: {
  params: Promise<{ location: string }>;
}) {
  const { location } = await params;
  const label = formatLocationLabel(location);
  const term = label.replace(/Washington Dc/i, "Washington").trim() || "Remote";

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
  const supabase = createClient(supabaseUrl, supabaseAnonKey);

  const { data: jobs } = await supabase
    .from("verified_jobs")
    .select("id, title, company, location, salary_range, work_mode, sponsorship_status, is_active")
    .neq("is_active", false)
    .ilike("location", `%${term}%`)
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
          Jobs in {label}
        </h1>
        <p className="mt-2 text-sm text-slate-600">
          Showing {list.length} active verified roles matching &ldquo;{label}&rdquo;.
        </p>
      </header>

      <AdSlot slotId="location-hub-top" format="horizontal" className="my-6" />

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
                {job.company} • {job.location || label}
              </p>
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

