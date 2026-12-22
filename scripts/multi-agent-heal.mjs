import fs from "node:fs";

const args = process.argv.slice(2);
const APPLY = args.includes("--apply");
const agentArg = (args.find((a) => a.startsWith("--agent=")) || "--agent=all").split("=")[1];
const AGENTS = agentArg === "all"
  ? ["geo-currency", "auth-clearance", "salary-hygiene", "liveness-dedup", "canary"]
  : agentArg.split(",").map((s) => s.trim()).filter(Boolean);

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


function classifyGeoMismatch(row) {
  const cc = String(row.country_code || "").toUpperCase();
  const loc = String(row.location || "");
  const sal = String(row.salary_range || "");
  const hasUk = /\b(uk|united kingdom|london|britain|cardiff|edinburgh|manchester|birmingham|belfast)\b/i.test(loc);
  const hasUs = /\b(united states|\bus\b|usa|remote\s*-\s*(us|united states)|san francisco|new york|seattle|austin|chicago|boston|california|texas|virginia)\b/i.test(loc);
  const hasEuNonGb = /\b(frankfurt|berlin|munich|dublin|lisbon|riga|paris|amsterdam|madrid|germany|portugal|latvia|france|spain)\b/i.test(loc);
  const hasCa = /\b(canada|vancouver|toronto|ottawa|ontario)\b/i.test(loc);
  const hasAu = /\b(australia|sydney|melbourne|new south wales)\b/i.test(loc);

  if (cc === "GB" && /€/.test(sal)) return { country: "Global / Other", country_code: "GL" };
  if (cc === "US" && /£/.test(sal) && !hasUk) return { country: "Global / Other", country_code: "GL" };

  const regions = [hasUs, hasUk, hasEuNonGb, hasCa, hasAu].filter(Boolean).length;
  if (regions >= 2) return { country: "Global / Other", country_code: "GL" };

  if (cc === "GB" && hasUs && !hasUk) return { country: "United States", country_code: "US" };
  if (cc === "US" && hasUk && !hasUs) return { country: "United Kingdom", country_code: "GB" };
  if ((cc === "US" || cc === "GB" || !cc) && hasEuNonGb && !hasUs && !hasUk) {
    return { country: "Global / Other", country_code: "GL" };
  }
  if ((cc === "US" || cc === "GB" || !cc) && (hasCa || hasAu) && !hasUs && !hasUk) {
    return { country: "Global / Other", country_code: "GL" };
  }
  return null;
}

const normTitle = (t) =>
  String(t || "")
    .toLowerCase()
    .replace(/\b(sr\.?|senior|jr\.?|junior|ii|iii|iv|remote|hybrid|on-?site)\b/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

async function fetchActivePage(select, offset, limit = 1000) {
  const url = `${SUPABASE_URL}/rest/v1/verified_jobs?select=${encodeURIComponent(select)}&is_active=eq.true&order=id.asc&limit=${limit}&offset=${offset}`;
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error(`Supabase fetch failed: ${res.status}`);
  return res.json();
}

async function patchRow(id, body) {
  if (!APPLY) return true;
  const res = await fetch(`${SUPABASE_URL}/rest/v1/verified_jobs?id=eq.${encodeURIComponent(id)}`, {
    method: "PATCH",
    headers,
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15000),
  });
  return res.ok;
}

const verdict = {
  mode: APPLY ? "APPLY" : "DRY_RUN",
  agents: {},
  totalPatched: 0,
  totalQuarantined: 0,
  gateVerdict: "PASS",
};

if (AGENTS.includes("geo-currency")) {
  let scanned = 0, patched = 0, quarantined = 0;
  for (let off = 0; off < 15000; off += 1000) {
    const rows = await fetchActivePage("id,location,country,country_code,salary_range", off);
    if (!rows.length) break;
    scanned += rows.length;
    for (const r of rows) {
      const loc = String(r.location || "");
      const sal = String(r.salary_range || "");
      const cc = String(r.country_code || "").toUpperCase();
      const targetGeo = classifyGeoMismatch(r);
      if (targetGeo) {
        quarantined += 1;
        if (r.country_code !== targetGeo.country_code || r.country !== targetGeo.country) {
          if (await patchRow(r.id, targetGeo)) patched += 1;
        }
      }
    }
    if (rows.length < 1000) break;
  }
  verdict.agents["geo-currency"] = { scanned, patched, quarantined };
  verdict.totalPatched += patched;
  verdict.totalQuarantined += quarantined;
}

if (AGENTS.includes("auth-clearance")) {
  let scanned = 0, patched = 0, friendly = 0;
  const restrictRx = /\b(afb|air force civilian|itar|export control|8 u\.s\.c\. 1324b|u\.?s\.?\s*citizen(?:ship)?\s*(?:only|required)|security clearance|ts\/sci|visa sponsorship is not available)\b/i;
  const friendlyRx = /\b(we\s+(?:do\s+)?sponsor\s+(?:h[- ]?1b|work\s+)?visas?|visa\s+sponsorship\s+(?:is\s+)?available|sponsorship\s+friendly)\b/i;
  for (let off = 0; off < 15000; off += 1000) {
    const rows = await fetchActivePage("id,company,title,description,sponsorship_status", off);
    if (!rows.length) break;
    scanned += rows.length;
    for (const r of rows) {
      const cur = String(r.sponsorship_status || "");
      if (cur && !/not specified/i.test(cur)) continue;
      const blob = `${r.company || ""} ${r.title || ""} ${r.description || ""}`;
      if (restrictRx.test(blob)) {
        if (await patchRow(r.id, { sponsorship_status: "GC / Citizen Required" })) patched += 1;
      } else if (friendlyRx.test(blob)) {
        friendly += 1;
        if (await patchRow(r.id, { sponsorship_status: "Sponsorship Friendly" })) patched += 1;
      }
    }
    if (rows.length < 1000) break;
  }
  verdict.agents["auth-clearance"] = { scanned, patched, friendly };
  verdict.totalPatched += patched;
}

