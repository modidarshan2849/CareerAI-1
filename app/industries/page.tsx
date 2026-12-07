import Link from "next/link";
import { INDUSTRY_OPTIONS } from "@/lib/industryTaxonomy";

export const dynamic = "force-dynamic";

export default function IndustriesIndexPage() {
  const sectors = INDUSTRY_OPTIONS.filter((o) => o.id !== "ALL");
  return (
    <div className="min-h-screen bg-[#070B14] text-slate-100 px-6 py-14">
      <div className="mx-auto max-w-6xl">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 pb-6">
          <div>
            <p className="font-mono text-xs uppercase tracking-wider text-emerald-300">CareerAI Industry Directory</p>
            <h1 className="mt-1 text-3xl font-bold text-white">Browse Verified Roles by Industry</h1>
          </div>
          <Link href="/dashboard" className="rounded-xl bg-emerald-400 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-300">
            Open Full Dashboard →
          </Link>
        </div>
        <div className="mt-8 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {sectors.map((sec) => (
            <Link
              key={sec.id}
              href={`/industries/${String(sec.id).toLowerCase()}`}
              className="rounded-2xl border border-white/10 bg-white/[0.04] p-5 transition hover:border-indigo-400/50 hover:bg-white/[0.08]"
            >
              <div className="font-mono text-xs text-indigo-300">{sec.shortLabel}</div>
              <div className="mt-2 text-base font-bold text-white">{sec.label}</div>
              <div className="mt-3 text-xs text-emerald-300">View active openings →</div>
            </Link>
          ))}
        </div>
      </div>
    </div>
  );
}
