export const BOILERPLATE_RX = /\b(search for jobs|join our talent community|page is loaded|cookie policy|accept cookies|all rights reserved|sign in|apply now|back to search|powered by workday)\b/gi;
export const CLOSED_RX = /\b(no longer accepting|position has been filled|job has expired|posting has closed|requisition is closed|job not found|no longer available)\b/i;
export const TITLE_DOMAIN_RX = /\s*[-–|•]\s*[a-z0-9-]+\.(?:com|io|org|net|co)\b.*$/i;
export const AGG_TITLE_RX = /^\d[\d,]*\+?\s+(?:remote\s+)?[\w\s/-]+?\s+jobs?\s+in\b|\b(?:best|top)\s+[\w\s/-]+?\s+jobs?\s+(?:in\s+)?\d{0,4}\b/i;
export const AGG_COMPANY_RX = /^(?:remoterocketship|welcometothejungle|builtinnyc|builtinboston|builtin|remote quest jobs|bssp job|jobs|linkedin external job)$/i;
export const AGG_HOST_RX = /\b(remoterocketship|indeed|glassdoor|ziprecruiter|linkedin|monster|simplyhired|dice|builtin|welcometothejungle|otta)\.(?:com|io|org|co)\b/i;
export const NEG_SPONSOR_RX = /\b(?:not\s+eligible\s+for|unable\s+to|cannot|will\s+not|does\s+not|do\s+not|no|without(?:\s+current\s+or\s+future)?)\b[^.]{0,50}\bsponsor(?:ship)?\b/i;
export const CITIZEN_RX = /\b(?:must\s+be\s+a?\s*u\.?\s?s\.?\s*citizen|u\.?\s?s\.?\s*citizenship\s+required|permanent\s+resident\s+only|green\s+card\s+required|active\s+(?:secret|top\s+secret|ts\/sci)\s+clearance)\b/i;
export const ANY_SAL_RANGE_RX = /([\$£€])\s?(\d{2,3}(?:,\d{3})+)(?:\.\d{2})?\s*(?:USD|GBP|EUR|CAD|\/yr|\/year)?\s*(?:[-–—]|to)\s*[\$£€]?\s?(\d{2,3}(?:,\d{3})+)(?:\.\d{2})?/i;
export const REMOTE_SIGNAL_RX = /(?:\(\s*remote\s*\)|\bremote\s*[-–|]\s*us\b|\bremote\s*,?\s*united states\b|\bus\s+remote\b|^remote$|\bfully remote\b)/i;

const NON_US_COUNTRIES = [
  [/\b(?:united kingdom|uk|england|scotland|wales|london|manchester|edinburgh|cambridge|birmingham)\b/i, "GB", "United Kingdom"],
  [/\b(?:hungary|budapest)\b/i, "HU", "Hungary"],
  [/\b(?:croatia|zagreb)\b/i, "HR", "Croatia"],
  [/\b(?:germany|berlin|munich|frankfurt|hamburg)\b/i, "DE", "Germany"],
  [/\b(?:france|paris|lyon)\b/i, "FR", "France"],
  [/\b(?:spain|madrid|barcelona)\b/i, "ES", "Spain"],
  [/\b(?:poland|warsaw|krakow|wroclaw)\b/i, "PL", "Poland"],
  [/\b(?:ireland|dublin)\b/i, "IE", "Ireland"],
  [/\b(?:netherlands|amsterdam)\b/i, "NL", "Netherlands"],
  [/\b(?:canada|toronto|vancouver|montreal|ottawa|waterloo)\b/i, "CA", "Canada"],
  [/\b(?:india|bangalore|bengaluru|hyderabad|mumbai|pune|delhi|gurgaon|noida)\b/i, "IN", "India"],
  [/\b(?:romania|bucharest|cluj)\b/i, "RO", "Romania"],
  [/\b(?:portugal|lisbon|porto)\b/i, "PT", "Portugal"],
  [/\b(?:italy|milan|rome)\b/i, "IT", "Italy"],
  [/\b(?:switzerland|zurich|geneva)\b/i, "CH", "Switzerland"],
  [/\b(?:australia|sydney|melbourne)\b/i, "AU", "Australia"],
  [/\b(?:japan|tokyo)\b/i, "JP", "Japan"],
  [/\b(?:singapore)\b/i, "SG", "Singapore"],
  [/\b(?:brazil|sao paulo)\b/i, "BR", "Brazil"],
  [/\b(?:mexico|mexico city|guadalajara)\b/i, "MX", "Mexico"],
];
const US_HINT_RX = /\b(?:united states|usa|u\.s\.|us\s*[-–]|remote\s*[-–]\s*us)\b/i;

