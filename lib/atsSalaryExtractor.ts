export interface SalaryRangePayload {
  min?: number | string | null;
  max?: number | string | null;
  min_cents?: number | null;
  max_cents?: number | null;
  currency?: string | null;
  currency_type?: string | null;
  currencyCode?: string | null;
  compensationType?: string | null;
  label?: string | null;
  minValue?: number | string | null;
  maxValue?: number | string | null;
  salaryRange?: { min?: number | string | null; max?: number | string | null; currency?: string | null; interval?: string | null } | null;
  salaryDescriptionPlain?: string | null;
  metadata?: Array<{ name?: string | null; value?: string | null }> | null;
  pay_input_ranges?: Array<{
    min?: number | string | null;
    max?: number | string | null;
    min_cents?: number | null;
    max_cents?: number | null;
    currency_type?: string | null;
  }> | null;
  content?: string | null;
  descriptionPlain?: string | null;
  additionalPlain?: string | null;
  lists?: Array<{ text?: string | null; content?: string | null }> | null;
  compensation?: { compensationTierSummary?: string | null; scrapeableCompensationSalarySummary?: string | null; summaryComponents?: Array<{ compensationType?: string | null; label?: string | null; minValue?: number | string | null; maxValue?: number | string | null; currencyCode?: string | null }> | null } | null;
  compensationTierSummary?: string | null;
  compensationComponents?: Array<{
    compensationType?: string | null;
    label?: string | null;
    minValue?: number | string | null;
    maxValue?: number | string | null;
    currencyCode?: string | null;
  }> | null;
  jobPosting?: {
    compensationTierSummary?: string | null;
    compensationTier?: {
      components?: Array<{
        compensationType?: string | null;
        label?: string | null;
        minValue?: number | string | null;
        maxValue?: number | string | null;
        currencyCode?: string | null;
      }> | null;
    } | null;
  } | null;
}

const ANY_SAL_RANGE_RX =
  /([\$£€])\s?(\d{2,3}(?:,\d{3})+)(?:\.\d{2})?\s*(?:USD|GBP|EUR|CAD|\/yr|\/year)?\s*(?:[-–—\u2010-\u2015\u2212]|to|and)\s*(?:(?:USD|GBP|EUR|CAD)\s*)?[\$£€]?\s?(\d{2,3}(?:,\d{3})+)(?:\.\d{2})?/i;
const SPACE_SAL_RANGE_RX = /([\$£€])\s?(\d{2,3}(?:,\d{3})+)(?:\.\d{2})?(?:\s*(?:USD|GBP|EUR|CAD))?\s+\1\s?(\d{2,3}(?:,\d{3})+)(?:\.\d{2})?/i;
const K_SAL_RANGE_RX =
  /([\$£€])\s?(\d{2,3})(?:\.\d)?\s?[kK]\s*(?:[-–—]|to)\s*[\$£€]?\s?(\d{2,3})(?:\.\d)?\s?[kK]\b/i;
const HOURLY_RANGE_RX =
  /([\$£€])\s?(\d{1,3}(?:\.\d{1,2})?)\s*(?:\/\s*(?:hr|hour))?\s*(?:[-–—]|to)\s*(?:(?:USD|GBP|EUR|CAD)\s*)?[\$£€]?\s?(\d{1,3}(?:\.\d{1,2})?)\s*(?:\/\s*(?:hr|hour)|per\s+hour|\bhourly\b)/i;
const SINGLE_ANNUAL_SAL_RX =
  /(?:starting\s+(?:salary|on[\s-]target\s+earnings|ote)|on[\s-]target\s+earnings|base\s+salary|base\s+pay|annual\s+salary|fixed\s+salary|salary\s+is|pay\s+transparency)\s*[:\-–]?\s*(?:USD\s*)?([\$£€])\s?(\d{2,3}(?:,\d{3})+)(?:\.\d{2})?(?!\s*[MBTmbt]\b)/i;
const MONTHLY_SAL_RX =
  /([\$£€])\s?(\d{1,2},\d{3})(?:\.\d{2})?\s*(?:\/\s*(?:mo|month)|per\s+month|\bmonthly\b)/i;
