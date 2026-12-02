// @ts-ignore - generated at build time by opennextjs-cloudflare
import openNextWorker from "./.open-next/worker.js";

export default {
  async fetch(request: Request, env: any, ctx: { waitUntil(p: Promise<any>): void }) {
    return openNextWorker.fetch(request, env, ctx);
  },
  async scheduled(
    _controller: { scheduledTime?: number; cron?: string },
    env: any,
    ctx: { waitUntil(p: Promise<any>): void }
  ) {
    const internalHeaders: Record<string, string> = {
      "x-cloudflare-cron": "1",
    };
    if (env?.CRON_SECRET) {
      internalHeaders.Authorization = `Bearer ${env.CRON_SECRET}`;
    }
    ctx.waitUntil(
      (async () => {
        try {
          await openNextWorker.fetch(
            new Request("https://careerai.internal/api/jobs/live-sync", {
              method: "GET",
              headers: internalHeaders,
            }),
            env,
            ctx
          );
          await openNextWorker.fetch(
            new Request("https://careerai.internal/api/cron/sync-jobs", {
              method: "GET",
              headers: internalHeaders,
            }),
            env,
            ctx
          );
        } catch (err) {
          console.error("Cloudflare 5-min cron sync error:", err);
        }
      })()
    );
  },
};
