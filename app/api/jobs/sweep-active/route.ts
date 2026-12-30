import { isQaOrJunkJob } from "@/lib/gateHardening";
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { verifyLiveJobStatus } from "@/lib/jobValidator";
import { pingIndexNow } from "@/lib/indexNow";
import { markJobsInactiveInFailoverKv, unmarkJobsInactiveInFailoverKv } from "@/lib/jobsFailoverLane";

export const dynamic = "force-dynamic";

async function runSweep(req: NextRequest) {
  const supabaseUrl = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!supabaseUrl || !supabaseKey) {
    return NextResponse.json({ ok: false, error: "Missing Supabase credentials" }, { status: 500 });
  }

  const admin = createClient(supabaseUrl, supabaseKey, { auth: { persistSession: false } });
  const nowIso = new Date().toISOString();
  const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL || "https://careerai.careerai-intel.workers.dev").replace(/\/$/, "");

  const urlObj = new URL(req.url);
  const limitParam = Math.min(30, Math.max(5, Number(urlObj.searchParams.get("limit") || 8)));

  let activeChecked = 0;
  let newlyExpired = 0;
  let inactiveChecked = 0;
  let reactivatedCount = 0;
  const expiredUrls: string[] = [];
  const t0 = Date.now();
  let passAMs = 0;
  let passBMs = 0;
  const newlyExpiredIds: Array<string | number> = [];
  const reactivatedIds: Array<string | number> = [];

  try {
    const withTimeout = <T,>(p: Promise<T>, ms = 4000): Promise<T> =>
      Promise.race([
        p,
        new Promise<T>((_, reject) => setTimeout(() => reject(new Error("timeout")), ms)),
      ]);

    // Pass A: Re-verify oldest-checked active jobs in parallel (only expire on confirmed CLOSED)
    const { data: activeRows } = await admin
      .from("verified_jobs")
      .select("id, slug, url, country_code")
      .eq("is_active", true)
      .order("last_verified_at", { ascending: true, nullsFirst: true })
      .limit(Math.min(Number(limitParam) || 8, 8));

    await Promise.allSettled(
      (activeRows || []).map(async (row) => {
        if (!row?.url) return;
        activeChecked += 1;
        const res = await withTimeout(verifyLiveJobStatus(row.url), 4000).catch(() => ({ status: "UNKNOWN" as const }));
        if (res.status === "CLOSED") {
          await admin
            .from("verified_jobs")
            .update({ is_active: false, last_verified_at: nowIso })
            .eq("id", row.id);
          newlyExpired += 1;
          if (row.id !== undefined && row.id !== null) newlyExpiredIds.push(row.id);
          if (row.slug) {
            const cc = String((row as any).country_code || "").toUpperCase();
            const jobPath = cc === "GB" || cc === "UK" ? "/uk/jobs/" : "/jobs/";
            expiredUrls.push(`${siteUrl}${jobPath}${row.slug}`);
          }
        } else {
          await admin
            .from("verified_jobs")
            .update({ last_verified_at: nowIso })
            .eq("id", row.id);
        }
      })
    );

    passAMs = Date.now() - t0;
    const tB = Date.now();
    // Pass B: Bulk False-Expiry Recovery in parallel on recently-expired inactive jobs
    const { data: inactiveRows } = await admin
      .from("verified_jobs")
      .select("id, slug, url, title, company, description")
      .eq("is_active", false)
      .order("last_verified_at", { ascending: false, nullsFirst: true })
      .limit(Math.min(Number(limitParam) || 8, 8));

    await Promise.allSettled(
      (inactiveRows || []).map(async (row) => {
        if (!row?.url || !/^https?:\/\//i.test(row.url)) return;
        if (isQaOrJunkJob(row)) return;
        inactiveChecked += 1;
        const res = await withTimeout(verifyLiveJobStatus(row.url), 4000).catch(() => ({ status: "UNKNOWN" as const }));
        if (res.status === "OPEN") {
          await admin
            .from("verified_jobs")
            .update({ is_active: true, last_verified_at: nowIso })
            .eq("id", row.id);
          reactivatedCount += 1;
          if (row.id !== undefined && row.id !== null) reactivatedIds.push(row.id);
        } else {
          await admin
            .from("verified_jobs")
            .update({ last_verified_at: nowIso })
            .eq("id", row.id);
        }
      })
    );

    passBMs = Date.now() - tB;
    if (newlyExpiredIds.length > 0) {
      await markJobsInactiveInFailoverKv(newlyExpiredIds).catch(() => {});
    }
    if (reactivatedIds.length > 0) {
      await unmarkJobsInactiveInFailoverKv(reactivatedIds).catch(() => {});
    }
    if (expiredUrls.length > 0) {
      await pingIndexNow(expiredUrls).catch(() => {});
    }

    await admin.from("api_usage_logs").insert({
      provider: "self_improving_loop",
      endpoint: JSON.stringify({
        gateFixed: reactivatedCount,
        gateDeactivated: newlyExpired,
        staleChecked: activeChecked + inactiveChecked,
        staleExpired: newlyExpired,
        reactivated: reactivatedCount,
        indexNowRemoved: expiredUrls.length,
      }).slice(0, 120),
      units_used: activeChecked + inactiveChecked || 1,
      unit_type: "sweep",
      status_code: 200,
      created_at: nowIso,
    });

    return NextResponse.json({
      ok: true,
      activeChecked,
      newlyExpired,
      inactiveChecked,
      reactivatedCount,
      indexNowNotified: expiredUrls.length,
      timestamp: nowIso,
      timingsMs: { passA: passAMs, passB: passBMs, total: Date.now() - t0 },
    });
  } catch (err: any) {
    return NextResponse.json({ ok: false, error: err?.message || "Sweep failed" }, { status: 500 });
  }
}

export async function GET(req: NextRequest) {
  return runSweep(req);
}

export async function POST(req: NextRequest) {
  return runSweep(req);
}
