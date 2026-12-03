import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { deduplicateJobRows, type DeduplicableJob } from "@/lib/jobDeduplication";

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
  const expiredOnly = req.nextUrl.searchParams.get("expiredOnly") === "1";
  const pageParam = Math.max(0, Number(req.nextUrl.searchParams.get("page") || "0") || 0);
  const limitParam = Math.min(1000, Math.max(100, Number(req.nextUrl.searchParams.get("limit") || "1000") || 1000));

  const supabase = createClient(supabaseUrl, supabaseKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const from = pageParam * limitParam;
  const to = from + limitParam - 1;

  let q = supabase
    .from("verified_jobs")
    .select(LIST_COLUMNS);

  if (expiredOnly) {
    q = q
      .eq("is_active", false)
      .order("last_verified_at", { ascending: false, nullsFirst: false })
      .order("id", { ascending: true })
      .range(from, to);
  } else {
    q = q
      .order("first_seen_at", { ascending: false, nullsFirst: false })
      .order("id", { ascending: true })
      .range(from, to);
    if (!includeExpired) q = q.eq("is_active", true);
  }

  const { data, error } = await q;
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const deduped = deduplicateJobRows((data || []) as unknown as DeduplicableJob[]);
  return NextResponse.json(deduped, {
    headers: { "Cache-Control": "public, s-maxage=120, stale-while-revalidate=300" }
  });
}
