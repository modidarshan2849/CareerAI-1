import type { MetadataRoute } from "next";
import { createClient } from "@supabase/supabase-js";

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

// Keep initial sitemap focused (~600 freshest jobs + high-signal hubs) so Googlebot prioritizes core hubs first.
const MAX_SITEMAP_JOBS = Number(process.env.SITEMAP_MAX_JOBS || 600);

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

  const supabaseUrl = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!supabaseUrl || !supabaseKey) return staticRoutes;

  try {
    const admin = createClient(supabaseUrl, supabaseKey, { auth: { persistSession: false } });
    const { data } = await admin
      .from("verified_jobs")
      .select("slug, last_verified_at")
      .eq("is_active", true)
      .not("slug", "is", null)
      .order("last_verified_at", { ascending: false })
      .limit(MAX_SITEMAP_JOBS);

    const activeList = data || [];
    const hubEntries: MetadataRoute.Sitemap = activeList.length >= 3
      ? HUB_PATHS.map((p) => ({
          url: `${baseUrl}${p}`,
          lastModified: now,
          changeFrequency: "daily",
          priority: p.startsWith("/uk") ? 0.85 : 0.8,
        }))
      : [];

    const jobEntries: MetadataRoute.Sitemap = activeList
      .filter((r: any) => r?.slug)
      .map((r: any) => ({
        url: `${baseUrl}/jobs/${encodeURIComponent(String(r.slug))}`,
        lastModified: r.last_verified_at ? new Date(r.last_verified_at) : now,
        changeFrequency: "daily",
        priority: 0.75,
      }));

    return [...staticRoutes, ...hubEntries, ...jobEntries];
  } catch {
    return staticRoutes;
  }
}
