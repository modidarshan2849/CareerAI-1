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
const CITIZEN_RX = /\b(u\.?s\.?\s*citizen(?:s|ship)?\s*(?:is\s+|are\s+)?(?:only|required|mandatory)|united\s+states\s+citizen(?:s|ship)?\s*(?:is\s+|are\s+)?(?:only|required|mandatory)|must\s+be\s+(?:a\s+)?(?:u\.?s\.?|united\s+states)\s*citizen|must\s+(?:possess|hold|have)\s+(?:u\.?s\.?|united\s+states)\s*citizenship|only\s+(?:u\.?s\.?|united\s+states)\s*citizens|u\.?s\.?\s*person(?:s)?\s+(?:only|required|as\s+defined\s+by\s+(?:itar|ear|22\s*cfr))|green\s*card\s*(?:only|required|holder)|(?:lawful\s+)?permanent\s+resident(?:s)?\s*(?:is\s+)?(?:only|required)|(?:no|without|not\s+able\s+to|unable\s+to|cannot|can\s*not|will\s+not|does\s+not|do\s+not)\s+(?:offer\s+|provide\s+)?(?:current\s+or\s+future\s+)?(?:visa\s+|work\s+|h[- ]?1b\s+)?sponsor(?:ship)?|not\s+eligible\s+for\s+(?:visa\s+|work\s+)?sponsorship|without\s+(?:current\s+or\s+future\s+)?(?:visa\s+)?sponsorship|(?:active|current|must\s+obtain|ability\s+to\s+obtain|eligible\s+for|possession\s+of)\s+(?:a\s+|an\s+)?(?:u\.?s\.?\s*)?(?:security\s+clearance|public\s+trust|ts\/sci|top\s+secret|secret\s+clearance|secret\b(?!\s*(?:manager|management|key|vault|rotation)))|security\s+clearance\s*(?:is\s+)?(?:required|active|mandatory)|clearance\s+required|public\s+trust\s*(?:clearance|suitability|background)?|ts\/sci|secret\s+clearance|top\s+secret\s*(?:clearance|sci)?|itar\s+(?:restricted|compliance|compliant|controlled|regulations|export)|export\s+control(?:led|s)?\s+under\s+(?:itar|ear)|air\s+force\s+civilian)\b/i;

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
  const found = [];
  const selectCols = "id,title,company,source,url,country_code,salary_range,sponsorship_status,description";
  const orClause = encodeURIComponent("(description.is.null,description.eq.,description.ilike.*Visit the direct employer*,description.ilike.*opportunity with*)");
  let fastFailed = false;

  // Single fast pass; fall straight through to lightweight full scan if PostgREST ilike times out
  for (let off = 0; off < 10000; off += 500) {
    const r = await fetch(
      `${SUPABASE_URL}/rest/v1/verified_jobs?select=${selectCols}&is_active=eq.true&or=${orClause}&order=id.asc&limit=500&offset=${off}`,
      { headers: dbHeaders, signal: AbortSignal.timeout(12000) }
    ).catch(() => null);
    if (!r || !r.ok) {
      const errBody = r ? (await r.text().catch(() => "")).slice(0, 120) : "timeout";
      console.warn(`WARN: Fast placeholder query HTTP ${r?.status || 0} at offset=${off} (${errBody}); switching to id+desc scan.`);
      fastFailed = true;
      break;
    }
    const rows = await r.json().catch(() => null);
    if (!Array.isArray(rows)) {
      fastFailed = true;
      break;
    }
    for (const row of rows) {
      if (isPlaceholder(row.description)) found.push(row);
    }
    if (rows.length < 500) break;
  }

  if (!fastFailed) return { rows: found, complete: true, scanMs: Date.now() - t0 };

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

async function saveHydrated(row, desc, apiSal) {
  const patch = { description: desc.slice(0, 14000), last_verified_at: new Date().toISOString() };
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
    const otherRows = [];
    for (const row of placeholders) {
      const gh = parseGh(row.url);
      if (gh) {
        if (!ghByBoard.has(gh.board)) ghByBoard.set(gh.board, []);
        ghByBoard.get(gh.board).push({ ...row, ghBoard: gh.board, ghId: gh.id });
      } else {
        otherRows.push(row);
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
    for (let i = 0; i < otherRows.length; i += 3) {
      await Promise.all(
        otherRows.slice(i, i + 3).map(async (row) => {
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
        `${SUPABASE_URL}/rest/v1/verified_jobs?select=id,title,source,description&is_active=eq.true&or=(sponsorship_status.is.null,sponsorship_status.eq.,sponsorship_status.ilike.*not%20specified*)&order=id.asc&limit=500&offset=${off}`,
        { headers: dbHeaders, signal: AbortSignal.timeout(20000) }
      ).catch(() => null);
      if (!r || !r.ok) break;
      const rows = await r.json().catch(() => []);
      if (!Array.isArray(rows) || rows.length === 0) break;
      for (const row of rows) {
        const sanitized = `${row.title || ""} ${row.description || ""} ${row.source || ""}`.replace(EEO_RX, " ");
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

  const changed = hydrated + closed + reclassified;
  const remaining = Math.max(0, placeholders.length - hydrated - closed);
  let healStatus = "skipped";
  if (!DRY_RUN && !NO_HEAL && changed > 0) {
    const hr = await fetch(`${SITE_URL}/api/admin/heal-gates`, {
      method: "POST",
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
