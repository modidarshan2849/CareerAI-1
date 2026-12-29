// @ts-ignore - generated at build time by opennextjs-cloudflare
import openNextWorker from "./.open-next/worker.js";
import { readJobsFailoverSnapshot, writeJobsFailoverSnapshot } from "./lib/jobsFailoverLane";
import { deduplicateJobRows, type DeduplicableJob } from "./lib/jobDeduplication";
import { classifyJobIndustry } from "./lib/industryTaxonomy";
import {
  DEFAULT_FREE_CONFIG,
  emptyKvStats,
  KV_ARCH_CONFIG_KEY,
  KV_ARCH_STATS_KEY,
  rollKvStatsDate,
  type ArchitectureScheduleConfig,
  type KvDailyUsageStats,
} from "./lib/architectureConfig";

const COMPACT_SNAPSHOT_COLS = [
  "id",
  "req_id",
  "title",
  "company",
  "location",
  "sponsorship_code",
  "slug",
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
    const totalMinutesUtc = nowDate.getUTCHours() * 60 + minute;
    const kvBinding = (env as any)?.JOBS_FAILOVER_KV;

    let archConfig: ArchitectureScheduleConfig = { ...DEFAULT_FREE_CONFIG };
    let kvStats: KvDailyUsageStats = emptyKvStats(nowDate);
    let kvPutsThisTick = 0;

    if (kvBinding && typeof kvBinding.get === "function") {
      try {
        const [rawCfg, rawStats] = await Promise.all([
          kvBinding.get(KV_ARCH_CONFIG_KEY).catch(() => null),
          kvBinding.get(KV_ARCH_STATS_KEY).catch(() => null),
        ]);
        if (rawCfg) archConfig = { ...DEFAULT_FREE_CONFIG, ...JSON.parse(rawCfg) };
        if (rawStats) kvStats = rollKvStatsDate({ ...emptyKvStats(nowDate), ...JSON.parse(rawStats) }, nowDate);
      } catch {}
    }

    const trackKvPut = (lane: string, count = 1) => {
      kvPutsThisTick += count;
      kvStats.todayPuts += count;
      kvStats.todayByLane[lane] = (kvStats.todayByLane[lane] || 0) + count;
    };

    const shouldRun = (intervalMin: number, offsetMin = 0): boolean => {
      const step = Math.max(5, Math.round(intervalMin / 5) * 5);
      return ((totalMinutesUtc - offsetMin + 1440) % step) === 0;
    };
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

    const recordLaneHeartbeat = async (
      label: string,
      path: string,
      cadence: string,
      status: number,
      durationMs: number,
      detail: string
    ) => {
      const kv = (env as any)?.JOBS_FAILOVER_KV;
      if (!kv || typeof kv.put !== "function") return;
      try {
        await kv.put(
          `cron:lane:${label}`,
          JSON.stringify({
            label,
            path,
            cadence,
            status,
            ok: status >= 200 && status < 400,
            durationMs,
            detail: detail.slice(0, 240),
            lastRunAt: new Date().toISOString(),
          }),
          { expirationTtl: 7 * 86400 }
        );
        trackKvPut(label, 1);
      } catch {}
    };

    const runLane = async (label: string, path: string, method: "GET" | "POST" = "GET", cadence = "Every 5m") => {
      const tStart = Date.now();
      try {
        const res = await openNextWorker.fetch(
          new Request(`https://careerai.internal${path}`, {
            method,
            headers: internalHeaders,
            signal: AbortSignal.timeout(25000),
          }),
          env,
          ctx
        );
        const bodyPreview = await res.clone().text().catch(() => "");
        const dur = Date.now() - tStart;
        console.log(`[Cron Lane: ${label}] ${method} ${path} -> HTTP ${res.status} (${dur}ms)`);
        await recordLaneHeartbeat(label, path, cadence, res.status, dur, bodyPreview || `HTTP ${res.status}`);
        if (res.status >= 500) {
          await sendFailureAlert(label, path, `HTTP ${res.status}`);
        }
      } catch (err: any) {
        const dur = Date.now() - tStart;
        const msg = String(err?.message || err);
        console.error(`[Cron Lane: ${label}] ${path} failed:`, err);
        await recordLaneHeartbeat(label, path, cadence, 500, dur, msg);
        await sendFailureAlert(label, path, msg);
      }
    };

    const refreshFailoverSnapshotLane = async (forceFull = false) => {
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
            const baseRest = `${sbUrl.replace(/\/$/, "")}/rest/v1/verified_jobs?select=${encodeURIComponent(COMPACT_SNAPSHOT_COLS)}&is_active=eq.true&order=first_seen_at.desc,id.asc`;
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
              if (cc !== "GB" && cc !== "UK" && NON_US_LOC_RE.test(loc) && !US_LOC_RE.test(loc)) {
                return { ...row, country_code: "INTL", industry: row.industry || classifyJobIndustry(row) };
              }
              return { ...row, industry: row.industry || classifyJobIndustry(row) };
            };

            const kvBinding = (env as any)?.JOBS_FAILOVER_KV || null;
            const isFullRebuild = forceFull || minute % 15 === 0 || minute === 10 || minute === 40;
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
              let inactiveIds = new Set<string>();
              const inactiveRes = await fetch(
                `${sbUrl.replace(/\/$/, "")}/rest/v1/verified_jobs?select=id&is_active=eq.false&order=last_verified_at.desc.nullslast&limit=500`,
                { headers, signal: AbortSignal.timeout(10000) }
              ).catch(() => null);
              if (inactiveRes && inactiveRes.ok) {
                const inactiveRows = await inactiveRes.json().catch(() => []);
                if (Array.isArray(inactiveRows)) {
                  inactiveIds = new Set(inactiveRows.map((r: any) => String(r?.id ?? "")).filter(Boolean));
                }
              }
              const prunedExisting = existingRows.filter(
                (r: any) => r && r.is_active !== false && !inactiveIds.has(String(r?.id ?? ""))
              );
              combined = [...deltaRows, ...prunedExisting];
            } else {
              // Every 15m (:00, :15, :30, :45) or cold start: full priority rebuild
              const analystFilter = encodeURIComponent("(title.ilike.*analyst*,title.ilike.*analytics*,title.ilike.*business intelligence*,title.ilike.*data engineer*,title.ilike.*snowflake*,title.ilike.*sql*,title.ilike.*dbt*,title.ilike.*etl*)");
              const analystRes = await fetch(`${baseRest}&or=${analystFilter}&limit=2000&offset=0`, { headers, signal: AbortSignal.timeout(15000) }).catch(() => null);
              const analystRows = analystRes && analystRes.ok ? await analystRes.json().catch(() => []) : [];

              const offsets = Array.from({ length: 16 }, (_, i) => i * 1000);
              combined = Array.isArray(analystRows) ? [...analystRows] : [];
              for (let i = 0; i < offsets.length; i += 4) {
                const batchOffsets = offsets.slice(i, i + 4);
                const responses = await Promise.all(
                  batchOffsets.map((off) => fetch(`${baseRest}&limit=1000&offset=${off}`, { headers, signal: AbortSignal.timeout(15000) }).catch(() => null))
                );
                const rawParts = await Promise.all(responses.map((r) => (r && r.ok ? r.json().catch(() => []) : [])));
                const flat = rawParts.flatMap((part) => (Array.isArray(part) ? part : []));
                combined.push(...flat);
                if (flat.length === 0) break;
              }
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
              rows = [...freshRows, ...priorityRows, ...generalRows].slice(0, 20000);
            }
          }
        }

        if (rows.length > 0) {
          if (kvStats.todayPuts + 6 > archConfig.dailyKvPutSoftCap) {
            console.warn(`[KV-Quota-Guard] Skipping Snapshot-Refresh write (${kvStats.todayPuts}/${archConfig.dailyKvPutSoftCap} soft cap reached)`);
            kvStats.lastError = { message: `Soft cap reached (${kvStats.todayPuts}/${archConfig.dailyKvPutSoftCap})`, lane: "Snapshot-Refresh", at: nowDate.toISOString() };
            return;
          }
          const preWriteSnap = await readJobsFailoverSnapshot((env as any)?.JOBS_FAILOVER_KV || null).catch(() => null);
          const preWriteCount = Array.isArray(preWriteSnap?.jobs) ? preWriteSnap!.jobs.length : 0;
          if (preWriteCount >= 3000 && rows.length < Math.floor(preWriteCount * 0.75)) {
            console.warn(`[Snapshot-Shrink-Guard] Blocked truncated KV write (${rows.length} < 75% of ${preWriteCount})`);
            return;
          }
          const writtenShards = await writeJobsFailoverSnapshot(rows.slice(0, 20000), (env as any)?.JOBS_FAILOVER_KV || null);
          if (writtenShards > 0) trackKvPut("Snapshot-Refresh", writtenShards);
          const modeLabel = (forceFull || minute % 15 === 0 || minute === 10 || minute === 40) ? "full-rebuild" : "delta-500";
          console.log(`[Cron Lane: Snapshot-Refresh] synced ${Math.min(rows.length, 20000)} compact jobs to KV (mode=${modeLabel})`);
          await recordLaneHeartbeat("Snapshot-Refresh", "KV-Snapshot", `Every ${archConfig.snapshotIntervalMin}m`, 200, 0, `Synced ${Math.min(rows.length, 20000)} jobs (${modeLabel})`);
        }
      } catch (err: any) {
        console.warn("[Cron Lane: Snapshot-Refresh] skipped/error:", String(err?.message || err));
      }
    };

    const autoRecoverFailedIngestionLanes = async () => {
      const kv = (env as any)?.JOBS_FAILOVER_KV;
      if (!kv || typeof kv.get !== "function") return;
      try {
        let overdueHealBudget = 3;
        const canHealLane = (parsed: any, stepMs: number) => {
          const lastMs = parsed?.lastRunAt ? new Date(parsed.lastRunAt).getTime() : 0;
          const ageMs = lastMs ? Date.now() - lastMs : Number.POSITIVE_INFINITY;
          const isOverdue = !lastMs || ageMs > stepMs + 5 * 60_000;
          const isFailed = parsed?.ok === false;
          const inCooldown = lastMs > 0 && ageMs < 10 * 60_000;
          if (overdueHealBudget <= 0 || inCooldown) return false;
          if (isOverdue || isFailed) { overdueHealBudget -= 1; return true; }
          return false;
        };
        if (!shouldRun(archConfig.atsPortfolioIntervalMin, 0)) {
          const rawPort = await kv.get("cron:lane:ATS-Portfolio").catch(() => null);
          if (rawPort) {
            const parsed = JSON.parse(rawPort);
            const detailStr = String(parsed?.detail || "");
            const lastPortMs = parsed?.lastRunAt ? new Date(parsed.lastRunAt).getTime() : 0;
            const portStepMs = Math.max(5, Math.round((archConfig.atsPortfolioIntervalMin || 30) / 5) * 5) * 60_000;
            const portOverdue = !lastPortMs || Date.now() - lastPortMs > portStepMs + 5 * 60_000;
            if ((parsed?.ok === false || detailStr.includes("Too many subrequests") || portOverdue) && canHealLane(parsed, portStepMs)) {
              console.log(`[Auto-Heal] Triggering recovery run for ${portOverdue ? "overdue" : "failed"} ATS-Portfolio lane...`);
              await runLane("ATS-Portfolio", "/api/jobs/sync-portfolio", "GET", `Every ${archConfig.atsPortfolioIntervalMin}m (${portOverdue ? "Overdue-Heal" : "Auto-Heal"})`);
            }
          }
        }
        if (!shouldRun(archConfig.liveDiscoveryIntervalMin, 5)) {
          const rawLive = await kv.get("cron:lane:Live-Discovery").catch(() => null);
          if (rawLive) {
            const parsed = JSON.parse(rawLive);
            const detailStr = String(parsed?.detail || "");
            const lastLiveMs = parsed?.lastRunAt ? new Date(parsed.lastRunAt).getTime() : 0;
            const liveStepMs = Math.max(5, Math.round((archConfig.liveDiscoveryIntervalMin || 30) / 5) * 5) * 60_000;
            const liveOverdue = !lastLiveMs || Date.now() - lastLiveMs > liveStepMs + 5 * 60_000;
            if ((parsed?.ok === false || detailStr.includes("\"ok\":false") || detailStr.includes("Too many subrequests") || liveOverdue) && canHealLane(parsed, liveStepMs)) {
              console.log(`[Auto-Heal] Triggering recovery run for ${liveOverdue ? "overdue" : "failed"} Live-Discovery lane...`);
              await runLane("Live-Discovery", "/api/jobs/live-sync", "GET", `Every ${archConfig.liveDiscoveryIntervalMin}m (${liveOverdue ? "Overdue-Heal" : "Auto-Heal"})`);
            }
          }
        }
        const rawSweep = await kv.get("cron:lane:Sweep-Active").catch(() => null);
        if (rawSweep) {
          const parsedSweep = JSON.parse(rawSweep);
          const lastMs = parsedSweep?.lastRunAt ? new Date(parsedSweep.lastRunAt).getTime() : 0;
          const sweepStepMs = Math.max(5, Math.round((archConfig.sweepIntervalMin || 30) / 5) * 5) * 60_000;
          if (canHealLane(parsedSweep, sweepStepMs)) {
            console.log("[Auto-Heal] Triggering overdue recovery run for Sweep-Active lane...");
            await runLane("Sweep-Active", "/api/jobs/sweep-active", "GET", `Every ${archConfig.sweepIntervalMin}m (Overdue-Heal)`);
          }
        }
        // Priority 1: Auto-Heal-26-Gates runs first on idle recovery ticks so it never starves
        const rawAutoHeal = await kv.get("cron:lane:Auto-Heal-26-Gates").catch(() => null);
        const parsedAutoHeal = rawAutoHeal ? JSON.parse(rawAutoHeal) : null;
        const lastAutoHealMs = parsedAutoHeal?.lastRunAt ? new Date(parsedAutoHeal.lastRunAt).getTime() : 0;
        const autoHealStepMs = Math.max(5, Math.round((archConfig.autoHealIntervalMin || 15) / 5) * 5) * 60_000;
        if (canHealLane(parsedAutoHeal, autoHealStepMs)) {
          console.log("[Auto-Heal] Triggering overdue recovery run for Auto-Heal-26-Gates lane...");
          await runLane("Auto-Heal-26-Gates", "/api/admin/heal-gates", "GET", `Every ${archConfig.autoHealIntervalMin}m (Overdue-Heal)`);
        }
        const rawHygiene = await kv.get("cron:lane:Hygiene-Alerts").catch(() => null);
        const parsedHygiene = rawHygiene ? JSON.parse(rawHygiene) : null;
        const lastHygieneMs = parsedHygiene?.lastRunAt ? new Date(parsedHygiene.lastRunAt).getTime() : 0;
        const hygieneStepMs = Math.max(5, Math.round((archConfig.hygieneIntervalMin || 60) / 5) * 5) * 60_000;
        if (canHealLane(parsedHygiene, hygieneStepMs)) {
          console.log("[Auto-Heal] Triggering overdue recovery run for Hygiene-Alerts lane...");
          await runLane("Hygiene-Alerts", "/api/cron/sync-jobs", "GET", `Every ${archConfig.hygieneIntervalMin}m (Overdue-Heal)`);
        }
        const rawSnap = await kv.get("cron:lane:Snapshot-Refresh").catch(() => null);
        const parsedSnap = rawSnap ? JSON.parse(rawSnap) : null;
        const lastSnapMs = parsedSnap?.lastRunAt ? new Date(parsedSnap.lastRunAt).getTime() : 0;
        const snapStepMs = Math.max(5, Math.round((archConfig.snapshotIntervalMin || 60) / 5) * 5) * 60_000;
        const snapStuckDelta = String(parsedSnap?.detail || "").includes("delta-500") && Date.now() - lastSnapMs > 30 * 60_000;
        if ((canHealLane(parsedSnap, snapStepMs) || snapStuckDelta) && overdueHealBudget >= 0) {
          console.log("[Auto-Heal] Triggering full recovery rebuild for Snapshot-Refresh lane...");
          await refreshFailoverSnapshotLane(true);
        }
        const rawHydrate = await kv.get("cron:lane:Hydrate-Descriptions").catch(() => null);
        const parsedHydrate = rawHydrate ? JSON.parse(rawHydrate) : null;
        const lastHydrateMs = parsedHydrate?.lastRunAt ? new Date(parsedHydrate.lastRunAt).getTime() : 0;
        const hydrateStepMs = Math.max(5, Math.round((archConfig.hydrateIntervalMin || 60) / 5) * 5) * 60_000;
        const remMatch = String(parsedHydrate?.detail || "").match(/"remainingPlaceholders"\s*:\s*(\d+)/);
        const remBacklog = remMatch ? Number(remMatch[1]) : 0;
        if (!lastHydrateMs || Date.now() - lastHydrateMs > hydrateStepMs * 2 + 5 * 60_000) {
          console.log("[Auto-Heal] Triggering Hydrate-Descriptions catch-up batch...");
          await runLane("Hydrate-Descriptions", "/api/jobs/hydrate-descriptions?limit=15", "POST", `Every ${archConfig.hydrateIntervalMin}m (Backlog-Heal)`);
        }
      } catch {}
    };

    const lanes: Promise<void>[] = [];

    // Free-tier 10ms CPU diet: stagger lanes across distinct 5-minute slots so at most 1 heavy lane runs per tick
    if (shouldRun(archConfig.atsPortfolioIntervalMin, 0)) {
      lanes.push(runLane("ATS-Portfolio", "/api/jobs/sync-portfolio", "GET", `Every ${archConfig.atsPortfolioIntervalMin}m`));
    } else if (shouldRun(archConfig.liveDiscoveryIntervalMin, 5)) {
      lanes.push(runLane("Live-Discovery", "/api/jobs/live-sync", "GET", `Every ${archConfig.liveDiscoveryIntervalMin}m`));
    } else if (shouldRun(archConfig.snapshotIntervalMin, 10)) {
      lanes.push(refreshFailoverSnapshotLane());
    } else if (shouldRun(archConfig.autoHealIntervalMin, 15)) {
      lanes.push(runLane("Auto-Heal-26-Gates", "/api/admin/heal-gates", "GET", `Every ${archConfig.autoHealIntervalMin}m`));
    } else if (shouldRun(archConfig.hydrateIntervalMin, 20)) {
      lanes.push(runLane("Hydrate-Descriptions", "/api/jobs/hydrate-descriptions?limit=15", "POST", `Every ${archConfig.hydrateIntervalMin}m`));
    } else if (shouldRun(archConfig.sweepIntervalMin, 25)) {
      lanes.push(runLane("Sweep-Active", "/api/jobs/sweep-active", "GET", `Every ${archConfig.sweepIntervalMin}m`));
    } else if (shouldRun(archConfig.hygieneIntervalMin, 55)) {
      lanes.push(runLane("Hygiene-Alerts", "/api/cron/sync-jobs", "GET", `Every ${archConfig.hygieneIntervalMin}m`));
    } else {
      lanes.push(autoRecoverFailedIngestionLanes());
    }
    if (hour === 13 && minute === 0) {
      lanes.push(runLane("Daily-Digest", "/api/cron/daily-digest", "GET", "Daily 13:00 UTC"));
    }
    if (hour === 4 && minute === 35) {
      lanes.push(runLane("Sync-Companies", "/api/cron/sync-companies", "GET", "Daily 04:35 UTC"));
      lanes.push(runLane("Daily-SEO-Pulse", "/api/cron/seo-pulse", "GET", "Daily 06:00 UTC"));
      lanes.push(runLane("Daily-AI-SEO-Publisher", "/api/cron/ai-seo-publisher", "GET", "Daily 06:15 UTC"));
      lanes.push(runLane("Weekly-SEO-Audit", "/api/cron/seo-audit", "GET", "Daily 06:30 UTC"));
    }

    ctx.waitUntil(
      Promise.allSettled(lanes).then(async () => {
        if (kvPutsThisTick > 0 && kvBinding && typeof kvBinding.put === "function") {
          try {
            trackKvPut("Quota-Stats", 1);
            await kvBinding.put(KV_ARCH_STATS_KEY, JSON.stringify(kvStats));
          } catch (err: any) {
            console.warn("[KV-Quota-Guard] Failed to persist kv_stats:", String(err?.message || err));
          }
        }
      })
    );
  },
};
