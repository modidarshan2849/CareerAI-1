import { AI_GUIDE_TOPICS } from "@/lib/aiSeoGuides";
import type { Metadata } from "next";
import Link from "next/link";
import { Nav } from "@/components/Nav";
import { buildRouteMetadata, getSiteUrl } from "@/lib/seo";

export const metadata: Metadata = buildRouteMetadata({
  title: "Career & ATS Engineering Guides",
  description:
    "Actionable guides on ATS resume optimization, Snowflake & SQL analytics interviews, and direct employer job search strategies.",
  path: "/guides",
});

const GUIDES = [
  {
    slug: "ats-resume-optimization-2026",
    category: "ATS Strategy",
    readTime: "6 min read",
    datePublished: "2026-09-15",
    dateModified: "2026-12-10",
    title: "How Modern ATS Parsers Score Data & Analytics Resumes in 2026",
    summary:
      "Learn why single-column layouts, exact SQL/warehouse keyword alignment, and quantified business impact outperform decorative templates on Greenhouse, Workday, and Ashby.",
    takeaways: [
      "Mirror exact requisition terminology (e.g., Snowflake, dbt, Power BI, semantic layer) in your top summary and core experience bullets.",
      "Avoid multi-column tables, text boxes, and header-embedded contact details that scramble Workday and Taleo text extraction.",
      "Pair technical stack keywords with measurable revenue, latency, or cost-reduction outcomes.",
    ],
    relatedLinks: [
      { href: "/roles/data-analyst", label: "US Data Analyst Jobs" },
      { href: "/uk/roles/data-analyst", label: "UK Data Analyst Jobs" },
      { href: "/salaries/data-analyst", label: "2026 Data Analyst Salaries" },
    ],
  },
  {
    slug: "snowflake-sql-interview-playbook",
    category: "Technical Prep",
    readTime: "8 min read",
    datePublished: "2026-10-02",
    dateModified: "2026-12-10",
    title: "Senior Data Analyst & Analytics Engineer SQL / Snowflake Interview Playbook",
    summary:
      "Master window functions, query pruning, clustering keys, and metric-layer modeling questions asked by enterprise analytics teams.",
    takeaways: [
      "Be ready to rewrite correlated subqueries into QUALIFY + ROW_NUMBER() window expressions cleanly.",
      "Explain micro-partition pruning, clustering keys, and warehouse auto-suspend sizing for cost control.",
      "Structure case questions around metric definitions, grain validation, and edge-case null handling before writing SQL.",
    ],
    relatedLinks: [
      { href: "/skills/snowflake", label: "Snowflake Jobs" },
      { href: "/skills/sql", label: "SQL Jobs" },
      { href: "/roles/senior-data-analyst", label: "Senior Data Analyst Roles" },
    ],
  },
  {
    slug: "direct-ats-job-search-workflow",
    category: "Job Search Ops",
    readTime: "5 min read",
    datePublished: "2026-10-18",
    dateModified: "2026-12-10",
    title: "Why Direct Employer ATS Applications Beat Aggregator Easy-Apply Loops",
    summary:
      "Applying directly on verified Greenhouse, Lever, Ashby, and Workday portals ensures your requisition is active and prevents stale-listing ghosting.",
    takeaways: [
      "Verify requisition freshness and sponsorship policies before tailoring your resume.",
      "Apply within the first 24–48 hours of posting while recruiter screening queues are still open.",
      "Track each submission by requisition ID and tailored resume version to measure callback conversion.",
    ],
    relatedLinks: [
      { href: "/visa/h1b-sponsorship", label: "H1B Sponsorship Jobs" },
      { href: "/locations/remote", label: "Remote US Roles" },
      { href: "/uk", label: "Verified UK Jobs" },
    ],
  },
];

