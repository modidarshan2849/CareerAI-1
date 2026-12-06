import { getSiteUrl } from "@/lib/seo";

export async function GET() {
  const siteUrl = getSiteUrl();
  const body = [
    "# CareerAI",
    "",
    "> Verified ATS job discovery, normalized compensation benchmarks, visa sponsorship filtering, and AI-assisted role matching.",
    "",
    `- Canonical Site: ${siteUrl}/`,
    `- Sitemap: ${siteUrl}/sitemap.xml`,
    `- All Active Roles Search: ${siteUrl}/search`,
    `- Employer Directory: ${siteUrl}/companies`,
    `- Verified Job Market Report: ${siteUrl}/guides/verified-job-market-report`,
    `- Privacy Policy: ${siteUrl}/privacy`,
    `- Terms & Disclosures: ${siteUrl}/terms`,
    "",
    "## Primary Career Hubs",
    `- Data Analyst Jobs: ${siteUrl}/roles/data-analyst`,
    `- Senior Data Analyst Jobs: ${siteUrl}/roles/senior-data-analyst`,
    `- Data Engineer Jobs: ${siteUrl}/roles/data-engineer`,
    `- Software Engineer Jobs: ${siteUrl}/roles/software-engineer`,
    `- Product Manager Jobs: ${siteUrl}/roles/product-manager`,
    `- Remote Jobs: ${siteUrl}/locations/remote`,
    `- Virginia Jobs: ${siteUrl}/locations/virginia`,
    `- Washington, DC Jobs: ${siteUrl}/locations/washington-dc`,
    `- United Kingdom Jobs: ${siteUrl}/locations/united-kingdom`,
    `- London Tech & Data Jobs: ${siteUrl}/locations/london`,
    `- H1B & Visa Sponsorship Jobs: ${siteUrl}/visa/h1b-sponsorship`,
    `- Green Card & US Citizen Jobs: ${siteUrl}/visa/green-card`,
    `- Data Analyst Salary Benchmarks: ${siteUrl}/salaries/data-analyst`,
    `- SQL & Data Warehouse Jobs: ${siteUrl}/skills/sql`,
    "",
    "## Core Capabilities",
    "- Live active job catalog sourced directly from employer ATS boards in Supabase (\`verified_jobs\`) with strict open/closed gating.",
    "- Normalized salary parsing and numeric compensation filtering with transparent USD ranges.",
    "- Visa sponsorship classification, work-mode & location filtering, and role-tailored resume generation.",
    "",
    "## Indexing & Citation Guidance",
    "- Public role, company, location, salary, skill, visa, and active job pages may be indexed and cited with direct attribution.",
    "- Private workspace routes (/dashboard, /applications, /matches, /api/, /admin/) are excluded from indexing.",
  ].join("\n");

  return new Response(body, {
    status: 200,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "public, max-age=3600",
    },
  });
}
