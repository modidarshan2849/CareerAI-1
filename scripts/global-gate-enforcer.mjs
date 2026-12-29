import fs from "node:fs";
import {
  extractTextSalary,
  resolveUsStatesGlobal,
  isExpiredByDateGlobal,
  isAggregatorOrNonJobGlobal,
  isGarbageSalaryGlobal,
  isRestrictedWorkAuthGlobal,
  sanitizeJobDescriptionGlobal,
  buildJobDedupKeyGlobal,
  normalizeCanonicalUrlGlobal,
  buildCleanSlugGlobal,
} from "../lib/universalJobGuards.mjs";

const APPLY = process.argv.includes("--apply");
const CONCURRENCY = 20;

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
  "Content-Type": "application/json",
};

const NON_US_UK_DEACTIVATE_RX = /\(m\/f\/d\)|\(w\/m\/d\)|\(m\/w\/d\)/i;
const EXPLICIT_UK_LOC_RX = /\b(united kingdom|\buk\b|london|manchester|bristol|edinburgh|birmingham|glasgow|leeds|cambridge,\s*uk|oxford,\s*uk|england|scotland|wales)\b/i;
const EXPLICIT_US_LOC_RX = /\b(united states|\busa\b|remote\s*[-–—]\s*us|california|new york|texas|virginia|washington|illinois|massachusetts|colorado|florida|georgia|north carolina|pennsylvania|san francisco|seattle|chicago|boston|austin|denver|atlanta|miami)\b/i;
const EXPLICIT_OTHER_FOREIGN_RX = /\b(berlin|munich|hamburg|frankfurt|paris|amsterdam|warsaw|krakow|madrid|barcelona|bengaluru|bangalore|hyderabad|pune|mumbai|gurgaon|noida|toronto|vancouver|montreal|singapore|sydney|melbourne|tokyo|dublin|zurich|tel aviv|mexico city|sao paulo)\b/i;
const DIRTY_DESC_RX = /(?:&#x[0-9a-f]{2,6};|&#\d{2,6};|&(?:rsquo|lsquo|rdquo|ldquo|hellip|reg|trade|copy|middot|nbsp|mdash|ndash|bull|apos|quot|amp|lt|gt);|<\/?(?:p|div|span|ul|ol|li|br|h[1-6]|strong|em|b|i|a)\b[^>]*>|base64,[A-Za-z0-9+/=]{16,}|[\u200B-\u200D\uFEFF\u0000-\u0008\u000B\u000C\u000E-\u001F]|[\$£€]\d[\d,.]*\s*\n\s*[-–—]\s*[\$£€]?\d)/i;

const rows = [];
for (let offset = 0; offset < 30000; offset += 500) {
  const q =
    `${base}/rest/v1/verified_jobs?is_active=eq.true` +
    `&select=id,req_id,slug,title,company,location,state,country_code,is_remote,work_mode,salary_range,sponsorship_code,sponsorship_status,url,source,valid_through,last_date,first_seen_at,last_verified_at,description` +
    `&limit=500&offset=${offset}`;
  const batch = await (await fetch(q, { headers })).json();
  if (!Array.isArray(batch) || !batch.length) break;
  rows.push(...batch);
  if (batch.length < 500) break;
}

const todayUtc = new Date(`${new Date().toISOString().slice(0, 10)}T00:00:00Z`);
const nowIso = new Date().toISOString();

const stats = {
  mode: APPLY ? "APPLY" : "DRY_RUN",
  totalActiveScanned: rows.length,
  deactivatedAggregator: 0,
  deactivatedExpired: 0,
  deactivatedForeignLeak: 0,
  deactivatedDuplicates: 0,
  countryFixedToGB: 0,
  countryFixedToUS: 0,
  salaryRepaired: 0,
  salaryClearedDecoy: 0,
  salaryRecovered: 0,
  citizenFlagAligned: 0,
  reqIdScrubbed: 0,
  descSanitized: 0,
  slugBackfilled: 0,
  usStateUpdated: 0,
  usStateSetToAll: 0,
  usStateMulti: 0,
  gbStateCleared: 0,
  totalPatches: 0,
};

// Pass A: Identify exact URL & (country, company, title, location) duplicates, keeping richest survivor
const dupDeactivateIds = new Set();
function pickSurvivor(group) {
  return [...group].sort((a, b) => {
    const score = (r) => {
      let sc = 0;
      const sal = String(r.salary_range || "").trim();
      if (sal && !/not\s*disclosed|not\s*listed/i.test(sal) && !isGarbageSalaryGlobal(sal, r.title)) sc += 4;
      if (String(r.description || "").length >= 600) sc += 2;
      if (r.slug) sc += 1;
      return sc;
    };
    const diff = score(b) - score(a);
    if (diff !== 0) return diff;
    const tA = Date.parse(a.last_verified_at || a.first_seen_at || 0) || 0;
    const tB = Date.parse(b.last_verified_at || b.first_seen_at || 0) || 0;
    return tB - tA;
  })[0];
}

const byUrl = new Map();
for (const r of rows) {
  const u = normalizeCanonicalUrlGlobal(r.url);
  if (!u) continue;
  if (!byUrl.has(u)) byUrl.set(u, []);
  byUrl.get(u).push(r);
}
for (const g of byUrl.values()) {
  if (g.length < 2) continue;
  const keep = pickSurvivor(g);
  for (const r of g) if (r.id !== keep.id) dupDeactivateIds.add(r.id);
}

const byKey = new Map();
for (const r of rows) {
  if (dupDeactivateIds.has(r.id)) continue;
  const loc = String(r.location || "").trim();
  if (!loc || /^multiple\s+locations$/i.test(loc)) continue;
  const k = buildJobDedupKeyGlobal(r);
  if (!byKey.has(k)) byKey.set(k, []);
  byKey.get(k).push(r);
}
for (const g of byKey.values()) {
  if (g.length < 2) continue;
  const keep = pickSurvivor(g);
  for (const r of g) if (r.id !== keep.id) dupDeactivateIds.add(r.id);
}

// Pass B: Apply all 8 global gates to every active row
const patches = [];
for (const r of rows) {
  if (dupDeactivateIds.has(r.id)) {
    stats.deactivatedDuplicates++;
    patches.push({ id: r.id, patch: { is_active: false, last_verified_at: nowIso } });
    continue;
  }

  const patch = {};
  const title = String(r.title || "");
  const loc = String(r.location || "");
  const rawDesc = String(r.description || "");
  const ccRaw = String(r.country_code || "").trim().toUpperCase();

  // Gate 1: Aggregator / editorial non-job
  if (isAggregatorOrNonJobGlobal(r)) {
    stats.deactivatedAggregator++;
    patches.push({ id: r.id, patch: { is_active: false, last_verified_at: nowIso } });
    continue;
  }

  // Gate 2: Expired by valid_through or last_date (ISO or MM/DD/YYYY)
  if (isExpiredByDateGlobal(r, todayUtc)) {
    stats.deactivatedExpired++;
    patches.push({ id: r.id, patch: { is_active: false, last_verified_at: nowIso } });
    continue;
  }

  // Gate 3: Country accuracy (US vs GB vs non-US/UK leak)
  const hasUs = EXPLICIT_US_LOC_RX.test(loc);
  const hasUk = EXPLICIT_UK_LOC_RX.test(loc);
  const hasOtherForeign = EXPLICIT_OTHER_FOREIGN_RX.test(loc);
  if (
    NON_US_UK_DEACTIVATE_RX.test(title) ||
    NON_US_UK_DEACTIVATE_RX.test(rawDesc.slice(0, 400)) ||
    (ccRaw === "US" && hasOtherForeign && !hasUs && !hasUk)
  ) {
    stats.deactivatedForeignLeak++;
    patches.push({ id: r.id, patch: { is_active: false, last_verified_at: nowIso } });
    continue;
  }

  let effectiveCC = ccRaw === "UK" ? "GB" : ccRaw;
  if (ccRaw === "UK") {
    patch.country_code = "GB";
    stats.countryFixedToGB++;
  } else if (effectiveCC !== "GB" && hasUk && !hasUs) {
    effectiveCC = "GB";
    patch.country_code = "GB";
    stats.countryFixedToGB++;
  } else if (!effectiveCC && hasUs && !hasUk) {
    effectiveCC = "US";
    patch.country_code = "US";
    stats.countryFixedToUS++;
  }

  // Gate 4: Description sanitization (entities, HTML tags, base64, zero-width, broken salary splits)
  let cleanDesc = rawDesc;
  if (rawDesc && DIRTY_DESC_RX.test(rawDesc)) {
    const sanitized = sanitizeJobDescriptionGlobal(rawDesc);
    if (sanitized && sanitized !== rawDesc) {
      cleanDesc = sanitized;
      patch.description = sanitized;
      stats.descSanitized++;
    }
  }

  // Gate 5: Encoded req_id scrub + missing slug backfill (exact buildJobSlug parity)
  if (/^eyJ[A-Za-z0-9+/=_-]{6,}/.test(String(r.req_id || ""))) {
    patch.req_id = null;
    stats.reqIdScrubbed++;
  }
  if (!r.slug) {
    patch.slug = buildCleanSlugGlobal(r);
    stats.slugBackfilled++;
  }

  // Gate 6: Global salary repair / decoy clearing / recovery
  const sal = String(r.salary_range || "").trim();
  const isMissingSal = !sal || /not\s*disclosed|not\s*listed/i.test(sal);
  if (isGarbageSalaryGlobal(sal, title)) {
    const recovered = extractTextSalary(cleanDesc, loc);
    if (recovered && !/^[£€\$]1\b/.test(recovered) && recovered !== sal) {
      patch.salary_range = recovered;
      patch.salary_source = "global_gate_repaired";
      patch.salary_checked_at = nowIso;
      stats.salaryRepaired++;
    } else if (!recovered) {
      patch.salary_range = "Salary Not Disclosed";
      patch.salary_source = "global_gate_cleared_decoy";
      patch.salary_checked_at = nowIso;
      stats.salaryClearedDecoy++;
    }
  } else if (isMissingSal) {
    const recovered = extractTextSalary(cleanDesc, loc);
    if (recovered && !/^[£€\$]1\b/.test(recovered)) {
      patch.salary_range = recovered;
      patch.salary_source = "global_gate_recovered";
      patch.salary_checked_at = nowIso;
      stats.salaryRecovered++;
    }
  }

  // Gate 7: Global citizenship / work authorization alignment
  const curCode = String(r.sponsorship_code || "").toUpperCase();
  if (curCode !== "GC_OR_CITIZEN_REQ" && curCode !== "NO_SPONSORSHIP" && isRestrictedWorkAuthGlobal({ ...r, description: cleanDesc })) {
    patch.sponsorship_code = "GC_OR_CITIZEN_REQ";
    patch.sponsorship_status = effectiveCC === "GB" ? "Requires UK Right to Work / Citizenship" : "GC / Citizen Required";
    stats.citizenFlagAligned++;
  }

  // Gate 8: US multi-state + ALL remote normalization (and clear stale state on GB)
  if (effectiveCC === "US") {
    const { states, isNationwideRemote } = resolveUsStatesGlobal(r);
    const nextState = states.length ? states.join(",") : isNationwideRemote ? "ALL" : null;
    if (nextState && String(r.state || "") !== nextState) {
      patch.state = nextState;
      stats.usStateUpdated++;
      if (nextState === "ALL") stats.usStateSetToAll++;
      if (states.length > 1) stats.usStateMulti++;
    }
  } else if (effectiveCC === "GB" && r.state) {
    patch.state = null;
    stats.gbStateCleared++;
  }

  if (Object.keys(patch).length) patches.push({ id: r.id, patch });
}

stats.totalPatches = patches.length;
console.log(stats);

if (APPLY && patches.length) {
  let ok = 0, fail = 0, idx = 0;
  async function worker() {
    while (idx < patches.length) {
      const item = patches[idx++];
      const res = await fetch(`${base}/rest/v1/verified_jobs?id=eq.${encodeURIComponent(item.id)}`, {
        method: "PATCH",
        headers,
        body: JSON.stringify(item.patch),
      });
      if (res.ok) ok++; else fail++;
    }
  }
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  console.log("Applied global 12k patches:", { ok, fail });
}
