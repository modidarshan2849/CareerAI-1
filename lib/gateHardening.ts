const UUID_OR_HEX_JUNK_RX =
  /^(?:[0-9a-f]{8}[\s-]?[0-9a-f]{4}[\s-]?[0-9a-f]{4}[\s-]?[0-9a-f]{4}[\s-]?[0-9a-f]{12}|[0-9a-f]{16,}|[0-9a-f]{6,}(?:[\s-][0-9a-f]{4,}){2,})$/i;
const FOREIGN_CURRENCY_RX = /[€£¥₹]|\b(EUR|GBP|CAD|AUD|INR|CHF|SEK|PLN)\b/i;
const SPECIFIC_US_LOC_RX =
  /\b(remote\s*(?:\(\s*us\s*\)|-\s*us|\bus\b)|new york|san francisco|seattle|austin|chicago|boston|atlanta|dallas|denver|los angeles|miami|washington,?\s*d\.?c\.?|virginia|california|texas|florida|illinois|massachusetts|north carolina|georgia|colorado|new jersey|pennsylvania|ohio|michigan|minnesota|arizona|maryland|oregon|utah|tennessee|indiana|missouri|wisconsin|connecticut|richmond|santa clara|ann arbor|uncasville)\b|,\s*(AL|AK|AZ|AR|CA|CO|CT|DE|FL|GA|HI|ID|IL|IN|IA|KS|KY|LA|ME|MD|MA|MI|MN|MS|MO|MT|NE|NV|NH|NJ|NM|NY|NC|ND|OH|OK|OR|PA|RI|SC|SD|TN|TX|UT|VT|VA|WA|WV|WI|WY|DC)\b/i;
const US_SIGNAL_RX =
  /\b(united states|u\.s\.a?\.?|remote\s*(?:\(\s*us\s*\)|-\s*us|\bus\b)|new york|san francisco|seattle|austin|chicago|boston|atlanta|dallas|denver|los angeles|miami|washington,?\s*d\.?c\.?|virginia|california|texas|florida|illinois|massachusetts|north carolina|georgia|colorado|new jersey|pennsylvania|ohio|michigan|minnesota|arizona|maryland|oregon|utah|tennessee|indiana|missouri|wisconsin|connecticut|richmond)\b|,\s*(AL|AK|AZ|AR|CA|CO|CT|DE|FL|GA|HI|ID|IL|IN|IA|KS|KY|LA|ME|MD|MA|MI|MN|MS|MO|MT|NE|NV|NH|NJ|NM|NY|NC|ND|OH|OK|OR|PA|RI|SC|SD|TN|TX|UT|VT|VA|WA|WV|WI|WY|DC)\b/i;
const NON_US_LOC_RX =
  /\b(united kingdom|\buk\b|london|manchester|birmingham|leeds|edinburgh|glasgow|bristol|dublin|ireland|roma|rome|italy|milan|paris|france|berlin|munich|germany|amsterdam|netherlands|madrid|barcelona|spain|abu dhabi|dubai|uae|singapore|hong kong|tokyo|japan|sydney|melbourne|australia|toronto|vancouver|ottawa|montreal|calgary|canada|bengaluru|bangalore|mumbai|hyderabad|india|warsaw|poland|lisbon|portugal|zurich|switzerland|stockholm|sweden|taiwan|hsinchu|taipei|china|beijing|shanghai|shenzhen|korea|seoul|brazil|sao paulo|mexico|israel|tel aviv|belgium|brussels|austria|vienna|denmark|copenhagen|norway|oslo|finland|helsinki|prague|czech|romania|bucharest|philippines|manila|vietnam|malaysia|kuala lumpur|indonesia|jakarta|thailand|bangkok|new zealand|auckland|emea|apac|europe|\beu\b|latam)\b/i;
const QA_TEST_TITLE_RX = /(?:bug[\s_-]*bash|^bo\s+prim(?:ary)?(?:\s*\d+)?$|^test\s+job\b|^rf_test)/i;

export function isUuidOrHexJunk(raw?: string | null): boolean {
  const s = String(raw || "").trim();
  if (!s) return true;
  if (UUID_OR_HEX_JUNK_RX.test(s)) return true;
  const compact = s.replace(/[\s-_]+/g, "");
  return compact.length >= 20 && /^[0-9a-f]+$/i.test(compact);
}

