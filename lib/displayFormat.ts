const ZERO_SAL_FMT_RX = /^\$?\s*0+(?:\.0+)?\s*[kK]?(?:\s*(?:[-–—]|to)\s*\$?\s*0+(?:\.0+)?\s*[kK]?)?$/i;
export function normalizeLocationDisplay(rawLocation?: string | null): string {
  if (!rawLocation || !rawLocation.trim()) {
    return "Remote / Flexible";
  }

  let cleaned = rawLocation.trim().replace(/\s+/g, " ");
  cleaned = cleaned.replace(/,\s*gb\b/gi, ", GB");
  cleaned = cleaned.replace(/\bUK\b/g, "UK");
  cleaned = cleaned.replace(/\bUnited Kingdom\b/gi, "United Kingdom");

  return cleaned;
}

export function formatSalaryDisplay(
  rawSalary?: string | number | null,
  options?: { employmentType?: string | null; currency?: string | null }
): string | null {
  if (rawSalary === null || rawSalary === undefined) return null;

  let text = String(rawSalary).trim();
  if (!text) return null;

  text = text
    .replace(/\${2,}/g, "$")
    .replace(/£{2,}/g, "£")
    .replace(/€{2,}/g, "€");

  const symbolMatch = text.match(/[$£€]/);
  const currencyCode = (options?.currency || "").toUpperCase();
  const prefix = symbolMatch
    ? symbolMatch[0]
    : currencyCode === "GBP"
      ? "£"
      : currencyCode === "EUR"
        ? "€"
        : "$";

  const tokens = text.match(/\d[\d,]*(?:\.\d+)?\s*[kK]?/g) || [];
  const nums = tokens
    .map((tok) => {
      const hasK = /[kK]$/.test(tok.trim());
      const base = Number(tok.replace(/[kK,\s]/g, ""));
      if (!Number.isFinite(base) || base <= 0) return null;
      return hasK ? base * 1000 : base;
    })
    .filter((n): n is number => n !== null);

  if (nums.length === 0) {
    return text;
  }

  const minVal = Math.min(...nums);
  const maxVal = Math.max(...nums);
  if (!text || ZERO_SAL_FMT_RX.test(text.trim())) return "Salary Not Disclosed";
  if (maxVal <= 0) {
    return "Salary Not Disclosed";
  }
  const isHourly =
    /\/\s*hr|per\s*hour|hourly/i.test(text) ||
    (minVal >= 12 && maxVal <= 350);
  const isFullTime =
    !isHourly && !/part.?time|intern|contract|temp/i.test(options?.employmentType || "");

  if (isFullTime && maxVal < 15000) {
    return "Compensation on request";
  }

  const fmt = (val: number) =>
    `${prefix}${Math.round(val).toLocaleString("en-US")}`;

  const suffix = isHourly ? "/hr" : "";
  if (nums.length >= 2 && minVal !== maxVal) {
    return `${fmt(minVal)} - ${fmt(maxVal)}${suffix}`;
  }
  return `${fmt(minVal)}${suffix}`;
}
