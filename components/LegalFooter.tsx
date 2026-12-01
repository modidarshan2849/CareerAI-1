import React from "react";
import Link from "next/link";

export function LegalFooter() {
  return (
    <footer className="mt-10 rounded-2xl border border-slate-800 bg-gradient-to-br from-slate-950 via-slate-900 to-indigo-950 text-slate-300 shadow-lg overflow-hidden">
      <div className="px-6 py-8 grid grid-cols-1 md:grid-cols-4 gap-8 text-xs">
        <div className="md:col-span-2 space-y-2.5">
          <div className="flex items-center gap-2">
            <span className="inline-flex h-2.5 w-2.5 rounded-full bg-emerald-400" />
            <span className="text-base font-extrabold tracking-tight text-white">CareerAI</span>
            <span className="rounded-md bg-indigo-500/20 px-2 py-0.5 text-[11px] font-semibold text-indigo-300 ring-1 ring-indigo-400/30">
              Verified ATS Intelligence
            </span>
          </div>
          <p className="text-sm font-semibold text-indigo-200">
            Skip the Job Board Noise. Apply Directly to Verified Open Roles.
          </p>
          <p className="text-slate-400 leading-relaxed">
            Real-time job discovery, profile-fit scoring, and ATS resume tailoring powered by direct employer career feeds—eliminating expired reposts and aggregator clutter.
          </p>
        </div>

        <div className="space-y-2">
          <div className="font-bold uppercase tracking-wider text-indigo-300">Verified Hubs</div>
          <div className="flex flex-col space-y-1.5">
            <Link href="/" className="hover:text-white transition">Home</Link>
            <Link href="/search" className="hover:text-white transition">Public Job Search</Link>
            <Link href="/roles/data-analyst" className="hover:text-white transition">Data Analyst Roles</Link>
            <Link href="/locations/remote" className="hover:text-white transition">Remote US Roles</Link>
            <Link href="/locations/virginia" className="hover:text-white transition">Virginia &amp; DMV Jobs</Link>
            <Link href="/visa/green-card" className="hover:text-white transition">Visa &amp; Sponsorship Guide</Link>
          </div>
        </div>

        <div className="space-y-2">
          <div className="font-bold uppercase tracking-wider text-indigo-300">Platform &amp; Legal</div>
          <div className="flex flex-col space-y-1.5">
            <Link href="/pricing" className="hover:text-white transition">Pro Plans &amp; Pricing</Link>
            <Link href="/about" className="hover:text-white transition">About CareerAI</Link>
            <Link href="/privacy" className="hover:text-white transition">Privacy Policy</Link>
            <Link href="/terms" className="hover:text-white transition">Terms &amp; Disclosures</Link>
            <a href="/llms.txt" className="hover:text-white transition">llms.txt (AI Index)</a>
          </div>
        </div>
      </div>

      <div className="border-t border-slate-800/90 bg-slate-950/70 px-6 py-3.5 text-[11px] text-slate-400 leading-relaxed">
        <strong className="text-slate-300">Disclaimer:</strong> CareerAI independently verifies public employer ATS openings and provides AI-assisted fit scoring and resume alignment. Compensation ranges, visa policies, and requisition availability are subject to change by the hiring organization without notice. CareerAI is not affiliated with listed employers and does not guarantee interviews or hiring outcomes.
      </div>
    </footer>
  );
}