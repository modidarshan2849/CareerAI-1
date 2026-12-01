import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Contact Us | Support & Employer Verification",
  description: "Reach our support and data verification team for billing assistance, employer listing updates, or partnership inquiries."
};

export default function ContactPage() {
  return (
    <main className="mx-auto max-w-3xl px-4 py-12">
      <h1 className="text-3xl font-bold text-slate-900">Contact & Support</h1>
      <p className="mt-3 text-base text-slate-600">
        Have a question about your 14-day free trial, billing, or a verified employer listing? Reach out to our team below.
      </p>

      <div className="mt-8 space-y-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm text-sm text-slate-700">
        <div>
          <p className="font-bold text-slate-900">Subscriber & Billing Support</p>
          <p className="mt-1">Email: <a href="mailto:support@careerai.app" className="text-blue-600 underline">support@careerai.app</a></p>
          <p className="text-xs text-slate-500">Typical response time: under 1 business day.</p>
        </div>

        <div className="border-t border-slate-100 pt-4">
          <p className="font-bold text-slate-900">Employer Listing & Data Corrections</p>
          <p className="mt-1">Email: <a href="mailto:jobs@careerai.app" className="text-blue-600 underline">jobs@careerai.app</a></p>
          <p className="text-xs text-slate-500">Include the job URL slug to request immediate updates or removal.</p>
        </div>
      </div>
    </main>
  );
}

