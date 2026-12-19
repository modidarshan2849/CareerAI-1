import fs from "node:fs";
import path from "node:path";
import { execSync } from "node:child_process";
import { runSreEdgeAgent } from "./sre-edge-agent.mjs";
import { runDataHygieneAgent } from "./data-hygiene-agent.mjs";
import { runSeoGrowthAgent } from "./seo-growth-agent.mjs";
import { runUiMobileAgent } from "./ui-mobile-agent.mjs";
import { runEmployerGrowthAgent } from "./employer-growth-agent.mjs";

const BASE_URL = (process.env.CAREERAI_BASE_URL || "https://careerai.careerai-intel.workers.dev").replace(/\/$/, "");
const GEMINI_MODEL = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
const TODAY = new Date().toISOString().slice(0, 10);

function runCmd(cmd) {
  try {
    return { ok: true, out: execSync(cmd, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }) };
  } catch (err) {
    return { ok: false, out: String(err?.stdout || "") + "\n" + String(err?.stderr || "") };
  }
}

async function generateAiSuggestions(contextText) {
  const apiKey = (process.env.GEMINI_API_KEY || "").trim();
  if (!apiKey) return { ok: false, text: "- `GEMINI_API_KEY` not configured." };

  const prompt = `You are the Principal Staff Engineer & Product Reviewer for CareerAI (Next.js 15 App Router at repo root: app/, lib/, components/, scripts/, data/, worker-entry.ts — NOT a monorepo).
Review today's 38-gate multi-agent audit below.
Provide:
1. Top 3 concrete engineering or reliability improvements (using ONLY real paths under app/, lib/, components/, scripts/, or worker-entry.ts).
2. Top 2 high-leverage product/UX or SEO growth improvements for US & UK job seekers.
Keep it concise, actionable, and grounded strictly in the provided data.

${contextText}`;

  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
        body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] }),
        signal: AbortSignal.timeout(25000),
      }
    );
    const data = await res.json();
    const text = data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
    if (!res.ok || !text) {
      return { ok: false, text: `- Gemini error (HTTP ${res.status}): ${data?.error?.message || "Empty payload"}` };
    }
    return { ok: true, text };
  } catch (err) {
    return { ok: false, text: `- Gemini request failed: ${err?.message || err}` };
  }
}

async function main() {
  console.log(`[Manager Orchestrator] Running 38-gate fleet audit for ${TODAY}...`);

  const [sre, hygiene, seo, ui, employers] = await Promise.all([
    runSreEdgeAgent(),
    runDataHygieneAgent(),
    runSeoGrowthAgent(),
    runUiMobileAgent(),
    runEmployerGrowthAgent(),
  ]);

  const fleet = [sre, hygiene, seo, ui, employers];
  const p0 = fleet.flatMap((a) => a.p0);
  const p1 = fleet.flatMap((a) => a.p1);
  const p2 = fleet.flatMap((a) => a.p2);

  const tsc = runCmd("npx tsc --noEmit");
  if (!tsc.ok) p0.push(`**TypeScript Failure**: \`npx tsc --noEmit\` failed.\n\`\`\`\n${tsc.out.slice(0, 400)}\n\`\`\``);

  const tests = runCmd("npm run test:logic");
  if (!tests.ok) p0.push(`**Test Suite Failure**: \`npm run test:logic\` failed.\n\`\`\`\n${tests.out.slice(-400)}\n\`\`\``);

  const recentCommits = runCmd("git log -n 10 --oneline").out.trim();

  const summaryContext = [
    `Date: ${TODAY} | P0=${p0.length} | P1=${p1.length} | P2=${p2.length}`,
    `Fleet: ${fleet.map((a) => `${a.agent}=${a.status}`).join(", ")}`,
    `Catalog: total=${sre.metrics.catalogTotal}, US longDesc=${hygiene.metrics.us.longDescPct}%, US salary=${hygiene.metrics.us.salaryPct}%, UK longDesc=${hygiene.metrics.uk.longDescPct}%`,
    `SEO: sitemap=${seo.metrics.sitemapTotalUrls}, indexable=${seo.metrics.indexablePassed}/${seo.metrics.indexableChecked}, jsonLd=${seo.metrics.jsonLdValid}/${seo.metrics.jsonLdChecked}`,
    `Employers: portfolio=${employers.metrics.portfolioSize}, newUS=${employers.metrics.verifiedUsCount}, newUK=${employers.metrics.verifiedUkCount}`,
    `Recent Commits:\n${recentCommits}`,
  ].join("\n\n");

  const ai = await generateAiSuggestions(summaryContext);
  if (!ai.ok) p1.push(`**Gemini Reviewer Warning**: ${ai.text}`);

  const report = `# CareerAI Multi-Agent Manager Review (38 Gates) — ${TODAY}

**Status:** ${p0.length === 0 ? "GREEN (0 P0 issues)" : `ATTENTION REQUIRED (${p0.length} P0 issues)`}  
**Target:** \`${BASE_URL}\`  
**Typecheck (\`tsc --noEmit\`):** ${tsc.ok ? "PASS" : "FAIL"} | **Logic & Gate Suite (\`test:logic\`):** ${tests.ok ? "PASS" : "FAIL"}

---

## 1. Agent Fleet Quorum
| Agent | Gates | Status | P0 | P1 | P2 |
|---|---|---|---:|---:|---:|
${fleet.map((a) => `| \`${a.agent}\` | ${a.gatesChecked.join(", ")} | **${a.status}** | ${a.p0.length} | ${a.p1.length} | ${a.p2.length} |`).join("\n")}

