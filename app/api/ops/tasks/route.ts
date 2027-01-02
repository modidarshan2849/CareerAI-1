import { NextResponse } from "next/server";
import { authorizeAdminOrCron, NO_STORE_HEADERS } from "@/lib/adminRouteAuth";
import { getOpsTasksAndLearningLog, type OpsTaskItem } from "@/lib/opsTasksEngine";
import {
  buildConfigRecommendation,
  DEFAULT_FREE_CONFIG,
  emptyKvStats,
  KV_ARCH_CONFIG_KEY,
  KV_ARCH_STATS_KEY,
  rollKvStatsDate,
  type ArchitectureScheduleConfig,
  type KvDailyUsageStats,
} from "@/lib/architectureConfig";

export const dynamic = "force-dynamic";

async function getKvBinding(): Promise<any | null> {
  try {
    const { getCloudflareContext } = await import("@opennextjs/cloudflare");
    const kv = (getCloudflareContext({ async: false })?.env as any)?.JOBS_FAILOVER_KV;
    if (kv && typeof kv.get === "function") return kv;
  } catch {}
  const fallback = (globalThis as any)?.__env?.JOBS_FAILOVER_KV;
  return fallback && typeof fallback.get === "function" ? fallback : null;
}

async function readLiveEdgeOpsTasks(): Promise<OpsTaskItem[]> {
  const dynamicTasks: OpsTaskItem[] = [];
  const kv = await getKvBinding();
  if (!kv) return dynamicTasks;

  // 1. Check all cron lanes for non-200 / failed heartbeats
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

  const failedLanes: Array<{ lane: string; status: number; preview: string }> = [];
  await Promise.all(
    laneNames.map(async (lane) => {
      const raw = await kv.get(`cron:lane:${lane}`).catch(() => null);
      if (!raw) return;
      try {
        const parsed = JSON.parse(raw);
        if (parsed && parsed.ok === false) {
          failedLanes.push({
            lane,
            status: Number(parsed.status) || 500,
            preview: String(parsed.preview || "Lane returned error").slice(0, 140),
          });
        }
      } catch {}
    })
  );

  for (const f of failedLanes) {
    dynamicTasks.push({
      id: `cron-lane-fail-${f.lane.toLowerCase()}`,
      cadence: "Weekly",
      title: `Cron Lane Error: ${f.lane} (HTTP ${f.status})`,
      area: "alerts",
      severity: "red",
      status: "red",
      detail: `${f.lane} last returned HTTP ${f.status}: ${f.preview}`,
      steps: [
        "Open /admin/telemetry to inspect the full lane response payload.",
        "Verify upstream API / Supabase credentials and endpoint health.",
        "Re-run or adjust cadence in /admin/architecture if rate-limited.",
      ],
      passCriteria: `${f.lane} returns HTTP 200 on the next scheduled tick.`,
      quickLink: "/admin/telemetry",
      quickLinkLabel: "Open Telemetry",
      learningHint: "Repeated 404/429 responses on a single lane usually indicate a stale ATS slug or quota cap.",
    });
  }

  // 2. Check Today & Yesterday KV write quota + Auto-Advisor recommendation
  try {
    const [rawCfg, rawStats] = await Promise.all([
      kv.get(KV_ARCH_CONFIG_KEY).catch(() => null),
      kv.get(KV_ARCH_STATS_KEY).catch(() => null),
    ]);
    const cfg: ArchitectureScheduleConfig = rawCfg
      ? { ...DEFAULT_FREE_CONFIG, ...JSON.parse(rawCfg) }
      : { ...DEFAULT_FREE_CONFIG };
    const stats: KvDailyUsageStats = rawStats
      ? rollKvStatsDate({ ...emptyKvStats(), ...JSON.parse(rawStats) })
      : emptyKvStats();
    const rec = buildConfigRecommendation(cfg, stats);

    if (rec.status !== "healthy" || stats.lastError) {
      const sev = rec.status === "critical" || stats.lastError ? "red" : "amber";
      dynamicTasks.push({
        id: "kv-write-quota-guard",
        cadence: "Weekly",
        title: `Cloudflare KV Write Quota (${stats.todayPuts}/${cfg.dailyKvPutLimit} today, ${stats.yesterdayPuts} yesterday)`,
        area: "quotas",
        severity: sev,
        status: sev,
        detail: stats.lastError
          ? `${rec.reason} Last guard event: ${stats.lastError.lane} — ${stats.lastError.message}`
          : rec.reason,
        steps: [
          "Open /admin/architecture to review Today vs. Yesterday KV put counts by lane.",
          "Click 'Apply Suggested Config' to throttle Snapshot-Refresh and stay under the soft cap.",
          "Or upgrade to Cloudflare Workers Paid ($5/mo) for 1,000,000 KV writes/month.",
        ],
        passCriteria: `Daily KV puts remain below ${cfg.dailyKvPutSoftCap}/${cfg.dailyKvPutLimit} with zero 429 blocks.`,
        quickLink: "/admin/architecture",
        quickLinkLabel: "Open Architecture & Quota Guard",
        learningHint: "Snapshot-Refresh accounts for ~6 KV puts per run; moving it from 5m to 60m cuts daily writes by >80%.",
      });
    }
  } catch {}

  return dynamicTasks;
}

const KV_CLIENT_ERRORS_KEY = "ops:client_errors:v1";

