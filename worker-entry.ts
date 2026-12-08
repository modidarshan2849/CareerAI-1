// @ts-ignore - generated at build time by opennextjs-cloudflare
import openNextWorker from "./.open-next/worker.js";
import { writeJobsFailoverSnapshot } from "./lib/jobsFailoverLane";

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
      try {
        (globalThis as any).__env = { ...((globalThis as any).__env || {}), ...(env || {}) };
        const supaOff = /^(true|1|yes)$/i.test(String(env?.DISABLE_SUPABASE_READS || "").trim()) || /^(off|disabled|none)$/i.test(String(env?.SUPABASE_LANE_MODE || "").trim());
        const remoteSnapUrl = String(env?.JOBS_FAILOVER_SNAPSHOT_URL || "").trim();
        let rows: Array<Record<string, unknown>> = [];
        if (remoteSnapUrl && /^https?:\/\//i.test(remoteSnapUrl)) {
          const r = await fetch(remoteSnapUrl, { signal: AbortSignal.timeout(5000) });
          if (r.ok) {
            const payload: any = await r.json();
            rows = Array.isArray(payload) ? payload : Array.isArray(payload?.jobs) ? payload.jobs : [];
          }
        } else if (!supaOff) {
          const res = await openNextWorker.fetch(new Request("https://careerai.internal/api/jobs/verified?limit=500", { headers: internalHeaders, signal: AbortSignal.timeout(8000) }), env, ctx);
          if (res.ok) {
            const data: any = await res.json();
            if (Array.isArray(data)) rows = data;
          }
        }
        if (rows.length > 0) {
          await writeJobsFailoverSnapshot(rows);
          console.log(`[Cron Lane: Snapshot-Refresh] synced ${Math.min(rows.length, 1000)} jobs`);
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
