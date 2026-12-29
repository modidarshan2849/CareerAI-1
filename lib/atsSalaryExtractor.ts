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
  /([\$£€])\s?(\d{2,3}(?:,\d{3})+)(?:\.\d{2})?\s*(?:USD|GBP|EUR|CAD|\/yr|\/year)?\s*(?:[-–—]|to)\s*[\$£€]?\s?(\d{2,3}(?:,\d{3})+)(?:\.\d{2})?/i;

function decodeEntities(s: string): string {
  return String(s || "")
    .replace(/&mdash;|&#8212;|&#x2014;/gi, "—")
    .replace(/&ndash;|&#8211;|&#x2013;/gi, "–")
    .replace(/&nbsp;|&#160;|&#xa0;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">");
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
  const m = decodeEntities(text || "").match(ANY_SAL_RANGE_RX);
  return m ? `${m[1]}${m[2]} - ${m[1]}${m[3]}` : null;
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
      const m = decodeEntities(text).match(ANY_SAL_RANGE_RX);
      if (m) return `${m[1]}${m[2]} - ${m[1]}${m[3]}`;
    }
  }
  return extractTextSalary(payload?.content);
}

export function extractAshbySalary(payload: SalaryRangePayload | null | undefined): string | null {
  const summary = payload?.compensationTierSummary || payload?.jobPosting?.compensationTierSummary;
  if (typeof summary === "string") {
    const hit = extractTextSalary(summary);
    if (hit) return hit;
  }
  const comps = payload?.compensationComponents || payload?.jobPosting?.compensationTier?.components;
  if (Array.isArray(comps) && comps.length > 0) {
    const base =
      comps.find((c) => /base|salary/i.test(String(c?.compensationType || c?.label || ""))) || comps[0];
    const formatted = formatRange(base?.minValue, base?.maxValue, base?.currencyCode || "$");
    if (formatted) return formatted;
  }
  return null;
}

function extractLeverPayloadSalary(payload: SalaryRangePayload | null | undefined): string | null {
  const combined = [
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
