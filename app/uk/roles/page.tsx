import type { Metadata } from "next";
import Link from "next/link";
import { CANONICAL_CATEGORIES, CANONICAL_ROLES } from "@/lib/canonicalTaxonomy";

export const metadata: Metadata = {
  title: "All UK Verified Job Roles & Categories | CareerAI",
  description: "Browse one canonical page per role family and category across verified UK ATS openings, including tech, data, healthcare, retail, and finance.",
};

export default function UkRolesIndexPage() {
  return (
    <main className="mx-auto max-w-6xl px-4 py-10 space-y-8">
      <header className="space-y-2">
        <h1 className="text-3xl font-extrabold text-slate-900">UK Job Roles &amp; Categories</h1>
        <p className="text-sm text-slate-600">
          One canonical page per role family across all verified UK openings — including healthcare, retail, engineering, data, and finance.
        </p>
      </header>
      <div className="space-y-8">
        {CANONICAL_CATEGORIES.map((cat) => {
          const roles = CANONICAL_ROLES.filter((r) => r.category === cat);
          if (roles.length === 0) return null;
          return (
            <section key={cat} className="space-y-3">
              <h2 className="text-lg font-bold text-slate-800">{cat}</h2>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {roles.map((r) => (
                  <Link
                    key={r.slug}
                    href={`/uk/roles/${r.slug}`}
                    className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm font-semibold text-slate-800 shadow-xs transition hover:border-emerald-400 hover:text-emerald-700"
                  >
                    {r.label} (UK) &rarr;
                  </Link>
                ))}
              </div>
            </section>
          );
        })}
      </div>
    </main>
  );
}
