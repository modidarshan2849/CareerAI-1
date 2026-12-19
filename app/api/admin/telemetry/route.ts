import { isReadOnlyAdminAgentToken, READ_ONLY_ADMIN_AGENT_USER } from "@/lib/adminAgentAuth";
import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { createServerClient } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";
import { getCloudflareContext } from "@opennextjs/cloudflare";

function maskSecret(val?: string): string {
  if (!val) return "Not Configured";
  if (val.length <= 10) return "Configured (••••)";
  return `${val.slice(0, 7)}••••${val.slice(-4)}`;
}

function isAuthorizedAdmin(user: { id: string; email?: string | null }): boolean {
  const allowedIds = (process.env.ADMIN_USER_IDS || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const allowedEmails = new Set([
    "modi.darshan268@gmail.com",
    ...(process.env.ADMIN_EMAILS || "").split(","),
    ...(process.env.ADMIN_ALLOWED_EMAILS || "").split(","),
  ]
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean));

  if (allowedIds.includes(user.id)) return true;
  if (user.email && allowedEmails.has(user.email.toLowerCase())) return true;
  return false;
}

async function fetchPaginatedRows(
  queryFn: (from: number, to: number) => PromiseLike<{ data: any[] | null; error: any }>,
  maxRows = 30000
): Promise<any[]> {
  const pageSize = 1000;
  const all: any[] = [];
  for (let from = 0; from < maxRows; from += pageSize) {
    const to = from + pageSize - 1;
    const { data, error } = await queryFn(from, to);
    if (error || !Array.isArray(data) || data.length === 0) break;
    all.push(...data);
    if (data.length < pageSize) break;
  }
  return all;
}

