import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { evaluateJobForScenario, type UserScenario } from "@/lib/careerai/scenarioFilter";
import { buildJobSlug, sanitizeJobTitle } from "@/lib/jobSlug";

function getServiceClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) {
    throw new Error("Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY");
  }
  return createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

function isAuthorized(req: Request): boolean {
  const expectedSecret = process.env.CRON_SECRET;
  if (!expectedSecret) return true;
  return req.headers.get("authorization") === `Bearer ${expectedSecret}`;
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export async function GET(req: Request) {
  if (!isAuthorized(req)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const supabase = getServiceClient();
    const { searchParams } = new URL(req.url);
    const windowHours = Math.min(168, Math.max(1, Number(searchParams.get("hours") || 24)));
    const sinceIso = new Date(Date.now() - windowHours * 60 * 60 * 1000).toISOString();
    const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL || "https://careerai.app").replace(/\/$/, "");

    const { data: scenarios, error: scenErr } = await supabase
      .from("user_scenarios")
      .select("*")
      .eq("is_active", true);

    if (scenErr) {
      return NextResponse.json({ error: scenErr.message }, { status: 500 });
    }

    if (!scenarios || scenarios.length === 0) {
      return NextResponse.json({
        ok: true,
        windowHours,
        activeScenarios: 0,
        recentJobsScanned: 0,
        emailsSent: 0,
        digestItems: [],
      });
    }

    if (!scenarios || scenarios.length === 0) {
      return NextResponse.json({
        ok: true,
        windowHours,
        activeScenarios: 0,
        recentJobsScanned: 0,
        emailsSent: 0,
        digestItems: [],
      });
    }

    const { data: recentJobs, error: jobsErr } = await supabase
      .from("verified_jobs")
      .select("id, company, title, url, description, location, salary_range, work_mode, is_active, first_seen_at")
      .eq("is_active", true)
      .gte("first_seen_at", sinceIso)
      .order("first_seen_at", { ascending: false })
      .limit(250);

    if (jobsErr) {
      return NextResponse.json({ error: jobsErr.message }, { status: 500 });
    }

    const normalizedPool = (recentJobs ?? []).map((row) => ({
      job_id: String(row.id),
      source_company: row.company || "Verified Employer",
      title: sanitizeJobTitle(row.title),
      apply_url: row.url,
      description: row.description || "",
      location: row.location || "United States",
      salary_range: row.salary_range || null,
      work_mode: row.work_mode || null,
      withdrawn_at: null,
      created_at: row.first_seen_at,
      slug_url: `${siteUrl}/jobs/${buildJobSlug(row)}`,
    }));

    const digestItems = ((scenarios ?? []) as Array<UserScenario & { user_id?: string }>).map((scenario) => {
      const highSignal = normalizedPool
        .map((job) => ({
          job,
          evalResult: evaluateJobForScenario(job, scenario),
        }))
        .filter(
          ({ evalResult }) =>
            !evalResult.isWithdrawn &&
            evalResult.redFlags.length === 0 &&
            evalResult.titleMatches
        )
        .slice(0, 15)
        .map(({ job }) => ({
          job_id: job.job_id,
          company: job.source_company,
          title: job.title,
          location: job.location,
          salary_range: job.salary_range,
          work_mode: job.work_mode,
          apply_url: job.apply_url,
          slug_url: job.slug_url,
        }));

      return {
        user_id: scenario.user_id ?? null,
        scenario_id: scenario.id,
        scenario_name: scenario.scenario_name,
        match_count: highSignal.length,
        matches: highSignal,
      };
    });

    const resendKey = process.env.RESEND_API_KEY;
    const fromEmail = process.env.DIGEST_FROM_EMAIL || process.env.ALERT_FROM_EMAIL;
    let emailsSent = 0;

    if (resendKey && fromEmail) {
      for (const entry of digestItems) {
        if (entry.matches.length === 0 || !entry.user_id) continue;
        const { data: userLookup } = await supabase.auth.admin.getUserById(entry.user_id);
        const toEmail = userLookup?.user?.email;
        if (!toEmail) continue;

        const textBody = [
          `CareerAI Pro Job Alert (${entry.scenario_name})`,
          `Found ${entry.matches.length} verified direct-ATS roles in the last ${windowHours}h:`,
          "",
          ...entry.matches.map(
            (m, idx) =>
              `${idx + 1}. ${m.title} — ${m.company} (${m.location})${m.salary_range ? ` • ${m.salary_range}` : ""}\n   Direct Apply: ${m.apply_url ?? m.slug_url}`
          ),
        ].join("\n");

        const htmlRows = entry.matches
          .map(
            (m) => `
              <tr>
                <td style="padding:14px 16px;border-bottom:1px solid #e2e8f0;">
                  <div style="font-size:15px;font-weight:700;color:#0f172a;">
                    <a href="${escapeHtml(m.slug_url)}" style="color:#0f172a;text-decoration:none;">${escapeHtml(m.title)}</a>
                  </div>
                  <div style="font-size:13px;color:#475569;margin-top:3px;">
                    ${escapeHtml(m.company)} &bull; ${escapeHtml(m.location)}${m.work_mode ? ` &bull; ${escapeHtml(m.work_mode)}` : ""}
                  </div>
                  ${m.salary_range ? `<div style="display:inline-block;margin-top:6px;padding:2px 8px;border-radius:999px;background:#ecfdf5;color:#047857;font-size:12px;font-weight:600;">${escapeHtml(m.salary_range)}</div>` : ""}
                  <div style="margin-top:10px;">
                    <a href="${escapeHtml(m.apply_url || m.slug_url)}" style="display:inline-block;padding:6px 12px;background:#4f46e5;color:#ffffff;font-size:12px;font-weight:600;border-radius:6px;text-decoration:none;">Apply Direct &rarr;</a>
                    <a href="${escapeHtml(m.slug_url)}" style="display:inline-block;margin-left:8px;padding:6px 12px;background:#f1f5f9;color:#334155;font-size:12px;font-weight:600;border-radius:6px;text-decoration:none;">Role Brief &amp; Fit</a>
                  </div>
                </td>
              </tr>`
          )
          .join("");

        const htmlBody = `
          <div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;max-width:620px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden;">
            <div style="background:#0f172a;padding:20px 24px;color:#ffffff;">
              <div style="font-size:12px;text-transform:uppercase;letter-spacing:0.08em;color:#818cf8;font-weight:700;">CareerAI Pro Alert</div>
              <h1 style="margin:4px 0 0;font-size:20px;font-weight:700;">${entry.matches.length} New Matches for ${escapeHtml(entry.scenario_name)}</h1>
            </div>
            <table style="width:100%;border-collapse:collapse;">${htmlRows}</table>
            <div style="padding:16px 24px;background:#f8fafc;font-size:12px;color:#64748b;">
              Manage alert preferences in your <a href="${siteUrl}/dashboard" style="color:#4f46e5;">CareerAI Dashboard</a>.
            </div>
          </div>`;

        const mailRes = await fetch("https://api.resend.com/emails", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${resendKey}`,
          },
          body: JSON.stringify({
            from: fromEmail,
            to: [toEmail],
            subject: `CareerAI Pro: ${entry.matches.length} new verified roles for ${entry.scenario_name}`,
            text: textBody,
            html: htmlBody,
          }),
          signal: AbortSignal.timeout(10_000),
        });

        if (mailRes.ok) {
          emailsSent += 1;
        }
      }
    }

    return NextResponse.json({
      ok: true,
      windowHours,
      activeScenarios: (scenarios ?? []).length,
      recentJobsScanned: normalizedPool.length,
      emailsSent,
      digestItems,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Digest failed";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
