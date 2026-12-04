export interface JobSlugInput {
  id: string | number;
  title?: string | null;
  company?: string | null;
}

export function sanitizeJobTitle(rawTitle?: string | null): string {
  if (!rawTitle) return "Open Role";
  return rawTitle
    .replace(/\$[\d,]+(?:\s*[-–]\s*\$[\d,]+)?(?:\s*\/?\s*(?:yr|year|hr|hour))?/gi, "")
    .replace(/\((?:remote|hybrid|on-?site|urgent|hiring now|new)[^)]*\)/gi, "")
    .replace(/\s{2,}/g, " ")
    .replace(/^[-–|:\s]+|[-–|:\s]+$/g, "")
    .trim() || "Open Role";
}

export function slugifySegment(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 65);
}

export function buildJobSlug(job: JobSlugInput): string {
  const cleanTitle = sanitizeJobTitle(job.title);
  const company = job.company || "company";
  const titlePart = slugifySegment(cleanTitle);
  const companyPart = slugifySegment(company);
  const encodedId = encodeURIComponent(String(job.id));
  return `${titlePart}-at-${companyPart}--${encodedId}`;
}

export function extractJobIdFromSlug(slug: string): string {
  const sep = slug.lastIndexOf("--");
  if (sep === -1) return decodeURIComponent(slug);
  return decodeURIComponent(slug.slice(sep + 2));
}


export function buildCompanySlug(company: string): string {
  return (company || "employer")
    .toLowerCase()
    .replace(/&/g, "and")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "") || "employer";
}
