import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { Resend } from "resend";
import { buildJobSlug, sanitizeJobTitle } from "@/lib/jobSlug";
import { sanitizeAndValidateJob } from "@/lib/jobHygiene";

const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL || "https://careerai.app").replace(/\/$/, "");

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

  // 1. Fetch newest active roles posted in the last 24 hours and enforce hygiene
  const sinceIso = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const { data: rawRecentJobs } = await admin
    .from("verified_jobs")
    .select("id, title, company, location, city, state, salary_range, work_mode, is_remote, sponsorship_status, url, description, is_active, first_seen_at")
    .neq("is_active", false)
    .gte("first_seen_at", sinceIso)
    .order("first_seen_at", { ascending: false })
    .limit(300);

  let hygieneFixedCount = 0;
  let hygieneDeactivatedCount = 0;
  const cleanRecentJobs = [];

  for (const job of rawRecentJobs || []) {
    const cleaned = sanitizeAndValidateJob(job);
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

  return NextResponse.json({
    ok: true,
    timestamp: new Date().toISOString(),
    recentJobsScanned: rawRecentJobs?.length || 0,
    hygieneFixedCount,
    hygieneDeactivatedCount,
    activeAlertsChecked: alerts?.length || 0,
    emailsSent
  });
}
