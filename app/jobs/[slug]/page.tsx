import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@supabase/supabase-js";
import { buildCompanySlug, buildJobSlug, extractJobIdFromSlug, sanitizeJobTitle } from "@/lib/jobSlug";
import { findJobBySlugResilient } from "@/lib/kvJobLookup";
import { extractJobSkillsAndCourses } from "@/lib/courseRecommendations";
import { AdSlot } from "@/components/AdSlot";

export const revalidate = 3600;

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL || "https://careerai.careerai-intel.workers.dev").replace(/\/$/, "");
const BRAND_TAGLINE = "CareerAI — Skip the Job Board Noise. Apply Directly to Verified Open Roles.";

function getServerSupabase() {
  return createClient(supabaseUrl, supabaseAnonKey);
}

async function getJobBySlug(slug: string) {
  return findJobBySlugResilient(slug);
}

async function getSimilarActiveJobs(currentId: string | number, cleanTitle: string) {
  const supabase = getServerSupabase();
  const primaryWord = (cleanTitle.split(/\s+/).find((w) => w.length > 3 && !/^(senior|lead|staff|principal|manager|analyst|engineer)$/i.test(w)) || cleanTitle.split(/\s+/)[0] || "Data").replace(/[^a-zA-Z0-9]/g, "");

  const { data } = await supabase
    .from("verified_jobs")
    .select("id, title, company, location, salary_range, work_mode, is_active")
    .neq("id", currentId)
    .neq("is_active", false)
    .ilike("title", `%${primaryWord}%`)
    .limit(6);

  if (data && data.length >= 6) return data.slice(0, 6);

  const { data: fallback } = await supabase
    .from("verified_jobs")
    .select("id, title, company, location, salary_range, work_mode, is_active")
    .neq("id", currentId)
    .neq("is_active", false)
    .limit(6 - (data?.length || 0));

  return [...(data || []), ...(fallback || [])].slice(0, 6);
}

