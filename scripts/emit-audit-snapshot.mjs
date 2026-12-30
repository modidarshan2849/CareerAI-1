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

if (rows.length === 0) {
  console.error("ABORT: 0 active rows returned from Supabase; refusing to overwrite public/audit-snapshot.json");
  process.exit(1);
}

const makeBucket = () => ({
  total: 0,
  exactUrlDuplicates: 0,
  multiLocationGroups: 0,
  missingDescriptionCount: 0,
  stubDescriptionCount: 0,
  missingSalaryCount: 0,
  gcCitizenRequiredCount: 0,
  geoMixedCount: 0,
  stackedCurrencyCount: 0,
  expiredDashboardVsDetailDrift: 0,
  accuracyPct: 100,
});

const byCountry = {};
const byCountryMetrics = {};
const byUrl = new Map();
const byUrlCountry = new Map();
const byMultiLoc = new Map();
const byMultiLocCountry = new Map();

let missingDesc = 0;
let stubDesc = 0;
let missingSalary = 0;
let gcCitizenRequired = 0;
let geoMixed = 0;
let stackedCurrency = 0;

for (const r of rows) {
  const cc = String(r.country_code || "NULL").toUpperCase();
  byCountry[cc] = (byCountry[cc] || 0) + 1;
  if (!byCountryMetrics[cc]) byCountryMetrics[cc] = makeBucket();
  const bm = byCountryMetrics[cc];
  bm.total += 1;

  if (r.url) {
    const u = r.url.trim().toLowerCase();
    byUrl.set(u, (byUrl.get(u) || 0) + 1);
    const uc = `${cc}|${u}`;
    byUrlCountry.set(uc, (byUrlCountry.get(uc) || 0) + 1);
  }
  const mk = `${String(r.company || "").toLowerCase().trim()}|${normTitle(r.title)}|${cc}`;
  byMultiLoc.set(mk, (byMultiLoc.get(mk) || 0) + 1);
  if (!byMultiLocCountry.has(cc)) byMultiLocCountry.set(cc, new Map());
  const cm = byMultiLocCountry.get(cc);
  cm.set(mk, (cm.get(mk) || 0) + 1);

  const desc = String(r.description || "").trim();
  if (!desc || desc.length < 20) { missingDesc += 1; bm.missingDescriptionCount += 1; }
  if (desc.length < 150) { stubDesc += 1; bm.stubDescriptionCount += 1; }

  const sal = String(r.salary_range || "").trim();
  if (!sal || /not disclosed|not listed/i.test(sal)) { missingSalary += 1; bm.missingSalaryCount += 1; }
  if (/(?:£{2,}|€{2,}|\${2,})/.test(sal)) { stackedCurrency += 1; bm.stackedCurrencyCount += 1; }

  if (/gc\s*\/\s*citizen|citizen required|itar/i.test(String(r.sponsorship_status || ""))) {
    gcCitizenRequired += 1;
    bm.gcCitizenRequiredCount += 1;
  }

  const loc = String(r.location || "");
  if (cc === "US" && /\b(frankfurt|vancouver|canada|dublin|berlin|london|uk)\b/i.test(loc)) { geoMixed += 1; bm.geoMixedCount += 1; }
  if (cc === "GB" && /\b(lisbon|riga|portugal|latvia|ottawa|united states|australia|new south wales)\b/i.test(loc)) { geoMixed += 1; bm.geoMixedCount += 1; }
}

const exactUrlDuplicates = [...byUrl.values()].filter((c) => c > 1).reduce((s, c) => s + (c - 1), 0);
const multiLocationGroups = [...byMultiLoc.values()].filter((c) => c > 1).length;

for (const [uc, c] of byUrlCountry.entries()) {
  if (c > 1) {
    const cc = uc.split("|")[0];
    if (byCountryMetrics[cc]) byCountryMetrics[cc].exactUrlDuplicates += c - 1;
  }
}
for (const [cc, m] of byMultiLocCountry.entries()) {
  if (byCountryMetrics[cc]) {
    byCountryMetrics[cc].multiLocationGroups = [...m.values()].filter((c) => c > 1).length;
  }
}

// Live-slice expired/sync drift check per country
let expiredDrift = 0;
for (const c of ["US", "GB"]) {
  const res = await fetch(`${SITE_URL}/api/jobs/verified?country=${c}&limit=100`, { signal: AbortSignal.timeout(20000) });
  if (res.ok) {
    const d = await res.json();
    const list = Array.isArray(d?.jobs) ? d.jobs : Array.isArray(d) ? d : [];
    const drift = list.filter((j) => j.is_active === false).length;
    expiredDrift += drift;
    if (byCountryMetrics[c]) byCountryMetrics[c].expiredDashboardVsDetailDrift = drift;
  }
}

for (const [cc, bm] of Object.entries(byCountryMetrics)) {
  const inv = (bm.total || 1) * 5;
  const def = bm.missingDescriptionCount + bm.geoMixedCount + bm.stackedCurrencyCount + bm.exactUrlDuplicates + bm.expiredDashboardVsDetailDrift;
  bm.accuracyPct = Number((100 * (1 - def / inv)).toFixed(3));
}

const total = rows.length || 1;
const invariantChecks = total * 5;
const defects = missingDesc + geoMixed + stackedCurrency + exactUrlDuplicates + expiredDrift;
const accuracyPct = Number((100 * (1 - defects / invariantChecks)).toFixed(3));

const snapshot = {
  generatedAt: new Date().toISOString(),
  totalActiveJobs: rows.length,
  byCountry,
  byCountryMetrics,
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
console.log("WROTE public/audit-snapshot.json — US:", byCountryMetrics.US?.total || 0, "| GB:", byCountryMetrics.GB?.total || 0, "| Total:", rows.length);
