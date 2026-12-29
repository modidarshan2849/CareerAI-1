import fs from "node:fs";
import { extractTextSalary } from "../lib/universalJobGuards.mjs";

const APPLY = process.argv.includes("--apply");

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

const STATE_NAMES = {
  alabama: "AL", alaska: "AK", arizona: "AZ", arkansas: "AR", california: "CA",
  colorado: "CO", connecticut: "CT", delaware: "DE", florida: "FL", georgia: "GA",
  hawaii: "HI", idaho: "ID", illinois: "IL", indiana: "IN", iowa: "IA",
  kansas: "KS", kentucky: "KY", louisiana: "LA", maine: "ME", maryland: "MD",
  massachusetts: "MA", michigan: "MI", minnesota: "MN", mississippi: "MS", missouri: "MO",
  montana: "MT", nebraska: "NE", nevada: "NV", "new hampshire": "NH", "new jersey": "NJ",
  "new mexico": "NM", "new york": "NY", "north carolina": "NC", "north dakota": "ND", ohio: "OH",
  oklahoma: "OK", oregon: "OR", pennsylvania: "PA", "rhode island": "RI", "south carolina": "SC",
  "south dakota": "SD", tennessee: "TN", texas: "TX", utah: "UT", vermont: "VT",
  virginia: "VA", washington: "WA", "west virginia": "WV", wisconsin: "WI", wyoming: "WY",
  "district of columbia": "DC",
};
const VALID_CODES = new Set(Object.values(STATE_NAMES));

const CITY_TO_STATES = [
  [/\b(san francisco|bay area|sf bay|menlo park|palo alto|foster city|sunnyvale|redlands|beverly hills|los angeles|santa clara|mountain view|san jose|san ramon|oakland|el segundo|burbank|hawthorne|commerce|montebello|orange county|san diego|cupertino|irvine|redwood city|san mateo|salinas)\b/i, ["CA"]],
  [/\b(new york city|nyc|manhattan|new york-office|brooklyn|queens|white plains|madhive hq)\b/i, ["NY"]],
  [/\b(seattle|bellevue|redmond|kirkland|woodinville)\b/i, ["WA"]],
  [/\b(austin|dallas|houston|westlake|frisco|plano|san antonio|starbase|bastrop|addison|mcgregor)\b/i, ["TX"]],
  [/\b(chicago|rosemont|deerfield)\b/i, ["IL"]],
  [/\b(boston|marlborough|cambridge|waltham)\b/i, ["MA"]],
  [/\b(denver|englewood|greenwood village|boulder)\b/i, ["CO"]],
  [/\b(atlanta|alpharetta)\b/i, ["GA"]],
  [/\b(philadelphia|pittsburgh|radnor|york|canonsburg|hermitage)\b/i, ["PA"]],
  [/\b(washington,?\s*d\.?c\.?)\b/i, ["DC"]],
  [/\b(dmv)\b/i, ["DC", "MD", "VA"]],
  [/\b(richmond|mclean|arlington|vienna|tysons|alexandria|sterling|hampton|glen allen|quantico|virginia beach|reston|herndon|norfolk|ashburn|newport news)\b/i, ["VA"]],
  [/\b(bethesda|baltimore|annapolis|fort meade|rockville|silver spring)\b/i, ["MD"]],
  [/\b(phoenix|scottsdale)\b/i, ["AZ"]],
  [/\b(miami|fort lauderdale|jacksonville|lake mary|st\.?\s*augustine|tampa|orlando)\b/i, ["FL"]],
  [/\b(charlotte|raleigh|durham)\b/i, ["NC"]],
  [/\b(detroit|livonia|ada)\b/i, ["MI"]],
  [/\b(minneapolis|minnetonka|rochester)\b/i, ["MN"]],
  [/\b(milwaukee|madison|menomonee falls)\b/i, ["WI"]],
  [/\b(salt lake city|murray|draper|cottonwood heights)\b/i, ["UT"]],
  [/\b(newark|lyndhurst|east brunswick|jersey city|hoboken|princeton)\b/i, ["NJ"]],
  [/\b(st\.?\s*louis|earth city)\b/i, ["MO"]],
  [/\b(omaha)\b/i, ["NE"]],
  [/\b(wilmington)\b/i, ["DE"]],
  [/\b(lexington)\b/i, ["KY"]],
  [/\b(little rock)\b/i, ["AR"]],
  [/\b(leawood)\b/i, ["KS"]],
];

function parseDateUtc(val) {
  if (!val) return null;
  const s = String(val).trim();
  const us = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (us) return new Date(Date.UTC(Number(us[3]), Number(us[1]) - 1, Number(us[2])));
  const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return new Date(Date.UTC(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3])));
  return null;
}

