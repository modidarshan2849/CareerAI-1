export const KV_ARCH_CONFIG_KEY = "ops:architecture:config_v1";
export const KV_ARCH_STATS_KEY = "ops:architecture:kv_stats_v1";

export interface ArchitectureScheduleConfig {
  planTier: "free" | "paid";
  supabaseReadMode?: "lane-x" | "off" | "primary";
  dailyKvPutLimit: number;
  dailyKvPutSoftCap: number;
  snapshotIntervalMin: number;
  autoHealIntervalMin: number;
  liveDiscoveryIntervalMin: number;
  atsPortfolioIntervalMin: number;
  hydrateIntervalMin: number;
  hygieneIntervalMin: number;
  sweepIntervalMin: number;
  updatedAt: string;
}

export interface KvDailyUsageStats {
  todayDateUtc: string;
  todayPuts: number;
  todayByLane: Record<string, number>;
  yesterdayDateUtc: string;
  yesterdayPuts: number;
  yesterdayByLane: Record<string, number>;
  lastError: { message: string; lane: string; at: string } | null;
}

export interface ConfigRecommendation {
  status: "healthy" | "warning" | "critical";
  reason: string;
  projectedDailyPuts: number;
  suggestedDailyPuts: number;
  suggestedConfig: ArchitectureScheduleConfig | null;
}

export const DEFAULT_FREE_CONFIG: ArchitectureScheduleConfig = {
  planTier: "free",
  supabaseReadMode: "lane-x",
  dailyKvPutLimit: 1000,
  dailyKvPutSoftCap: 850,
  snapshotIntervalMin: 60,
  autoHealIntervalMin: 15,
  liveDiscoveryIntervalMin: 30,
  atsPortfolioIntervalMin: 30,
  hydrateIntervalMin: 60,
  hygieneIntervalMin: 60,
  sweepIntervalMin: 60,
  updatedAt: new Date(0).toISOString(),
};

export function utcDateKey(d = new Date()): string {
  return d.toISOString().slice(0, 10);
}

export function emptyKvStats(now = new Date()): KvDailyUsageStats {
  const today = utcDateKey(now);
  const yest = utcDateKey(new Date(now.getTime() - 86400000));
  return {
    todayDateUtc: today,
    todayPuts: 0,
    todayByLane: {},
    yesterdayDateUtc: yest,
    yesterdayPuts: 0,
    yesterdayByLane: {},
    lastError: null,
  };
}

export function rollKvStatsDate(stats: KvDailyUsageStats, now = new Date()): KvDailyUsageStats {
  const today = utcDateKey(now);
  if (stats.todayDateUtc === today) return stats;
  const yest = utcDateKey(new Date(now.getTime() - 86400000));
  return {
    todayDateUtc: today,
    todayPuts: 0,
    todayByLane: {},
    yesterdayDateUtc: stats.todayDateUtc === yest ? stats.todayDateUtc : yest,
    yesterdayPuts: stats.todayDateUtc === yest ? stats.todayPuts : 0,
    yesterdayByLane: stats.todayDateUtc === yest ? { ...stats.todayByLane } : {},
    lastError: stats.lastError || null,
  };
}

export function estimateDailyKvPuts(cfg: ArchitectureScheduleConfig): number {
  const perDay = (mins: number) => Math.floor(1440 / Math.max(5, mins));
  const snapshotPuts = perDay(cfg.snapshotIntervalMin) * 6; // ~5 shards + manifest/heartbeat
  const laneHeartbeats =
    perDay(cfg.autoHealIntervalMin) +
    perDay(cfg.liveDiscoveryIntervalMin) +
    perDay(cfg.atsPortfolioIntervalMin) +
    perDay(cfg.hydrateIntervalMin) +
    perDay(cfg.hygieneIntervalMin) +
    perDay(cfg.sweepIntervalMin) +
    2; // daily lanes
  return snapshotPuts + laneHeartbeats;
}