export default function CareerGuidesPage() {
  const siteUrl = getSiteUrl();
  const guidesJsonLd = {
    "@context": "https://schema.org",
    "@type": "ItemList",
    name: "CareerAI Engineering & Analytics Guides",
    url: `${siteUrl}/guides`,
    numberOfItems: GUIDES.length,
    itemListElement: GUIDES.map((g, index) => ({
      "@type": "ListItem",
      position: index + 1,
      item: {
        "@type": "Article",
        headline: g.title,
        description: g.summary,
        url: `${siteUrl}/guides#${g.slug}`,
        datePublished: g.datePublished,
        dateModified: g.dateModified,
        author: {
          "@type": "Person",
          name: "Darshan Modi",
          jobTitle: "Senior Data Analyst II",
        },
        publisher: {
          "@type": "Organization",
          name: "CareerAI",
          url: siteUrl,
        },
      },
    })),
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(guidesJsonLd) }}
      />
      <Nav active="/guides" />
      <main className="mx-auto max-w-5xl px-6 py-10 space-y-8">
        <header className="space-y-2">
          <p className="font-mono text-xs font-bold uppercase tracking-wider text-indigo-600">
            Editorial Playbooks &amp; Career Research
          </p>
          <h1 className="text-3xl font-extrabold tracking-tight text-slate-950">
            CareerAI Engineering &amp; Analytics Guides
          </h1>
          <p className="text-sm text-slate-600 max-w-2xl">
            Written by practicing analytics leaders to help data, BI, and software professionals pass ATS screening and technical interviews.
          </p>
        </header>

        <section className="rounded-2xl border border-indigo-200 bg-white p-6 shadow-xs space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="font-mono text-xs font-bold uppercase tracking-wider text-indigo-600">
                Live Data Reports
              </p>
              <h2 className="text-xl font-extrabold text-slate-900">
                2026 AI-Compiled Salary &amp; Direct-ATS Hiring Reports
              </h2>
            </div>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {AI_GUIDE_TOPICS.map((topic) => (
              <Link
                key={topic.slug}
                href={`/guides/${topic.slug}`}
                className="rounded-xl border border-slate-200 bg-slate-50 p-4 hover:border-indigo-400 hover:bg-indigo-50/40 transition block"
              >
                <div className="text-[11px] font-bold uppercase tracking-wide text-indigo-600">
                  {topic.region} Market Report
                </div>
                <div className="mt-1 text-sm font-bold text-slate-900">{topic.title}</div>
                <div className="mt-2 text-xs font-semibold text-indigo-700">Read Report &amp; Sample Roles &rarr;</div>
              </Link>
            ))}
          </div>
        </section>

        <div className="space-y-6">
          {GUIDES.map((g) => (
            <article key={g.slug} id={g.slug} className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs space-y-3">
              <div className="flex items-center gap-3 text-xs font-semibold">
                <span className="rounded-md bg-indigo-50 px-2.5 py-1 text-indigo-700">{g.category}</span>
                <span className="text-slate-400">{g.readTime}</span>
                <span className="text-slate-400">· By Darshan Modi, Senior Data Analyst II</span>
              </div>
              <h2 className="text-xl font-bold text-slate-900">{g.title}</h2>
              <p className="text-sm leading-relaxed text-slate-600">{g.summary}</p>
              <ul className="list-disc pl-5 space-y-1.5 text-sm text-slate-700 pt-1">
                {g.takeaways.map((t, idx) => (
                  <li key={idx}>{t}</li>
                ))}
              </ul>
              <div className="flex flex-wrap gap-2 pt-2">
                {g.relatedLinks.map((link) => (
                  <Link
                    key={link.href}
                    href={link.href}
                    className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1 text-xs font-semibold text-indigo-700 hover:border-indigo-300 hover:bg-indigo-50"
                  >
                    {link.label} &rarr;
                  </Link>
                ))}
              </div>
            </article>
          ))}
        </div>

        <div className="rounded-2xl bg-slate-900 p-6 text-white flex flex-wrap items-center justify-between gap-4">
          <div>
            <h3 className="text-base font-bold">Ready to apply these strategies to live roles?</h3>
            <p className="text-xs text-slate-300 mt-1">Browse thousands of verified, direct-employer ATS openings updated every 10 minutes.</p>
          </div>
          <Link href="/dashboard" className="rounded-xl bg-indigo-600 px-5 py-2.5 text-xs font-bold text-white hover:bg-indigo-500">
            Explore Verified Jobs →
          </Link>
        </div>
      </main>
    </div>
  );
}
