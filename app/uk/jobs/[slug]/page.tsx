import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { findJobBySlugResilient } from "@/lib/kvJobLookup";
import { buildJobSlug, sanitizeJobTitle } from "@/lib/jobSlug";

export const revalidate = 3600;

const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL || "https://careerai.careerai-intel.workers.dev").replace(/\/$/, "");

function parseUkSalaryJsonLd(salaryRange?: string | null) {
  if (!salaryRange) return null;
  const matches = [...salaryRange.matchAll(/(?:£|GBP)?\s*(\d{2,3}(?:,\d{3})*|\d+(?:\.\d+)?)\s*(k|K)?/gi)];
  const nums = matches
    .map((m) => {
      const raw = parseFloat(m[1].replace(/,/g, ""));
      if (Number.isNaN(raw)) return null;
      return m[2] || raw < 1000 ? Math.round(raw * 1000) : Math.round(raw);
    })
    .filter((n): n is number => n !== null && n >= 18000 && n <= 500000);
  if (nums.length === 0) return null;
  const minValue = Math.min(...nums);
  const maxValue = Math.max(...nums);
  return {
    "@type": "MonetaryAmount",
    currency: "GBP",
    value: {
      "@type": "QuantitativeValue",
      ...(minValue === maxValue ? { value: minValue } : { minValue, maxValue }),
      unitText: "YEAR",
    },
  };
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
  const job = await findJobBySlugResilient(slug);
  if (!job) {
    return {
      title: { absolute: clampSeoTitle("UK Role Not Found | CareerAI UK") },
      robots: { index: false, follow: true },
    };
  }
  const cleanTitle = sanitizeJobTitle(job.title) || "Verified UK Role";
  const company = (job.company || "Verified UK Employer").trim();
  const loc = (job.location || "United Kingdom").trim();
  const canonicalUrl = `${siteUrl}/uk/jobs/${slug}`;
  const usUrl = `${siteUrl}/jobs/${slug}`;
  const fullTitle = `${cleanTitle} at ${company} (UK) | CareerAI`;
  const description = `${cleanTitle} at ${company} in ${loc}. Direct UK employer listing and tailored CV tools on CareerAI.`;

  return {
    title: { absolute: clampSeoTitle(fullTitle) },
    description,
    alternates: {
      canonical: canonicalUrl,
      languages: {
        "en-GB": canonicalUrl,
        "en-US": usUrl,
      },
    },
    robots: job.is_active === false ? { index: false, follow: true } : { index: true, follow: true },
    openGraph: {
      title: { absolute: clampSeoTitle(fullTitle) },
      description,
      url: canonicalUrl,
      type: "article",
    },
  };
}

export default async function UkJobVariantPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const job = await findJobBySlugResilient(slug);
  if (!job) notFound();

  const cleanTitle = sanitizeJobTitle(job.title) || "Verified UK Role";
  const company = job.company || "Verified UK Employer";
  const location = job.location || "United Kingdom";
  const canonicalUrl = `${siteUrl}/uk/jobs/${slug}`;
  const usUrl = `${siteUrl}/jobs/${slug}`;
  const resolvedSlug = job.slug || buildJobSlug(job);
  const salaryLd = parseUkSalaryJsonLd(job.salary_range);

  const isUkRemote = /\bremote\b/i.test(location);
  const postedIso = String((job as any).first_seen_at || (job as any).created_at || new Date().toISOString());
  const fallbackValidThrough = new Date(Date.now() + 45 * 86400 * 1000).toISOString();
  const validThroughIso = String((job as any).valid_through || (job as any).last_date || fallbackValidThrough);
  const cleanDesc = String((job as any).description || `${cleanTitle} at ${company} in ${location}.`).slice(0, 5000);

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "JobPosting",
    title: cleanTitle,
    description: cleanDesc,
    datePosted: postedIso,
    validThrough: validThroughIso,
    directApply: true,
    employmentType: "FULL_TIME",
    identifier: {
      "@type": "PropertyValue",
      name: company,
      value: String((job as any).id || resolvedSlug),
    },
    hiringOrganization: {
      "@type": "Organization",
      name: company,
    },
    jobLocation: {
      "@type": "Place",
      address: {
        "@type": "PostalAddress",
        addressLocality: location,
        addressCountry: "GB",
      },
    },
    ...(isUkRemote
      ? {
          jobLocationType: "TELECOMMUTE",
          applicantLocationRequirements: { "@type": "Country", name: "United Kingdom" },
        }
      : {}),
    ...(salaryLd ? { baseSalary: salaryLd } : {}),
    url: canonicalUrl,
  };

  return (
    <main className="mx-auto max-w-4xl px-6 py-10 text-slate-900">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      <div className="mb-6 flex flex-wrap items-center gap-3 text-xs font-semibold text-indigo-700">
        <Link href="/uk" className="hover:underline">UK Jobs Hub (/uk)</Link>
        <span>·</span>
        <Link href="/dashboard?country=GB" className="hover:underline">Open UK Dashboard</Link>
        <span>·</span>
        <a href={usUrl} className="text-slate-600 hover:underline">US Variant (/jobs/{resolvedSlug})</a>
      </div>
      <h1 className="text-3xl font-bold tracking-tight text-slate-900">{cleanTitle}</h1>
      <p className="mt-2 text-base font-medium text-slate-700">{company} — {location} (UK Variant)</p>
      {job.salary_range && (
        <p className="mt-2 text-sm font-semibold text-emerald-700">Compensation: {job.salary_range}</p>
      )}
      <div className="mt-6 rounded-xl border border-slate-200 bg-white p-6 text-sm leading-relaxed text-slate-700 whitespace-pre-line">
        {String(job.description || "Direct UK role verified on CareerAI.")}
      </div>
    </main>
  );
}