export function buildConfigRecommendation(
  cfg: ArchitectureScheduleConfig,
  stats: KvDailyUsageStats
): ConfigRecommendation {
  const projectedDailyPuts = estimateDailyKvPuts(cfg);
  const peakActual = Math.max(stats.todayPuts, stats.yesterdayPuts);
  const overSoftCap = projectedDailyPuts > cfg.dailyKvPutSoftCap || peakActual > cfg.dailyKvPutSoftCap;
  const nearSoftCap = projectedDailyPuts > cfg.dailyKvPutSoftCap * 0.8 || peakActual > cfg.dailyKvPutSoftCap * 0.8;

  if (!overSoftCap && !nearSoftCap) {
    return {
      status: "healthy",
      reason: `Projected ${projectedDailyPuts} puts/day (Today: ${stats.todayPuts}, Yesterday: ${stats.yesterdayPuts}) is safely under your ${cfg.dailyKvPutSoftCap} soft cap.`,
      projectedDailyPuts,
      suggestedDailyPuts: projectedDailyPuts,
      suggestedConfig: null,
    };
  }

  const suggested: ArchitectureScheduleConfig = {
    ...cfg,
    snapshotIntervalMin: cfg.planTier === "free" ? 60 : 15,
    autoHealIntervalMin: cfg.planTier === "free" ? 15 : 5,
    liveDiscoveryIntervalMin: cfg.planTier === "free" ? 30 : 10,
    atsPortfolioIntervalMin: cfg.planTier === "free" ? 30 : 10,
    hydrateIntervalMin: 60,
    hygieneIntervalMin: 60,
    sweepIntervalMin: 60,
    updatedAt: new Date().toISOString(),
  };

  const suggestedDailyPuts = estimateDailyKvPuts(suggested);
  return {
    status: overSoftCap ? "critical" : "warning",
    reason: overSoftCap
      ? `Usage/projection (${Math.max(projectedDailyPuts, peakActual)} puts/day) exceeds the ${cfg.dailyKvPutSoftCap} soft cap. Apply the suggested schedule to drop to ~${suggestedDailyPuts} puts/day.`
      : `Approaching the ${cfg.dailyKvPutSoftCap} daily soft cap. Throttling Snapshot-Refresh to ${suggested.snapshotIntervalMin}m reduces daily writes to ~${suggestedDailyPuts} puts/day.`,
    projectedDailyPuts,
    suggestedDailyPuts,
    suggestedConfig: suggested,
  };
}

export const SUPABASE_FREE_MONTHLY_EGRESS_BYTES = 5 * 1024 * 1024 * 1024; // 5 GB Free tier
export const SUPABASE_DAILY_EGRESS_BUDGET_BYTES = Math.round(SUPABASE_FREE_MONTHLY_EGRESS_BYTES / 30); // ~170.67 MB/day
export const KV_CATALOG_USAGE_PREFIX = "ops:catalog:usage:";

export interface SupabaseCatalogDailyUsage {
  dateUtc: string;
  reads: number;
  rowsReturned: number;
  approxBytes: number;
  byLane: Record<string, { reads: number; rowsReturned: number; approxBytes: number }>;
  updatedAt: string;
}

export interface SupabaseCatalogUsageSummary {
  fromTodayUtc: string;
  todayReads: number;
  todayRows: number;
  todayBytes: number;
  todayMb: number;
  dailyBudgetMb: number;
  todayUsagePct: number;
  projectedMonthlyGb: number;
  monthlyLimitGb: number;
  isOveruse: boolean;
  overuseReasons: string[];
  dailyHistory: SupabaseCatalogDailyUsage[];
}

export function evaluateCatalogOveruse(
  today: SupabaseCatalogDailyUsage,
  now = new Date()
): { isOveruse: boolean; todayUsagePct: number; projectedMonthlyGb: number; overuseReasons: string[] } {
  const todayBytes = Math.max(0, Number(today.approxBytes || 0));
  const todayUsagePct = Number(((todayBytes / SUPABASE_DAILY_EGRESS_BUDGET_BYTES) * 100).toFixed(1));
  const utcHour = Math.max(1, now.getUTCHours() + now.getUTCMinutes() / 60);
  const projectedDailyBytes = (todayBytes / utcHour) * 24;
  const projectedMonthlyGb = Number(((projectedDailyBytes * 30) / (1024 * 1024 * 1024)).toFixed(2));
  const monthlyLimitGb = Number((SUPABASE_FREE_MONTHLY_EGRESS_BYTES / (1024 * 1024 * 1024)).toFixed(1));

  const overuseReasons: string[] = [];
  if (todayBytes > SUPABASE_DAILY_EGRESS_BUDGET_BYTES) {
    overuseReasons.push(
      "Today's egress (" + (todayBytes / (1024 * 1024)).toFixed(2) + " MB) exceeded the ~" +
      (SUPABASE_DAILY_EGRESS_BUDGET_BYTES / (1024 * 1024)).toFixed(1) + " MB daily 5 GB/mo baseline."
    );
  }
  if (projectedMonthlyGb > monthlyLimitGb) {
    overuseReasons.push(
      "Projected monthly egress from today (" + projectedMonthlyGb.toFixed(2) + " GB) exceeds Supabase's " +
      monthlyLimitGb.toFixed(1) + " GB Free limit."
    );
  }

  return {
    isOveruse: overuseReasons.length > 0,
    todayUsagePct,
    projectedMonthlyGb,
    overuseReasons,
  };
}
