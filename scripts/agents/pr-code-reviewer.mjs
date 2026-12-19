import fs from "node:fs";
import { execSync } from "node:child_process";

const GEMINI_MODEL = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
const BASE_REF = process.env.GITHUB_BASE_REF || "main";

const TIER2_PATTERNS = [
  /^supabase\//,
  /^middleware\.ts$/,
  /^app\/api\/stripe\//,
  /^app\/api\/webhooks\//,
  /^app\/(login|register)\//,
  /^wrangler\./,
  /^\.github\/workflows\//,
];

function run(cmd) {
  try {
    return execSync(cmd, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  } catch {
    return "";
  }
}

async function main() {
  const changedFiles = run(`git diff --name-only origin/${BASE_REF}...HEAD`)
    .split("\n")
    .filter(Boolean);

  const tier2Hits = changedFiles.filter((f) => TIER2_PATTERNS.some((re) => re.test(f)));
  const diff = run(`git diff origin/${BASE_REF}...HEAD -- . ':(exclude)package-lock.json' ':(exclude)docs/daily-reviews/*'`).slice(0, 18000);

  const apiKey = (process.env.GEMINI_API_KEY || "").trim();
  let aiReview = "_Skipped: `GEMINI_API_KEY` not configured._";

  if (apiKey && diff) {
    const prompt = `You are a stateless, clean-slate Principal Engineer reviewing a Pull Request for CareerAI (Next.js 15 App Router + Cloudflare Workers KV + Supabase).
Audit ONLY the diff below for:
1. Cloudflare Workers CPU / memory / subrequest limit risks.
2. Unindexed or unbounded Supabase queries.
3. Missing regression test locks in lib/__tests__/.
4. Security or auth regressions.

End with a single verdict line:
VERDICT: APPROVE
or
VERDICT: REQUEST_CHANGES

Changed files:
${changedFiles.join("\n")}

Diff:
${diff}`;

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
      aiReview = res.ok && text ? text : `_Gemini API error (HTTP ${res.status}): ${data?.error?.message || "Empty payload"}_`;
    } catch (err) {
      aiReview = `_Gemini review request failed: ${err?.message || err}_`;
    }
  } else if (!diff) {
    aiReview = "No code diff outside lockfiles/daily-reviews.\n\nVERDICT: APPROVE";
  }

  const tierBanner = tier2Hits.length
    ? `> **Tier-2 Protected Core Touched (${tier2Hits.length} files):** Human approval required before merge.\n> \`${tier2Hits.join("`, `")}\`\n`
    : `> **Risk Tier:** Tier-0 / Tier-1 (No protected core files modified).\n`;

  const body = `## CareerAI Clean-Slate PR Review (\`${GEMINI_MODEL}\`)

${tierBanner}
**Files Changed:** ${changedFiles.length}

${aiReview}
`;

  fs.writeFileSync("/tmp/pr-review-comment.md", body);
  console.log(body);
}

main().catch((err) => {
  console.error("[PR Code Reviewer] Fatal:", err);
  process.exit(1);
});
