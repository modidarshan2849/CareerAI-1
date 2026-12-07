import Link from "next/link";
import { createClient } from "@supabase/supabase-js";
import { INDUSTRY_OPTIONS, classifyJobIndustry, normalizeIndustryId } from "@/lib/industryTaxonomy";

export const dynamic = "force-dynamic";

export default async function IndustryDetailPage({
  params,
}: {
  params: Promise<{ industry: string }>;
}) {
  const { industry } = await params;
  const normalized = normalizeIndustryId(industry);
  const meta =
    INDUSTRY_OPTIONS.find((o) => String(o.id).toLowerCase() === String(industry || "").toLowerCase() || o.id === normalized) ||
    INDUSTRY_OPTIONS[0];

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL || "";
  const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "";

  let jobs: any[] = [];
  if (supabaseUrl && supabaseKey) {
    try {
      const sb = createClient(supabaseUrl, supabaseKey, { auth: { persistSession: false } });
      const { data } = await sb
        .from("verified_jobs")
        .select("id, title, company, location, work_mode, salary_range, country_code, url")
        .eq("is_active", true)
        .order("first_seen_at", { ascending: false, nullsFirst: false })
        .limit(400);
      jobs = (data || []).filter((r: any) => {
        if (meta.id === "ALL") return true;
        return classifyJobIndustry(r) === meta.id;
      });
    } catch {}
  }

  return (
    <div className="min-h-screen bg-[#070B14] text-slate-100 px-6 py-14">
      <div className="mx-auto max-w-6xl">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 pb-6">
          <div>
            <Link href="/industries" className="font-mono text-xs text-indigo-300 hover:underline">← All Industries</Link>
            <h1 className="mt-2 text-3xl font-bold text-white">{meta.label}</h1>
            <p className="mt-1 text-xs text-slate-400">{jobs.length} active roles matched in current feed window</p>
          </div>
          <Link href="/dashboard" className="rounded-xl bg-emerald-400 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-300">
            Filter in Split-Pane Hub →
          </Link>
        </div>

        <div className="mt-8 grid grid-cols-1 gap-4 md:grid-cols-2">
          {jobs.slice(0, 60).map((job: any) => (
            <div key={job.id} className="rounded-2xl border border-white/10 bg-white/[0.04] p-5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-indigo-200">{job.company}</span>
                <span className="font-mono text-[11px] text-emerald-300">{job.country_code || "US"}</span>
              </div>
              <h2 className="mt-2 text-base font-bold text-white">{job.title}</h2>
              <p className="mt-1 text-xs text-slate-400">{job.location} {job.work_mode ? `• ${job.work_mode}` : ""}</p>
              <div className="mt-3 flex items-center justify-between border-t border-white/10 pt-3 text-xs font-mono">
                <span className="text-emerald-300">{job.salary_range || "Direct ATS Role"}</span>
                {job.url ? (
                  <a href={job.url} target="_blank" rel="noopener noreferrer" className="text-indigo-300 hover:underline">
                    Apply →
                  </a>
                ) : null}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
