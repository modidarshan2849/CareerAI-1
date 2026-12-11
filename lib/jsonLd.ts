import { getSiteUrl } from "./seo";

export function buildJobPostingJsonLd(job: {
  id: string;
  slug: string;
  title: string;
  companyName: string;
  description: string;
  datePosted?: string;
  validThrough?: string;
  employmentType?: string;
  location?: string;
  countryCode?: string;
  salaryMin?: number;
  salaryMax?: number;
  currency?: string;
}) {
  const siteUrl = getSiteUrl();
  const jobUrl = `${siteUrl}/jobs/${job.slug}`;

  return {
    "@context": "https://schema.org",
    "@type": "JobPosting",
    title: job.title,
    description: job.description,
    url: jobUrl,
    identifier: {
      "@type": "PropertyValue",
      name: "CareerAI",
      value: job.id,
    },
    datePosted: job.datePosted || new Date().toISOString().slice(0, 10),
    ...(job.validThrough ? { validThrough: job.validThrough } : {}),
    employmentType: job.employmentType || "FULL_TIME",
    hiringOrganization: {
      "@type": "Organization",
      name: job.companyName,
      sameAs: siteUrl,
    },
    jobLocation: {
      "@type": "Place",
      address: {
        "@type": "PostalAddress",
        addressLocality: job.location || "Remote",
        addressCountry: (job.countryCode || "US").toUpperCase(),
      },
    },
    ...(job.salaryMin || job.salaryMax
      ? {
          baseSalary: {
            "@type": "MonetaryAmount",
            currency: (job.currency || "USD").toUpperCase(),
            value: {
              "@type": "QuantitativeValue",
              minValue: job.salaryMin ?? job.salaryMax,
              maxValue: job.salaryMax ?? job.salaryMin,
              unitText: "YEAR",
            },
          },
        }
      : {}),
  };
}

export function buildFaqJsonLd(
  faqs: Array<{ question: string; answer: string }>
) {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: faqs.map((item) => ({
      "@type": "Question",
      name: item.question,
      acceptedAnswer: {
        "@type": "Answer",
        text: item.answer,
      },
    })),
  };
}

export function buildArticleJsonLd(article: {
  headline: string;
  description: string;
  authorName: string;
  path: string;
  datePublished: string;
  dateModified: string;
}) {
  const siteUrl = getSiteUrl();
  return {
    "@context": "https://schema.org",
    "@type": "Article",
    headline: article.headline,
    description: article.description,
    mainEntityOfPage: `${siteUrl}${article.path}`,
    author: {
      "@type": "Person",
      name: article.authorName,
    },
    publisher: {
      "@type": "Organization",
      name: "CareerAI",
      url: siteUrl,
    },
    datePublished: article.datePublished,
    dateModified: article.dateModified,
  };
}
