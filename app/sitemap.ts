import type { MetadataRoute } from "next";
import { createClient } from "@supabase/supabase-js";
import { buildCompanySlug, buildJobSlug } from "@/lib/jobSlug";

const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL || "https://careerai.careerai-intel.workers.dev").replace(/\/$/, "");

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const now = new Date();
  const hubRoutes: MetadataRoute.Sitemap = [
    { url: `${siteUrl}/`, lastModified: now, changeFrequency: "daily", priority: 1.0 },
    { url: `${siteUrl}/search`, lastModified: now, changeFrequency: "daily", priority: 0.9 },
    { url: `${siteUrl}/companies`, lastModified: now, changeFrequency: "daily", priority: 0.9 },
    { url: `${siteUrl}/companies`, lastModified: now, changeFrequency: "daily", priority: 0.9 },
    { url: `${siteUrl}/pricing`, lastModified: now, changeFrequency: "weekly", priority: 0.7 },
    { url: `${siteUrl}/about`, lastModified: now, changeFrequency: "monthly", priority: 0.5 },
    { url: `${siteUrl}/contact`, lastModified: now, changeFrequency: "monthly", priority: 0.4 },
    { url: `${siteUrl}/privacy`, lastModified: now, changeFrequency: "monthly", priority: 0.3 },
    { url: `${siteUrl}/terms`, lastModified: now, changeFrequency: "monthly", priority: 0.3 },
    // Programmatic Role Hubs
    { url: `${siteUrl}/roles/data-analyst`, lastModified: now, changeFrequency: "daily", priority: 0.9 },
    { url: `${siteUrl}/roles/senior-data-analyst`, lastModified: now, changeFrequency: "daily", priority: 0.9 },
    { url: `${siteUrl}/roles/business-intelligence`, lastModified: now, changeFrequency: "daily", priority: 0.9 },
    { url: `${siteUrl}/roles/analytics-engineer`, lastModified: now, changeFrequency: "daily", priority: 0.9 },
    { url: `${siteUrl}/roles/data-engineer`, lastModified: now, changeFrequency: "daily", priority: 0.9 },
    { url: `${siteUrl}/roles/data-scientist`, lastModified: now, changeFrequency: "daily", priority: 0.9 },
    { url: `${siteUrl}/roles/product-manager`, lastModified: now, changeFrequency: "daily", priority: 0.85 },
    { url: `${siteUrl}/roles/snowflake-data-engineer`, lastModified: now, changeFrequency: "daily", priority: 0.85 },
    { url: `${siteUrl}/roles/software-engineer`, lastModified: now, changeFrequency: "daily", priority: 0.85 },
    // Programmatic Corridor & Location Hubs
    { url: `${siteUrl}/locations/remote`, lastModified: now, changeFrequency: "daily", priority: 0.9 },
    { url: `${siteUrl}/locations/virginia`, lastModified: now, changeFrequency: "daily", priority: 0.9 },
    { url: `${siteUrl}/locations/washington-dc`, lastModified: now, changeFrequency: "daily", priority: 0.9 },
    { url: `${siteUrl}/locations/maryland`, lastModified: now, changeFrequency: "daily", priority: 0.85 },
    { url: `${siteUrl}/locations/texas`, lastModified: now, changeFrequency: "daily", priority: 0.85 },
    { url: `${siteUrl}/locations/california`, lastModified: now, changeFrequency: "daily", priority: 0.85 },
    { url: `${siteUrl}/locations/new-york`, lastModified: now, changeFrequency: "daily", priority: 0.85 },
    // Sponsorship & Market Guides
    { url: `${siteUrl}/visa/green-card`, lastModified: now, changeFrequency: "daily", priority: 0.85 },
    { url: `${siteUrl}/visa/h1b-sponsorship`, lastModified: now, changeFrequency: "daily", priority: 0.85 },
    { url: `${siteUrl}/visa/opt-cpt`, lastModified: now, changeFrequency: "daily", priority: 0.8 },
    { url: `${siteUrl}/guides/verified-job-market-report`, lastModified: now, changeFrequency: "weekly", priority: 0.8 }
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
      .eq("is_active", true).not("description", "is", null)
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
    priority: 0.85
  }));

  const uniqueCompanies = Array.from(new Set(activeJobs.map((j) => String(j.company || "").trim()).filter(Boolean))).slice(0, 300);
  const companyRoutes: MetadataRoute.Sitemap = uniqueCompanies.map((comp) => ({
    url: `${siteUrl}/companies/${buildCompanySlug(comp)}`,
    lastModified: now,
    changeFrequency: "daily",
    priority: 0.88,
  }));
  return [...hubRoutes, ...companyRoutes, ...jobRoutes];
}
