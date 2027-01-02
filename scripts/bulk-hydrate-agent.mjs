#!/usr/bin/env node
/**
 * CareerAI Bulk ATS Hydration & Citizenship Agent ($0 standalone)
 * - Bulk-hydrates Greenhouse boards (?content=true) to avoid 429 rate limits
 * - Only closes postings on confirmed HTTP 404/410 (or empty Lever QA fixtures)
 * - Handles Greenhouse, SmartRecruiters, Lever (US/EU), and Amazon Jobs
 * - Extracts missing salaries and EEO-safe GC/Citizen/Clearance flags
 * - Writes a compact heartbeat row to api_usage_logs for /admin, /admin/architecture & /admin/telemetry
 * - Calls /api/admin/heal-gates ONLY when rows actually changed
 */

import fs from "node:fs";
import path from "node:path";

const args = new Set(process.argv.slice(2));
const DRY_RUN = args.has("--dry-run");
const RECLASSIFY_ALL = args.has("--reclassify");
const NO_HEAL = args.has("--no-heal");
const STATUS_ONLY = args.has("--status");
const FULL_SCAN = args.has("--full-scan");

function loadEnvLocal() {
  const envPath = path.join(process.cwd(), ".env.local");
  if (!fs.existsSync(envPath)) return {};
  return Object.fromEntries(
    fs.readFileSync(envPath, "utf8")
      .split(/\r?\n/)
      .filter((l) => l && !l.startsWith("#") && l.includes("="))
      .map((l) => {
        const i = l.indexOf("=");
        return [l.slice(0, i).trim(), l.slice(i + 1).trim().replace(/^["']|["']$/g, "")];
      })
  );
}

const fileEnv = loadEnvLocal();
const SUPABASE_URL = (process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || fileEnv.SUPABASE_URL || fileEnv.NEXT_PUBLIC_SUPABASE_URL || "").replace(/\/$/, "");
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || fileEnv.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || fileEnv.NEXT_PUBLIC_SUPABASE_ANON_KEY || "";
const SITE_URL = (process.env.SITE_URL || process.env.NEXT_PUBLIC_SITE_URL || fileEnv.NEXT_PUBLIC_SITE_URL || "https://careerai.careerai-intel.workers.dev").replace(/\/$/, "");
const RUN_SOURCE = process.env.GITHUB_ACTIONS === "true" ? "github_actions" : "local_cli";

if (!SUPABASE_URL || !SUPABASE_KEY) {
  console.error("FATAL: Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY (set env vars or .env.local).");
  process.exit(1);
}

const dbHeaders = {
  apikey: SUPABASE_KEY,
  Authorization: `Bearer ${SUPABASE_KEY}`,
  "Content-Type": "application/json",
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const EEO_RX = /(?:without\s+regard\s+to|regardless\s+of)\s+[^.\n]{0,240}|(?:no|not|without)\s+(?:a\s+)?(?:u\.?s\.?\s*)?(?:security\s+)?clearance(?:\s+is)?\s+required|security\s+clearance\s+is\s+not\s+required|does\s+not\s+require\s+(?:a\s+)?(?:u\.?s\.?\s*)?(?:security\s+)?clearance/gi;
const CITIZEN_RX = /\b(u\.?s\.?\s*citizen(?:s|ship)?\s*(?:is\s+|are\s+)?(?:only|required|mandatory)|united\s+states\s+citizen(?:s|ship)?\s*(?:is\s+|are\s+)?(?:only|required|mandatory)|must\s+be\s+(?:a\s+)?(?:u\.?s\.?|united\s+states)\s*citizen|must\s+(?:possess|hold|have)\s+(?:u\.?s\.?|united\s+states)\s*citizenship|only\s+(?:u\.?s\.?|united\s+states)\s*citizens|u\.?s\.?\s*person(?:s)?\s+(?:only|required|as\s+defined\s+by\s+(?:itar|ear|22\s*cfr))|green\s*card\s*(?:only|required|holder)|(?:lawful\s+)?permanent\s+resident(?:s)?\s*(?:is\s+)?(?:only|required)|(?:no|without|not\s+able\s+to|unable\s+to|cannot|can\s*not|will\s+not|does\s+not|do\s+not)\s+(?:offer\s+|provide\s+)?(?:current\s+or\s+future\s+)?(?:visa\s+|work\s+|h[- ]?1b\s+)?sponsor(?:ship)?|not\s+eligible\s+for\s+(?:visa\s+|work\s+)?sponsorship|without\s+(?:current\s+or\s+future\s+)?(?:visa\s+)?sponsorship|(?:active|current|must\s+obtain|ability\s+to\s+obtain|eligible\s+for|possession\s+of)\s+(?:a\s+|an\s+)?(?:u\.?s\.?\s*)?(?:security\s+clearance|public\s+trust|ts\/sci|top\s+secret|secret\s+clearance|secret\b(?!\s*(?:manager|management|key|vault|rotation)))|security\s+clearance\s*(?:is\s+)?(?:required|active|mandatory)|clearance\s+required|public\s+trust\s*(?:clearance|suitability|background)?|ts\/sci|secret\s+clearance|top\s+secret\s*(?:clearance|sci)?|itar\s+(?:restricted|compliance|compliant|controlled|regulations|export)|export\s+control(?:led|s)?\s+under\s+(?:itar|ear)|air\s+force\s+civilian|\bafb\b|visa\s+sponsorship\s+is\s+not\s+available)\b/i;

const LEVER_QA_TITLE_RX = /bug[_\s-]*bash|^test$|^rf_test|^bo\s*prim/i;

const CUSTOM_GH_MAP = [
  ["careerpuck.com/job-board/lyft", "lyft"],
  ["block.xyz", "block"],
  ["coinbase.com", "coinbase"],
  ["careers.airbnb.com", "airbnb"],
  ["databricks.com", "databricks"],
  ["samsara.com", "samsara"],
  ["mongodb.com", "mongodb"],
  ["okta.com", "okta"],
  ["brex.com", "brex"],
  ["rubrik.com", "rubrik"],
  ["stripe.com", "stripe"],
  ["figma.com", "figma"],
  ["snowflake.com", "snowflake"],
  ["sofi.com", "sofi"],
  ["upstart.com", "upstart"],
  ["datadoghq.com", "datadog"],
  ["chime.com", "chime"],
  ["asana.com", "asana"],
  ["airtable.com", "airtable"],
  ["anthropic.com", "anthropic"],
  ["robinhood.com", "robinhood"],
  ["instacart.com", "instacart"],
  ["doordash.com", "doordash"],
  ["pinterest.com", "pinterest"],
  ["discord.com", "discord"],
  ["ramp.com", "ramp"],
  ["rippling.com", "rippling"],
  ["flexport.com", "flexport"],
  ["scale.com", "scaleai"],
  ["fivetran.com", "fivetran"],
  ["coursera.org", "coursera"],
  ["affirm.com", "affirm"],
  ["gusto.com", "gusto"],
  ["plaid.com", "plaid"],
  ["duolingo.com", "duolingo"],
  ["cloudflare.com", "cloudflare"],
  ["elastic.co", "elastic"],
  ["gitlab.com", "gitlab"],
  ["wayfair.com", "wayfair"],
  ["hubspot.com", "hubspot"],
  ["twilio.com", "twilio"],
  ["dropbox.com", "dropbox"],
];

function decodeHtml(raw) {
  let s = String(raw || "");
  for (let p = 0; p < 2; p++) {
    s = s
      .replace(/&lt;/gi, "<")
      .replace(/&gt;/gi, ">")
      .replace(/&quot;/gi, '"')
      .replace(/&#39;|&#x27;|&apos;/gi, "'")
      .replace(/&nbsp;|&#160;|&#xa0;/gi, " ")
      .replace(/&mdash;|&#8212;|&#x2014;/gi, " — ")
      .replace(/&ndash;|&#8211;|&#x2013;/gi, " – ")
      .replace(/&bull;|&#8226;/gi, "• ")
      .replace(/&amp;/gi, "&");
  }
  return s
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<h[1-6][^>]*>([\s\S]*?)<\/h[1-6]>/gi, "\n\n### $1\n")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(?:p|div|li|tr|section|article|ul|ol)>/gi, "\n")
    .replace(/<li[^>]*>/gi, "\n• ")
    .replace(/<[^>]+>/g, " ")
    .replace(/[ \t]+/g, " ")
    .replace(/\n +/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function extractSal(text) {
  const m = String(text || "").match(
    /(?:(USD|CAD|AUD|GBP|EUR)\s*)?([\$£€])\s*(\d{2,3}(?:,\d{3})+|\d{5,7})(?:\.\d{1,2})?\s*(?:[-–—]+|\bto\b)\s*(?:(USD|CAD|AUD|GBP|EUR)\s*)?([\$£€])?\s*(\d{2,3}(?:,\d{3})+|\d{5,7})(?:\.\d{1,2})?/i
  );
  if (!m) return null;
  const lo = parseInt(m[3].replace(/,/g, ""), 10);
  const hi = parseInt(m[6].replace(/,/g, ""), 10);
  if (lo < 25000 || hi < lo || hi > 1500000) return null;
  const sym = m[2] || m[5] || "$";
  return `${sym}${lo.toLocaleString("en-US")} - ${sym}${hi.toLocaleString("en-US")}`;
}

function formatRange(minVal, maxVal, currency) {
  const lo = Math.round(Number(minVal));
  const hi = Math.round(Number(maxVal));
  if (!Number.isFinite(lo) || !Number.isFinite(hi) || lo < 15000 || hi < lo || hi > 2000000) return null;
  const cur = String(currency || "USD").toUpperCase();
  const sym = cur === "GBP" ? "£" : cur === "EUR" ? "€" : "$";
  return `${sym}${lo.toLocaleString("en-US")} - ${sym}${hi.toLocaleString("en-US")}`;
}

function parseGh(url) {
  const u = String(url || "");
  const m = u.match(/(?:job-)?boards(?:\.eu)?\.greenhouse\.io\/([^/?#]+)\/jobs\/(\d+)/i);
  if (m) return { board: m[1].toLowerCase(), id: m[2] };
  const jid = u.match(/[?&]gh_jid=(\d+)/i)?.[1];
  if (!jid) return null;
  const lower = u.toLowerCase();
  const mapped = CUSTOM_GH_MAP.find(([needle]) => lower.includes(needle))?.[1];
  if (mapped) return { board: mapped, id: jid };
  try {
    const root = new URL(u).hostname.toLowerCase().replace(/^(www|careers|jobs)\./, "").split(".")[0];
    if (root && root.length >= 2) return { board: root, id: jid };
  } catch {}
  return null;
}

function isPlaceholder(desc) {
  const s = String(desc || "").trim();
  return !s || s.length < 160 || /visit the direct employer application link/i.test(s) || /^.{0,120}\bopportunity with\b.{0,160}\.$/i.test(s);
}

async function fetchWithBackoff(url, timeoutMs = 15000) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const r = await fetch(url, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(timeoutMs) }).catch(() => null);
    if (!r) return null;
    if (r.status === 429) {
      const retryAfter = Number(r.headers.get("retry-after") || 0);
      await sleep(retryAfter > 0 ? Math.min(20000, retryAfter * 1000) : 4000 * (attempt + 1));
      continue;
    }
    return r;
  }
  return null;
}

async function fetchPlaceholders() {
  const t0 = Date.now();
  const selectCols = "id,title,company,source,url,country_code,salary_range,sponsorship_status,description";
  if (!FULL_SCAN) {
    const fastRows = [];
    let scanComplete = true;
    const filter = "or=(description.is.null,description.eq.)";
    for (let off = 0; off < 10000; off += 500) {
      const r = await fetch(
        `${SUPABASE_URL}/rest/v1/verified_jobs?select=${selectCols}&is_active=eq.true&${filter}&order=first_seen_at.desc&limit=500&offset=${off}`,
        { headers: dbHeaders, signal: AbortSignal.timeout(20000) }
      ).catch(() => null);
      if (!r || !r.ok) {
        console.error(`WARN: Indexed placeholder query failed HTTP ${r?.status || 0} at offset=${off}`);
        scanComplete = false;
        break;
      }
      const rows = await r.json().catch(() => null);
      if (!Array.isArray(rows) || rows.length === 0) break;
      fastRows.push(...rows);
      if (rows.length < 500) break;
    }
    if (scanComplete) {
      return { rows: fastRows, complete: true, scanMs: Date.now() - t0 };
    }
  }
  const matchedIds = [];
  let scanComplete = true;
  for (let off = 0; off < 30000; off += 1000) {
    const r = await fetch(
      `${SUPABASE_URL}/rest/v1/verified_jobs?select=id,description&is_active=eq.true&order=id.asc&limit=1000&offset=${off}`,
      { headers: dbHeaders, signal: AbortSignal.timeout(20000) }
    ).catch(() => null);
    if (!r || !r.ok) {
      console.error(`WARN: Fallback scan failed HTTP ${r?.status || 0} at offset=${off}`);
      scanComplete = false;
      break;
    }
    const rows = await r.json().catch(() => null);
    if (!Array.isArray(rows) || rows.length === 0) break;
    for (const row of rows) {
      if (isPlaceholder(row.description)) matchedIds.push(row.id);
    }
    if (rows.length < 1000) break;
  }
  const fullRows = [];
  const uniqueIds = [...new Set(matchedIds)];
  for (let i = 0; i < uniqueIds.length; i += 100) {
    const chunk = uniqueIds.slice(i, i + 100).map(encodeURIComponent).join(",");
    const r = await fetch(
      `${SUPABASE_URL}/rest/v1/verified_jobs?select=${selectCols}&id=in.(${chunk})`,
      { headers: dbHeaders, signal: AbortSignal.timeout(20000) }
    ).catch(() => null);
    if (r && r.ok) {
      const rows = await r.json().catch(() => []);
      if (Array.isArray(rows)) fullRows.push(...rows);
    } else {
      scanComplete = false;
    }
  }
  return { rows: fullRows, complete: scanComplete, scanMs: Date.now() - t0 };
}

async function patchJob(id, patch) {
  if (DRY_RUN) return true;
  const r = await fetch(`${SUPABASE_URL}/rest/v1/verified_jobs?id=eq.${encodeURIComponent(id)}`, {
    method: "PATCH",
    headers: dbHeaders,
    body: JSON.stringify(patch),
    signal: AbortSignal.timeout(15000),
  }).catch(() => null);
  return Boolean(r && r.ok);
}

function parseAshby(url) {
  const m = String(url || "").match(/jobs\.ashbyhq\.com\/([^/?#]+)\/([a-f0-9-]{8,})/i);
  return m ? { board: decodeURIComponent(m[1]), id: m[2] } : null;
}
function extractAshbyComp(j) {
  const comp = j && j.compensation;
  if (!comp || typeof comp !== "object") return null;
  const summary = comp.compensationTierSummary || comp.scrapeableCompensationSalarySummary;
  if (typeof summary === "string" && summary.trim()) {
    return summary.replace(/\$\s*(\d+(?:\.\d+)?)\s*[kK]\b/g, (_, n) => "$" + Math.round(Number(n) * 1000).toLocaleString("en-US")).replace(/\s*[•·]\s*offers\s+equity/i, "").replace(/\s*[–—]\s*/g, " - ").trim();
  }
  const list = Array.isArray(comp.summaryComponents) ? comp.summaryComponents : [];
  for (const c of list) {
    if (!c || typeof c !== "object") continue;
    const min = Number(c.minValue), max = Number(c.maxValue);
    if (Number.isFinite(min) && Number.isFinite(max) && min >= 20000 && max >= min && max <= 2500000) {
      const cur = String(c.currencyCode || "USD").toUpperCase();
      const sym = cur === "GBP" ? "£" : cur === "EUR" ? "€" : "$";
      return sym + Math.round(min).toLocaleString("en-US") + " - " + sym + Math.round(max).toLocaleString("en-US");
    }
  }
  return null;
}
async function fetchFast(url, ms = 5000, asJson = false) {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), ms);
  try {
    const res = await fetch(url, {
      headers: {
        "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
        Accept: asJson ? "application/json" : "text/html,application/xhtml+xml,*/*;q=0.8",
      },
      redirect: "follow",
      signal: ac.signal,
    });
    if (res.status === 404 || res.status === 410) return { status: res.status, data: null };
    if (!res.ok) return { status: res.status, data: null };
    const data = await Promise.race([
      asJson ? res.json().catch(() => null) : res.text().catch(() => ""),
      new Promise((_, rej) => setTimeout(() => rej(new Error("body_timeout")), ms)),
    ]);
    return { status: res.status, data };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function hydrateWorkdayCxs(url) {
  try {
    const u = new URL(url);
    if (!u.hostname.toLowerCase().includes("myworkdayjobs.com")) return null;
    const tenant = u.hostname.split(".")[0];
    const parts = u.pathname.split("/").filter(Boolean);
    const jobIdx = parts.findIndex((x) => x.toLowerCase() === "job");
    if (!tenant || jobIdx < 1 || jobIdx + 1 >= parts.length) return null;
    const site = parts[jobIdx - 1];
    let slugParts = parts.slice(jobIdx + 1);
    const applyIdx = slugParts.findIndex((x) => x.toLowerCase() === "apply");
    if (applyIdx !== -1) slugParts = slugParts.slice(0, applyIdx);
    const apiUrl = `${u.origin}/wday/cxs/${encodeURIComponent(tenant)}/${encodeURIComponent(site)}/job/${slugParts.join("/")}`;
    const r = await fetchFast(apiUrl, 5000, true);
    if (!r) return null;
    if (r.status === 404 || r.status === 410) return { closed: true };
    const rawDesc = r.data && r.data.jobPostingInfo && r.data.jobPostingInfo.jobDescription;
    if (!rawDesc) return null;
    const desc = decodeHtml(rawDesc);
    return desc.length >= 160 ? { desc, apiSal: null } : null;
  } catch { return null; }
}
async function hydrateGenericJsonLd(url) {
  try {
    const r = await fetchFast(url, 5000, false);
    if (!r) return null;
    if (r.status === 404 || r.status === 410) return { closed: true };
    const html = String(r.data || "");
    if (!html) return null;
    const matches = html.match(/<script[^>]*type=["']application\/ld\+json["'][^>]*>[\s\S]*?<\/script>/gi) || [];
    for (const block of matches) {
      const rawJson = block.replace(/^<script[^>]*>/i, "").replace(/<\/script>$/i, "").trim();
      try {
        const parsed = JSON.parse(rawJson);
        const arr = Array.isArray(parsed) ? parsed : (Array.isArray(parsed["@graph"]) ? parsed["@graph"] : [parsed]);
        for (const node of arr) {
          if (node && String(node["@type"] || "").toLowerCase().includes("jobposting") && node.description) {
            const desc = decodeHtml(node.description);
            if (desc.length >= 160) return { desc, apiSal: null };
          }
        }
      } catch {}
    }
    return null;
  } catch { return null; }
}
async function hydrateRipplingApi(url) {
  try {
    const m = String(url || "").match(/ats\.rippling\.com\/([^/?#]+)\/jobs\/([a-f0-9-]{8,})/i);
    if (!m) return null;
    const r = await fetchFast(`https://api.rippling.com/platform/api/ats/v1/board/${encodeURIComponent(m[1])}/jobs/${encodeURIComponent(m[2])}`, 5000, true);
    if (!r) return null;
    if (r.status === 404 || r.status === 410) return { closed: true };
    const j = r.data;
    const parts = [j && j.description && j.description.company, j && j.description && j.description.role, typeof (j && j.description) === "string" ? j.description : ""].filter(Boolean);
    const desc = decodeHtml(parts.join("\n\n"));
    return desc.length >= 160 ? { desc, apiSal: null } : null;
  } catch { return null; }
}
async function saveHydrated(row, desc, apiSal) {
  const cleanDesc = String(desc || "").replace(/^[ \t]*#{1,6}[ \t]*$/gm, "").replace(/^[ \t]*#{1,6}[ \t]+/gm, "").replace(/\n{3,}/g, "\n\n").trim();
  const patch = { description: cleanDesc.slice(0, 14000), last_verified_at: new Date().toISOString() };
  const missingSal = !row.salary_range || /not disclosed|not listed/i.test(String(row.salary_range));
  const sal = missingSal ? (apiSal || extractSal(desc)) : null;
  if (sal) patch.salary_range = sal;
  const sanitized = `${row.title || ""} ${desc} ${row.source || ""}`.replace(EEO_RX, " ");
  const flagged = /usajobs|federal/i.test(row.source || "") || CITIZEN_RX.test(sanitized);
  if (flagged) patch.sponsorship_status = "GC / Citizen Required";
  const ok = await patchJob(row.id, patch);
  return { ok, salFilled: Boolean(sal), flagged };
}

async function writeHeartbeat(stats) {
  if (DRY_RUN || STATUS_ONLY) return "skipped_dry";
  const compact = JSON.stringify({
    h: stats.hydrated,
    c: stats.closed,
    s: stats.salFilled,
    f: stats.spFlagged,
    r: stats.reclassified,
    k: stats.skipped,
    p: stats.remaining,
    ok: stats.complete,
    ms: stats.durationMs,
  }).slice(0, 120);
  const r = await fetch(`${SUPABASE_URL}/rest/v1/api_usage_logs`, {
    method: "POST",
    headers: dbHeaders,
    body: JSON.stringify({
      provider: "bulk_hydrate_agent",
      endpoint: compact,
      units_used: Math.max(1, stats.hydrated + stats.closed + stats.reclassified),
      unit_type: "bulk_hydrate",
      estimated_prod_usd: 0,
      user_id: RUN_SOURCE,
      status_code: stats.complete ? 200 : 500,
    }),
    signal: AbortSignal.timeout(10000),
  }).catch(() => null);
  return r ? `HTTP ${r.status}` : "ERR";
}

async function run() {
  const started = Date.now();
  const mode = [DRY_RUN ? "DRY_RUN" : "LIVE", STATUS_ONLY ? "STATUS" : "", RECLASSIFY_ALL ? "RECLASSIFY" : ""].filter(Boolean).join("+");
  console.log(`[Bulk-Hydrate-Agent] Start ${new Date().toISOString()} | mode=${mode} | source=${RUN_SOURCE}`);

  const { rows: placeholders, complete, scanMs } = await fetchPlaceholders();
  const byCountry = {};
  const bySource = {};
  for (const r of placeholders) {
    const cc = r.country_code || "NULL";
    const src = r.source || "NULL";
    byCountry[cc] = (byCountry[cc] || 0) + 1;
    bySource[src] = (bySource[src] || 0) + 1;
  }
  console.log(`Found ${placeholders.length} placeholder rows in ${scanMs}ms (completeScan=${complete}) | byCountry=`, byCountry, "| bySource=", bySource);

  if (STATUS_ONLY) {
    for (const r of placeholders.slice(0, 25)) {
      console.log(`  - [${r.country_code || "NULL"} | ${r.source || "NULL"}] ${r.company || "?"} | ${r.title || "?"} -> ${r.url || "NO_URL"}`);
    }
    return;
  }

  let hydrated = 0, closed = 0, salFilled = 0, spFlagged = 0, skipped = 0, reclassified = 0;

  if (placeholders.length > 0) {
    const ghByBoard = new Map();
    const ashbyByBoard = new Map();
    const otherRows = [];
    for (const row of placeholders) {
      const gh = parseGh(row.url);
      const ash = !gh ? parseAshby(row.url) : null;
      if (gh) {
        if (!ghByBoard.has(gh.board)) ghByBoard.set(gh.board, []);
        ghByBoard.get(gh.board).push({ ...row, ghBoard: gh.board, ghId: gh.id });
      } else if (ash) {
        if (!ashbyByBoard.has(ash.board)) ashbyByBoard.set(ash.board, []);
        ashbyByBoard.get(ash.board).push({ ...row, ashBoard: ash.board, ashId: ash.id });
      } else {
        otherRows.push(row);
      }
    }
    for (const [board, items] of ashbyByBoard.entries()) {
      const r = await fetchWithBackoff(`https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(board)}?includeCompensation=true`, 25000);
      if (!r || !r.ok) { otherRows.push(...items); await sleep(150); continue; }
      const payload = await r.json().catch(() => ({}));
      const jobs = Array.isArray(payload.jobs) ? payload.jobs : [];
      for (const item of items) {
        const hit = jobs.find((j) => String(j.id || "") === item.ashId || String(j.jobUrl || "").includes(item.ashId) || String(j.applyUrl || "").includes(item.ashId));
        if (hit) {
          const desc = decodeHtml(hit.descriptionPlain || hit.descriptionHtml || "");
          const apiSal = extractAshbyComp(hit);
          if (desc.length >= 160) {
            const res = await saveHydrated(item, desc, apiSal);
            if (res.ok) { hydrated++; if (res.salFilled) salFilled++; if (res.flagged) spFlagged++; } else skipped++;
          } else { otherRows.push(item); }
        } else { otherRows.push(item); }
      }
    }

    const needSingleGh = [];
    for (const [board, items] of ghByBoard.entries()) {
      const r = await fetchWithBackoff(`https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(board)}/jobs?content=true`, 25000);
      if (!r || !r.ok) {
        needSingleGh.push(...items);
        await sleep(150);
        continue;
      }
      const payload = await r.json().catch(() => ({}));
      const jobMap = new Map((Array.isArray(payload.jobs) ? payload.jobs : []).map((j) => [String(j.id), j]));
      const matched = [];
      for (const item of items) {
        const hit = jobMap.get(item.ghId);
        if (hit && hit.content) {
          const desc = decodeHtml(hit.content);
          if (desc.length >= 160) matched.push({ item, desc });
          else needSingleGh.push(item);
        } else {
          needSingleGh.push(item);
        }
      }
      for (let i = 0; i < matched.length; i += 10) {
        await Promise.all(
          matched.slice(i, i + 10).map(async ({ item, desc }) => {
            const res = await saveHydrated(item, desc, null);
            if (res.ok) {
              hydrated++;
              if (res.salFilled) salFilled++;
              if (res.flagged) spFlagged++;
            } else skipped++;
          })
        );
      }
      console.log(`  GH board ${board}: matched=${matched.length}/${items.length}`);
      await sleep(150);
    }

    for (let i = 0; i < needSingleGh.length; i += 2) {
      await Promise.all(
        needSingleGh.slice(i, i + 2).map(async (item) => {
          const r = await fetchWithBackoff(
            `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(item.ghBoard)}/jobs/${item.ghId}?pay_transparency=true`,
            8000
          );
          if (!r || r.status === 429) { skipped++; return; }
          if (r.status === 404 || r.status === 410) {
            if (await patchJob(item.id, { is_active: false, last_verified_at: new Date().toISOString() })) closed++;
            else skipped++;
            return;
          }
          if (r.ok) {
            const j = await r.json().catch(() => ({}));
            const desc = decodeHtml(j.content || "");
            const pr = Array.isArray(j.pay_input_ranges) ? j.pay_input_ranges.find((p) => p && Number(p.min_cents) > 0 && Number(p.max_cents) >= Number(p.min_cents)) : null;
            let metaSal = null;
            if (Array.isArray(j.metadata)) {
              for (const m of j.metadata) {
                if (!m || !/(pay|salary|compensation)\s*(range|transparency)?/i.test(String(m.name || ""))) continue;
                if (typeof m.value === "string") { metaSal = extractSal(m.value); if (metaSal) break; }
                else if (m.value && typeof m.value === "object" && Number(m.value.min_value) > 0 && Number(m.value.max_value) >= Number(m.value.min_value)) {
                  metaSal = formatRange(m.value.min_value, m.value.max_value, m.value.unit || "USD");
                  if (metaSal) break;
                }
              }
            }
            const apiSal = (pr ? formatRange(Number(pr.min_cents) / 100, Number(pr.max_cents) / 100, pr.currency_type) : null) || metaSal;
            if (desc.length >= 160) {
              const res = await saveHydrated(item, desc, apiSal);
              if (res.ok) {
                hydrated++;
                if (res.salFilled) salFilled++;
                if (res.flagged) spFlagged++;
                return;
              }
            }
          }
          skipped++;
        })
      );
      await sleep(250);
    }

    const skippedSamples = [];
    for (let i = 0; i < otherRows.length; i += 6) {
      if (i > 0 && i % 18 === 0) console.log(`  [otherRows] progress ${i}/${otherRows.length} | hydrated=${hydrated} closed=${closed} skipped=${skipped}`);
      await Promise.all(
        otherRows.slice(i, i + 6).map(async (row) => {
          const u = String(row.url || "");
          if (/linkedin\.com/i.test(u) || !/^https?:\/\//i.test(u)) {
            skipped++;
            skippedSamples.push(`${row.source || "NULL"} | ${u || "NO_URL"}`);
            return;
          }

          const sr = u.match(/(?:jobs|careers)\.smartrecruiters\.com\/([^/?#]+)\/([A-Za-z0-9_-]+)/i);
          if (sr) {
            const r = await fetchWithBackoff(`https://api.smartrecruiters.com/v1/companies/${encodeURIComponent(sr[1])}/postings/${encodeURIComponent(sr[2])}`, 8000);
            if (r?.status === 404 || r?.status === 410) {
              if (await patchJob(row.id, { is_active: false, last_verified_at: new Date().toISOString() })) closed++;
              else skipped++;
              return;
            }
            if (r?.ok) {
              const j = await r.json().catch(() => ({}));
              const secs = j.jobAd?.sections || {};
              const desc = [secs.companyDescription?.text, secs.jobDescription?.text, secs.qualifications?.text, secs.additionalInformation?.text]
                .filter(Boolean)
                .map(decodeHtml)
                .join("\n\n")
                .trim();
              const apiSal = j.compensation?.min && j.compensation?.max ? formatRange(j.compensation.min, j.compensation.max, j.compensation.currency) : null;
              if (desc.length >= 160) {
                const res = await saveHydrated(row, desc, apiSal);
                if (res.ok) { hydrated++; if (res.salFilled) salFilled++; if (res.flagged) spFlagged++; return; }
              }
            }
            skipped++;
            skippedSamples.push(`SR_FAIL | ${u}`);
            return;
          }

          const lv = u.match(/jobs\.(eu\.)?lever\.co\/([^/?#]+)\/([a-f0-9-]{8,})/i);
          if (lv) {
            const host = lv[1] ? "api.eu.lever.co" : "api.lever.co";
            const r = await fetchWithBackoff(`https://${host}/v0/postings/${encodeURIComponent(lv[2])}/${encodeURIComponent(lv[3])}`, 8000);
            if (r?.status === 404 || r?.status === 410) {
              if (await patchJob(row.id, { is_active: false, last_verified_at: new Date().toISOString() })) closed++;
              else skipped++;
              return;
            }
            if (r?.ok) {
              const j = await r.json().catch(() => ({}));
              const listsText = Array.isArray(j.lists)
                ? j.lists.map((l) => `${l?.text ? `### ${l.text}\n` : ""}${decodeHtml(l?.content || "")}`).join("\n\n")
                : "";
              const desc = [decodeHtml(j.descriptionPlain || j.description || ""), listsText, decodeHtml(j.additionalPlain || j.additional || "")]
                .filter(Boolean)
                .join("\n\n")
                .trim();
              const apiSal = j.salaryRange?.min && j.salaryRange?.max ? formatRange(j.salaryRange.min, j.salaryRange.max, j.salaryRange.currency) : null;
              if (desc.length >= 160) {
                const res = await saveHydrated(row, desc, apiSal);
                if (res.ok) { hydrated++; if (res.salFilled) salFilled++; if (res.flagged) spFlagged++; return; }
              }
              // Close obvious Lever QA / empty sandbox fixtures (e.g. "Bug Bash", "TEst", "BO Prim")
              const titleText = String(j.text || row.title || "").trim();
              if ((lv[2].toLowerCase() === "linkedin" && desc.length < 80) || (desc.length < 40 && LEVER_QA_TITLE_RX.test(titleText))) {
                if (await patchJob(row.id, { is_active: false, last_verified_at: new Date().toISOString() })) {
                  closed++;
                  console.log(`  Closed Lever QA fixture: "${titleText}" (${desc.length} chars) -> ${u}`);
                  return;
                }
              }
            }
            skipped++;
            skippedSamples.push(`LEVER_FAIL | ${u}`);
            return;
          }

          const amz = u.match(/amazon\.jobs\/(?:en\/)?jobs\/(\d+)/i);
          if (amz) {
            const r = await fetchWithBackoff(`https://www.amazon.jobs/en/jobs/${amz[1]}.json`, 8000);
            if (r?.status === 404 || r?.status === 410) {
              if (await patchJob(row.id, { is_active: false, last_verified_at: new Date().toISOString() })) closed++;
              else skipped++;
              return;
            }
            if (r?.ok) {
              const j = await r.json().catch(() => ({}));
              const desc = decodeHtml(`${j.description || ""}\n\n### Basic Qualifications\n${j.basic_qualifications || ""}\n\n### Preferred Qualifications\n${j.preferred_qualifications || ""}`);
              if (desc.length >= 160) {
                const res = await saveHydrated(row, desc, null);
                if (res.ok) { hydrated++; if (res.salFilled) salFilled++; if (res.flagged) spFlagged++; return; }
              }
            }
          }

          if (u.includes("myworkdayjobs.com")) {
            const wd = await hydrateWorkdayCxs(u);
            if (wd && wd.closed) {
              if (await patchJob(row.id, { is_active: false, last_verified_at: new Date().toISOString() })) closed++;
              else skipped++;
              return;
            }
            if (wd && wd.desc) {
              const res = await saveHydrated(row, wd.desc, wd.apiSal);
              if (res.ok) { hydrated++; if (res.salFilled) salFilled++; if (res.flagged) spFlagged++; return; }
            }
            skipped++;
            skippedSamples.push(`WD_SKIP | ${u}`);
            return;
          }
          if (/ats\.rippling\.com/i.test(u)) {
            const rip = await hydrateRipplingApi(u);
            if (rip && rip.closed) {
              if (await patchJob(row.id, { is_active: false, last_verified_at: new Date().toISOString() })) closed++;
              else skipped++;
              return;
            }
            if (rip && rip.desc) {
              const res = await saveHydrated(row, rip.desc, rip.apiSal);
              if (res.ok) { hydrated++; if (res.salFilled) salFilled++; if (res.flagged) spFlagged++; return; }
            }
            skipped++;
            skippedSamples.push(`RIP_SKIP | ${u}`);
            return;
          }
          if (/careers\.google\.com|google\.com\/about\/careers|careers\.ibm\.com|careers\.honeywell\.com/i.test(u)) {
            const gen = await hydrateGenericJsonLd(u);
            if (gen && gen.closed) {
              if (await patchJob(row.id, { is_active: false, last_verified_at: new Date().toISOString() })) closed++;
              else skipped++;
              return;
            }
            if (gen && gen.desc) {
              const res = await saveHydrated(row, gen.desc, gen.apiSal);
              if (res.ok) { hydrated++; if (res.salFilled) salFilled++; if (res.flagged) spFlagged++; return; }
            }
          }
          skipped++;
          skippedSamples.push(`UNSUPPORTED | ${row.source || "NULL"} | ${u}`);
        })
      );
      await sleep(150);
    }
    if (skippedSamples.length > 0) {
      console.log(`Skipped sample (${Math.min(10, skippedSamples.length)}/${skippedSamples.length}):`, skippedSamples.slice(0, 10));
    }
  }

  if (RECLASSIFY_ALL) {
    const toFlag = [];
    for (let off = 0; off < 20000; off += 500) {
      const r = await fetch(
        `${SUPABASE_URL}/rest/v1/verified_jobs?select=id,title,company,source,description&is_active=eq.true&or=(sponsorship_status.is.null,sponsorship_status.eq.,sponsorship_status.ilike.*not%20specified*)&order=id.asc&limit=500&offset=${off}`,
        { headers: dbHeaders, signal: AbortSignal.timeout(20000) }
      ).catch(() => null);
      if (!r || !r.ok) break;
      const rows = await r.json().catch(() => []);
      if (!Array.isArray(rows) || rows.length === 0) break;
      for (const row of rows) {
        const sanitized = `${row.title || ""} ${row.company || ""} ${row.description || ""} ${row.source || ""}`.replace(EEO_RX, " ");
        if (/usajobs|federal/i.test(row.source || "") || CITIZEN_RX.test(sanitized)) toFlag.push(row.id);
      }
      if (rows.length < 500) break;
    }
    const uniqueIds = [...new Set(toFlag)];
    if (!DRY_RUN && uniqueIds.length > 0) {
      for (let i = 0; i < uniqueIds.length; i += 100) {
        const chunk = uniqueIds.slice(i, i + 100).map(encodeURIComponent).join(",");
        await fetch(`${SUPABASE_URL}/rest/v1/verified_jobs?id=in.(${chunk})`, {
          method: "PATCH",
          headers: dbHeaders,
          body: JSON.stringify({ sponsorship_status: "GC / Citizen Required" }),
        });
      }
    }
    reclassified = uniqueIds.length;
  }


  // AUTO_HEAL_CONTINUOUS_SWEEP_V1: runs every 4h on GitHub Actions ($0, zero Worker CPU)
  let autoSal = 0;
  let autoGeo = 0;
  let autoSp = 0;
  try {
    const ahFmt = (n) => "$" + Math.round(n).toLocaleString("en-US");
    const ahParseNum = (raw, hasK) => {
      const n = Number(String(raw).replace(/,/g, ""));
      if (!Number.isFinite(n)) return null;
      return hasK ? n * 1000 : n;
    };
    const ahExtractSalary = (text) => {
      if (!text) return null;
      const clean = String(text).replace(/\u00a0/g, " ");
      const re = /\$\s*(\d{2,3}(?:,\d{3})+|\d{2,3}(?:\.\d+)?)\s*([kK])?\s*(?:-|–|—|to)\s*\$?\s*(\d{2,3}(?:,\d{3})+|\d{2,3}(?:\.\d+)?)\s*([kK])?/g;
      for (const m of clean.matchAll(re)) {
        const k1 = Boolean(m[2] || (!m[1].includes(",") && m[4]));
        const k2 = Boolean(m[4] || (!m[3].includes(",") && m[2]));
        const lo = ahParseNum(m[1], k1);
        const hi = ahParseNum(m[3], k2);
        if (lo && hi && lo >= 30000 && hi <= 1000000 && hi >= lo) {
          return hi === lo ? ahFmt(lo) : `${ahFmt(lo)} - ${ahFmt(hi)}`;
        }
      }
      return null;
    };

    // 1. Continuous missing-salary sweep (Ashby ?includeCompensation=true + stored descriptions)
    const missingSalRows = [];
    for (let off = 0; off < 15000; off += 500) {
      const r = await fetch(
        `${SUPABASE_URL}/rest/v1/verified_jobs?select=id,url,description&is_active=eq.true&or=(salary_range.is.null,salary_range.eq.,salary_range.ilike.*Not%20Disclosed*)&order=id.asc&limit=500&offset=${off}`,
        { headers: dbHeaders, signal: AbortSignal.timeout(20000) }
      ).catch(() => null);
      if (!r || !r.ok) break;
      const batch = await r.json().catch(() => []);
      if (!Array.isArray(batch) || batch.length === 0) break;
      missingSalRows.push(...batch);
      if (batch.length < 500) break;
    }
    const ashbySlugs = new Set();
    for (const row of missingSalRows) {
      const m = String(row.url || "").match(/jobs\.ashbyhq\.com\/([^/?#]+)/i);
      if (m) ashbySlugs.add(m[1]);
    }
    const ashbySalMap = new Map();
    for (const slug of ashbySlugs) {
      const ar = await fetch(
        `https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(slug)}?includeCompensation=true`,
        { signal: AbortSignal.timeout(15000) }
      ).catch(() => null);
      if (!ar || !ar.ok) continue;
      const payload = await ar.json().catch(() => null);
      for (const j of payload?.jobs || []) {
        const comp = j?.compensation?.compensationTierSummary || j?.compensationTierSummary || "";
        const sal = ahExtractSalary(comp) || ahExtractSalary(j?.descriptionPlain || j?.descriptionHtml || "");
        if (sal && j?.jobUrl) {
          ashbySalMap.set(String(j.jobUrl).split("?")[0].replace(/\/$/, "").toLowerCase(), sal);
        }
      }
    }
    const salUpdates = [];
    for (const row of missingSalRows) {
      const cleanUrl = String(row.url || "").split("?")[0].replace(/\/$/, "").toLowerCase();
      const sal = ashbySalMap.get(cleanUrl) || ahExtractSalary(row.description);
      if (sal) salUpdates.push({ id: row.id, salary_range: sal });
    }
    if (!DRY_RUN && salUpdates.length > 0) {
      for (let i = 0; i < salUpdates.length; i += 10) {
        const slice = salUpdates.slice(i, i + 10);
        const results = await Promise.allSettled(
          slice.map((u) =>
            fetch(`${SUPABASE_URL}/rest/v1/verified_jobs?id=eq.${encodeURIComponent(u.id)}`, {
              method: "PATCH",
              headers: dbHeaders,
              body: JSON.stringify({ salary_range: u.salary_range }),
              signal: AbortSignal.timeout(15000),
            })
          )
        );
        autoSal += results.filter((x) => x.status === "fulfilled" && x.value?.ok).length;
      }
    } else {
      autoSal = salUpdates.length;
    }

    // 2. Continuous foreign-geo classification sweep (keeps US feed free of null/foreign leaks)
    const ahUsGeo = /\b(united\s+states|usa|u\.s\.|remote\s*-\s*us|remote\s*\(\s*us\s*\)|us\s*-\s*remote|new\s+york|nyc|los\s+angeles|san\s+francisco|chicago|seattle|austin|boston|denver|atlanta|dallas|houston|miami|washington,\s*dc|virginia|california|texas|florida|illinois|massachusetts|colorado|georgia|north\s+carolina|new\s+jersey|maryland|pennsylvania|arizona)\b/i;
    const ahUsState = /[,;]\s*(AL|AK|AZ|AR|CA|CO|CT|DE|FL|GA|HI|ID|IL|IN|IA|KS|KY|LA|ME|MD|MA|MI|MN|MS|MO|MT|NE|NV|NH|NJ|NM|NY|NC|ND|OH|OK|OR|PA|RI|SC|SD|TN|TX|UT|VT|VA|WA|WV|WI|WY|DC)(?:\b|$)/;
    const ahForeignCity = /\b(s[aã]o\s+paulo|rio\s+de\s+janeiro|brazil|brasil|medell[ií]n|antioquia|bogot[aá]|colombia|buenos\s+aires|argentina|santiago|chile|mexico\s+city|cdmx|guadalajara|monterrey|toronto|montreal|ottawa|calgary|canada|dublin|ireland|bengaluru|bangalore|hyderabad|pune|mumbai|chennai|gurgaon|gurugram|noida|new\s+delhi|singapore|tokyo|sydney|melbourne|berlin|munich|paris|amsterdam|zurich|madrid|barcelona|lisbon|warsaw|krakow|stockholm|tel\s+aviv)\b/i;
    const ahForeignIso = /,\s*(?:br|co|mx|ar|cl|pe|ec|uy|pt|es|de|fr|nl|be|ch|at|se|no|dk|fi|pl|cz|ie|it|in|sg|jp|kr|cn|tw|au|nz|il|ae|za|ph|id|vn|th|my|ro|hu|bg|hr|ua|ca)\s*$/;
    const geoGlIds = [];
    for (let off = 0; off < 15000; off += 1000) {
      const r = await fetch(
        `${SUPABASE_URL}/rest/v1/verified_jobs?select=id,location,country,country_code&is_active=eq.true&or=(country.is.null,country_code.is.null,country_code.eq.US)&order=id.asc&limit=1000&offset=${off}`,
        { headers: dbHeaders, signal: AbortSignal.timeout(20000) }
      ).catch(() => null);
      if (!r || !r.ok) break;
      const batch = await r.json().catch(() => []);
      if (!Array.isArray(batch) || batch.length === 0) break;
      for (const row of batch) {
        const loc = String(row.location || "").trim();
        if (
          loc &&
          !ahUsGeo.test(loc) &&
          !ahUsState.test(loc) &&
          (ahForeignCity.test(loc) || ahForeignIso.test(loc)) &&
          (row.country !== "Global / Other" || row.country_code !== "GL")
        ) {
          geoGlIds.push(row.id);
        }
      }
      if (batch.length < 1000) break;
    }
    const uniqueGeoIds = [...new Set(geoGlIds)];
    if (!DRY_RUN && uniqueGeoIds.length > 0) {
      for (let i = 0; i < uniqueGeoIds.length; i += 100) {
        const chunk = uniqueGeoIds.slice(i, i + 100).map(encodeURIComponent).join(",");
        const pr = await fetch(`${SUPABASE_URL}/rest/v1/verified_jobs?id=in.(${chunk})`, {
          method: "PATCH",
          headers: dbHeaders,
          body: JSON.stringify({ country: "Global / Other", country_code: "GL" }),
          signal: AbortSignal.timeout(15000),
        }).catch(() => null);
        if (pr?.ok) autoGeo += uniqueGeoIds.slice(i, i + 100).length;
      }
    } else {
      autoGeo = uniqueGeoIds.length;
    }

    // 3. Continuous employer-aware sponsorship & ITAR sweep (always runs on Not Specified rows)
    const ahItarRx = /\b(air\s+force\s+civilian|u\.?s\.?\s*government\s+(?:space\s+technology\s+)?export\s+regulations|export\s+control(?:led|s)?\s+(?:laws?|regulations?)|8\s*u\.?s\.?c\.?\s*1324b|itar\s+compliant|u\.?s\.?\s*person\s+status)\b/i;
    const ahSponsorRx = /\b(visa\s+sponsorship\s+(?:is\s+)?available|we\s+(?:do\s+)?sponsor\s+(?:h[- ]?1b|work\s+)?visas?|visa\s+sponsorship:\s*we\s+(?:do\s+)?sponsor|will\s+sponsor\s+(?:h[- ]?1b|visas?)|able\s+to\s+sponsor\s+(?:h[- ]?1b|work\s+)?visas?|h[- ]?1b\s+sponsorship\s+(?:is\s+)?available|relocation\s+support\s+and\s+visa\s+sponsorship|sponsorship\s+friendly)\b/i;
    const ahCitIds = [];
    const ahSpIds = [];
    for (let off = 0; off < 20000; off += 500) {
      const r = await fetch(
        `${SUPABASE_URL}/rest/v1/verified_jobs?select=id,title,company,source,description&is_active=eq.true&or=(sponsorship_status.is.null,sponsorship_status.eq.,sponsorship_status.ilike.*not%20specified*)&order=id.asc&limit=500&offset=${off}`,
        { headers: dbHeaders, signal: AbortSignal.timeout(20000) }
      ).catch(() => null);
      if (!r || !r.ok) break;
      const batch = await r.json().catch(() => []);
      if (!Array.isArray(batch) || batch.length === 0) break;
      for (const row of batch) {
        const sanitized = `${row.title || ""} ${row.company || ""} ${row.description || ""} ${row.source || ""}`.replace(EEO_RX, " ");
        if (/usajobs|federal/i.test(row.source || "") || CITIZEN_RX.test(sanitized) || ahItarRx.test(sanitized)) {
          ahCitIds.push(row.id);
        } else if (ahSponsorRx.test(sanitized)) {
          ahSpIds.push(row.id);
        }
      }
      if (batch.length < 500) break;
    }
    const uCit = [...new Set(ahCitIds)];
    const uSp = [...new Set(ahSpIds)];
    if (!DRY_RUN) {
      for (let i = 0; i < uCit.length; i += 100) {
        const chunk = uCit.slice(i, i + 100).map(encodeURIComponent).join(",");
        const pr = await fetch(`${SUPABASE_URL}/rest/v1/verified_jobs?id=in.(${chunk})`, {
          method: "PATCH",
          headers: dbHeaders,
          body: JSON.stringify({ sponsorship_status: "GC / Citizen Required" }),
          signal: AbortSignal.timeout(15000),
        }).catch(() => null);
        if (pr?.ok) autoSp += uCit.slice(i, i + 100).length;
      }
      for (let i = 0; i < uSp.length; i += 100) {
        const chunk = uSp.slice(i, i + 100).map(encodeURIComponent).join(",");
        const pr = await fetch(`${SUPABASE_URL}/rest/v1/verified_jobs?id=in.(${chunk})`, {
          method: "PATCH",
          headers: dbHeaders,
          body: JSON.stringify({ sponsorship_status: "Sponsorship Friendly" }),
          signal: AbortSignal.timeout(15000),
        }).catch(() => null);
        if (pr?.ok) autoSp += uSp.slice(i, i + 100).length;
      }
    } else {
      autoSp = uCit.length + uSp.length;
    }
    console.log(`[Bulk-Hydrate-Agent] Auto-Heal pass | sal=${autoSal} geo=${autoGeo} sp=${autoSp} (cit=${uCit.length} friendly=${uSp.length} dryRun=${DRY_RUN})`);
  } catch (err) {
    console.warn("[Bulk-Hydrate-Agent] Auto-Heal pass error:", String(err?.message || err));
  }

  const changed = hydrated + closed + reclassified + autoSal + autoGeo + autoSp;
  const remaining = Math.max(0, placeholders.length - hydrated - closed);
  let healStatus = "skipped";
  if (!DRY_RUN && !NO_HEAL && changed > 0) {
    const healSecret = (process.env.CRON_SECRET || process.env.ADMIN_SECRET || "").trim();
    const hr = await fetch(`${SITE_URL}/api/admin/heal-gates`, {
      method: "POST",
      headers: healSecret ? { Authorization: `Bearer ${healSecret}`, "x-cloudflare-cron": "1" } : {},
      signal: AbortSignal.timeout(25000),
    }).catch(() => null);
    healStatus = hr ? `HTTP ${hr.status}` : "ERR";
  }

  const durationMs = Date.now() - started;
  const hbStatus = await writeHeartbeat({
    hydrated,
    closed,
    salFilled,
    spFlagged,
    reclassified,
    skipped,
    remaining,
    complete,
    durationMs,
  });

  const sec = (durationMs / 1000).toFixed(1);
  console.log(
    `[Bulk-Hydrate-Agent] DONE in ${sec}s | hydrated=${hydrated} closed=${closed} salFilled=${salFilled} spFlagged=${spFlagged} reclassified=${reclassified} skipped=${skipped} remaining=${remaining} complete=${complete} heal=${healStatus} heartbeat=${hbStatus}`
  );
  if (!complete) {
    process.exitCode = 1;
  }
}

run().catch((err) => {
  console.error("FATAL:", err);
  process.exit(1);
});
