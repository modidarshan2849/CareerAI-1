import { getCloudflareContext } from "@opennextjs/cloudflare";
const SNAPSHOT_CACHE_URL = "https://careerai.internal/__internal_jobs_snapshot_v1";
const KV_SNAPSHOT_KEY = "careerai:jobs_snapshot_v1";
export const KV_DELTA_BUFFER_KEY = "careerai:jobs_delta_buffer_v1";
const KV_WRITE_COOLDOWN_MS = 5000;
let lastKvWriteAtMs = 0;

export interface FailoverSnapshotPayload {
  savedAt: string;
  jobs: Array<Record<string, unknown>>;
}

export type SupabaseLaneMode = "lane-x" | "off" | "primary";

export interface LaneParityReport {
  sourceLane: string;
  targetLane: string;
  sourceCount: number;
  targetCount: number;
  matchedKeys: number;
  missingInTarget: string[];
  extraInTarget: string[];
  fieldMismatches: Array<{ key: string; field: string; sourceVal: unknown; targetVal: unknown }>;
  parityScorePct: number;
  identical: boolean;
}

export function getSupabaseLaneMode(): SupabaseLaneMode {
  const disabledFlag = String(process.env.DISABLE_SUPABASE_READS || "").trim().toLowerCase();
  if (disabledFlag === "true" || disabledFlag === "1" || disabledFlag === "yes") {
    return "off";
  }
  const raw = String(process.env.SUPABASE_LANE_MODE || "lane-x").trim().toLowerCase();
  if (raw === "off" || raw === "disabled" || raw === "none") return "off";
  if (raw === "primary" || raw === "lane-1") return "primary";
  return "lane-x";
}

export function isSupabaseReadEnabled(): boolean {
  return getSupabaseLaneMode() !== "off";
}

export async function resolveEffectiveSupabaseLaneMode(): Promise<SupabaseLaneMode> {
  const disabledFlag = String(process.env.DISABLE_SUPABASE_READS || "").trim().toLowerCase();
  if (disabledFlag === "true" || disabledFlag === "1" || disabledFlag === "yes") {
    return "off";
  }
  try {
    const kv = await getKvBinding();
    if (kv) {
      const rawCfg = await kv.get("ops:architecture:config_v1").catch(() => null);
      if (rawCfg) {
        const parsed = JSON.parse(rawCfg);
        const mode = String(parsed?.supabaseReadMode || "").trim().toLowerCase();
        if (mode === "off" || mode === "disabled" || mode === "none") return "off";
        if (mode === "primary" || mode === "lane-1") return "primary";
        if (mode === "lane-x") return "lane-x";
      }
    }
  } catch {}
  return getSupabaseLaneMode();
}

function getDefaultCache(): Cache | null {
  try {
    const c = (globalThis as any)?.caches?.default;
    if (c && typeof c.match === "function" && typeof c.put === "function") return c;
  } catch {}
  return null;
}

async function getKvBinding(): Promise<{ get: (k: string, t?: string) => Promise<any>; put: (k: string, v: string, opts?: any) => Promise<void> } | null> {
  try {
    let cfEnv: any = null;
    try {
      cfEnv = getCloudflareContext({ async: false })?.env;
    } catch {}
    const g = globalThis as any;
    const candidates = [
      cfEnv?.JOBS_FAILOVER_KV,
      g?.__env?.JOBS_FAILOVER_KV,
      g?.process?.env?.JOBS_FAILOVER_KV,
    ];
    for (const kv of candidates) {
      if (kv && typeof kv.get === "function" && typeof kv.put === "function") return kv;
    }
  } catch {}
  return null;
}

