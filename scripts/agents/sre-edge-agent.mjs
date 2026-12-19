const BASE_URL = (process.env.CAREERAI_BASE_URL || "https://careerai.careerai-intel.workers.dev").replace(/\/$/, "");
const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

export async function runSreEdgeAgent() {
  const p0 = [];
  const p1 = [];
  const probeResults = [];

  if (!process.env.CRON_SECRET) {
    p0.push("**[G1] Missing `CRON_SECRET`**: authenticated admin telemetry probes cannot run.");
  }

  async function probe(name, endpoint, opts = {}) {
    const start = Date.now();
    try {
      const res = await fetch(`${BASE_URL}${endpoint}`, {
        method: opts.method || "GET",
        headers: {
          "User-Agent": UA,
          ...(opts.body ? { "Content-Type": "application/json" } : {}),
          ...(process.env.CRON_SECRET ? { Authorization: `Bearer ${process.env.CRON_SECRET}` } : {}),
        },
        body: opts.body ? JSON.stringify(opts.body) : undefined,
        signal: AbortSignal.timeout(opts.timeoutMs || 15000),
      });
      const text = await res.text();
      const ms = Date.now() - start;
      const totalHeader = res.headers.get("x-careerai-total");
      let json = null;
      try { json = JSON.parse(text); } catch {}

      const maskedFailure =
        (json && json.ok === false) ||
        /statement timeout|Too many subrequests|no such file or directory/i.test(text);

      if (res.status >= 500 || maskedFailure) {
        p0.push(`**[SRE] ${name}** (\`${endpoint}\`): HTTP ${res.status} (${ms}ms) — \`${text.slice(0, 160)}\``);
      } else if (opts.requireAuthOk && (res.status === 401 || res.status === 403)) {
        p0.push(`**[SRE] ${name}** (\`${endpoint}\`): HTTP ${res.status} — agent auth rejected.`);
      } else if (opts.requireJson && res.status === 200 && !json) {
        p0.push(`**[SRE] ${name}** (\`${endpoint}\`): HTTP 200 returned non-JSON.`);
      } else if (res.status >= 400 && res.status !== 401 && res.status !== 403) {
        p1.push(`**[SRE] ${name}** (\`${endpoint}\`): HTTP ${res.status} (${ms}ms)`);
      }

      probeResults.push({ name, endpoint, status: res.status, ms, totalHeader, maskedFailure });
      return { status: res.status, json, totalHeader };
    } catch (err) {
      p0.push(`**[SRE] ${name}** (\`${endpoint}\`): network/timeout — ${err?.message || err}`);
      probeResults.push({ name, endpoint, status: "ERR", ms: Date.now() - start, totalHeader: null, maskedFailure: true });
      return null;
    }
  }

  const verified = await probe("Verified Jobs Catalog", "/api/jobs/verified?page=0&limit=25");
  if (verified?.totalHeader && Number(verified.totalHeader) < 1000) {
    p0.push(`**[G1] Catalog Shrink Alert**: \`x-careerai-total\` is \`${verified.totalHeader}\` (expected >= 1000).`);
  }
  await probe("Hydrate-Descriptions (POST)", "/api/jobs/hydrate-descriptions?limit=5", { method: "POST", body: {} });
  await probe("ATS-Portfolio (GET)", "/api/jobs/sync-portfolio", { timeoutMs: 35000 });
  const telemetry = await probe("Admin Telemetry", "/api/admin/telemetry", { requireAuthOk: true, requireJson: true, timeoutMs: 25000 });
  const overview = await probe("Admin Overview", "/api/admin/overview", { requireAuthOk: true, requireJson: true, timeoutMs: 25000 });
  const architecture = await probe("Admin Architecture", "/api/admin/architecture", { requireAuthOk: true, requireJson: true, timeoutMs: 20000 });

  const lanes = architecture?.json?.laneSnapshots ? Object.keys(architecture.json.laneSnapshots) : [];
  const status = p0.length > 0 ? "FAIL" : p1.length > 0 ? "WARN" : "PASS";
  return {
    agent: "sre-edge-agent",
    status,
    gatesChecked: ["G1-G21"],
    p0,
    p1,
    p2: [],
    metrics: {
      catalogTotal: Number(verified?.totalHeader || 0),
      lanesTracked: lanes.length,
      lanes,
      probeResults,
    },
  };
}
