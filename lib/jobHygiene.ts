export interface RawJobInput {
  id?: string | number;
  title?: string | null;
  company?: string | null;
  location?: string | null;
  work_mode?: string | null;
  sponsorship_status?: string | null;
  url?: string | null;
  salary_range?: string | null;
  description?: string | null;
  is_active?: boolean | null;
}

export function normalizeJobTitle(raw?: string | null): string {
  if (!raw || typeof raw !== "string") return "";
  let t = raw
    .replace(/\[req[^\]]*\]|\(req[^)]*\)/gi, "")
    .replace(/\s+/g, " ")
    .trim();
  t = t.replace(/\bAl(?=\s+(Software|Data|ML|Machine|Cloud|Platform|Product|Systems)\b)/g, "AI");
  return t;
}

export function isInvalidOrMismatchedJobUrl(row: Pick<RawJobInput, "company" | "url">): boolean {
  const raw = (row.url || "").trim();
  if (!raw || /\s/.test(raw)) return true;

  let parsed: URL;
  try {
    parsed = new URL(raw);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return true;
  } catch {
    return true;
  }

  // Malformed query string with duplicate '?'
  if ((raw.match(/\?/g) || []).length > 1) return true;

  // Generic search directory path instead of a direct job requisition
  if (/\/SearchJobs\//i.test(parsed.pathname)) return true;

  // Employer domain mismatch guard
  const company = (row.company || "").toLowerCase();
  if (company.includes("deloitte") && !parsed.hostname.includes("deloitte")) {
    return true;
  }

  return false;
}

export function extractOrFallbackSalary(
  currentSalary?: string | null,
  description?: string | null
): string {
  if (currentSalary && currentSalary.trim()) return currentSalary.trim();
  if (description && typeof description === "string") {
    const rangeMatch = description.match(
      /(\$[\d,]+(?:\.\d{2})?\s*(?:k|K)?\s*(?:-|–|to)\s*\$?[\d,]+(?:\.\d{2})?\s*(?:k|K)?(?:\s*(?:per\s+year|\/yr|annually|\/hr|per\s+hour))?)/i
    );
    if (rangeMatch) return rangeMatch[1].replace(/\s+/g, " ").trim();

    const singleMatch = description.match(
      /(\$[\d,]{2,3}(?:,\d{3})+(?:\s*(?:per\s+year|\/yr|annually))?|\$\d{2,3}[kK]\+?)/
    );
    if (singleMatch) return singleMatch[1].trim();
  }
  return "Salary Not Disclosed";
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
  const cleanSalary = extractOrFallbackSalary(job.salary_range, job.description);

  let cleanDescription = (job.description || "").trim();
  if (cleanDescription.length < 40) {
    const coStr = (job.company || "Verified Employer").trim();
    const locStr = (job.location || job.work_mode || "United States").trim();
    const visaStr = job.sponsorship_status ? ` Sponsorship/eligibility: ${job.sponsorship_status}.` : "";
    cleanDescription = `${cleanTitle} opportunity with ${coStr} (${locStr}).${visaStr} Visit the direct employer application link for full role responsibilities and qualifications.`;
  }

  return {
    ...job,
    title: cleanTitle,
    salary_range: cleanSalary,
    description: cleanDescription
  };
}