export async function writeJobsFailoverSnapshot(jobs: Array<Record<string, unknown>>, explicitKv?: { get: (...args: any[]) => Promise<any>; put: (...args: any[]) => Promise<any> } | null): Promise<number> {
  if (!Array.isArray(jobs) || jobs.length === 0) return 0;
  const capped = jobs.slice(0, 20000);
  const savedAt = new Date().toISOString();
  const payload: FailoverSnapshotPayload = { savedAt, jobs: capped };
  const serialized = JSON.stringify(payload);
  const cache = getDefaultCache();
  if (cache) {
    try {
      await cache.put(
        SNAPSHOT_CACHE_URL,
        new Response(serialized, {
          headers: { "content-type": "application/json", "cache-control": "public, max-age=86400" },
        })
      );
    } catch {}
  }
  const nowMs = Date.now();
  if (nowMs - lastKvWriteAtMs < KV_WRITE_COOLDOWN_MS) return 0;
  const kv = explicitKv || (await getKvBinding());
  if (kv) {
    try {
      lastKvWriteAtMs = nowMs;
      const shardSize = 2500;
      const shardCount = Math.min(10, Math.ceil(capped.length / shardSize));
      const writes: Promise<void>[] = [];
      for (let i = 0; i < shardCount; i++) {
        const slice = capped.slice(i * shardSize, (i + 1) * shardSize);
        const key = i === 0 ? KV_SNAPSHOT_KEY : `${KV_SNAPSHOT_KEY}:shard_${i}`;
        writes.push(kv.put(key, JSON.stringify({ savedAt, jobs: slice }), { expirationTtl: 86400 * 7 }));
      }
      await Promise.all(writes);
      return writes.length;
    } catch {}
  }
  return 0;
}

export async function appendJobsToDeltaBuffer(
  newJobs: Array<Record<string, unknown>>,
  explicitKv?: { get: (...args: any[]) => Promise<any>; put: (...args: any[]) => Promise<any> } | null
): Promise<number> {
  if (!Array.isArray(newJobs) || newJobs.length === 0) return 0;
  const kv = explicitKv || (await getKvBinding());
  if (!kv) return 0;
  try {
    const existing = await kv.get(KV_DELTA_BUFFER_KEY, "json").catch(() => null);
    const prevJobs: Array<Record<string, unknown>> = Array.isArray(existing?.jobs) ? existing.jobs : [];
    const seen = new Set<string>();
    const merged: Array<Record<string, unknown>> = [];
    for (const row of [...newJobs, ...prevJobs]) {
      const k = String(row?.id ?? row?.url ?? row?.req_id ?? "").trim();
      if (!k || seen.has(k)) continue;
      seen.add(k);
      merged.push(row);
      if (merged.length >= 1500) break;
    }
    await kv.put(
      KV_DELTA_BUFFER_KEY,
      JSON.stringify({ savedAt: new Date().toISOString(), jobs: merged }),
      { expirationTtl: 86400 * 2 }
    );
    return 1;
  } catch {
    return 0;
  }
}

function compactSnapshotJobRow(row: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) {
    if (k === "description" || k === "raw_payload" || k === "html") continue;
    if (v !== null && v !== undefined) out[k] = v;
  }
  return out;
}
const SNAPSHOT_TTL_MS = 15000;
let cachedSnapshot: { jobs: Array<Record<string, unknown>>; lane: string; savedAt: string | null } | null = null;
let cachedSnapshotExpiry = 0;

export async function readJobsFailoverSnapshot(explicitKv?: { get: (...args: any[]) => Promise<any>; put: (...args: any[]) => Promise<any> } | null): Promise<{ jobs: Array<Record<string, unknown>>; lane: string; savedAt: string | null } | null> {
  const useCache = !explicitKv;
  if (useCache && cachedSnapshot && Date.now() < cachedSnapshotExpiry) {
    return cachedSnapshot;
  }

  const kv = explicitKv || (await getKvBinding());
  if (kv) {
    try {
      const shardKeys = [
        KV_DELTA_BUFFER_KEY,
        KV_SNAPSHOT_KEY,
        ...Array.from({ length: 9 }, (_, i) => `${KV_SNAPSHOT_KEY}:shard_${i + 1}`),
      ];
      const shards = await Promise.all(
        shardKeys.map((k, idx) =>
          idx === 1 ? kv.get(k, "json") : kv.get(k, "json").catch(() => null)
        )
      );
      const s0 = shards[1] || shards[0];
      const rawMerged = shards.flatMap((s: any) => (Array.isArray(s?.jobs) ? s.jobs : []));
      const seenKeys = new Set<string>();
      const merged: Array<Record<string, unknown>> = [];
      for (const row of rawMerged) {
        const k = String(row?.id ?? row?.url ?? row?.req_id ?? "").trim();
        if (k && seenKeys.has(k)) continue;
        if (k) seenKeys.add(k);
        merged.push(compactSnapshotJobRow(row));
      }
      if (merged.length > 0) {
        const kvResult = { jobs: merged, lane: "kv-snapshot", savedAt: s0?.savedAt || null }; if (useCache) { cachedSnapshot = kvResult; cachedSnapshotExpiry = Date.now() + SNAPSHOT_TTL_MS; } return kvResult;
      }
    } catch {}
  }
  const cache = getDefaultCache();
  if (cache) {
    try {
      const hit = await cache.match(SNAPSHOT_CACHE_URL);
      if (hit) {
        const parsed = (await hit.json()) as FailoverSnapshotPayload;
        if (Array.isArray(parsed?.jobs) && parsed.jobs.length > 0) {
          const cacheResult = { jobs: parsed.jobs, lane: "edge-cache-snapshot", savedAt: parsed.savedAt || null }; if (useCache) { cachedSnapshot = cacheResult; cachedSnapshotExpiry = Date.now() + SNAPSHOT_TTL_MS; } return cacheResult;
        }
      }
    } catch {}
  }
  const remoteUrl = (process.env.JOBS_FAILOVER_SNAPSHOT_URL || "").trim();
  if (remoteUrl && /^https?:\/\//i.test(remoteUrl)) {
    try {
      const resp = await fetch(remoteUrl, { signal: AbortSignal.timeout(4000) });
      if (resp.ok) {
        const raw = (await resp.json()) as any;
        const list = Array.isArray(raw) ? raw : Array.isArray(raw?.jobs) ? raw.jobs : [];
        if (list.length > 0) {
          return { jobs: list, lane: "remote-snapshot", savedAt: raw?.savedAt || null };
        }
      }
    } catch {}
  }
  return null;
}

