import { getSiteUrl } from "@/lib/seo";

export async function GET() {
  const siteUrl = getSiteUrl();
  const body = [
    "# CareerAI",
    "",
    "> Verified job discovery, normalized compensation filtering, and AI-assisted skill & role matching.",
    "",
    `- Canonical Site: ${siteUrl}/`,
    `- Sitemap: ${siteUrl}/sitemap.xml`,
    `- Privacy Policy: ${siteUrl}/privacy`,
    `- Terms & Disclosures: ${siteUrl}/terms`,
    "",
    "## Core Capabilities",
    "- Live active job catalog sourced and verified in Supabase (`verified_jobs`) with open/closed gating.",
    "- Normalized salary parsing and numeric compensation filtering with consistent USD formatting.",
    "- Role fit scoring, work-mode & location filtering, and free-first learning resource guidance.",
    "",
    "## Indexing Guidance",
    "- Public overview and policy pages may be indexed and cited accurately.",
    "- Authenticated / personal workspace routes (/dashboard, /api/) are private and excluded from indexing.",
  ].join("\n");

  return new Response(body, {
    status: 200,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "public, max-age=3600",
    },
  });
}
