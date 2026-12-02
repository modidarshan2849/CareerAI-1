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
  "last_date",
  "salary_range",
  "source",
  "is_active",
  "applied",
  "first_seen_at",
  "last_verified_at",
  "state",
  "country_code",
  "job_type",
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
  const limitParam = Math.min(2500, Math.max(200, Number(req.nextUrl.searchParams.get("limit") || "2000") || 2000));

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
      .order("id", { ascending: true })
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

  return NextResponse.json(allRows, {
    headers: { "Cache-Control": "public, s-maxage=60, stale-while-revalidate=120" }
  });
}