export function normalizeCompText(raw?: string | null, allowNonUsd = false): string | null {
  if (!raw) return null;
  const s = String(raw).trim();
  if (!s) return null;
  if (!allowNonUsd && FOREIGN_CURRENCY_RX.test(s)) return null;
  return s
    .replace(/\$\s*(\d+(?:\.\d+)?)\s*[kK]\b/g, (_, n) => "$" + Math.round(Number(n) * 1000).toLocaleString("en-US"))
    .replace(/\s*[•·]\s*offers\s+equity/i, "")
    .replace(/\s*[–—]\s*/g, " - ")
    .replace(/\s{2,}/g, " ")
    .trim();
}

export function extractAshbyCompensation(job: any): string | null {
  const comp = job?.compensation;
  if (!comp || typeof comp !== "object") return null;

  const summary = comp.compensationTierSummary || comp.scrapeableCompensationSalarySummary;
  if (typeof summary === "string" && summary.trim()) {
    const normalized = normalizeCompText(summary, true);
    if (normalized) return normalized;
  }

  const components = Array.isArray(comp.summaryComponents) ? comp.summaryComponents : [];
  for (const c of components) {
    if (!c || typeof c !== "object") continue;
    const isSalary = !c.compensationType || /salary|base/i.test(String(c.compensationType));
    if (!isSalary) continue;
    const min = Number(c.minValue);
    const max = Number(c.maxValue);
    const cur = String(c.currencyCode || "USD").toUpperCase();
    const sym = cur === "GBP" ? "£" : cur === "EUR" ? "€" : "$";
    if (Number.isFinite(min) && Number.isFinite(max) && min >= 20000 && max >= min && max <= 2500000) {
      return `${sym}${Math.round(min).toLocaleString("en-US")} - ${sym}${Math.round(max).toLocaleString("en-US")}`;
    }
    if (typeof c.label === "string" && /[\$€£]\s*\d/.test(c.label)) {
      const normalized = normalizeCompText(c.label, true);
      if (normalized) return normalized;
    }
  }
  return null;
}

export function isStrictUsJob(job: {
  title?: string | null;
  company?: string | null;
  country_code?: string | null;
  country?: string | null;
  location?: string | null;
  salary_range?: string | null;
  url?: string | null;
}): boolean {
  if (isUuidOrHexJunk(job?.title) || isUuidOrHexJunk(job?.company)) return false;
  const title = String(job?.title || "").trim();
  if (QA_TEST_TITLE_RX.test(title)) return false;
  if (FOREIGN_CURRENCY_RX.test(String(job?.salary_range || ""))) return false;

  const cc = String(job?.country_code || job?.country || "").trim().toUpperCase();
  if (cc && cc !== "US" && cc !== "USA") return false;

  // Reject explicit foreign region in title (e.g. "Global Payroll Operations Specialist - France")
  if (NON_US_LOC_RX.test(title) && !US_SIGNAL_RX.test(title)) return false;

  // Reject explicit foreign region in ATS URL path (e.g. ".../job/Taiwan-Hsinchu/...")
  const urlPath = String(job?.url || "")
    .replace(/\/en-us\b/gi, "")
    .replace(/[-_/]+/g, " ");
  if (NON_US_LOC_RX.test(urlPath) && !SPECIFIC_US_LOC_RX.test(urlPath)) return false;

  const loc = String(job?.location || "").trim();
  if (!cc && !US_SIGNAL_RX.test(loc)) return false;

  // Multi-location US roles (e.g. Ramp NY/SF + Remote US/Canada) must have a specific US signal
  if (NON_US_LOC_RX.test(loc) && !SPECIFIC_US_LOC_RX.test(loc)) return false;

  return true;
}

export function cleanDescriptionMarkdown(desc?: string | null): string {
  return String(desc || "")
    .replace(/^[ \t]*#{1,6}[ \t]*$/gm, "")
    .replace(/^[ \t]*#{1,6}[ \t]+/gm, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function hasSupabaseAuthCookie(
  cookies: Array<{ name: string; value?: string }> | null | undefined
): boolean {
  if (!Array.isArray(cookies)) return false;
  return cookies.some(
    (c) =>
      Boolean(c?.value) &&
      (/^sb-[a-z0-9_-]+-auth-token(?:\.\d+)?$/i.test(c.name) ||
        c.name === "sb-access-token" ||
        c.name === "careerai_session")
  );
}

export function isQaOrJunkJob(job: {
  title?: string | null;
  company?: string | null;
  url?: string | null;
  description?: string | null;
}): boolean {
  const title = String(job?.title || "").trim();
  if (isUuidOrHexJunk(title) || isUuidOrHexJunk(job?.company)) return true;
  if (QA_TEST_TITLE_RX.test(title)) return true;
  const u = String(job?.url || "").toLowerCase();
  const descLen = String(job?.description || "").trim().length;
  if (u.includes("jobs.lever.co/linkedin/") && descLen < 200) return true;
  return false;
}
