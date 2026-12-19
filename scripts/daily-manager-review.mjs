import fs from "node:fs";
import path from "node:path";
import { execSync } from "node:child_process";

const BASE_URL = process.env.CAREERAI_BASE_URL || "https://careerai.careerai-intel.workers.dev";
const GEMINI_MODEL = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const TODAY = new Date().toISOString().slice(0, 10);

const p0 = [];
const p1 = [];
const probeResults = [];

async function probe(name, endpoint, opts = {}) {
  const url = `${BASE_URL}${endpoint}`;
  const start = Date.now();
  try {
    const res = await fetch(url, {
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
    const laneHeader = res.headers.get("x-careerai-failover-lane");

    let json = null;
    try {
      json = JSON.parse(text);
    } catch {}

    const maskedFailure =
      (json && json.ok === false) ||
      /statement timeout|Too many subrequests|no such file or directory/i.test(text);

    if (res.status >= 500 || maskedFailure) {
      p0.push(
        `**${name}** (\`${endpoint}\`): HTTP ${res.status} (${ms}ms) — masked/runtime error detected: \`${text.slice(0, 180)}\``
      );
    } else if (opts.requireAuthOk && (res.status === 401 || res.status === 403)) {
      p0.push(
        `**${name}** (\`${endpoint}\`): HTTP ${res.status} (${ms}ms) — agent auth rejected (verify \`CRON_SECRET\` matches Cloudflare Worker and GitHub Secrets).`
      );
    } else if (opts.requireJson && res.status === 200 && !json) {
      p0.push(`**${name}** (\`${endpoint}\`): HTTP 200 returned non-JSON payload.`);
    } else if (res.status >= 400 && res.status !== 401 && res.status !== 403) {
      p1.push(`**${name}** (\`${endpoint}\`): unexpected HTTP ${res.status} (${ms}ms)`);
    }

    probeResults.push({
      name,
      endpoint,
      status: res.status,
      ms,
      totalHeader,
      laneHeader,
      maskedFailure,
      snippet: text.slice(0, 140).replace(/\n/g, " "),
    });
    return { status: res.status, json, text, totalHeader };
  } catch (err) {
    p0.push(`**${name}** (\`${endpoint}\`): network/timeout error — ${err?.message || err}`);
    probeResults.push({
      name,
      endpoint,
      status: "ERR",
      ms: Date.now() - start,
      maskedFailure: true,
      snippet: String(err?.message || err),
    });
    return null;
  }
}

function runCmd(cmd) {
  try {
    const out = execSync(cmd, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
    return { ok: true, out };
  } catch (err) {
    return { ok: false, out: String(err?.stdout || "") + "\n" + String(err?.stderr || "") };
  }
}

function summarizeAdminSnapshots(overview, telemetry, architecture) {
  const lines = [];

  if (overview?.status === 200 && overview.json) {
    const o = overview.json;
    const gates = Array.isArray(o.gates) ? o.gates : Array.isArray(o.gateStatuses) ? o.gateStatuses : null;
    if (gates) {
      const redGates = gates.filter((g) => String(g?.status || "").toUpperCase() === "RED");
      lines.push(`- **Overview Gates:** ${gates.length - redGates.length}/${gates.length} GREEN (${redGates.length} RED)`);
      if (redGates.length > 0) {
        p1.push(
          `**Admin Overview Red Gates (${redGates.length})**: ${redGates
            .slice(0, 5)
            .map((g) => g.id || g.name || "unknown")
            .join(", ")}`
        );
      }
    }
    const incidents = Array.isArray(o.incidents24h)
      ? o.incidents24h.length
      : Array.isArray(o.gateIncidents)
        ? o.gateIncidents.length
        : null;
    if (incidents !== null) {
      lines.push(`- **24h Gate Incidents:** ${incidents}`);
    }
    const activeJobs = o.activeJobs ?? o.totalActiveJobs ?? o.catalog?.active ?? null;
    if (activeJobs !== null) {
      lines.push(`- **Overview Active Jobs:** ${activeJobs}`);
    }
  }

  if (telemetry?.status === 200 && telemetry.json) {
    const t = telemetry.json;
    const providers = Array.isArray(t.providers) ? t.providers : [];
    const unhealthy = providers.filter(
      (p) => p?.status && !["healthy", "ok", "active"].includes(String(p.status).toLowerCase())
    );
    if (providers.length > 0) {
      lines.push(
        `- **Telemetry Providers:** ${providers.length - unhealthy.length}/${providers.length} healthy` +
          (unhealthy.length ? ` (attention: ${unhealthy.map((u) => `${u.name || u.key}:${u.status}`).join(", ")})` : "")
      );
    }
  }

  if (architecture?.status === 200 && architecture.json) {
    const a = architecture.json;
    const lanes = a.laneSnapshots ? Object.keys(a.laneSnapshots) : [];
    if (lanes.length > 0) {
      lines.push(`- **Architecture Cron Lanes Tracked:** ${lanes.length} (${lanes.join(", ")})`);
    }
  }

  return lines.length ? lines.join("\n") : "- Admin snapshots unavailable (check probe status above).";
}

async function generateAiSuggestions(contextText) {
  const apiKey = (process.env.GEMINI_API_KEY || "").trim();
  if (!apiKey) {
    p1.push("**Gemini Reviewer Missing Key**: `GEMINI_API_KEY` is not configured in environment/GitHub Secrets.");
    return "- **Set `GEMINI_API_KEY` in GitHub Repo Secrets** to enable AI-authored code diffs and daily product improvement proposals.";
  }

  const prompt = `You are the Principal Staff Engineer & Product Reviewer for CareerAI (Next.js + Cloudflare Workers KV + Supabase).
Review today's live production audit, authenticated admin telemetry, and recent git commits below.
Provide:
1. Top 3 concrete engineering or reliability improvements (with exact file paths).
2. Top 2 high-leverage product/UX or SEO improvements for US & UK job seekers.
Keep it concise, actionable, and grounded strictly in the provided data.

${contextText}`;

  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": apiKey,
        },
        body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] }),
        signal: AbortSignal.timeout(25000),
      }
    );
    const data = await res.json();
    if (!res.ok) {
      const msg = data?.error?.message || `HTTP ${res.status}`;
      p1.push(`**Gemini Reviewer API Error**: HTTP ${res.status} — ${msg}`);
      return `- Gemini API error (HTTP ${res.status}): ${msg}`;
    }
    const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!text || !text.trim()) {
      p1.push("**Gemini Reviewer Empty Payload**: Gemini returned HTTP 200 with no candidate text.");
      return "- Gemini API returned an empty suggestion payload.";
    }
    return text.trim();
  } catch (err) {
    const msg = err?.message || String(err);
    p1.push(`**Gemini Reviewer Request Failed**: ${msg}`);
    return `- Gemini suggestion step failed (${msg}).`;
  }
}

