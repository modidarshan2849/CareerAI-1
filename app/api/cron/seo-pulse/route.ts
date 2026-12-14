import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { pingIndexNow } from "@/lib/indexNow";
import { buildJobSlug } from "@/lib/jobSlug";

const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL || "https://careerai.careerai-intel.workers.dev").replace(/\/$/, "");

export async function GET(req: NextRequest) {
  try {
    const supabaseUrl = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
    const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

    const hubUrls = [
      `${SITE_URL}/`,
      `${SITE_URL}/uk`,
      `${SITE_URL}/companies`,
      `${SITE_URL}/roles/data-analyst`,
      `${SITE_URL}/roles/senior-data-analyst`,
      `${SITE_URL}/roles/project-manager`,
      `${SITE_URL}/roles/program-manager`,
      `${SITE_URL}/roles/product-manager`,
      `${SITE_URL}/uk/roles/data-analyst`,
      `${SITE_URL}/uk/roles/project-manager`,
      `${SITE_URL}/salaries/data-analyst`,
      `${SITE_URL}/salaries/project-manager`,
      `${SITE_URL}/uk/salaries/data-analyst`,
      `${SITE_URL}/locations/remote`,
      `${SITE_URL}/locations/virginia`,
      `${SITE_URL}/skills/sql`,
      `${SITE_URL}/skills/snowflake`,
      `${SITE_URL}/visa/h1b-sponsorship`,
    ];

    let jobUrls: string[] = [];
    if (supabaseUrl && serviceKey) {
      const supabase = createClient(supabaseUrl, serviceKey);
      const { data } = await supabase
        .from("verified_jobs")
        .select("id, title, company, location, country_code, is_remote")
        .neq("is_active", false)
        .order("last_verified_at", { ascending: false })
        .limit(80);

      if (Array.isArray(data)) {
        jobUrls = data.map((row) => {
          const slug = buildJobSlug(row);
          const isUk = /\b(united kingdom|\buk\b|london|manchester|birmingham|bristol|edinburgh)\b/i.test(
            `${row.location || ""} ${row.country_code || ""}`
          );
          return isUk ? `${SITE_URL}/uk/jobs/${slug}` : `${SITE_URL}/jobs/${slug}`;
        });
      }
    }

    const batch = Array.from(new Set([...hubUrls, ...jobUrls])).slice(0, 100);
    const indexNowRes = await pingIndexNow(batch);

    return NextResponse.json({
      ok: true,
      hubUrlsCount: hubUrls.length,
      jobUrlsCount: jobUrls.length,
      submittedTotal: batch.length,
      indexNow: indexNowRes,
      timestamp: new Date().toISOString(),
    });
  } catch (err: any) {
    return NextResponse.json(
      { ok: false, error: err?.message || String(err) },
      { status: 500 }
    );
  }
}