if (AGENTS.includes("salary-hygiene")) {
  let scanned = 0, patched = 0, stubs = 0;
  for (let off = 0; off < 15000; off += 1000) {
    const rows = await fetchActivePage("id,salary_range", off);
    if (!rows.length) break;
    scanned += rows.length;
    for (const r of rows) {
      const raw = String(r.salary_range || "").trim();
      if (!raw) continue;
      const cleaned = raw
        .replace(/(£|€|\$)\s*(?=\1)/g, "$1")
        .replace(/(?:£{2,}|€{2,}|\${2,})/g, (m) => m[0])
        .replace(/(\d[\d,.kK]*)\s*(?:£+|€+|\$+)$/g, "$1")
        .replace(/^(\$[\d,]+)\s*-\s*\1$/, "$1")
        .replace(/^(?:salary\s+not\s+(?:disclosed|listed))$/i, "Salary Not Disclosed")
        .trim();
      if (/^\$?\s*(?:\d{1,3}(?:\.\d{1,2})?|750)\s*$/.test(cleaned)) {
        stubs += 1;
        continue;
      }
      if (cleaned !== raw && await patchRow(r.id, { salary_range: cleaned })) {
        patched += 1;
      }
    }
    if (rows.length < 1000) break;
  }
  verdict.agents["salary-hygiene"] = { scanned, patched, stubs };
  verdict.totalPatched += patched;
  verdict.totalQuarantined += stubs;
}

if (AGENTS.includes("liveness-dedup")) {
  let scanned = 0, nearDuplicates = 0, deadConfirmed = 0;
  const seen = new Map();
  const staleCutoff = Date.now() - 14 * 86400 * 1000;
  const sampleChecks = [];
  for (let off = 0; off < 15000; off += 1000) {
    const rows = await fetchActivePage("id,company,title,country_code,url,last_verified_at", off);
    if (!rows.length) break;
    scanned += rows.length;
    for (const r of rows) {
      const key = `${String(r.company || "").toLowerCase().trim()}|${normTitle(r.title)}|${String(r.country_code || "").toUpperCase()}`;
      if (seen.has(key)) nearDuplicates += 1;
      else seen.set(key, r.id);
      const lv = r.last_verified_at ? new Date(r.last_verified_at).getTime() : 0;
      if (lv && lv < staleCutoff && r.url && sampleChecks.length < 40) {
        sampleChecks.push(r);
      }
    }
    if (rows.length < 1000) break;
  }
  for (const r of sampleChecks) {
    try {
      const head = await fetch(r.url, { method: "HEAD", redirect: "follow", signal: AbortSignal.timeout(8000) });
      if (head.status === 404 || head.status === 410) {
        deadConfirmed += 1;
        await patchRow(r.id, { is_active: false, last_verified_at: new Date().toISOString() });
      }
    } catch {}
  }
  verdict.agents["liveness-dedup"] = { scanned, nearDuplicates, deadConfirmed };
  verdict.totalPatched += deadConfirmed;
}

if (AGENTS.includes("canary")) {
  const violations = [];
  for (const country of ["US", "GB"]) {
    const res = await fetch(`${SITE_URL}/api/jobs/verified?country=${country}&limit=100`, { signal: AbortSignal.timeout(20000) });
    if (!res.ok) {
      violations.push({ country, reason: `http_${res.status}` });
      continue;
    }
    const payload = await res.json();
    const jobs = Array.isArray(payload?.jobs) ? payload.jobs : Array.isArray(payload) ? payload : [];
    for (const j of jobs) {
      const sal = String(j.salary_range || "");
      const loc = String(j.location || "");
      if (/(?:£{2,}|€{2,}|\${2,})/.test(sal)) violations.push({ country, id: j.id, reason: "stacked_currency" });
      if (country === "GB" && /€/.test(sal)) violations.push({ country, id: j.id, reason: "eur_in_gb" });
      if (country === "US" && /£/.test(sal) && !/\b(uk|united kingdom|london)\b/i.test(loc)) violations.push({ country, id: j.id, reason: "gbp_in_us" });
      if (j.is_active === false) violations.push({ country, id: j.id, reason: "inactive_in_shard" });
    }
  }
  verdict.agents["canary"] = { violationsCount: violations.length, sample: violations.slice(0, 10) };
  if (violations.length > 0) verdict.gateVerdict = "FAIL";
}

if (APPLY && verdict.totalPatched > 0 && CRON_SECRET) {
  const hr = await fetch(`${SITE_URL}/api/admin/heal-gates`, {
    method: "POST",
    headers: { Authorization: `Bearer ${CRON_SECRET}`, "x-cloudflare-cron": "1" },
    signal: AbortSignal.timeout(25000),
  }).catch(() => null);
  verdict.healGatesStatus = hr ? hr.status : "ERR";
}

console.log(JSON.stringify(verdict, null, 2));
if (verdict.gateVerdict === "FAIL") process.exitCode = 1;
