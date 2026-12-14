import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { AI_GUIDE_TOPICS, readCachedAiGuide } from "@/lib/aiSeoGuides";
import { getSiteUrl } from "@/lib/seo";

export const dynamic = "force-dynamic";

export async function GET() {
  const siteUrl = getSiteUrl();

  let totalActive = 0;
  let usActive = 0;
  let ukActive = 0;
  let dbOk = false;

  try {
    const supabaseUrl = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
    const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (supabaseUrl && supabaseKey) {
      const admin = createClient(supabaseUrl, supabaseKey, { auth: { persistSession: false } });
      const [allRes, usRes, ukRes] = await Promise.all([
        admin.from("verified_jobs").select("id", { count: "exact", head: true }).neq("is_active", false),
        admin.from("verified_jobs").select("id", { count: "exact", head: true }).neq("is_active", false).eq("country_code", "US"),
        admin.from("verified_jobs").select("id", { count: "exact", head: true }).neq("is_active", false).eq("country_code", "GB"),
      ]);
      totalActive = allRes.count || 0;
      usActive = usRes.count || 0;
      ukActive = ukRes.count || 0;
      dbOk = totalActive > 0;
    }
  } catch {
    dbOk = false;
  }

  const guideStatuses: Array<{ slug: string; cached: boolean; ageHours: number | null; stale: boolean }> = [];
  const missingOrStaleGuides: string[] = [];
  const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;

  for (const topic of AI_GUIDE_TOPICS) {
    const cached = await readCachedAiGuide(topic.slug);
    if (!cached) {
      guideStatuses.push({ slug: topic.slug, cached: false, ageHours: null, stale: true });
      missingOrStaleGuides.push(topic.slug);
    } else {
      const ageMs = Math.max(0, Date.now() - new Date(cached.generatedAt).getTime());
      const ageHours = Math.round((ageMs / (1000 * 60 * 60)) * 10) / 10;
      const stale = ageMs > sevenDaysMs;
      guideStatuses.push({ slug: topic.slug, cached: true, ageHours, stale });
      if (stale) missingOrStaleGuides.push(topic.slug);
    }
  }

  const seoFeeds = [
    `${siteUrl}/robots.txt`,
    `${siteUrl}/sitemap.xml`,
    `${siteUrl}/llms.txt`,
    `${siteUrl}/llms-full.txt`,
    `${siteUrl}/guides`,
  ];

  return NextResponse.json({
    ok: dbOk && missingOrStaleGuides.length === 0,
    siteUrl,
    catalog: {
      ok: dbOk,
      totalActive,
      usActive,
      ukActive,
    },
    guides: {
      totalTopics: AI_GUIDE_TOPICS.length,
      cachedCount: guideStatuses.filter((g) => g.cached).length,
      missingOrStaleGuides,
      items: guideStatuses,
    },
    seoFeeds,
    timestamp: new Date().toISOString(),
  });
}
