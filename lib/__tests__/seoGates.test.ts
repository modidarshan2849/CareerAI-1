import assert from "node:assert/strict";
import fs from "node:fs";

function read(p: string): string {
  return fs.readFileSync(p, "utf8");
}

// G32 & G33: Robots & Sitemap structure
const robots = read("app/robots.ts");
assert.match(robots, /Googlebot/, "G33: robots.ts must allow Googlebot");
assert.match(robots, /Bingbot/, "G33: robots.ts must allow Bingbot");
assert.match(robots, /OAI-SearchBot/, "G34: robots.ts must allow AI search bots");
assert.match(robots, /sitemap\.xml/, "G33: robots.ts must reference sitemap.xml");

const sitemap = read("app/sitemap.ts");
assert.match(sitemap, /is_active !== false/, "G33: sitemap.ts must exclude inactive jobs");
assert.match(sitemap, /\/uk\/roles\//, "G37: sitemap.ts must include UK role hubs");
assert.match(sitemap, /\/roles\//, "G37: sitemap.ts must include US role hubs");
assert.match(sitemap, /\/companies\//, "G37: sitemap.ts must include company hubs");
assert.match(sitemap, /\/salaries\//, "G37: sitemap.ts must include salary hubs");
assert.match(sitemap, /\/visa\//, "G37: sitemap.ts must include visa hubs");

// G34: llms.txt AI-readiness
const llms = read("app/llms.txt/route.ts");
assert.match(llms, /sitemap\.xml/, "G34: llms.txt must link sitemap.xml");
assert.match(llms, /United States/, "G34: llms.txt must report US inventory");
assert.match(llms, /United Kingdom/, "G34: llms.txt must report UK inventory");

// G32 & G35: US & UK job pages ISR + canonical + JobPosting JSON-LD
const usJob = read("app/jobs/[slug]/page.tsx");
const ukJob = read("app/uk/jobs/[slug]/page.tsx");
assert.match(usJob, /export const revalidate = 3600/, "G32: US job page must use 1h ISR");
assert.match(ukJob, /export const revalidate = 3600/, "G32: UK job page must use 1h ISR");
assert.match(usJob, /JobPosting/, "G35: US job page must emit JobPosting JSON-LD");
assert.match(ukJob, /JobPosting/, "G35: UK job page must emit JobPosting JSON-LD");
assert.match(ukJob, /en-GB/, "G32: UK job page must emit en-GB hreflang");

// G32-G37: Live SEO Growth Agent present
const seoAgent = read("scripts/agents/seo-growth-agent.mjs");
for (const gate of ["G32", "G33", "G34", "G35", "G36", "G37"]) {
  assert.ok(seoAgent.includes(gate), `SEO Growth Agent must enforce ${gate}`);
}

assert.match(usJob, /findJobBySlugResilient/, "G32: US job page must use resilient KV+DB lookup");
console.log("SEO_AND_EXPANSION_GATES_G32_G37_LOCK: PASS");
