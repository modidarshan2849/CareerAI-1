import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { createServerClient } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";
import { isReadOnlyAdminAgentToken } from "@/lib/adminAgentAuth";
import { getSupabaseCatalogUsageSummary } from "@/lib/jobsFailoverLane";
import {
  ArchitectureScheduleConfig,
  buildConfigRecommendation,
  DEFAULT_FREE_CONFIG,
  emptyKvStats,
  KV_ARCH_CONFIG_KEY,
  KV_ARCH_STATS_KEY,
  rollKvStatsDate,
} from "@/lib/architectureConfig";

export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = { "Cache-Control": "private, no-store, max-age=0" };

function isAuthorizedAdmin(user: { id: string; email?: string | null }): boolean {
  const allowedIds = (process.env.ADMIN_USER_IDS || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const allowedEmails = new Set(
    [
      "modi.darshan268@gmail.com",
      ...(process.env.ADMIN_EMAILS || "").split(","),
      ...(process.env.ADMIN_ALLOWED_EMAILS || "").split(","),
    ]
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean)
  );
  if (allowedIds.includes(user.id)) return true;
  if (user.email && allowedEmails.has(user.email.toLowerCase())) return true;
  return false;
}

async function authorizeAdminRequest(
  req: Request,
  allowReadOnlyAgent: boolean
): Promise<NextResponse | null> {
  const supabaseUrl = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "";
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "";

  const authHeader = req.headers.get("authorization") || "";
  const token = authHeader.replace(/^Bearer\s+/i, "").trim();

  if (token && isReadOnlyAdminAgentToken(token)) {
    if (allowReadOnlyAgent) return null;
    return NextResponse.json(
      { ok: false, error: "Forbidden: Read-only agent token cannot modify architecture config." },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }

  let authedUser: { id: string; email?: string | null } | null = null;

  if (token && supabaseUrl && anonKey) {
    try {
      const authClient = createClient(supabaseUrl, anonKey, { auth: { persistSession: false } });
      const { data: userData, error: userErr } = await authClient.auth.getUser(token);
      if (!userErr && userData?.user) {
        authedUser = userData.user;
      }
    } catch {}
  }

  if (!authedUser && supabaseUrl && anonKey) {
    try {
      const cookieStore = await cookies();
      const hasAuthCookie = cookieStore.getAll().some(
        (c) =>
          Boolean(c.value) &&
          (/^sb-[a-z0-9_-]+-auth-token(?:\.\d+)?$/i.test(c.name) ||
            c.name === "sb-access-token" ||
            c.name === "careerai_session")
      );
      if (hasAuthCookie) {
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
      }
    } catch {}
  }

  if (!authedUser) {
    return NextResponse.json(
      { ok: false, error: "Unauthorized: Admin session required." },
      { status: 401, headers: NO_STORE_HEADERS }
    );
  }

  if (!isAuthorizedAdmin(authedUser)) {
    return NextResponse.json(
      { ok: false, error: "Forbidden: Admin access only." },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }

  return null;
}

async function getKvBinding(): Promise<any | null> {
  try {
    const { getCloudflareContext } = await import("@opennextjs/cloudflare");
    const kv = (getCloudflareContext({ async: false })?.env as any)?.JOBS_FAILOVER_KV;
    if (kv && typeof kv.get === "function") return kv;
  } catch {}
  const fallback = (globalThis as any)?.__env?.JOBS_FAILOVER_KV;
  return fallback && typeof fallback.get === "function" ? fallback : null;
}

export async function GET(req: NextRequest) {
  const authError = await authorizeAdminRequest(req, true);
  if (authError) return authError;

  try {
    const kv = await getKvBinding();
    let config: ArchitectureScheduleConfig = { ...DEFAULT_FREE_CONFIG };
    let stats = emptyKvStats();
    const laneSnapshots: Record<string, any> = {};

    if (kv) {
      const [rawCfg, rawStats] = await Promise.all([
        kv.get(KV_ARCH_CONFIG_KEY).catch(() => null),
        kv.get(KV_ARCH_STATS_KEY).catch(() => null),
      ]);
      if (rawCfg) {
        try { config = { ...DEFAULT_FREE_CONFIG, ...JSON.parse(rawCfg) }; } catch {}
      }
      if (rawStats) {
        try { stats = rollKvStatsDate({ ...emptyKvStats(), ...JSON.parse(rawStats) }); } catch {}
      }

      const laneNames = [
        "Snapshot-Refresh",
        "Auto-Heal-26-Gates",
        "ATS-Portfolio",
        "Live-Discovery",
        "Hydrate-Descriptions",
        "Hygiene-Alerts",
        "Sweep-Active",
        "Daily-Digest",
      ];
      await Promise.all(
        laneNames.map(async (lane) => {
          const raw = await kv.get(`cron:lane:${lane}`).catch(() => null);
          if (raw) {
            try { laneSnapshots[lane] = JSON.parse(raw); } catch {}
          }
        })
      );
    }

    // Read external GitHub Actions bulk hydration agent heartbeat from api_usage_logs
    try {
      const sbUrl = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "";
      const sbKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "";
      if (sbUrl && sbKey) {
        const sb = createClient(sbUrl, sbKey, { auth: { persistSession: false } });
        const { data: hbRows } = await sb
          .from("api_usage_logs")
          .select("created_at, endpoint, status_code, user_id")
          .eq("provider", "bulk_hydrate_agent")
          .order("created_at", { ascending: false })
          .limit(1);
        const latest = Array.isArray(hbRows) && hbRows[0] ? hbRows[0] : null;
        if (latest) {
          let parsed: Record<string, any> = {};
          try { parsed = JSON.parse(String(latest.endpoint || "{}")); } catch {}
          laneSnapshots["Bulk-Hydrate-Agent"] = {
            label: "Bulk-Hydrate-Agent",
            ranAt: latest.created_at,
            timestamp: latest.created_at,
            status: latest.status_code ?? 200,
            ok: (latest.status_code ?? 200) < 400 && parsed.ok !== false,
            durationMs: typeof parsed.ms === "number" ? parsed.ms : null,
            source: latest.user_id || "github_actions",
            detail: `h=${parsed.h ?? 0} c=${parsed.c ?? 0} sal=${parsed.s ?? 0} cit=${parsed.f ?? 0} rem=${parsed.p ?? "?"} skip=${parsed.k ?? 0}`,
            metrics: parsed,
          };
        }
      }
    } catch {}

    const recommendation = buildConfigRecommendation(config, stats);
    const catalogUsage = await getSupabaseCatalogUsageSummary(7).catch(() => null);
    return NextResponse.json(
      {
        ok: true,
        kvBound: Boolean(kv),
        config,
        stats,
        recommendation,
        catalogUsage,
        laneSnapshots,
        utcNow: new Date().toISOString(),
      },
      { headers: NO_STORE_HEADERS }
    );
  } catch (err: any) {
    return NextResponse.json(
      { ok: false, error: err?.message || "Failed to load architecture state" },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

export async function POST(req: NextRequest) {
  const authError = await authorizeAdminRequest(req, false);
  if (authError) return authError;

  try {
    const body = await req.json().catch(() => ({}));
    const kv = await getKvBinding();
    if (!kv || typeof kv.put !== "function") {
      return NextResponse.json(
        { ok: false, error: "JOBS_FAILOVER_KV binding unavailable" },
        { status: 503, headers: NO_STORE_HEADERS }
      );
    }

    const clamp = (v: unknown, fallback: number, min = 5, max = 1440) => {
      const n = Number(v);
      return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : fallback;
    };

    const planTier = body?.planTier === "paid" ? "paid" : "free";
    const supabaseReadMode =
      body?.supabaseReadMode === "off"
        ? "off"
        : body?.supabaseReadMode === "primary"
        ? "primary"
        : "lane-x";
    const nextConfig: ArchitectureScheduleConfig = {
      planTier,
      supabaseReadMode,
      dailyKvPutLimit: planTier === "paid" ? 33000 : 1000,
      dailyKvPutSoftCap: clamp(body?.dailyKvPutSoftCap, planTier === "paid" ? 30000 : 850, 100, 33000),
      snapshotIntervalMin: clamp(body?.snapshotIntervalMin, 60, 5, 360),
      autoHealIntervalMin: clamp(body?.autoHealIntervalMin, 15, 5, 120),
      liveDiscoveryIntervalMin: clamp(body?.liveDiscoveryIntervalMin, 30, 5, 240),
      atsPortfolioIntervalMin: clamp(body?.atsPortfolioIntervalMin, 30, 5, 240),
      hydrateIntervalMin: clamp(body?.hydrateIntervalMin, 60, 15, 360),
      hygieneIntervalMin: clamp(body?.hygieneIntervalMin, 60, 15, 360),
      sweepIntervalMin: clamp(body?.sweepIntervalMin, 60, 15, 360),
      updatedAt: new Date().toISOString(),
    };

    await kv.put(KV_ARCH_CONFIG_KEY, JSON.stringify(nextConfig));
    return NextResponse.json({ ok: true, config: nextConfig }, { headers: NO_STORE_HEADERS });
  } catch (err: any) {
    return NextResponse.json(
      { ok: false, error: err?.message || "Failed to save architecture config" },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
