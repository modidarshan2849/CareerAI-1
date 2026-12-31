export const BOILERPLATE_RX = /\b(search for jobs|join our talent community|page is loaded|cookie policy|accept cookies|all rights reserved|sign in|apply now|back to search|powered by workday)\b/gi;
export const CLOSED_RX = /\b(no longer accepting|position has been filled|job has expired|posting has closed|requisition is closed|job not found|no longer available)\b/i;
export const TITLE_DOMAIN_RX = /\s*[-–|•]\s*[a-z0-9-]+\.(?:com|io|org|net|co)\b.*$/i;
export const AGG_TITLE_RX = /^\d[\d,]*\+?\s+(?:remote\s+)?[\w\s/-]+?\s+jobs?\s+in\b|\b(?:best|top)\s+[\w\s/-]+?\s+jobs?\s+(?:in\s+)?\d{0,4}\b/i;
export const AGG_COMPANY_RX = /^(?:remoterocketship|welcometothejungle|builtinnyc|builtinboston|builtin|remote quest jobs|bssp job|jobs|linkedin external job)$/i;
export const AGG_HOST_RX = /\b(remoterocketship|indeed|glassdoor|ziprecruiter|linkedin|monster|simplyhired|dice|builtin|welcometothejungle|otta)\.(?:com|io|org|co)\b/i;
export const NEG_SPONSOR_RX = /\b(?:not\s+eligible\s+for|unable\s+to|cannot|will\s+not|does\s+not|do\s+not|no|without(?:\s+current\s+or\s+future)?)\b[^.]{0,50}\bsponsor(?:ship)?\b/i;
export const CITIZEN_RX = /\b(?:must\s+be\s+a?\s*u\.?\s?s\.?\s*citizen|u\.?\s?s\.?\s*citizenship\s+required|permanent\s+resident\s+only|green\s+card\s+required|active\s+(?:secret|top\s+secret|ts\/sci)\s+clearance)\b/i;
export const ANY_SAL_RANGE_RX = /([\$£€])\s?(\d{2,3}(?:,\d{3})+)(?:\.\d{2})?\s*(?:USD|GBP|EUR|CAD|\/yr|\/year)?\s*(?:[-–—\u2010-\u2015\u2212]|to|and)\s*(?:(?:USD|GBP|EUR|CAD)\s*)?[\$£€]?\s?(\d{2,3}(?:,\d{3})+)(?:\.\d{2})?/i;
export const PLAIN_SIX_DIGIT_RANGE_RX = /([\$£€])\s?(\d{5,6})(?:\.\d{2})?\s*(?:[-–—\u2010-\u2015\u2212]|to)\s*[\$£€]?\s?(\d{5,6})(?:\.\d{2})?(?!\s*(?:b|m|bn|mn|billion|million)\b)/i;
export const PROSE_FROM_UP_TO_SAL_RX = /(?:base\s+pay|salary|compensation|pay\s+range|wage)[^.\n]{0,45}\b(?:from|between)\s+([\$£€])\s?(\d{2,3}(?:,\d{3})+)(?:\.\d{2})?(?:\s*(?:\/|\s+per\s+)(?:year|yr|annum))?[^.\n]{0,110}\b(?:up\s+to|to|and)\s+[\$£€]?\s?(\d{2,3}(?:,\d{3})+)(?:\.\d{2})?/i;
export const MONTHLY_RANGE_SAL_RX = /(?:salary|pay|compensation|monthly|rate|range)[^.\n]{0,50}([\$£€])\s?(\d{1,2},\d{3}(?:\.\d{2})?)(?:\s*(?:[-–—\u2010-\u2015\u2212]|to)\s*[\$£€]?\s?(\d{1,2},\d{3}(?:\.\d{2})?))?\s*(?:\/\s*mo(?:nth)?|per\s+month|monthly)\b/i;
export const MONTHLY_TRAILING_SAL_RX = /pay\s+range[^\n]{0,25}([\$£€])\s?(\d{1,2},\d{3}(?:\.\d{2})?)\s*(?:[-–—\u2010-\u2015\u2212]|to)\s*[\$£€]?\s?(\d{1,2},\d{3}(?:\.\d{2})?)[^.\n]{0,60}\bmonthly\b/i;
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
export const BASE_PLUS_BONUS_RX = /([£€\$])\s?(\d{2,3}(?:,\d{3})+)(?:\.\d{2})?\s+base(?:\s+salary)?\s*(?:\+|plus|with)\b/i;
export const BASE_PAY_RANGE_IS_RX = /(?:annual\s+)?base\s+pay\s+range\s+(?:for\s+this\s+position\s+)?is\s+(?:(?:USD|GBP|EUR|CAD)\s*)?([\$£€])\s?(\d{2,3}(?:[\s,]\d{3})+)(?:\.\d{2})?\s*(?:USD|GBP|EUR|CAD)?\s*(?:[-–—\u2010-\u2015\u2212]|to)\s*(?:(?:USD|GBP|EUR|CAD)\s*)?([\$£€])?\s?(\d{2,3}(?:[\s,]\d{3})+)(?:\.\d{2})?/i;
export const CURRENCY_SUFFIX_HOURLY_RX = /(?:([\$£€])\s?)?(\d{1,3}(?:\.\d{1,2})?)\s*(?:USD|GBP|EUR|CAD)\s*(?:[-–—\u2010-\u2015\u2212]|to)\s*(?:([\$£€])\s?)?(\d{1,3}(?:\.\d{1,2})?)\s*(?:USD|GBP|EUR|CAD)?\s*(?:per\s+hour|\/\s*hr|hourly)/i;
export const BIWEEKLY_SAL_RX = /([\$£€])\s?(\d{3,5}(?:,\d{3})?(?:\.\d{1,2})?)(?:\s*(?:[-–—\u2010-\u2015\u2212]|to)\s*[\$£€]?\s?(\d{3,5}(?:,\d{3})?(?:\.\d{1,2})?))?\s*(?:bi-?weekly|every\s+two\s+weeks)/i;
export const EARNINGS_SINGLE_RX = /\bearnings?\s+(?:for\s+this\s+role\s+)?is\s+(?:(?:USD|GBP|EUR|CAD)\s*)?([\$£€])\s?(\d{2,3}(?:[\s,]\d{3})+)(?:\.\d{2})?/i;
export const CURRENCY_SUFFIX_RANGE_RX = /(?:([\$£€])\s?)?(\d{2,3}(?:[\s,]\d{3})+)(?:\.\d{2})?\s*(?:USD|GBP|EUR|CAD)\s*(?:[-–—\u2010-\u2015\u2212]|to)\s*(?:([\$£€])\s?)?(\d{2,3}(?:[\s,]\d{3})+)(?:\.\d{2})?\s*(?:USD|GBP|EUR|CAD)(?!\s*(?:per\s+hour|\/\s*hr|hourly))/i;
export const HOURLY_PREFIX_RANGE_RX = /hourly\s+(?:base\s+)?(?:pay\s+)?range\s*[:\-–]?\s*([\$£€])\s?(\d{1,3}(?:\.\d{1,2})?)\s*(?:[-–—\u2010-\u2015\u2212]|to)\s*([\$£€])?\s?(\d{1,3}(?:\.\d{1,2})?)/i;
export const PAY_TRANSPARENCY_SINGLE_RX = /pay\s+transparency\s*[:\-–]?\s*([\$£€])\s?(\d{1,3}(?:\.\d{1,2})?)(?!\s*(?:[-–—\u2010-\u2015\u2212]|to|\d))/i;
export const SINGLE_HOURLY_SAL_RX = /(?:salary|compensation|starting\s+(?:pay|wage|rate)|base\s+pay|hourly\s+rate|pay\s+transparency|pay\s+rate)\s*[:\-–]?\s*(?:USD\s*)?([\$£€])\s?(\d{1,3}(?:\.\d{1,2})?)\s*(?:\/\s*(?:hr|hour)|per\s+hour|\bhourly\b)/i;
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
  m = s.match(PLAIN_SIX_DIGIT_RANGE_RX);
  if (m) {
    const a = Number(m[2]);
    const b = Number(m[3]);
    if (a >= 25000 && b >= a && b <= 2000000) {
      return a === b ? `${m[1]}${a.toLocaleString("en-US")}` : `${m[1]}${a.toLocaleString("en-US")} - ${m[1]}${b.toLocaleString("en-US")}`;
    }
  }
  m = s.match(PROSE_FROM_UP_TO_SAL_RX);
  if (m) {
    const a = Number(m[2].replace(/,/g, ""));
    const b = Number(m[3].replace(/,/g, ""));
    if (a >= 25000 && b >= a && b <= 2000000) {
      return a === b ? `${m[1]}${a.toLocaleString("en-US")}` : `${m[1]}${a.toLocaleString("en-US")} - ${m[1]}${b.toLocaleString("en-US")}`;
    }
  }
  m = s.match(MONTHLY_RANGE_SAL_RX);
  if (m) {
    const a = Math.round(Number(m[2].replace(/,/g, "")));
    const b = m[3] ? Math.round(Number(m[3].replace(/,/g, ""))) : a;
    if (a >= 2500 && b >= a && b <= 40000) {
      return a === b ? `${m[1]}${a.toLocaleString("en-US")}/mo` : `${m[1]}${a.toLocaleString("en-US")} - ${m[1]}${b.toLocaleString("en-US")}/mo`;
    }
  }
  m = s.match(MONTHLY_TRAILING_SAL_RX);
  if (m) {
    const a = Math.round(Number(m[2].replace(/,/g, "")));
    const b = Math.round(Number(m[3].replace(/,/g, "")));
    if (a >= 2500 && b >= a && b <= 40000) {
      return a === b ? `${m[1]}${a.toLocaleString("en-US")}/mo` : `${m[1]}${a.toLocaleString("en-US")} - ${m[1]}${b.toLocaleString("en-US")}/mo`;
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
  m = s.match(BASE_PLUS_BONUS_RX);
  if (m) {
    const a = Number(m[2].replace(/,/g, ""));
    if (a >= 15000 && a <= 2000000) return `${m[1]}${a.toLocaleString("en-US")}`;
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


// === GLOBAL_E2E_GATES_V1 ===
const GLOBAL_US_STATE_NAMES = {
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
const GLOBAL_US_STATE_CODES = new Set(Object.values(GLOBAL_US_STATE_NAMES));
const GLOBAL_CITY_TO_STATES = [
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

export function resolveUsStatesGlobal(job) {
  const found = new Set();
  const loc = String(job?.location || "");
  const ex = String(job?.state || "").trim().toUpperCase();

  // Keep valid existing CSV state codes (re-evaluate ALL cleanly)
  if (ex && ex !== "ALL") {
    for (const part of ex.split(/[,\s;/|]+/)) {
      if (GLOBAL_US_STATE_CODES.has(part)) found.add(part);
    }
  }

  // 1. Full state names
  for (const [name, code] of Object.entries(GLOBAL_US_STATE_NAMES)) {
    if (new RegExp(`\\b${name}\\b`, "i").test(loc)) found.add(code);
  }

  // 2. Comma-anchored 2-letter codes ("Chicago, IL", "Portland, OR", "Austin, TX")
  for (const m of loc.matchAll(/,\s*([A-Z]{2})(?=$|[,\s;•|)\/\-])/g)) {
    if (GLOBAL_US_STATE_CODES.has(m[1])) found.add(m[1]);
  }

  // 3. Prefix-dash codes ("WA - Seattle; CA - San Francisco", "FL - Jacksonville")
  for (const m of loc.matchAll(/(?:^|[;|•])\s*([A-Z]{2})\s*[-–—]\s*[A-Za-z]/g)) {
    if (GLOBAL_US_STATE_CODES.has(m[1])) found.add(m[1]);
  }

  // 4. Remote state lists ("Remote - MI/OH/PA", "Remote - CA; Remote - NY")
  for (const m of loc.matchAll(/remote\s*[-–—:]\s*([A-Z]{2}(?:\s*\/\s*[A-Z]{2})*)/gi)) {
    for (const code of m[1].toUpperCase().split(/\s*\/\s*/)) {
      if (GLOBAL_US_STATE_CODES.has(code)) found.add(code);
    }
  }

  // 5. Major US city/metro lookup
  for (const [rx, codes] of GLOBAL_CITY_TO_STATES) {
    if (rx.test(loc)) codes.forEach((c) => found.add(c));
  }

  const wm = String(job?.work_mode || "").toLowerCase();
  const explicitlyNonRemote = wm === "hybrid" || wm === "on-site" || /\b(hybrid|on-?site)\b/i.test(loc);
  const explicitlyRemote = Boolean(job?.is_remote) || wm === "remote" || /\b(remote|anywhere|virtual)\b/i.test(loc);
  const isNationwideRemote = found.size === 0 && explicitlyRemote && !explicitlyNonRemote;

  return { states: [...found].sort(), isNationwideRemote };
}

export function isExpiredByDateGlobal(job, todayUtc = new Date(`${new Date().toISOString().slice(0, 10)}T00:00:00Z`)) {
  const parse = (v) => {
    if (!v) return null;
    const s = String(v).trim();
    const us = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    if (us) return new Date(Date.UTC(Number(us[3]), Number(us[1]) - 1, Number(us[2])));
    const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (iso) return new Date(Date.UTC(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3])));
    return null;
  };
  const vt = parse(job?.valid_through);
  const ld = parse(job?.last_date);
  return Boolean((vt && vt < todayUtc) || (ld && ld < todayUtc));
}

export function isAggregatorOrNonJobGlobal(job) {
  const title = String(job?.title || "");
  const company = String(job?.company || "");
  const url = String(job?.url || "");
  const nonJobTitle = /^(?:best|top)\s+.+\bjobs\b|jobs\s+in\s+the\s+united\s+states|understand\s+the\s+differences|\bwelcome\s+to\s+the\s+jungle\b/i;
  const nonJobCo = /^(?:builtin\w*|welcometothejungle|tech\s*ladies)/i;
  const badHost = /(?:builtin\w*\.(?:com|org)|welcometothejungle\.com|hiretechladies\.com|ai-governance-jobs\.com|meracareer\.io|jooble\.org|adzuna\.(?:com|co\.uk)|ziprecruiter\.com|careerjet\.|autorijschoolreugebrink\.nl|landajob\.cc|hirelume\.app|centerforadventistresearch\.org)/i;
  return nonJobTitle.test(title) || nonJobCo.test(company) || badHost.test(url);
}

const ZERO_SALARY_RX = /^(?:\$?\s*0+(?:\.0+)?\s*[kK]?(?:\s*(?:[-–—]|to)\s*\$?\s*0+(?:\.0+)?\s*[kK]?)?|\$?0\s*-\s*\$?0)$/i;

export function isGarbageSalaryGlobal(salaryRange, title = "") {
  const rawCheck = String(salaryRange || "").trim();
  if (rawCheck && ZERO_SALARY_RX.test(rawCheck)) return true;
  const sal = String(salaryRange || "").trim();
  if (!sal || /not\s*disclosed|not\s*listed/i.test(sal)) return false;
  // Bare tiny numbers without /hr ($14, $25, $100, $163, $750, $1,000-$9,999) or non-numeric words
  if (/^(?:[\$£€]\d{1,3}(?:\.\d{2})?|[\$£€]1?\d,\d{3}|competitive|tbd|doe|negotiable)$/i.test(sal)) return true;
  // Corporate analytics/eng/finance manager/director with suspiciously low hourly rate (<$25/hr)
  if (/^[\$£€]\d{1,2}(?:\.\d{2})?\/hr$/i.test(sal)) {
    const rate = Number(sal.replace(/[^0-9.]/g, ""));
    const isCorpRole = /\b(analytics|data|finance|financial|engineering|software|product|strategy|intelligence|scientist)\b/i.test(title);
    const isSeniorMgr = /\b(manager|director|vp|vice president|head of|principal|staff)\b/i.test(title);
    if (rate < 25 && isCorpRole && isSeniorMgr) return true;
  }
  return false;
}

export function isRestrictedWorkAuthGlobal(job) {
  const code = String(job?.sponsorship_code || "").toUpperCase();
  const status = String(job?.sponsorship_status || "");
  const title = String(job?.title || "");
  const company = String(job?.company || "");
  const desc = String(job?.description || "");
  const source = String(job?.source || "");
  if (["GC_OR_CITIZEN_REQ", "NO_SPONSORSHIP", "CITIZEN_ONLY", "CLEARANCE_REQUIRED"].includes(code)) return true;
  if (/gc\s*\/\s*citizen|citizen\s*required|no\s*sponsorship|requires\s+uk\s+right\s+to\s+work/i.test(status)) return true;
  if (/usajobs|federal/i.test(source)) return true;
  if (/\b(cleared|title\s*32|air\s+force\s+civilian|air\s+national\s+guard|veterans\s+benefits\s+administration|defense\s+logistics\s+agency|spacex)\b/i.test(`${company} ${title}`)) return true;
  return /\b(u\.?s\.?\s*citizen(?:ship)?\s*(?:is\s*)?required|must\s+be\s+a\s+u\.?s\.?\s*citizen|visa\s+sponsorship\s+is\s+not\s+available|sponsorship\s+is\s+not\s+available|not\s+able\s+to\s+sponsor|unable\s+to\s+sponsor|will\s+not\s+sponsor|cannot\s+sponsor|active\s+(?:secret|top\s+secret|ts\/sci)\s+clearance|security\s+clearance\s+required|itar\b|u\.?s\.?\s*person\s+as\s+defined\s+by\s+itar|british\s+citizen(?:ship)?|uk\s+nationals\s+only|sc\s+clearance|dv\s+clearance)\b/i.test(desc);
}


const NAMED_HTML_ENTITIES = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ",
  rsquo: "'", lsquo: "'", rdquo: '"', ldquo: '"',
  ndash: "–", mdash: "—", bull: "•", hellip: "...",
  middot: "·", copy: "©", reg: "®", trade: "™",
  times: "×", eacute: "é", rarr: "→", larr: "←",
};

export function sanitizeJobDescriptionGlobal(raw) {
  if (!raw) return "";
  let text = String(raw);

  // Strip embedded base64 images (including bracketed markdown/image wrappers)
  text = text.replace(/\[?\s*data:image\/[a-z0-9+.-]+;base64,[A-Za-z0-9+/=\s]{16,}\s*\]?/gi, " ");

  // Decode up to 2 passes for double-encoded entities (&amp;#39;, &amp;nbsp;, &#xa0;, &#x2014;, &#43;)
  for (let pass = 0; pass < 2; pass++) {
    text = text
      .replace(/&#x([0-9a-f]{2,6});/gi, (_, hex) => {
        const cp = parseInt(hex, 16);
        return cp === 160 ? " " : cp >= 32 && cp <= 0x10ffff ? String.fromCodePoint(cp) : " ";
      })
      .replace(/&#(\d{2,6});/g, (_, dec) => {
        const cp = parseInt(dec, 10);
        return cp === 160 ? " " : cp >= 32 && cp <= 0x10ffff ? String.fromCodePoint(cp) : " ";
      })
      .replace(/&([a-z]{2,10});/gi, (full, name) => {
        const mapped = NAMED_HTML_ENTITIES[name.toLowerCase()];
        return mapped !== undefined ? mapped : full;
      });
  }

  // Convert structural HTML tags to clean newlines/bullets, then strip remaining tags
  text = text
    .replace(/<\s*br\s*\/?\s*>/gi, "\n")
    .replace(/<\/\s*(?:p|div|section|article|h[1-6]|tr|ul|ol)\s*>/gi, "\n\n")
    .replace(/<\s*li[^>]*>/gi, "\n• ")
    .replace(/<\/\s*li\s*>/gi, "\n")
    .replace(/<[^>]+>/g, " ");

  // Remove zero-width & non-printable control chars, normalize NBSP & smart spaces
  text = text
    .replace(/[\u200B-\u200D\uFEFF\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "")
    .replace(/[\u00A0\u202F\u2007]/g, " ")
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  // Rejoin broken inline salary splits ("$220,000\n- $280,000" -> "$220,000 - $280,000")
  text = text.replace(/([\$£€]\d[\d,.]*)\s*\n\s*[-–—]\s*([\$£€]?\d[\d,.]*)/g, "$1 - $2");

  // Deduplicate adjacent identical paragraphs (e.g. Affirm repeated intro block)
  const paras = text.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
  const deduped = [];
  for (const p of paras) {
    if (deduped.length && deduped[deduped.length - 1].toLowerCase() === p.toLowerCase()) continue;
    deduped.push(p);
  }
  return deduped.join("\n\n");
}