function extractUsStates(row) {
  const found = new Set();
  const text = String(row.location || "");
  const ex = String(row.state || "").trim().toUpperCase();
  if (ex && ex !== "ALL") {
    for (const part of ex.split(/[,\s;/|]+/)) {
      if (VALID_CODES.has(part)) found.add(part);
    }
  }
  const lower = text.toLowerCase();
  for (const [name, code] of Object.entries(STATE_NAMES)) {
    if (new RegExp(`\\b${name}\\b`, "i").test(lower)) found.add(code);
  }
  for (const m of text.matchAll(/(?:^|[,\s\-–—;/|(])([A-Z]{2})(?=$|[,\s\-–—;/|)])/g)) {
    const code = m[1];
    if (VALID_CODES.has(code) && code !== "US") found.add(code);
  }
  for (const [rx, codes] of CITY_TO_STATES) {
    if (rx.test(text)) codes.forEach((c) => found.add(c));
  }

  const wm = String(row.work_mode || "").toLowerCase();
  const explicitlyNonRemote = wm === "hybrid" || wm === "on-site" || /\b(hybrid|on-?site)\b/i.test(text);
  const explicitlyRemote = Boolean(row.is_remote) || wm === "remote" || /\b(remote|anywhere|virtual)\b/i.test(text);
  const isNationwideRemote = found.size === 0 && explicitlyRemote && !explicitlyNonRemote;

  return { states: [...found].sort(), isNationwideRemote };
}

const NON_JOB_TITLE_RX =
  /^(?:best|top)\s+.+\bjobs\b|jobs\s+in\s+the\s+united\s+states|understand\s+the\s+differences|\bwelcome\s+to\s+the\s+jungle\b/i;
const NON_JOB_CO_RX = /^(?:builtin\w*|welcometothejungle|tech\s*ladies)/i;
const AGGREGATOR_URL_RX = /(?:builtin\w*\.(?:com|org)|welcometothejungle\.com|hiretechladies\.com|ai-governance-jobs\.com|meracareer\.io)/i;
const NON_US_LEAK_RX = /\(m\/f\/d\)|\(w\/m\/d\)|\(m\/w\/d\)/i;
const CITIZEN_REQUIRED_RX =
  /\b(u\.?s\.?\s*citizen(?:ship)?\s*(?:is\s*)?required|must\s+be\s+a\s+u\.?s\.?\s*citizen|visa\s+sponsorship\s+is\s+not\s+available|sponsorship\s+is\s+not\s+available|not\s+able\s+to\s+sponsor|unable\s+to\s+sponsor|will\s+not\s+sponsor|active\s+(?:secret|top\s+secret|ts\/sci)\s+clearance|security\s+clearance\s+required|itar\b|u\.?s\.?\s*person\s+as\s+defined\s+by\s+itar)\b/i;
const CITIZEN_TITLE_OR_CO_RX =
  /\b(cleared|title\s*32|air\s+force\s+civilian|air\s+national\s+guard|veterans\s+benefits\s+administration|defense\s+logistics\s+agency|spacex)\b/i;
const GARBAGE_SALARY_RX = /^(?:\$\d{1,3}(?:\.\d{2})?|\$[1-9],\d{3}|competitive|tbd|doe|negotiable)$/i;

const rows = [];
for (let offset = 0; offset < 30000; offset += 500) {
  const q =
    `${base}/rest/v1/verified_jobs?is_active=eq.true&country_code=eq.US` +
    `&select=id,title,company,location,state,is_remote,work_mode,salary_range,sponsorship_code,sponsorship_status,url,source,valid_through,last_date,first_seen_at,description` +
    `&limit=500&offset=${offset}`;
  const batch = await (await fetch(q, { headers })).json();
  if (!Array.isArray(batch) || !batch.length) break;
  rows.push(...batch);
  if (batch.length < 500) break;
}

const todayUtc = new Date(`${new Date().toISOString().slice(0, 10)}T00:00:00Z`);
const report = {
  activeUS: rows.length,
  nonJobOrAggregator: [],
  nonUsLeak: [],
  expiredByDate: [],
  garbageSalaryRepaired: [],
  garbageSalaryCleared: [],
  missingSalaryRecovered: [],
  citizenFlagAligned: [],
  stateUpdates: 0,
  stateSetToAll: 0,
  stateMulti: 0,
};

const patches = [];
const nowIso = new Date().toISOString();

