import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { verifyJobLiveness } from "@/lib/livenessVerifier";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

async function runSweep(limit: number) {
  const supabase = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  );

  const { data: rows, error } = await supabase
    .from("verified_jobs")
    .select("id, url, failed_checks")
    .eq("is_active", true)
    .order("last_verified_at", { ascending: true, nullsFirst: true })
    .limit(limit);

  if (error) {
    return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
  }

  const candidates = rows || [];
  const nowIso = new Date().toISOString();

  let liveCount = 0;
  let closedImmediate = 0;
  let strikeOneCount = 0;
  let strikeTwoDeactivated = 0;

  const CONCURRENCY = 15;
  for (let i = 0; i < candidates.length; i += CONCURRENCY) {
    const batch = candidates.slice(i, i + CONCURRENCY);
    await Promise.all(
      batch.map(async (row) => {
        const result = await verifyJobLiveness(row.url || "");
        const prevStrikes = Number(row.failed_checks || 0);

        if (result.status === "LIVE") {
          liveCount++;
          await supabase
            .from("verified_jobs")
            .update({ failed_checks: 0, last_verified_at: nowIso })
            .eq("id", row.id);
        } else if (result.status === "CONFIRMED_CLOSED") {
          closedImmediate++;
          await supabase
            .from("verified_jobs")
            .update({ is_active: false, failed_checks: prevStrikes + 1, last_verified_at: nowIso })
            .eq("id", row.id);
        } else {
          const nextStrikes = prevStrikes + 1;
          if (nextStrikes >= 2) {
            strikeTwoDeactivated++;
            await supabase
              .from("verified_jobs")
              .update({ is_active: false, failed_checks: nextStrikes, last_verified_at: nowIso })
              .eq("id", row.id);
          } else {
            strikeOneCount++;
            await supabase
              .from("verified_jobs")
              .update({ failed_checks: nextStrikes, last_verified_at: nowIso })
              .eq("id", row.id);
          }
        }
      })
    );
  }

  return NextResponse.json({
    ok: true,
    swept: candidates.length,
    liveCount,
    closedImmediate,
    strikeOneTransient: strikeOneCount,
    strikeTwoDeactivated,
    timestamp: nowIso,
  });
}

export async function GET(req: NextRequest) {
  const limit = Math.min(500, Math.max(10, Number(req.nextUrl.searchParams.get("limit") || 200)));
  return runSweep(limit);
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const limit = Math.min(500, Math.max(10, Number(body?.limit || 200)));
  return runSweep(limit);
}
