import fs from "node:fs";

const env = Object.fromEntries(
  fs.readFileSync(".env.local", "utf8")
    .split(/\r?\n/)
    .filter((l) => l && !l.startsWith("#") && l.includes("="))
    .map((l) => {
      const i = l.indexOf("=");
      return [l.slice(0, i).trim(), l.slice(i + 1).trim().replace(/^["']|["']$/g, "")];
    })
);

const base = env.NEXT_PUBLIC_SUPABASE_URL || env.SUPABASE_URL;
const headers = {
  apikey: env.SUPABASE_SERVICE_ROLE_KEY,
  Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
};

const args = process.argv.slice(2);
let targetCompany = null;
let sampleLimit = 10;
let usOnly = false;
let countryCode = null;

for (let i = 0; i < args.length; i++) {
  if (args[i] === "--company" && args[i + 1]) targetCompany = args[++i];
  else if (args[i].startsWith("--company=")) targetCompany = args[i].slice(10);
  else if (args[i] === "--limit" && args[i + 1]) sampleLimit = Number(args[++i]) || 10;
  else if (args[i] === "--us-only") usOnly = true;
  else if (args[i] === "--country" && args[i + 1]) countryCode = args[++i].toUpperCase();
  else if (args[i].startsWith("--country=")) countryCode = args[i].slice(10).toUpperCase();
}

const isUS = (r) => {
  const cc = String(r.country_code || "").toUpperCase();
  if (cc === "US" || cc === "USA") return true;
  if (cc && cc !== "US") return false;
  return /\b(united states|usa|,\s*(?:AL|AK|AZ|AR|CA|CO|CT|DE|FL|GA|HI|ID|IL|IN|IA|KS|KY|LA|ME|MD|MA|MI|MN|MS|MO|MT|NE|NV|NH|NJ|NM|NY|NC|ND|OH|OK|OR|PA|RI|SC|SD|TN|TX|UT|VT|VA|WA|WV|WI|WY)\b)/i.test(
    String(r.location || "")
  );
};

const MONEY_RX =
  /(?:[\$£€]\s?\d[\d,.]*(?:\s*[kK])?|\b(?:USD|GBP|EUR|CAD)\s?\d[\d,.]+|\b\d{2,3}(?:,\d{3})+\s*(?:USD|GBP|EUR|per\s+year|annually|\/yr)|\b\d{2,3}(?:\.\d{1,2})?\s*(?:per\s+hour|\/hr|\/hour|\bhourly\b))/gi;

const NOISE_RX =
  /\b(billion|trillion|million|valuation|funding|raised|surpassed|revenue|arr|gmv|series\s+[a-f]|assets|market\s+cap|401\(k\)|401k|stipend|reimbursement|tuition|learning\s+and\s+development)\b|[\$£€]\s*\d+(?:\.\d+)?\s*[BMbmTt]\b/i;

function cleanText(raw) {
  return String(raw || "")
    .replace(/&nbsp;|&#160;|&#xa0;/gi, " ")
    .replace(/&mdash;|&#8212;/gi, "—")
    .replace(/&ndash;|&#8211;/gi, "–")
    .replace(/&amp;/gi, "&")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function getMoneySnippets(desc) {
  const text = cleanText(desc);
  const snippets = [];
  for (const m of text.matchAll(MONEY_RX)) {
    const idx = m.index ?? 0;
    const end = idx + m[0].length;
    const tight = text.slice(Math.max(0, idx - 25), Math.min(text.length, end + 30));
    if (NOISE_RX.test(tight)) continue;
    const win = text.slice(Math.max(0, idx - 45), Math.min(text.length, end + 65)).trim();
    if (!snippets.some((s) => s.includes(m[0]) && Math.abs(s.length - win.length) < 20)) {
      snippets.push(win);
    }
    if (snippets.length >= 4) break;
  }
  return snippets;
}

function getHost(u) {
  try {
    return new URL(u).hostname;
  } catch {
    return "unknown";
  }
}

const missing = [];
let totalActive = 0;

for (let offset = 0; offset < 30000; offset += 500) {
  const q = `${base}/rest/v1/verified_jobs?is_active=eq.true&select=id,company,title,location,country_code,url,source,salary_range,description&limit=500&offset=${offset}`;
  const batch = await (await fetch(q, { headers })).json();
  if (!Array.isArray(batch) || !batch.length) break;
  totalActive += batch.length;
  for (const r of batch) {
    const sal = String(r.salary_range || "").trim();
    if (!sal || /not\s*disclosed|not\s*listed/i.test(sal)) {
      if (usOnly && !isUS(r)) continue;
      const snippets = getMoneySnippets(r.description);
      missing.push({ ...r, _isUS: isUS(r), _snippets: snippets, _host: getHost(r.url) });
    }
  }
  if (batch.length < 500) break;
}

const byCompany = new Map();
for (const r of missing) {
  const key = String(r.company || "Unknown").trim();
  if (!byCompany.has(key)) {
    byCompany.set(key, { company: key, rows: [], us: 0, nonUs: 0, withPaySignal: 0, hosts: new Map() });
  }
  const g = byCompany.get(key);
  g.rows.push(r);
  if (r._isUS) g.us++;
  else g.nonUs++;
  if (r._snippets.length > 0) g.withPaySignal++;
  g.hosts.set(r._host, (g.hosts.get(r._host) || 0) + 1);
}

const ranked = [...byCompany.values()].sort(
  (a, b) => b.withPaySignal - a.withPaySignal || b.us - a.us || b.rows.length - a.rows.length
);

if (!targetCompany) {
  console.log(`\nActive jobs: ${totalActive} | Missing salary: ${missing.length} | Employers with missing: ${ranked.length}\n`);
  console.table(
    ranked.slice(0, 25).map((g, i) => ({
      "#": i + 1,
      Company: g.company,
      Missing: g.rows.length,
      US: g.us,
      NonUS: g.nonUs,
      PaySignal: g.withPaySignal,
      TopHost: [...g.hosts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || "",
    }))
  );
  targetCompany = ranked[0]?.company || null;
}

if (!targetCompany) {
  console.log("No missing-salary employers found.");
  process.exit(0);
}

const group =
  ranked.find((g) => g.company.toLowerCase() === targetCompany.toLowerCase()) ||
  ranked.find((g) => g.company.toLowerCase().includes(targetCompany.toLowerCase()));

if (!group) {
  console.log(`No missing-salary rows found matching company: "${targetCompany}"`);
  process.exit(0);
}

const withSig = group.rows.filter((r) => r._snippets.length > 0).sort((a, b) => Number(b._isUS) - Number(a._isUS));
const withoutSig = group.rows.filter((r) => r._snippets.length === 0).sort((a, b) => Number(b._isUS) - Number(a._isUS));

const picked = [
  ...withSig.slice(0, withoutSig.length > 0 ? Math.max(sampleLimit - 2, 1) : sampleLimit),
  ...withoutSig.slice(0, Math.max(sampleLimit - Math.min(withSig.length, sampleLimit - 2), 0)),
].slice(0, sampleLimit);

console.log(`\n=== Employer Review: ${group.company} ===`);
console.log({
  missingTotal: group.rows.length,
  us: group.us,
  nonUs: group.nonUs,
  withPaySignalInDesc: group.withPaySignal,
  withoutPaySignalInDesc: group.rows.length - group.withPaySignal,
  hosts: Object.fromEntries(group.hosts),
});

picked.forEach((r, idx) => {
  const cleaned = cleanText(r.description);
  console.log(`\n[${idx + 1}/${picked.length}] ${r.title} | ${r.location} (${r.country_code || "?"})`);
  console.log(`URL: ${r.url} | Source: ${r.source} | DescLen: ${cleaned.length}`);
  if (r._snippets.length) {
    r._snippets.forEach((s, j) => console.log(`  PaySignal ${j + 1}: ...${s}...`));
  } else {
    console.log(`  PaySignal: (none) | Tail: ...${cleaned.slice(-300)}`);
  }
});
