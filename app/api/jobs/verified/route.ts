import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

export const dynamic = "force-dynamic";

const LIST_COLUMNS = [
  "id",
  "req_id",
  "title",
  "company",
  "location",
  "url",
  "score",
  "is_remote",
  "miles_from_home",
  "work_mode",
  "zone",
  "sponsorship_status",
  "sponsorship_code",
  "posted_label",
  "last_date",
  "salary_range",
  "source",
  "is_active",
  "applied",
  "first_seen_at",
  "last_verified_at",
  "slug",
  "city",
  "state",
  "country_code",
  "experience_level",
  "date_posted",
  "job_type",
  "view_count",
  "country"
].join(",");

export async function GET(req: NextRequest) {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL || "";
  const supabaseKey =
    process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "";

  if (!supabaseUrl || !supabaseKey) {
    return NextResponse.json({ error: "Supabase credentials missing" }, { status: 500 });
  }

  const includeExpired = req.nextUrl.searchParams.get("includeExpired") === "1";
  const pageParam = Math.max(0, Number(req.nextUrl.searchParams.get("page") || "0") || 0);
  const limitParam = Math.min(2000, Math.max(200, Number(req.nextUrl.searchParams.get("limit") || "1500") || 1500));

  const supabase = createClient(supabaseUrl, supabaseKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const allRows: any[] = [];
  const startOffset = pageParam * limitParam;
  const endOffset = startOffset + limitParam - 1;

  for (let from = startOffset; from <= endOffset; from += 1000) {
    const to = Math.min(endOffset, from + 999);
    let q = supabase
      .from("verified_jobs")
      .select(LIST_COLUMNS)
      .order("first_seen_at", { ascending: false, nullsFirst: false })
      .range(from, to);
    if (!includeExpired) q = q.eq("is_active", true);

    const { data, error } = await q;
    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }
    if (!data || data.length === 0) break;
    allRows.push(...data);
    if (data.length < to - from + 1) break;
  }

  const now = Date.now();
  const enriched = allRows.map((job, idx) => {
    const seenMs = job.first_seen_at ? Date.parse(job.first_seen_at) : now;
    const hoursOld = Math.max(1, Math.round((now - seenMs) / 3600000));
    return {
      ...job,
      rank: startOffset + idx + 1,
      hours_old: hoursOld,
      is_under_24h: hoursOld <= 24,
      is_under_48h: hoursOld <= 48,
      is_expiring_soon: Boolean(job.last_date && /closes in [0-7]d|closing soon/i.test(job.last_date))
    };
  });

  return NextResponse.json(enriched, {
    headers: { "Cache-Control": "public, s-maxage=60, stale-while-revalidate=120" }
  });
}
