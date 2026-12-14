import type { Metadata } from "next";
import Link from "next/link";
import { createClient } from "@supabase/supabase-js";
import { AdSlot } from "@/components/AdSlot";
import { HubJobList } from "@/components/HubJobList";
import { AI_GUIDE_TOPICS, readCachedAiGuide } from "@/lib/aiSeoGuides";
import { absoluteUrl, cleanPageTitle } from "@/lib/seo";
import { formatSalaryDisplay, normalizeLocationDisplay } from "@/lib/displayFormat";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const topic = AI_GUIDE_TOPICS.find((t) => t.slug === slug);
  const cached = await readCachedAiGuide(slug);
  const readable = cached?.title || topic?.title || decodeURIComponent(slug).replace(/[-_]+/g, " ");
  const title = cleanPageTitle(readable);
  const description =
    cached?.executiveSummary ||
    `Data-backed hiring, salary, and sponsorship benchmark compiled from verified active employer ATS listings.`;
  const canonical = absoluteUrl(`/guides/${slug}`);

  return {
    title,
    description,
    alternates: { canonical },
    openGraph: {
      title: `${title} | CareerAI`,
      description,
      url: canonical,
      siteName: "CareerAI",
      type: "article",
    },
  };
}

export default async function GuideReportPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const topic = AI_GUIDE_TOPICS.find((t) => t.slug === slug);
  const cached = await readCachedAiGuide(slug);

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
  const supabase = createClient(supabaseUrl, supabaseAnonKey);

  let jobQuery = supabase
    .from("verified_jobs")
    .select("id, title, company, location, salary_range, work_mode, job_type, sponsorship_status")
    .neq("is_active", false)
    .order("last_verified_at", { ascending: false })
    .limit(35);

  if (topic?.roleFilter) {
    jobQuery = jobQuery.ilike("title", `%${topic.roleFilter}%`);
  }
  if (topic?.region === "US") {
    jobQuery = jobQuery.eq("country_code", "US");
  } else if (topic?.region === "UK") {
    jobQuery = jobQuery.eq("country_code", "GB");
  }

  const [{ count: activeCount }, { data: featured }] = await Promise.all([
    supabase.from("verified_jobs").select("id", { count: "exact", head: true }).neq("is_active", false),
    jobQuery,
  ]);

  const rows = (featured || []).map((job) => ({
    ...job,
    location: normalizeLocationDisplay(job.location),
    salary_range: formatSalaryDisplay(job.salary_range, {
      employmentType: job.job_type,
      currency: topic?.region === "UK" ? "GBP" : "USD",
    }),
  }));

  const reportTitle =
    cached?.title ||
    topic?.title ||
    `Active Hiring & Compensation Benchmark (${(activeCount || 11752).toLocaleString()} Open Roles)`;

  const faqs = cached?.faqs || [
    {
      question: `How often is this ${topic?.roleFilter || "hiring"} report updated?`,
      answer: `CareerAI refreshes verified direct-ATS openings continuously and updates market benchmarks daily.`,
    },
    {
      question: `How can I view all matching roles beyond the 10-role preview?`,
      answer: `Create a free CareerAI account to unlock the complete catalog of verified US and UK roles with salary and sponsorship filters.`,
    },
  ];

  const faqJsonLd = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: faqs.map((f) => ({
      "@type": "Question",
      name: f.question,
      acceptedAnswer: {
        "@type": "Answer",
        text: f.answer,
      },
    })),
  };

  return (
    <main className="mx-auto max-w-5xl px-4 py-10 space-y-6">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(faqJsonLd) }} />

      <nav className="text-sm text-slate-500">
        <Link href="/" className="hover:text-slate-900">Home</Link>
        <span className="mx-2">/</span>
        <Link href="/guides" className="hover:text-slate-900">Guides</Link>
        <span className="mx-2">/</span>
        <span className="text-slate-800">{slug}</span>
      </nav>

      <article className="rounded-2xl border border-slate-200 bg-white p-6 sm:p-8 shadow-sm space-y-6">
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2 text-xs font-semibold">
            <span className="rounded-full bg-indigo-50 px-3 py-1 text-indigo-700">
              AI Verified Market Research
            </span>
            <span className="text-slate-500">
              Catalog: {(activeCount || 11752).toLocaleString()} Active Direct-ATS Roles
            </span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 leading-tight">
            {reportTitle}
          </h1>
          <p className="text-sm sm:text-base leading-relaxed text-slate-700">
            {cached?.executiveSummary ||
              "Our verification pipeline tracks active employer openings across analytics, product, project management, and engineering directly from company career portals."}
          </p>
        </div>

        {cached?.stats && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 text-xs">
            <div className="rounded-xl bg-slate-50 p-3.5 border border-slate-200">
              <div className="text-slate-500 font-medium">Sampled Active Roles</div>
              <div className="mt-1 text-lg font-extrabold text-slate-900">{cached.stats.matchingRoles} Verified</div>
            </div>
            <div className="rounded-xl bg-slate-50 p-3.5 border border-slate-200">
              <div className="text-slate-500 font-medium">Remote Availability</div>
              <div className="mt-1 text-lg font-extrabold text-slate-900">{cached.stats.remotePct}% Remote</div>
            </div>
            <div className="rounded-xl bg-slate-50 p-3.5 border border-slate-200">
              <div className="text-slate-500 font-medium">Top Hiring Employers</div>
              <div className="mt-1 font-semibold text-slate-800 truncate">
                {cached.stats.topEmployers.slice(0, 3).join(", ") || "Direct ATS Employers"}
              </div>
            </div>
          </div>
        )}

        {cached?.keyTakeaways && cached.keyTakeaways.length > 0 && (
          <div className="rounded-xl border border-indigo-100 bg-indigo-50/50 p-5 space-y-2">
            <h2 className="text-sm font-extrabold uppercase tracking-wider text-indigo-900">
              Key Hiring Takeaways
            </h2>
            <ul className="list-disc pl-5 space-y-1.5 text-sm text-slate-800">
              {cached.keyTakeaways.map((item, i) => (
                <li key={i}>{item}</li>
              ))}
            </ul>
          </div>
        )}

        {cached?.sections &&
          cached.sections.map((sec, idx) => (
            <section key={idx} className="space-y-2">
              <h2 className="text-lg font-bold text-slate-900">{sec.heading}</h2>
              <p className="text-sm leading-relaxed text-slate-700">{sec.body}</p>
            </section>
          ))}

        {topic && (
          <div className="flex flex-wrap gap-2.5 pt-1 text-xs">
            <Link
              href={topic.hubHref}
              className="rounded-lg bg-slate-900 px-3.5 py-2 font-bold text-white hover:bg-indigo-600"
            >
              Browse {topic.hubLabel} &rarr;
            </Link>
            <Link
              href={topic.salaryHref}
              className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 font-bold text-slate-800 hover:bg-slate-50"
            >
              View {topic.salaryLabel} &rarr;
            </Link>
          </div>
        )}

        <AdSlot slotId="guide-mid-banner" format="horizontal" />

        <div className="space-y-3">
          <h2 className="text-xl font-bold text-slate-900">Verified Sample Openings in This Report</h2>
          <HubJobList jobs={rows} />
        </div>

        <section className="border-t border-slate-200 pt-6 space-y-4">
          <h2 className="text-lg font-bold text-slate-900">Frequently Asked Questions</h2>
          <div className="space-y-3">
            {faqs.map((faq, idx) => (
              <div key={idx} className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                <h3 className="text-sm font-bold text-slate-900">{faq.question}</h3>
                <p className="mt-1 text-xs sm:text-sm text-slate-600 leading-relaxed">{faq.answer}</p>
              </div>
            ))}
          </div>
        </section>
      </article>
    </main>
  );
}
