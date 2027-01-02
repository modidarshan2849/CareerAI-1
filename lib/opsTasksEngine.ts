import { createClient } from "@supabase/supabase-js";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import { executeFullAppHeal } from "@/lib/autoHealEngine";
import { sendOpsAlert } from "@/lib/opsAlert";

export type GateColor = "red" | "amber" | "green";
export type TaskCadence = "Weekly" | "Monthly";

export interface OpsTaskItem {
  id: string;
  cadence: TaskCadence;
  title: string;
  area: "alerts" | "quarantine" | "hygiene" | "seo" | "support" | "quotas" | "employers" | "monetization";
  severity: GateColor;
  status: GateColor;
  detail: string;
  steps: string[];
  passCriteria: string;
  quickLink?: string;
  quickLinkLabel?: string;
  learningHint: string;
  resolvedAt?: string;
  resolvedNote?: string;
}

export interface LearningLogEntry {
  id: string;
  taskId: string;
  area: string;
  pattern: string;
  note: string;
  createdAt: string;
}

function getKv(): any | null {
  try {
    const { env } = getCloudflareContext();
    return (env as Record<string, any>)?.JOBS_FAILOVER_KV || null;
  } catch {
    return null;
  }
}

function getAdminClient() {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "";
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "";
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false } });
}

