const BASE_URL = (process.env.CAREERAI_BASE_URL || "https://careerai.careerai-intel.workers.dev").replace(/\/$/, "");
const UA = "Mozilla/5.0 (compatible; CareerAICanary/1.0)";

const CHECKS = [
  { name: "Homepage", path: "/", expectStatus: [200] },
  { name: "Dashboard", path: "/dashboard", expectStatus: [200] },
  { name: "Agent Hub", path: "/agent", expectStatus: [200] },
  { name: "Verified Jobs API", path: "/api/jobs/verified?page=0&limit=5", expectStatus: [200, 429] },
  { name: "Admin Architecture", path: "/api/admin/architecture", expectStatus: [200], auth: true },
];

async function main() {
  let failures = 0;
  for (const c of CHECKS) {
    const start = Date.now();
    try {
      const res = await fetch(`${BASE_URL}${c.path}`, {
        headers: {
          "User-Agent": UA,
          ...(c.auth && process.env.CRON_SECRET
            ? { Authorization: `Bearer ${process.env.CRON_SECRET}` }
            : {}),
        },
        signal: AbortSignal.timeout(15000),
      });
      const ms = Date.now() - start;
      const ok = c.expectStatus.includes(res.status);
      console.log(`[Canary Smoke] ${ok ? "PASS" : "FAIL"} ${c.name} (${c.path}) -> HTTP ${res.status} (${ms}ms)`);
      if (!ok) failures++;
    } catch (err) {
      console.error(`[Canary Smoke] FAIL ${c.name} (${c.path}) -> ${err?.message || err}`);
      failures++;
    }
  }
  if (failures > 0) {
    console.error(`[Canary Smoke] Aborting rollout: ${failures} probe(s) failed.`);
    process.exit(1);
  }
  console.log("[Canary Smoke] All probes passed.");
}

main();
