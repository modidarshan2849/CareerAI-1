import Link from "next/link";
import { Nav } from "@/components/Nav";

export const metadata = {
  title: "Career & ATS Engineering Guides | CareerAI",
  description: "Actionable guides on ATS resume optimization, Snowflake & SQL analytics interviews, and direct employer job search strategies.",
};

const GUIDES = [
  {
    slug: "ats-resume-optimization-2026",
    category: "ATS Strategy",
    readTime: "6 min read",
    title: "How Modern ATS Parsers Score Data & Analytics Resumes in 2026",
    summary: "Learn why single-column layouts, exact SQL/warehouse keyword alignment, and quantified business impact outperform decorative templates on Greenhouse, Workday, and Ashby.",
    takeaways: [
      "Mirror exact requisition terminology (e.g., Snowflake, dbt, Power BI, semantic layer) in your top summary and core experience bullets.",
      "Avoid multi-column tables, text boxes, and header-embedded contact details that scramble Workday and Taleo text extraction.",
      "Pair technical stack keywords with measurable revenue, latency, or cost-reduction outcomes.",
    ],
  },
  {
    slug: "snowflake-sql-interview-playbook",
    category: "Technical Prep",
    readTime: "8 min read",
    title: "Senior Data Analyst & Analytics Engineer SQL / Snowflake Interview Playbook",
    summary: "Master window functions, query pruning, clustering keys, and metric-layer modeling questions asked by enterprise analytics teams.",
    takeaways: [
      "Be ready to rewrite correlated subqueries into QUALIFY + ROW_NUMBER() window expressions cleanly.",
      "Explain micro-partition pruning, clustering keys, and warehouse auto-suspend sizing for cost control.",
      "Structure case questions around metric definitions, grain validation, and edge-case null handling before writing SQL.",
    ],
  },
  {
    slug: "direct-ats-job-search-workflow",
    category: "Job Search Ops",
    readTime: "5 min read",
    title: "Why Direct Employer ATS Applications Beat Aggregator Easy-Apply Loops",
    summary: "Applying directly on verified Greenhouse, Lever, Ashby, and Workday portals ensures your requisition is active and prevents stale-listing ghosting.",
    takeaways: [
      "Verify requisition freshness and sponsorship policies before tailoring your resume.",
      "Apply within the first 24–48 hours of posting while recruiter screening queues are still open.",
      "Track each submission by requisition ID and tailored resume version to measure callback conversion.",
    ],
  },
];

export default function CareerGuidesPage() {
  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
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
