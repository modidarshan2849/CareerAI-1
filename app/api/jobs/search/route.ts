import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const q = (searchParams.get("q") || "").trim();
  const offset = Math.max(0, Number(searchParams.get("offset") || 0));
  const limit = Math.min(200, Math.max(10, Number(searchParams.get("limit") || 100)));

  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "";
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "";
  const sb = createClient(url, key, { auth: { persistSession: false } });

  let query = sb
    .from("verified_jobs")
    .select("*", { count: "exact" })
    .or("is_active.eq.true,is_active.is.null")
    .order("first_seen_at", { ascending: false, nullsFirst: false })
    .range(offset, offset + limit - 1);

  if (q) {
    const safe = q.replace(/[%_,()]/g, " ").trim();
    query = query.or(`title.ilike.%${safe}%,company.ilike.%${safe}%,location.ilike.%${safe}%,req_id.ilike.%${safe}%`);
  }

  const { data, count, error } = await query;
  if (error) {
    return NextResponse.json({ jobs: [], total: 0, error: error.message }, { status: 500 });
  }

  const jobs = (data || []).map((row: Record<string, unknown>) => ({
    ...row,
    description: row.description ? String(row.description).slice(0, 2200) : ""
  }));

  return NextResponse.json({ jobs, total: count ?? jobs.length });
}
