import fs from "fs";
import path from "path";
import crypto from "crypto";

// Load .env.local automatically when running locally outside CI
const envPath = path.resolve(process.cwd(), ".env.local");
if (fs.existsSync(envPath)) {
  for (const line of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
    if (!line || line.startsWith("#") || !line.includes("=")) continue;
    const idx = line.indexOf("=");
    const key = line.slice(0, idx).trim();
    const val = line.slice(idx + 1).trim().replace(/^["']|["']$/g, "");
    if (!process.env[key]) process.env[key] = val;
  }
}

const sbUrl = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "";
const sbKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "";

if (!sbUrl || !sbKey) {
  console.error("Missing SUPABASE_URL / NEXT_PUBLIC_SUPABASE_URL or Supabase key");
  process.exit(1);
}

const restHeaders = {
  apikey: sbKey,
  Authorization: "Bearer " + sbKey,
  "Content-Type": "application/json",
};

const PROVIDER_QUOTAS = {
  serper: { monthlyFreeLimit: 2500, prodUnitCostUsd: 0.001, unitType: "search" },
  jsearch: { monthlyFreeLimit: 500, prodUnitCostUsd: 0.0025, unitType: "search" },
  serpapi: { monthlyFreeLimit: 172, prodUnitCostUsd: 0.015, unitType: "search" },
};

const ATS_BOARDS = [
  { ats: "greenhouse", slug: "databricks", company: "Databricks" },
  { ats: "greenhouse", slug: "cloudflare", company: "Cloudflare" },
  { ats: "greenhouse", slug: "anthropic", company: "Anthropic" },
  { ats: "greenhouse", slug: "samsara", company: "Samsara" },
  { ats: "greenhouse", slug: "figma", company: "Figma" },
  { ats: "greenhouse", slug: "stripe", company: "Stripe" },
  { ats: "ashby", slug: "openai", company: "OpenAI" },
  { ats: "ashby", slug: "ramp", company: "Ramp" },
  { ats: "ashby", slug: "notion", company: "Notion" },
  { ats: "ashby", slug: "linear", company: "Linear" },
  { ats: "lever", slug: "palantir", company: "Palantir" },
  { ats: "lever", slug: "spotify", company: "Spotify" },
];

const BROAD_QUERIES = [
  "Data Analyst",
  "Senior Data Analyst",
  "Business Intelligence Analyst",
  "Analytics Engineer",
  "Data Scientist",
  "Software Engineer",
  "Product Manager",
  "S&P Global Analyst",
  "Synchrony Analyst",
  "Performance Food Group Analyst",
];

function cleanText(html) {
  return String(html || "")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<(?:[^>"']|"[^"]*"|'[^']*')*>/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&#x27;/gi, "'")
    .replace(/&amp;/g, "&")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function isExpiredOrJunkJob(title, company, description) {
  const c = String(company || "").trim().toLowerCase();
  const text = (String(title || "") + " " + String(description || "")).toLowerCase();
  if (!c || c === "jobs" || c === "employer" || c === "job") return true;
  if (/this vacancy has now expired|job is no longer available|position has been filled|no longer accepting applications|this job has expired|posting has closed/i.test(text)) {
    return true;
  }
  return false;
}

function isUsOrRemoteLocation(locStr) {
  const loc = String(locStr || "").toLowerCase();
  if (!loc) return true;
  const nonUs = [
    "india", "bengaluru", "bangalore", "hyderabad", "pune", "mumbai",
    "united kingdom", "uk", "london", "canada", "toronto", "vancouver",
    "germany", "berlin", "munich", "france", "paris", "netherlands",
    "poland", "singapore", "tokyo", "japan", "sydney", "australia",
    "brazil", "mexico", "ireland", "dublin", "spain", "israel", "seoul", "south korea"
  ];
  if (nonUs.some((kw) => loc.includes(kw))) return false;
  return true;
}

async function fetchWithTimeout(url, init = {}, timeoutMs = 12000, maxRetries = 2) {
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, { ...init, signal: controller.signal });
      if ((res.status === 429 || res.status >= 500) && attempt < maxRetries) {
        const retryAfterSec = Number(res.headers.get("retry-after") || 0);
        const backoffMs = retryAfterSec > 0
          ? Math.min(retryAfterSec * 1000, 10000)
          : Math.min(1000 * Math.pow(2, attempt) + Math.floor(Math.random() * 400), 8000);
        await new Promise((r) => setTimeout(r, backoffMs));
        continue;
      }
      return res;
    } catch (err) {
      if (attempt >= maxRetries) throw err;
      const backoffMs = 1000 * Math.pow(2, attempt) + Math.floor(Math.random() * 300);
      await new Promise((r) => setTimeout(r, backoffMs));
    } finally {
      clearTimeout(timer);
    }
  }
}

async function logUsage(provider, endpoint, statusCode, unitsUsed = 1, unitType = "request") {
  try {
    const cfg = PROVIDER_QUOTAS[provider];
    const estimatedProdUsd = cfg ? Number((unitsUsed * cfg.prodUnitCostUsd).toFixed(6)) : 0;
    await fetchWithTimeout(
      `${sbUrl}/rest/v1/api_usage_logs`,
      {
        method: "POST",
        headers: { ...restHeaders, Prefer: "return=minimal" },
        body: JSON.stringify({
          provider,
          endpoint: String(endpoint).slice(0, 120),
          units_used: unitsUsed,
          unit_type: unitType,
          estimated_prod_usd: estimatedProdUsd,
          user_id: "plan_b_runner",
          status_code: statusCode,
          created_at: new Date().toISOString(),
        }),
      },
      8000
    );
  } catch {
    // Non-blocking telemetry
  }
}

async function getLifetimeUnitsUsed(provider, warnings) {
  try {
    const res = await fetchWithTimeout(
      `${sbUrl}/rest/v1/api_usage_logs?select=id&provider=eq.${encodeURIComponent(provider)}`,
      { method: "HEAD", headers: { ...restHeaders, Prefer: "count=exact" } },
      8000,
      1
    );
    const range = res.headers.get("content-range") || "";
    const total = Number(range.split("/")[1]);
    return Number.isFinite(total) ? total : 0;
  } catch (err) {
    warnings.push(`quota_check(${provider}): ${err?.message || "error"}`);
    return 0;
  }
}

async function main() {
  const startedAt = Date.now();
  const nowIso = new Date().toISOString();
  const candidates = [];
  const warnings = [];
  let boardsScanned = 0;

  // 1. Broad multi-role & multi-employer queries
  const location = "United States";
  const queries = BROAD_QUERIES;
  const activeQuery = queries[0] || "Data Analyst";

  // 2. Direct ATS board scans (Greenhouse, Ashby, Lever)
  for (const board of ATS_BOARDS) {
    try {
      const endpoint =
        board.ats === "greenhouse"
          ? `https://boards-api.greenhouse.io/v1/boards/${board.slug}/jobs?content=true`
          : board.ats === "ashby"
            ? `https://api.ashbyhq.com/posting-api/job-board/${board.slug}`
            : `https://api.lever.co/v0/postings/${board.slug}?mode=json`;

      const res = await fetchWithTimeout(endpoint, {}, 12000);
      if (!res.ok) {
        warnings.push(`${board.ats}(${board.slug}) HTTP ${res.status}`);
        continue;
      }
      boardsScanned += 1;
      const payload = await res.json();

      if (board.ats === "greenhouse") {
        for (const j of (payload?.jobs || []).slice(0, 60)) {
          const loc = String(j?.location?.name || location).trim();
          if (!j?.absolute_url || !j?.title || !isUsOrRemoteLocation(loc)) continue;
          candidates.push({
            reqId: j?.id ? String(j.id) : null,
            company: board.company,
            title: String(j.title).trim(),
            location: loc,
            url: String(j.absolute_url).trim(),
            description: cleanText(j.content).slice(0, 4000),
            source: "Greenhouse PlanB",
          });
        }
      } else if (board.ats === "ashby") {
        for (const j of (payload?.jobs || []).slice(0, 60)) {
          const applyUrl = j?.jobUrl || j?.applyUrl;
          const loc = String(j?.location || (j?.isRemote ? "Remote - US" : location)).trim();
          if (!applyUrl || !j?.title || !isUsOrRemoteLocation(loc)) continue;
          candidates.push({
            reqId: j?.id ? String(j.id) : null,
            company: board.company,
            title: String(j.title).trim(),
            location: loc,
            url: String(applyUrl).trim(),
            description: cleanText(j.descriptionPlain || j.descriptionHtml).slice(0, 4000),
            source: "Ashby PlanB",
          });
        }
      } else {
        for (const j of (Array.isArray(payload) ? payload : []).slice(0, 60)) {
          const loc = String(j?.categories?.location || location).trim();
          if (!j?.hostedUrl || !j?.text || !isUsOrRemoteLocation(loc)) continue;
          candidates.push({
            reqId: j?.id ? String(j.id) : null,
            company: board.company,
            title: String(j.text).trim(),
            location: loc,
            url: String(j.hostedUrl).trim(),
            description: cleanText(j.descriptionPlain || j.description).slice(0, 4000),
            source: "Lever PlanB",
          });
        }
      }
    } catch (err) {
      warnings.push(`${board.ats}(${board.slug}): ${err?.message || "error"}`);
    }
  }

  // 3. Lifetime-quota-aware & 3-hour throttled Serper search (preserves 2,500 one-time free credits)
  const serperKey = process.env.SERPER_API_KEY;
  const nowUtc = new Date();
  const isSerperWindow = nowUtc.getMinutes() < 12 && nowUtc.getUTCHours() % 3 === 0;
  if (serperKey && isSerperWindow) {
    const usedSerper = await getLifetimeUnitsUsed("serper", warnings);
    if (usedSerper < 2350) {
      try {
        const sRes = await fetchWithTimeout(
          "https://google.serper.dev/search",
          {
            method: "POST",
            headers: { "X-API-KEY": serperKey, "Content-Type": "application/json" },
            body: JSON.stringify({ q: `${activeQuery} ${location} jobs OR careers`, num: 20, gl: "us" }),
          },
          12000
        );
        await logUsage("serper", "/search", sRes.status, 1, "search");
        if (sRes.ok) {
          const sData = await sRes.json();
          for (const entry of Array.isArray(sData?.organic) ? sData.organic : []) {
            const u = String(entry?.link || "").trim();
            if (!u.startsWith("http")) continue;
            let comp = "Employer";
            try {
              const host = new URL(u).hostname.replace(/^www\./, "").split(".")[0] || "Employer";
              comp = host.charAt(0).toUpperCase() + host.slice(1);
            } catch {}
            candidates.push({
              reqId: null,
              company: comp,
              title: String(entry?.title || activeQuery).trim(),
              location,
              url: u,
              description: cleanText(entry?.snippet).slice(0, 4000),
              source: "Serper PlanB",
            });
          }
        } else {
          warnings.push(`serper HTTP ${sRes.status}`);
        }
      } catch (err) {
        warnings.push(`serper: ${err?.message || "error"}`);
      }
    } else {
      warnings.push(`serper monthly quota reached (${usedSerper}/${PROVIDER_QUOTAS.serper.monthlyFreeLimit})`);
    }
  }

  // 4. Deduplicate against verified_jobs using url-only select (keeps Supabase egress minimal)
  const uniqueByUrl = new Map();
  for (const c of candidates) {
    if (c.url && c.title && !isExpiredOrJunkJob(c.title, c.company, c.description) && !uniqueByUrl.has(c.url)) {
      uniqueByUrl.set(c.url, c);
    }
  }
  const uniqueList = Array.from(uniqueByUrl.values());
  const existingUrls = new Set();

  for (let i = 0; i < uniqueList.length; i += 40) {
    const chunkUrls = uniqueList
      .slice(i, i + 40)
      .map((c) => `"${c.url.replace(/"/g, "")}"`)
      .join(",");
    try {
      const exRes = await fetchWithTimeout(
        `${sbUrl}/rest/v1/verified_jobs?select=url&url=in.(${encodeURIComponent(chunkUrls)})`,
        { headers: restHeaders },
        10000
      );
      if (exRes.ok) {
        const rows = await exRes.json();
        for (const r of Array.isArray(rows) ? rows : []) {
          if (r?.url) existingUrls.add(String(r.url));
        }
      } else {
        warnings.push(`dedup HTTP ${exRes.status}`);
      }
    } catch (err) {
      warnings.push(`dedup: ${err?.message || "error"}`);
    }
  }

  const toInsert = uniqueList
    .filter((c) => !existingUrls.has(c.url))
    .slice(0, 200)
    .map((c, idx) => {
      const isRemote = /remote/i.test(c.location);
      const isVaDmv = /virginia|va|mclean|arlington|reston|richmond|dc|washington|maryland|md/i.test(c.location);
      const hash8 = crypto.createHash("sha256").update(c.url).digest("hex").slice(0, 8);
      return {
        id: crypto.randomUUID(),
        req_id: c.reqId || hash8,
        title: c.title.slice(0, 200),
        company: c.company.slice(0, 120),
        location: c.location.slice(0, 120),
        url: c.url,
        score: 75,
        is_remote: isRemote,
        miles_from_home: 0,
        work_mode: isRemote ? "Remote" : /hybrid/i.test(c.location) ? "Hybrid" : "On-site",
        zone: isVaDmv ? "VA_DMV" : isRemote ? "REMOTE" : "US_NATIONAL",
        sponsorship_status: "Not Specified",
        sponsorship_code: "NOT_SPECIFIED",
        posted_label: "Plan B Direct",
        source: c.source,
        description: c.description,
        job_type: /intern/i.test(c.title) ? "Internship" : /contract/i.test(c.title) ? "Contract" : "Full-time",
        is_active: true,
        applied: false,
        first_seen_at: nowIso,
        last_verified_at: nowIso,
        failed_checks: 0,
        view_count: 0,
        country: "United States",
        country_code: "US",
        slug: `${c.title}-${c.company}`
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/^-+|-+$/g, "")
          .slice(0, 62) + `-${hash8}-${idx}`,
      };
    });

  let insertedCount = 0;
  if (toInsert.length > 0) {
    try {
      const insRes = await fetchWithTimeout(
        `${sbUrl}/rest/v1/verified_jobs`,
        {
          method: "POST",
          headers: { ...restHeaders, Prefer: "return=minimal" },
          body: JSON.stringify(toInsert),
        },
        15000
      );
      if (insRes.ok) {
        insertedCount = toInsert.length;
      } else {
        const errText = await insRes.text().catch(() => "");
        warnings.push(`verified_jobs insert HTTP ${insRes.status}: ${errText.slice(0, 120)}`);
      }
    } catch (err) {
      warnings.push(`verified_jobs insert: ${err?.message || "error"}`);
    }
  }

  if (warnings.length > 0) {
    await logUsage(
      "supabase",
      "plan_b_warn:" + warnings.join(" | ").slice(0, 95),
      207,
      0,
      "request"
    );
  }

  console.log(
    JSON.stringify({
      ok: true,
      mode: "plan-b-off-worker",
      activeQuery,
      boardsScanned,
      uniqueCandidates: uniqueList.length,
      alreadyExisted: existingUrls.size,
      insertedCount,
      warnings,
      durationMs: Date.now() - startedAt,
      timestamp: nowIso,
    })
  );
}

main().catch(async (err) => {
  await logUsage("supabase", "plan_b_err:" + String(err?.message || "fatal").slice(0, 95), 500, 0, "request");
  console.error(err);
  process.exit(1);
});
