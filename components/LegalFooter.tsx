import React from "react";
import Link from "next/link";

export function LegalFooter() {
  return (
    <footer className="w-full border-t border-slate-800 bg-slate-950 text-slate-300">
      <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8 space-y-10">
        <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
          <div className="lg:col-span-5 space-y-3">
            <div className="flex items-center gap-2.5">
              <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-indigo-600 text-xs font-extrabold text-white">
                CA
              </span>
              <span className="text-base font-bold tracking-tight text-white">CareerAI</span>
              <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-[10px] font-semibold text-emerald-300">
                Verified ATS Intelligence
              </span>
            </div>
            <p className="text-sm font-semibold text-white">
              Skip the Job Board Noise. Apply Directly to Verified Open Roles.
            </p>
            <p className="text-xs leading-relaxed text-slate-400 max-w-md">
              Real-time job discovery, profile-fit scoring, and ATS resume tailoring powered by direct employer career feeds—eliminating expired reposts and aggregator clutter.
            </p>
          </div>

          <div className="lg:col-span-4 space-y-2.5">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
              Verified Hubs
            </h3>
            <ul className="grid grid-cols-2 gap-x-4 gap-y-2 text-xs">
              <li><Link href="/" className="text-slate-300 hover:text-white transition">Home</Link></li>
              <li><Link href="/search" className="text-slate-300 hover:text-white transition">Public Job Search</Link></li>
              <li><Link href="/roles/data-analyst" className="text-slate-300 hover:text-white transition">Data Analyst Roles</Link></li>
              <li><Link href="/locations/remote" className="text-slate-300 hover:text-white transition">Remote US Roles</Link></li>
              <li><Link href="/locations/virginia" className="text-slate-300 hover:text-white transition">Virginia &amp; DMV Jobs</Link></li>
              <li><Link href="/visa/h1b-sponsorship" className="text-slate-300 hover:text-white transition">Visa &amp; Sponsorship Guide</Link></li>
            </ul>
          </div>

          <div className="lg:col-span-3 space-y-2.5">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
              Platform &amp; Legal
            </h3>
            <ul className="space-y-2 text-xs">
              <li><Link href="/pricing" className="text-slate-300 hover:text-white transition">Pro Plans &amp; Pricing</Link></li>
              <li><Link href="/about" className="text-slate-300 hover:text-white transition">About CareerAI</Link></li>
              <li><Link href="/privacy" className="text-slate-300 hover:text-white transition">Privacy Policy</Link></li>
              <li><Link href="/terms" className="text-slate-300 hover:text-white transition">Terms &amp; Disclosures</Link></li>
              <li><Link href="/llms.txt" className="font-mono text-indigo-300 hover:text-indigo-200 transition">AI Crawler Index (llms.txt)</Link></li>
            </ul>
          </div>
        </div>

        <div className="rounded-xl border border-slate-800/80 bg-slate-900/50 p-4 text-[11px] leading-relaxed text-slate-400">
          <span className="font-semibold text-slate-200">Disclaimer:</span> CareerAI independently verifies public employer ATS openings and provides AI-assisted fit scoring and resume alignment. Compensation ranges, visa policies, and requisition availability are subject to change by the hiring organization without notice. CareerAI is not affiliated with listed employers and does not guarantee interviews or hiring outcomes.
        </div>
      </div>
    </footer>
  );
}