export function decodeEntities(s) {
  return String(s || "")
    .replace(/&mdash;|&#8212;|&#x2014;/gi, "—")
    .replace(/&ndash;|&#8211;|&#x2013;/gi, "–")
    .replace(/&nbsp;|&#160;|&#xa0;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">");
}

export function cleanDescription(htmlOrText) {
  return decodeEntities(htmlOrText)
    .replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/gi, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|h[1-6]|tr)>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function sanitizeTitle(title) {
  return String(title || "").replace(TITLE_DOMAIN_RX, "").trim();
}

export function isAggregatorListing({ company, title, url }) {
  const c = String(company || "").trim();
  const t = String(title || "").trim();
  const u = String(url || "").trim();
  return AGG_COMPANY_RX.test(c) || AGG_TITLE_RX.test(t) || AGG_HOST_RX.test(u);
}

export function detectNonUSCountry(location) {
  const s = String(location || "").trim();
  if (!s || US_HINT_RX.test(s)) return null;
  for (const [rx, country_code, country] of NON_US_COUNTRIES) {
    if (rx.test(s)) return { country_code, country };
  }
  return null;
}

export function inferWorkMode({ title, location, work_mode, is_remote }) {
  if (is_remote || REMOTE_SIGNAL_RX.test(String(title || "")) || REMOTE_SIGNAL_RX.test(String(location || ""))) {
    return { is_remote: true, work_mode: "Remote" };
  }
  const wm = String(work_mode || "").trim();
  return { is_remote: false, work_mode: wm || "On-site" };
}

export function extractLeverSalary(j) {
  if (j?.salaryRange?.min && j?.salaryRange?.max) {
    const cur = j.salaryRange.currency === "GBP" ? "£" : j.salaryRange.currency === "EUR" ? "€" : "$";
    const min = Math.round(Number(j.salaryRange.min));
    const max = Math.round(Number(j.salaryRange.max));
    if (min >= 20000 && max >= min) {
      return `${cur}${min.toLocaleString("en-US")} - ${cur}${max.toLocaleString("en-US")}`;
    }
  }
  const combined = [
    j?.descriptionPlain || "",
    j?.additionalPlain || "",
    Array.isArray(j?.lists) ? j.lists.map((l) => `${l.text || ""}\n${l.content || ""}`).join("\n") : "",
  ].join("\n");
  const m = decodeEntities(combined).match(ANY_SAL_RANGE_RX);
  if (m) {
    const a = Number(m[2].replace(/,/g, ""));
    const b = Number(m[3].replace(/,/g, ""));
    if (a >= 20000 && b >= a && b <= 2000000) {
      return `${m[1]}${a.toLocaleString("en-US")} - ${m[1]}${b.toLocaleString("en-US")}`;
    }
  }
  return null;
}

export function isLowDensityOrClosed(description) {
  const raw = decodeEntities(description);
  if (CLOSED_RX.test(raw)) return { reject: true, reason: "closed_phrase" };
  const cleaned = raw.replace(BOILERPLATE_RX, " ").replace(/\s+/g, " ").trim();
  const words = cleaned.toLowerCase().split(/\s+/).filter((w) => w.length > 2);
  if (new Set(words).size < 50) return { reject: true, reason: "low_unique_words" };
  return { reject: false, reason: null };
}

export function canonicalAuth({ sponsorship_code, sponsorship_status, description }) {
  const code = String(sponsorship_code || "").trim().toUpperCase();
  const status = String(sponsorship_status || "").trim().toLowerCase();
  const desc = decodeEntities(description);

  if (CITIZEN_RX.test(desc) || status.includes("gc / citizen") || status.includes("citizen required") || code === "GC_OR_CITIZEN_REQ") {
    if (NEG_SPONSOR_RX.test(desc) && !CITIZEN_RX.test(desc)) {
      return { sponsorship_code: "NO_SPONSORSHIP", sponsorship_status: "No Sponsorship" };
    }
    return { sponsorship_code: "GC_OR_CITIZEN_REQ", sponsorship_status: "GC / Citizen Required" };
  }
  if (NEG_SPONSOR_RX.test(desc) || status.includes("no sponsorship") || code === "NO_SPONSORSHIP") {
    return { sponsorship_code: "NO_SPONSORSHIP", sponsorship_status: "No Sponsorship" };
  }
  if (status.includes("sponsorship friendly") || code === "SPONSORSHIP_OK") {
    return { sponsorship_code: "SPONSORSHIP_OK", sponsorship_status: "Sponsorship Friendly" };
  }
  return { sponsorship_code: "NOT_SPECIFIED", sponsorship_status: "Not Specified" };
}