export async function GET(request: Request) {
  const supabaseUrl = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "";
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "";

  if (!supabaseUrl || !serviceKey) {
    return NextResponse.json({ error: "Supabase service credentials missing." }, { status: 503 });
  }

  let authedUser: { id: string; email?: string | null } | null = null;

  const authHeader = request.headers.get("authorization") || "";
  const token = authHeader.replace(/^Bearer\s+/i, "").trim();

  if (isReadOnlyAdminAgentToken(token)) {
    authedUser = { ...READ_ONLY_ADMIN_AGENT_USER };
  } else if (token && anonKey) {
    const authClient = createClient(supabaseUrl, anonKey, { auth: { persistSession: false } });
    const { data: userData, error: userErr } = await authClient.auth.getUser(token);
    if (!userErr && userData?.user) {
      authedUser = userData.user;
    }
  }

  if (!authedUser && anonKey) {
    try {
      const cookieStore = await cookies();
      const ssrClient = createServerClient(supabaseUrl, anonKey, {
        cookies: {
          getAll: () => cookieStore.getAll(),
          setAll: () => {},
        },
      });
      const { data: ssrUser } = await ssrClient.auth.getUser();
      if (ssrUser?.user) {
        authedUser = ssrUser.user;
      }
    } catch {}
  }

  if (!authedUser) {
    return NextResponse.json(
      { error: "Please sign in with your admin account to view production telemetry." },
      { status: 401 }
    );
  }

  if (!isAuthorizedAdmin(authedUser)) {
    return NextResponse.json({ error: "Forbidden: Admin access only." }, { status: 403 });
  }

  const t0 = Date.now();
  const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });
  const since14dIso = new Date(Date.now() - 14 * 24 * 60 * 60 * 1000).toISOString();
  const since24hIso = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();

  const [
    totalJobsRes,
    activeJobsRes,
    archivedJobsRes,
    prefsRes,
    savedJobsRes,
    alertsRes,
    usersListRes,
    ingestedRows,
    inactiveRows,
    verified24hRows,
  ] = await Promise.all([
    admin.from("verified_jobs").select("id", { count: "exact", head: true }),
    admin.from("verified_jobs").select("id", { count: "exact", head: true }).neq("is_active", false),
    admin.from("verified_jobs").select("id", { count: "exact", head: true }).eq("is_active", false),
    admin
      .from("user_preferences")
      .select("user_id, is_pro, subscription_plan, subscription_status, trial_ends_at, updated_at"),
    admin.from("user_saved_jobs").select("id", { count: "exact", head: true }),
    admin.from("user_job_alerts").select("id", { count: "exact", head: true }).eq("is_active", true),
    admin.auth.admin.listUsers({ page: 1, perPage: 1000 }),
    fetchPaginatedRows((from, to) =>
      admin
        .from("verified_jobs")
        .select("first_seen_at")
        .gte("first_seen_at", since14dIso)
        .order("first_seen_at", { ascending: false })
        .range(from, to)
    ),
    fetchPaginatedRows((from, to) =>
      admin
        .from("verified_jobs")
        .select("last_verified_at, first_seen_at")
        .eq("is_active", false)
        .order("last_verified_at", { ascending: false, nullsFirst: false })
        .range(from, to)
    ),
    fetchPaginatedRows((from, to) =>
      admin
        .from("verified_jobs")
        .select("last_verified_at, first_seen_at")
        .gte("last_verified_at", since24hIso)
        .order("last_verified_at", { ascending: false })
        .range(from, to)
    ),
  ]);

  const dbLatencyMs = Date.now() - t0;
  const allUsers = usersListRes.data?.users || [];
  const prefs = prefsRes.data || [];

  const activeProCount = prefs.filter((p) => p.is_pro && p.subscription_status === "active").length;
  const activeTrialCount = prefs.filter((p) => p.is_pro && p.subscription_status === "trialing").length;

  const dailyMap = new Map<
    string,
    { date: string; newUsers: number; jobsIngested: number; jobsExpired: number; netDelta: number }
  >();
  for (let i = 13; i >= 0; i--) {
    const d = new Date(Date.now() - i * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    dailyMap.set(d, { date: d, newUsers: 0, jobsIngested: 0, jobsExpired: 0, netDelta: 0 });
  }

  for (const u of allUsers) {
    if (!u.created_at) continue;
    const key = u.created_at.slice(0, 10);
    const bucket = dailyMap.get(key);
    if (bucket) bucket.newUsers += 1;
  }

  for (const j of ingestedRows) {
    if (!j.first_seen_at) continue;
    const key = String(j.first_seen_at).slice(0, 10);
    const bucket = dailyMap.get(key);
    if (bucket) bucket.jobsIngested += 1;
  }

  for (const ex of inactiveRows) {
    const ts = ex.last_verified_at || ex.first_seen_at;
    if (!ts) continue;
    const key = String(ts).slice(0, 10);
    const bucket = dailyMap.get(key);
    if (bucket) bucket.jobsExpired += 1;
  }

  for (const bucket of dailyMap.values()) {
    bucket.netDelta = bucket.jobsIngested - bucket.jobsExpired;
  }

  // Hourly 24h pulse (shows both new rows and re-verified rows every hour)
  const hourlyMap = new Map<string, { hourLabel: string; added: number; verified: number }>();
  for (let i = 23; i >= 0; i--) {
    const dt = new Date(Date.now() - i * 60 * 60 * 1000);
    const key = dt.toISOString().slice(0, 13); // YYYY-MM-DDTHH
    hourlyMap.set(key, { hourLabel: key.slice(11, 13) + ":00", added: 0, verified: 0 });
  }

  for (const j of ingestedRows) {
    if (!j.first_seen_at) continue;
    const key = String(j.first_seen_at).slice(0, 13);
    const b = hourlyMap.get(key);
    if (b) b.added += 1;
  }

  for (const v of verified24hRows) {
    if (!v.last_verified_at) continue;
    const key = String(v.last_verified_at).slice(0, 13);
    const b = hourlyMap.get(key);
    if (b) b.verified += 1;
  }

  const laneNames = [
    { label: "Live-Discovery", path: "/api/jobs/live-sync", cadence: "Every 10m (:05/:15)", maxAgeMin: 15 },
    { label: "ATS-Portfolio", path: "/api/jobs/sync-portfolio", cadence: "Every 10m (:00/:10)", maxAgeMin: 15 },
    { label: "Snapshot-Refresh", path: "KV-Snapshot", cadence: "Every 5m", maxAgeMin: 8 },
    { label: "Auto-Heal-26-Gates", path: "/api/admin/heal-gates", cadence: "Every 5m", maxAgeMin: 8 },
    { label: "Hydrate-Descriptions", path: "/api/jobs/hydrate-descriptions", cadence: "Every 30m", maxAgeMin: 40 },
    { label: "Hygiene-Alerts", path: "/api/cron/sync-jobs", cadence: "Every 30m", maxAgeMin: 40 },
    { label: "Sweep-Active", path: "/api/jobs/sweep-active", cadence: "Every 30m", maxAgeMin: 40 },
  ];
  const laneHeartbeats: any[] = [];
  try {
    const { env } = getCloudflareContext();
    const kv = (env as Record<string, any>)?.JOBS_FAILOVER_KV;
    if (kv && typeof kv.get === "function") {
      let archCfg: any = null;
      try {
        const rawArch = await kv.get("ops:architecture:config_v1").catch(() => null);
        if (rawArch) archCfg = JSON.parse(rawArch);
      } catch {}
      const laneIntervalMap: Record<string, number | undefined> = {
        "Snapshot-Refresh": archCfg?.snapshotIntervalMin ?? 60,
        "Auto-Heal-26-Gates": archCfg?.autoHealIntervalMin ?? 15,
        "Live-Discovery": archCfg?.liveDiscoveryIntervalMin ?? 30,
        "ATS-Portfolio": archCfg?.atsPortfolioIntervalMin ?? 30,
        "Hydrate-Descriptions": archCfg?.hydrateIntervalMin ?? 60,
        "Hygiene-Alerts": archCfg?.hygieneIntervalMin ?? 60,
        "Sweep-Active": archCfg?.sweepIntervalMin ?? 60,
      };
      for (const item of laneNames) {
        const configuredMin = laneIntervalMap[item.label];
        const raw = await kv.get(`cron:lane:${item.label}`).catch(() => null);
        if (raw) {
          const parsed = JSON.parse(raw);
          const ageMin = parsed.lastRunAt
            ? Math.max(0, Math.floor((Date.now() - new Date(parsed.lastRunAt).getTime()) / 60000))
            : null;
          const effectiveCadence = configuredMin ? `Every ${configuredMin}m` : (parsed.cadence || item.cadence);
          const effectiveMaxAge = configuredMin ? Math.max(item.maxAgeMin, configuredMin + 10) : item.maxAgeMin;
          laneHeartbeats.push({
            ...parsed,
            path: parsed.path || item.path,
            cadence: effectiveCadence,
            ageMin,
            overdue: ageMin !== null && ageMin > effectiveMaxAge,
          });
        } else {
          laneHeartbeats.push({
            label: item.label,
            path: item.path,
            cadence: configuredMin ? `Every ${configuredMin}m` : item.cadence,
            status: null,
            ok: null,
            ageMin: null,
            overdue: false,
            detail: "Awaiting next cron tick",
          });
        }
      }
    }
  } catch {}

  try {
    const { data: bulkHbRows } = await admin
      .from("api_usage_logs")
      .select("created_at, endpoint, status_code, user_id")
      .eq("provider", "bulk_hydrate_agent")
      .order("created_at", { ascending: false })
      .limit(1);
    const latest = Array.isArray(bulkHbRows) && bulkHbRows[0] ? bulkHbRows[0] : null;
    let parsed: Record<string, any> = {};
    if (latest) {
      try { parsed = JSON.parse(String(latest.endpoint || "{}")); } catch {}
    }
    const ageMin = latest?.created_at
      ? Math.max(0, Math.floor((Date.now() - new Date(latest.created_at).getTime()) / 60000))
      : null;
    laneHeartbeats.push({
      label: "Bulk-Hydrate-Agent",
      path: "GitHub Actions · scripts/bulk-hydrate-agent.mjs",
      href: "https://github.com/modidarshan2849/CareerAI-1/actions/workflows/bulk-hydrate-agent.yml",
      cadence: "Every 4h (:15 UTC · $0)",
      status: latest ? (latest.status_code ?? 200) : null,
      ok: latest ? (latest.status_code ?? 200) < 400 && parsed.ok !== false : null,
      ageMin,
      overdue: ageMin !== null && ageMin > 300,
      durationMs: typeof parsed.ms === "number" ? parsed.ms : undefined,
      detail: latest
        ? `h=${parsed.h ?? 0} c=${parsed.c ?? 0} sal=${parsed.s ?? 0} cit=${parsed.f ?? 0} rem=${parsed.p ?? "?"} skip=${parsed.k ?? 0} (${latest.user_id || "gh"})`
        : "Awaiting first live run heartbeat",
    });
  } catch {}

  const integrations = [
    {
      name: "Supabase PostgreSQL & Auth",
      status: totalJobsRes.error ? "degraded" : "healthy",
      latencyMs: dbLatencyMs,
      keyPreview: maskSecret(process.env.SUPABASE_SERVICE_ROLE_KEY),
    },
    {
      name: "Stripe Billing & Trials",
      status: process.env.STRIPE_SECRET_KEY && process.env.STRIPE_WEBHOOK_SECRET ? "healthy" : "pending_key",
      latencyMs: null,
      keyPreview: maskSecret(process.env.STRIPE_SECRET_KEY),
    },
    {
      name: "Resend Role Alerts",
      status: process.env.RESEND_API_KEY ? "healthy" : "pending_key",
      latencyMs: null,
      keyPreview: maskSecret(process.env.RESEND_API_KEY),
    },
    {
      name: "Cloudflare 5m Cron",
      status: process.env.CRON_SECRET ? "healthy" : "pending_key",
      latencyMs: null,
      keyPreview: maskSecret(process.env.CRON_SECRET),
    },
    {
      name: "Google AdSense",
      status: process.env.NEXT_PUBLIC_ADSENSE_CLIENT_ID ? "healthy" : "pending_key",
      latencyMs: null,
      keyPreview: maskSecret(process.env.NEXT_PUBLIC_ADSENSE_CLIENT_ID),
    },
  ];

  return NextResponse.json({
    generatedAt: new Date().toISOString(),
    adminEmail: authedUser.email,
    kpis: {
      totalJobs: totalJobsRes.count || 0,
      activeJobs: activeJobsRes.count || 0,
      archivedJobs: archivedJobsRes.count || 0,
      totalUsers: allUsers.length,
      activeProSubscribers: activeProCount,
      activeTrials: activeTrialCount,
      savedJobsTotal: savedJobsRes.count || 0,
      activeRoleAlerts: alertsRes.count || 0,
    },
    integrations,
    laneHeartbeats,
    hourlyPulse: Array.from(hourlyMap.values()),
    dailySeries: Array.from(dailyMap.values()),
  });
}