async function main() {
  console.log(`[Daily Manager Review] Auditing ${BASE_URL} for ${TODAY} (model=${GEMINI_MODEL})...`);

  if (!process.env.CRON_SECRET) {
    p0.push("**Missing `CRON_SECRET`**: Environment variable `CRON_SECRET` is empty; authenticated admin probes cannot run.");
  }

  const verified = await probe("Verified Jobs Catalog", "/api/jobs/verified?page=0&limit=25");
  if (verified?.totalHeader && Number(verified.totalHeader) < 1000) {
    p0.push(`**Catalog Shrink Alert**: \`x-careerai-total\` is \`${verified.totalHeader}\` (expected >= 1000).`);
  }
  await probe("Hydrate-Descriptions (POST)", "/api/jobs/hydrate-descriptions?limit=5", { method: "POST", body: {} });
  await probe("ATS-Portfolio (GET)", "/api/jobs/sync-portfolio", { timeoutMs: 35000 });
  const telemetry = await probe("Admin Telemetry", "/api/admin/telemetry", {
    requireAuthOk: true,
    requireJson: true,
    timeoutMs: 25000,
  });
  const overview = await probe("Admin Overview", "/api/admin/overview", {
    requireAuthOk: true,
    requireJson: true,
    timeoutMs: 25000,
  });
  const architecture = await probe("Admin Architecture", "/api/admin/architecture", {
    requireAuthOk: true,
    requireJson: true,
    timeoutMs: 20000,
  });

  const adminSnapshotSummary = summarizeAdminSnapshots(overview, telemetry, architecture);

  const adminPage = fs.readFileSync("app/admin/page.tsx", "utf8");
  const archPage = fs.readFileSync("app/admin/architecture/page.tsx", "utf8");
  if (!adminPage.includes("31-Gate Auto") || !adminPage.includes("6 KV shards")) {
    p1.push("**Admin Overview Parity**: `app/admin/page.tsx` is missing `31-Gate Auto` or `6 KV shards` copy.");
  }
  if (!archPage.includes("Auto-Heal 31 Gates") || !archPage.includes("shards 0..5")) {
    p1.push("**Admin Architecture Parity**: `app/admin/architecture/page.tsx` is missing `Auto-Heal 31 Gates` or `shards 0..5` copy.");
  }

  const tsc = runCmd("npx tsc --noEmit");
  if (!tsc.ok) {
    p0.push(`**TypeScript Build Failure**: \`npx tsc --noEmit\` failed.\n\`\`\`\n${tsc.out.slice(0, 500)}\n\`\`\``);
  }

  const tests = runCmd("npm run test:logic");
  if (!tests.ok) {
    p0.push(`**Test Suite Failure**: \`npm run test:logic\` failed.\n\`\`\`\n${tests.out.slice(-500)}\n\`\`\``);
  }

  const recentCommits = runCmd("git log -n 12 --oneline").out.trim();

  const summaryContext = [
    `Date: ${TODAY}`,
    `P0 Count: ${p0.length}, P1 Count: ${p1.length}`,
    `Probes:\n${probeResults
      .map((r) => `- ${r.name}: HTTP ${r.status} (${r.ms}ms) total=${r.totalHeader || "n/a"} maskedFail=${r.maskedFailure}`)
      .join("\n")}`,
    `Authenticated Admin Telemetry:\n${adminSnapshotSummary}`,
    `Recent Commits:\n${recentCommits}`,
  ].join("\n\n");

  const aiSuggestions = await generateAiSuggestions(summaryContext);

  const report = `# CareerAI Daily Manager Review — ${TODAY}

**Status:** ${p0.length === 0 ? "GREEN (0 P0 issues)" : `ATTENTION REQUIRED (${p0.length} P0 issues)`}  
**Target:** \`${BASE_URL}\`  
**Typecheck (\`tsc --noEmit\`):** ${tsc.ok ? "PASS" : "FAIL"} | **Logic & Gate Suite (\`test:logic\`):** ${tests.ok ? "PASS" : "FAIL"}

---

## 1. Live Production & Payload Probes
| Check | Endpoint | HTTP | Latency | Catalog Total | Masked Failure |
|---|---|---:|---:|---:|---|
${probeResults
  .map(
    (r) =>
      `| ${r.name} | \`${r.endpoint}\` | ${r.status} | ${r.ms}ms | ${r.totalHeader || "—"} | ${r.maskedFailure ? "YES" : "No"} |`
  )
  .join("\n")}

## 2. Authenticated Admin Telemetry Snapshot
${adminSnapshotSummary}

## 3. Findings
### P0 — Runtime / Data / Build Blockers (${p0.length})
${p0.length ? p0.map((x) => `- ${x}`).join("\n") : "- None detected."}

### P1 — UI / Parity / AI Warnings (${p1.length})
${p1.length ? p1.map((x) => `- ${x}`).join("\n") : "- None detected."}

## 4. Daily Product & Engineering Suggestions
${aiSuggestions}

## 5. Recent Changes Reviewed
\`\`\`
${recentCommits}
\`\`\`
`;

  const datedPath = path.join("docs/daily-reviews", `${TODAY}.md`);
  const latestPath = path.join("docs/daily-reviews", "LATEST.md");
  fs.writeFileSync(datedPath, report);
  fs.writeFileSync(latestPath, report);
  console.log(`[Daily Manager Review] Wrote ${datedPath} and ${latestPath} (P0=${p0.length}, P1=${p1.length}).`);
}

main().catch((err) => {
  console.error("[Daily Manager Review] Fatal error:", err);
  process.exit(1);
});
