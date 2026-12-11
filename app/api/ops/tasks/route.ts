import { NextResponse } from "next/server";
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

export async function GET() {
  try {
    const [data, edgeTasks] = await Promise.all([
      getOpsTasksAndLearningLog(),
      readLiveEdgeOpsTasks(),
    ]);

    const existingIds = new Set((data.tasks || []).map((t) => t.id));
    const mergedTasks = [
      ...edgeTasks.filter((t) => !existingIds.has(t.id)),
      ...(data.tasks || []),
    ];

    const summary = {
      red: mergedTasks.filter((t) => t.status === "red").length,
      amber: mergedTasks.filter((t) => t.status === "amber").length,
      green: mergedTasks.filter((t) => t.status === "green").length,
    };

    return NextResponse.json({
      ok: true,
      ...data,
      tasks: mergedTasks,
      summary,
    });
  } catch (err: any) {
    return NextResponse.json(
      { ok: false, error: err?.message || "Failed to load ops tasks" },
      { status: 500 }
    );
  }
}
