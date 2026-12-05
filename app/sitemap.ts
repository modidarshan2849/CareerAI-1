import type { MetadataRoute } from "next";
import { createClient } from "@supabase/supabase-js";

export const dynamic = "force-dynamic";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const baseUrl = (process.env.NEXT_PUBLIC_SITE_URL || "https://careerai.careerai-intel.workers.dev").replace(/\/$/, "");
  const now = new Date();

  const staticRoutes: MetadataRoute.Sitemap = [
    { url: `${baseUrl}/`, lastModified: now, changeFrequency: "hourly", priority: 1.0 },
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
    const { data: rows } = await admin
      .from("verified_jobs")
      .select("slug, last_verified_at")
      .eq("is_active", true)
      .not("slug", "is", null)
      .order("last_verified_at", { ascending: false })
      .limit(2000);

    const jobEntries: MetadataRoute.Sitemap = (rows || [])
      .filter((r: any) => r?.slug)
      .map((r: any) => ({
        url: `${baseUrl}/jobs/${encodeURIComponent(String(r.slug))}`,
        lastModified: r.last_verified_at ? new Date(r.last_verified_at) : now,
        changeFrequency: "daily",
        priority: 0.8,
      }));

    return [...staticRoutes, ...jobEntries];
  } catch {
    return staticRoutes;
  }
}
