import fs from "node:fs";
import path from "node:path";
import { execSync } from "node:child_process";

const BASE_URL = process.env.CAREERAI_BASE_URL || "https://careerai.careerai-intel.workers.dev";
const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const TODAY = new Date().toISOString().slice(0, 10);

const p0 = [];
const p1 = [];
const p2 = [];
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
    try { json = JSON.parse(text); } catch {}

    const maskedFailure =
      (json && json.ok === false) ||
      /statement timeout|Too many subrequests|no such file or directory/i.test(text);

    if (res.status >= 500 || maskedFailure) {
      p0.push(`**${name}** (\`${endpoint}\`): HTTP ${res.status} (${ms}ms) — masked/runtime error detected: \`${text.slice(0, 180)}\``);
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
    probeResults.push({ name, endpoint, status: "ERR", ms: Date.now() - start, maskedFailure: true, snippet: String(err?.message || err) });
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

async function generateAiSuggestions(contextText) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return [
      "- **Set `GEMINI_API_KEY` in GitHub Repo Secrets** to enable AI-authored code diffs and daily product improvement proposals.",
      "- **Rotate `SERPER_API_KEY`** when ready to restore Google Search discovery credits alongside the $0 direct ATS lanes.",
      "- **Review `p0`/`p1` items above** and convert any recurring runtime anomaly into a permanent lock in `lib/__tests__/hygieneSalary.test.ts`.",
    ].join("\n");
  }

  const prompt = `You are the Principal Staff Engineer & Product Reviewer for CareerAI (Next.js + Cloudflare Workers KV + Supabase).
Review today's live production audit and recent git commits below.
Provide:
1. Top 3 concrete engineering or reliability improvements (with exact file paths).
2. Top 2 high-leverage product/UX improvements for job seekers.
Keep it concise, actionable, and grounded strictly in the provided data.

${contextText}`;

  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${apiKey}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] }),
        signal: AbortSignal.timeout(20000),
      }
    );
    const data = await res.json();
    const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
    return text ? text.trim() : "- Gemini API returned an empty suggestion payload.";
  } catch (err) {
    return `- Gemini suggestion step skipped (${err?.message || err}).`;
  }
}

async function main() {
  console.log(`[Daily Manager Review] Auditing ${BASE_URL} for ${TODAY}...`);

  // 1. Live production probes
  const verified = await probe("Verified Jobs Catalog", "/api/jobs/verified?page=0&limit=25");
  if (verified?.totalHeader && Number(verified.totalHeader) < 1000) {
    p0.push(`**Catalog Shrink Alert**: \`x-careerai-total\` is \`${verified.totalHeader}\` (expected >= 1000).`);
  }
  await probe("Hydrate-Descriptions (POST)", "/api/jobs/hydrate-descriptions?limit=5", { method: "POST", body: {} });
  await probe("ATS-Portfolio (GET)", "/api/jobs/sync-portfolio", { timeoutMs: 35000 });
  await probe("Admin Telemetry", "/api/admin/telemetry");
  await probe("Admin Overview", "/api/admin/overview");

  // 2. Cross-page & architecture consistency checks
  const adminPage = fs.readFileSync("app/admin/page.tsx", "utf8");
  const archPage = fs.readFileSync("app/admin/architecture/page.tsx", "utf8");
  if (!adminPage.includes("31-Gate Auto") || !adminPage.includes("6 KV shards")) {
    p1.push("**Admin Overview Parity**: `app/admin/page.tsx` is missing `31-Gate Auto` or `6 KV shards` copy.");
  }
  if (!archPage.includes("Auto-Heal 31 Gates") || !archPage.includes("shards 0..5")) {
    p1.push("**Admin Architecture Parity**: `app/admin/architecture/page.tsx` is missing `Auto-Heal 31 Gates` or `shards 0..5` copy.");
  }

  // 3. Static typecheck & logic/gate test suite
  const tsc = runCmd("npx tsc --noEmit");
  if (!tsc.ok) p0.push(`**TypeScript Build Failure**: \`npx tsc --noEmit\` failed.\n\`\`\`\n${tsc.out.slice(0, 500)}\n\`\`\``);

  const tests = runCmd("npm run test:logic");
  if (!tests.ok) p0.push(`**Test Suite Failure**: \`npm run test:logic\` failed.\n\`\`\`\n${tests.out.slice(-500)}\n\`\`\``);

  // 4. Recent commits for product review context
  const recentCommits = runCmd("git log -n 12 --oneline").out.trim();

  const summaryContext = [
    `Date: ${TODAY}`,
    `P0 Count: ${p0.length}, P1 Count: ${p1.length}`,
    `Probes:\n${probeResults.map((r) => `- ${r.name}: HTTP ${r.status} (${r.ms}ms) total=${r.totalHeader || "n/a"} maskedFail=${r.maskedFailure}`).join("\n")}`,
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
${probeResults.map((r) => `| ${r.name} | \`${r.endpoint}\` | ${r.status} | ${r.ms}ms | ${r.totalHeader || "—"} | ${r.maskedFailure ? "YES" : "No"} |`).join("\n")}

## 2. Findings
### P0 — Runtime / Data / Build Blockers (${p0.length})
${p0.length ? p0.map((x) => `- ${x}`).join("\n") : "- None detected."}

### P1 — UI / Parity Mismatches (${p1.length})
${p1.length ? p1.map((x) => `- ${x}`).join("\n") : "- None detected."}

## 3. Daily Product & Engineering Suggestions
${aiSuggestions}

## 4. Recent Changes Reviewed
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
