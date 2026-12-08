import { getCloudflareContext } from "@opennextjs/cloudflare";
const SNAPSHOT_CACHE_URL = "https://careerai.internal/__internal_jobs_snapshot_v1";
const KV_SNAPSHOT_KEY = "careerai:jobs_snapshot_v1";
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

export async function writeJobsFailoverSnapshot(jobs: Array<Record<string, unknown>>, explicitKv?: { get: (...args: any[]) => Promise<any>; put: (...args: any[]) => Promise<any> } | null): Promise<void> {
  if (!Array.isArray(jobs) || jobs.length === 0) return;
  const capped = jobs.slice(0, 3000);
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
  if (nowMs - lastKvWriteAtMs < KV_WRITE_COOLDOWN_MS) return;
  const kv = explicitKv || (await getKvBinding());
  if (kv) {
    try {
      lastKvWriteAtMs = nowMs;
      const shardSize = 1000;
      const shardCount = Math.min(3, Math.ceil(capped.length / shardSize));
      const writes: Promise<void>[] = [];
      for (let i = 0; i < shardCount; i++) {
        const slice = capped.slice(i * shardSize, (i + 1) * shardSize);
        const key = i === 0 ? KV_SNAPSHOT_KEY : `${KV_SNAPSHOT_KEY}:shard_${i}`;
        writes.push(kv.put(key, JSON.stringify({ savedAt, jobs: slice }), { expirationTtl: 86400 * 7 }));
      }
      await Promise.all(writes);
    } catch {}
  }
}

export async function readJobsFailoverSnapshot(explicitKv?: { get: (...args: any[]) => Promise<any>; put: (...args: any[]) => Promise<any> } | null): Promise<{ jobs: Array<Record<string, unknown>>; lane: string; savedAt: string | null } | null> {
  const kv = explicitKv || (await getKvBinding());
  if (kv) {
    try {
      const [s0, s1, s2] = await Promise.all([
        kv.get(KV_SNAPSHOT_KEY, "json"),
        kv.get(`${KV_SNAPSHOT_KEY}:shard_1`, "json").catch(() => null),
        kv.get(`${KV_SNAPSHOT_KEY}:shard_2`, "json").catch(() => null),
      ]);
      const merged = [
        ...(Array.isArray(s0?.jobs) ? s0.jobs : []),
        ...(Array.isArray(s1?.jobs) ? s1.jobs : []),
        ...(Array.isArray(s2?.jobs) ? s2.jobs : []),
      ];
      if (merged.length > 0) {
        return { jobs: merged, lane: "kv-snapshot", savedAt: s0?.savedAt || null };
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
          return { jobs: parsed.jobs, lane: "edge-cache-snapshot", savedAt: parsed.savedAt || null };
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
