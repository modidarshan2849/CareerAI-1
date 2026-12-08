const SNAPSHOT_CACHE_URL = "https://careerai.internal/__internal_jobs_snapshot_v1";

export interface FailoverSnapshotPayload {
  savedAt: string;
  jobs: Array<Record<string, unknown>>;
}

function getDefaultCache(): Cache | null {
  try {
    const c = (globalThis as any)?.caches?.default;
    if (c && typeof c.match === "function" && typeof c.put === "function") return c;
  } catch {}
  return null;
}

function getKvBinding(): { get: (k: string, t?: string) => Promise<any>; put: (k: string, v: string, opts?: any) => Promise<void> } | null {
  try {
    const envObj = (globalThis as any)?.__env || (globalThis as any)?.process?.env || {};
    const kv = envObj?.JOBS_FAILOVER_KV;
    if (kv && typeof kv.get === "function" && typeof kv.put === "function") return kv;
  } catch {}
  return null;
}

export async function writeJobsFailoverSnapshot(jobs: Array<Record<string, unknown>>): Promise<void> {
  if (!Array.isArray(jobs) || jobs.length === 0) return;
  const payload: FailoverSnapshotPayload = {
    savedAt: new Date().toISOString(),
    jobs: jobs.slice(0, 1000),
  };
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
  const kv = getKvBinding();
  if (kv) {
    try {
      await kv.put("careerai:jobs_snapshot_v1", serialized, { expirationTtl: 86400 * 7 });
    } catch {}
  }
}

export async function readJobsFailoverSnapshot(): Promise<{ jobs: Array<Record<string, unknown>>; lane: string; savedAt: string | null } | null> {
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
  const kv = getKvBinding();
  if (kv) {
    try {
      const raw = await kv.get("careerai:jobs_snapshot_v1", "json");
      if (raw && Array.isArray(raw.jobs) && raw.jobs.length > 0) {
        return { jobs: raw.jobs, lane: "kv-snapshot", savedAt: raw.savedAt || null };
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

export function isQuotaOrUpstreamFailure(errOrMsg: unknown): boolean {
  const text = typeof errOrMsg === "string"
    ? errOrMsg
    : String((errOrMsg as any)?.message || (errOrMsg as any)?.code || (errOrMsg as any)?.status || errOrMsg || "");
  return /\b402\b|payment required|quota|egress|limit exceeded|rate limit|timeout|fetch failed|econnrefused|enotfound|502|503|504/i.test(text);
}
