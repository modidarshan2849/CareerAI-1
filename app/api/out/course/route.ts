import { NextRequest, NextResponse } from "next/server";
import { AFFILIATE_COURSES } from "@/lib/affiliateCourses";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const id = req.nextUrl.searchParams.get("id") || "";
  const source = req.nextUrl.searchParams.get("src") || "courses_page";
  const course = AFFILIATE_COURSES.find((c) => c.id === id);

  if (!course) {
    return NextResponse.redirect(new URL("/courses", req.url));
  }

  const sbUrl = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const sbKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (sbUrl && sbKey) {
    fetch(`${sbUrl}/rest/v1/api_usage_logs`, {
      method: "POST",
      headers: {
        apikey: sbKey,
        Authorization: `Bearer ${sbKey}`,
        "Content-Type": "application/json",
        Prefer: "return=minimal",
      },
      body: JSON.stringify({
        provider: "affiliate_course",
        endpoint: `${course.provider}:${course.id}:${source}`.slice(0, 120),
        units_used: 1,
        unit_type: "click",
        estimated_prod_usd: 0,
        user_id: "affiliate_click",
        status_code: 302,
        created_at: new Date().toISOString(),
      }),
    }).catch(() => {});
  }

  return NextResponse.redirect(course.affiliateUrl, { status: 302 });
}
