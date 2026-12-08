// @ts-ignore - generated at build time by opennextjs-cloudflare
import openNextWorker from "./.open-next/worker.js";
import { readJobsFailoverSnapshot, writeJobsFailoverSnapshot } from "./lib/jobsFailoverLane";
import { deduplicateJobRows, type DeduplicableJob } from "./lib/jobDeduplication";
import { classifyJobIndustry } from "./lib/industryTaxonomy";

const COMPACT_SNAPSHOT_COLS = [
  "id",
  "req_id",
  "title",
  "company",
  "location",
  "url",
  "is_remote",
  "work_mode",
  "sponsorship_status",
  "salary_range",
  "source",
  "is_active",
  "first_seen_at",
  "country_code",
  "state",
  "job_type",
  "country",
].join(",");

export default {
  async fetch(request: Request, env: any, ctx: { waitUntil(p: Promise<any>): void }) {
    return openNextWorker.fetch(request, env, ctx);
  },
  async scheduled(
    controller: { scheduledTime?: number; cron?: string },
    env: any,
    ctx: { waitUntil(p: Promise<any>): void }
  ) {
    const internalHeaders: Record<string, string> = {
      "x-cloudflare-cron": "1",
      "user-agent": "CareerAI-Cloudflare-Cron/2.0",
    };
    if (env?.CRON_SECRET) {
      internalHeaders.Authorization = `Bearer ${env.CRON_SECRET}`;
    }

    const nowDate = new Date(controller?.scheduledTime || Date.now());
    const minute = nowDate.getUTCMinutes();
    const hour = nowDate.getUTCHours();

    const sendFailureAlert = async (label: string, path: string, detail: string) => {
      if (!env?.ALERT_WEBHOOK_URL) return;
      try {
        await fetch(env.ALERT_WEBHOOK_URL, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            text: `[CareerAI Cron Alert] Lane ${label} (${path}) failed: ${detail}`,
          }),
        });
      } catch {}
    };

    const runLane = async (label: string, path: string, method: "GET" | "POST" = "GET") => {
      try {
        const res = await openNextWorker.fetch(
          new Request(`https://careerai.internal${path}`, {
            method,
            headers: internalHeaders,
            signal: AbortSignal.timeout(12000),
          }),
          env,
          ctx
        );
        console.log(`[Cron Lane: ${label}] ${method} ${path} -> HTTP ${res.status}`);
        if (res.status >= 500) {
          await sendFailureAlert(label, path, `HTTP ${res.status}`);
        }
      } catch (err: any) {
        console.error(`[Cron Lane: ${label}] ${path} failed:`, err);
        await sendFailureAlert(label, path, String(err?.message || err));
      }
    };

    const refreshFailoverSnapshotLane = async () => {
      // Refresh KV snapshot every 5m even when public Supabase reads are disabled (DISABLE_SUPABASE_READS=true)
      try {
        (globalThis as any).__env = { ...((globalThis as any).__env || {}), ...(env || {}) };
        const remoteSnapUrl = String(env?.JOBS_FAILOVER_SNAPSHOT_URL || "").trim();
        let rows: Array<Record<string, unknown>> = [];

        if (remoteSnapUrl && /^https?:\/\//i.test(remoteSnapUrl)) {
          const r = await fetch(remoteSnapUrl, { signal: AbortSignal.timeout(5000) });
          if (r.ok) {
            const payload: any = await r.json();
            rows = Array.isArray(payload) ? payload : Array.isArray(payload?.jobs) ? payload.jobs : [];
          }
        } else {
          const sbUrl = String(env?.SUPABASE_URL || env?.NEXT_PUBLIC_SUPABASE_URL || "").trim().replace(/^["']|["']$/g, "");
          const sbKey = String(env?.SUPABASE_SERVICE_ROLE_KEY || env?.NEXT_PUBLIC_SUPABASE_ANON_KEY || "").trim().replace(/^["']|["']$/g, "");
          if (sbUrl && sbKey) {
            if (!/^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(sbUrl.replace(/\/$/, ""))) {
              const badUrlMsg = `Malformed SUPABASE_URL in Worker env: ${sbUrl.slice(0, 40)}`;
              if ((env as any)?.JOBS_FAILOVER_KV) {
                await (env as any).JOBS_FAILOVER_KV.put("careerai:jobs_snapshot_v1:debug", JSON.stringify({ at: new Date().toISOString(), mode: "url-guard", error: badUrlMsg }), { expirationTtl: 86400 }).catch(() => {});
              }
              await sendFailureAlert("Snapshot-Refresh", "env.SUPABASE_URL", badUrlMsg);
              console.error("[Cron Lane: Snapshot-Refresh]", badUrlMsg);
              return;
            }
            const baseRest = `${sbUrl.replace(/\/$/, "")}/rest/v1/verified_jobs?select=${encodeURIComponent(COMPACT_SNAPSHOT_COLS)}&is_active=eq.true&order=first_seen_at.desc`;
            const headers = {
              apikey: sbKey,
              Authorization: `Bearer ${sbKey}`,
              Accept: "application/json",
            };
            const PRIORITY_RE = /\b((senior|sr\.?|lead|principal|staff)?\s*(data|reporting|insights|product|marketing|operations|supply chain|clinical|healthcare|finance|financial|fp&a|accounting|revenue|billing|pricing|commercial|monetization)\s*(data\s*)?(analyst|analytics|lead|manager)|business\s*intelligence|\bbi\b\s*(analyst|developer|engineer|specialist|lead|manager|architect)|power\s*bi|tableau|qlik|looker|data\s*warehouse|snowflake|dbt|data\s*mart|data\s*modeler|etl|data\s*mapping|data\s*integration|data\s*pipeline|informatica|talend|ssis|data\s*quality|data\s*governance|analytics\s*(engineer|engineering|manager|director|head|lead)|data\s*lead|lead\s*analyst|decision\s*science)\b/i;
            const NON_US_LOC_RE = /\b(lisbon|portugal|riga|latvia|mohali|bengaluru|bangalore|hyderabad|pune|mumbai|india|\bind\b|europe|emea|germany|berlin|munich|france|paris|spain|madrid|barcelona|poland|warsaw|krakow|canada|toronto|vancouver|montreal|australia|sydney|melbourne|singapore|ireland|dublin|netherlands|amsterdam|switzerland|zurich|sweden|stockholm|brazil|mexico|philippines|japan|tokyo)\b/i;
            const US_LOC_RE = /\b(united states|usa|\bu\.s\.|remote\s*[-–]?\s*us\b|\bus\s*remote\b|new york|california|texas|virginia|washington|illinois|massachusetts|florida|georgia|colorado|seattle|chicago|austin|boston|san francisco|atlanta|denver|dallas|houston|bellevue|sunnyvale|palo alto|mountain view|sterling|annapolis)\b/i;

            const normalizeGeo = (row: any) => {
              const loc = String(row.location || "");
              const cc = String(row.country_code || "").toUpperCase();
              if (cc !== "GB" && NON_US_LOC_RE.test(loc) && !US_LOC_RE.test(loc)) {
                return { ...row, country_code: "INTL", industry: row.industry || classifyJobIndustry(row) };
              }
              return { ...row, industry: row.industry || classifyJobIndustry(row) };
            };

            const kvBinding = (env as any)?.JOBS_FAILOVER_KV || null;
            const isFullRebuild = minute % 15 === 0;
            const existingSnap = !isFullRebuild ? await readJobsFailoverSnapshot(kvBinding) : null;
            const existingRows = Array.isArray(existingSnap?.jobs) ? existingSnap!.jobs : [];

            let combined: any[] = [];
            if (!isFullRebuild && existingRows.length >= 1000) {
              // Every 5m (non-15m ticks): pull newest 500 rows so fresh batches are never missed
              let deltaErr = "";
              const deltaRes = await fetch(`${baseRest}&limit=500&offset=0`, { headers, signal: AbortSignal.timeout(15000) }).catch((e: any) => {
                deltaErr = String(e?.message || e);
                return null;
              });
              const deltaRows = deltaRes && deltaRes.ok ? await deltaRes.json().catch(() => []) : [];
              if (!Array.isArray(deltaRows) || deltaRows.length === 0) {
                const status = deltaRes ? deltaRes.status : 0;
                const body = deltaRes ? await deltaRes.text().catch(() => "") : "";
                if (kvBinding) {
                  await kvBinding.put("careerai:jobs_snapshot_v1:debug", JSON.stringify({ at: new Date().toISOString(), mode: "delta-500", status, deltaErr, body: body.slice(0, 300) }), { expirationTtl: 86400 }).catch(() => {});
                }
                await sendFailureAlert("Snapshot-Refresh", "delta-500", `HTTP ${status} ${deltaErr} ${body.slice(0, 120)}`);
                console.warn("[Cron Lane: Snapshot-Refresh] delta fetch empty/failed:", status, deltaErr, body.slice(0, 200));
                return;
              }
              combined = [...deltaRows, ...existingRows];
            } else {
              // Every 15m (:00, :15, :30, :45) or cold start: full priority rebuild
              const offsets = [0, 1000, 2000, 3000, 4000, 5000, 6000, 7000, 8000];
              const responses = await Promise.all(
                offsets.map((off) => fetch(`${baseRest}&limit=1000&offset=${off}`, { headers, signal: AbortSignal.timeout(15000) }).catch(() => null))
              );
              const rawParts = await Promise.all(responses.map((r) => (r && r.ok ? r.json().catch(() => []) : [])));
              combined = rawParts.flatMap((part) => (Array.isArray(part) ? part : []));
            }

            if (combined.length > 0) {
              const byNewest = [...combined].sort(
                (a: any, b: any) => new Date(b?.first_seen_at || 0).getTime() - new Date(a?.first_seen_at || 0).getTime()
              );
              const newest500 = byNewest.slice(0, 500);
              const restPool = byNewest.slice(500);
              const deduped = deduplicateJobRows([...newest500, ...restPool] as unknown as DeduplicableJob[]).map(normalizeGeo);
              const freshCutoffMs = Date.now() - 60 * 60 * 1000;
              const freshRows = deduped.filter((r: any) => new Date(r?.first_seen_at || 0).getTime() >= freshCutoffMs);
              const freshIds = new Set(freshRows.map((r: any) => String(r.id || "")));
              const remainingDeduped = deduped.filter((r: any) => !freshIds.has(String(r.id || "")));
              const priorityRows = remainingDeduped.filter((r: any) => PRIORITY_RE.test(String(r.title || "")));
              const priorityIds = new Set(priorityRows.map((r: any) => String(r.id || "")));
              const generalRows = remainingDeduped.filter((r: any) => !priorityIds.has(String(r.id || "")));
              rows = [...freshRows, ...priorityRows, ...generalRows].slice(0, 3000);
            }
          }
        }

        if (rows.length > 0) {
          await writeJobsFailoverSnapshot(rows.slice(0, 3000), (env as any)?.JOBS_FAILOVER_KV || null);
          console.log(`[Cron Lane: Snapshot-Refresh] synced ${Math.min(rows.length, 3000)} compact jobs to KV (mode=${minute % 15 === 0 ? "full-15m" : "delta-500"})`);
        }
      } catch (err: any) {
        console.warn("[Cron Lane: Snapshot-Refresh] skipped/error:", String(err?.message || err));
      }
    };

    const lanes: Promise<void>[] = [
      refreshFailoverSnapshotLane(),
      // Lane 1 (Every 5m): Autonomous 30-Gate Verification & <=5m Auto-Heal SLA
      runLane("Auto-Heal-26-Gates", "/api/admin/heal-gates", "GET"),
    ];

    // Egress-safe cadence: run ATS Portfolio Sync every 30m instead of every 5m
    if (minute === 0 || minute === 30) {
      lanes.push(runLane("ATS-Portfolio", "/api/jobs/sync-portfolio", "GET"));
    }

    // Staggered lanes to prevent CPU/subrequest spikes on :00 and :30
    if (minute === 5 || minute === 25 || minute === 45) {
      lanes.push(runLane("Live-Discovery", "/api/jobs/live-sync", "GET"));
    }
    if (minute === 10 || minute === 40) {
      lanes.push(runLane("Hydrate-Descriptions", "/api/jobs/hydrate-descriptions", "POST"));
    }
    if (minute === 15 || minute === 45) {
      lanes.push(runLane("Hygiene-Alerts", "/api/cron/sync-jobs", "GET"));
    }
    if (minute === 20 || minute === 50) {
      lanes.push(runLane("Sweep-Active", "/api/jobs/sweep-active", "GET"));
    }
    if (hour === 13 && minute === 0) {
      lanes.push(runLane("Daily-Digest", "/api/cron/daily-digest", "GET"));
    }
    if (hour === 4 && minute === 35) {
      lanes.push(runLane("Sync-Companies", "/api/cron/sync-companies", "GET"));
    }

    ctx.waitUntil(Promise.allSettled(lanes));
  },
};