export async function getOpsTasksAndLearningLog(): Promise<{
  tasks: OpsTaskItem[];
  learningLog: LearningLogEntry[];
  summary: { red: number; amber: number; green: number };
}> {
  const kv = getKv();
  const admin = getAdminClient();

  let staleMinutes = 0;
  let newestJobMinutes: number | null = null;
  let activeJobsCount = 0;
  let companyCount = 0;
  let malformedSalaryCount = 0;
  let badUrlCount = 0;
  let quarantinedCount = 0;

  const DB_METRICS_CACHE_KEY = "ops:db_metrics_cache_v1";
  let loadedFromCache = false;
  if (kv) {
    try {
      const cachedRaw = await kv.get(DB_METRICS_CACHE_KEY);
      if (cachedRaw) {
        const cached = JSON.parse(cachedRaw);
        if (cached && typeof cached.cachedAt === "number" && Date.now() - cached.cachedAt < 10 * 60 * 1000) {
          activeJobsCount = Number(cached.activeJobsCount) || 0;
          companyCount = Number(cached.companyCount) || 0;
          malformedSalaryCount = Number(cached.malformedSalaryCount) || 0;
          badUrlCount = Number(cached.badUrlCount) || 0;
          quarantinedCount = Number(cached.quarantinedCount) || 0;
          if (cached.heartbeatTs) {
            staleMinutes = Math.max(0, Math.floor((Date.now() - new Date(cached.heartbeatTs).getTime()) / 60000));
          }
          if (cached.newestSeenTs) {
            newestJobMinutes = Math.max(0, Math.floor((Date.now() - new Date(cached.newestSeenTs).getTime()) / 60000));
          }
          loadedFromCache = true;
        }
      }
    } catch {}
  }

  let cachedHeartbeatTs: string | null = null;
  let cachedNewestSeenTs: string | null = null;
  if (!loadedFromCache) {
    if (admin) {
      try {
        const [
          { data: latestSeen },
          { data: latestVerified },
          { count: jobsCnt },
          { count: compCnt },
          { count: badSalCnt },
          { count: badUrlCntRes },
        ] = await Promise.all([
          admin
            .from("verified_jobs")
            .select("first_seen_at")
            .eq("is_active", true)
            .order("first_seen_at", { ascending: false, nullsFirst: false })
            .limit(1)
            .maybeSingle(),
          admin
            .from("verified_jobs")
            .select("last_verified_at")
            .eq("is_active", true)
            .order("last_verified_at", { ascending: false, nullsFirst: false })
            .limit(1)
            .maybeSingle(),
          admin
            .from("verified_jobs")
            .select("id", { count: "exact", head: true })
            .eq("is_active", true),
          admin
            .from("company_ats_portfolio")
            .select("company_key", { count: "exact", head: true })
            .eq("is_active", true),
          admin
            .from("verified_jobs")
            .select("id", { count: "exact", head: true })
            .eq("is_active", true)
            .ilike("salary_range", "%$$%"),
          admin
            .from("verified_jobs")
            .select("id", { count: "exact", head: true })
            .eq("is_active", true)
            .not("url", "ilike", "http%"),
        ]);
        activeJobsCount = jobsCnt || 0;
        companyCount = compCnt || 0;
        malformedSalaryCount = badSalCnt || 0;
        badUrlCount = badUrlCntRes || 0;
        cachedHeartbeatTs = (latestVerified as any)?.last_verified_at || (latestSeen as any)?.first_seen_at || null;
        cachedNewestSeenTs = (latestSeen as any)?.first_seen_at || null;
        if (cachedHeartbeatTs) {
          staleMinutes = Math.max(0, Math.floor((Date.now() - new Date(cachedHeartbeatTs).getTime()) / 60000));
        }
        if (cachedNewestSeenTs) {
          newestJobMinutes = Math.max(0, Math.floor((Date.now() - new Date(cachedNewestSeenTs).getTime()) / 60000));
        }
      } catch {}
    }

    if (kv && typeof kv.list === "function") {
      try {
        const listed = await kv.list({ prefix: "quarantine:" });
        quarantinedCount = Array.isArray(listed?.keys) ? listed.keys.length : 0;
      } catch {}
    }

    if (kv && typeof kv.put === "function") {
      try {
        await kv.put(
          DB_METRICS_CACHE_KEY,
          JSON.stringify({
            cachedAt: Date.now(),
            activeJobsCount,
            companyCount,
            malformedSalaryCount,
            badUrlCount,
            quarantinedCount,
            heartbeatTs: cachedHeartbeatTs,
            newestSeenTs: cachedNewestSeenTs,
          }),
          { expirationTtl: 600 }
        );
      } catch {}
    }
  }

  const totalHygieneIssues = malformedSalaryCount + badUrlCount;
  const hasAlertChannel = Boolean(
    process.env.OPS_ALERT_WEBHOOK_URL || (process.env.RESEND_API_KEY && process.env.ALERT_EMAIL)
  );
  const task1Status: GateColor =
    staleMinutes > 120 || (activeJobsCount === 0 && staleMinutes > 60)
      ? "red"
      : staleMinutes > 65
        ? "amber"
        : "green";

  const baseTasks: OpsTaskItem[] = [
    {
      id: "weekly-1-ingestion-alerts",
      cadence: "Weekly",
      title: "1. Check Cron Ingestion & Alert Channel (2 min)",
      area: "alerts",
      severity: task1Status,
      status: task1Status,
      detail: `Last verified: ${staleMinutes}m ago${newestJobMinutes !== null ? ` · Newest posting: ${newestJobMinutes}m ago` : ""} · Active jobs: ${activeJobsCount.toLocaleString()} · Alert channel: ${hasAlertChannel ? "Active" : "Resend/Webhook optional"}`,
      steps: [
        "Open your alert inbox/channel (or /admin/telemetry) to confirm there are no unresolved [CRITICAL] stall alerts.",
        `Confirm Last verified age is under 65 minutes (currently ${staleMinutes}m) and active jobs are healthy (${activeJobsCount.toLocaleString()}).`,
        "If ingestion is fresh (< 65m) with zero critical alerts, add a quick note and click Mark Green & Learn.",
      ],
      passCriteria: "Last verified age < 65m and zero unresolved [CRITICAL] ingestion alerts.",
      quickLink: "/admin/telemetry",
      quickLinkLabel: "Open Telemetry",
      learningHint: "Only escalate alerts when batch ingestion stalls > 45–90m or an upstream API key returns 401.",
    },
    {
      id: "weekly-2-quarantined-boards",
      cadence: "Weekly",
      title: "2. Fix Quarantined Employer Boards (5 min — only if > 0)",
      area: "quarantine",
      severity: quarantinedCount > 0 ? "amber" : "green",
      status: quarantinedCount > 0 ? "amber" : "green",
      detail: `Quarantined ATS boards in KV: ${quarantinedCount}`,
      steps: [
        "If Quarantined ATS boards = 0, skip straight to Task 3.",
        "If > 0, open /admin/telemetry and locate any employer board with repeated 404/403/429 errors.",
        "Check if the company switched ATS boards (e.g., Greenhouse -> Ashby/Workday), update the source config, and click Mark Green & Learn.",
      ],
      passCriteria: "Quarantined boards = 0 or migrated employer ATS slugs updated.",
      quickLink: "/admin/telemetry",
      quickLinkLabel: "Check Board Errors",
      learningHint: "Record ATS platform migrations in the note so slug patterns stay documented.",
    },
    {
      id: "weekly-3-hygiene-gate",
      cadence: "Weekly",
      title: "3. Salary, Location & Direct ATS URL Hygiene Gate (3 min)",
      area: "hygiene",
      severity: totalHygieneIssues > 25 ? "red" : totalHygieneIssues > 0 ? "amber" : "green",
      status: totalHygieneIssues > 25 ? "red" : totalHygieneIssues > 0 ? "amber" : "green",
      detail: `Live DB issues: ${malformedSalaryCount} double-dollar ($$) salaries · ${badUrlCount} non-HTTP URLs`,
      steps: [
        "Check the live DB counts above: 0 double-dollar salaries and 0 non-HTTP URLs means automated hygiene gates passed.",
        "If > 0, click Mark Green & Learn to trigger auto-heal across malformed rows.",
        "Spot-check a US hub (/roles/data-analyst) and UK hub (/uk/roles/data-analyst) to verify $ and £ display cleanly.",
      ],
      passCriteria: "0 double-dollar ($$) salaries, 0 non-HTTP URLs, and clean $ / £ formatting.",
      quickLink: "/uk/roles/data-analyst",
      quickLinkLabel: "Spot-Check UK Hub (£)",
      learningHint: "Log any new salary/location formatting edge case so jobHygiene.ts stays ahead of it.",
    },
    {
      id: "weekly-4-search-console-seo",
      cadence: "Weekly",
      title: "4. Check Google Search Console & Bing Webmaster Tools (5 min)",
      area: "seo",
      severity: "green",
      status: "green",
      detail: "Sitemap auto-scales by SITE_LAUNCH_DATE; verify /sitemap.xml status = Success and 0 server 5xx errors.",
      steps: [
        "Open Google Search Console -> Indexing -> Sitemaps and confirm /sitemap.xml shows Success.",
        "Open Search Console -> Pages and check for any 5xx server errors or unexpected noindex warnings.",
        "Open Bing Webmaster Tools -> Sitemaps to confirm crawl pickup. Do NOT manually edit sitemap caps.",
      ],
      passCriteria: "/sitemap.xml = Success in GSC & Bing with 0 server 5xx errors.",
      quickLink: "/sitemap.xml",
      quickLinkLabel: "View Live Sitemap",
      learningHint: "SITE_LAUNCH_DATE scales sitemap volume automatically (600 -> 1,500 -> 3,500) after launch.",
    },
    {
      id: "weekly-5-support-refund-queue",
      cadence: "Weekly",
      title: "5. Clear Support & Refund Queue (5 min)",
      area: "support",
      severity: "green",
      status: "green",
      detail: "Password & billing portal links route automatically; review only flagged refunds or broken ATS link reports.",
      steps: [
        "Open the shared support@ inbox.",
        "Skip routine password-reset or invoice emails (handled by Supabase & Stripe Customer Portal).",
        "Reply only to flagged refund requests or broken ATS link reports using saved templates, then click Mark Green & Learn.",
      ],
      passCriteria: "Zero unanswered refund requests or broken-link reports older than 48 hours.",
      quickLink: "/pricing",
      quickLinkLabel: "Verify Pricing / Portal",
      learningHint: "Turn repeated support questions into self-serve FAQ links or auto-replies.",
    },
    {
      id: "monthly-1-quotas-cron-health",
      cadence: "Monthly",
      title: "6. Monthly Check: Quotas & Add 5–10 US/UK Employers (15 min)",
      area: "quotas",
      severity: staleMinutes > 90 ? "red" : "green",
      status: staleMinutes > 90 ? "red" : "green",
      detail: `Active jobs: ${activeJobsCount.toLocaleString()} · Catalog companies queried: ${companyCount.toLocaleString()}`,
      steps: [
        "1st of each month: Check Cloudflare Workers dashboard (CPU/requests) and Supabase dashboard (DB size & egress).",
        "Confirm KV failover is keeping Supabase egress low and active jobs stay healthy.",
        "Add 5–10 trending US/UK AI & data employers (Greenhouse, Lever, or Ashby board tokens) so cron ingests them automatically.",
      ],
      passCriteria: "Cloudflare & Supabase usage well within limits and 5–10 new target employers added.",
      quickLink: "/companies",
      quickLinkLabel: "View Company Directory",
      learningHint: "Record added company slugs and ATS providers in the note to track high-yield US ($) and UK (£) boards.",
    },
    {
      id: "launch-1-adsense-domain-smtp",
      cadence: "Monthly",
      title: "7. Launch & AdSense Monetization Readiness Gate (Auto-Tracked)",
      area: "monetization",
      severity: "green",
      status: "green",
      detail: `AdSense: ${process.env.NEXT_PUBLIC_ADSENSE_CLIENT_ID ? "Active" : "Pending Key"} · Domain: ${(process.env.NEXT_PUBLIC_SITE_URL || "workers.dev").replace(/^https?:\/\//, "")} · Email: ${process.env.RESEND_API_KEY ? "Resend Armed" : "Supabase Default"}`,
      steps: [
        "Set NEXT_PUBLIC_ADSENSE_CLIENT_ID in Cloudflare Worker secrets once Google AdSense approves the .com domain.",
        "Point NEXT_PUBLIC_SITE_URL to your custom .com domain and verify /ads.txt and /sitemap.xml resolve on that host.",
        "Configure custom SMTP / Resend sender domain for high-volume auth and digest delivery.",
      ],
      passCriteria: "AdSense client ID configured, custom .com domain active, and custom SMTP verified.",
      quickLink: "/admin/telemetry",
      quickLinkLabel: "View Integration Status",
      learningHint: "Status indicators update automatically as environment secrets are added in Cloudflare.",
    },
  ];

  const tasks: OpsTaskItem[] = [];
  for (const t of baseTasks) {
    if (t.status !== "red" && kv) {
      let resolvedRaw: string | null = null;
      try {
        resolvedRaw = await kv.get(`ops:resolved:${t.id}`);
      } catch {}
      if (resolvedRaw) {
        try {
          const parsed = JSON.parse(resolvedRaw);
          tasks.push({
            ...t,
            status: "green",
            resolvedAt: parsed.resolvedAt,
            resolvedNote: parsed.note || "Verified and cleared in ops review",
          });
          continue;
        } catch {}
      }
    }
    tasks.push(t);
  }

  let learningLog: LearningLogEntry[] = [];
  if (kv) {
    try {
      const rawLog = await kv.get("ops:learning_log");
      if (rawLog) {
        learningLog = JSON.parse(rawLog);
      }
    } catch {}
  }

  const summary = {
    red: tasks.filter((x) => x.status === "red").length,
    amber: tasks.filter((x) => x.status === "amber").length,
    green: tasks.filter((x) => x.status === "green").length,
  };

  return { tasks, learningLog, summary };
}

