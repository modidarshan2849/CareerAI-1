import fs from "node:fs";
import path from "node:path";

const BASE_URL = (process.env.CAREERAI_BASE_URL || "https://careerai.careerai-intel.workers.dev").replace(/\/$/, "");
const UA =
  "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)";
const TODAY = new Date().toISOString().slice(0, 10);

const p0 = [];
const p1 = [];
const p2 = [];
const gatesChecked = ["G32", "G33", "G34", "G35", "G36", "G37"];

async function fetchText(url, opts = {}) {
  const start = Date.now();
  try {
    const res = await fetch(url, {
      method: opts.method || "GET",
      headers: {
        "User-Agent": UA,
        ...(opts.auth && process.env.CRON_SECRET
          ? { Authorization: `Bearer ${process.env.CRON_SECRET}` }
          : {}),
      },
      redirect: "follow",
      signal: AbortSignal.timeout(opts.timeoutMs || 15000),
    });
    const text = await res.text();
    return { ok: res.ok, status: res.status, ms: Date.now() - start, text, headers: res.headers };
  } catch (err) {
    return { ok: false, status: "ERR", ms: Date.now() - start, text: "", error: err?.message || String(err) };
  }
}

function extractCanonicalTags(html) {
  return [...html.matchAll(/<link[^>]*rel=["']canonical["'][^>]*href=["']([^"']+)["'][^>]*>/gi)].map((m) => m[1]);
}

function extractTitle(html) {
  const m = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  return m ? m[1].replace(/\s+/g, " ").trim() : "";
}

function extractMetaDescription(html) {
  const m =
    html.match(/<meta[^>]*name=["']description["'][^>]*content=["']([^"']*)["'][^>]*>/i) ||
    html.match(/<meta[^>]*content=["']([^"']*)["'][^>]*name=["']description["'][^>]*>/i);
  return m ? m[1].trim() : "";
}

function hasNoIndex(html) {
  return /<meta[^>]*name=["']robots["'][^>]*content=["'][^"']*noindex/i.test(html);
}

function visibleWordCount(html) {
  const stripped = html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return stripped ? stripped.split(" ").length : 0;
}

function extractJobPostingJsonLd(html) {
  const scripts = [...html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)];
  const postings = [];
  for (const m of scripts) {
    try {
      const parsed = JSON.parse(m[1].trim());
      const items = Array.isArray(parsed) ? parsed : parsed?.["@graph"] ? parsed["@graph"] : [parsed];
      for (const item of items) {
        if (item && item["@type"] === "JobPosting") postings.push(item);
      }
    } catch {}
  }
  return postings;
}

function slugify(str) {
  return String(str || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export async function runSeoGrowthAgent() {
  const metrics = {
    sitemapTotalUrls: 0,
    sitemapSampled: 0,
    sitemapBroken: 0,
    indexableChecked: 0,
    indexablePassed: 0,
    jsonLdChecked: 0,
    jsonLdValid: 0,
    aiFilesPassed: 0,
    aiFilesTotal: 4,
    usGapCandidates: [],
    ukGapCandidates: [],
  };

  // --- G33: Robots & Sitemap Parity ---
  const robots = await fetchText(`${BASE_URL}/robots.txt`);
  if (!robots.ok || !/sitemap:/i.test(robots.text) || !/googlebot/i.test(robots.text)) {
    p0.push(`**[G33] robots.txt invalid**: HTTP ${robots.status} or missing Sitemap/Googlebot directive.`);
  }

  const sitemap = await fetchText(`${BASE_URL}/sitemap.xml`, { timeoutMs: 25000 });
  let sitemapUrls = [];
  if (!sitemap.ok || !sitemap.text.includes("<urlset")) {
    p0.push(`**[G33] sitemap.xml unavailable**: HTTP ${sitemap.status}`);
  } else {
    sitemapUrls = [...sitemap.text.matchAll(/<loc>(.*?)<\/loc>/g)].map((m) => m[1].trim());
    metrics.sitemapTotalUrls = sitemapUrls.length;
    if (sitemapUrls.length === 0) {
      p0.push("**[G33] sitemap.xml empty**: 0 URLs returned.");
    } else if (sitemapUrls.length >= 49000) {
      p1.push(`**[G33] Sitemap approaching 50k limit**: ${sitemapUrls.length} URLs — partition into sitemap index.`);
    }
  }

  // --- G34: AI-Readiness & IndexNow Files ---
  const aiEndpoints = ["/llms.txt", "/llms-full.txt", "/indexnow-key.txt", "/ads.txt"];
  for (const ep of aiEndpoints) {
    const res = await fetchText(`${BASE_URL}${ep}`);
    if (res.ok && res.text.trim().length > 10) {
      metrics.aiFilesPassed += 1;
      if (ep === "/llms.txt" && !res.text.includes("sitemap.xml")) {
        p1.push("**[G34] /llms.txt missing sitemap.xml reference**.");
      }
    } else {
      p1.push(`**[G34] ${ep} failed**: HTTP ${res.status} (len=${res.text.length}).`);
    }
  }

  // --- G32 & G35: Live Indexability + JobPosting JSON-LD Audit ---
  const usJobUrls = sitemapUrls.filter((u) => u.includes("/jobs/") && !u.includes("/uk/jobs/")).slice(0, 4);
  const ukJobUrls = sitemapUrls.filter((u) => u.includes("/uk/jobs/")).slice(0, 4);
  const hubUrls = [
    `${BASE_URL}/`,
    `${BASE_URL}/uk`,
    `${BASE_URL}/roles/data-analyst`,
    `${BASE_URL}/uk/roles/data-analyst`,
    `${BASE_URL}/companies/databricks`,
    `${BASE_URL}/salaries/data-analyst`,
    `${BASE_URL}/visa/green-card-citizen`,
  ];

  const urlsToAudit = [...hubUrls, ...usJobUrls, ...ukJobUrls];
  metrics.sitemapSampled = usJobUrls.length + ukJobUrls.length;

  for (const url of urlsToAudit) {
    const isJobPage = url.includes("/jobs/");
    const res = await fetchText(url, { timeoutMs: 20000 });
    metrics.indexableChecked += 1;

    if (!res.ok) {
      if (isJobPage) metrics.sitemapBroken += 1;
      p0.push(`**[G32/G33] Broken SEO URL**: \`${url}\` returned HTTP ${res.status}`);
      continue;
    }

    const title = extractTitle(res.text);
    const desc = extractMetaDescription(res.text);
    const canonicals = extractCanonicalTags(res.text);
    const noindex = hasNoIndex(res.text);
    const words = visibleWordCount(res.text);

    let pageOk = true;
    if (!title) {
      p1.push(`**[G32] Missing <title>**: \`${url}\``);
      pageOk = false;
    }
    if (!desc) {
      p1.push(`**[G32] Missing meta description**: \`${url}\``);
      pageOk = false;
    }
    if (canonicals.length !== 1) {
      p1.push(`**[G32] Canonical count=${canonicals.length}** (expected 1): \`${url}\``);
      pageOk = false;
    }
    if (noindex) {
      p1.push(`**[G32] Accidental noindex on sitemap/hub URL**: \`${url}\``);
      pageOk = false;
    }
    if (words < 120) {
      p1.push(`**[G32] Thin content risk (${words} words)**: \`${url}\` — high "Crawled - not indexed" risk.`);
      pageOk = false;
    }
    if (pageOk) metrics.indexablePassed += 1;

    // G35: JobPosting JSON-LD validation on job detail pages
    if (isJobPage) {
      metrics.jsonLdChecked += 1;
      const postings = extractJobPostingJsonLd(res.text);
      if (postings.length === 0) {
        p1.push(`**[G35] Missing JobPosting JSON-LD**: \`${url}\``);
      } else {
        const jp = postings[0];
        const missing = ["title", "description", "datePosted", "hiringOrganization"].filter((k) => !jp[k]);
        if (!jp.jobLocation && !jp.jobLocationType) missing.push("jobLocation|jobLocationType");
        if (missing.length > 0) {
          p1.push(`**[G35] Incomplete JobPosting JSON-LD** on \`${url}\` — missing: ${missing.join(", ")}`);
        } else {
          metrics.jsonLdValid += 1;
        }
      }
    }
  }

  // --- G36 & G37: Direct ATS Health + US/UK Gap-Driven Page Expansion ---
  const sitemapSrc = fs.existsSync("app/sitemap.ts") ? fs.readFileSync("app/sitemap.ts", "utf8") : "";
  const existingHubs = new Set([...sitemapSrc.matchAll(/"(\/[a-z0-9\-\/]+)"/gi)].map((m) => m[1].toLowerCase()));

  async function scanMarketGaps(countryCode, prefix) {
    const res = await fetchText(`${BASE_URL}/api/jobs/verified?page=0&limit=100&country=${countryCode}`, {
      timeoutMs: 20000,
    });
    if (!res.ok) {
      p1.push(`**[G36] Verified catalog (${countryCode}) unreachable**: HTTP ${res.status}`);
      return [];
    }
    const total = Number(res.headers.get("x-careerai-total") || 0);
    if (countryCode === "US" && total < 1000) {
      p0.push(`**[G36] US verified catalog below floor**: ${total} (expected >= 1000).`);
    }

    let payload = null;
    try {
      payload = JSON.parse(res.text);
    } catch {}
    const jobs = Array.isArray(payload?.jobs) ? payload.jobs : Array.isArray(payload) ? payload : [];

    const companyCounts = new Map();
    for (const j of jobs) {
      const cSlug = slugify(j.company);
      if (cSlug && cSlug.length >= 2) {
        companyCounts.set(cSlug, (companyCounts.get(cSlug) || 0) + 1);
      }
    }

    const candidates = [];
    for (const [slug, count] of [...companyCounts.entries()].sort((a, b) => b[1] - a[1])) {
      const targetPath = `/companies/${slug}`;
      if (count >= 5 && !existingHubs.has(targetPath) && !existingHubs.has(`/companies/${slug}`)) {
        candidates.push({ type: "company", path: targetPath, activeSampleCount: count });
      }
    }
    return candidates.slice(0, 8);
  }

  metrics.usGapCandidates = await scanMarketGaps("US", "");
  metrics.ukGapCandidates = await scanMarketGaps("GB", "/uk");

  if (metrics.usGapCandidates.length > 0) {
    p2.push(
      `**[G37] US Hub Expansion Candidates (${metrics.usGapCandidates.length})**: ` +
        metrics.usGapCandidates.map((c) => `\`${c.path}\` (${c.activeSampleCount} in sample)`).join(", ")
    );
  }
  if (metrics.ukGapCandidates.length > 0) {
    p2.push(
      `**[G37] UK Hub Expansion Candidates (${metrics.ukGapCandidates.length})**: ` +
        metrics.ukGapCandidates.map((c) => `\`${c.path}\` (${c.activeSampleCount} in sample)`).join(", ")
    );
  }

  const status = p0.length > 0 ? "FAIL" : p1.length > 0 ? "WARN" : "PASS";
  const result = {
    agent: "seo-growth-agent",
    date: TODAY,
    status,
    gatesChecked,
    p0,
    p1,
    p2,
    metrics,
  };

  const md = `# CareerAI SEO & Indexing Audit (Gates G32–G37) — ${TODAY}

**Status:** ${status} (P0=${p0.length}, P1=${p1.length}, P2=${p2.length})  
**Target:** \`${BASE_URL}\`

## 1. SEO Scorecard
| Metric | Result |
|---|---|
| Sitemap Total URLs (\`G33\`) | ${metrics.sitemapTotalUrls.toLocaleString()} |
| Sitemap Sample Broken Links (\`G33\`) | ${metrics.sitemapBroken} / ${metrics.sitemapSampled} |
| Indexability Passed (\`G32\`) | ${metrics.indexablePassed} / ${metrics.indexableChecked} |
| Valid \`JobPosting\` JSON-LD (\`G35\`) | ${metrics.jsonLdValid} / ${metrics.jsonLdChecked} |
| AI-Readiness & IndexNow Files (\`G34\`) | ${metrics.aiFilesPassed} / ${metrics.aiFilesTotal} |

## 2. Findings
### P0 Blockers (${p0.length})
${p0.length ? p0.map((x) => `- ${x}`).join("\n") : "- None detected."}

### P1 Warnings (${p1.length})
${p1.length ? p1.map((x) => `- ${x}`).join("\n") : "- None detected."}

### P2 Gap-Driven Page Expansion Proposals (\`G37\`)
${p2.length ? p2.map((x) => `- ${x}`).join("\n") : "- No new high-density hub gaps detected in current sample."}
`;

  fs.mkdirSync("docs/seo-audits", { recursive: true });
  fs.writeFileSync(path.join("docs/seo-audits", `${TODAY}.md`), md);
  fs.writeFileSync(path.join("docs/seo-audits", "LATEST.md"), md);
  return result;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  runSeoGrowthAgent()
    .then((res) => {
      console.log(
        `[SEO Growth Agent] Status=${res.status} | Sitemap=${res.metrics.sitemapTotalUrls} | Indexable=${res.metrics.indexablePassed}/${res.metrics.indexableChecked} | JSON-LD=${res.metrics.jsonLdValid}/${res.metrics.jsonLdChecked} | AI=${res.metrics.aiFilesPassed}/${res.metrics.aiFilesTotal}`
      );
      if (res.p0.length > 0) process.exit(1);
    })
    .catch((err) => {
      console.error("[SEO Growth Agent] Fatal:", err);
      process.exit(1);
    });
}
