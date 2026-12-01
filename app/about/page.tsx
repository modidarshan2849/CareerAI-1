import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "About Our Verified Job Verification Methodology",
  description:
    "Learn how we verify direct employer ATS listings, filter out ghost jobs, surface salary & visa transparency, and pair roles with free-first skill courses."
};

export default function AboutPage() {
  return (
    <main className="mx-auto max-w-3xl px-4 py-12">
      <h1 className="text-3xl font-bold text-slate-900">About Our Verified Job Engine</h1>
      <p className="mt-4 text-base leading-relaxed text-slate-700">
        Job seekers lose dozens of hours every week applying to expired &ldquo;ghost jobs,&rdquo; duplicate recruiter reposts, and roles with hidden eligibility restrictions. Our platform indexes verified employer Applicant Tracking System (ATS) listings directly and re-checks listing availability every 6 hours.
      </p>

      <h2 className="mt-8 text-xl font-bold text-slate-900">How Every Role Is Verified</h2>
      <ul className="mt-3 list-disc space-y-2 pl-5 text-sm leading-relaxed text-slate-700">
        <li><strong>Direct ATS Verification:</strong> Listings link straight to verified employer career portals rather than unverified third-party aggregators.</li>
        <li><strong>Automated Expiry Archiving:</strong> Closed positions are automatically flagged as archived so you never waste time applying to filled reqs.</li>
        <li><strong>Compensation & Visa Transparency:</strong> Salary bands, remote/hybrid work modes, and Green Card / citizenship / security clearance signals are normalized for rapid filtering.</li>
        <li><strong>Free-First Skill Roadmaps:</strong> Every role highlights official documentation and 100% free learning sandboxes ahead of optional partner certificates.</li>
      </ul>

      <div className="mt-8 flex gap-4">
        <Link href="/search" className="rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white">
          Explore Verified Roles
        </Link>
        <Link href="/contact" className="rounded-xl border border-slate-300 px-5 py-2.5 text-sm font-semibold text-slate-700">
          Contact Editorial & Support
        </Link>
      </div>
    </main>
  );
}