export async function markTaskGreenAndLearn(params: {
  taskId: string;
  note?: string;
  runHeal?: boolean;
  clearClientErrors?: boolean;
}): Promise<{ ok: boolean; entry: LearningLogEntry; healSummary?: any; clearedClientErrors?: boolean }> {
  const kv = getKv();
  const admin = getAdminClient();
  const nowIso = new Date().toISOString();
  const note = (params.note || "Verified against pass criteria and marked green").trim();
  const isMonthly = params.taskId.startsWith("monthly-");
  const ttlSeconds = isMonthly ? 27 * 86400 : 6 * 86400;

  const entry: LearningLogEntry = {
    id: `learn_${Date.now()}`,
    taskId: params.taskId,
    area: isMonthly ? "monthly" : "weekly",
    pattern: `gate_cleared:${params.taskId}`,
    note,
    createdAt: nowIso,
  };

  if (kv) {
    try {
      await kv.put(
        `ops:resolved:${params.taskId}`,
        JSON.stringify({ resolvedAt: nowIso, note }),
        { expirationTtl: ttlSeconds }
      );
      const existingRaw = await kv.get("ops:learning_log");
      const existing: LearningLogEntry[] = existingRaw ? JSON.parse(existingRaw) : [];
      const updated = [entry, ...existing].slice(0, 50);
      await kv.put("ops:learning_log", JSON.stringify(updated), { expirationTtl: 90 * 86400 });
      if (params.clearClientErrors && params.taskId === "edge-client-errors-24h" && typeof kv.delete === "function") {
        await kv.delete("ops:client_errors:v1").catch(() => {});
      }
    } catch {}
  }

  if (admin) {
    try {
      await admin.from("api_usage_logs").insert({
        provider: "ops_learning_log",
        endpoint: params.taskId,
        units_used: 1,
        unit_type: "green_learn",
        status_code: 200,
        created_at: nowIso,
      });
    } catch {}
  }

  let healSummary: any = null;
  if (params.runHeal) {
    try {
      healSummary = await executeFullAppHeal({ triggerSource: `ops_mark_green:${params.taskId}` });
      if (kv && typeof kv.delete === "function") {
        await kv.delete("ops:db_metrics_cache_v1").catch(() => {});
      }
    } catch {}
  }

  await sendOpsAlert({
    source: "OpsLearningLog",
    severity: "warning",
    message: `Task [${params.taskId}] marked GREEN & logged to learning memory: ${note}`,
  });

  return { ok: true, entry, healSummary, clearedClientErrors: Boolean(params.clearClientErrors && params.taskId === "edge-client-errors-24h") };
}
