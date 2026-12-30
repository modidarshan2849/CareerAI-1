#!/usr/bin/env node
/**
 * Free ($0/month) ATS Employer Discovery Script
 * Probes Greenhouse, Ashby, Lever, and SmartRecruiters public JSON APIs
 * using a seed slug list (no SERPER_API_KEY credits spent).
 *
 * Usage:
 *   node scripts/discover-free-ats.mjs --dry-run
 *   node scripts/discover-free-ats.mjs --seeds=seeds.txt --json
 */
import fs from "node:fs";

const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run");
const jsonOut = args.includes("--json");
const seedsArg = args.find((a) => a.startsWith("--seeds="))?.split("=")[1];

const DEFAULT_SEEDS = [
  "stripe", "databricks", "anthropic", "openai", "linear", "vercel", "figma",
  "notion", "ramp", "plaid", "scaleai", "cohere", "modal", "posthog", "baseten",
  "supabase", "cloudflare", "gitlab", "brex", "gusto", "duolingo", "rubrik",
  "okta", "datadog", "mongodb", "twilio", "samsara", "affirm", "rippling", "gong",
  "asana", "discord", "flexport", "chime", "clickhouse", "perplexity", "harvey",
  "crusoe", "ibotta", "wayve", "zoox", "upstart", "madhive", "netlify", "hex",
];

const seeds = seedsArg && fs.existsSync(seedsArg)
  ? [...new Set(fs.readFileSync(seedsArg, "utf8").split(/\r?\n/).map((s) => s.trim().toLowerCase()).filter((s) => s && !s.startsWith("#")))]
  : DEFAULT_SEEDS;

const PROBES = [
  {
    ats: "greenhouse",
    apiUrl: (s) => `https://boards-api.greenhouse.io/v1/boards/${s}/jobs`,
    boardUrl: (s) => `https://boards.greenhouse.io/${s}`,
    count: (data) => (Array.isArray(data?.jobs) ? data.jobs.length : 0),
  },
  {
    ats: "ashby",
    apiUrl: (s) => `https://api.ashbyhq.com/posting-api/job-board/${s}`,
    boardUrl: (s) => `https://jobs.ashbyhq.com/${s}`,
    count: (data) => (Array.isArray(data?.jobs) ? data.jobs.length : 0),
  },
  {
    ats: "lever",
    apiUrl: (s) => `https://api.lever.co/v0/postings/${s}?mode=json`,
    boardUrl: (s) => `https://jobs.lever.co/${s}`,
    count: (data) => (Array.isArray(data) ? data.length : 0),
  },
  {
    ats: "smartrecruiters",
    apiUrl: (s) => `https://api.smartrecruiters.com/v1/companies/${s}/postings?limit=1`,
    boardUrl: (s) => `https://jobs.smartrecruiters.com/${s}`,
    count: (data) => Number(data?.totalFound ?? (Array.isArray(data?.content) ? data.content.length : 0)),
  },
];

const discovered = [];
const misses = [];

for (const slug of seeds) {
  let matched = false;
  for (const p of PROBES) {
    try {
      const res = await fetch(p.apiUrl(slug), {
        headers: { "User-Agent": "CareerAI-ATS-Discovery/1.0" },
        signal: AbortSignal.timeout(6000),
      });
      if (!res.ok) continue;
      const data = await res.json().catch(() => null);
      const jobCount = p.count(data);
      if (jobCount > 0) {
        discovered.push({ slug, ats: p.ats, jobCount, boardUrl: p.boardUrl(slug) });
        matched = true;
        break;
      }
    } catch {
      // ignore timeout/network errors and try next ATS
    }
  }
  if (!matched) misses.push(slug);
}

if (jsonOut) {
  console.log(JSON.stringify({ dryRun, totalSeeds: seeds.length, discoveredCount: discovered.length, discovered, misses }, null, 2));
} else {
  console.log(`Free ATS Discovery (${dryRun ? "DRY-RUN" : "READY"}): ${discovered.length}/${seeds.length} active boards`);
  for (const d of discovered) {
    console.log(`  [OK] ${d.slug.padEnd(16)} -> ${d.ats.padEnd(15)} (${d.jobCount} jobs) ${d.boardUrl}`);
  }
  if (misses.length) console.log(`  [MISS] ${misses.length}: ${misses.join(", ")}`);
}
