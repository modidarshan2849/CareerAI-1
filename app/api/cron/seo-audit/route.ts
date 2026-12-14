import { NextResponse } from "next/server";
import { AI_GUIDE_TOPICS, readCachedAiGuide } from "@/lib/aiSeoGuides";
import { getSiteUrl } from "@/lib/seo";

export const dynamic = "force-dynamic";

export async function GET() {
  const siteUrl = getSiteUrl();
  const endpoints = [
    "/robots.txt",
    "/sitemap.xml",
    "/llms.txt",
    "/llms-full.txt",
    "/guides",
    "/roles/data-analyst",
    "/roles/project-manager",
    "/uk/roles/data-analyst",
  ];

  const checks: Array<{ path: string; status: number; ok: boolean }> = [];
  for (const path of endpoints) {
    try {
      const res = await fetch(`${siteUrl}${path}`, {
        headers: { "User-Agent": "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)" },
      });
      checks.push({ path, status: res.status, ok: res.status === 200 });
    } catch {
      checks.push({ path, status: 0, ok: false });
    }
  }

  const missingOrStaleGuides: string[] = [];
  const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;
  for (const topic of AI_GUIDE_TOPICS) {
    const cached = await readCachedAiGuide(topic.slug);
    if (!cached || Date.now() - new Date(cached.generatedAt).getTime() > sevenDaysMs) {
      missingOrStaleGuides.push(topic.slug);
    }
  }

  let healedSlug: string | null = null;
  if (missingOrStaleGuides.length > 0) {
    healedSlug = missingOrStaleGuides[0];
    try {
      await fetch(`${siteUrl}/api/cron/ai-seo-publisher?slug=${encodeURIComponent(healedSlug)}`);
    } catch {}
  }

  return NextResponse.json({
    ok: checks.every((c) => c.ok),
    siteUrl,
    endpointChecks: checks,
    missingOrStaleGuides,
    healedSlug,
    timestamp: new Date().toISOString(),
  });
}
