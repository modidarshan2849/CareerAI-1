import { createClient } from "@supabase/supabase-js";
import { sanitizeAndValidateJob, isInvalidOrMismatchedJobUrl, detectJobCountry, applyCurrencyForCountry } from "@/lib/jobHygiene";
import { isValidJobMetadata, verifyLiveJobStatus } from "@/lib/jobValidator";
import { pingIndexNow } from "@/lib/indexNow";

export interface AutoHealResult {
  ok: boolean;
  healedAllGates: boolean;
  triggerSource: string;
  checkedCount: number;
  hygieneRepaired: number;
  reactivatedCount: number;
  hygieneBlocked: number;
  indexNowNotified: number;
  remindersSent: number;
  edgeHttpHealthy: boolean;
  timestamp: string;
  error?: string;
}

export async function executeFullAppHeal(options?: { triggerSource?: string }): Promise<AutoHealResult> {
  const triggerSource = options?.triggerSource || "manual";
  const supabaseUrl = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const nowIso = new Date().toISOString();

  if (!supabaseUrl || !supabaseKey) {
    return {
      ok: false,
      healedAllGates: false,
      triggerSource,
      checkedCount: 0,
      hygieneRepaired: 0,
      reactivatedCount: 0,
      hygieneBlocked: 0,
      indexNowNotified: 0,
      remindersSent: 0,
      edgeHttpHealthy: false,
      timestamp: nowIso,
      error: "Missing Supabase credentials",
    };
  }

  const admin = createClient(supabaseUrl, supabaseKey, { auth: { persistSession: false } });
  try {
    await admin.from("api_usage_logs").insert({
      provider: "heal-gates-heartbeat",
      endpoint: `/api/admin/heal-gates:${triggerSource}`,
      units_used: 1,
      unit_type: "heartbeat",
      user_id: "system_auto_heal",
    });
  } catch {}

  try {
    const cutoffIso = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
    await admin.from("api_usage_logs").delete().lt("created_at", cutoffIso);
  } catch {}

  let hygieneRepaired = 0;
  let hygieneBlocked = 0;
  let reactivatedCount = 0;
  let checkedCount = 0;
  let remindersSent = 0;
  let edgeHttpHealthy = true;
  const expiredUrls: string[] = [];
  const activeUrls: string[] = [];

  try {
    const siteBase = (process.env.NEXT_PUBLIC_SITE_URL || "https://careerai.careerai-intel.workers.dev").replace(/\/$/, "");

    // Gate 20 Edge HTTP verification (robots.txt & llms.txt)
    try {
      const [robRes, llmsRes] = await Promise.all([
        fetch(`${siteBase}/robots.txt`, { headers: { "x-health-gate": "1", "User-Agent": "CareerAI-HealthGate/1.0" }, signal: AbortSignal.timeout(5000) }).catch(() => null),
        fetch(`${siteBase}/llms.txt`, { headers: { "x-health-gate": "1", "User-Agent": "CareerAI-HealthGate/1.0" }, signal: AbortSignal.timeout(5000) }).catch(() => null),
      ]);
      edgeHttpHealthy = Boolean(robRes?.ok && llmsRes?.ok);
    } catch {
      edgeHttpHealthy = false;
    }

    // Pass A: Hygiene repair & dead-URL quarantine on oldest-verified active jobs
    const { data: activeSample } = await admin
      .from("verified_jobs")
      .select("id, slug, title, company, location, url, description, work_mode, job_type, salary_range, sponsorship_status, country_code, is_active")
      .eq("is_active", true)
      .order("last_verified_at", { ascending: true, nullsFirst: true })
      .limit(45);

    for (const row of activeSample || []) {
      checkedCount += 1;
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
        if (row.slug) expiredUrls.push(`${siteBase}/jobs/${row.slug}`);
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
        if (row.slug && activeUrls.length < 100) activeUrls.push(`${siteBase}/jobs/${row.slug}`);
        hygieneRepaired += 1;
      }
    }

    // Pass B: Recover false-expired jobs whose live ATS posting is still OPEN
    const { data: inactiveSample } = await admin
      .from("verified_jobs")
      .select("id, url")
      .eq("is_active", false)
      .order("last_verified_at", { ascending: false, nullsFirst: true })
      .limit(35);

    for (const item of inactiveSample || []) {
      if (!item?.url || !/^https?:\/\//i.test(item.url)) continue;
      checkedCount += 1;
      const liveCheck = await verifyLiveJobStatus(item.url);
      if (liveCheck.status === "OPEN") {
        await admin
          .from("verified_jobs")
          .update({ is_active: true, last_verified_at: nowIso })
          .eq("id", item.id);
        reactivatedCount += 1;
      }
    }

    // Pass C: Automated verification reminders for unverified users (throttled once every 48h)
    try {
      const resendKey = process.env.RESEND_API_KEY;
      if (resendKey && process.env.SUPABASE_SERVICE_ROLE_KEY) {
        const { data: authUsersData } = await admin.auth.admin.listUsers({ page: 1, perPage: 100 });
        const unverified = (authUsersData?.users || []).filter((u: any) => u?.email && !u?.email_confirmed_at);
        const cutoffIso = new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString();
        const { data: recentSent } = await admin
          .from("api_usage_logs")
          .select("endpoint")
          .eq("provider", "verify_reminder_email")
          .gte("created_at", cutoffIso)
          .limit(200);
        const alreadyEmailed = new Set((recentSent || []).map((r: any) => String(r?.endpoint || "").toLowerCase()));

        for (const u of unverified.slice(0, 10)) {
          const email = String(u.email).trim().toLowerCase();
          if (!email || alreadyEmailed.has(email)) continue;
          const mailRes = await fetch("https://api.resend.com/emails", {
            method: "POST",
            headers: {
              Authorization: `Bearer ${resendKey}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              from: process.env.RESEND_FROM_EMAIL || "CareerAI <onboarding@resend.dev>",
              to: [email],
              subject: "Action Required: Verify your email to unlock CareerAI alerts & tailored resumes",
              html: `<p>Hi,</p><p>Your CareerAI account is still <strong>Unverified</strong>. Please sign in and verify your email address at <a href="${siteBase}/login">${siteBase}/login</a> so we can send verified role matches and resume exports.</p>`,
            }),
          }).catch(() => null);
          if (mailRes && mailRes.ok) {
            remindersSent += 1;
            await admin.from("api_usage_logs").insert({
              provider: "verify_reminder_email",
              endpoint: email.slice(0, 120),
              units_used: 1,
              unit_type: "email",
              status_code: 200,
              created_at: nowIso,
            });
          }
        }
      }
    } catch {}

    await pingIndexNow([
      `${siteBase}/`,
      `${siteBase}/search`,
      `${siteBase}/companies`,
      `${siteBase}/sitemap.xml`,
      ...expiredUrls.slice(0, 20),
    ]).catch(() => {});

    await admin.from("api_usage_logs").insert([
      {
        provider: "plan_b_heartbeat",
        endpoint: `auto-heal:${triggerSource}|checked:${checkedCount}|rep:${hygieneRepaired}|blk:${hygieneBlocked}`,
        units_used: checkedCount || 1,
        unit_type: "heal",
        status_code: 200,
        created_at: nowIso,
      },
      {
        provider: "self_improving_loop",
        endpoint: JSON.stringify({
          gateFixed: hygieneRepaired + reactivatedCount,
          gateDeactivated: hygieneBlocked,
          staleChecked: checkedCount,
          staleExpired: hygieneBlocked,
          indexNowRemoved: expiredUrls.length,
        }).slice(0, 120),
        units_used: checkedCount || 1,
        unit_type: "heal",
        status_code: 200,
        created_at: nowIso,
      },
      {
        provider: "sweep_active",
        endpoint: `heal-sweep|checked:${checkedCount}|closed:${hygieneBlocked}`,
        units_used: checkedCount || 1,
        unit_type: "sweep",
        status_code: 200,
        created_at: nowIso,
      },
    ]);

    return {
      ok: true,
      healedAllGates: true,
      triggerSource,
      checkedCount,
      hygieneRepaired,
      reactivatedCount,
      hygieneBlocked,
      indexNowNotified: expiredUrls.length,
      remindersSent,
      edgeHttpHealthy,
      timestamp: nowIso,
    };
  } catch (err: any) {
    return {
      ok: false,
      healedAllGates: false,
      triggerSource,
      checkedCount,
      hygieneRepaired,
      reactivatedCount,
      hygieneBlocked,
      indexNowNotified: expiredUrls.length,
      remindersSent,
      edgeHttpHealthy,
      timestamp: nowIso,
      error: err?.message || "Auto-heal failed",
    };
  }
}
