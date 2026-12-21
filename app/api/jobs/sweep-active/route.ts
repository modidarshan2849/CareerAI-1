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
  const limitParam = Math.min(30, Math.max(5, Number(urlObj.searchParams.get("limit") || 15)));

  let activeChecked = 0;
  let newlyExpired = 0;
  let inactiveChecked = 0;
  let reactivatedCount = 0;
  const expiredUrls: string[] = [];
  const newlyExpiredIds: Array<string | number> = [];
  const reactivatedIds: Array<string | number> = [];

  try {
    // Pass A: Re-verify oldest-checked active jobs (only expire on confirmed CLOSED)
    const { data: activeRows } = await admin
      .from("verified_jobs")
      .select("id, slug, url, country_code")
      .eq("is_active", true)
      .order("last_verified_at", { ascending: true, nullsFirst: true })
      .limit(limitParam);

    for (const row of activeRows || []) {
      if (!row?.url) continue;
      activeChecked += 1;
      const res = await verifyLiveJobStatus(row.url);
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
    }

    // Pass B: Bulk False-Expiry Recovery on recently-expired / oldest-verified inactive jobs
    const { data: inactiveRows } = await admin
      .from("verified_jobs")
      .select("id, slug, url, title, company, description")
      .eq("is_active", false)
      .order("last_verified_at", { ascending: false, nullsFirst: true })
      .limit(limitParam);

    for (const row of inactiveRows || []) {
      if (!row?.url || !/^https?:\/\//i.test(row.url)) continue;
      if (isQaOrJunkJob(row)) continue;
      inactiveChecked += 1;
      const res = await verifyLiveJobStatus(row.url);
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
    }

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
