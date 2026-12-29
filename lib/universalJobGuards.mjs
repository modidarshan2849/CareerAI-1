export const BOILERPLATE_RX = /\b(search for jobs|join our talent community|page is loaded|cookie policy|accept cookies|all rights reserved|sign in|apply now|back to search|powered by workday)\b/gi;
export const CLOSED_RX = /\b(no longer accepting|position has been filled|job has expired|posting has closed|requisition is closed|job not found|no longer available)\b/i;
export const TITLE_DOMAIN_RX = /\s*[-–|•]\s*[a-z0-9-]+\.(?:com|io|org|net|co)\b.*$/i;
export const AGG_TITLE_RX = /^\d[\d,]*\+?\s+(?:remote\s+)?[\w\s/-]+?\s+jobs?\s+in\b|\b(?:best|top)\s+[\w\s/-]+?\s+jobs?\s+(?:in\s+)?\d{0,4}\b/i;
export const AGG_COMPANY_RX = /^(?:remoterocketship|welcometothejungle|builtinnyc|builtinboston|builtin|remote quest jobs|bssp job|jobs|linkedin external job)$/i;
export const AGG_HOST_RX = /\b(remoterocketship|indeed|glassdoor|ziprecruiter|linkedin|monster|simplyhired|dice|builtin|welcometothejungle|otta)\.(?:com|io|org|co)\b/i;
export const NEG_SPONSOR_RX = /\b(?:not\s+eligible\s+for|unable\s+to|cannot|will\s+not|does\s+not|do\s+not|no|without(?:\s+current\s+or\s+future)?)\b[^.]{0,50}\bsponsor(?:ship)?\b/i;
export const CITIZEN_RX = /\b(?:must\s+be\s+a?\s*u\.?\s?s\.?\s*citizen|u\.?\s?s\.?\s*citizenship\s+required|permanent\s+resident\s+only|green\s+card\s+required|active\s+(?:secret|top\s+secret|ts\/sci)\s+clearance)\b/i;
export const ANY_SAL_RANGE_RX = /([\$£€])\s?(\d{2,3}(?:,\d{3})+)(?:\.\d{2})?\s*(?:USD|GBP|EUR|CAD|\/yr|\/year)?\s*(?:[-–—\u2010-\u2015\u2212]|to|and)\s*(?:(?:USD|GBP|EUR|CAD)\s*)?[\$£€]?\s?(\d{2,3}(?:,\d{3})+)(?:\.\d{2})?/i;
export const SPACE_SAL_RANGE_RX = /([\$£€])\s?(\d{2,3}(?:,\d{3})+)(?:\.\d{2})?(?:\s*(?:USD|GBP|EUR|CAD))?\s+\1\s?(\d{2,3}(?:,\d{3})+)(?:\.\d{2})?/i;
export const K_SAL_RANGE_RX = /([\$£€])\s?(\d{2,3})(?:\.\d)?\s?[kK]\s*(?:[-–—]|to)\s*[\$£€]?\s?(\d{2,3})(?:\.\d)?\s?[kK]\b/i;
export const HOURLY_RANGE_RX = /([\$£€])\s?(\d{1,3}(?:\.\d{1,2})?)\s*(?:\/\s*(?:hr|hour))?\s*(?:[-–—]|to)\s*(?:(?:USD|GBP|EUR|CAD)\s*)?[\$£€]?\s?(\d{1,3}(?:\.\d{1,2})?)\s*(?:\/\s*(?:hr|hour)|per\s+hour|\bhourly\b)/i;
export const SINGLE_ANNUAL_SAL_RX = /(?:starting\s+(?:salary|on[\s-]target\s+earnings|ote)|on[\s-]target\s+earnings|base\s+salary|base\s+pay|annual\s+salary|fixed\s+salary|salary\s+is|pay\s+transparency)\s*[:\-–]?\s*(?:USD\s*)?([\$£€])\s?(\d{2,3}(?:,\d{3})+)(?:\.\d{2})?(?!\s*[MBTmbt]\b)/i;
export const MONTHLY_SAL_RX = /([\$£€])\s?(\d{1,2},\d{3})(?:\.\d{2})?\s*(?:\/\s*(?:mo|month)|per\s+month|\bmonthly\b)/i;
export const ZONE_SAL_RX = /\bZone\s+[A-F]\s*[:\-–]\s*([\$£€])\s?(\d{2,3}(?:,\d{3})+)(?:\.\d{2})?/gi;
export const MISLABELED_HOURLY_YR_RX = /(?:compensation(?:\s+pay\s+rate)?|pay\s+rate|pay)\s*[:\-–]?\s*(?:(?:USD|GBP|EUR|CAD)\s*)?([\$£€])\s?(\d{1,3}(?:\.\d{1,2})?)(?:\s*(?:[-–—\u2010-\u2015\u2212]|to)\s*(?:(?:USD|GBP|EUR|CAD)\s*)?[\$£€]?\s?(\d{1,3}(?:\.\d{1,2})?))?\s*(?:\/\s*(?:yr|year)|per\s+year)/i;
export const EARN_ANNUAL_SAL_RX = /(?:earn(?:ing)?\s+(?:up\s+to|over|at\s+least|approximately|around)?|average(?:s)?\s+(?:up\s+to|over)?)\s*(?:(?:USD|GBP|EUR|CAD)\s*)?([\$£€])\s?(\d{2,3}(?:,\d{3})+)(?:\.\d{2})?\s*(?:per\s+year|annually|\s*\/\s*(?:yr|year)|a\s+year)/i;
export const EARN_HOURLY_NO_UNIT_RX = /(?:\b(?:earn|starting\s+pay|hourly\s+pay|pay\s+rate|pay|(?:base\s+)?(?:salary|pay|compensation|wage)\s+range(?:\s+(?:is|of))?))\s*[:\-–]?\s*(?:(?:USD|GBP|EUR|CAD)\s*)?([\$£€])\s?(\d{2,3}(?:\.\d{1,2})?)(?!,\d{3})\s*(?:[-–—\u2010-\u2015\u2212]|to)\s*(?:(?:USD|GBP|EUR|CAD)\s*)?[\$£€]?\s?(\d{2,3}(?:\.\d{1,2})?)(?!\s*(?:[kKmMbB]|,\d{3}|%|bonus|stipend|credit|fee|off|years?|months?|days?|weeks?))/i;
export const DAILY_SAL_RX = /([\$£€])\s?(\d{2,4}(?:\.\d{1,2})?)(?:\s*(?:[-–—\u2010-\u2015\u2212]|to)\s*[\$£€]?\s?(\d{2,4}(?:\.\d{1,2})?))?\s*(?:\/\s*day|per\s+day|a\s+day|\bdaily\b)/i;
export const WEEKLY_SAL_RX = /([\$£€])\s?(\d{3,4}(?:,\d{3})?(?:\.\d{1,2})?)(?:\s*(?:[-–—\u2010-\u2015\u2212]|to)\s*[\$£€]?\s?(\d{3,4}(?:,\d{3})?(?:\.\d{1,2})?))?\s*(?:\/\s*(?:wk|week)|per\s+week|a\s+week|(?:average|avg\.?|minimum|min\.?)?\s*weekly(?:\s+(?:pay|min|minimum|rate|salary))?)/i;
export const BASE_PAY_RANGE_IS_RX = /(?:annual\s+)?base\s+pay\s+range\s+(?:for\s+this\s+position\s+)?is\s+(?:(?:USD|GBP|EUR|CAD)\s*)?([\$£€])\s?(\d{2,3}(?:[\s,]\d{3})+)(?:\.\d{2})?\s*(?:USD|GBP|EUR|CAD)?\s*(?:[-–—\u2010-\u2015\u2212]|to)\s*(?:(?:USD|GBP|EUR|CAD)\s*)?([\$£€])?\s?(\d{2,3}(?:[\s,]\d{3})+)(?:\.\d{2})?/i;
export const CURRENCY_SUFFIX_HOURLY_RX = /(?:([\$£€])\s?)?(\d{1,3}(?:\.\d{1,2})?)\s*(?:USD|GBP|EUR|CAD)\s*(?:[-–—\u2010-\u2015\u2212]|to)\s*(?:([\$£€])\s?)?(\d{1,3}(?:\.\d{1,2})?)\s*(?:USD|GBP|EUR|CAD)?\s*(?:per\s+hour|\/\s*hr|hourly)/i;
export const BIWEEKLY_SAL_RX = /([\$£€])\s?(\d{3,5}(?:,\d{3})?(?:\.\d{1,2})?)(?:\s*(?:[-–—\u2010-\u2015\u2212]|to)\s*[\$£€]?\s?(\d{3,5}(?:,\d{3})?(?:\.\d{1,2})?))?\s*(?:bi-?weekly|every\s+two\s+weeks)/i;
export const EARNINGS_SINGLE_RX = /\bearnings?\s+(?:for\s+this\s+role\s+)?is\s+(?:(?:USD|GBP|EUR|CAD)\s*)?([\$£€])\s?(\d{2,3}(?:[\s,]\d{3})+)(?:\.\d{2})?/i;
export const CURRENCY_SUFFIX_RANGE_RX = /(?:([\$£€])\s?)?(\d{2,3}(?:[\s,]\d{3})+)(?:\.\d{2})?\s*(?:USD|GBP|EUR|CAD)\s*(?:[-–—\u2010-\u2015\u2212]|to)\s*(?:([\$£€])\s?)?(\d{2,3}(?:[\s,]\d{3})+)(?:\.\d{2})?\s*(?:USD|GBP|EUR|CAD)(?!\s*(?:per\s+hour|\/\s*hr|hourly))/i;
export const HOURLY_PREFIX_RANGE_RX = /hourly\s+(?:base\s+)?(?:pay\s+)?range\s*[:\-–]?\s*([\$£€])\s?(\d{1,3}(?:\.\d{1,2})?)\s*(?:[-–—\u2010-\u2015\u2212]|to)\s*([\$£€])?\s?(\d{1,3}(?:\.\d{1,2})?)/i;
export const PAY_TRANSPARENCY_SINGLE_RX = /pay\s+transparency\s*[:\-–]?\s*([\$£€])\s?(\d{1,3}(?:\.\d{1,2})?)(?!\s*(?:[-–—\u2010-\u2015\u2212]|to|\d))/i;
export const SINGLE_HOURLY_SAL_RX = /(?:starting\s+(?:pay|wage|rate)|base\s+pay|hourly\s+rate|pay\s+transparency|pay\s+rate)\s*[:\-–]?\s*(?:USD\s*)?([\$£€])\s?(\d{1,3}(?:\.\d{1,2})?)\s*(?:\/\s*(?:hr|hour)|per\s+hour|\bhourly\b)/i;
export const REMOTE_SIGNAL_RX = /(?:\(\s*remote\s*\)|\bremote\s*[-–|]\s*us\b|\bremote\s*,?\s*united states\b|\bus\s+remote\b|^remote$|\bfully remote\b)/i;

