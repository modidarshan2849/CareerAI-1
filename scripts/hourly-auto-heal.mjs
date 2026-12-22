import fs from "node:fs";
import crypto from "node:crypto";

const APPLY = process.argv.includes("--apply");
const SLICE_PCT = Number(process.env.ROTATING_SLICE_PCT || "5");
const RULE_VERSION = "v1.0.0";

const env = Object.fromEntries(
  (fs.existsSync(".env.local") ? fs.readFileSync(".env.local", "utf8") : "")
    .split(/\r?\n/)
    .filter((l) => l && !l.startsWith("#") && l.includes("="))
    .map((l) => {
      const i = l.indexOf("=");
      return [l.slice(0, i).trim(), l.slice(i + 1).trim().replace(/^["']|["']$/g, "")];
    })
);

const SUPABASE_URL = (process.env.SUPABASE_URL || env.SUPABASE_URL || env.NEXT_PUBLIC_SUPABASE_URL || "").replace(/\/$/, "");
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_SERVICE_ROLE_KEY || "";
const SITE_URL = (process.env.SITE_URL || env.NEXT_PUBLIC_SITE_URL || "https://careerai.careerai-intel.workers.dev").replace(/\/$/, "");
const CRON_SECRET = process.env.CRON_SECRET || env.CRON_SECRET || "";

if (!SUPABASE_URL || !SUPABASE_KEY) {
  console.error("Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY");
  process.exit(1);
}

const headers = {
  apikey: SUPABASE_KEY,
  Authorization: `Bearer ${SUPABASE_KEY}`,
  "Content-Type": "application/json",
};

function cleanCurrency(val) {
  if (!val) return "Salary Not Disclosed";
  let s = String(val)
    .replace(/\u00a0/g, " ")
    .replace(/(£|€|\$)\s*(?=\1)/g, "$1")
    .replace(/(?:£{2,}|€{2,}|\${2,})/g, (m) => m[0])
    .replace(/(\d[\d,.kK]*)\s*(?:£+|€+|\$+)$/g, "$1")
    .trim();
  if (/^salary\s+not\s+(disclosed|listed)$/i.test(s)) return "Salary Not Disclosed";
  return s;
}

function detectMismatch(row, salary) {
  const loc = String(row.location || "").toLowerCase();
  const cc = String(row.country_code || "").toUpperCase();
  if (cc === "GB" && /€/.test(salary)) return "eur_in_gb";
  if (cc === "US" && /£/.test(salary) && !/\b(uk|united kingdom|london|britain)\b/.test(loc)) return "gbp_in_us";
  if (cc === "US" && /\b(são paulo|sao paulo|medellín|medellin|lisbon|riga|portugal|latvia|brazil)\b/.test(loc)) return "foreign_geo_in_us";
  if (/^\$?\s*(?:\d{1,3}(?:\.\d{1,2})?|750)\s*$/.test(salary)) return "stub_salary";
  return null;
}

function rowHash(row) {
  return crypto
    .createHash("sha256")
    .update(`${RULE_VERSION}|${row.id}|${row.company || ""}|${row.title || ""}|${row.location || ""}|${row.country_code || ""}|${row.salary_range || ""}|${row.sponsorship_status || ""}`)
    .digest("hex")
    .slice(0, 16);
}

const cutoffIso = new Date(Date.now() - 3 * 3600 * 1000).toISOString();
const staleIso = new Date(Date.now() - 48 * 3600 * 1000).toISOString();

const q = `${SUPABASE_URL}/rest/v1/verified_jobs?select=id,company,title,location,country,country_code,salary_range,sponsorship_status,is_active,last_verified_at,first_seen_at&is_active=eq.true&or=(first_seen_at.gte.${encodeURIComponent(cutoffIso)},last_verified_at.lt.${encodeURIComponent(staleIso)},salary_range.is.null,country_code.is.null,sponsorship_status.is.null)&limit=1500`;
const res = await fetch(q, { headers });
if (!res.ok) throw new Error(`Queue fetch failed: ${res.status}`);
const queue = await res.json();

const rotatingSample = queue.filter((_, idx) => (idx % 100) < SLICE_PCT);
const seenHashes = new Set();
let patched = 0;
let quarantined = 0;

for (const row of queue) {
  const h = rowHash(row);
  if (seenHashes.has(h)) continue;
  seenHashes.add(h);

  const nextSalary = cleanCurrency(row.salary_range);
  const mismatch = detectMismatch(row, nextSalary);
  const patch = {};

  if (nextSalary !== (row.salary_range || "Salary Not Disclosed") && mismatch !== "stub_salary") {
    patch.salary_range = nextSalary;
  }

  const blob = `${row.company || ""} ${row.title || ""} ${row.location || ""}`;
  if (/\b(afb|air force civilian|itar|export control|8 u\.s\.c\. 1324b|visa sponsorship is not available)\b/i.test(blob)) {
    if (row.sponsorship_status !== "GC / Citizen Required") {
      patch.sponsorship_status = "GC / Citizen Required";
    }
  }

  if (mismatch) {
    quarantined += 1;
    continue;
  }

  if (Object.keys(patch).length > 0) {
    patched += 1;
    if (APPLY) {
      await fetch(`${SUPABASE_URL}/rest/v1/verified_jobs?id=eq.${encodeURIComponent(row.id)}`, {
        method: "PATCH",
        headers,
        body: JSON.stringify(patch),
      });
    }
  }
}

console.log(
  JSON.stringify({
    mode: APPLY ? "APPLY" : "DRY_RUN",
    queueSize: queue.length,
    rotatingSliceSample: rotatingSample.length,
    patched,
    quarantined,
  })
);

if (APPLY && patched > 0 && CRON_SECRET) {
  const hr = await fetch(`${SITE_URL}/api/admin/heal-gates`, {
    method: "POST",
    headers: { Authorization: `Bearer ${CRON_SECRET}`, "x-cloudflare-cron": "1" },
  });
  console.log("heal-gates:", hr.status);
}
