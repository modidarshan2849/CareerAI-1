import { extractAshbyCompensation, isUuidOrHexJunk, cleanDescriptionMarkdown } from "./gateHardening";
import { resolveCatalogCountry } from "./unifiedCatalog";
import { appendJobsToDeltaBuffer } from "./jobsFailoverLane";
import { isValidJobMetadata } from "@/lib/jobValidator";
import crypto from "node:crypto";
import seedPortfolioJson from "@/data/ats-portfolio.json";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";
import { decodeHtmlToCleanText, extractSalaryRangeFromText } from "@/lib/jobDescriptionExtractor";
import { extractAtsSalary, canonicalizeAtsUrl } from "./atsSalaryExtractor";

export type AtsProvider = "greenhouse" | "ashby" | "lever" | "smartrecruiters" | "workday" | "workable" | "jibe" | "unknown";

export interface PortfolioCompany {
  company_key: string;
  company_name: string;
  ats_provider: AtsProvider;
  board_slug: string | null;
  discovery_source: string;
  last_synced_at?: string | null;
  is_active?: boolean;
  consecutive_failures?: number;
  next_retry_at?: string | null;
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
    const res = await fetch(`https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(slug)}/jobs?pay_transparency=true`, {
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
    const res = await fetch(`https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(slug)}?includeCompensation=true`, {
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
): Promise<{ ok: boolean; jobs: HarvestedBoardJob[]; error?: string }> {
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
        `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(company.board_slug)}/jobs?content=true&pay_transparency=true`,
        { headers: { "User-Agent": UA, Accept: "application/json" }, signal: AbortSignal.timeout(5500) }
      ).catch(() => null);
      if (!res) return { ok: false, jobs: [], error: "greenhouse timeout" };
      if (!res.ok) return { ok: false, jobs: [], error: `greenhouse HTTP ${res.status}` };
      const data = await res.json().catch(() => null);
      const list = Array.isArray(data?.jobs) ? data.jobs : [];
      const jobs: HarvestedBoardJob[] = [];
      for (const j of list) {
        if (!j?.title || !j?.absolute_url) continue;
        const cleanDesc = decodeHtmlToCleanText(j.content || "");
        const loc = typeof j.location?.name === "string" ? j.location.name : "United States";
        const urlWithSource = canonicalizeAtsUrl(String(j.absolute_url));
        jobs.push({
          external_id: String(j.id || urlWithSource),
          title: String(j.title).trim(),
          company: company.company_name,
          location: loc,
          url: urlWithSource,
          description: cleanDesc.slice(0, 15000),
          salary_range: (() => {
            if (Array.isArray(j?.pay_input_ranges)) {
              const pr = j.pay_input_ranges.find((p: any) => p?.min_cents && p?.max_cents);
              if (pr) {
                const sym = pr.currency_type === "GBP" ? "£" : pr.currency_type === "EUR" ? "€" : "$";
                return `${sym}${Math.round(pr.min_cents / 100).toLocaleString("en-US")} - ${sym}${Math.round(pr.max_cents / 100).toLocaleString("en-US")}`;
              }
            }
            return extractAtsSalary({ provider: "greenhouse", payload: j, fallbackText: cleanDesc }) || extractSalaryRangeFromText(cleanDesc);
          })(),
          source: sourceLabel,
        });
      }
      return { ok: true, jobs };
    }

    if (company.ats_provider === "smartrecruiters") {
      const res = await fetch(
        `https://api.smartrecruiters.com/v1/companies/${encodeURIComponent(company.board_slug)}/postings?limit=100`,
        { headers: { "User-Agent": UA, Accept: "application/json" }, signal: AbortSignal.timeout(6500) }
      );
      if (!res.ok) return { ok: false, jobs: [] };
      const data = await res.json().catch(() => null);
      const list = (Array.isArray(data?.content) ? data.content : []).slice(0, 100);
      const jobs: HarvestedBoardJob[] = [];
      let srDetailFetches = 0;
      for (const j of list) {
        if (!j?.id || !j?.name) continue;
        const jobUrl = `https://jobs.smartrecruiters.com/${company.board_slug}/${j.id}`;
        const locParts = [j.location?.city, j.location?.region, j.location?.country].filter(Boolean);
        const loc = locParts.length > 0 ? locParts.join(", ") : "United States";
        const combinedPre = `${j.name} ${loc}`;
        if (!isUkBoardLocation(loc) && NON_US_RX.test(combinedPre)) continue;
        if (EXCLUDE_ROLE_RX.test(String(j.name))) continue;
        if (srDetailFetches >= 5) continue;
        srDetailFetches += 1;
        const detailRes = await fetch(
          `https://api.smartrecruiters.com/v1/companies/${encodeURIComponent(company.board_slug)}/postings/${encodeURIComponent(j.id)}`,
          { headers: { "User-Agent": UA, Accept: "application/json" }, signal: AbortSignal.timeout(4500) }
        ).catch(() => null);
        const detail = detailRes?.ok ? await detailRes.json().catch(() => null) : null;
        const sec = detail?.jobAd?.sections || {};
        const cleanDesc = decodeHtmlToCleanText(
          [sec.jobDescription?.text || "", sec.qualifications?.text || "", sec.additionalInformation?.text || ""].join("\n\n")
        );
        if (cleanDesc.length < 160) continue;
        jobs.push({
          external_id: String(j.id),
          title: String(j.name).trim(),
          company: company.company_name,
          location: loc,
          url: jobUrl,
          description: cleanDesc.slice(0, 15000),
          salary_range: extractAtsSalary({ provider: "lever", payload: j, fallbackText: cleanDesc }) || extractSalaryRangeFromText(cleanDesc),
          source: sourceLabel,
        });
      }
      return { ok: true, jobs };
    }

    if (company.ats_provider === "jibe") {
      // board_slug format: "careers.spglobal.com" or "mycareer.performancefoodservice.com|performancefoodservice"
      const [jibeHost, sitePrefix] = String(company.board_slug).split("|");
      if (!jibeHost) return { ok: false, jobs: [] };
      const apiBase = `https://${jibeHost.replace(/^https?:\/\//i, "").replace(/\/$/, "")}/api/jobs`;
      const jobs: HarvestedBoardJob[] = [];
      for (let page = 1; page <= 10; page++) {
        const res = await fetch(`${apiBase}?page=${page}&sortBy=relevance&descending=false&internal=false`, {
          headers: { "User-Agent": UA, Accept: "application/json" },
          signal: AbortSignal.timeout(8000),
        }).catch(() => null);
        if (!res || !res.ok) break;
        const data = await res.json().catch(() => null);
        const list = Array.isArray(data?.jobs) ? data.jobs : [];
        if (list.length === 0) break;
        for (const item of list) {
          const d = item?.data || item || {};
          const title = String(d.title || "").trim();
          const reqSlug = String(d.slug || d.req_id || "").trim();
          if (!title || !reqSlug) continue;
          const jobUrl = sitePrefix
            ? `https://${jibeHost}/${encodeURIComponent(sitePrefix)}/jobs/${encodeURIComponent(reqSlug)}`
            : `https://${jibeHost}/jobs/${encodeURIComponent(reqSlug)}`;
          const loc = [d.city, d.state, d.country].filter(Boolean).join(", ") || String(d.full_location || "United States");
          const cleanDesc = decodeHtmlToCleanText(d.description || "");
          jobs.push({
            external_id: String(d.req_id || reqSlug),
            title,
            company: company.company_name,
            location: loc,
            url: jobUrl,
            description: cleanDesc.slice(0, 15000),
            salary_range: extractSalaryRangeFromText(cleanDesc),
            source: sourceLabel,
          });
        }
        if (list.length < 10) break;
      }
      return { ok: jobs.length > 0, jobs };
    }

    if (company.ats_provider === "workable") {
      const res = await fetch(
        `https://apply.workable.com/api/v3/accounts/${encodeURIComponent(company.board_slug)}/jobs`,
        {
          method: "POST",
          headers: { "User-Agent": UA, Accept: "application/json", "Content-Type": "application/json" },
          body: JSON.stringify({ query: "", location: [], department: [], worktype: [], remote: [] }),
          signal: AbortSignal.timeout(8000),
        }
      ).catch(() => null);
      if (!res || !res.ok) return { ok: false, jobs: [] };
      const data = await res.json().catch(() => null);
      const list = Array.isArray(data?.results) ? data.results : [];
      const jobs: HarvestedBoardJob[] = [];
      for (const j of list) {
        if (!j?.title || !j?.shortcode) continue;
        const jobUrl = `https://apply.workable.com/${encodeURIComponent(company.board_slug)}/j/${encodeURIComponent(j.shortcode)}/`;
        const locObj = j.location || {};
        const loc = [locObj.city, locObj.region, locObj.country].filter(Boolean).join(", ") || (j.remote ? "Remote" : "United States");
        jobs.push({
          external_id: String(j.shortcode),
          title: String(j.title).trim(),
          company: company.company_name,
          location: loc,
          url: jobUrl,
          description: "",
          salary_range: null,
          source: sourceLabel,
        });
      }
      return { ok: true, jobs };
    }

    if (company.ats_provider === "workday") {
      const [wdHost, wdSite] = String(company.board_slug).split("|");
      const tenant = wdHost?.split(".")[0];
      if (!wdHost || !wdSite || !tenant) return { ok: false, jobs: [] };
      const cxsBase = `https://${wdHost}/wday/cxs/${tenant}/${wdSite}`;
      const res = await fetch(`${cxsBase}/jobs`, {
        method: "POST",
        headers: { "User-Agent": UA, Accept: "application/json", "Content-Type": "application/json" },
        body: JSON.stringify({ appliedFacets: {}, limit: 50, offset: 0, searchText: "" }),
        signal: AbortSignal.timeout(6500),
      });
      if (!res.ok) return { ok: false, jobs: [] };
      const data = await res.json().catch(() => null);
      const list = Array.isArray(data?.jobPostings) ? data.jobPostings : [];
      const jobs: HarvestedBoardJob[] = [];
      let wdDetailFetches = 0;
      for (const j of list) {
        if (!j?.title || !j?.externalPath) continue;
        const wdLoc = String(j.locationsText || "United States");
        if (!isUkBoardLocation(wdLoc) && NON_US_RX.test(`${j.title} ${wdLoc}`)) continue;
        if (EXCLUDE_ROLE_RX.test(String(j.title))) continue;
        if (wdDetailFetches >= 5) continue;
        wdDetailFetches += 1;
        const detailRes = await fetch(`${cxsBase}${j.externalPath}`, {
          headers: { "User-Agent": UA, Accept: "application/json" },
          signal: AbortSignal.timeout(4500),
        }).catch(() => null);
        const detail = detailRes?.ok ? await detailRes.json().catch(() => null) : null;
        const cleanDesc = decodeHtmlToCleanText(detail?.jobPostingInfo?.jobDescription || "");
        if (cleanDesc.length < 160) continue;
        const jobUrl = `https://${wdHost}/${wdSite}${j.externalPath}`;
        jobs.push({
          external_id: String(j.bulletFields?.[0] || j.externalPath),
          title: String(j.title).trim(),
          company: company.company_name,
          location: String(j.locationsText || "United States"),
          url: jobUrl,
          description: cleanDesc.slice(0, 15000),
          salary_range: extractSalaryRangeFromText(cleanDesc),
          source: sourceLabel,
        });
      }
      return { ok: true, jobs };
    }

    if (company.ats_provider === "ashby") {
      const res = await fetch(
        `https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(company.board_slug)}?includeCompensation=true`,
        { headers: { "User-Agent": UA, Accept: "application/json" }, signal: AbortSignal.timeout(5500) }
      );
      if (!res.ok) return { ok: false, jobs: [] };
      const data = await res.json().catch(() => null);
      const list = Array.isArray(data?.jobs) ? data.jobs : [];
      const jobs: HarvestedBoardJob[] = [];
      for (const j of list) {
        const rawApply = String(j?.jobUrl || j?.applyUrl || "");
        if (!j?.title || !rawApply || isUuidOrHexJunk(j.title)) continue;
        const cleanDesc = cleanDescriptionMarkdown(decodeHtmlToCleanText(j.descriptionPlain || j.descriptionHtml || ""));
        const loc = typeof j.location === "string" ? j.location : String(j.locationName || "United States");
        const urlWithSource = canonicalizeAtsUrl(rawApply);
        jobs.push({
          external_id: String(j.id || urlWithSource),
          title: String(j.title).trim(),
          company: company.company_name,
          location: loc,
          url: urlWithSource,
          description: cleanDesc.slice(0, 15000),
          salary_range: extractAshbyCompensation(j) || extractAtsSalary({ provider: "ashby", payload: j, fallbackText: cleanDesc }) || extractSalaryRangeFromText(cleanDesc),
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
        const leverFull = [
          j.descriptionPlain || j.description || "",
          ...(Array.isArray(j.lists) ? j.lists.map((l: any) => `${l?.text || ""}\n${l?.content || ""}`) : []),
          j.salaryDescriptionPlain || "",
          j.additionalPlain || j.additional || "",
        ].filter(Boolean).join("\n\n");
        const cleanDesc = decodeHtmlToCleanText(leverFull);
        const loc = typeof j.categories?.location === "string" ? j.categories.location : "United States";
        const urlWithSource = canonicalizeAtsUrl(rawApply);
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
  } catch (err: any) {
    return { ok: false, jobs: [], error: err?.message || String(err) };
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


const ROLE_FILTER_RX =
  /\b(data\s*analyst|analytics|bi\s*analyst|business\s*intelligence|data\s*engineer|snowflake|sql|dbt|etl|product\s*analyst|operations\s*analyst|financial\s*analyst|project\s*manager|scrum\s*master|software\s*engineer|solutions\s*architect)\b/i;

const EXCLUDE_ROLE_RX =
  /\b(intern|internship|phd|postdoc|sales\s*development\s*rep|sdr|bdr|account\s*executive|recruiter|nurse|physician|driver|warehouse\s*associate)\b/i;

const UK_LOC_RX =
  /\b(united\s*kingdom|\buk\b|uk\s*remote|remote\s*[-\u2013—]?\s*uk|london|manchester|edinburgh|birmingham|bristol|leeds|glasgow|cambridge|oxford|reading|belfast|cardiff|england|scotland|wales|greater\s*london)\b/i;

function isUkBoardLocation(loc: string): boolean {
  const low = String(loc || "").toLowerCase();
  if (/\bukraine\b/i.test(low)) return false;
  if (/\b(united\s*states|usa|cambridge,\s*ma|massachusetts)\b/i.test(low) && !/\b(united\s*kingdom|\buk\b)\b/i.test(low)) {
    return false;
  }
  return UK_LOC_RX.test(low);
}

function normalizeUkSalarySymbol(sal: string | null | undefined, loc: string): string | null {
  if (!sal) return null;
  const s = String(sal).trim();
  if (!s || /^salary\s+not\s+disclosed$/i.test(s)) return s;
  if (!isUkBoardLocation(loc)) return s;
  return s.replace(/\$/g, "£");
}

const NON_US_RX =
  /\b(toronto|vancouver|montreal|canada|berlin|munich|germany|paris|france|amsterdam|netherlands|dublin|ireland|bangalore|bengaluru|mumbai|hyderabad|delhi|pune|india|sydney|melbourne|australia|tokyo|japan|singapore|china|shanghai|shenzhen|beijing|hong\s*kong|taiwan|taipei|seoul|korea|brazil|sao\s*paulo|mexico|poland|warsaw|krakow|spain|madrid|barcelona|israel|tel\s*aviv|emea|apac|latam)\b/i;

function getServiceClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL || "";
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
  if (!url || !key) return null;
  return createClient(url, key);
}

function loadSeedPortfolio(): PortfolioCompany[] {
  try {
    const raw = seedPortfolioJson as any[];
    if (!Array.isArray(raw)) return [];
    return raw
      .filter((r) => r?.company_name && r?.board_slug && r?.ats_provider)
      .map((r) => ({
        company_key: normalizeCompanyKey(String(r.company_name)),
        company_name: String(r.company_name).trim(),
        ats_provider: r.ats_provider,
        board_slug: String(r.board_slug).trim(),
        discovery_source: String(r.discovery_source || "seed"),
        is_active: true,
      }));
  } catch {
    return [];
  }
}

function extractExternalReqId(rawUrl: string, fallbackId: string): string {
  const m = rawUrl.match(/\/jobs\/(\d+)|gh_jid=(\d+)|([a-f0-9]{8}-[a-f0-9-]{27})/i);
  return (m?.[1] || m?.[2] || m?.[3] || fallbackId).slice(0, 64);
}

const UK_FALLBACK_COMPANIES: PortfolioCompany[] = [
  { company_key: "uk-monzo", company_name: "Monzo Bank", ats_provider: "greenhouse", board_slug: "monzo", discovery_source: "uk_expansion", is_active: true },
  { company_key: "uk-gocardless", company_name: "GoCardless", ats_provider: "greenhouse", board_slug: "gocardless", discovery_source: "uk_expansion", is_active: true },
  { company_key: "uk-databricks", company_name: "Databricks", ats_provider: "greenhouse", board_slug: "databricks", discovery_source: "uk_expansion", is_active: true },
  { company_key: "uk-stripe", company_name: "Stripe", ats_provider: "greenhouse", board_slug: "stripe", discovery_source: "uk_expansion", is_active: true },
  { company_key: "uk-elevenlabs", company_name: "ElevenLabs", ats_provider: "ashby", board_slug: "elevenlabs", discovery_source: "uk_expansion", is_active: true },
  { company_key: "uk-axle", company_name: "Axle Energy", ats_provider: "ashby", board_slug: "axle-careers", discovery_source: "uk_expansion", is_active: true },
];

const MAX_PORTFOLIO_SUBREQUEST_BUDGET = 38;

export async function runPortfolioSync(options?: {
  companiesLimit?: number;
  discoverFromJobs?: boolean;
  engine?: "cloudflare" | "github_actions";
}) {
  const sb = getServiceClient();
  if (!sb) {
    return { ok: false, error: "Supabase credentials missing" };
  }

  const companiesLimit = Math.min(12, Math.max(1, options?.companiesLimit ?? 8));
  let estimatedSubrequests = 0;
  const discoverFromJobs = options?.discoverFromJobs !== false;

  let tableAvailable = true;
  const checkTable = await sb.from("company_ats_portfolio").select("company_key").limit(1);
  if (checkTable.error) {
    tableAvailable = false;
  }

  const seedCompanies = loadSeedPortfolio();
  let queue: PortfolioCompany[] = [...seedCompanies];

  let upsertError: string | null = null;
  const deltaBufferBatch: Array<Record<string, unknown>> = [];

  if (tableAvailable) {
    if (seedCompanies.length > 0) {
      await sb
        .from("company_ats_portfolio")
        .upsert(seedCompanies, { onConflict: "company_key", ignoreDuplicates: true });
    }

    if (discoverFromJobs) {
      const { data: recentJobs } = await sb
        .from("verified_jobs")
        .select("company, url, source")
        .eq("is_active", true)
        .limit(300);

      const discoveredMap = new Map<string, PortfolioCompany>();
      for (const row of recentJobs || []) {
        const comp = String(row?.company || "").trim();
        if (!comp) continue;
        const key = normalizeCompanyKey(comp);
        if (!key || discoveredMap.has(key)) continue;

        const inferred = inferAtsFromUrl(row?.url);
        const isLinkedIn = String(row?.source || "").toLowerCase().includes("linkedin");
        discoveredMap.set(key, {
          company_key: key,
          company_name: comp,
          ats_provider: inferred ? inferred.provider : "unknown",
          board_slug: inferred ? inferred.slug : null,
          discovery_source: isLinkedIn ? "linkedin" : "verified_jobs",
          is_active: true,
        });
      }

      const toInsert = Array.from(discoveredMap.values()).slice(0, 60);
      if (toInsert.length > 0) {
        await sb
          .from("company_ats_portfolio")
          .upsert(toInsert, { onConflict: "company_key", ignoreDuplicates: true });
      }
    }

    if (discoverFromJobs) {
      const { data: unresolved } = await sb
        .from("company_ats_portfolio")
        .select("company_key, company_name, ats_provider, board_slug, discovery_source, last_synced_at, is_active")
        .eq("is_active", true)
        .eq("ats_provider", "unknown")
        .limit(3);

      for (const u of unresolved || []) {
        const resolved = await resolveCompanyAtsBoard(u.company_name);
        await sb
          .from("company_ats_portfolio")
          .update({
            ats_provider: resolved.provider,
            board_slug: resolved.slug,
            last_synced_at: new Date().toISOString(),
          })
          .eq("company_key", u.company_key);
      }
    }

    const { data: resolvedRows, error: resolvedErr } = await sb
      .from("company_ats_portfolio")
      .select("company_key, company_name, ats_provider, board_slug, discovery_source, last_synced_at, is_active, consecutive_failures, next_retry_at")
      .eq("is_active", true)
      .in("ats_provider", ["greenhouse", "ashby", "lever", "smartrecruiters"])
      .or(`next_retry_at.is.null,next_retry_at.lte.${new Date().toISOString()}`)
      .order("last_synced_at", { ascending: true, nullsFirst: true })
      .limit(Math.max(companiesLimit * 3, 60));

    if (resolvedRows && resolvedRows.length > 0) {
      const ukFirst = (resolvedRows as PortfolioCompany[]).sort((a, b) => {
        const aUk = a.discovery_source === "uk_expansion" ? 0 : 1;
        const bUk = b.discovery_source === "uk_expansion" ? 0 : 1;
        return aUk - bUk;
      });
      const existingSlugs = new Set(ukFirst.map((r) => String(r.board_slug || "").toLowerCase()));
      const missingUkSeeds = UK_FALLBACK_COMPANIES.filter(
        (seed) => !existingSlugs.has(String(seed.board_slug || "").toLowerCase())
      );
      const ukPool = [...missingUkSeeds, ...ukFirst.filter((r) => r.discovery_source === "uk_expansion")];
      const usPool = ukFirst.filter((r) => r.discovery_source !== "uk_expansion");
      // Interleave 2 UK boards with 4 US/general boards so neither market starves the 38-subrequest budget
      const interleaved: PortfolioCompany[] = [];
      let ui = 0;
      let gi = 0;
      while (ui < ukPool.length || gi < usPool.length) {
        for (let k = 0; k < 4 && gi < usPool.length; k++) interleaved.push(usPool[gi++]);
        for (let k = 0; k < 1 && ui < ukPool.length; k++) interleaved.push(ukPool[ui++]);
      }
      queue = interleaved;
    } else if (resolvedErr) {
      upsertError = `portfolio_query: ${resolvedErr.message}`;
    }
  }

  let companiesSynced = 0;
  let jobsUpserted = 0;
  let jobsPruned = 0;
  const attempted: Array<{ company: string; provider: string; slug: string | null; ok: boolean; rawJobs: number; matchingJobs: number; error?: string }> = [];
  const nowIso = new Date().toISOString();

  for (const company of queue.slice(0, companiesLimit)) {
    const { ok, jobs, error: harvestErr } = await harvestBoardJobs(company);
    if (tableAvailable) {
      if (ok) {
        await sb
          .from("company_ats_portfolio")
          .update({ last_synced_at: nowIso, consecutive_failures: 0, next_retry_at: null })
          .eq("company_key", company.company_key);
      } else {
        const isPermanent404 = /404/.test(String(harvestErr || ""));
        const nextFails = isPermanent404 ? (Number(company.consecutive_failures) || 0) + 1 : (Number(company.consecutive_failures) || 0);
        const backoffHours = nextFails >= 3 ? 24 : 6;
        const nextRetryIso = new Date(Date.now() + backoffHours * 3600 * 1000).toISOString();
        await sb
          .from("company_ats_portfolio")
          .update({
            last_synced_at: nowIso,
            consecutive_failures: nextFails,
            next_retry_at: nextRetryIso,
            ...(nextFails >= 5 ? { is_active: false } : {}),
          })
          .eq("company_key", company.company_key);
      }
    }
    if (!ok) {
      attempted.push({ company: company.company_name, provider: company.ats_provider, slug: company.board_slug, ok: false, rawJobs: 0, matchingJobs: 0, error: harvestErr || "non-200 or empty" });
      continue;
    }

    companiesSynced += 1;

    const matching = jobs.filter((j) => {
      const combined = `${j.title} ${j.location}`;
      const isUk = isUkBoardLocation(j.location);
      if (!isUk && NON_US_RX.test(combined)) return false;
      if (EXCLUDE_ROLE_RX.test(j.title)) return false;
      if (!isValidJobMetadata(j).valid) return false;
      return true;
    });

    attempted.push({ company: company.company_name, provider: company.ats_provider, slug: company.board_slug, ok: true, rawJobs: jobs.length, matchingJobs: matching.length });
    const liveUrls = new Set(matching.map((m) => m.url.trim()));

    const { data: existingActiveForCompany } = await sb
      .from("verified_jobs")
      .select("id, url, title, location, req_id")
      .eq("is_active", true)
      .ilike("company", company.company_name)
      .limit(500);

    const existingUrlToId = new Map<string, string>();
    for (const r of existingActiveForCompany || []) {
      const key = String(r?.url || "").trim().toLowerCase();
      const rid = String(r?.id || "").trim();
      if (key && rid) existingUrlToId.set(key, rid);
    }
    const existingReqIdSet = new Set((existingActiveForCompany || []).map((r) => String(r?.req_id || "").trim().toLowerCase()).filter(Boolean));
    const existingTitleLocSet = new Set(
      (existingActiveForCompany || []).map(
        (r) => `${String(r?.title || "").trim().toLowerCase()}::${String(r?.location || "").trim().toLowerCase()}`
      )
    );

    if (matching.length > 0) {
      const seenBatchKeys = new Set<string>();
      const idsToRefresh: string[] = [];
      const newMatches: typeof matching = [];
      for (const m of matching) {
        const u = String(m.url || "").trim().toLowerCase();
        const tlKey = `${String(m.title || "").trim().toLowerCase()}::${String(m.location || "").trim().toLowerCase()}`;
        if (seenBatchKeys.has(tlKey)) continue;
        const existingId = existingUrlToId.get(u);
        if (existingId) {
          // Refresh timestamp only — never overwrite hydrated description, salary, sponsorship, or first_seen_at
          idsToRefresh.push(existingId);
          seenBatchKeys.add(tlKey);
          continue;
        }
        const reqKey = extractExternalReqId(m.url, m.external_id).trim().toLowerCase();
        if (existingTitleLocSet.has(tlKey)) continue;
        if (reqKey && existingReqIdSet.has(reqKey)) continue;
        seenBatchKeys.add(tlKey);
        newMatches.push(m);
      }

      if (idsToRefresh.length > 0) {
        const { error: touchErr } = await sb
          .from("verified_jobs")
          .update({ last_verified_at: nowIso })
          .in("id", idsToRefresh.slice(0, 200));
        if (touchErr && !upsertError) upsertError = touchErr.message;
      }

      const rowsToInsert = newMatches.slice(0, 100).map((m) => {
        const isRemote = /remote/i.test(`${m.title} ${m.location}`);
        const isUk = isUkBoardLocation(m.location);
        return {
          id: crypto.randomUUID(),
          req_id: extractExternalReqId(m.url, m.external_id),
          title: m.title,
          company: m.company,
          location: m.location,
          country_code: resolveCatalogCountry(String(m.location || "United States"), isUk ? "GB" : undefined),
          url: m.url,
          score: 88,
          is_remote: isRemote,
          work_mode: isRemote ? "Remote" : "Hybrid",
          sponsorship_code: "NOT_SPECIFIED",
          description: m.description,
          salary_range: normalizeUkSalarySymbol(m.salary_range, m.location),
          source: m.source,
          is_active: true,
          applied: false,
          first_seen_at: nowIso,
          last_verified_at: nowIso,
        };
      });

      if (rowsToInsert.length > 0) {
        const { error: upErr } = await sb
          .from("verified_jobs")
          .upsert(rowsToInsert, { onConflict: "url", ignoreDuplicates: true });
        if (upErr) {
          upsertError = upErr.message;
        } else {
          jobsUpserted += rowsToInsert.length;
          deltaBufferBatch.push(...rowsToInsert);
        }
      }
    }

    const { data: existingCompanyRows } = await sb
      .from("verified_jobs")
      .select("id, url")
      .eq("is_active", true)
      .ilike("company", company.company_name)
      .limit(200);

    const staleIds = (existingCompanyRows || [])
      .filter((r) => {
        const u = String(r?.url || "").trim();
        const isAtsBoardUrl =
          u.includes("greenhouse.io") || u.includes("ashbyhq.com") || u.includes("lever.co");
        return isAtsBoardUrl && u && !liveUrls.has(u);
      })
      .map((r) => r.id);

    if (staleIds.length > 0) {
      await sb
        .from("verified_jobs")
        .update({ is_active: false, last_verified_at: nowIso })
        .in("id", staleIds);
      jobsPruned += staleIds.length;
    }
  }

  if (deltaBufferBatch.length > 0) {
    await appendJobsToDeltaBuffer(deltaBufferBatch).catch(() => 0);
  }

  try {
    await sb.from("ingestion_runs").insert({
      engine: options?.engine || "cloudflare",
      lane: "ats_portfolio",
      companies_synced: companiesSynced,
      jobs_upserted: jobsUpserted,
      jobs_pruned: jobsPruned,
      error_message: upsertError,
    });
  } catch {}

  return {
    ok: true,
    mode: tableAvailable ? "supabase_portfolio_table" : "zero_ddl_hybrid",
    tableSql: tableAvailable ? undefined : PORTFOLIO_TABLE_SQL,
    companiesSynced,
    jobsUpserted,
    jobsPruned,
    queueCount: queue.length,
    attempted,
    ...(upsertError ? { error: upsertError } : {}),
  };
}


export function isSpecificJobPostingUrl(rawUrl: string): boolean {
  try {
    const u = new URL(String(rawUrl || "").trim());
    if (!/^https?:$/i.test(u.protocol)) return false;
    const host = u.hostname.toLowerCase();
    if (host.includes("linkedin.com")) return false;

    // Custom-domain Greenhouse embeds with ?gh_jid=<id> are specific job postings
    const ghJid = u.searchParams.get("gh_jid");
    if (ghJid && /^\d{5,}$/.test(ghJid)) return true;

    const pathname = u.pathname.replace(/\/+$/, "");
    const lowerPath = pathname.toLowerCase();

    // Reject obvious career/board landing pages without a specific job path or ID
    if (
      !pathname ||
      pathname === "/" ||
      /\/(external|careers|career|jobs|job-search|search|openings|opportunities|apply|login|signin)$/i.test(
        lowerPath
      )
    ) {
      return false;
    }

    // Workday requires an explicit /job/ segment
    if (host.includes("myworkdayjobs.com")) {
      return /\/job\/[^/]+/i.test(pathname);
    }

    // Greenhouse requires /jobs/<id>
    if (host.includes("greenhouse.io")) {
      return /\/jobs\/\d+/i.test(pathname);
    }

    // Lever & Ashby require a posting slug/UUID segment after org
    if (host.includes("lever.co") || host.includes("ashbyhq.com")) {
      const parts = pathname.split("/").filter(Boolean);
      return parts.length >= 2;
    }

    // General job portals / ATS hosts: require a specific job path or numeric/req ID
    return (
      /\/(job|jobs|requisition|requisitions|position|posting|opening|vacancy)\/[^/]+/i.test(
        lowerPath
      ) || /[_-]?(r|jr|req|job)?[-_]?\d{4,}/i.test(pathname)
    );
  } catch {
    return false;
  }
}
