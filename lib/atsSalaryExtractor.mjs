import { ANY_SAL_RANGE_RX, decodeEntities, extractLeverSalary } from "./universalJobGuards.mjs";

function formatRange(minVal, maxVal, currency = "$") {
  const min = Number(minVal);
  const max = Number(maxVal ?? minVal);
  if (!Number.isFinite(min) || !Number.isFinite(max) || min <= 0 || max < min) return null;
  const symbol = currency === "GBP" ? "£" : currency === "EUR" ? "€" : "$";
  const fmt = (n) => (n < 1000 ? `${symbol}${n}/hr` : `${symbol}${Math.round(n).toLocaleString("en-US")}`);
  return min === max ? fmt(min) : `${fmt(min)} - ${fmt(max)}`;
}

export function extractGreenhouseSalary(payload) {
  const ranges = payload?.pay_input_ranges;
  if (Array.isArray(ranges) && ranges.length > 0) {
    const first = ranges[0];
    const formatted = formatRange(first.min_cents ? first.min_cents / 100 : first.min, first.max_cents ? first.max_cents / 100 : first.max, first.currency_type);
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
  const m = decodeEntities(payload?.content || "").match(ANY_SAL_RANGE_RX);
  return m ? `${m[1]}${m[2]} - ${m[1]}${m[3]}` : null;
}

export function extractAshbySalary(payload) {
  const summary = payload?.compensationTierSummary || payload?.jobPosting?.compensationTierSummary;
  if (typeof summary === "string") {
    const m = decodeEntities(summary).match(ANY_SAL_RANGE_RX);
    if (m) return `${m[1]}${m[2]} - ${m[1]}${m[3]}`;
  }
  const comps = payload?.compensationComponents || payload?.jobPosting?.compensationTier?.components;
  if (Array.isArray(comps) && comps.length > 0) {
    const base = comps.find((c) => /base|salary/i.test(String(c?.compensationType || c?.label || ""))) || comps[0];
    const formatted = formatRange(base?.minValue, base?.maxValue, base?.currencyCode);
    if (formatted) return formatted;
  }
  return null;
}

export function extractAtsSalary({ provider, payload, fallbackText }) {
  const p = String(provider || "").toLowerCase();
  if (p.includes("lever")) return extractLeverSalary(payload) || extractTextSalary(fallbackText);
  if (p.includes("greenhouse")) return extractGreenhouseSalary(payload) || extractTextSalary(fallbackText);
  if (p.includes("ashby")) return extractAshbySalary(payload) || extractTextSalary(fallbackText);
  return extractLeverSalary(payload) || extractGreenhouseSalary(payload) || extractAshbySalary(payload) || extractTextSalary(fallbackText);
}

export function extractTextSalary(text) {
  const m = decodeEntities(text || "").match(ANY_SAL_RANGE_RX);
  return m ? `${m[1]}${m[2]} - ${m[1]}${m[3]}` : null;
}
