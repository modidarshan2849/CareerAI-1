const BASE_URL = (process.env.CAREERAI_BASE_URL || "https://careerai.careerai-intel.workers.dev").replace(/\/$/, "");
const UA = "Mozilla/5.0 (compatible; CareerAICanary/1.0)";

const CHECKS = [
  { name: "Homepage", path: "/", expectStatus: [200] },
  { name: "Dashboard", path: "/dashboard", expectStatus: [200] },
  { name: "Agent Hub", path: "/agent", expectStatus: [200] },
  { name: "Verified Jobs API", path: "/api/jobs/verified?page=0&limit=5", expectStatus: [200, 429] },
  { name: "Admin Architecture", path: "/api/admin/architecture", expectStatus: [200], auth: true },
];

async function runCheck(c) {
  const hasCronSecret = Boolean(String(process.env.CRON_SECRET || "").trim());
  const expected = c.auth && !hasCronSecret ? [401] : c.expectStatus;
  let lastErr = null;
  for (let attempt = 1; attempt <= 2; attempt++) {
    const start = Date.now();
    try {
      const res = await fetch(`${BASE_URL}${c.path}`, {
        headers: {
          "User-Agent": UA,
          ...(c.auth && hasCronSecret
            ? { Authorization: `Bearer ${String(process.env.CRON_SECRET).trim()}` }
            : {}),
        },
        signal: AbortSignal.timeout(15000),
      });
      const ms = Date.now() - start;
      const ok = expected.includes(res.status);
      if (ok && c.auth && !hasCronSecret) {
        console.warn(`[Canary Smoke] WARN CRON_SECRET unset in CI — verified ${c.name} (${c.path}) is locked down (HTTP ${res.status}, ${ms}ms)`);
        return true;
      }
      if (ok || (res.status < 500 && attempt === 1)) {
        console.log(
          `[Canary Smoke] ${ok ? "PASS" : "FAIL"} ${c.name} (${c.path}) -> HTTP ${res.status} (${ms}ms)` +
          `${c.auth ? ` [authSent=${hasCronSecret}]` : ""}` +
          `${attempt > 1 ? " [retry]" : ""}`
        );
        return ok;
      }
      lastErr = `HTTP ${res.status} (${ms}ms)${c.auth ? ` [authSent=${hasCronSecret}]` : ""}`;
    } catch (err) {
      lastErr = err?.message || String(err);
    }
    if (attempt === 1) await new Promise((r) => setTimeout(r, 1500));
  }
  console.error(`[Canary Smoke] FAIL ${c.name} (${c.path}) -> ${lastErr}`);
  return false;
}

async function main() {
  let failures = 0;
  for (const c of CHECKS) {
    const ok = await runCheck(c);
    if (!ok) failures++;
  }
  if (failures > 0) {
    console.error(`[Canary Smoke] Aborting rollout: ${failures} probe(s) failed.`);
    process.exit(1);
  }
  console.log("[Canary Smoke] All probes passed.");
}

main();
