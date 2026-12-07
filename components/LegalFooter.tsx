import React from "react";

export function LegalFooter() {
  return (
    <footer className="mt-16 border-t border-slate-800 bg-slate-950 text-slate-300">
      <div className="mx-auto max-w-6xl px-6 py-12">
        <div className="grid grid-cols-1 gap-8 md:grid-cols-4">
          <div className="space-y-3">
            <div className="flex items-center gap-2">
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-600 text-sm font-bold text-white">
                CA
              </span>
              <span className="text-base font-bold text-white">CareerAI</span>
            </div>
            <p className="text-xs leading-relaxed text-slate-400">
              Verified ATS Intelligence · Direct employer openings, salary benchmarks, visa signals, and skills—continuously verified with zero aggregator clutter.
            </p>
          </div>

          <div>
            <h3 className="mb-3 text-xs font-bold uppercase tracking-wider text-slate-200">
              Industries
            </h3>
            <ul className="space-y-2 text-xs text-slate-400">
              <li><a href="/industries" className="hover:text-white">All Industries</a></li>
              <li><a href="/industries/it" className="hover:text-white">IT, Data &amp; AI</a></li>
              <li><a href="/industries/healthcare" className="hover:text-white">Healthcare &amp; Nursing</a></li>
              <li><a href="/industries/finance" className="hover:text-white">Finance &amp; Banking</a></li>
              <li><a href="/industries/engineering" className="hover:text-white">Engineering &amp; Construction</a></li>
              <li><a href="/industries/retail" className="hover:text-white">Retail &amp; Hospitality</a></li>
              <li><a href="/industries/logistics" className="hover:text-white">Supply Chain &amp; Logistics</a></li>
              <li><a href="/industries/sales_marketing" className="hover:text-white">Sales &amp; Marketing</a></li>
              <li><a href="/industries/education_legal" className="hover:text-white">Education, Legal &amp; HR</a></li>
            </ul>
          </div>

          <div>
            <h3 className="mb-3 text-xs font-bold uppercase tracking-wider text-slate-200">
              Verified Hubs
            </h3>
            <ul className="space-y-2 text-xs text-slate-400">
              <li><a href="/" className="hover:text-white">Home</a></li>
              <li><a href="/search" className="hover:text-white">Public Job Search</a></li>
              <li><a href="/roles/data-analyst" className="hover:text-white">Data Analyst Roles</a></li>
              <li><a href="/locations/remote" className="hover:text-white">Remote US Roles</a></li>
              <li><a href="/locations/virginia" className="hover:text-white">Virginia &amp; DMV Jobs</a></li>
              <li><a href="/visa/h1b" className="hover:text-white">Visa &amp; Sponsorship Guide</a></li>
            </ul>
          </div>

          <div>
            <h3 className="mb-3 text-xs font-bold uppercase tracking-wider text-slate-200">
              Platform &amp; Legal
            </h3>
            <ul className="space-y-2 text-xs text-slate-400">
              <li><a href="/pricing" className="hover:text-white">Pro Plans &amp; Pricing</a></li>
              <li><a href="/about" className="hover:text-white">About CareerAI</a></li>
              <li><a href="/privacy" className="hover:text-white">Privacy Policy</a></li>
              <li><a href="/terms" className="hover:text-white">Terms &amp; Disclosures</a></li>
              <li><a href="/llms.txt" className="hover:text-white">AI Crawler Index (llms.txt)</a></li>
            </ul>
          </div>
        </div>

        <div className="mt-10 border-t border-slate-800/80 pt-6 text-[11px] leading-relaxed text-slate-500">
          Disclaimer: CareerAI independently verifies public employer ATS openings and provides AI-assisted fit scoring and resume alignment. Compensation ranges, visa policies, and requisition availability are subject to change by the hiring organization without notice. CareerAI is not affiliated with listed employers and does not guarantee interviews or hiring outcomes.
        </div>
      </div>
    </footer>
  );
}

export default LegalFooter;
