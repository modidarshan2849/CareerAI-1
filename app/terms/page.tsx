import type { Metadata } from "next";
import Link from "next/link";
import { LegalFooter } from "@/components/LegalFooter";
import { absoluteUrl } from "@/lib/seo";

export const metadata: Metadata = {
  title: "Terms of Use & Disclosures | CareerAI",
  description:
    "Terms of service, job listing accuracy disclaimers, AI recommendation notes, and affiliate/advertising disclosures for CareerAI.",
  alternates: {
    canonical: absoluteUrl("/terms"),
  },
};

export default function TermsPage() {
  return (
    <main className="max-w-3xl mx-auto px-6 py-12 space-y-6 text-slate-800">
      <div className="space-y-2">
        <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
          Legal &amp; Compliance
        </p>
        <h1 className="text-3xl font-bold tracking-tight text-slate-900">
          Terms of Use &amp; Disclosures
        </h1>
        <p className="text-sm text-slate-500">Last updated: November 23, 2026</p>
      </div>

      <section className="space-y-2 text-sm leading-6">
        <h2 className="text-lg font-semibold text-slate-900">1. Job Listings &amp; Compensation</h2>
        <p>
          Job availability, work authorization requirements, and compensation figures are collected and
          normalized from external sources and may change or close without notice. Always confirm
          final details directly on the employer&apos;s official application page.
        </p>
      </section>

      <section className="space-y-2 text-sm leading-6">
        <h2 className="text-lg font-semibold text-slate-900">2. AI Fit &amp; Learning Suggestions</h2>
        <p>
          Match scores, skill-gap summaries, and free-first course recommendations are provided as
          informational aids and do not guarantee employment or admission.
        </p>
      </section>

      <section className="space-y-2 text-sm leading-6">
        <h2 className="text-lg font-semibold text-slate-900">3. Affiliate &amp; Advertising Disclosure</h2>
        <p>
          CareerAI prioritizes free learning resources first and may include clearly labeled
          partner/affiliate course links or display advertisements. If you click a partner link or
          ad, CareerAI may earn a commission or impression/click revenue at no extra cost to you.
        </p>
      </section>

      <div className="pt-4 border-t border-slate-200 flex items-center gap-6 text-sm">
        <Link href="/" className="font-medium text-blue-600 hover:underline">
          Back to Home
        </Link>
        <Link href="/privacy" className="font-medium text-slate-600 hover:underline">
          Privacy Policy
        </Link>
      </div>
      <LegalFooter />
    </main>
  );
}