const ZONE_SAL_RX =
  /\bZone\s+[A-F]\s*[:\-–]\s*([\$£€])\s?(\d{2,3}(?:,\d{3})+)(?:\.\d{2})?/gi;
const MISLABELED_HOURLY_YR_RX = /(?:compensation|pay\s+rate|pay)\s*[:\-–]?\s*(?:(?:USD|GBP|EUR|CAD)\s*)?([\$£€])\s?(\d{1,3}(?:\.\d{1,2})?)\s*(?:[-–—\u2010-\u2015\u2212]|to)\s*(?:(?:USD|GBP|EUR|CAD)\s*)?[\$£€]?\s?(\d{1,3}(?:\.\d{1,2})?)\s*(?:\/\s*(?:yr|year)|per\s+year)/i;
const EARN_ANNUAL_SAL_RX = /(?:earn(?:ing)?\s+(?:up\s+to|over|at\s+least|approximately|around)?|average(?:s)?\s+(?:up\s+to|over)?)\s*(?:(?:USD|GBP|EUR|CAD)\s*)?([\$£€])\s?(\d{2,3}(?:,\d{3})+)(?:\.\d{2})?\s*(?:per\s+year|annually|\s*\/\s*(?:yr|year)|a\s+year)/i;
const EARN_HOURLY_NO_UNIT_RX = /\b(?:earn|starting\s+pay|hourly\s+pay|pay\s+rate|pay)\s*[:\-–]?\s*([\$£€])\s?(\d{2,3}(?:\.\d{1,2})?)\s*(?:[-–—\u2010-\u2015\u2212]|to)\s*[\$£€]?\s?(\d{2,3}(?:\.\d{1,2})?)(?!\s*(?:[kKmMbB]|,\d{3}|%|bonus|stipend|credit|fee|off|years?|months?|days?|weeks?))/i;
const DAILY_SAL_RX = /([\$£€])\s?(\d{2,4}(?:\.\d{1,2})?)(?:\s*(?:[-–—\u2010-\u2015\u2212]|to)\s*[\$£€]?\s?(\d{2,4}(?:\.\d{1,2})?))?\s*(?:\/\s*day|per\s+day|a\s+day|\bdaily\b)/i;
const SINGLE_HOURLY_SAL_RX =
  /(?:starting\s+(?:pay|wage|rate)|base\s+pay|hourly\s+rate|pay\s+transparency|pay\s+rate)\s*[:\-–]?\s*(?:USD\s*)?([\$£€])\s?(\d{1,3}(?:\.\d{1,2})?)\s*(?:\/\s*(?:hr|hour)|per\s+hour|\bhourly\b)/i;
const TRACKING_PARAMS = new Set([
  "source", "gh_src", "lever-source", "lever-origin", "ref", "referer", "src", "iis", "iisn", "trk",
]);

