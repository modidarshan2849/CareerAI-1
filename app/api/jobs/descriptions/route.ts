import { NextRequest, NextResponse } from "next/server";

export const dynamic = "force-dynamic";

const MAX_BATCH_IDS = 30;

export async function GET(req: NextRequest) {
  const rawIds = req.nextUrl.searchParams.get("ids") || "";
  const ids = Array.from(
    new Set(
      rawIds
        .split(",")
        .map((id) => id.trim())
        .filter((id) => /^[A-Za-z0-9_-]{4,80}$/.test(id))
    )
  ).slice(0, MAX_BATCH_IDS);

  if (ids.length === 0) {
    return NextResponse.json({ items: {} }, { headers: { "cache-control": "private, max-age=60" } });
  }

  const sbUrl = (process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL || "").replace(/\/$/, "");
  const sbKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "";
  if (!sbUrl || !sbKey) {
    return NextResponse.json({ items: {} }, { status: 500 });
  }

  const selectCols = "id,description,salary_range,sponsorship_code,sponsorship_status,state,slug,is_active,work_mode,job_type";
  const inClause = ids.map((id) => `"${id.replace(/"/g, "")}"`).join(",");
  const queryUrl = `${sbUrl}/rest/v1/verified_jobs?id=in.(${encodeURIComponent(inClause)})&select=${encodeURIComponent(selectCols)}`;

  try {
    const res = await fetch(queryUrl, {
      headers: {
        apikey: sbKey,
        Authorization: `Bearer ${sbKey}`,
        Accept: "application/json",
      },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) {
      return NextResponse.json({ items: {} }, { status: res.status });
    }
    const rows = await res.json();
    const items: Record<string, any> = {};
    if (Array.isArray(rows)) {
      for (const r of rows) {
        if (!r?.id) continue;
        items[String(r.id)] = {
          description: typeof r.description === "string" ? r.description : "",
          salary_range: r.salary_range ?? null,
          sponsorship_code: r.sponsorship_code ?? null,
          sponsorship_status: r.sponsorship_status ?? null,
          state: r.state ?? null,
          slug: r.slug ?? null,
          is_active: r.is_active !== false,
          work_mode: r.work_mode ?? null,
          job_type: r.job_type ?? null,
        };
      }
    }
    return NextResponse.json(
      { items },
      { headers: { "cache-control": "private, max-age=300" } }
    );
  } catch {
    return NextResponse.json({ items: {} }, { status: 504 });
  }
}
