import crypto from "node:crypto";
import fs from "fs";
import path from "path";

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
  serper: { lifetimeFreeLimit: 2500, safetyCap: 2350, prodUnitCostUsd: 0.001, unitType: "search" },
};

// Lane 1: Direct Startup & Tech ATS Boards (Greenhouse, Ashby, Lever, Workable)
const LANE1_BOARDS = [
  { ats: "greenhouse", slug: "databricks", company: "Databricks" },
  { ats: "greenhouse", slug: "cloudflare", company: "Cloudflare" },
  { ats: "greenhouse", slug: "anthropic", company: "Anthropic" },
  { ats: "greenhouse", slug: "samsara", company: "Samsara" },
  { ats: "greenhouse", slug: "figma", company: "Figma" },
  { ats: "greenhouse", slug: "stripe", company: "Stripe" },
  { ats: "greenhouse", slug: "airbnb", company: "Airbnb" },
  { ats: "greenhouse", slug: "coinbase", company: "Coinbase" },
  { ats: "rippling", slug: "openai", company: "OpenAI" },
  { ats: "ashby", slug: "ramp", company: "Ramp" },
  { ats: "ashby", slug: "notion", company: "Notion" },
  { ats: "ashby", slug: "linear", company: "Linear" },
  { ats: "ashby", slug: "perplexity", company: "Perplexity" },
  { ats: "ashby", slug: "vanta", company: "Vanta" },
  { ats: "lever", slug: "palantir", company: "Palantir" },
  { ats: "lever", slug: "spotify", company: "Spotify" },
  { ats: "lever", slug: "plaid", company: "Plaid" },
  { ats: "workable", slug: "huggingface", company: "Hugging Face" },
];

// Lane 2: Enterprise & Fortune 500 ATS Boards (SmartRecruiters + Workday CXS)
const SMARTRECRUITERS_BOARDS = [
  { slug: "Visa", company: "Visa" },
  { slug: "BoschGroup", company: "Bosch" },
  { slug: "Equifax", company: "Equifax" },
  { slug: "ServiceNow", company: "ServiceNow" },
];

const WORKDAY_BOARDS = [
  { company: "S&P Global", host: "spgi.wd5.myworkdayjobs.com", tenant: "spgi", site: "SPGI_Careers" },
  { company: "Synchrony", host: "synchrony.wd5.myworkdayjobs.com", tenant: "synchronyfinancial", site: "Synchrony_Careers" },
  { company: "Capital One", host: "capitalone.wd12.myworkdayjobs.com", tenant: "capitalone", site: "Capital_One", query: "Data" },
  { company: "NVIDIA", host: "nvidia.wd5.myworkdayjobs.com", tenant: "nvidia", site: "NVIDIAExternalCareerSite", query: "Data" },
  { company: "Salesforce", host: "salesforce.wd12.myworkdayjobs.com", tenant: "salesforce", site: "External_Career_Site", query: "Analytics" },
  { company: "Target", host: "target.wd5.myworkdayjobs.com", tenant: "target", site: "targetcareers", query: "Data" },
];

const BROAD_QUERIES = [
  "Data Analyst",
  "Senior Data Analyst",
  "Business Intelligence Analyst",
  "Analytics Engineer",
  "Data Scientist",
  "Snowflake Data Engineer",
  "Product Manager",
  "Software Engineer",
];

function extractSalaryFromText(text) {
  const s = String(text || "");
  const m = s.match(/\$\s?(\d{2,3}(?:,\d{3})+|\d{2,3}\s?[kK])\s*(?:-|to|–|—)\s*\$?\s?(\d{2,3}(?:,\d{3})+|\d{2,3}\s?[kK])/);
  if (!m) return null;
  const norm = (v) => {
    const clean = v.replace(/[,\s]/g, "").toLowerCase();
    if (clean.endsWith("k")) return `${clean.slice(0, -1)}k`;
    const num = Number(clean);
    return num >= 20000 && num <= 900000 ? `${Math.round(num / 1000)}k` : null;
  };
  const low = norm(m[1]);
  const high = norm(m[2]);
  return low && high ? `${low} - ${high}` : null;
}

