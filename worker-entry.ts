// @ts-ignore - generated at build time by opennextjs-cloudflare
import openNextWorker from "./.open-next/worker.js";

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
      "user-agent": "CareerAI-Cloudflare-Cron/1.0",
    };
    if (env?.CRON_SECRET) {
      internalHeaders.Authorization = `Bearer ${env.CRON_SECRET}`;
    }

    const minute = new Date(controller?.scheduledTime || Date.now()).getUTCMinutes();

    const runLane = async (label: string, path: string) => {
      try {
        const res = await openNextWorker.fetch(
          new Request(`https://careerai.internal${path}`, {
            method: "GET",
            headers: internalHeaders,
          }),
          env,
          ctx
        );
        console.log(`[Cron Lane: ${label}] ${path} -> HTTP ${res.status}`);
      } catch (err) {
        console.error(`[Cron Lane: ${label}] ${path} failed:`, err);
      }
    };

    const lanes: Promise<void>[] = [
      // Lane 1 (Every 5 min): Fast ATS Portfolio Sync (Greenhouse, Ashby, Lever)
      runLane("ATS-Portfolio", "/api/jobs/sync-portfolio"),
    ];

    // Lane 2 (Every 10 min): Live Search & Discovery Sync
    if (minute % 10 === 0) {
      lanes.push(runLane("Live-Discovery", "/api/jobs/live-sync"));
    }

    // Lane 3 (Every 15 min): Job Hygiene, Dedupe & Alerts
    if (minute % 15 === 0) {
      lanes.push(runLane("Hygiene-Alerts", "/api/cron/sync-jobs"));
    }

    ctx.waitUntil(Promise.allSettled(lanes));
  },
};
