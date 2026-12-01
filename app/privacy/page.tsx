import type { Metadata } from "next";
import Link from "next/link";
import { LegalFooter } from "@/components/LegalFooter";
import { absoluteUrl } from "@/lib/seo";

export const metadata: Metadata = {
  title: "Privacy Policy | CareerAI",
  description:
    "How CareerAI handles account data, job search preferences, analytics, cookies, and advertising/affiliate disclosures.",
  alternates: {
    canonical: absoluteUrl("/privacy"),
  },
};

export default function PrivacyPage() {
  return (
    <main className="max-w-3xl mx-auto px-6 py-12 space-y-6 text-slate-800">
      <div className="space-y-2">
        <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
          Legal &amp; Compliance
        </p>
        <h1 className="text-3xl font-bold tracking-tight text-slate-900">
          Privacy Policy
        </h1>
        <p className="text-sm text-slate-500">Last updated: November 23, 2026</p>
      </div>

      <section className="space-y-2 text-sm leading-6">
        <h2 className="text-lg font-semibold text-slate-900">1. Information We Collect</h2>
        <p>
          CareerAI stores job search preferences, saved/tracked roles, and profile context needed to
          deliver role matching and filtering. Public job postings displayed in the catalog are
          aggregated and verified from job sources.
        </p>
      </section>

      <section className="space-y-2 text-sm leading-6">
        <h2 className="text-lg font-semibold text-slate-900">2. Cookies, Analytics &amp; Ads</h2>
        <p>
          We use essential session storage and may use analytics or advertising/affiliate partners to
          measure performance and support free features. Where advertising or affiliate links are
          enabled, third-party ad networks may use cookies or similar technologies subject to their own
          privacy policies.
        </p>
      </section>

      <section className="space-y-2 text-sm leading-6">
        <h2 className="text-lg font-semibold text-slate-900">3. User Data Control</h2>
        <p>
          Authenticated user records are scoped to individual accounts. You may review or update
          your saved roles and preferences from your account workspace.
        </p>
      </section>

      <div className="pt-4 border-t border-slate-200 flex items-center gap-6 text-sm">
        <Link href="/" className="font-medium text-blue-600 hover:underline">
          Back to Home
        </Link>
        <Link href="/terms" className="font-medium text-slate-600 hover:underline">
          Terms &amp; Disclosures
        </Link>
      </div>
      <LegalFooter />
    </main>
  );
}