function formatHtmlDescription(raw: string): string {
  const unescaped = (raw || "")
    .replace(/\\"/g, String.fromCharCode(34))
    .replace(/&quot;/g, String.fromCharCode(34))
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");

  const withBreaks = unescaped
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|h1|h2|h3|h4|li|section|ul|ol)>/gi, "\n")
    .replace(/<li[^>]*>/gi, "\n- ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\b(About the role|About Us|Who we are|What you'll do|What you will do|Responsibilities|Key Responsibilities|Qualifications|Requirements|Minimum Qualifications|Preferred Qualifications|What you'll bring|Benefits|Compensation|Perks)\s*:?\b/gi, "\n## $1\n");

  const lines = withBreaks
    .split(/\r?\n/)
    .map((l) => l.replace(/\s+/g, " ").trim())
    .filter(Boolean);

  const esc = (s: string) =>
    s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

  const out: string[] = [];
  let inList = false;

  for (const line of lines) {
    if (line.startsWith("## ")) {
      if (inList) { out.push("</ul>"); inList = false; }
      const heading = line.replace(/^##\s+/, "").replace(/:$/, "").trim();
      out.push(`<h3 class="mt-5 mb-2 text-base font-bold text-slate-900 border-b border-slate-200 pb-1">${esc(heading)}</h3>`);
    } else if (/^[-•*]\s+/.test(line)) {
      if (!inList) { out.push("<ul class=\"list-disc pl-5 space-y-1.5 my-2.5 text-slate-700\">"); inList = true; }
      out.push(`<li>${esc(line.replace(/^[-•*]\s+/, ""))}</li>`);
    } else {
      if (inList) { out.push("</ul>"); inList = false; }
      const sentences = line.split(/(?<=[.!?])\s+(?=[A-Z])/);
      for (let i = 0; i < sentences.length; i += 2) {
        const piece = sentences.slice(i, i + 2).join(" ").trim();
        if (piece) out.push(`<p class="my-2.5 leading-relaxed text-slate-700">${esc(piece)}</p>`);
      }
    }
  }
  if (inList) out.push("</ul>");
  return out.join("\n");
}

function parseBaseSalaryJsonLd(salaryRange?: string | null) {
  if (!salaryRange) return null;
  const matches = [...salaryRange.matchAll(/\$?\s*(\d{2,3}(?:,\d{3})*|\d+(?:\.\d+)?)\s*(k|K)?/g)];
  const nums = matches
    .map((m) => {
      const raw = parseFloat(m[1].replace(/,/g, ""));
      if (Number.isNaN(raw)) return null;
      return m[2] || raw < 1000 ? Math.round(raw * 1000) : Math.round(raw);
    })
    .filter((n): n is number => n !== null && n >= 30000 && n <= 900000);

  if (nums.length === 0) return null;
  const minValue = Math.min(...nums);
  const maxValue = Math.max(...nums);

  return {
    "@type": "MonetaryAmount",
    currency: "USD",
    value: {
      "@type": "QuantitativeValue",
      ...(minValue === maxValue ? { value: minValue } : { minValue, maxValue }),
      unitText: "YEAR"
    }
  };
}

function resolveRoleHubSlug(title: string): { slug: string; label: string } {
  const t = title.toLowerCase();
  if (t.includes("analytics engineer")) return { slug: "analytics-engineer", label: "Analytics Engineer Jobs" };
  if (t.includes("business intelligence") || /\bbi\b(?!\s*-?\s*lingual\b)/.test(t)) return { slug: "business-intelligence", label: "Business Intelligence Jobs" };
  if (t.includes("data engineer")) return { slug: "data-engineer", label: "Data Engineer Jobs" };
  if (t.includes("data scientist")) return { slug: "data-scientist", label: "Data Scientist Jobs" };
  if (t.includes("software engineer")) return { slug: "software-engineer", label: "Software Engineer Jobs" };
  if (t.includes("product manager") || t.includes("product owner")) return { slug: "product-manager", label: "Product Manager Jobs" };
  if (t.includes("program manager")) return { slug: "program-manager", label: "Program Manager Jobs" };
  if (t.includes("project manager") || t.includes("delivery manager") || t.includes("scrum master")) return { slug: "project-manager", label: "Project Manager Jobs" };
  if (t.includes("senior data analyst")) return { slug: "senior-data-analyst", label: "Senior Data Analyst Jobs" };
  return { slug: "data-analyst", label: "Data Analyst Jobs" };
}

function resolveLocationHubSlug(location: string, isRemote: boolean): { slug: string; label: string } {
  const l = location.toLowerCase();
  if (isRemote) return { slug: "remote", label: "Remote Jobs" };
  if (/\b(dc|washington)\b/.test(l)) return { slug: "washington-dc", label: "Washington, DC Jobs" };
  if (/\b(md|maryland)\b/.test(l)) return { slug: "maryland", label: "Maryland Jobs" };
  if (/\b(tx|texas|austin|dallas|houston)\b/.test(l)) return { slug: "texas", label: "Texas Jobs" };
  if (/\b(ca|california|san francisco|los angeles)\b/.test(l)) return { slug: "california", label: "California Jobs" };
  if (/\b(ny|new york)\b/.test(l)) return { slug: "new-york", label: "New York Jobs" };
  return { slug: "virginia", label: "Virginia Jobs" };
}

function mapEmploymentTypeSchema(jobType?: string | null): string {
  const jt = String(jobType || "").toLowerCase();
  if (jt.includes("intern")) return "INTERN";
  if (jt.includes("contract") || jt.includes("temp")) return "CONTRACTOR";
  if (jt.includes("part")) return "PART_TIME";
  return "FULL_TIME";
}


function clampSeoTitle(raw: string, maxLen = 65): string {
  const clean = raw.replace(/\s+/g, " ").trim();
  if (clean.length <= maxLen) return clean;
  const cut = clean.slice(0, maxLen - 1);
  const lastSpace = cut.lastIndexOf(" ");
  return (lastSpace > 20 ? cut.slice(0, lastSpace) : cut).trim() + "…";
}


function cleanSeoText(raw?: string | null): string {
  if (!raw) return "";
  let t = String(raw)
    .replace(/\[?\s*data:image\/[a-z0-9+.-]+;base64,[A-Za-z0-9+/=\s]{16,}\s*\]?/gi, " ");
  for (let i = 0; i < 2; i++) {
    t = t
      .replace(/&#x([0-9a-f]{2,6});/gi, (_, h) => {
        const cp = parseInt(h, 16);
        return cp === 160 ? " " : cp >= 32 && cp <= 0x10ffff ? String.fromCodePoint(cp) : " ";
      })
      .replace(/&#(\d{2,6});/g, (_, d) => {
        const cp = parseInt(d, 10);
        return cp === 160 ? " " : cp >= 32 && cp <= 0x10ffff ? String.fromCodePoint(cp) : " ";
      })
      .replace(/&amp;/gi, "&")
      .replace(/&lt;/gi, "<")
      .replace(/&gt;/gi, ">")
      .replace(/&quot;|&ldquo;|&rdquo;/gi, '"')
      .replace(/&#39;|&apos;|&rsquo;|&lsquo;/gi, "'")
      .replace(/&nbsp;|&#160;/gi, " ")
      .replace(/&mdash;/gi, "—")
      .replace(/&ndash;/gi, "–")
      .replace(/&bull;/gi, "•")
      .replace(/&hellip;/gi, "...");
  }
  return t
    .replace(/<\s*br\s*\/?\s*>/gi, "\n")
    .replace(/<\/\s*(?:p|div|h[1-6]|li|section|ul|ol|tr)\s*>/gi, "\n")
    .replace(/<\s*li[^>]*>/gi, "\n• ")
    .replace(/<[^>]+>/g, " ")
    .replace(/[\u200B-\u200D\uFEFF]/g, "")
    .replace(/[ \t]+/g, " ")
    .replace(/\n[ \t]+/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function toIsoValidThrough(raw: unknown, fallbackIso: string): string {
  if (!raw) return fallbackIso;
  const s = String(raw).trim();
  const us = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (us) {
    return new Date(Date.UTC(Number(us[3]), Number(us[1]) - 1, Number(us[2]), 23, 59, 59)).toISOString();
  }
  const parsed = Date.parse(s);
  return Number.isNaN(parsed) ? fallbackIso : new Date(parsed).toISOString();
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const job = await getJobBySlug(slug);
  if (!job) {
    return {
      title: { absolute: clampSeoTitle(`${BRAND_TAGLINE} | Role Not Found`) },
      description: "Explore active verified roles and role-tailored resumes on CareerAI.",
      robots: { index: false, follow: true },
    };
  }

  const cleanTitle = sanitizeJobTitle(job.title) || "Verified Role";
  const company = (job.company || "Verified Employer").trim();
  const loc = (job.location || "United States").trim();
  const mode = (job.work_mode || "").trim();
  const rawSal = (job.salary_range || "").trim();
  const hasSalary = rawSal && !/^(salary\s+not\s+disclosed|not\s+available|not\s+specified|n\/a|none)$/i.test(rawSal);

  const plainSnippet = cleanSeoText(job.description).replace(/\s+/g, " ").trim();

  const metaParts = [
    `${cleanTitle} at ${company}`,
    `Location: ${loc}${mode ? ` (${mode})` : ""}`,
    hasSalary ? `Pay: ${rawSal}` : null,
    plainSnippet ? plainSnippet.slice(0, 95) : null,
  ].filter(Boolean);

  const description = metaParts.join(" · ").slice(0, 160);
  const fullTitle = `${cleanTitle} at ${company} | CareerAI`;
  const canonicalUrl = `${siteUrl}/jobs/${buildJobSlug(job)}`;

  return {
    title: { absolute: clampSeoTitle(fullTitle) },
    description,
    alternates: {
      canonical: canonicalUrl,
      languages: {
        "en-US": canonicalUrl,
        "x-default": canonicalUrl,
      },
    },
    robots: job.is_active === false ? { index: false, follow: true } : { index: true, follow: true },
    openGraph: {
      title: { absolute: clampSeoTitle(fullTitle) },
      description,
      url: canonicalUrl,
      type: "article",
    },
    twitter: {
      card: "summary_large_image",
      title: { absolute: clampSeoTitle(fullTitle) },
      description,
    },
  };
}

export default async function JobLeafPage({
  params
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const job = await getJobBySlug(slug);
  if (!job) notFound();

  const isArchived = job.is_active === false;
  const cleanTitle = sanitizeJobTitle(job.title);
  const company = job.company || "Verified Employer";
  const location = job.location || [job.city, job.state].filter(Boolean).join(", ") || "United States";
  const workMode = job.work_mode || (job.is_remote ? "Remote" : "");
  const is100Remote = Boolean(job.is_remote) || (/\bremote\b/i.test(`${workMode} ${location}`) && !/\bhybrid\b/i.test(`${workMode} ${location}`));
  const rawDesc = String(job.description || "");
  const descriptionText = cleanSeoText(rawDesc);
  const salaryLabel = job.salary_range || null;
  const applyUrl = job.url || null;
  const datePosted = job.date_posted || job.first_seen_at || new Date().toISOString();

  const { detectedSkills, courses } = extractJobSkillsAndCourses(cleanTitle, descriptionText, job.keywords);
  const similarJobs = await getSimilarActiveJobs(job.id, cleanTitle);

  const baseSalaryJsonLd = parseBaseSalaryJsonLd(salaryLabel);
  const fallbackValidThrough = new Date(
    new Date(job.last_verified_at || datePosted).getTime() + 30 * 24 * 60 * 60 * 1000
  ).toISOString();
  const roleHub = resolveRoleHubSlug(cleanTitle);
  const locationHub = resolveLocationHubSlug(location, is100Remote);
  const canonicalUrl = `${siteUrl}/jobs/${buildJobSlug(job)}`;

  const breadcrumbJsonLd = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Home", item: `${siteUrl}/` },
      { "@type": "ListItem", position: 2, name: roleHub.label, item: `${siteUrl}/roles/${roleHub.slug}` },
      { "@type": "ListItem", position: 3, name: cleanTitle, item: canonicalUrl }
    ]
  };

  const jobPostingJsonLd = !isArchived
    ? {
        "@context": "https://schema.org/",
        "@type": "JobPosting",
        title: cleanTitle,
        description: formatHtmlDescription(descriptionText || `${cleanTitle} at ${company}`),
        datePosted,
        validThrough: toIsoValidThrough(job.valid_through || job.last_date, fallbackValidThrough),
        employmentType: mapEmploymentTypeSchema(job.job_type),
        directApply: true,
        identifier: {
          "@type": "PropertyValue",
          name: company,
          value: String(job.req_id || job.id)
        },
        hiringOrganization: {
          "@type": "Organization",
          name: company
        },
        ...(baseSalaryJsonLd ? { baseSalary: baseSalaryJsonLd } : {}),
        ...(is100Remote
          ? {
              jobLocationType: "TELECOMMUTE",
              applicantLocationRequirements: {
                "@type": "Country",
                name: job.country_code || "US"
              }
            }
          : {
              jobLocation: {
                "@type": "Place",
                address: {
                  "@type": "PostalAddress",
                  ...(job.city ? { addressLocality: job.city } : {}),
                  ...(job.state ? { addressRegion: job.state } : {}),
                  addressCountry: job.country_code || "US"
                }
              }
            })
      }
    : null;

  return (
    <main className="mx-auto max-w-6xl px-4 py-8">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbJsonLd).replace(/</g, "\\u003c") }}
      />
      {jobPostingJsonLd && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(jobPostingJsonLd).replace(/</g, "\\u003c") }}
        />
      )}

      <nav aria-label="Breadcrumb" className="mb-4 flex items-center gap-2 text-sm text-slate-500">
        <Link href="/" className="hover:text-slate-900">Home</Link>
        <span>/</span>
        <Link href={`/roles/${roleHub.slug}`} className="hover:text-slate-900">{roleHub.label}</Link>
        <span>/</span>
        <Link href={`/locations/${locationHub.slug}`} className="hover:text-slate-900">{locationHub.label}</Link>
        <span>/</span>
        <span className="truncate text-slate-700">{cleanTitle}</span>
      </nav>

      {isArchived && (
        <div className="mb-6 rounded-2xl border border-rose-300 bg-rose-50/90 p-5 text-slate-900 space-y-4 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <span className="rounded-md bg-rose-600 px-2.5 py-0.5 text-xs font-bold text-white mr-2">Job is no longer available</span>
              <span className="font-bold text-slate-900">This position at {company} has closed or expired. Explore open roles below:</span>
            </div>
            <div className="flex flex-wrap gap-2">
              <Link href="/search" className="rounded-lg bg-indigo-600 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-indigo-700">
                Search All Active Jobs →
              </Link>
              <Link href={`/roles/${roleHub.slug}`} className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50">
                More {roleHub.label}
              </Link>
            </div>
          </div>
          {similarJobs.length > 0 && (
            <div>
              <div className="text-xs font-bold uppercase tracking-wider text-indigo-900 mb-2">Recommended Active Jobs</div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {similarJobs.map((sim) => (
                  <Link
                    key={sim.id}
                    href={`/jobs/${buildJobSlug(sim)}`}
                    className="rounded-xl border border-slate-200 bg-white p-3.5 hover:border-indigo-500 hover:shadow-sm transition block"
                  >
                    <div className="text-[11px] font-bold text-indigo-600 truncate">{sim.company}</div>
                    <div className="text-xs font-bold text-slate-900 line-clamp-2 mt-0.5">{sanitizeJobTitle(sim.title)}</div>
                    <div className="mt-1.5 flex items-center justify-between text-[11px] text-slate-500">
                      <span className="truncate">{sim.location || "United States"}</span>
                      {sim.salary_range && <span className="font-semibold text-emerald-700 ml-2 shrink-0">{sim.salary_range}</span>}
                    </div>
                  </Link>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <header className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <h1 className="text-2xl font-bold text-slate-900 sm:text-3xl">{cleanTitle}</h1>
                <p className="mt-1 text-base font-medium text-slate-600">
                  <Link href={`/companies/${buildCompanySlug(company)}`} className="text-indigo-600 hover:underline font-semibold">{company}</Link> • {location}
                </p>
              </div>
              {!isArchived && applyUrl && (
                <a
                  href={applyUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-blue-700"
                >
                  Apply Direct ↗
                </a>
              )}
            </div>

            <div className="mt-4 flex flex-wrap gap-2 text-xs font-medium">
              {salaryLabel && (
                <span className="rounded-full bg-emerald-50 px-3 py-1 text-emerald-700">
                  {salaryLabel}
                </span>
              )}
              {workMode && (
                <span className="rounded-full bg-slate-100 px-3 py-1 text-slate-700">
                  {workMode}
                </span>
              )}
              {job.sponsorship_status && (
                <span className="rounded-full bg-sky-50 px-3 py-1 text-sky-700">
                  {job.sponsorship_status}
                </span>
              )}
              {job.experience_level && (
                <span className="rounded-full bg-purple-50 px-3 py-1 text-purple-700">
                  {job.experience_level}
                </span>
              )}
              <span
                className={`rounded-full px-3 py-1 ${
                  isArchived ? "bg-amber-100 text-amber-800" : "bg-blue-50 text-blue-700"
                }`}
              >
                {isArchived ? "Archived" : "Active Listing"}
              </span>
            </div>
          </header>

          <AdSlot slotId="job-leaf-top" format="horizontal" />

          <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
            <h2 className="mb-3 text-lg font-bold text-slate-900">Role Details & Requirements</h2>
            <div
              className="prose prose-slate max-w-none text-sm leading-relaxed text-slate-700"
              dangerouslySetInnerHTML={{
                __html: formatHtmlDescription(
                  descriptionText.length > 40
                    ? descriptionText
                    : `${cleanTitle} at ${company} (${location}). This role is verified directly from ${company}'s official Applicant Tracking System (${job.source || "Enterprise ATS"}). Click Apply Direct above to review full team responsibilities and submit your application directly to the hiring team.`
                ),
              }}
            />
          </section>

          <section className="rounded-2xl border border-indigo-200 bg-indigo-50/70 p-6">
            <h2 className="text-base font-bold text-slate-900">
              Viewing 1 of 3,445+ Verified Active Roles
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              Start your <strong>14-Day Free Trial</strong> to unlock full multi-filter search by City, Title, Experience Level, Posting Age, Salary, and Green Card / Clearance — plus instant email & push alerts when new roles post.
            </p>
            <div className="mt-4 flex flex-wrap gap-3">
              <Link
                href="/pricing"
                className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
              >
                Start 14-Day Free Trial
              </Link>
              <Link
                href="/search"
                className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Browse Next Job →
              </Link>
            </div>
          </section>

          <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-lg font-bold text-slate-900">
                  Skill-Gap Roadmap (Free Courses First)
                </h2>
                <p className="text-xs text-slate-500">
                  Detected skills: {detectedSkills.join(", ")}
                </p>
              </div>
              <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-700">
                Free-First Verified
              </span>
            </div>

            <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
              {courses.map((course) => (
                <a
                  key={course.id}
                  href={course.url}
                  target="_blank"
                  rel={course.isAffiliate ? "noopener noreferrer sponsored" : "noopener noreferrer"}
                  className="flex flex-col justify-between rounded-xl border border-slate-200 p-4 transition hover:border-blue-400 hover:shadow-sm"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span
                        className={`rounded-md px-2 py-0.5 font-semibold ${
                          course.isFree
                            ? "bg-emerald-100 text-emerald-800"
                            : "bg-indigo-100 text-indigo-800"
                        }`}
                      >
                        {course.badge}
                      </span>
                      <span className="text-slate-400">{course.estimatedHours}</span>
                    </div>
                    <h3 className="mt-2 font-semibold text-slate-900">{course.title}</h3>
                    <p className="mt-1 text-xs text-slate-600">{course.summary}</p>
                  </div>
                  <div className="mt-3 flex items-center justify-between text-xs font-medium text-blue-600">
                    <span>{course.provider}</span>
                    <span>{course.isAffiliate ? "Partner Link ↗" : "Start Free ↗"}</span>
                  </div>
                </a>
              ))}
            </div>

            <p className="mt-4 text-[11px] text-slate-400">
              Disclosure: Official documentation and free audit paths are always listed first. Links marked &ldquo;Partner Link&rdquo; may earn a referral commission at zero cost to you.
            </p>
          </section>
        </div>

        <aside className="space-y-6">
          <div className="sticky top-6 space-y-6">
            <AdSlot slotId="job-leaf-sidebar" format="sidebar" />

            {similarJobs.length > 0 && (
              <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                <h3 className="text-sm font-bold text-slate-900">Relevant Open Roles</h3>
                <ul className="mt-3 space-y-3">
                  {similarJobs.map((sim) => (
                    <li
                      key={sim.id}
                      className="border-b border-slate-100 pb-2.5 last:border-none last:pb-0"
                    >
                      <Link
                        href={`/jobs/${buildJobSlug(sim)}`}
                        className="block text-sm font-medium text-blue-600 hover:underline"
                      >
                        {sanitizeJobTitle(sim.title)}
                      </Link>
                      <p className="text-xs text-slate-500">
                        {sim.company} • {sim.location || "United States"}
                      </p>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </aside>
      </div>
    </main>
  );
}

