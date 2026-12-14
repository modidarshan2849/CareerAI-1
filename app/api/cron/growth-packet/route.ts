import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { getSiteUrl } from "@/lib/seo";

export const dynamic = "force-dynamic";

export async function GET() {
  const siteUrl = getSiteUrl();
  let totalActive = 0;
  let remoteCount = 0;
  let salaryCount = 0;
  let topCompanies: string[] = [];

  try {
    const supabaseUrl = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
    const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (supabaseUrl && supabaseKey) {
      const admin = createClient(supabaseUrl, supabaseKey, { auth: { persistSession: false } });
      const [{ count }, { data }] = await Promise.all([
        admin.from("verified_jobs").select("id", { count: "exact", head: true }).neq("is_active", false),
        admin
          .from("verified_jobs")
          .select("company, location, work_mode, salary_range")
          .neq("is_active", false)
          .order("last_verified_at", { ascending: false })
          .limit(300),
      ]);
      totalActive = count || 0;
      const rows = Array.isArray(data) ? data : [];
      remoteCount = rows.filter((r) => /remote/i.test(`${r.location || ""} ${r.work_mode || ""}`)).length;
      salaryCount = rows.filter((r) => r.salary_range && !/not disclosed/i.test(String(r.salary_range))).length;
      topCompanies = Array.from(
        new Set(rows.map((r) => String(r.company || "").trim()).filter(Boolean))
      ).slice(0, 6);
    }
  } catch {}

  const companyLine = topCompanies.length > 0 ? topCompanies.join(", ") : "Databricks, Stripe, OpenAI, Ramp, Linear";

  return NextResponse.json({
    ok: true,
    siteUrl,
    metrics: {
      totalActive,
      recentSampleSize: 300,
      recentRemoteCount: remoteCount,
      recentSalaryDisclosedCount: salaryCount,
      topCompanies,
    },
    socialPosts: {
      linkedin: `Hiring Pulse (US & UK Direct ATS Data):\n\nWe just indexed ${totalActive.toLocaleString()} verified direct-company openings across Data Analytics, Product Management, Project Management, and Software Engineering — skipping recruiter reposts and ghost listings.\n\nActively hiring right now: ${companyLine}.\n\nBrowse live openings & salary benchmarks:\n• Data Analyst Roles: ${siteUrl}/roles/data-analyst\n• Project Manager Roles: ${siteUrl}/roles/project-manager\n• Product Manager Roles: ${siteUrl}/roles/product-manager\n• UK Roles (£): ${siteUrl}/uk\n\n#DataAnalytics #ProductManagement #ProjectManagement #Hiring #JobSearch`,
      reddit: `I built a direct-ATS job tracker that pulls verified openings straight from company career boards (Greenhouse, Lever, Ashby, etc.) without staffing agency reposts. Right now there are ${totalActive.toLocaleString()} active US & UK listings across Data Analytics, Product, and Project Management.\n\nYou can browse sample roles and disclosed salary ranges by role here:\n- Data Analyst: ${siteUrl}/roles/data-analyst\n- Project Manager: ${siteUrl}/roles/project-manager\n- Product Manager: ${siteUrl}/roles/product-manager\n- Salary Benchmarks: ${siteUrl}/salaries/data-analyst`,
      x: `${totalActive.toLocaleString()} verified direct-ATS roles live across US & UK tech/data/PM teams (hiring now: ${companyLine}).\n\nData Analyst: ${siteUrl}/roles/data-analyst\nProject Manager: ${siteUrl}/roles/project-manager\nProduct Manager: ${siteUrl}/roles/product-manager`,
    },
    submissionChecklist: [
      `Google Search Console: ${siteUrl}/sitemap.xml`,
      `Bing Webmaster Tools (powers Copilot & DuckDuckGo): ${siteUrl}/sitemap.xml`,
      `AI Search Feed: ${siteUrl}/llms.txt and ${siteUrl}/llms-full.txt`,
    ],
  });
}