## 2. Live Production Probes (\`sre-edge-agent\`)
| Check | Endpoint | HTTP | Latency | Catalog Total | Masked Failure |
|---|---|---:|---:|---:|---|
${sre.metrics.probeResults.map((r) => `| ${r.name} | \`${r.endpoint}\` | ${r.status} | ${r.ms}ms | ${r.totalHeader || "—"} | ${r.maskedFailure ? "YES" : "No"} |`).join("\n")}

## 3. Catalog, SEO & Employer Growth Scorecards
* **Catalog Quality (\`G22–G28\`):** US \`>=1k chars\`: **${hygiene.metrics.us.longDescPct}%** | US Salary: **${hygiene.metrics.us.salaryPct}%** | UK \`>=1k chars\`: **${hygiene.metrics.uk.longDescPct}%** | UK Salary: **${hygiene.metrics.uk.salaryPct}%**
* **SEO & Indexing (\`G32–G37\`):** Sitemap: **${seo.metrics.sitemapTotalUrls}** URLs | Indexable: **${seo.metrics.indexablePassed}/${seo.metrics.indexableChecked}** | JSON-LD: **${seo.metrics.jsonLdValid}/${seo.metrics.jsonLdChecked}** | AI Files: **${seo.metrics.aiFilesPassed}/${seo.metrics.aiFilesTotal}**
* **Employer Growth (\`G38\`):** Portfolio: **${employers.metrics.portfolioSize}** | Verified New US: **${employers.metrics.verifiedUsCount}** | Verified New UK: **${employers.metrics.verifiedUkCount}**

## 4. Findings
### P0 Blockers (${p0.length})
${p0.length ? p0.map((x) => `- ${x}`).join("\n") : "- None detected."}

### P1 Warnings (${p1.length})
${p1.length ? p1.map((x) => `- ${x}`).join("\n") : "- None detected."}

### P2 Growth & Expansion Proposals (${p2.length})
${p2.length ? p2.map((x) => `- ${x}`).join("\n") : "- None detected."}

## 5. Daily Product & Engineering Suggestions (\`${GEMINI_MODEL}\`)
${ai.text}
`;

  fs.mkdirSync("docs/daily-reviews", { recursive: true });
  fs.writeFileSync(path.join("docs/daily-reviews", `${TODAY}.md`), report);
  fs.writeFileSync(path.join("docs/daily-reviews", "LATEST.md"), report);
  console.log(`[Manager Orchestrator] Done: P0=${p0.length}, P1=${p1.length}, P2=${p2.length}`);
}

main().catch((err) => {
  console.error("[Manager Orchestrator] Fatal:", err);
  process.exit(1);
});
