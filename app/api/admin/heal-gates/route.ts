import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { sanitizeAndValidateJob, isInvalidOrMismatchedJobUrl, detectJobCountry, applyCurrencyForCountry } from "@/lib/jobHygiene";
import { isValidJobMetadata } from "@/lib/jobValidator";
import { pingIndexNow } from "@/lib/indexNow";

export const dynamic = "force-dynamic";

async function executeFullAppHeal(req: NextRequest) {
  const supabaseUrl = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!supabaseUrl || !supabaseKey) {
    return NextResponse.json({ ok: false, error: "Missing Supabase credentials" }, { status: 500 });
  }

  const admin = createClient(supabaseUrl, supabaseKey, { auth: { persistSession: false } });
  const nowIso = new Date().toISOString();
  const origin = new URL(req.url).origin;
  const authHeader = req.headers.get("authorization") || (process.env.CRON_SECRET ? `Bearer ${process.env.CRON_SECRET}` : "");
  const reqHeaders: Record<string, string> = authHeader ? { Authorization: authHeader } : {};

  let hygieneRepaired = 0;
  let hygieneBlocked = 0;

  try {
    const { data: activeSample } = await admin
      .from("verified_jobs")
      .select("id, title, company, location, url, description, work_mode, job_type, salary_range, sponsorship_status, country_code, is_active")
      .eq("is_active", true)
      .order("last_verified_at", { ascending: true, nullsFirst: true })
      .limit(35);

    for (const row of activeSample || []) {
      const cleaned = sanitizeAndValidateJob(row);
      const validMeta = isValidJobMetadata({
        title: cleaned.title,
        company: cleaned.company,
        url: cleaned.url,
        description: cleaned.description,
      });
      const badUrl = isInvalidOrMismatchedJobUrl({
        title: cleaned.title,
        company: cleaned.company,
        url: cleaned.url,
      });

      if (!validMeta || badUrl || cleaned.is_active === false) {
        await admin
          .from("verified_jobs")
          .update({ is_active: false, last_verified_at: nowIso })
          .eq("id", row.id);
        hygieneBlocked += 1;
      } else {
        const country = detectJobCountry(cleaned.location, row.country_code);
        const formattedSalary = cleaned.salary_range
          ? applyCurrencyForCountry(cleaned.salary_range, country)
          : cleaned.salary_range;
        await admin
          .from("verified_jobs")
          .update({
            title: cleaned.title,
            company: cleaned.company,
            location: cleaned.location,
            work_mode: cleaned.work_mode,
            job_type: cleaned.job_type,
            salary_range: formattedSalary,
            sponsorship_status: cleaned.sponsorship_status,
            last_verified_at: nowIso,
          })
          .eq("id", row.id);
        hygieneRepaired += 1;
      }
    }

    const [sweepRes, ingestRes, portfolioRes] = await Promise.all([
      fetch(`${origin}/api/jobs/sweep-active?limit=20`, { method: "POST", headers: reqHeaders }).then((r) => r.json().catch(() => null)).catch(() => null),
      fetch(`${origin}/api/cron/ingest`, { method: "POST", headers: reqHeaders }).then((r) => r.json().catch(() => null)).catch(() => null),
      fetch(`${origin}/api/jobs/sync-portfolio`, { method: "POST", headers: reqHeaders }).then((r) => r.json().catch(() => null)).catch(() => null),
    ]);

    const siteBase = (process.env.NEXT_PUBLIC_SITE_URL || "https://careerai.careerai-intel.workers.dev").replace(/\/$/, "");
    await pingIndexNow([`${siteBase}/`, `${siteBase}/search`, `${siteBase}/companies`, `${siteBase}/sitemap.xml`]).catch(() => {});

    await admin.from("api_usage_logs").insert([
      {
        provider: "plan_b_heartbeat",
        endpoint: `auto-heal:ok|rep:${hygieneRepaired}|blk:${hygieneBlocked}`,
        units_used: 1,
        unit_type: "heal",
        status_code: 200,
        created_at: nowIso,
      },
      {
        provider: "self_improving_loop",
        endpoint: JSON.stringify({
          gateFixed: hygieneRepaired + Number(sweepRes?.reactivatedCount || 0),
          gateDeactivated: hygieneBlocked + Number(sweepRes?.newlyExpired || 0),
          staleChecked: Number(sweepRes?.activeChecked || 0) + Number(sweepRes?.inactiveChecked || 0),
          staleExpired: Number(sweepRes?.newlyExpired || 0),
          indexNowRemoved: Number(sweepRes?.indexNowNotified || 0),
        }).slice(0, 120),
        units_used: hygieneRepaired + hygieneBlocked || 1,
        unit_type: "heal",
        status_code: 200,
        created_at: nowIso,
      },
    ]);

    return NextResponse.json({
      ok: true,
      healedAllGates: true,
      hygieneRepaired,
      hygieneBlocked,
      sweep: sweepRes,
      ingest: ingestRes ? { ok: ingestRes.ok, insertedCount: ingestRes.insertedCount } : null,
      portfolioSync: portfolioRes ? { ok: portfolioRes.ok } : null,
      timestamp: nowIso,
    });
  } catch (err: any) {
    return NextResponse.json({ ok: false, error: err?.message || "Auto-heal failed" }, { status: 500 });
  }
}

export async function GET(req: NextRequest) {
  return executeFullAppHeal(req);
}

export async function POST(req: NextRequest) {
  return executeFullAppHeal(req);
}
