import type { MetadataRoute } from "next";
import { loadCatalogJobsForSeo } from "@/lib/kvJobLookup";
import { buildJobSlug } from "@/lib/jobSlug";

export const revalidate = 3600;

const HUB_PATHS = [
  "/search",
  "/uk",
  "/uk/roles/data-analyst",
  "/uk/roles/senior-data-analyst",
  "/uk/roles/data-engineer",
  "/uk/roles/software-engineer",
  "/uk/salaries/data-analyst",
  "/uk/locations/london",
  "/uk/locations/manchester",
  "/uk/locations/edinburgh",
  "/roles/data-analyst",
  "/roles/senior-data-analyst",
  "/roles/data-engineer",
  "/roles/software-engineer",
  "/roles/product-manager",
  "/locations/remote",
  "/locations/virginia",
  "/locations/washington-dc",
  "/locations/texas",
  "/locations/california",
  "/locations/virginia-beach",
  "/companies/spacex",
  "/companies/performance-food-group",
  "/companies/databricks",
  "/companies/openai",
  "/companies/stripe",
  "/skills/sql",
  "/skills/snowflake",
  "/salaries/data-analyst",
  "/visa/h1b-sponsorship",
  "/visa/green-card-citizen",
];

const MAX_SITEMAP_JOBS = Number(process.env.SITEMAP_MAX_JOBS || 1500);

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const baseUrl = (process.env.NEXT_PUBLIC_SITE_URL || "https://careerai.careerai-intel.workers.dev").replace(/\/$/, "");
  const now = new Date();

  const staticRoutes: MetadataRoute.Sitemap = [
    { url: `${baseUrl}/`, lastModified: now, changeFrequency: "hourly", priority: 1.0 },
    { url: `${baseUrl}/uk`, lastModified: now, changeFrequency: "daily", priority: 0.9 },
    { url: `${baseUrl}/companies`, lastModified: now, changeFrequency: "daily", priority: 0.8 },
    { url: `${baseUrl}/courses`, lastModified: now, changeFrequency: "weekly", priority: 0.7 },
    { url: `${baseUrl}/guides`, lastModified: now, changeFrequency: "weekly", priority: 0.7 },
    { url: `${baseUrl}/llms.txt`, lastModified: now, changeFrequency: "daily", priority: 0.6 },
  ];

  const allJobs = await loadCatalogJobsForSeo(undefined, MAX_SITEMAP_JOBS);
  const hubEntries: MetadataRoute.Sitemap = HUB_PATHS.map((p) => ({
    url: `${baseUrl}${p}`,
    lastModified: now,
    changeFrequency: "daily",
    priority: p.startsWith("/uk") ? 0.85 : 0.8,
  }));

  const isUkJob = (job: any): boolean => {
    const cc = String(job?.country_code || "").toUpperCase();
    const loc = String(job?.location || "").toLowerCase();
    return (
      cc === "GB" ||
      cc === "UK" ||
      /\b(united kingdom|\buk\b|u\.k\.|london|england|scotland|wales|manchester|birmingham|edinburgh|glasgow|bristol|leeds|cambridge|oxford)\b/i.test(loc)
    );
  };

  const activeJobs = allJobs.filter((job: any) => job && job.is_active !== false);
  const ukJobs = activeJobs.filter((job: any) => isUkJob(job)).slice(0, 250);
  const ukKeys = new Set(ukJobs.map((j: any) => String(j?.id || j?.slug || buildJobSlug(j))));
  const usJobs = activeJobs
    .filter((job: any) => !isUkJob(job) && !ukKeys.has(String(job?.id || job?.slug || buildJobSlug(job))))
    .slice(0, Math.max(0, MAX_SITEMAP_JOBS - ukJobs.length));

  const jobEntries: MetadataRoute.Sitemap = [];
  for (const job of ukJobs) {
    const slug = job.slug || buildJobSlug(job);
    if (!slug) continue;
    const rawDate = job.last_verified_at || job.updated_at || job.posted_at;
    const lastMod = rawDate ? new Date(rawDate) : now;
    jobEntries.push({
      url: `${baseUrl}/uk/jobs/${slug}`,
      lastModified: Number.isNaN(lastMod.getTime()) ? now : lastMod,
      changeFrequency: "daily",
      priority: 0.75,
    });
  }
  for (const job of usJobs) {
    const slug = job.slug || buildJobSlug(job);
    if (!slug) continue;
    const rawDate = job.last_verified_at || job.updated_at || job.posted_at;
    const lastMod = rawDate ? new Date(rawDate) : now;
    jobEntries.push({
      url: `${baseUrl}/jobs/${slug}`,
      lastModified: Number.isNaN(lastMod.getTime()) ? now : lastMod,
      changeFrequency: "daily",
      priority: 0.7,
    });
  }

  const seenCompanies = new Set<string>();
  const companyEntries: MetadataRoute.Sitemap = [];
  for (const job of allJobs) {
    const comp = String(job?.company || "").trim();
    if (!comp) continue;
    const cSlug = comp.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    if (!cSlug || seenCompanies.has(cSlug)) continue;
    seenCompanies.add(cSlug);
    companyEntries.push({
      url: `${baseUrl}/companies/${cSlug}`,
      lastModified: now,
      changeFrequency: "daily",
      priority: 0.72,
    });
    if (companyEntries.length >= 60) break;
  }

  return [...staticRoutes, ...hubEntries, ...companyEntries, ...jobEntries];
}
