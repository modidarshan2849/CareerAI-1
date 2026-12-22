import { isDirectJobLandingUrl } from "@/lib/jobValidator";

export interface RawJobInput {
  id?: string | number;
  title?: string | null;
  company?: string | null;
  location?: string | null;
  work_mode?: string | null;
  job_type?: string | null;
  sponsorship_status?: string | null;
  source?: string | null;
  url?: string | null;
  salary_range?: string | null;
  description?: string | null;
  is_active?: boolean | null;
}

export const GC_CITIZEN_STRICT_RX =
  /\b(u\.?s\.?\s*citizen(?:s|ship)?\s*(?:is\s+|are\s+)?(?:only|required|mandatory)|united\s+states\s+citizen(?:s|ship)?\s*(?:is\s+|are\s+)?(?:only|required|mandatory)|must\s+be\s+(?:a\s+)?(?:u\.?s\.?|united\s+states)\s*citizen|must\s+(?:possess|hold|have)\s+(?:u\.?s\.?|united\s+states)\s*citizenship|only\s+(?:u\.?s\.?|united\s+states)\s*citizens|u\.?s\.?\s*person(?:s)?\s+(?:only|required|as\s+defined\s+by\s+(?:itar|ear|22\s*cfr))|green\s*card\s*(?:only|required|holder)|(?:lawful\s+)?permanent\s+resident(?:s)?\s*(?:is\s+)?(?:only|required)|(?:no|without|not\s+able\s+to|unable\s+to|cannot|can\s*not|will\s+not|does\s+not|do\s+not)\s+(?:offer\s+|provide\s+)?(?:current\s+or\s+future\s+)?(?:visa\s+|work\s+|h[- ]?1b\s+)?sponsor(?:ship)?|not\s+eligible\s+for\s+(?:visa\s+|work\s+)?sponsorship|without\s+(?:current\s+or\s+future\s+)?(?:visa\s+)?sponsorship|(?:active|current|must\s+obtain|ability\s+to\s+obtain|eligible\s+for|possession\s+of)\s+(?:a\s+|an\s+)?(?:u\.?s\.?\s*)?(?:security\s+clearance|public\s+trust|ts\/sci|top\s+secret|secret\s+clearance|secret\b(?!\s*(?:manager|management|key|vault|rotation)))|security\s+clearance\s*(?:is\s+)?(?:required|active|mandatory)|clearance\s+required|public\s+trust\s*(?:clearance|suitability|background)?|ts\/sci|secret\s+clearance|top\s+secret\s*(?:clearance|sci)?|itar\s+(?:restricted|compliance|compliant|controlled|regulations|export)|export\s+control(?:led|s)?\s+under\s+(?:itar|ear)|air\s+force\s+civilian|u\.?s\.?\s*government\s+(?:space\s+technology\s+)?export\s+regulations|export\s+control(?:led|s)?\s+(?:laws?|regulations?)|8\s*u\.?s\.?c\.?\s*1324b)\b/i;

const EEO_AND_NEGATED_CLEARANCE_RX =
  /(?:without\s+regard\s+to|regardless\s+of)\s+[^.\n]{0,240}|(?:no|not|without)\s+(?:a\s+)?(?:u\.?s\.?\s*)?(?:security\s+)?clearance(?:\s+is)?\s+required|security\s+clearance\s+is\s+not\s+required|does\s+not\s+require\s+(?:a\s+)?(?:u\.?s\.?\s*)?(?:security\s+)?clearance/gi;

const SPONSORSHIP_FRIENDLY_RX =
  /\b(visa\s+sponsorship\s+(?:is\s+)?available|will\s+sponsor\s+(?:h[- ]?1b|visas?)|h[- ]?1b\s+sponsorship\s+(?:is\s+)?available|relocation\s+support\s+and\s+visa\s+sponsorship|sponsorship\s+friendly|we\s+(?:do\s+)?sponsor\s+(?:h[- ]?1b|work\s+)?visas?|visa\s+sponsorship:\s*we\s+(?:do\s+)?sponsor|able\s+to\s+sponsor\s+(?:h[- ]?1b|work\s+)?visas?)\b/i;

