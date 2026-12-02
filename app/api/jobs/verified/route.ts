import { NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

const FAST_VERIFIED_COLUMNS = [
  "id",
  "req_id",
  "title",
  "description",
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

export async function GET() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL;
  const supabaseKey =
    (Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY)
      ? process.env.SUPABASE_SERVICE_ROLE_KEY
      : process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) || "";

  if (!supabaseUrl || !supabaseKey) {
    return NextResponse.json({ error: "Supabase credentials missing" }, { status: 500 });
  }

  const supabase = createServiceClient();
  const allRows: any[] = [];
  const pageSize = 1000;
  const maxRows = 15000;
  const concurrency = 4;

  for (let batchStart = 0; batchStart < maxRows; batchStart += pageSize * concurrency) {
    const offsets = Array.from({ length: concurrency }, (_, i) => batchStart + i * pageSize).filter(
      (o) => o < maxRows
    );

    const results = await Promise.all(
      offsets.map((from) =>
        supabase
          .from("verified_jobs")
          .select(FAST_VERIFIED_COLUMNS)
          .order("first_seen_at", { ascending: false, nullsFirst: false })
          .range(from, from + pageSize - 1)
      )
    );

    let reachedEnd = false;
    for (const { data, error } of results) {
      if (error) {
        return NextResponse.json({ error: error.message }, { status: 500 });
      }
      if (!data || data.length === 0) {
        reachedEnd = true;
        break;
      }
      allRows.push(...data);
      if (data.length < pageSize) {
        reachedEnd = true;
        break;
      }
    }
    if (reachedEnd) break;
  }

  const now = Date.now();
  const enriched = allRows.map((job, idx) => {
    const seenMs = job.first_seen_at ? Date.parse(job.first_seen_at) : now;
    const hoursOld = Math.max(1, Math.round((now - seenMs) / 3600000));
    return {
      ...job,
      rank: idx + 1,
      hours_old: hoursOld,
      is_under_24h: hoursOld <= 24,
      is_under_48h: hoursOld <= 48,
      is_expiring_soon: Boolean(job.last_date && /closes in [0-7]d|closing soon/i.test(job.last_date))
    };
  });

  return NextResponse.json(enriched, { headers: { "Cache-Control": "public, s-maxage=300, stale-while-revalidate=600" } });
}
