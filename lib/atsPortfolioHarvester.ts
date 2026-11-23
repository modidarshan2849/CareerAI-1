import { decodeHtmlToCleanText, extractSalaryRangeFromText } from "@/lib/jobDescriptionExtractor";

export type AtsProvider = "greenhouse" | "ashby" | "lever" | "smartrecruiters" | "unknown";

export interface PortfolioCompany {
  company_key: string;
  company_name: string;
  ats_provider: AtsProvider;
  board_slug: string | null;
  discovery_source: string;
  last_synced_at?: string | null;
  is_active?: boolean;
}

export interface HarvestedBoardJob {
  external_id: string;
  title: string;
  company: string;
  location: string;
  url: string;
  description: string;
  salary_range: string | null;
  source: string;
}

const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

export const PORTFOLIO_TABLE_SQL = `
CREATE TABLE IF NOT EXISTS public.company_ats_portfolio (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_key text NOT NULL UNIQUE,
  company_name text NOT NULL,
  ats_provider text NOT NULL DEFAULT 'unknown',
  board_slug text,
  discovery_source text NOT NULL DEFAULT 'seed',
  last_synced_at timestamptz,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_company_ats_portfolio_sync
  ON public.company_ats_portfolio (is_active, last_synced_at NULLS FIRST);
`.trim();

export function normalizeCompanyKey(name: string): string {
  return (name || "")
    .toLowerCase()
    .replace(/\b(inc|llc|ltd|corp|corporation|company|co|group|holdings|plc|technologies|labs|hq)\b\.?/gi, " ")
    .replace(/[^a-z0-9]+/g, "")
    .trim();
}

export function generateSlugCandidates(companyName: string): string[] {
  const cleaned = (companyName || "")
    .toLowerCase()
    .replace(/\b(inc|llc|ltd|corp|corporation|company|co|group|holdings|plc|technologies|labs|hq)\b\.?/gi, " ")
    .replace(/&/g, " and ")
    .trim();

  const hyphenated = cleaned.replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  const compact = cleaned.replace(/[^a-z0-9]+/g, "");
  const firstWord = cleaned.split(/[^a-z0-9]+/).filter(Boolean)[0] || "";

  return Array.from(new Set([hyphenated, compact, firstWord].filter((s) => s.length >= 2)));
}

export function inferAtsFromUrl(rawUrl?: string | null): { provider: AtsProvider; slug: string } | null {
  if (!rawUrl) return null;
  try {
    const u = new URL(rawUrl);
    const host = u.hostname.toLowerCase();
    const parts = u.pathname.split("/").filter(Boolean);

    if ((host === "boards.greenhouse.io" || host === "job-boards.greenhouse.io") && parts[0]) {
      return { provider: "greenhouse", slug: parts[0] };
    }
    if (host === "jobs.ashbyhq.com" && parts[0]) {
      return { provider: "ashby", slug: parts[0] };
    }
    if (host === "jobs.lever.co" && parts[0]) {
      return { provider: "lever", slug: parts[0] };
    }
    if (host === "jobs.smartrecruiters.com" && parts[0]) {
      return { provider: "smartrecruiters", slug: parts[0] };
    }
  } catch {
    return null;
  }
  return null;
}

async function probeGreenhouseSlug(slug: string): Promise<boolean> {
  try {
    const res = await fetch(`https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(slug)}/jobs`, {
      headers: { "User-Agent": UA, Accept: "application/json" },
      signal: AbortSignal.timeout(3000),
    });
    if (!res.ok) return false;
    const data = await res.json().catch(() => null);
    return Array.isArray(data?.jobs);
  } catch {
    return false;
  }
}

async function probeAshbySlug(slug: string): Promise<boolean> {
  try {
    const res = await fetch(`https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(slug)}`, {
      headers: { "User-Agent": UA, Accept: "application/json" },
      signal: AbortSignal.timeout(3000),
    });
    if (!res.ok) return false;
    const data = await res.json().catch(() => null);
    return Array.isArray(data?.jobs);
  } catch {
    return false;
  }
}

async function probeLeverSlug(slug: string): Promise<boolean> {
  try {
    const res = await fetch(`https://api.lever.co/v0/postings/${encodeURIComponent(slug)}?mode=json`, {
      headers: { "User-Agent": UA, Accept: "application/json" },
      signal: AbortSignal.timeout(3000),
    });
    if (!res.ok) return false;
    const data = await res.json().catch(() => null);
    return Array.isArray(data);
  } catch {
    return false;
  }
}

export async function resolveCompanyAtsBoard(
  companyName: string,
  hintUrl?: string | null
): Promise<{ provider: AtsProvider; slug: string | null }> {
  const fromUrl = inferAtsFromUrl(hintUrl);
  if (fromUrl) {
    return { provider: fromUrl.provider, slug: fromUrl.slug };
  }

  const candidates = generateSlugCandidates(companyName).slice(0, 3);
  for (const slug of candidates) {
    const [gh, ash, lev] = await Promise.all([
      probeGreenhouseSlug(slug),
      probeAshbySlug(slug),
      probeLeverSlug(slug),
    ]);
    if (gh) return { provider: "greenhouse", slug };
    if (ash) return { provider: "ashby", slug };
    if (lev) return { provider: "lever", slug };
  }

  return { provider: "unknown", slug: null };
}