export function normalizeJobTitle(raw?: string | null): string {
  if (!raw || typeof raw !== "string") return "";
  let t = raw
    .replace(/\[req[^\]]*\]|\(req[^)]*\)/gi, "")
    .replace(/\s+/g, " ")
    .trim();
  t = t.replace(/\bAl(?=\s+(Software|Data|ML|Machine|Cloud|Platform|Product|Systems)\b)/g, "AI");
  return t;
}

export function isInvalidOrMismatchedJobUrl(row: Pick<RawJobInput, "company" | "title" | "url">): boolean {
  const raw = (row.url || "").trim();
  if (!raw || /\s/.test(raw)) return true;

  let parsed: URL;
  try {
    parsed = new URL(raw);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return true;
  } catch {
    return true;
  }

  if ((raw.match(/\?/g) || []).length > 1) return true;
  if (/\/SearchJobs\//i.test(parsed.pathname)) return true;

  const company = (row.company || "").toLowerCase();
  if (company.includes("deloitte") && !parsed.hostname.includes("deloitte")) {
    return true;
  }

  if (!isDirectJobLandingUrl(raw, row.company || "", row.title || "")) {
    return true;
  }

  return false;
}


export function isUkJobLocation(location?: string | null, countryCode?: string | null): boolean {
  const cc = String(countryCode || "").trim().toUpperCase();
  if (cc === "GB" || cc === "UK") return true;
  const loc = String(location || "").toLowerCase();
  if (/\bukraine\b/i.test(loc)) return false;
  return /\b(united kingdom|\buk\b|london|manchester|edinburgh|birmingham|bristol|leeds|glasgow|cambridge|oxford|england|scotland|wales)\b/i.test(loc);
}

export function localizeSalaryCurrency(
  rawSalary?: string | null,
  location?: string | null,
  countryCode?: string | null
): string {
  const s = String(rawSalary || "").trim();
  if (!s) return "";
  if (/^(salary\s+not\s+disclosed|not\s+available|not\s+specified|n\/a|none|—|-)$/i.test(s)) {
    return s;
  }
  const isUk = isUkJobLocation(location, countryCode);
  const targetSym = isUk ? "£" : "$";
  const otherSym = isUk ? "\$" : "£";

  // Replace leading/inline currency symbols with the country's target symbol (£ for UK, $ for US)
  let out = s.replace(new RegExp(otherSym, "g"), targetSym);
  if (/^\d/.test(out)) {
    out = targetSym + out;
  }
  if (/^£0\s*-\s*£0$|^\$0\s*-\s*\$0$/.test(out)) {
    return "Salary Not Disclosed";
  }
  return out;
}

export function repairSalaryRange(sal: string | null | undefined, desc?: string | null): string | null {
  let raw = String(sal || "").replace(/\s*[\r\n]+\s*/g, " ").trim();
  if (!raw) return null;
  raw = raw
    .replace(/(\$[0-9,]+(?:\.\d+)?(?:\s*[kK])?)\s*([-–—])\s*([0-9][0-9,]+(?:\.\d+)?(?:\s*[kK])?)/g, (_, a, d, b) => a + " " + d + " $" + b)
    .replace(/(£[0-9,]+(?:\.\d+)?(?:\s*[kK])?)\s*([-–—])\s*([0-9][0-9,]+(?:\.\d+)?(?:\s*[kK])?)/g, (_, a, d, b) => a + " " + d + " £" + b);
  const badUpperRe = /([£$][\d,]+(?:\.\d+)?(?:\s*[kK])?)\s*(?:[-–—]|to)\s*[£$]?((?<![0-9.,])(?:[1-9]|[1-9][0-9]|[1-9][0-9]{2})(?![0-9.,kKmM]))(?:\.00)?\b/i;
  if (badUpperRe.test(raw)) {
    const descStr = String(desc || "").replace(/\s*[\r\n]+\s*/g, " ");
    const rangeMatch = descStr.match(/([£$][\d,]+(?:\.\d+)?(?:\s*[kK])?)\s*(?:[-–—]|to)\s*([£$]?[\d,]{4,}(?:\.\d+)?|[£$]?\d+(?:\.\d+)?\s*[kK])/i);
    if (rangeMatch) {
      const sym = rangeMatch[1].trim().startsWith("£") ? "£" : "$";
      const hi = rangeMatch[2].trim();
      return rangeMatch[1].trim() + " - " + (/^[£$]/.test(hi) ? hi : sym + hi);
    }
    return raw.replace(badUpperRe, (_, lo) => lo + "+");
  }
  return raw;
}

export function extractOrFallbackSalary(
  currentSalary?: string | null,
  description?: string | null,
  location?: string | null,
  countryCode?: string | null
): string {
  const country = detectJobCountry(location, countryCode);
  const sym = country === "UK" ? "£" : "$";
  const existing = (repairSalaryRange(currentSalary, description) || "").trim();
  if (existing && !/^(salary\s+not\s+disclosed|not\s+available|not\s+specified|n\/a|none)$/i.test(existing)) {
    return existing;
  }
  if (description && typeof description === "string") {
    const cleanDesc = description
      .replace(/&mdash;|&#8212;|&#x2014;/gi, " - ")
      .replace(/&ndash;|&#8211;|&#x2013;/gi, " - ")
      .replace(/<[^>]+>/g, " ");

    const rangeMatch = cleanDesc.match(
      /(\$[\d,]+(?:\.\d{2})?\s*(?:k|K)?\s*(?:-|–|—|\bto\b)\s*\$?[\d,]+(?:\.\d{2})?\s*(?:k|K)?(?:\s*(?:per\s+year|\/?yr|annually|\/?hr|per\s+hour))?)/i
    );
    if (rangeMatch) {
      const nums = rangeMatch[1].match(/[\d,]+/g)?.map((n) => parseInt(n.replace(/,/g, ""), 10)) || [];
      if (nums.length >= 2 && nums[0] >= 25 && nums[1] >= nums[0]) {
        return applyCurrencyForCountry(rangeMatch[1].replace(/\s+/g, " ").trim().replace(/^[$£]?/, sym), country);
      }
    }

    const singleMatch = cleanDesc.match(
      /(?:base\s+salary|annual\s+salary|compensation|pay\s+range)[^$]{0,25}(\$[\d,]{2,3}(?:,\d{3})+(?:\s*(?:per\s+year|\/?yr|annually))?|\$\d{2,3}[kK]\+?)/i
    );
    if (singleMatch) return applyCurrencyForCountry(singleMatch[1].trim(), country);
  }
  return applyCurrencyForCountry(existing || "Salary Not Disclosed", country);
}

export function inferJobType(
  currentType?: string | null,
  title?: string | null,
  description?: string | null
): "Full-time" | "Part-time" | "Contract" | "Internship" {
  const t = (title || "").trim();
  const d = (description || "").slice(0, 3000);
  if (/\b(intern|internship|co-op|summer\s+analyst|student\s+trainee)\b/i.test(t)) return "Internship";
  if (/\b(contract|contractor|c2c|corp-to-corp|w2\s+contract|1099|temp|temporary)\b/i.test(t)) return "Contract";
  if (/\bpart[-\s]?time\b/i.test(t)) return "Part-time";

  const cur = (currentType || "").trim();
  if (/^intern/i.test(cur)) return "Internship";
  if (/^contract|^c2c|^w2|^temp/i.test(cur)) return "Contract";
  if (/^part[-\s]?time\b/i.test(cur)) return "Part-time";
  if (/^full[-\s]?time/i.test(cur)) return "Full-time";

  if (/\b(employment\s+type|job\s+type|schedule)\s*[:\-]?\s*part[-\s]?time\b/i.test(d)) return "Part-time";
  if (/\b(employment\s+type|job\s+type|contract\s+duration)\s*[:\-]?\s*(contract|temporary)\b/i.test(d)) return "Contract";
  if (/\b(employment\s+type|job\s+type)\s*[:\-]?\s*internship\b/i.test(d)) return "Internship";

  return "Full-time";
}

export function inferSponsorshipStatus(
  currentStatus?: string | null,
  title?: string | null,
  description?: string | null,
  source?: string | null
): string {
  const cur = (currentStatus || "").trim();
  const sanitizedText = `${title || ""} ${cur} ${description || ""} ${source || ""}`.replace(EEO_AND_NEGATED_CLEARANCE_RX, " ");

  if (
    /usajobs|federal/i.test(source || "") ||
    /us\s*citizen|gc\s*\/\s*citizen|no\s*sponsorship|green\s*card/i.test(cur) ||
    GC_CITIZEN_STRICT_RX.test(sanitizedText)
  ) {
    return "GC / Citizen Required";
  }
  if (/sponsorship\s+friendly/i.test(cur) || SPONSORSHIP_FRIENDLY_RX.test(sanitizedText)) {
    return "Sponsorship Friendly";
  }
  return "Not Specified";
}

export function extractWorkdaySlugTitle(url?: string | null): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    if (!parsed.hostname.includes("myworkdayjobs.com")) return null;
    const match = parsed.pathname.match(/\/job\/(?:[^/]+\/)?([A-Za-z0-9-]+?)(?:_[A-Za-z0-9-]+)?$/);
    if (!match) return null;
    const words = match[1]
      .split("-")
      .filter(Boolean)
      .map((w) => (/^(ai|ml|bi|aws|gcp|sql|etl|usa|it|hr|vp|svp|evp)$/i.test(w) ? w.toUpperCase() : w[0].toUpperCase() + w.slice(1)));
    const candidate = words.join(" ").trim();
    return candidate.length >= 6 ? candidate : null;
  } catch {
    return null;
  }
}

export function normalizeWorkMode(
  currentMode?: string | null,
  title?: string | null,
  location?: string | null
): "Remote" | "Hybrid" | "On-site" {
  const t = (title || "").trim();
  const loc = (location || "").trim();
  const cur = (currentMode || "").trim();
  if (/\bremote\b/i.test(t) && !/\bhybrid\b/i.test(t)) return "Remote";
  if (/^remote$/i.test(cur) || /\b(100%\s*remote|fully\s*remote|remote\s*-\s*us|united states\s*\(remote\))\b/i.test(`${cur} ${loc}`)) return "Remote";
  if (/hybrid/i.test(`${cur} ${t} ${loc}`)) return "Hybrid";
  return "On-site";
}

export function sanitizeAndValidateJob<T extends RawJobInput>(job: T): T {
  if (isInvalidOrMismatchedJobUrl(job)) {
    return { ...job, is_active: false };
  }

  let cleanTitle = normalizeJobTitle(job.title) || job.title || "Open Role";
  const wdSlugTitle = extractWorkdaySlugTitle(job.url);
  if (wdSlugTitle) {
    const tLow = cleanTitle.toLowerCase();
    const sLow = wdSlugTitle.toLowerCase();
    if ((tLow.includes("analyst") && sLow.includes("scientist")) || (tLow.includes("scientist") && sLow.includes("analyst"))) {
      cleanTitle = wdSlugTitle;
    }
  }

  const repairedRawSalary = repairSalaryRange(job.salary_range, job.description);
  const cleanSalary = localizeSalaryCurrency(extractOrFallbackSalary(repairedRawSalary, job.description, job.location, (job as any).country_code), job.location, (job as any).country_code);
  const cleanJobType = inferJobType(job.job_type, cleanTitle, job.description);
  const cleanSponsorship = inferSponsorshipStatus(job.sponsorship_status, cleanTitle, job.description, `${job.source || ""} ${(job as any).company || ""}`.trim());
  const cleanWorkMode = normalizeWorkMode(job.work_mode, cleanTitle, job.location);

  let cleanDescription = (job.description || "").trim();
  if (cleanDescription.length < 40) {
    const coStr = (job.company || "Verified Employer").trim();
    const locStr = (job.location || job.work_mode || "United States").trim();
    const visaStr = cleanSponsorship !== "Not Specified" ? ` Sponsorship/eligibility: ${cleanSponsorship}.` : "";
    cleanDescription = `${cleanTitle} opportunity with ${coStr} (${locStr}).${visaStr} Visit the direct employer application link for full role responsibilities and qualifications.`;
  }

  return {
    ...job,
    title: cleanTitle,
    salary_range: cleanSalary,
    job_type: cleanJobType,
    sponsorship_status: cleanSponsorship,
    work_mode: cleanWorkMode,
    description: cleanDescription,
  };
}

export type SupportedJobCountry = "USA" | "UK";

const UK_LOCATION_RX =
  /\b(united\s+kingdom|\buk\b|england|scotland|wales|northern\s+ireland|london|manchester|birmingham|edinburgh|bristol|leeds|glasgow|cambridge|oxford|belfast|cardiff|newcastle|sheffield|nottingham|liverpool|reading|brighton)\b/i;

export function detectJobCountry(
  location?: string | null,
  countryCode?: string | null
): SupportedJobCountry {
  const cc = String(countryCode || "").trim().toUpperCase();
  if (cc === "UK" || cc === "GB" || cc === "GBR") return "UK";
  const loc = String(location || "").trim();
  if (loc && UK_LOCATION_RX.test(loc)) return "UK";
  return "USA";
}

export function applyCurrencyForCountry(
  salary: string,
  country: SupportedJobCountry
): string {
  const trimmed = String(salary || "").trim();
  if (!trimmed || /^(salary\s+not\s+disclosed|not\s+available|not\s+specified|n\/a|none)$/i.test(trimmed)) {
    return "Salary Not Disclosed";
  }
  if (country === "UK") {
    return trimmed.replace(/\$/g, "£");
  }
  return trimmed.replace(/£/g, "$");
}


const GB_LOCATION_RX = /\b(united kingdom|uk|u\.k\.|great britain|england|scotland|wales|northern ireland|london|manchester|edinburgh|bristol|birmingham|leeds|glasgow|cambridge|oxford)\b/i;
const US_EXPLICIT_RX = /\b(united states|u\.s\.a\.|usa|us remote|remote\s*-\s*us|remote\s*\(us\)|washington,\s*dc|new york|san francisco|los angeles|seattle|austin|chicago|boston|atlanta|denver|virginia|california|texas)\b/i;

export function resolveStrictCountry(location?: string | null, workMode?: string | null, existingCountry?: string | null): "US" | "GB" | "OTHER" {
  const loc = String(location || "").trim();
  const mode = String(workMode || "").trim();
  const combined = `${loc} ${mode}`.trim();

  if (GB_LOCATION_RX.test(combined)) return "GB";
  if (US_EXPLICIT_RX.test(combined) || /,\s*(AL|AK|AZ|AR|CA|CO|CT|DE|FL|GA|HI|ID|IL|IN|IA|KS|KY|LA|ME|MD|MA|MI|MN|MS|MO|MT|NE|NV|NH|NJ|NM|NY|NC|ND|OH|OK|OR|PA|RI|SC|SD|TN|TX|UT|VT|VA|WA|WV|WI|DC)\b/.test(loc)) {
    return "US";
  }
  if (existingCountry === "GB" || existingCountry === "US") return existingCountry;
  return "US";
}
