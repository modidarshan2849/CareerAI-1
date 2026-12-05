import type { MetadataRoute } from "next";
import { createClient } from "@supabase/supabase-js";
import { buildCompanySlug, buildJobSlug } from "@/lib/jobSlug";

export const revalidate = 21600;

const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL || "https://careerai.careerai-intel.workers.dev").replace(/\/$/, "");

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const hubRoutes: MetadataRoute.Sitemap = [
    { url: `${siteUrl}/`, changeFrequency: "daily", priority: 1.0 },
    { url: `${siteUrl}/search`, changeFrequency: "daily", priority: 0.9 },
    { url: `${siteUrl}/companies`, changeFrequency: "daily", priority: 0.9 },
    { url: `${siteUrl}/pricing`, changeFrequency: "weekly", priority: 0.7 },
    { url: `${siteUrl}/about`, changeFrequency: "monthly", priority: 0.5 },
    { url: `${siteUrl}/contact`, changeFrequency: "monthly", priority: 0.4 },
    { url: `${siteUrl}/privacy`, changeFrequency: "monthly", priority: 0.3 },
    { url: `${siteUrl}/terms`, changeFrequency: "monthly", priority: 0.3 },
    // Programmatic Role Hubs
    { url: `${siteUrl}/roles/data-analyst`, changeFrequency: "daily", priority: 0.9 },
    { url: `${siteUrl}/roles/senior-data-analyst`, changeFrequency: "daily", priority: 0.9 },
    { url: `${siteUrl}/roles/business-intelligence`, changeFrequency: "daily", priority: 0.9 },
    { url: `${siteUrl}/roles/analytics-engineer`, changeFrequency: "daily", priority: 0.9 },
    { url: `${siteUrl}/roles/data-engineer`, changeFrequency: "daily", priority: 0.9 },
    { url: `${siteUrl}/roles/data-scientist`, changeFrequency: "daily", priority: 0.9 },
    { url: `${siteUrl}/roles/product-manager`, changeFrequency: "daily", priority: 0.85 },
    { url: `${siteUrl}/roles/snowflake-data-engineer`, changeFrequency: "daily", priority: 0.85 },
    { url: `${siteUrl}/roles/software-engineer`, changeFrequency: "daily", priority: 0.85 },
    // Programmatic Corridor & Location Hubs
    { url: `${siteUrl}/locations/remote`, changeFrequency: "daily", priority: 0.9 },
    { url: `${siteUrl}/locations/virginia`, changeFrequency: "daily", priority: 0.9 },
    { url: `${siteUrl}/locations/washington-dc`, changeFrequency: "daily", priority: 0.9 },
    { url: `${siteUrl}/locations/maryland`, changeFrequency: "daily", priority: 0.85 },
    { url: `${siteUrl}/locations/texas`, changeFrequency: "daily", priority: 0.85 },
    { url: `${siteUrl}/locations/california`, changeFrequency: "daily", priority: 0.85 },
    { url: `${siteUrl}/locations/new-york`, changeFrequency: "daily", priority: 0.85 },
    // Sponsorship & Market Guides
    { url: `${siteUrl}/visa/green-card`, changeFrequency: "daily", priority: 0.85 },
    { url: `${siteUrl}/visa/h1b-sponsorship`, changeFrequency: "daily", priority: 0.85 },
    { url: `${siteUrl}/visa/opt-cpt`, changeFrequency: "daily", priority: 0.8 },
    { url: `${siteUrl}/guides/verified-job-market-report`, changeFrequency: "weekly", priority: 0.8 },
  ];

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!supabaseUrl || !supabaseAnonKey) return hubRoutes;

  const supabase = createClient(supabaseUrl, supabaseAnonKey);
  const activeJobs: Array<{
    id: string | number;
    title: string | null;
    company: string | null;
    last_verified_at: string | null;
    first_seen_at: string | null;
  }> = [];

  const pageSize = 1000;
  for (let from = 0; from < 10000; from += pageSize) {
    const { data, error } = await supabase
      .from("verified_jobs")
      .select("id, title, company, last_verified_at, first_seen_at")
      .eq("is_active", true)
      .not("description", "is", null)
      .order("last_verified_at", { ascending: false })
      .range(from, from + pageSize - 1);

    if (error || !data || data.length === 0) break;
    activeJobs.push(...data);
    if (data.length < pageSize) break;
  }

  const jobRoutes: MetadataRoute.Sitemap = activeJobs.map((job) => ({
    url: `${siteUrl}/jobs/${buildJobSlug(job)}`,
    lastModified: new Date(job.last_verified_at || job.first_seen_at || Date.now()),
    changeFrequency: "daily",
    priority: 0.85,
  }));

  // Gate 2: Only include company hubs with >= 3 active roles and use real latest verification date
  const companyStats = new Map<string, { slug: string; count: number; latestTs: number }>();
  for (const j of activeJobs) {
    const rawComp = String(j.company || "").trim();
    if (!rawComp) continue;
    const slug = buildCompanySlug(rawComp);
    if (!slug) continue;
    const ts = new Date(j.last_verified_at || j.first_seen_at || 0).getTime();
    const prev = companyStats.get(slug);
    if (!prev) {
      companyStats.set(slug, { slug, count: 1, latestTs: ts });
    } else {
      prev.count += 1;
      if (ts > prev.latestTs) prev.latestTs = ts;
    }
  }

  const companyRoutes: MetadataRoute.Sitemap = Array.from(companyStats.values())
    .filter((c) => c.count >= 3)
    .sort((a, b) => b.count - a.count)
    .slice(0, 300)
    .map((c) => ({
      url: `${siteUrl}/companies/${c.slug}`,
      lastModified: c.latestTs > 0 ? new Date(c.latestTs) : undefined,
      changeFrequency: "daily",
      priority: 0.88,
    }));

  return [...hubRoutes, ...companyRoutes, ...jobRoutes];
}