export async function harvestBoardJobs(
  company: PortfolioCompany
): Promise<{ ok: boolean; jobs: HarvestedBoardJob[] }> {
  if (!company.board_slug || company.ats_provider === "unknown") {
    return { ok: false, jobs: [] };
  }

  const sourceLabel =
    company.discovery_source === "linkedin"
      ? `ATS Portfolio (LinkedIn: ${company.ats_provider})`
      : `ATS Portfolio (${company.ats_provider})`;

  try {
    if (company.ats_provider === "greenhouse") {
      const res = await fetch(
        `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(company.board_slug)}/jobs?content=true`,
        { headers: { "User-Agent": UA, Accept: "application/json" }, signal: AbortSignal.timeout(5500) }
      );
      if (!res.ok) return { ok: false, jobs: [] };
      const data = await res.json().catch(() => null);
      const list = Array.isArray(data?.jobs) ? data.jobs : [];
      const jobs: HarvestedBoardJob[] = [];
      for (const j of list) {
        if (!j?.title || !j?.absolute_url) continue;
        const cleanDesc = decodeHtmlToCleanText(j.content || "");
        const loc = typeof j.location?.name === "string" ? j.location.name : "United States";
        const urlWithSource =
          company.discovery_source === "linkedin"
            ? appendSourceParam(String(j.absolute_url), "LinkedIn")
            : String(j.absolute_url);
        jobs.push({
          external_id: String(j.id || urlWithSource),
          title: String(j.title).trim(),
          company: company.company_name,
          location: loc,
          url: urlWithSource,
          description: cleanDesc.slice(0, 15000),
          salary_range: extractSalaryRangeFromText(cleanDesc),
          source: sourceLabel,
        });
      }
      return { ok: true, jobs };
    }

    if (company.ats_provider === "ashby") {
      const res = await fetch(
        `https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(company.board_slug)}`,
        { headers: { "User-Agent": UA, Accept: "application/json" }, signal: AbortSignal.timeout(5500) }
      );
      if (!res.ok) return { ok: false, jobs: [] };
      const data = await res.json().catch(() => null);
      const list = Array.isArray(data?.jobs) ? data.jobs : [];
      const jobs: HarvestedBoardJob[] = [];
      for (const j of list) {
        const rawApply = String(j?.jobUrl || j?.applyUrl || "");
        if (!j?.title || !rawApply) continue;
        const cleanDesc = decodeHtmlToCleanText(j.descriptionPlain || j.descriptionHtml || "");
        const loc = typeof j.location === "string" ? j.location : String(j.locationName || "United States");
        const urlWithSource =
          company.discovery_source === "linkedin" ? appendSourceParam(rawApply, "LinkedIn") : rawApply;
        jobs.push({
          external_id: String(j.id || urlWithSource),
          title: String(j.title).trim(),
          company: company.company_name,
          location: loc,
          url: urlWithSource,
          description: cleanDesc.slice(0, 15000),
          salary_range: extractSalaryRangeFromText(cleanDesc),
          source: sourceLabel,
        });
      }
      return { ok: true, jobs };
    }

    if (company.ats_provider === "lever") {
      const res = await fetch(
        `https://api.lever.co/v0/postings/${encodeURIComponent(company.board_slug)}?mode=json`,
        { headers: { "User-Agent": UA, Accept: "application/json" }, signal: AbortSignal.timeout(5500) }
      );
      if (!res.ok) return { ok: false, jobs: [] };
      const list = await res.json().catch(() => null);
      if (!Array.isArray(list)) return { ok: false, jobs: [] };
      const jobs: HarvestedBoardJob[] = [];
      for (const j of list) {
        const rawApply = String(j?.hostedUrl || j?.applyUrl || "");
        if (!j?.text || !rawApply) continue;
        const cleanDesc = decodeHtmlToCleanText(j.descriptionPlain || j.description || "");
        const loc = typeof j.categories?.location === "string" ? j.categories.location : "United States";
        const urlWithSource =
          company.discovery_source === "linkedin" ? appendSourceParam(rawApply, "LinkedIn") : rawApply;
        jobs.push({
          external_id: String(j.id || urlWithSource),
          title: String(j.text).trim(),
          company: company.company_name,
          location: loc,
          url: urlWithSource,
          description: cleanDesc.slice(0, 15000),
          salary_range: extractSalaryRangeFromText(cleanDesc),
          source: sourceLabel,
        });
      }
      return { ok: true, jobs };
    }
  } catch {
    return { ok: false, jobs: [] };
  }

  return { ok: false, jobs: [] };
}

function appendSourceParam(rawUrl: string, sourceValue: string): string {
  try {
    const u = new URL(rawUrl);
    if (!u.searchParams.has("source")) {
      u.searchParams.set("source", sourceValue);
    }
    return u.toString();
  } catch {
    return rawUrl;
  }
}