function jobKey(row: Record<string, unknown>, idx: number): string {
  const k = String(row?.id ?? row?.slug ?? row?.req_id ?? row?.url ?? "").trim();
  return k || `__idx_${idx}`;
}

export function compareJobsAcrossLanes(
  sourceJobs: Array<Record<string, unknown>>,
  targetJobs: Array<Record<string, unknown>>,
  sourceLane = "lane-1",
  targetLane = "lane-x"
): LaneParityReport {
  const srcList = Array.isArray(sourceJobs) ? sourceJobs : [];
  const tgtList = Array.isArray(targetJobs) ? targetJobs : [];
  const srcMap = new Map<string, Record<string, unknown>>();
  const tgtMap = new Map<string, Record<string, unknown>>();
  srcList.forEach((r, i) => srcMap.set(jobKey(r, i), r));
  tgtList.forEach((r, i) => tgtMap.set(jobKey(r, i), r));

  const missingInTarget: string[] = [];
  const extraInTarget: string[] = [];
  const fieldMismatches: Array<{ key: string; field: string; sourceVal: unknown; targetVal: unknown }> = [];
  const checkFields = ["title", "company", "location", "is_active"];
  let matchedKeys = 0;
  let matchedFieldChecks = 0;
  let totalFieldChecks = 0;

  for (const [key, srcRow] of srcMap.entries()) {
    const tgtRow = tgtMap.get(key);
    if (!tgtRow) {
      if (missingInTarget.length < 50) missingInTarget.push(key);
      continue;
    }
    matchedKeys += 1;
    for (const f of checkFields) {
      totalFieldChecks += 1;
      if (srcRow[f] === tgtRow[f]) {
        matchedFieldChecks += 1;
      } else if (fieldMismatches.length < 50) {
        fieldMismatches.push({ key, field: f, sourceVal: srcRow[f], targetVal: tgtRow[f] });
      }
    }
  }

  for (const key of tgtMap.keys()) {
    if (!srcMap.has(key) && extraInTarget.length < 50) {
      extraInTarget.push(key);
    }
  }

  const denom = Math.max(1, srcMap.size + totalFieldChecks);
  const parityScorePct = Math.round(((matchedKeys + matchedFieldChecks) / denom) * 100);
  return {
    sourceLane,
    targetLane,
    sourceCount: srcList.length,
    targetCount: tgtList.length,
    matchedKeys,
    missingInTarget,
    extraInTarget,
    fieldMismatches,
    parityScorePct,
    identical: missingInTarget.length === 0 && extraInTarget.length === 0 && fieldMismatches.length === 0 && srcList.length === tgtList.length,
  };
}

export function isQuotaOrUpstreamFailure(errOrMsg: unknown): boolean {
  const text = typeof errOrMsg === "string"
    ? errOrMsg
    : String((errOrMsg as any)?.message || (errOrMsg as any)?.code || (errOrMsg as any)?.status || errOrMsg || "");
  return /\b402\b|payment required|quota|egress|limit exceeded|rate limit|timeout|fetch failed|econnrefused|enotfound|502|503|504/i.test(text);
}