function classifySponsorshipFromText(title, desc) {
  const t = `${title || ""} ${desc || ""}`.toLowerCase();
  if (/(?:h-?1b\s+(?:transfer|sponsorship|visa)|visa\s+sponsorship\s+(?:is\s+)?(?:available|provided|offered|supported)|will\s+(?:provide\s+)?sponsor|open\s+to\s+(?:visa\s+)?sponsorship|sponsorship\s+is\s+available|opt\s*\/\s*cpt\s+(?:accepted|eligible|welcome)|ead\s+holders.*eligible)/.test(t)) {
    return { status: "Sponsorship Friendly", code: "SPONSORSHIP_OK" };
  }
  if (/(?:u\.?s\.?\s+citizen(?:s|ship)?\s+(?:only|required)|must\s+be\s+(?:a\s+)?u\.?s\.?\s+citizen|green\s+card\s+(?:only|required)|permanent\s+resident\s+(?:only|required)|(?:active\s+)?(?:secret|top\s+secret|ts\/sci|public\s+trust)\s+(?:security\s+)?clearance|security\s+clearance\s+(?:is\s+)?required|itar\s+restricted|(?:will\s+not|cannot|can\s+not|unable\s+to|does\s+not|do\s+not)\s+(?:provide\s+|offer\s+)?(?:visa\s+)?sponsor|(?:no|without)\s+(?:visa\s+)?sponsorship|not\s+eligible\s+for\s+(?:visa\s+)?sponsorship|sponsorship\s+(?:for\s+work\s+authorization\s+)?(?:is\s+)?(?:not\s+available|unavailable)|authorized\s+to\s+work\s+in\s+the\s+u\.?s\.?\s+without\s+sponsorship)/.test(t)) {
    return { status: "GC / Citizen Required", code: "GC_OR_CITIZEN_REQ" };
  }
  return { status: "Not Specified", code: "NOT_SPECIFIED" };
}

function isStrictUsOrRemote(loc) {
  const s = String(loc || "").trim();
  if (!s) return true;
  if (/\b(philippines|manila|cebu|india|bengaluru|bangalore|hyderabad|gurugram|gurgaon|pune|mumbai|chennai|taiwan|taipei|china|beijing|shanghai|japan|tokyo|korea|seoul|singapore|australia|sydney|melbourne|canada|toronto|vancouver|montreal|ottawa|united kingdom|london|manchester|germany|berlin|munich|france|paris|ireland|dublin|netherlands|amsterdam|poland|warsaw|krakow|spain|madrid|barcelona|brazil|sao paulo|mexico|israel|tel aviv|uae|dubai)\b/i.test(s)) {
    return /\b(united states|usa|u\.s\.|remote\s*[-–]\s*us)\b/i.test(s);
  }
  return true;
}