for (const r of rows) {
  const title = String(r.title || "");
  const company = String(r.company || "");
  const url = String(r.url || "");
  const desc = String(r.description || "");
  const sal = String(r.salary_range || "").trim();
  const patch = {};

  // Gate 1: Non-job / aggregator (real usajobs.gov preserved)
  if (NON_JOB_TITLE_RX.test(title) || NON_JOB_CO_RX.test(company) || AGGREGATOR_URL_RX.test(url)) {
    report.nonJobOrAggregator.push({ id: r.id, company, title, url });
    patch.is_active = false;
  }

  // Gate 2: Foreign (m/f/d) leak
  if (NON_US_LEAK_RX.test(title) || NON_US_LEAK_RX.test(desc.slice(0, 400))) {
    report.nonUsLeak.push({ id: r.id, company, title });
    patch.is_active = false;
  }

  // Gate 3: Properly date-parsed expired closing dates (valid_through or MM/DD/YYYY last_date)
  const vt = parseDateUtc(r.valid_through);
  const ld = parseDateUtc(r.last_date);
  if ((vt && vt < todayUtc) || (ld && ld < todayUtc)) {
    report.expiredByDate.push({ id: r.id, company, title, valid_through: r.valid_through, last_date: r.last_date });
    patch.is_active = false;
  }

  // Skip remaining field repairs if row is being deactivated
  if (patch.is_active === false) {
    patches.push({ id: r.id, patch });
    continue;
  }

  // Gate 4: Garbage / decoy salary repair or recovery
  const isMissingSal = !sal || /not\s*disclosed|not\s*listed/i.test(sal);
  const isGarbageSal =
    GARBAGE_SALARY_RX.test(sal) ||
    (/^\$\d{1,2}(?:\.\d{2})?\/hr$/i.test(sal) && /\b(manager|director|lead|principal|staff)\b/i.test(title) && Number(sal.replace(/[^0-9.]/g, "")) < 25);

  if (isGarbageSal) {
    const recovered = extractTextSalary(desc, r.location);
    if (recovered && !/^\$1\b/.test(recovered)) {
      report.garbageSalaryRepaired.push({ id: r.id, company, old: sal, next: recovered });
      patch.salary_range = recovered;
      patch.salary_source = "e2e_gate_repaired";
      patch.salary_checked_at = nowIso;
    } else {
      report.garbageSalaryCleared.push({ id: r.id, company, old: sal });
      patch.salary_range = "Salary Not Disclosed";
      patch.salary_source = "e2e_gate_cleared_decoy";
      patch.salary_checked_at = nowIso;
    }
  } else if (isMissingSal) {
    const recovered = extractTextSalary(desc, r.location);
    if (recovered && !/^\$1\b/.test(recovered)) {
      report.missingSalaryRecovered.push({ id: r.id, company, next: recovered });
      patch.salary_range = recovered;
      patch.salary_source = "e2e_gate_recovered";
      patch.salary_checked_at = nowIso;
    }
  }

  // Gate 5: Align citizenship / GC flag cleanly to GC_OR_CITIZEN_REQ
  const code = String(r.sponsorship_code || "").toUpperCase();
  const status = String(r.sponsorship_status || "");
  const isAlreadyFlagged = code === "GC_OR_CITIZEN_REQ" || code === "NO_SPONSORSHIP";
  const shouldBeRestricted =
    /gc\s*\/\s*citizen|citizen\s*required|no\s*sponsorship/i.test(status) ||
    CITIZEN_REQUIRED_RX.test(desc) ||
    CITIZEN_TITLE_OR_CO_RX.test(`${company} ${title}`);
  if (!isAlreadyFlagged && shouldBeRestricted) {
    report.citizenFlagAligned.push({ id: r.id, company, title, oldCode: r.sponsorship_code, oldStatus: r.sponsorship_status });
    patch.sponsorship_code = "GC_OR_CITIZEN_REQ";
    patch.sponsorship_status = "GC / Citizen Required";
  }

  // Gate 6: Safe state backfill (single, multi-state CSV, or ALL only for true nationwide remote)
  const { states, isNationwideRemote } = extractUsStates(r);
  const targetState = states.length ? states.join(",") : isNationwideRemote ? "ALL" : null;
  if (targetState && String(r.state || "") !== targetState) {
    patch.state = targetState;
    report.stateUpdates++;
    if (targetState === "ALL") report.stateSetToAll++;
    if (states.length > 1) report.stateMulti++;
  }

  if (Object.keys(patch).length) patches.push({ id: r.id, patch });
}

console.log({
  mode: APPLY ? "APPLY" : "DRY_RUN",
  activeUS: report.activeUS,
  nonJobOrAggregator: report.nonJobOrAggregator.length,
  nonUsLeak: report.nonUsLeak.length,
  expiredByDate: report.expiredByDate.length,
  garbageSalaryRepaired: report.garbageSalaryRepaired.length,
  garbageSalaryCleared: report.garbageSalaryCleared.length,
  missingSalaryRecovered: report.missingSalaryRecovered.length,
  citizenFlagAligned: report.citizenFlagAligned.length,
  stateUpdates: report.stateUpdates,
  stateSetToAll: report.stateSetToAll,
  stateMulti: report.stateMulti,
  totalPatchesQueued: patches.length,
});
console.log("\nSample Non-Jobs:", report.nonJobOrAggregator.slice(0, 8));
console.log("\nSample Expired By Date:", report.expiredByDate.slice(0, 8));
console.log("\nSample Repaired Salaries:", report.garbageSalaryRepaired.slice(0, 8));
console.log("\nSample Citizen Flags Aligned:", report.citizenFlagAligned.slice(0, 8));

if (APPLY) {
  let ok = 0, fail = 0;
  for (const { id, patch } of patches) {
    const res = await fetch(`${base}/rest/v1/verified_jobs?id=eq.${encodeURIComponent(id)}`, {
      method: "PATCH",
      headers,
      body: JSON.stringify(patch),
    });
    if (res.ok) ok++; else fail++;
  }
  console.log("\nApplied patches:", { ok, fail });
}
