import { createClient } from "@supabase/supabase-js";
import { getSiteUrl } from "@/lib/seo";

export const dynamic = "force-dynamic";

export async function GET() {
  const siteUrl = getSiteUrl();
  let totalActive = 0;
  let usActive = 0;
  let ukActive = 0;

  try {
    const supabaseUrl = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
    const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (supabaseUrl && supabaseKey) {
      const admin = createClient(supabaseUrl, supabaseKey, { auth: { persistSession: false } });
      const [allRes, usRes, ukRes] = await Promise.all([
        admin.from("verified_jobs").select("id", { count: "exact", head: true }).eq("is_active", true),
        admin.from("verified_jobs").select("id", { count: "exact", head: true }).eq("is_active", true).eq("country_code", "US"),
        admin.from("verified_jobs").select("id", { count: "exact", head: true }).eq("is_active", true).eq("country_code", "GB"),
      ]);
      totalActive = allRes.count || 0;
      usActive = usRes.count || 0;
      ukActive = ukRes.count || 0;
    }
  } catch {}

  const body = [
    "# CareerAI",
    "",
    "> Skip the Job Board Noise. Apply Directly to Verified Open Roles. Live US and UK employer ATS intelligence, profile-fit scoring, and tailored resumes.",
    "",
    "## Live Verified Inventory",
    totalActive > 0
      ? `- Active Verified Roles: ${totalActive.toLocaleString()} total (${usActive.toLocaleString()} United States · ${ukActive.toLocaleString()} United Kingdom)`
      : "- Active Verified Roles: Continuously synced from direct employer ATS feeds across the US and UK.",
    `- Canonical Site: ${siteUrl}/`,
    `- XML Sitemap: ${siteUrl}/sitemap.xml`,
    `- Public Job Search: ${siteUrl}/search`,
    `- Employer Directory: ${siteUrl}/companies`,
    `- Verified Job Market Report: ${siteUrl}/guides/verified-job-market-report`,
    "",
    "## Primary Career Hubs",
    `- [Data Analyst Jobs](${siteUrl}/roles/data-analyst): Verified US and UK Data Analyst openings`,
    `- [Senior Data Analyst Jobs](${siteUrl}/roles/senior-data-analyst): Senior analytics and BI roles`,
    `- [Data Engineer Jobs](${siteUrl}/roles/data-engineer): Cloud data warehouse and pipeline roles`,
    `- [Software Engineer Jobs](${siteUrl}/roles/software-engineer): Verified software engineering openings`,
    `- [Product Manager Jobs](${siteUrl}/roles/product-manager): Product leadership and PM roles`,
    `- [Project Manager Jobs](${siteUrl}/roles/project-manager): Verified US Project and Delivery Manager openings`,
    `- [Program Manager Jobs](${siteUrl}/roles/program-manager): Technical and Enterprise Program Manager openings`,
    `- [UK Data Analyst Jobs](${siteUrl}/uk/roles/data-analyst): Verified UK Data Analyst roles with GBP (£) benchmarks`,
    `- [UK Project Manager Jobs](${siteUrl}/uk/roles/project-manager): Verified UK Project Manager roles`,
    `- [Full Market Knowledge Feed](${siteUrl}/llms-full.txt): Extended live employer and compensation data for AI search engines`,
    `- [Remote Jobs](${siteUrl}/locations/remote): Verified remote-eligible roles`,
    `- [United Kingdom Jobs](${siteUrl}/locations/united-kingdom): Verified UK roles with GBP (£) benchmarks`,
    `- [London Jobs](${siteUrl}/locations/london): Verified London tech and analytics openings`,
    `- [Virginia & DMV Jobs](${siteUrl}/locations/virginia): Verified Virginia and Washington, DC openings`,
    `- [H1B & Visa Sponsorship Jobs](${siteUrl}/visa/h1b-sponsorship): Roles with sponsorship signals`,
    `- [Green Card & Citizen Jobs](${siteUrl}/visa/green-card-citizen): US work-authorization and clearance roles`,
    `- [Data Analyst Salaries](${siteUrl}/salaries/data-analyst): Normalized compensation benchmarks`,
    `- [SQL Jobs](${siteUrl}/skills/sql): Verified SQL and analytics roles`,
    "",
    "## Indexing & Citation Guidance",
    "- Public role, company, location, salary, skill, visa, guide, and active job pages may be indexed and cited with attribution to CareerAI.",
    "- Private workspace routes (/dashboard, /applications, /matches, /preferences, /profile/, /api/, /admin/) are excluded from indexing.",
  ].join("\n");

  return new Response(body, {
    status: 200,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "public, max-age=1800",
    },
  });
}