function decodeEntitiesOnce(str) {
  return str
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCharCode(Number(dec)))
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&apos;|&#39;/gi, "'")
    .replace(/&mdash;|&#8212;/gi, "—")
    .replace(/&ndash;|&#8211;/gi, "–")
    .replace(/&bull;|&#8226;/gi, "•");
}

function cleanText(html) {
  let s = String(html || "");
  for (let i = 0; i < 3; i++) {
    const next = decodeEntitiesOnce(s);
    if (next === s) break;
    s = next;
  }
  return s
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|h[1-6]|tr|section|article|ul|ol)>/gi, "\n")
    .replace(/<li[^>]*>/gi, "\n• ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\u00a0/g, " ")
    .replace(/[ \t]+/g, " ")
    .replace(/\n[ \t]+/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, 12000);
}

function isExpiredOrJunkJob(title, company, description, url) {
  const c = String(company || "").trim().toLowerCase();
  const t = String(title || "").trim().toLowerCase();
  const u = String(url || "").trim().toLowerCase();
  const text = `${t} ${String(description || "").toLowerCase()}`;

  if (!c || c === "jobs" || c === "employer" || c === "job" || c === "builtin") return true;
  if (/^best\s+.+\s+jobs\s+202\d/i.test(t)) return true;
  if (/builtin\.com\/jobs\//i.test(u)) return true;
  if (/availablejobtitleoptions|location-dropdown-new-look-input|x-on:keydown/i.test(text)) return true;
  if (/this vacancy has now expired|job is no longer available|position has been filled|no longer accepting applications|this job has expired|posting has closed/i.test(text)) {
    return true;
  }
  return false;
}

function isUsOrRemoteLocation(locStr) {
  const loc = String(locStr || "").toLowerCase();
  if (!loc) return true;
  const nonUs = [
    "india", "bengaluru", "bangalore", "hyderabad", "pune", "mumbai", "chennai", "gurgaon", "noida",
    "united kingdom", "uk", "london", "manchester", "canada", "toronto", "vancouver", "montreal",
    "germany", "berlin", "munich", "france", "paris", "netherlands", "amsterdam",
    "poland", "warsaw", "singapore", "tokyo", "japan", "sydney", "melbourne", "australia",
    "brazil", "mexico", "ireland", "dublin", "spain", "madrid", "israel", "tel aviv", "seoul", "south korea"
  ];
  return !nonUs.some((kw) => loc.includes(kw));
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
      8000,
      1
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
  const nowUtc = new Date();
  const nowIso = nowUtc.toISOString();
  const candidates = [];
  const warnings = [];
  const laneCounts = { lane1_ats: 0, lane2_enterprise: 0, lane3_open_feeds: 0, lane4_serper: 0 };
  let boardsScanned = 0;

  const location = "United States";
  const slotIndex = Math.floor(nowUtc.getTime() / (10 * 60 * 1000));
  const activeQuery = BROAD_QUERIES[slotIndex % BROAD_QUERIES.length];

  // =========================================================================
  // LANE 1: Direct Startup & Tech ATS Boards (Greenhouse, Ashby, Lever, Workable)
  // =========================================================================
  for (const board of LANE1_BOARDS) {
    try {
      const endpoint =
        board.ats === "greenhouse"
          ? `https://boards-api.greenhouse.io/v1/boards/${board.slug}/jobs?content=true&pay_transparency=true`
          : board.ats === "ashby"
            ? `https://api.ashbyhq.com/posting-api/job-board/${board.slug}?includeCompensation=true`
            : board.ats === "rippling"
            ? `https://ats.rippling.com/api/v2/board/${board.slug}/jobs?page=1&pageSize=200`
            : board.ats === "smartrecruiters"
              ? `https://api.smartrecruiters.com/v1/companies/${board.slug}/postings?limit=100`
              : board.ats === "lever"
              ? `https://api.lever.co/v0/postings/${board.slug}?mode=json`
              : `https://apply.workable.com/api/v1/widget/accounts/${board.slug}?details=true`;

      const res = await fetchWithTimeout(endpoint, {}, 12000);
      if (!res.ok) {
        if (res.status !== 404) warnings.push(`${board.ats}(${board.slug}) HTTP ${res.status}`);
        continue;
      }
      boardsScanned += 1;
      const payload = await res.json();

      if (board.ats === "greenhouse") {
        for (const j of (payload?.jobs || [])) {
          const loc = String(j?.location?.name || location).trim();
          if (!j?.absolute_url || !j?.title || !isUsOrRemoteLocation(loc)) continue;
          if (/^(team\s*[-–—]\s*|.*?\bjobs\s+in\b.*|\bcareers\b|\bopen\s+positions\b|\bsearch\s+jobs\b)/i.test(String(j.title))) continue;
          candidates.push({
            reqId: j?.id ? String(j.id) : null,
            company: board.company,
            title: String(j.title).trim(),
            location: loc,
            url: String(j.absolute_url).trim(),
            salaryRange: null,
            description: cleanText(j.content).slice(0, 12000),
            source: "Greenhouse Direct",
          });
          laneCounts.lane1_ats += 1;
        }
      } else if (board.ats === "ashby") {
        for (const j of (payload?.jobs || [])) {
          const applyUrl = j?.jobUrl || j?.applyUrl;
          const loc = String(j?.location || (j?.isRemote ? "Remote - US" : location)).trim();
          if (!applyUrl || !j?.title || j?.isListed === false || !isUsOrRemoteLocation(loc)) continue;
          if (/^(team\s*[-–—]\s*|.*?\bjobs\s+in\b.*|\bcareers\b|\bopen\s+positions\b|\bsearch\s+jobs\b)/i.test(String(j.title))) continue;
          const compSummary = j?.compensation?.compensationTierSummary || null;
          candidates.push({
            reqId: j?.id ? String(j.id) : null,
            company: board.company,
            title: String(j.title).trim(),
            location: loc,
            url: String(applyUrl).trim(),
            salaryRange: compSummary ? String(compSummary).slice(0, 80) : null,
            description: cleanText(j.descriptionPlain || j.descriptionHtml).slice(0, 12000),
            source: "Ashby Direct",
          });
          laneCounts.lane1_ats += 1;
        }
      } else if (board.ats === "lever") {
        for (const j of (Array.isArray(payload) ? payload : []).slice(0, 500)) {
          const loc = String(j?.categories?.location || location).trim();
          if (!j?.hostedUrl || !j?.text || !isUsOrRemoteLocation(loc)) continue;
          candidates.push({
            reqId: j?.id ? String(j.id) : null,
            company: board.company,
            title: String(j.text).trim(),
            location: loc,
            url: String(j.hostedUrl).trim(),
            salaryRange: null,
            description: cleanText(j.descriptionPlain || j.description).slice(0, 12000),
            source: "Lever Direct",
          });
          laneCounts.lane1_ats += 1;
        }
      } else if (board.ats === "workable") {
        for (const j of (payload?.jobs || [])) {
          const loc = [j?.city, j?.state, j?.country].filter(Boolean).join(", ") || (j?.telecommuting ? "Remote - US" : location);
          if (!j?.url || !j?.title || !isUsOrRemoteLocation(loc)) continue;
          candidates.push({
            reqId: j?.shortcode ? String(j.shortcode) : null,
            company: board.company,
            title: String(j.title).trim(),
            location: loc,
            url: String(j.url).trim(),
            salaryRange: null,
            description: cleanText(j.description).slice(0, 12000),
            source: "Workable Direct",
          });
          laneCounts.lane1_ats += 1;
        }
      }
    } catch (err) {
      warnings.push(`${board.ats}(${board.slug}): ${err?.message || "error"}`);
    }
  }

  // =========================================================================
  // LANE 2: Enterprise & Fortune 500 ATS (SmartRecruiters + Workday CXS)
  // =========================================================================
  for (const sr of SMARTRECRUITERS_BOARDS) {
    try {
      const res = await fetchWithTimeout(
        `https://api.smartrecruiters.com/v1/companies/${sr.slug}/postings?limit=50`,
        {},
        12000
      );
      if (!res.ok) {
        if (res.status !== 404) warnings.push(`smartrecruiters(${sr.slug}) HTTP ${res.status}`);
        continue;
      }
      boardsScanned += 1;
      const data = await res.json();
      for (const j of (data?.content || []).slice(0, 100)) {
        const locObj = j?.location || {};
        const loc = [locObj.city, locObj.region, locObj.country].filter(Boolean).join(", ") || location;
        if (!j?.id || !j?.name || !isUsOrRemoteLocation(loc)) continue;
        let fullDesc = "";
        try {
          const dRes = await fetchWithTimeout(`https://api.smartrecruiters.com/v1/companies/${sr.slug}/postings/${j.id}`, {}, 8000, 1);
          if (dRes.ok) {
            const dJson = await dRes.json();
            const secs = dJson?.jobAd?.sections || {};
            fullDesc = [secs.companyDescription?.text, secs.jobDescription?.text, secs.qualifications?.text, secs.additionalInformation?.text]
              .filter(Boolean)
              .join("\n\n");
          }
        } catch {}
        const jobUrl = `https://jobs.smartrecruiters.com/${sr.slug}/${j.id}`;
        candidates.push({
          reqId: String(j.id),
          company: sr.company,
          title: String(j.name).trim(),
          location: loc,
          url: jobUrl,
          salaryRange: null,
          description: cleanText(fullDesc || `${j.name} at ${sr.company} (${loc})`).slice(0, 12000),
          source: "SmartRecruiters Direct",
        });
        laneCounts.lane2_enterprise += 1;
      }
    } catch (err) {
      warnings.push(`smartrecruiters(${sr.slug}): ${err?.message || "error"}`);
    }
  }

  for (const wd of WORKDAY_BOARDS) {
    await new Promise((r) => setTimeout(r, 1200));
    try {
      const res = await fetchWithTimeout(
        `https://${wd.host}/wday/cxs/${wd.tenant}/${wd.site}/jobs`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify({ appliedFacets: {}, limit: 20, offset: 0, searchText: wd.query }),
        },
        12000
      );
      if (!res.ok) {
        if (res.status !== 404) warnings.push(`workday(${wd.tenant}) HTTP ${res.status}`);
        continue;
      }
      boardsScanned += 1;
      const data = await res.json();
      for (const j of (data?.jobPostings || []).slice(0, 100)) {
        const loc = String(j?.locationsText || location).trim();
        if (!j?.externalPath || !j?.title || !isUsOrRemoteLocation(loc)) continue;
        let wdDesc = "";
        try {
          const dRes = await fetchWithTimeout(`https://${wd.host}/wday/cxs/${wd.tenant}/${wd.site}${j.externalPath}`, {}, 8000, 1);
          if (dRes.ok) {
            const dJson = await dRes.json();
            wdDesc = dJson?.jobPostingInfo?.jobDescription || "";
          }
        } catch {}
        const jobUrl = `https://${wd.host}/en-US/${wd.site}${j.externalPath}`;
        candidates.push({
          reqId: Array.isArray(j?.bulletFields) && j.bulletFields[0] ? String(j.bulletFields[0]) : null,
          company: wd.company,
          title: String(j.title).trim(),
          location: loc,
          url: jobUrl,
          salaryRange: null,
          description: cleanText(wdDesc || `${j.title} - ${wd.company} - ${loc}`).slice(0, 12000),
          source: "Workday CXS",
        });
        laneCounts.lane2_enterprise += 1;
      }
    } catch (err) {
      warnings.push(`workday(${wd.tenant}): ${err?.message || "error"}`);
    }
  }

  // =========================================================================
  // LANE 3: Open Aggregator & Remote Feeds (The Muse + Himalayas — $0, no key)
  // =========================================================================
  try {
    const musePage = (slotIndex % 5) + 1;
    const museRes = await fetchWithTimeout(
      `https://www.themuse.com/api/public/jobs?category=Data%20and%20Analytics&page=${musePage}`,
      {},
      12000
    );
    if (museRes.ok) {
      const museData = await museRes.json();
      for (const j of (museData?.results || []).slice(0, 30)) {
        const loc = Array.isArray(j?.locations) && j.locations[0]?.name ? j.locations[0].name : location;
        const landing = j?.refs?.landing_page;
        if (!landing || !j?.name || !j?.company?.name || !isUsOrRemoteLocation(loc)) continue;
        candidates.push({
          reqId: j?.id ? String(j.id) : null,
          company: String(j.company.name).trim(),
          title: String(j.name).trim(),
          location: loc,
          url: String(landing).trim(),
          salaryRange: null,
          description: cleanText(j.contents).slice(0, 12000),
          source: "The Muse Feed",
        });
        laneCounts.lane3_open_feeds += 1;
      }
    }
  } catch (err) {
    warnings.push(`themuse: ${err?.message || "error"}`);
  }

  try {
    const himRes = await fetchWithTimeout("https://himalayas.app/jobs/api?limit=40", {}, 12000);
    if (himRes.ok) {
      const himData = await himRes.json();
      for (const j of himData?.jobs || []) {
        const restrictions = Array.isArray(j?.locationRestrictions) ? j.locationRestrictions.join(", ") : "";
        const loc = restrictions || "Remote - US";
        const applyUrl = j?.applicationLink || j?.guid;
        if (!applyUrl || !j?.title || !j?.companyName || !isUsOrRemoteLocation(loc)) continue;
        const curCode = String(j?.currency || "USD").toUpperCase();
        const curSym = curCode === "GBP" ? "£" : curCode === "EUR" ? "€" : "$";
        const minS = Number(j?.minSalary || 0);
        const maxS = Number(j?.maxSalary || 0);
        const fmtHim = (v, hourly) =>
          hourly
            ? `${curSym}${Number.isInteger(v) ? v : v.toFixed(2).replace(/\.00$/, "")}/hr`
            : `${curSym}${Math.round(v).toLocaleString("en-US")}`;
        let sal = null;
        if (minS > 0 || maxS > 0) {
          const lo = minS > 0 ? minS : maxS;
          const hi = maxS > 0 ? maxS : minS;
          const hourly = Math.max(lo, hi) <= 350;
          if (lo === hi) {
            sal = fmtHim(lo, hourly);
          } else if (hourly) {
            sal = `${curSym}${Number.isInteger(lo) ? lo : lo.toFixed(2).replace(/\.00$/, "")} - ${fmtHim(hi, true)}`;
          } else {
            sal = `${fmtHim(lo, false)} - ${fmtHim(hi, false)}`;
          }
        }
        candidates.push({
          reqId: null,
          company: String(j.companyName).trim(),
          title: String(j.title).trim(),
          location: loc,
          url: String(applyUrl).trim(),
          salaryRange: sal,
          description: cleanText(j.description || j.excerpt).slice(0, 12000),
          source: "Himalayas Feed",
        });
        laneCounts.lane3_open_feeds += 1;
      }
    }
  } catch (err) {
    warnings.push(`himalayas: ${err?.message || "error"}`);
  }

  // =========================================================================
  // LANE 4: Lifetime-Capped Serper Discovery (Runs every 3h, stops at 2,350/2,500)
  // =========================================================================
  const serperKey = process.env.SERPER_API_KEY;
  const isSerperWindow = nowUtc.getMinutes() < 12 && nowUtc.getUTCHours() % 3 === 0;
  if (serperKey && isSerperWindow) {
    const usedSerper = await getLifetimeUnitsUsed("serper", warnings);
    if (usedSerper < PROVIDER_QUOTAS.serper.safetyCap) {
      try {
        const sRes = await fetchWithTimeout(
          "https://google.serper.dev/search",
          {
            method: "POST",
            headers: { "X-API-KEY": serperKey, "Content-Type": "application/json" },
            body: JSON.stringify({
              q: nowUtc.getUTCHours() % 6 === 0
                ? `"${activeQuery}" "${location}" (site:linkedin.com/jobs/view OR site:indeed.com/viewjob)`
                : `${activeQuery} ${location} (site:boards.greenhouse.io OR site:jobs.lever.co OR site:jobs.ashbyhq.com OR site:myworkdayjobs.com OR site:jobs.smartrecruiters.com OR site:icims.com)`,
              num: 10,
              gl: "us",
            }),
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
              const parsed = new URL(u);
              const parts = parsed.pathname.split("/").filter(Boolean);
              const slug = parts[0] || parsed.hostname.split(".")[0] || "Employer";
              comp = slug.charAt(0).toUpperCase() + slug.slice(1);
            } catch {}
            candidates.push({
              reqId: null,
              company: comp,
              title: String(entry?.title || activeQuery).trim(),
              location,
              url: u,
              salaryRange: null,
              description: cleanText(entry?.snippet).slice(0, 12000),
              source: "Serper ATS Discovery",
            });
            laneCounts.lane4_serper += 1;
          }
        } else {
          warnings.push(`serper HTTP ${sRes.status}`);
        }
      } catch (err) {
        warnings.push(`serper: ${err?.message || "error"}`);
      }
    } else {
      warnings.push(`serper lifetime safety cap reached (${usedSerper}/${PROVIDER_QUOTAS.serper.lifetimeFreeLimit})`);
    }
  }

  // =========================================================================
  // Deduplicate & Upsert with on_conflict=url (Zero 23505 Error Noise)
  // =========================================================================
  const uniqueByUrl = new Map();
  for (const c of candidates) {
    if (c.url && c.title && !isExpiredOrJunkJob(c.title, c.company, c.description, c.url) && !uniqueByUrl.has(c.url)) {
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
      }
    } catch (err) {
      warnings.push(`dedup: ${err?.message || "error"}`);
    }
  }

  const toInsert = uniqueList
    .filter((c) => !existingUrls.has(c.url))
    .slice(0, 2500)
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
        salary_range: c.salaryRange || extractSalaryFromText(c.description),
        sponsorship_status: classifySponsorshipFromText(c.title, c.description).status,
        sponsorship_code: classifySponsorshipFromText(c.title, c.description).code,
        posted_label: "Live 10m Sync",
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
        slug:
          `${c.title}-${c.company}`
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, "-")
            .replace(/^-+|-+$/g, "")
            .slice(0, 62) + `-${hash8}-${idx}`,
      };
    });

  // Dedupe in-memory by (lower(company), lower(req_id)) to avoid unique-index 409 rollbacks
  const seenReqKeys = new Set();
  const dedupedToInsert = [];
  for (const row of toInsert) {
    const comp = String(row.company || "").trim().toLowerCase();
    const req = String(row.req_id || "").trim().toLowerCase();
    const key = req ? `${comp}::${req}` : "";
    if (key && seenReqKeys.has(key)) continue;
    if (key) seenReqKeys.add(key);
    dedupedToInsert.push(row);
  }

  let insertedCount = 0;
  const CHUNK_SIZE = 50;
  for (let i = 0; i < dedupedToInsert.length; i += CHUNK_SIZE) {
    const chunk = dedupedToInsert.slice(i, i + CHUNK_SIZE);
    try {
      const insRes = await fetchWithTimeout(
        `${sbUrl}/rest/v1/verified_jobs`,
        {
          method: "POST",
          headers: { ...restHeaders, Prefer: "resolution=ignore-duplicates,return=minimal" },
          body: JSON.stringify(chunk),
        },
        15000
      );
      if (insRes.ok) {
        insertedCount += chunk.length;
      } else if (insRes.status === 409) {
        // Fallback row-by-row so one duplicate req_id never drops the rest of the batch
        for (const row of chunk) {
          const singleRes = await fetchWithTimeout(
            `${sbUrl}/rest/v1/verified_jobs`,
            {
              method: "POST",
              headers: { ...restHeaders, Prefer: "resolution=ignore-duplicates,return=minimal" },
              body: JSON.stringify([row]),
            },
            8000
          ).catch(() => null);
          if (singleRes?.ok) insertedCount += 1;
        }
      } else {
        const errText = await insRes.text().catch(() => "");
        warnings.push(`verified_jobs insert HTTP ${insRes.status}: ${errText.slice(0, 120)}`);
      }
    } catch (err) {
      warnings.push(`verified_jobs insert: ${err?.message || "error"}`);
    }
  }

  // Daily DB hygiene (03:00–03:11 UTC): prune expired roles >45 days old to stay well inside 500 MB free tier
  if (nowUtc.getUTCHours() === 3 && nowUtc.getMinutes() < 12) {
    const cutoff45d = new Date(Date.now() - 45 * 24 * 60 * 60 * 1000).toISOString();
    await fetchWithTimeout(
      `${sbUrl}/rest/v1/verified_jobs?is_active=eq.false&applied=eq.false&last_verified_at=lt.${encodeURIComponent(cutoff45d)}`,
      { method: "DELETE", headers: { ...restHeaders, Prefer: "return=minimal" } },
      10000
    ).catch(() => {});
  }

  // =========================================================================
  // LANE 5: Deadlink & Expired Requisition Validator (Checks ONLY active rows; skips already-expired)
  // =========================================================================
  let deadlinksExpiredCount = 0;
  let activeUrlsChecked = 0;
  try {
    const checkRes = await fetchWithTimeout(
      `${sbUrl}/rest/v1/verified_jobs?select=id,url,failed_checks&is_active=eq.true&order=last_verified_at.asc.nullsfirst&limit=30`,
      { headers: restHeaders },
      10000
    );
    if (checkRes.ok) {
      const activeRows = await checkRes.json();
      for (const row of Array.isArray(activeRows) ? activeRows : []) {
        if (!row?.id || !row?.url) continue;
        activeUrlsChecked += 1;
        let isDead = false;
        let isTransient = false;
        try {
          const probe = await fetchWithTimeout(row.url, { method: "GET", redirect: "follow" }, 8000, 0);
          if (probe.status === 404 || probe.status === 410) {
            isDead = true;
          } else if (probe.ok) {
            const html = (await probe.text().catch(() => "")).slice(0, 24000).toLowerCase();
            if (/this vacancy has now expired|job is no longer available|position has been filled|no longer accepting applications|this job has expired|posting has closed|the job you are looking for is no longer open/i.test(html)) {
              isDead = true;
            }
          } else if (probe.status === 429 || probe.status >= 500) {
            isTransient = true;
          }
        } catch {
          isTransient = true;
        }

        if (isDead) {
          deadlinksExpiredCount += 1;
          await fetchWithTimeout(
            `${sbUrl}/rest/v1/verified_jobs?id=eq.${encodeURIComponent(row.id)}`,
            {
              method: "PATCH",
              headers: { ...restHeaders, Prefer: "return=minimal" },
              body: JSON.stringify({ is_active: false, last_verified_at: nowIso }),
            },
            6000,
            0
          ).catch(() => {});
        } else {
          const nextFails = isTransient ? Number(row.failed_checks || 0) + 1 : 0;
          const autoExpire = nextFails >= 4;
          if (autoExpire) deadlinksExpiredCount += 1;
          await fetchWithTimeout(
            `${sbUrl}/rest/v1/verified_jobs?id=eq.${encodeURIComponent(row.id)}`,
            {
              method: "PATCH",
              headers: { ...restHeaders, Prefer: "return=minimal" },
              body: JSON.stringify({
                is_active: !autoExpire,
                failed_checks: nextFails,
                last_verified_at: nowIso,
              }),
            },
            6000,
            0
          ).catch(() => {});
        }
      }
    }
  } catch (err) {
    warnings.push(`deadlink_check: ${err?.message || "error"}`);
  }

  // Hydrate up to 15 active rows still stuck with 1-line descriptions (<160 chars)
  try {
    const shortRes = await fetchWithTimeout(
      `${sbUrl}/rest/v1/verified_jobs?select=id,url,description&is_active=eq.true&order=last_verified_at.desc.nullslast&limit=80`,
      { headers: restHeaders },
      10000
    );
    if (shortRes.ok) {
      const rows = await shortRes.json();
      const shortRows = (Array.isArray(rows) ? rows : []).filter((r) => String(r?.description || "").trim().length < 160).slice(0, 15);
      for (const sr of shortRows) {
        try {
          const pRes = await fetchWithTimeout(sr.url, { method: "GET", redirect: "follow" }, 8000, 0);
          if (!pRes.ok) continue;
          const html = await pRes.text();
          const ldMatch = html.match(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/i);
          let extracted = "";
          if (ldMatch) {
            try {
              const parsed = JSON.parse(ldMatch[1]);
              const node = Array.isArray(parsed) ? parsed.find((x) => x?.description) : parsed;
              if (node?.description) extracted = cleanText(node.description);
            } catch {}
          }
          if (extracted.length >= 160) {
            const sal = extractSalaryFromText(extracted);
            const sp = classifySponsorshipFromText("", extracted);
            await fetchWithTimeout(
              `${sbUrl}/rest/v1/verified_jobs?id=eq.${encodeURIComponent(sr.id)}`,
              {
                method: "PATCH",
                headers: { ...restHeaders, Prefer: "return=minimal" },
                body: JSON.stringify({
                  description: extracted.slice(0, 12000),
                  ...(sal ? { salary_range: sal } : {}),
                  sponsorship_status: sp.status,
                  sponsorship_code: sp.code,
                  last_verified_at: nowIso,
                }),
              },
              6000,
              0
            ).catch(() => {});
          }
        } catch {}
      }
    }
  } catch {}

  // Write 10-minute heartbeat telemetry for /admin health monitor
  await logUsage(
    "plan_b_heartbeat",
    JSON.stringify({
      inserted: insertedCount,
      checked: activeUrlsChecked,
      expired: deadlinksExpiredCount,
      lanes: laneCounts,
    }).slice(0, 120),
    200,
    1,
    "sync"
  );

  if (warnings.length > 0) {
    const botSkips = [];
    const realWarns = [];
    for (const part of warnings) {
      if (/\b(403|429)\b/.test(part) && !/\b(5\d\d|timeout|fetch failed|econn|enotfound)\b/i.test(part)) botSkips.push(part);
      else realWarns.push(part);
    }
    if (botSkips.length > 0) {
      await logUsage("supabase", "plan_b_bot_skip:" + botSkips.join(" | ").slice(0, 90), 200, 0, "request");
    }
    if (realWarns.length > 0) {
      await logUsage("supabase", "plan_b_warn:" + realWarns.join(" | ").slice(0, 95), 207, 0, "request");
    }
  }

  console.log(
    JSON.stringify({
      ok: true,
      mode: "4-lane-resilient-sync",
      activeQuery,
      boardsScanned,
      laneCounts,
      uniqueCandidates: uniqueList.length,
      alreadyExisted: existingUrls.size,
      insertedCount,
      activeUrlsChecked,
      deadlinksExpiredCount,
      warnings,
      durationMs: Date.now() - startedAt,
      timestamp: nowIso,
    })
  );
}

main().catch((err) => {
  console.error("Fatal Plan B error:", err);
  process.exit(1);
});
