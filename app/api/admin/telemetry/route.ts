import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

function maskSecret(val?: string): string {
  if (!val) return "Not Configured";
  if (val.length <= 10) return "Configured (••••)";
  return `${val.slice(0, 7)}••••${val.slice(-4)}`;
}

function isAuthorizedAdmin(user: { id: string; email?: string }): boolean {
  const allowedIds = (process.env.ADMIN_USER_IDS || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const allowedEmails = (process.env.ADMIN_EMAILS || "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);

  if (allowedIds.length === 0 && allowedEmails.length === 0) {
    return process.env.NODE_ENV !== "production";
  }
  if (allowedIds.includes(user.id)) return true;
  if (user.email && allowedEmails.includes(user.email.toLowerCase())) return true;
  return false;
}

export async function GET(request: Request) {
  const authHeader = request.headers.get("authorization") || "";
  const token = authHeader.replace(/^Bearer\s+/i, "").trim();

  if (!token) {
    return NextResponse.json({ error: "Missing bearer token." }, { status: 401 });
  }

  const supabaseUrl = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "";
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "";

  if (!supabaseUrl || !serviceKey) {
    return NextResponse.json({ error: "Supabase service credentials missing." }, { status: 503 });
  }

  const authClient = createClient(supabaseUrl, anonKey);
  const { data: userData, error: userErr } = await authClient.auth.getUser(token);
  if (userErr || !userData?.user) {
    return NextResponse.json({ error: "Invalid or expired session." }, { status: 401 });
  }

  if (!isAuthorizedAdmin(userData.user)) {
    return NextResponse.json({ error: "Forbidden: Admin access only." }, { status: 403 });
  }

  const t0 = Date.now();
  const admin = createClient(supabaseUrl, serviceKey);

  const [
    totalJobsRes,
    activeJobsRes,
    archivedJobsRes,
    prefsRes,
    savedJobsRes,
    alertsRes,
    usersListRes,
    recentJobsRes
  ] = await Promise.all([
    admin.from("verified_jobs").select("id", { count: "exact", head: true }),
    admin.from("verified_jobs").select("id", { count: "exact", head: true }).neq("is_active", false),
    admin.from("verified_jobs").select("id", { count: "exact", head: true }).eq("is_active", false),
    admin.from("user_preferences").select("user_id, is_pro, subscription_plan, subscription_status, trial_ends_at, updated_at"),
    admin.from("user_saved_jobs").select("id", { count: "exact", head: true }),
    admin.from("user_job_alerts").select("id", { count: "exact", head: true }).eq("is_active", true),
    admin.auth.admin.listUsers({ page: 1, perPage: 1000 }),
    admin
      .from("verified_jobs")
      .select("first_seen_at")
      .gte("first_seen_at", new Date(Date.now() - 14 * 24 * 60 * 60 * 1000).toISOString())
      .limit(5000)
  ]);

  const dbLatencyMs = Date.now() - t0;
  const allUsers = usersListRes.data?.users || [];
  const prefs = prefsRes.data || [];

  const activeProCount = prefs.filter((p) => p.is_pro && p.subscription_status === "active").length;
  const activeTrialCount = prefs.filter((p) => p.is_pro && p.subscription_status === "trialing").length;

  const dailyMap = new Map<string, { date: string; newUsers: number; jobsIngested: number }>();
  for (let i = 13; i >= 0; i--) {
    const d = new Date(Date.now() - i * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    dailyMap.set(d, { date: d, newUsers: 0, jobsIngested: 0 });
  }

  for (const u of allUsers) {
    if (!u.created_at) continue;
    const key = u.created_at.slice(0, 10);
    const bucket = dailyMap.get(key);
    if (bucket) bucket.newUsers += 1;
  }

  for (const j of recentJobsRes.data || []) {
    if (!j.first_seen_at) continue;
    const key = j.first_seen_at.slice(0, 10);
    const bucket = dailyMap.get(key);
    if (bucket) bucket.jobsIngested += 1;
  }

  const integrations = [
    {
      name: "Supabase PostgreSQL & Auth",
      status: totalJobsRes.error ? "degraded" : "healthy",
      latencyMs: dbLatencyMs,
      keyPreview: maskSecret(process.env.SUPABASE_SERVICE_ROLE_KEY)
    },
    {
      name: "Stripe Billing & Trials",
      status: process.env.STRIPE_SECRET_KEY && process.env.STRIPE_WEBHOOK_SECRET ? "healthy" : "pending_key",
      latencyMs: null,
      keyPreview: maskSecret(process.env.STRIPE_SECRET_KEY)
    },
    {
      name: "Resend Role Alerts",
      status: process.env.RESEND_API_KEY ? "healthy" : "pending_key",
      latencyMs: null,
      keyPreview: maskSecret(process.env.RESEND_API_KEY)
    },
    {
      name: "Vercel 6-Hour Cron",
      status: process.env.CRON_SECRET ? "healthy" : "pending_key",
      latencyMs: null,
      keyPreview: maskSecret(process.env.CRON_SECRET)
    },
    {
      name: "Google AdSense",
      status: process.env.NEXT_PUBLIC_ADSENSE_CLIENT_ID ? "healthy" : "pending_key",
      latencyMs: null,
      keyPreview: maskSecret(process.env.NEXT_PUBLIC_ADSENSE_CLIENT_ID)
    }
  ];

  return NextResponse.json({
    generatedAt: new Date().toISOString(),
    adminEmail: userData.user.email,
    kpis: {
      totalJobs: totalJobsRes.count || 0,
      activeJobs: activeJobsRes.count || 0,
      archivedJobs: archivedJobsRes.count || 0,
      totalUsers: allUsers.length,
      activeProSubscribers: activeProCount,
      activeTrials: activeTrialCount,
      savedJobsTotal: savedJobsRes.count || 0,
      activeRoleAlerts: alertsRes.count || 0
    },
    integrations,
    dailySeries: Array.from(dailyMap.values())
  });
}