export function buildJobDedupKeyGlobal(job) {
  const norm = (v) =>
    String(v || "")
      .toLowerCase()
      .replace(/\b(inc\.?|llc|ltd\.?|corp\.?|corporation|company|co\.?)\b/g, "")
      .replace(/[^a-z0-9]+/g, " ")
      .trim();
  const co = norm(job?.company);
  const title = norm(job?.title);
  const loc = norm(job?.location || job?.state || "");
  const cc = String(job?.country_code || "US").toUpperCase();
  return `${cc}||${co}||${title}||${loc}`;
}

export function normalizeCanonicalUrlGlobal(url) {
  try {
    const u = new URL(String(url || "").trim());
    u.hash = "";
    for (const k of [...u.searchParams.keys()]) {
      if (/^(utm_|ref|source|gh_src|lever-|ashby_|trk|fbclid|gclid)/i.test(k)) u.searchParams.delete(k);
    }
    return `${u.origin.toLowerCase()}${u.pathname.replace(/\/+$/, "")}${u.search}`;
  } catch {
    return String(url || "").trim().toLowerCase();
  }
}

export function buildCleanSlugGlobal(job) {
  const rawTitle = String(job?.title || "");
  const cleanTitle = rawTitle
    .replace(/\$[\d,]+(?:\s*[-–]\s*\$[\d,]+)?(?:\s*\/?\s*(?:yr|year|hr|hour))?/gi, "")
    .replace(/\((?:remote|hybrid|on-?site|urgent|hiring now|new)[^)]*\)/gi, "")
    .replace(/\s{2,}/g, " ")
    .replace(/^[-–|:\s]+|[-–|:\s]+$/g, "")
    .trim() || "Open Role";
  const slugSeg = (v) => String(v || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 65);
  const titlePart = slugSeg(cleanTitle);
  const companyPart = slugSeg(job?.company || "company");
  const encodedId = encodeURIComponent(String(job?.id ?? ""));
  return `${titlePart}-at-${companyPart}--${encodedId}`;
}

export function isRoundupTitle(title = "") {
  const t = String(title || "").trim();
  if (!t) return false;
  return AGG_TITLE_RX.test(t) || /\b(various|multiple)\s+(positions|roles|locations|openings)\b|\btalent\s+(pool|community|network)\b|\bgeneral\s+(application|interest)\b|\bfuture\s+opportunities\b/i.test(t);
}

export function normalizeSalaryDisplayGlobal(salaryRange) {
  const s = String(salaryRange || "").trim();
  if (!s || isGarbageSalaryGlobal(s)) return null;
  // Strip trailing "annually", "• Multiple Ranges", and normalize "to" -> "-"
  const cleaned = s
    .replace(/\s*•\s*Multiple Ranges/gi, "")
    .replace(/\s+annually\b/gi, "")
    .replace(/\s+to\s+/gi, " - ")
    .trim();
  if (ZERO_SALARY_RX.test(cleaned)) return null;
  return cleaned;
}
