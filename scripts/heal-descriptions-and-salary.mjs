
function decodeEntities(s) {
  return String(s || "")
    .replace(/&mdash;|&#8212;|&#x2014;/gi, "—")
    .replace(/&ndash;|&#8211;|&#x2013;/gi, "–")
    .replace(/&nbsp;|&#160;/gi, " ")
    .replace(/&amp;/gi, "&");
}
import fs from "node:fs";

// Load .env.local if running locally
if (fs.existsSync(".env.local")) {
  for (const line of fs.readFileSync(".env.local", "utf8").split(/\r?\n/)) {
    if (!line || line.startsWith("#") || !line.includes("=")) continue;
    const i = line.indexOf("=");
    const k = line.slice(0, i).trim();
    const v = line.slice(i + 1).trim().replace(/^["']|["']$/g, "");
    if (!process.env[k]) process.env[k] = v;
  }
}

const SUPABASE_URL = (process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "").replace(/\/$/, "");
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
const APPLY = process.argv.includes("--apply");

if (!SUPABASE_URL || !SUPABASE_KEY) {
  console.error("Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY");
  process.exit(1);
}

const headers = {
  apikey: SUPABASE_KEY,
  Authorization: `Bearer ${SUPABASE_KEY}`,
  "Content-Type": "application/json",
  Prefer: "return=minimal",
};

function stripHtml(html) {
  return String(html || "")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&").replace(/&nbsp;/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

// Strict, currency-guarded salary extractors (safe for auto-heal)
const rangeRe = /([$£€])\s?(\d{2,3}(?:,\d{3})+)\s*(?:-|–|—|to)\s*\1?\s?(\d{2,3}(?:,\d{3})+)/i;
const hrWideRe = /\$\s?(\d{2,3}(?:\.\d{1,2})?)\s*(?:(?:-|–|—|to)\s*\$?\s?(\d{2,3}(?:\.\d{1,2})?))?\s*(?:\/\s*(?:hr|hour)|per\s+hour|an\s+hour)/i;
const kRangeRe = /([$£€])\s?(\d{2,3})k\s*(?:-|–|—|to)\s*\1?\s?(\d{2,3})k\b/i;

function extractSafeSalary(desc, cc) {
  const m = desc.match(rangeRe);
  if (m) {
    const [, sym, lo, hi] = m;
    if ((cc === "US" && sym !== "$") || (cc === "GB" && sym !== "£")) return null;
    const loN = Number(lo.replace(/,/g, "")), hiN = Number(hi.replace(/,/g, ""));
    if (loN >= 30000 && hiN >= loN && hiN <= 1000000) return `${sym}${lo} - ${sym}${hi}`;
  }
  const mh = desc.match(hrWideRe);
  if (mh && cc === "US") {
    const lo = Number(mh[1]), hi = mh[2] ? Number(mh[2]) : null;
    if (lo >= 12 && lo <= 250 && (!hi || (hi >= lo && hi <= 300))) {
      return hi ? `$${mh[1]} - $${mh[2]}/hr` : `$${mh[1]}/hr`;
    }
  }
  const mk = desc.match(kRangeRe);
  if (mk) {
    const [, sym, lo, hi] = mk;
    if ((cc === "US" && sym !== "$") || (cc === "GB" && sym !== "£")) return null;
    const loN = Number(lo), hiN = Number(hi);
    if (loN >= 30 && hiN >= loN && hiN <= 1000) return `${sym}${lo}K - ${sym}${hi}K`;
  }
  return null;
}

async function fetchGreenhouseDesc(url) {
  const m = url.match(/greenhouse\.io\/([^/?#]+)\/jobs\/(\d+)/i);
  if (!m) return null;
  const res = await fetch(`https://boards-api.greenhouse.io/v1/boards/${m[1]}/jobs/${m[2]}`);
  if (!res.ok) return null;
  const j = await res.json();
  return stripHtml(j.content);
}

async function fetchLeverDesc(url) {
  const m = url.match(/jobs\.lever\.co\/([^/?#]+)\/([0-9a-f-]{8,})/i);
  if (!m) return null;
  const res = await fetch(`https://api.lever.co/v0/postings/${m[1]}/${m[2]}`);
  if (!res.ok) return null;
  const j = await res.json();
  return stripHtml(j.descriptionPlain || j.description || "");
}

async function fetchWorkdayDesc(url) {
  try {
    const u = new URL(url);
    if (!u.hostname.includes("myworkdayjobs.com")) return null;
    const tenant = u.hostname.split(".")[0];
    const parts = u.pathname.split("/").filter(Boolean);
    const jobIdx = parts.indexOf("job");
    if (jobIdx < 1) return null;
    const site = parts[jobIdx - 1];
    const jobPath = parts.slice(jobIdx).join("/").replace(/\/apply\/.*$/i, "");
    const apiUrl = `${u.origin}/wday/cxs/${tenant}/${site}/${jobPath}`;
    const res = await fetch(apiUrl, { headers: { Accept: "application/json" } });
    if (!res.ok) return null;
    const j = await res.json();
    const raw = j?.jobPostingInfo?.jobDescription || "";
    return stripHtml(raw);
  } catch {
    return null;
  }
}

async function fetchFullDescription(url) {
  if (!url) return null;
  if (/greenhouse\.io\/[^/]+\/jobs\/\d+/i.test(url)) return fetchGreenhouseDesc(url);
  if (/jobs\.lever\.co\/[^/]+\/[0-9a-f-]{8,}/i.test(url)) return fetchLeverDesc(url);
  if (/myworkdayjobs\.com/i.test(url)) return null; // Cloudflare cf-mitigated 429 on plain HTTP
  return null;
}

async function run() {
  const rows = [];
  for (let off = 0; off < 20000; off += 1000) {
    let b = null;
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        const r = await fetch(
          `${SUPABASE_URL}/rest/v1/verified_jobs?select=id,company,country_code,url,description,salary_range&is_active=eq.true&order=id.asc&limit=1000&offset=${off}`,
          { headers }
        );
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        const json = await r.json();
        if (!Array.isArray(json)) throw new Error("Non-array response");
        b = json;
        break;
      } catch (err) {
        if (attempt === 3) throw err;
        await new Promise((res) => setTimeout(res, 500 * attempt));
      }
    }
    if (!b || !b.length) break;
    rows.push(...b);
    if (b.length < 1000) break;
  }

  let descHealed = 0;
  let salaryHealed = 0;
  let patched = 0;
  const workdayMisses = [];

  for (const row of rows) {
    let desc = String(row.description || "").trim();
    const sal = String(row.salary_range || "").trim();
    const cc = String(row.country_code || "").toUpperCase();
    const patch = {};

    // 1. Expand stub descriptions (< 500 chars)
    if (desc.length < 500 && row.url) {
      const fetched = await fetchFullDescription(row.url);
      if (fetched && fetched.length > desc.length + 100) {
        desc = fetched;
        patch.description = fetched;
        descHealed++;
      } else if (/myworkdayjobs\.com/i.test(row.url) && workdayMisses.length < 10) {
        workdayMisses.push({ company: row.company, url: row.url });
      }
    }

    // 2. Recover missing salary from existing or newly expanded description
    if (!sal || /not disclosed|not listed/i.test(sal)) {
      const found = extractSafeSalary(desc, cc);
      if (found) {
        patch.salary_range = found;
        salaryHealed++;
      }
    }

    if (Object.keys(patch).length > 0) {
      if (APPLY) {
        const pr = await fetch(`${SUPABASE_URL}/rest/v1/verified_jobs?id=eq.${encodeURIComponent(row.id)}`, {
          method: "PATCH",
          headers,
          body: JSON.stringify(patch),
        });
        if (pr.ok) patched++;
      } else {
        patched++;
      }
    }
  }

  console.log(JSON.stringify({
    mode: APPLY ? "APPLY" : "DRY_RUN",
    totalActive: rows.length,
    descHealed,
    salaryHealed,
    rowsToPatch: patched,
    workdayCfGatedSkipped: workdayMisses.length,
    workdayMisses,
  }, null, 2));
}

run();
