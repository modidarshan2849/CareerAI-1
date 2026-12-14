import { createClient } from "@supabase/supabase-js";
import { getSiteUrl } from "@/lib/seo";
import { buildCompanySlug } from "@/lib/jobSlug";

export const dynamic = "force-dynamic";

export async function GET() {
  const siteUrl = getSiteUrl();
  let totalActive = 0;
  let usActive = 0;
  let ukActive = 0;
  let topCompanies: Array<{ name: string; count: number }> = [];
  let sampleRoles: Array<{ title: string; company: string; location: string; salary: string }> = [];

  try {
    const supabaseUrl = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
    const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (supabaseUrl && supabaseKey) {
      const admin = createClient(supabaseUrl, supabaseKey, { auth: { persistSession: false } });
      const [allRes, usRes, ukRes, recentRes] = await Promise.all([
        admin.from("verified_jobs").select("id", { count: "exact", head: true }).neq("is_active", false),
        admin.from("verified_jobs").select("id", { count: "exact", head: true }).neq("is_active", false).eq("country_code", "US"),
        admin.from("verified_jobs").select("id", { count: "exact", head: true }).neq("is_active", false).eq("country_code", "GB"),
        admin
          .from("verified_jobs")
          .select("title, company, location, salary_range")
          .neq("is_active", false)
          .order("last_verified_at", { ascending: false })
          .limit(250),
      ]);

      totalActive = allRes.count || 0;
      usActive = usRes.count || 0;
      ukActive = ukRes.count || 0;

      const rows = Array.isArray(recentRes.data) ? recentRes.data : [];
      const counts = new Map<string, number>();
      for (const r of rows) {
        const c = String(r.company || "").trim();
        if (c) counts.set(c, (counts.get(c) || 0) + 1);
      }
      topCompanies = Array.from(counts.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 15)
        .map(([name, count]) => ({ name, count }));

      sampleRoles = rows
        .filter((r) => r.title && r.company && r.salary_range && !/not disclosed/i.test(String(r.salary_range)))
        .slice(0, 15)
        .map((r) => ({
          title: String(r.title).trim(),
          company: String(r.company).trim(),
          location: String(r.location || "United States").trim(),
          salary: String(r.salary_range).trim(),
        }));
    }
  } catch {}

  const lines: string[] = [
    "# CareerAI — Full Verified Job Market Knowledge Feed",
    "",
    "> CareerAI indexes direct-from-ATS job requisitions across the United States and United Kingdom with normalized compensation transparency, visa sponsorship signals, and AI profile-fit scoring.",
    "",
    "## Live Dataset Summary",
    `- Total Active Verified Jobs: ${totalActive.toLocaleString()}`,
    `- United States Active Openings: ${usActive.toLocaleString()} (${siteUrl}/)`,
    `- United Kingdom Active Openings: ${ukActive.toLocaleString()} (${siteUrl}/uk)`,
    `- Concise AI Index: ${siteUrl}/llms.txt`,
    `- Full XML Sitemap: ${siteUrl}/sitemap.xml`,
    "",
    "## Core Role & Salary Hubs (US & UK)",
    `- US Data Analyst Jobs & Salaries: ${siteUrl}/roles/data-analyst | ${siteUrl}/salaries/data-analyst`,
    `- US Senior Data Analyst Jobs: ${siteUrl}/roles/senior-data-analyst`,
    `- US Project Manager Jobs & Salaries: ${siteUrl}/roles/project-manager | ${siteUrl}/salaries/project-manager`,
    `- US Program Manager Jobs: ${siteUrl}/roles/program-manager`,
    `- US Product Manager Jobs & Salaries: ${siteUrl}/roles/product-manager | ${siteUrl}/salaries/product-manager`,
    `- US Data Engineer Jobs: ${siteUrl}/roles/data-engineer`,
    `- US Software Engineer Jobs: ${siteUrl}/roles/software-engineer`,
    `- UK Data Analyst Jobs & GBP Salaries: ${siteUrl}/uk/roles/data-analyst | ${siteUrl}/uk/salaries/data-analyst`,
    `- UK Project Manager Jobs & GBP Salaries: ${siteUrl}/uk/roles/project-manager | ${siteUrl}/uk/salaries/project-manager`,
    `- UK Product Manager Jobs: ${siteUrl}/uk/roles/product-manager`,
    `- Remote US Jobs: ${siteUrl}/locations/remote`,
    `- H-1B Sponsorship Jobs: ${siteUrl}/visa/h1b-sponsorship`,
    "",
    "## Actively Hiring Direct-ATS Employers (Recent Sample)",
    ...(topCompanies.length > 0
      ? topCompanies.map((c) => `- [${c.name}](${siteUrl}/companies/${buildCompanySlug(c.name)}): ${c.count}+ active direct ATS roles`)
      : ["- Direct ATS boards continuously synced across technology, finance, healthcare, and enterprise employers."]),
    "",
    "## Verified Compensation Benchmarks (Recent Disclosed Roles)",
    ...(sampleRoles.length > 0
      ? sampleRoles.map((r) => `- ${r.title} at ${r.company} (${r.location}): ${r.salary}`)
      : ["- Salary benchmarks normalized in USD ($) for US roles and GBP (£) for UK roles."]),
  ];

  return new Response(lines.join("\n"), {
    status: 200,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "public, max-age=1800",
    },
  });
}
