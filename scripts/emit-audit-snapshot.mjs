import { isAggregatorListing, detectNonUSCountry, inferWorkMode, extractLeverSalary, canonicalAuth, sanitizeTitle } from "../lib/universalJobGuards.mjs";
import fs from "node:fs";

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
const headers = { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}` };

const normTitle = (t) =>
  String(t || "")
    .toLowerCase()
    .replace(/\b(sr\.?|senior|jr\.?|junior|ii|iii|iv|remote|hybrid|on-?site)\b/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

const rows = [];
for (let off = 0; off < 15000; off += 1000) {
  const r = await fetch(
    `${SUPABASE_URL}/rest/v1/verified_jobs?select=id,company,title,location,country_code,description,salary_range,sponsorship_status,url,is_active&is_active=eq.true&order=id.asc&limit=1000&offset=${off}`,
    { headers, signal: AbortSignal.timeout(20000) }
  );
  const b = await r.json();
  if (!Array.isArray(b) || !b.length) break;
  rows.push(...b);
  if (b.length < 1000) break;
}

const byCountry = {};
const byUrl = new Map();
const byMultiLoc = new Map();
let missingDesc = 0;
let stubDesc = 0;
let missingSalary = 0;
let gcCitizenRequired = 0;
let geoMixed = 0;
let stackedCurrency = 0;

for (const r of rows) {
  const cc = String(r.country_code || "NULL").toUpperCase();
  byCountry[cc] = (byCountry[cc] || 0) + 1;

  if (r.url) {
    const u = r.url.trim().toLowerCase();
    byUrl.set(u, (byUrl.get(u) || 0) + 1);
  }
  const mk = `${String(r.company || "").toLowerCase().trim()}|${normTitle(r.title)}|${cc}`;
  byMultiLoc.set(mk, (byMultiLoc.get(mk) || 0) + 1);

  const desc = String(r.description || "").trim();
  if (!desc || desc.length < 20) missingDesc += 1;
  if (desc.length < 150) stubDesc += 1;

  const sal = String(r.salary_range || "").trim();
  if (!sal || /not disclosed|not listed/i.test(sal)) missingSalary += 1;
  if (/(?:£{2,}|€{2,}|\${2,})/.test(sal)) stackedCurrency += 1;

  if (/gc\s*\/\s*citizen|citizen required|itar/i.test(String(r.sponsorship_status || ""))) {
    gcCitizenRequired += 1;
  }

  const loc = String(r.location || "");
  if (cc === "US" && /\b(frankfurt|vancouver|canada|dublin|berlin|london|uk)\b/i.test(loc)) geoMixed += 1;
  if (cc === "GB" && /\b(lisbon|riga|portugal|latvia|ottawa|united states|australia|new south wales)\b/i.test(loc)) geoMixed += 1;
}

const exactUrlDuplicates = [...byUrl.values()].filter((c) => c > 1).reduce((s, c) => s + (c - 1), 0);
const multiLocationGroups = [...byMultiLoc.values()].filter((c) => c > 1).length;

// Live-slice expired/sync drift check
let expiredDrift = 0;
for (const c of ["US", "GB"]) {
  const res = await fetch(`${SITE_URL}/api/jobs/verified?country=${c}&limit=100`, { signal: AbortSignal.timeout(20000) });
  if (res.ok) {
    const d = await res.json();
    const list = Array.isArray(d?.jobs) ? d.jobs : Array.isArray(d) ? d : [];
    expiredDrift += list.filter((j) => j.is_active === false).length;
  }
}

const total = rows.length || 1;
const invariantChecks = total * 5; // missingDesc, geoMixed, stackedCurrency, exactUrlDuplicates, expiredDrift
const defects = missingDesc + geoMixed + stackedCurrency + exactUrlDuplicates + expiredDrift;
const accuracyPct = Number((100 * (1 - defects / invariantChecks)).toFixed(3));

const snapshot = {
  generatedAt: new Date().toISOString(),
  totalActiveJobs: rows.length,
  byCountry,
  exactUrlDuplicates,
  multiLocationGroups,
  missingDescriptionCount: missingDesc,
  stubDescriptionCount: stubDesc,
  missingSalaryCount: missingSalary,
  gcCitizenRequiredCount: gcCitizenRequired,
  geoMixedCount: geoMixed,
  stackedCurrencyCount: stackedCurrency,
  expiredDashboardVsDetailDrift: expiredDrift,
  accuracyPct,
  slaTargetPct: 99.9,
  slaMet: accuracyPct >= 99.9 && expiredDrift === 0 && geoMixed === 0,
};

fs.mkdirSync("public", { recursive: true });
fs.writeFileSync("public/audit-snapshot.json", JSON.stringify(snapshot, null, 2));
console.log(JSON.stringify(snapshot, null, 2));
