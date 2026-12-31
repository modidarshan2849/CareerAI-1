export interface NormalizedSalaryResult {
  display: string;
  minAnnual: number | null;
  maxAnnual: number | null;
  frequency: "hourly" | "monthly" | "annual" | "unknown";
  weeklyHours: number | null;
}

const WEEKLY_HOURS_RX =
  /\b(\d{1,2})(?:\s*(?:[-–—]|to)\s*(\d{1,2}))?\s*(?:hours?|hrs?)\s*(?:\/|per\s+|a\s+)?(?:week|wk)\b/i;

export function extractWeeklyHours(text: string): number | null {
  const m = String(text || "").match(WEEKLY_HOURS_RX);
  if (!m) return null;
  const a = Number(m[1]);
  const b = m[2] ? Number(m[2]) : a;
  if (!Number.isFinite(a) || a < 5 || a > 60) return null;
  return Number.isFinite(b) && b >= a && b <= 60 ? Math.round((a + b) / 2) : a;
}

export function annualizeSalaryDisplay(
  rawText: string,
  job?: { job_type?: string | null; title?: string | null; description?: string | null; country_code?: string | null; location?: string | null }
): NormalizedSalaryResult {
  const s = String(rawText || "").replace(/\s+/g, " ").trim();
  if (!s || /^(salary\s+not\s+disclosed|compensation\s+on\s+request|not\s+available|not\s+specified|n\/a|none|—|-)$/i.test(s)) {
    return { display: s || "Salary Not Disclosed", minAnnual: null, maxAnnual: null, frequency: "unknown", weeklyHours: null };
  }

  const symMatch = s.match(/[£$€]/);
  const loc = String(job?.location || "").toLowerCase();
  const cc = String(job?.country_code || "").trim().toUpperCase();
  const isUk = cc === "GB" || cc === "UK" || (!/\bukraine\b/i.test(loc) && /\b(united kingdom|\buk\b|london|manchester|edinburgh|birmingham|bristol|leeds|glasgow)\b/i.test(loc));
  const sym = symMatch ? symMatch[0] : isUk ? "£" : "$";

  const isHourly = /(\/\s*hr\b|\bper\s+hour\b|\bhourly\b|\b\/\s*hour\b)/i.test(s);
  const isMonthly = /(\/\s*mo\b|\bper\s+month\b|\bmonthly\b|\b\/\s*month\b)/i.test(s);

  const tokens = s.match(/\d[\d,]*(?:\.\d+)?\s*[kK]?/g) || [];
  const vals = tokens
    .map((tok) => {
      const hasK = /[kK]$/.test(tok.trim());
      const n = Number(tok.replace(/[kK,\s]/g, ""));
      if (!Number.isFinite(n) || n <= 0) return null;
      return hasK ? n * 1000 : n;
    })
    .filter((n): n is number => n !== null);

  if (vals.length === 0) {
    return { display: s, minAnnual: null, maxAnnual: null, frequency: "unknown", weeklyHours: null };
  }

  const lo = vals[0];
  const hi = vals.length >= 2 && vals[1] >= lo ? vals[1] : lo;
  const fmtMoney = (n: number) => `${sym}${Math.round(n).toLocaleString("en-US")}`;
  const fmtRate = (n: number) => `${sym}${Number.isInteger(n) ? n : n.toFixed(2).replace(/\.00$/, "")}`;

  // Hourly: amount * contractHours * 52 (default 39 hrs/wk for full-time)
  const inferredHourly = !isMonthly && (isHourly || (hi >= 10 && hi <= 350 && !/\b(yr|year|annual)/i.test(s)));
  if (inferredHourly && hi <= 500) {
    const context = `${job?.job_type || ""} ${job?.title || ""} ${String(job?.description || "").slice(0, 2500)}`;
    const isPartTime = /\bpart[-\s]?time\b/i.test(context);
    const explicitHours = extractWeeklyHours(context);
    const weeklyHours = explicitHours ?? (isPartTime ? null : 39);
    const rateLabel = lo === hi ? `${fmtRate(lo)}/hr` : `${fmtRate(lo)} - ${fmtRate(hi)}/hr`;

    if (weeklyHours) {
      const minAnnual = Math.round(lo * weeklyHours * 52);
      const maxAnnual = Math.round(hi * weeklyHours * 52);
      const annualLabel = minAnnual === maxAnnual ? `${fmtMoney(minAnnual)}/yr` : `${fmtMoney(minAnnual)} - ${fmtMoney(maxAnnual)}/yr`;
      const hrsTag = explicitHours ? ` · ${weeklyHours}h/wk` : "";
      return {
        display: `${annualLabel} (${rateLabel}${hrsTag})`,
        minAnnual,
        maxAnnual,
        frequency: "hourly",
        weeklyHours,
      };
    }

    return {
      display: `${rateLabel} (Part-time)`,
      minAnnual: null,
      maxAnnual: null,
      frequency: "hourly",
      weeklyHours: null,
    };
  }

  // Monthly: amount * 12
  if (isMonthly && hi <= 50000) {
    const minAnnual = Math.round(lo * 12);
    const maxAnnual = Math.round(hi * 12);
    const rateLabel = lo === hi ? `${fmtMoney(lo)}/mo` : `${fmtMoney(lo)} - ${fmtMoney(hi)}/mo`;
    const annualLabel = minAnnual === maxAnnual ? `${fmtMoney(minAnnual)}/yr` : `${fmtMoney(minAnnual)} - ${fmtMoney(maxAnnual)}/yr`;
    return {
      display: `${annualLabel} (${rateLabel})`,
      minAnnual,
      maxAnnual,
      frequency: "monthly",
      weeklyHours: null,
    };
  }

  // Already annual
  return {
    display: s,
    minAnnual: Math.round(lo),
    maxAnnual: Math.round(hi),
    frequency: "annual",
    weeklyHours: null,
  };
}
