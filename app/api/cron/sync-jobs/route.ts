import { resolveCatalogCountry } from "@/lib/unifiedCatalog";
import { executeFullAppHeal } from "@/lib/autoHealEngine";
import { pingIndexNow } from "@/lib/indexNow";
import { checkCronEgressBudget } from "@/lib/egressGuard";
import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { Resend } from "resend";
import { buildJobSlug, sanitizeJobTitle } from "@/lib/jobSlug";
import { sanitizeAndValidateJob } from "@/lib/jobHygiene";
import { isDirectJobLandingUrl, verifyLiveJobStatus, findDirectJobUrl } from "@/lib/jobValidator";

const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL || "https://careerai.careerai-intel.workers.dev").replace(/\/$/, "");

export async function GET(request: Request) {
  const cronSecret = process.env.CRON_SECRET;
  const authHeader = request.headers.get("authorization") || "";

  const isInternalCfCron = request.headers.get("x-cloudflare-cron") === "1";
  if (cronSecret && !isInternalCfCron && authHeader !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: "Unauthorized cron invocation." }, { status: 401 });
  }

  const supabaseUrl = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "";
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
  const admin = createClient(supabaseUrl, serviceKey);

  try {
    await admin.from("api_usage_logs").insert({
      provider: "plan_b_heartbeat",
      endpoint: "/api/cron/sync-jobs",
      units_used: 1,
      unit_type: "heartbeat",
      user_id: "system_auto_heal_5m",
    });
  } catch {}




  // 0. Self-Healing Stall Watchdog (45m auto-heal via GitHub Actions, 90m Resend alert)
  let watchdogStatus = "healthy";
  try {
    const { data: latestJob } = await admin
      .from("verified_jobs")
      .select("first_seen_at, last_verified_at")
      .eq("is_active", true)
      .order("first_seen_at", { ascending: false, nullsFirst: false })
      .limit(1)
      .maybeSingle();

    const lastVerifiedMs = (latestJob?.first_seen_at || latestJob?.last_verified_at) ? new Date(latestJob?.first_seen_at || latestJob?.last_verified_at).getTime() : 0;
    const staleMinutes = lastVerifiedMs ? Math.floor((Date.now() - lastVerifiedMs) / 60000) : 999;

    if (staleMinutes >= 45) {
      watchdogStatus = `stale_${staleMinutes}m`;
      const ghPat = process.env.GITHUB_PAT;
      const ghRepo = process.env.GITHUB_REPO; // e.g. "username/careerai-1"
      if (ghPat && ghRepo) {
        await fetch(`https://api.github.com/repos/${ghRepo}/actions/workflows/ats-harvester.yml/dispatches`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${ghPat}`,
            Accept: "application/vnd.github+json",
            "User-Agent": "CareerAI-Watchdog/1.0",
          },
          body: JSON.stringify({ ref: "main" }),
        }).catch(() => {});
        watchdogStatus = `auto_healed_via_github_${staleMinutes}m`;
        if (staleMinutes >= 120) {
          await fetch(`https://api.github.com/repos/${ghRepo}/actions/workflows/ingest-plan-b.yml/dispatches`, {
            method: "POST",
            headers: {
              Authorization: `Bearer ${ghPat}`,
              Accept: "application/vnd.github+json",
              "User-Agent": "CareerAI-Watchdog/1.0",
            },
            body: JSON.stringify({ ref: "main" }),
          }).catch(() => {});
        }
      }
    }

    if (staleMinutes >= 90 && cronSecret) {
      await fetch(`${siteUrl}/api/cron/ingest`, {
        method: "POST",
        headers: { Authorization: `Bearer ${cronSecret}` },
        signal: AbortSignal.timeout(15000),
      }).catch(() => {});
      watchdogStatus = `auto_healed_via_worker_ingest_${staleMinutes}m`;
    }

    if (staleMinutes >= 90 && process.env.RESEND_API_KEY && process.env.ALERT_EMAIL) {
      const { data: recentRuns } = await admin
        .from("ingestion_runs")
        .select("engine, lane, companies_synced, jobs_upserted, error_message, created_at")
        .order("created_at", { ascending: false })
        .limit(3);

      const resend = new Resend(process.env.RESEND_API_KEY);
      await resend.emails.send({
        from: "CareerAI Watchdog <alerts@careerai.app>",
        to: process.env.ALERT_EMAIL,
        subject: `[CareerAI Alert] Job ingestion stale for ${staleMinutes} minutes`,
        text: `No verified jobs have been updated in ${staleMinutes} minutes.\n\nWatchdog status: ${watchdogStatus}\n\nLast 3 ingestion runs:\n${JSON.stringify(recentRuns || [], null, 2)}`,
      }).catch(() => {});
    }
  } catch {}

  // 1. Fetch newest active roles posted in the last 24 hours and enforce hygiene
  const sinceIso = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString();
  const { data: rawRecentJobs } = await admin
    .from("verified_jobs")
    .select("id, title, company, location, city, state, salary_range, work_mode, is_remote, sponsorship_status, url, description, is_active, first_seen_at")
    .neq("is_active", false)
    .gte("first_seen_at", sinceIso)
    .order("first_seen_at", { ascending: false })
    .limit(100);

  let hygieneFixedCount = 0;
  let hygieneDeactivatedCount = 0;
  const cleanRecentJobs = [];

  for (const job of rawRecentJobs || []) {
    const cleaned = sanitizeAndValidateJob(job);
    const directUrlOk = cleaned.url ? isDirectJobLandingUrl(cleaned.url, cleaned.company || "", cleaned.title || "") : false;
    if (!directUrlOk) {
      cleaned.is_active = false;
    }
    const changed =
      cleaned.is_active !== job.is_active ||
      cleaned.title !== job.title ||
      cleaned.salary_range !== job.salary_range ||
      cleaned.description !== job.description;

    if (changed) {
      await admin
        .from("verified_jobs")
        .update({
          is_active: cleaned.is_active,
          title: cleaned.title,
          salary_range: cleaned.salary_range,
          description: cleaned.description
        })
        .eq("id", job.id);

      if (cleaned.is_active === false) {
        hygieneDeactivatedCount += 1;
        continue;
      }
      hygieneFixedCount += 1;
    }
    cleanRecentJobs.push(cleaned);
  }


  // 1b. Sample older active jobs to mark dead/closed requisitions (e.g. closed BrassRing reqs) as inactive
  let livenessCheckedCount = 0;
  let livenessExpiredCount = 0;
  try {
    const sevenDaysAgoIso = new Date(Date.now() - 7 * 2 * 60 * 60 * 1000).toISOString();
    const [{ data: recentActive }, { data: oldestActive }] = await Promise.all([
      admin
        .from("verified_jobs")
        .select("id, url, company, title")
        .eq("is_active", true)
        .gte("first_seen_at", sevenDaysAgoIso)
        .order("last_verified_at", { ascending: true, nullsFirst: true })
        .limit(10),
      admin
        .from("verified_jobs")
        .select("id, url, company, title")
        .eq("is_active", true)
        .order("last_verified_at", { ascending: true, nullsFirst: true })
        .limit(12),
    ]);
    const seenIds = new Set<string>();
    const sampleActive = [...(recentActive || []), ...(oldestActive || [])]
      .filter((r) => {
        if (!r?.id || seenIds.has(r.id)) return false;
        seenIds.add(r.id);
        return true;
      })
      .slice(0, 6);

    await Promise.allSettled((sampleActive || []).map(async (item) => {
      if (!item?.id || !item?.url) return;
      livenessCheckedCount += 1;
      const isDirect = isDirectJobLandingUrl(item.url, item.company || "", item.title || "");
      if (!isDirect) {
        const recoveredUrl = await findDirectJobUrl({ company: item.company, title: item.title });
        if (recoveredUrl) {
          await admin.from("verified_jobs").update({ url: recoveredUrl, last_verified_at: new Date().toISOString() }).eq("id", item.id);
          return;
        }
        await admin.from("verified_jobs").update({ is_active: false }).eq("id", item.id);
        livenessExpiredCount += 1;
        return;
      }
      const check = await verifyLiveJobStatus(item.url);
      if (check.status === "CLOSED") {
        await admin.from("verified_jobs").update({ is_active: false }).eq("id", item.id);
        livenessExpiredCount += 1;
      } else {
        await admin.from("verified_jobs").update({ last_verified_at: new Date().toISOString() }).eq("id", item.id);
      }
    }));
  } catch {}

  // 2. Match clean active roles against Pro/Trial user alerts
  const { data: alerts } = await admin
    .from("user_job_alerts")
    .select("*")
    .eq("is_active", true);

  let emailsSent = 0;
  const resendApiKey = process.env.RESEND_API_KEY;
  const fromEmail = process.env.ALERT_FROM_EMAIL || "alerts@careerai.app";
  const resend = resendApiKey ? new Resend(resendApiKey) : null;

  if (resend && alerts && alerts.length > 0 && cleanRecentJobs.length > 0) {
    for (const alert of alerts) {
      const { data: prefs } = await admin
        .from("user_preferences")
        .select("is_pro, trial_ends_at")
        .eq("user_id", alert.user_id)
        .maybeSingle();

      const hasAccess =
        prefs?.is_pro ||
        (prefs?.trial_ends_at && new Date(prefs.trial_ends_at).getTime() > Date.now());
      if (!hasAccess) continue;

      const lastNotifiedMs = alert.last_notified_at ? new Date(alert.last_notified_at).getTime() : 0;
      const matches = cleanRecentJobs.filter((job) => {
        const seenMs = job.first_seen_at ? new Date(job.first_seen_at).getTime() : Date.now();
        if (seenMs <= lastNotifiedMs) return false;

        if (alert.keywords) {
          const kw = String(alert.keywords).toLowerCase();
          const hay = `${job.title || ""} ${job.company || ""}`.toLowerCase();
          if (!hay.includes(kw)) return false;
        }
        if (alert.city) {
          const c = String(alert.city).toLowerCase();
          const loc = `${job.location || ""} ${job.city || ""} ${job.state || ""}`.toLowerCase();
          if (!loc.includes(c)) return false;
        }
        if (alert.work_mode === "remote" && !job.is_remote && !/remote/i.test(job.work_mode || "")) {
          return false;
        }
        return true;
      });

      if (matches.length === 0) continue;

      const { data: userLookup } = await admin.auth.admin.getUserById(alert.user_id);
      const recipientEmail = userLookup?.user?.email;
      if (!recipientEmail) continue;

      const listHtml = matches
        .slice(0, 10)
        .map((m) => {
          const url = `${siteUrl}/jobs/${buildJobSlug(m)}`;
          return `<li style="margin-bottom:10px;"><a href="${url}"><strong>${sanitizeJobTitle(m.title)}</strong></a> at ${m.company} (${m.location || "US"}) ${m.salary_range ? `— ${m.salary_range}` : ""}</li>`;
        })
        .join("");

      await resend.emails.send({
        from: fromEmail,
        to: recipientEmail,
        subject: `${matches.length} New Verified Role${matches.length > 1 ? "s" : ""}: ${alert.alert_name}`,
        html: `<h2>New Roles Matching "${alert.alert_name}"</h2><ul>${listHtml}</ul><p><a href="${siteUrl}/search">Open Multi-Filter Search →</a></p>`
      });

      await admin
        .from("user_job_alerts")
        .update({ last_notified_at: new Date().toISOString() })
        .eq("id", alert.id);

      emailsSent += 1;
    }
  }

  // Notify Bing / DuckDuckGo / Yahoo / Copilot via IndexNow on refreshed hubs
  const baseHubUrl = (process.env.NEXT_PUBLIC_SITE_URL || "https://careerai.careerai-intel.workers.dev").replace(/\/$/, "");
  await pingIndexNow([
    `${baseHubUrl}/`,
    `${baseHubUrl}/search`,
    `${baseHubUrl}/roles/data-analyst`,
    `${baseHubUrl}/locations/remote`,
    `${baseHubUrl}/visa/h1b-sponsorship`,
  ]);

    // Gate 10: Zero-Cost External Employer & Job Discovery (The Muse open feed -> 7-Gate Filter)
  let externalDiscoveredCount = 0;
  try {
    const museRes = await fetch(
      "https://www.themuse.com/api/public/jobs?category=Data%20Science&category=Software%20Engineering&location=United%20States&location=London%2C%20United%20Kingdom&location=Manchester%2C%20United%20Kingdom&page=1",
      { signal: AbortSignal.timeout(5500) }
    ).catch(() => null);

    if (museRes && museRes.ok) {
      const museJson = await museRes.json().catch(() => null);
      const results = Array.isArray(museJson?.results) ? museJson.results.slice(0, 12) : [];
      for (const item of results) {
        const landingUrl = String(item?.refs?.landing_page || "").trim();
        const title = String(item?.name || "").trim();
        const company = String(item?.company?.name || "").trim();
        const location = String(item?.locations?.[0]?.name || "United States").trim();
        if (!title || !company || !landingUrl) continue;

        const cleaned = sanitizeAndValidateJob({
          title,
          company,
          location,
          url: landingUrl,
          source: "The Muse Discovery",
          description: String(item?.contents || "").replace(/<[^>]+>/g, " ").slice(0, 12000),
          is_active: true,
        });

        if (!cleaned || !cleaned.is_active || !isDirectJobLandingUrl(cleaned.url || "", cleaned.company || "", cleaned.title || "")) {
          continue;
        }

        const extId = `muse-${String(item?.id || Date.now())}`;
        const slug = buildJobSlug({
          id: extId,
          title: sanitizeJobTitle(cleaned.title || title),
          company: cleaned.company || company,
        });
        const { error: upsertErr } = await admin.from("verified_jobs").upsert(
          {
            id: extId,
            slug,
            title: sanitizeJobTitle(cleaned.title || title),
            company: cleaned.company,
            location: cleaned.location,
            description: cleaned.description,
            url: cleaned.url,
            country_code: resolveCatalogCountry(cleaned.location || location),
            country: /\b(united\s+kingdom|\buk\b|london|manchester|birmingham|edinburgh|bristol|leeds|glasgow)\b/i.test(cleaned.location || location) ? "United Kingdom" : "United States",
            source: "External Discovery (The Muse)",
            is_active: true,
            last_verified_at: new Date().toISOString(),
          },
          { onConflict: "url", ignoreDuplicates: true }
        );
        if (!upsertErr) externalDiscoveredCount += 1;
      }
    }
  } catch {}

  // Self-Improving Loop: Risk-tiered liveness check on oldest-verified active jobs + instant IndexNow URL_DELETED ping
  let staleCheckedCount = 0;
  let staleExpiredCount = 0;
  const expiredJobUrls: string[] = [];
  try {
    const { data: oldestActive } = await admin
      .from("verified_jobs")
      .select("id, slug, url")
      .eq("is_active", true)
      .order("last_verified_at", { ascending: true, nullsFirst: true })
      .limit(6);

    await Promise.allSettled((oldestActive || []).map(async (row) => {
      staleCheckedCount += 1;
      const check = await verifyLiveJobStatus(row.url);
      if (check.status === "CLOSED") {
        await admin.from("verified_jobs").update({ is_active: false, last_verified_at: new Date().toISOString() }).eq("id", row.id);
        staleExpiredCount += 1;
        if (row.slug) expiredJobUrls.push(`${siteUrl}/jobs/${row.slug}`);
      } else {
        await admin.from("verified_jobs").update({ last_verified_at: new Date().toISOString() }).eq("id", row.id);
      }
    }));

    if (expiredJobUrls.length > 0) {
      await pingIndexNow(expiredJobUrls);
    }

    await admin.from("api_usage_logs").insert({
      provider: "self_improving_loop",
      endpoint: JSON.stringify({
        gateFixed: hygieneFixedCount,
        gateDeactivated: hygieneDeactivatedCount,
        staleChecked: staleCheckedCount,
        staleExpired: staleExpiredCount,
        indexNowRemoved: expiredJobUrls.length,
        externalDiscovered: externalDiscoveredCount,
      }).slice(0, 120),
      units_used: staleCheckedCount || 1,
      unit_type: "loop",
      status_code: 200,
      created_at: new Date().toISOString(),
    });
  } catch {}

    // Gate 8b: Bulk False-Expiry Recovery (re-check inactive jobs and restore genuinely OPEN roles)
  let recoveredFalseExpiredCount = 0;
  try {
    const { data: inactiveSample } = await admin
      .from("verified_jobs")
      .select("id, url")
      .eq("is_active", false)
      .order("last_verified_at", { ascending: false, nullsFirst: true })
      .limit(6);

    await Promise.allSettled((inactiveSample || []).map(async (item) => {
      if (!item?.url || !/^https?:\/\//i.test(item.url)) return;
      const check = await verifyLiveJobStatus(item.url);
      if (check.status === "OPEN") {
        await admin.from("verified_jobs").update({ is_active: true, last_verified_at: new Date().toISOString() }).eq("id", item.id);
        recoveredFalseExpiredCount += 1;
      }
    }));

  } catch {}

  // Autonomous 24-Gate Self-Repair (runs automatically on cron every ~25m or immediately if stale)
  let autonomousHealSummary: any = null;
  try {
    const twentyFiveMinsAgo = new Date(Date.now() - 25 * 60 * 1000).toISOString();
    const { data: recentHeal } = await admin
      .from("api_usage_logs")
      .select("id")
      .eq("provider", "heal-gates-heartbeat")
      .gte("created_at", twentyFiveMinsAgo)
      .limit(1);
    if (!recentHeal || recentHeal.length === 0) {
      const skipFullHeal = request.headers?.get?.("x-cloudflare-cron") === "1" || process.env.SKIP_CRON_FULL_HEAL === "1";
      autonomousHealSummary = skipFullHeal
        ? { skipped: true, reason: "delegated_to_auto_heal_lane", triggerSource: "cron_sync_jobs" }
        : await executeFullAppHeal({ triggerSource: "cron_sync_jobs" });
    }
  } catch {}

  return NextResponse.json({
    ok: true,
    autonomousHealSummary,
    timestamp: new Date().toISOString(),
    recentJobsScanned: rawRecentJobs?.length || 0,
    hygieneFixedCount,
    hygieneDeactivatedCount,
    activeAlertsChecked: alerts?.length || 0,
    emailsSent
  });
}