function decodeEntities(s: string): string {
  return String(s || "")
    .replace(/&mdash;|&#8212;|&#x2014;/gi, "—")
    .replace(/&ndash;|&#8211;|&#x2013;/gi, "–")
    .replace(/&nbsp;|&#160;|&#xa0;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">");
}

export function canonicalizeAtsUrl(rawUrl: string | null | undefined): string {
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

function formatRange(
  minVal: number | string | null | undefined,
  maxVal: number | string | null | undefined,
  currency = "$"
): string | null {
  const min = Number(minVal);
  const max = Number(maxVal ?? minVal);
  if (!Number.isFinite(min) || !Number.isFinite(max) || min <= 0 || max < min) return null;
  const symbol = currency === "GBP" ? "£" : currency === "EUR" ? "€" : "$";
  const fmt = (n: number) => (n < 1000 ? `${symbol}${n}/hr` : `${symbol}${Math.round(n).toLocaleString("en-US")}`);
  return min === max ? fmt(min) : `${fmt(min)} - ${fmt(max)}`;
}

export function extractTextSalary(text: string | null | undefined): string | null {
  const s = decodeEntities(text || "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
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
  const fmtRate = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/0$/, ""));
  m = s.match(MISLABELED_HOURLY_YR_RX);
  if (m) {
    const a = Number(m[2]);
    const b = Number(m[3]);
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

export function extractGreenhouseSalary(payload: SalaryRangePayload | null | undefined): string | null {
  const ranges = payload?.pay_input_ranges;
  if (Array.isArray(ranges) && ranges.length > 0) {
    const first = ranges[0];
    const formatted = formatRange(
      first.min_cents != null ? first.min_cents / 100 : first.min,
      first.max_cents != null ? first.max_cents / 100 : first.max,
      first.currency_type || "$"
    );
    if (formatted) return formatted;
  }
  const meta = Array.isArray(payload?.metadata) ? payload.metadata : [];
  for (const item of meta) {
    const text = `${item?.name || ""} ${item?.value || ""}`;
    if (/comp|salary|pay|base/i.test(text)) {
      const hit = extractTextSalary(text);
      if (hit) return hit;
    }
  }
  return extractTextSalary(payload?.content);
}

export function extractAshbySalary(payload: SalaryRangePayload | null | undefined): string | null {
  const comp = payload?.compensation || null;
  const summaries = [
    comp?.scrapeableCompensationSalarySummary,
    comp?.compensationTierSummary,
    payload?.compensationTierSummary,
    payload?.jobPosting?.compensationTierSummary,
  ];
  for (const summary of summaries) {
    if (typeof summary !== "string" || !summary.trim()) continue;
    const hit = extractTextSalary(summary);
    if (hit) return hit;
    const singleK = summary.match(/^([\$£€])\s?(\d{2,3})(?:\.\d)?\s?[kK]\b/);
    if (singleK) {
      const val = Math.round(Number(singleK[2]) * 1000);
      if (val >= 20000 && val <= 2000000) return `${singleK[1]}${val.toLocaleString("en-US")}`;
    }
  }
  const comps = comp?.summaryComponents || payload?.compensationComponents || payload?.jobPosting?.compensationTier?.components;
  if (Array.isArray(comps) && comps.length > 0) {
    const base =
      comps.find((c) => /base|salary/i.test(String(c?.compensationType || c?.label || ""))) || comps[0];
    const formatted = formatRange(base?.minValue, base?.maxValue, base?.currencyCode || "$");
    if (formatted) return formatted;
  }
  return null;
}

function extractLeverPayloadSalary(payload: SalaryRangePayload | null | undefined): string | null {
  if (payload?.salaryRange?.min && payload?.salaryRange?.max) {
    const cur = payload.salaryRange.currency === "GBP" ? "£" : payload.salaryRange.currency === "EUR" ? "€" : "$";
    const min = Number(payload.salaryRange.min);
    const max = Number(payload.salaryRange.max);
    if (/hour/i.test(String(payload.salaryRange.interval || "")) && min >= 10 && max >= min && max <= 500) {
      return `${cur}${min} - ${cur}${max}/hr`;
    }
    if (min >= 20000 && max >= min) {
      return `${cur}${Math.round(min).toLocaleString("en-US")} - ${cur}${Math.round(max).toLocaleString("en-US")}`;
    }
  }
  const combined = [
    payload?.salaryDescriptionPlain || "",
    payload?.descriptionPlain || "",
    payload?.additionalPlain || "",
    Array.isArray(payload?.lists)
      ? payload.lists.map((l) => `${l?.text || ""}\n${l?.content || ""}`).join("\n")
      : "",
  ].join("\n");
  return extractTextSalary(combined);
}

export function extractAtsSalary(input: {
  provider?: string | null;
  payload?: SalaryRangePayload | Record<string, unknown> | null;
  fallbackText?: string | null;
}): string | null {
  const p = String(input?.provider || "").toLowerCase();
  const payload = (input?.payload || null) as SalaryRangePayload | null;
  if (p.includes("lever")) {
    return extractLeverPayloadSalary(payload) || extractTextSalary(input?.fallbackText);
  }
  if (p.includes("greenhouse")) {
    return extractGreenhouseSalary(payload) || extractTextSalary(input?.fallbackText);
  }
  if (p.includes("ashby")) {
    return extractAshbySalary(payload) || extractTextSalary(input?.fallbackText);
  }
  return (
    extractLeverPayloadSalary(payload) ||
    extractGreenhouseSalary(payload) ||
    extractAshbySalary(payload) ||
    extractTextSalary(input?.fallbackText)
  );
}