import {
  evaluateCatalogOveruse,
  KV_CATALOG_USAGE_PREFIX,
  SUPABASE_DAILY_EGRESS_BUDGET_BYTES,
  SUPABASE_FREE_MONTHLY_EGRESS_BYTES,
  SupabaseCatalogDailyUsage,
  SupabaseCatalogUsageSummary,
  utcDateKey,
} from "./architectureConfig";

export async function recordSupabaseCatalogRead(params: {
  lane: string;
  rowsReturned?: number;
  approxBytes?: number;
}): Promise<void> {
  try {
    const kv = await getKvBinding();
    if (!kv || typeof kv.put !== "function") return;
    const now = new Date();
    const dayKey = utcDateKey(now);
    const kvKey = KV_CATALOG_USAGE_PREFIX + dayKey;
    const existingRaw = await kv.get(kvKey).catch(() => null);
    let bucket: SupabaseCatalogDailyUsage = {
      dateUtc: dayKey,
      reads: 0,
      rowsReturned: 0,
      approxBytes: 0,
      byLane: {},
      updatedAt: now.toISOString(),
    };
    if (existingRaw) {
      try {
        bucket = { ...bucket, ...JSON.parse(existingRaw), dateUtc: dayKey };
      } catch {}
    }
    const addReads = 1;
    const addRows = Math.max(0, Number(params.rowsReturned || 0));
    const addBytes = Math.max(0, Number(params.approxBytes || 0));
    const laneName = String(params.lane || "catalog").trim() || "catalog";
    const prevLane = bucket.byLane[laneName] || { reads: 0, rowsReturned: 0, approxBytes: 0 };

    bucket.reads += addReads;
    bucket.rowsReturned += addRows;
    bucket.approxBytes += addBytes;
    bucket.byLane[laneName] = {
      reads: prevLane.reads + addReads,
      rowsReturned: prevLane.rowsReturned + addRows,
      approxBytes: prevLane.approxBytes + addBytes,
    };
    bucket.updatedAt = now.toISOString();

    await kv.put(kvKey, JSON.stringify(bucket), { expirationTtl: 60 * 60 * 24 * 35 }).catch(() => {});
  } catch {}
}

export async function getSupabaseCatalogUsageSummary(days = 7): Promise<SupabaseCatalogUsageSummary> {
  const now = new Date();
  const safeDays = Math.min(14, Math.max(1, Math.round(days)));
  const dates: string[] = [];
  for (let i = 0; i < safeDays; i++) {
    dates.push(utcDateKey(new Date(now.getTime() - i * 86400000)));
  }

  const kv = await getKvBinding();
  const history: SupabaseCatalogDailyUsage[] = [];

  for (const d of dates) {
    let item: SupabaseCatalogDailyUsage = {
      dateUtc: d,
      reads: 0,
      rowsReturned: 0,
      approxBytes: 0,
      byLane: {},
      updatedAt: now.toISOString(),
    };
    if (kv) {
      try {
        const raw = await kv.get(KV_CATALOG_USAGE_PREFIX + d).catch(() => null);
        if (raw) item = { ...item, ...JSON.parse(raw), dateUtc: d };
      } catch {}
    }
    history.push(item);
  }

  const today = history[0] || {
    dateUtc: utcDateKey(now),
    reads: 0,
    rowsReturned: 0,
    approxBytes: 0,
    byLane: {},
    updatedAt: now.toISOString(),
  };

  const evalRes = evaluateCatalogOveruse(today, now);
  return {
    fromTodayUtc: today.dateUtc + "T00:00:00Z",
    todayReads: today.reads,
    todayRows: today.rowsReturned,
    todayBytes: today.approxBytes,
    todayMb: Number((today.approxBytes / (1024 * 1024)).toFixed(2)),
    dailyBudgetMb: Number((SUPABASE_DAILY_EGRESS_BUDGET_BYTES / (1024 * 1024)).toFixed(1)),
    todayUsagePct: evalRes.todayUsagePct,
    projectedMonthlyGb: evalRes.projectedMonthlyGb,
    monthlyLimitGb: Number((SUPABASE_FREE_MONTHLY_EGRESS_BYTES / (1024 * 1024 * 1024)).toFixed(1)),
    isOveruse: evalRes.isOveruse,
    overuseReasons: evalRes.overuseReasons,
    dailyHistory: history,
  };
}