const TRACKING_PARAMS = new Set([
  "source", "gh_src", "lever-source", "lever-origin", "ref", "referer", "src", "iis", "iisn", "trk",
]);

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
  let out = String(s || "");
  for (let i = 0; i < 2; i++) {
    out = out
      .replace(/&amp;/gi, "&").replace(/&#43;/gi, "+")
      .replace(/&mdash;|&#8212;|&#x2014;/gi, "—")
      .replace(/&ndash;|&#8211;|&#x2013;/gi, "–")
      .replace(/&nbsp;|&#160;|&#xa0;/gi, " ")
      .replace(/&quot;/gi, '"')
      .replace(/&#39;|&apos;/gi, "'")
      .replace(/&lt;/gi, "<")
      .replace(/&gt;/gi, ">");
  }
  return out;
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

export function canonicalizeAtsUrl(rawUrl) {
  const s = String(rawUrl || "").trim();
  if (!s) return "";
  try {
    const u = new URL(s);
    if (/(jobs\.lever\.co|greenhouse\.io|jobs\.ashbyhq\.com|jobs\.smartrecruiters\.com)/i.test(u.hostname)) {
      for (const k of [...u.searchParams.keys()]) {
        if (TRACKING_PARAMS.has(k.toLowerCase()) || k.toLowerCase().startsWith("utm_")) {
          u.searchParams.delete(k);
        }
      }
      const path = u.pathname.replace(/\/+$/, "");
      const qs = u.searchParams.toString();
      return qs ? `${u.origin}${path}?${qs}` : `${u.origin}${path}`;
    }
    return s;
  } catch {
    return s;
  }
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

function normalizeSalText(raw) {
  return decodeEntities(raw).replace(/(\d)\s+(?=\d{3}\b)/g, "$1,").replace(/\s*\+\s*bonus\b/gi, "");
}

function extractZoneAwareSalary(text, locationHint = "") {
  const loc = String(locationHint || "").toLowerCase();
  const zoneMatches = [...text.matchAll(
    /\bzone\s+([a-d])\s*[:\-–]?\s*(?:(?:USD|GBP|EUR|CAD)\s*)?([\$£€])\s?(\d{2,3}(?:,\d{3})+)(?:\.\d{2})?\s*(?:[-–—\u2010-\u2015\u2212]|to)\s*(?:(?:USD|GBP|EUR|CAD)\s*)?([\$£€])?\s?(\d{2,3}(?:,\d{3})+)(?:\.\d{2})?(?:\s*(?:USD|GBP|EUR|CAD))?/gi
  )];
  if (zoneMatches.length > 0) {
    const preferredZone =
      /\b(san francisco|bay area|new york|nyc|manhattan|seattle|los angeles)\b/.test(loc) ? "a" : null;
    const chosen =
      (preferredZone && zoneMatches.find((m) => m[1].toLowerCase() === preferredZone)) ||
      zoneMatches[0];
    const sym = chosen[2] || chosen[4] || "$";
    const lo = Number(chosen[3].replace(/,/g, ""));
    const hi = Number(chosen[5].replace(/,/g, ""));
    if (lo >= 20000 && hi >= lo && hi <= 2000000) {
      return lo === hi ? `${sym}${lo.toLocaleString("en-US")}` : `${sym}${lo.toLocaleString("en-US")} - ${sym}${hi.toLocaleString("en-US")}`;
    }
  }
  return null;
}

export function extractTextSalary(htmlOrText, locationHint = "") {
  const s = decodeEntities(String(arguments[0] ?? "")).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
  let m = s.match(ANY_SAL_RANGE_RX);
  if (m) {
    const a = Number(m[2].replace(/,/g, ""));
    const b = Number(m[3].replace(/,/g, ""));
    if (a >= 20000 && b >= a && b <= 2000000) {
      return `${m[1]}${a.toLocaleString("en-US")} - ${m[1]}${b.toLocaleString("en-US")}`;
    }
  }
  m = s.match(SPACE_SAL_RANGE_RX);
  if (m) {
    const a = Number(m[2].replace(/,/g, ""));
    const b = Number(m[3].replace(/,/g, ""));
    if (a >= 20000 && b > a && b <= 2000000 && b <= a * 2.5) {
      return `${m[1]}${a.toLocaleString("en-US")} - ${m[1]}${b.toLocaleString("en-US")}`;
    }
  }
  m = s.match(K_SAL_RANGE_RX);
  if (m) {
    const a = Math.round(Number(m[2]) * 1000);
    const b = Math.round(Number(m[3]) * 1000);
    if (a >= 20000 && b >= a && b <= 2000000) {
      return `${m[1]}${a.toLocaleString("en-US")} - ${m[1]}${b.toLocaleString("en-US")}`;
    }
  }
  m = s.match(HOURLY_RANGE_RX);
  if (m) {
    const a = Number(m[2]);
    const b = Number(m[3]);
    if (a >= 10 && b >= a && b <= 500) {
      return `${m[1]}${m[2]} - ${m[1]}${m[3]}/hr`;
    }
  }
  m = s.match(SINGLE_ANNUAL_SAL_RX);
  if (m) {
    const a = Number(m[2].replace(/,/g, ""));
    if (a >= 20000 && a <= 2000000) {
      return `${m[1]}${a.toLocaleString("en-US")}`;
    }
  }
  m = s.match(SINGLE_HOURLY_SAL_RX);
  if (m) {
    const a = Number(m[2]);
    if (a >= 10 && a <= 500) {
      return `${m[1]}${m[2]}/hr`;
    }
  }
  const zones = [...s.matchAll(ZONE_SAL_RX)].map((z) => ({ sym: z[1], val: Number(z[2].replace(/,/g, "")) })).filter((z) => z.val >= 20000 && z.val <= 2000000);
  if (zones.length >= 2) {
    const vals = zones.map((z) => z.val);
    return `${zones[0].sym}${Math.min(...vals).toLocaleString("en-US")} - ${zones[0].sym}${Math.max(...vals).toLocaleString("en-US")}`;
  }
  m = s.match(MONTHLY_SAL_RX);
  if (m) {
    const a = Number(m[2].replace(/,/g, ""));
    if (a >= 2000 && a <= 50000) return `${m[1]}${a.toLocaleString("en-US")}/mo`;
  }
  const fmtRate = (n) => (Number.isInteger(n) ? String(n) : n.toFixed(2));
  m = s.match(HOURLY_PREFIX_RANGE_RX);
  if (m) {
    const a = Number(m[2]);
    const b = Number(m[4]);
    if (a >= 10 && b >= a && b <= 250) {
      return a === b ? `${m[1]}${a.toFixed(2)}/hr` : `${m[1]}${a.toFixed(2)} - ${m[1]}${b.toFixed(2)}/hr`;
    }
  }
  m = s.match(CURRENCY_SUFFIX_RANGE_RX);
  if (m) {
    const a = Number(m[2].replace(/[\s,]/g, ""));
    const b = Number(m[4].replace(/[\s,]/g, ""));
    const sym = m[1] || m[3] || "$";
    if (a >= 20000 && b >= a && b <= 2000000 && b <= a * 3) {
      return a === b ? `${sym}${a.toLocaleString("en-US")}` : `${sym}${a.toLocaleString("en-US")} - ${sym}${b.toLocaleString("en-US")}`;
    }
  }
  m = s.match(PAY_TRANSPARENCY_SINGLE_RX);
  if (m) {
    const n = Number(m[2]);
    if (n >= 12 && n <= 250) return `${m[1]}${Number.isInteger(n) ? n : n.toFixed(2)}/hr`;
    if (n >= 20000 && n <= 2000000) return `${m[1]}${Math.round(n).toLocaleString("en-US")}`;
  }
  m = s.match(BASE_PAY_RANGE_IS_RX);
  if (m) {
    const a = Number(m[2].replace(/[\s,]/g, ""));
    const b = Number(m[4].replace(/[\s,]/g, ""));
    const sym = m[1] || m[3] || "$";
    if (a >= 20000 && b >= a && b <= 2000000 && b <= a * 3) {
      return a === b ? `${sym}${a.toLocaleString("en-US")}` : `${sym}${a.toLocaleString("en-US")} - ${sym}${b.toLocaleString("en-US")}`;
    }
  }
  m = s.match(CURRENCY_SUFFIX_HOURLY_RX);
  if (m) {
    const a = Number(m[2]);
    const b = Number(m[4]);
    const sym = m[1] || m[3] || "$";
    if (a >= 10 && b >= a && b <= 250) {
      return a === b ? `${sym}${a.toFixed(2)}/hr` : `${sym}${a.toFixed(2)} - ${sym}${b.toFixed(2)}/hr`;
    }
  }
  m = s.match(BIWEEKLY_SAL_RX);
  if (m) {
    const a = Math.round(Number(m[2].replace(/,/g, "")));
    const b = m[3] ? Math.round(Number(m[3].replace(/,/g, ""))) : a;
    if (a >= 800 && b >= a && b <= 25000) {
      return a === b ? `${m[1]}${a.toLocaleString("en-US")}/biwk` : `${m[1]}${a.toLocaleString("en-US")} - ${m[1]}${b.toLocaleString("en-US")}/biwk`;
    }
  }
  m = s.match(EARNINGS_SINGLE_RX);
  if (m) {
    const a = Number(m[2].replace(/[\s,]/g, ""));
    if (a >= 20000 && a <= 2000000) return `${m[1]}${a.toLocaleString("en-US")}`;
  }
  m = s.match(MISLABELED_HOURLY_YR_RX);
  if (m) {
    const a = Number(m[2]);
    const b = m[3] ? Number(m[3]) : a;
    if (a >= 10 && b >= a && b <= 250) {
      return a === b ? `${m[1]}${fmtRate(a)}/hr` : `${m[1]}${fmtRate(a)} - ${m[1]}${fmtRate(b)}/hr`;
    }
  }
  m = s.match(EARN_ANNUAL_SAL_RX);
  if (m) {
    const a = Number(m[2].replace(/,/g, ""));
    if (a >= 20000 && a <= 2000000) return `${m[1]}${a.toLocaleString("en-US")}`;
  }
  m = s.match(EARN_HOURLY_NO_UNIT_RX);
  if (m) {
    const a = Number(m[2]);
    const b = Number(m[3]);
    if (a >= 12 && b >= a && b <= 150) {
      return a === b ? `${m[1]}${fmtRate(a)}/hr` : `${m[1]}${fmtRate(a)} - ${m[1]}${fmtRate(b)}/hr`;
    }
  }
  m = s.match(WEEKLY_SAL_RX);
  if (m) {
    const a = Math.round(Number(m[2].replace(/,/g, "")));
    const b = m[3] ? Math.round(Number(m[3].replace(/,/g, ""))) : a;
    if (a >= 400 && b >= a && b <= 10000) {
      return a === b ? `${m[1]}${a.toLocaleString("en-US")}/wk` : `${m[1]}${a.toLocaleString("en-US")} - ${m[1]}${b.toLocaleString("en-US")}/wk`;
    }
  }
  m = s.match(DAILY_SAL_RX);
  if (m) {
    const a = Number(m[2]);
    const b = m[3] ? Number(m[3]) : a;
    if (a >= 100 && b >= a && b <= 2500) {
      return a === b ? `${m[1]}${fmtRate(a)}/day` : `${m[1]}${fmtRate(a)} - ${m[1]}${fmtRate(b)}/day`;
    }
  }
  return null;
}

export function extractLeverSalary(j) {
  if (j?.salaryRange?.min && j?.salaryRange?.max) {
    const cur = j.salaryRange.currency === "GBP" ? "£" : j.salaryRange.currency === "EUR" ? "€" : "$";
    const min = Number(j.salaryRange.min);
    const max = Number(j.salaryRange.max);
    if (/hour/i.test(String(j.salaryRange.interval || "")) && min >= 10 && max >= min && max <= 500) {
      return `${cur}${min} - ${cur}${max}/hr`;
    }
    if (min >= 20000 && max >= min) {
      return `${cur}${Math.round(min).toLocaleString("en-US")} - ${cur}${Math.round(max).toLocaleString("en-US")}`;
    }
  }
  const combined = [
    j?.salaryDescriptionPlain || "",
    j?.descriptionPlain || "",
    j?.additionalPlain || "",
    Array.isArray(j?.lists) ? j.lists.map((l) => `${l.text || ""}\n${l.content || ""}`).join("\n") : "",
  ].join("\n");
  return extractTextSalary(combined);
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