async function readClientErrorTasks(): Promise<OpsTaskItem[]> {
  try {
    const kv = await getKvBinding();
    if (!kv) return [];
    const raw = await kv.get(KV_CLIENT_ERRORS_KEY);
    if (!raw) return [];
    const list: any[] = JSON.parse(raw);
    if (!Array.isArray(list) || list.length === 0) return [];

    const cutoff = Date.now() - 24 * 60 * 60 * 1000;
    const recent = list.filter((e) => {
      const t = Date.parse(String(e?.ts || ""));
      return Number.isFinite(t) && t >= cutoff;
    });
    if (recent.length === 0) return [];

    let mobile = 0;
    let desktop = 0;
    let critical = 0;
    const paths = new Set<string>();
    const samples: string[] = [];

    for (const e of recent) {
      const w = Number(String(e?.viewport || "").split("x")[0] || "0");
      if (w > 0 && w < 768) mobile++;
      else desktop++;
      if (e?.autoHealSuggested || /418|hydration|ReferenceError|Cannot access/i.test(String(e?.message || ""))) {
        critical++;
      }
      if (e?.path) paths.add(String(e.path));
      if (samples.length < 3 && e?.message) {
        samples.push(`[${e.path || "/"} · ${e.viewport || "?"}] ${String(e.message).slice(0, 110)}`);
      }
    }

    const sev = critical > 0 ? "red" : "amber";
    return [
      {
        id: "edge-client-errors-24h",
        cadence: "Weekly",
        title: `Client / Mobile UI Failures (${recent.length} in 24h · ${mobile} mobile, ${desktop} web)`,
        area: "alerts",
        severity: sev,
        status: sev,
        detail: `Captured ${recent.length} runtime/hydration errors across ${Array.from(paths).slice(0, 5).join(", ") || "/"}. Samples: ${samples.join(" | ")}`,
        steps: [
          "Inspect top failing path & viewport above (React #418 = SSR/client mismatch; ReferenceError = TDZ/order bug).",
          "Run /api/admin/heal-gates if stale KV snapshot or expired jobs triggered client fallback errors.",
          "Deploy fix and verify 0 new beacons in ops:client_errors:v1."
        ],
        passCriteria: "0 uncaught client/mobile errors recorded over the last 24 hours.",
        quickLink: "/admin/telemetry",
        quickLinkLabel: "Open Telemetry",
        learningHint: "Auto-captured by ClientErrorTelemetry on web and mobile viewports."
      }
    ];
  } catch {
    return [];
  }
}

export async function GET(req: Request) {
  const auth = await authorizeAdminOrCron(req, {
    allowCronToken: true,
    errorMessage: "Unauthorized: Admin access required.",
  });
  if (!auth.ok) return auth.response;

  try {
    const [data, edgeTasks, clientTasks] = await Promise.all([
      getOpsTasksAndLearningLog(),
      readLiveEdgeOpsTasks(),
      readClientErrorTasks(),
    ]);

    const existingIds = new Set((data.tasks || []).map((t) => t.id));
    const mergedTasks = [
      ...clientTasks.filter((t) => !existingIds.has(t.id)),
      ...edgeTasks.filter((t) => !existingIds.has(t.id)),
      ...(data.tasks || []),
    ];

    const summary = {
      red: mergedTasks.filter((t) => t.status === "red").length,
      amber: mergedTasks.filter((t) => t.status === "amber").length,
      green: mergedTasks.filter((t) => t.status === "green").length,
    };

    return NextResponse.json(
      {
        ok: true,
        ...data,
        tasks: mergedTasks,
        summary,
      },
      { headers: NO_STORE_HEADERS }
    );
  } catch (err: any) {
    return NextResponse.json(
      { ok: false, error: err?.message || "Failed to load ops tasks" },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

export async function POST(req: Request) {
  const auth = await authorizeAdminOrCron(req, {
    allowCronToken: true,
    errorMessage: "Unauthorized: Admin access required.",
  });
  if (!auth.ok) return auth.response;

  try {
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return NextResponse.json(
        { ok: false, error: "invalid_payload" },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    const kv = await getKvBinding();
    if (!kv) {
      return NextResponse.json({ ok: true, stored: false }, { headers: NO_STORE_HEADERS });
    }
    const raw = await kv.get(KV_CLIENT_ERRORS_KEY);
    const list: any[] = raw ? JSON.parse(raw) : [];
    const entry = {
      kind: String((body as any).kind || "client_error").slice(0, 64),
      message: String((body as any).message || "").slice(0, 500),
      path: String((body as any).path || "").slice(0, 200),
      viewport: String((body as any).viewport || "").slice(0, 32),
      ua: String((body as any).ua || "").slice(0, 160),
      autoHealSuggested: Boolean((body as any).autoHealSuggested),
      ts: String((body as any).ts || new Date().toISOString()),
    };
    const next = [entry, ...list].slice(0, 100);
    await kv.put(KV_CLIENT_ERRORS_KEY, JSON.stringify(next), { expirationTtl: 60 * 60 * 24 * 7 });
    let autoHealQueued = false;
    if (entry.autoHealSuggested) {
      const lastHeal = Number((await kv.get("ops:autoheal:client_err_ts")) || "0");
      if (Date.now() - lastHeal > 15 * 60 * 1000) {
        await kv.put("ops:autoheal:client_err_ts", String(Date.now()), { expirationTtl: 3600 });
        autoHealQueued = true;
      }
    }
    return NextResponse.json(
      { ok: true, stored: true, count: next.length, autoHealQueued },
      { headers: NO_STORE_HEADERS }
    );
  } catch {
    return NextResponse.json({ ok: false }, { status: 500, headers: NO_STORE_HEADERS });
  }
}
