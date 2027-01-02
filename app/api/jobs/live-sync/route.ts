import { extractAshbyCompensation, isUuidOrHexJunk } from "@/lib/gateHardening";
import { resolveCatalogCountry } from "@/lib/unifiedCatalog";
import { appendJobsToDeltaBuffer } from "@/lib/jobsFailoverLane";
import { checkCronEgressBudget } from "@/lib/egressGuard";
import { verifyJobLiveness } from "@/lib/livenessVerifier";
import { isDirectJobLandingUrl, findDirectJobUrl } from "@/lib/jobValidator";
import { runPortfolioSync } from "@/lib/atsPortfolioHarvester";
import { NextRequest, NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase/server";
import { validateJobUrl } from "@/lib/linkValidator";
import { logApiUsage } from "@/lib/usageTelemetry";
import { canonicalizeJobUrl, buildJobDedupeKey } from "@/lib/jobDeduplication";
import { decodeHtmlToCleanText } from "@/lib/jobDescriptionExtractor";

export const dynamic = "force-dynamic";

const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const NON_US_REGEX =
  /\b(india|hyderabad|bengaluru|bangalore|pune|chennai|mumbai|telangana|malaysia|penang|netherlands|united kingdom|london|canada|toronto|poland|philippines|manila|singapore|germany|wiesbaden|mexico|costa rica|hong kong|tokyo|sydney)\b/i;

const LANDING_PAGE_REGEX = /\b(jobs & positions|search jobs|career opportunities|all jobs|careers home)\b/i;
const EXCLUDE_TITLE_REGEX =
  /\b(intern|internship|co-op|coop|cashier|barista|warehouse associate|delivery driver|housekeeper|janitor)\b/i;

// Broad IT, Engineering, Data, Security, Cloud, ERP, Product & Program Management filter
const IT_AND_PRO_ROLE_REGEX =
  /\b(it |information technology|software|developer|engineer|engineering|architect|devops|devsecops|cloud|aws|azure|gcp|sre|site reliability|infrastructure|systems administrator|sysadmin|network|cyber|security|infosec|iam|soc analyst|database|dba|sql|snowflake|data|analytics|business intelligence|bi |machine learning|ai |artificial intelligence|qa|quality assurance|sdet|automation|scrum|agile|project manager|program manager|technical program|product manager|product owner|delivery manager|erp|sap|salesforce|servicenow|workday|help desk|desktop support|technical support|solutions|implementation|consultant|analyst|director|manager|lead)\b/i;

const US_LOC_REGEX =
  /\b(united states|usa|u\.s\.|remote|new york|san francisco|seattle|austin|boston|chicago|denver|virginia|dc|washington|atlanta|dallas|los angeles|miami|raleigh|durham|charlotte|portland|phoenix|minneapolis|salt lake|philadelphia|houston|detroit|columbus|indianapolis|nashville|san diego|san jose|sunnyvale|mountain view|palo alto|menlo park|bellevue|redmond|arlington|mclean|richmond|reston|bethesda|stamford|wilmington)\b/i;

interface CandidateJob {
  country_code?: string;
  country?: string;
  req_id: string | null;
  title: string;
  company: string;
  location: string;
  url: string;
  score: number;
  is_remote: boolean;
  work_mode: string;
  zone: string;
  sponsorship_status: string;
  sponsorship_code: string;
  posted_label: string;
  salary_range: string | null;
  keywords: string[];
  source: string;
  description: string;
}

function normalizePair(company: string, title: string): string {
  return `${company.toLowerCase().replace(/[^a-z0-9]/g, "")}::${title
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "")}`;
}

function extractReqId(url: string): string | null {
  const spg = url.match(/\/jobs\/(\d+)/);
  if (spg) return `SPG-${spg[1]}`;
  const syn = url.match(/\/49398\/(\d+)/);
  if (syn) return `SYN-${syn[1]}`;
  const jk = url.match(/[?&]jk=([a-z0-9]+)/i);
  if (jk) return `IND-${jk[1]}`;
  const wd = url.match(/_([A-Z0-9-]{4,20})(?:[/?#]|$)/);
  if (wd) return wd[1];
  const li = url.match(/-(\d{8,12})(?:[/?#]|$)/);
  if (li) return `LI-${li[1]}`;
  const usa = url.match(/\/job\/(\d+)/);
  if (usa) return `USA-${usa[1]}`;
  const gh = url.match(/\/jobs\/(\d+)(?:[/?#]|$)/);
  if (gh) return `GH-${gh[1]}`;
  return null;
}

function extractDisclosedSalary(text: string): string | null {
  const m = text.match(
    /\$\s?(\d{2,3}(?:,\d{3})+|\d{2,3}\s?k)\s*(?:-|to|–)\s*\$?\s?(\d{2,3}(?:,\d{3})+|\d{2,3}\s?k)(?:\s*(?:\/|\bper\b)\s*(?:yr|year|annum))?/i
  );
  if (!m) return null;
  return m[0].replace(/\s+/g, " ").trim();
}

function extractKeywords(text: string): string[] {
  const dict = [
    "SQL",
    "Snowflake",
    "Python",
    "Power BI",
    "Tableau",
    "ETL",
    "AWS",
    "Azure",
    "GCP",
    "BI",
    "Analytics",
    "Project Management",
    "Agile",
    "Scrum",
    "Jira",
    "PMP",
    "Product Management",
    "TypeScript",
    "React",
    "Node.js",
    "Java",
    "C#",
    ".NET",
    "Go",
    "Kubernetes",
    "Docker",
    "Terraform",
    "Cybersecurity",
    "IAM",
    "Zero Trust",
    "ServiceNow",
    "Salesforce",
    "SAP",
    "Linux",
    "Networking",
    "QA",
    "CI/CD",
  ];
  const lower = text.toLowerCase();
  return dict.filter((k) => lower.includes(k.toLowerCase()));
}

function inferZoneAndMode(text: string): { zone: string; is_remote: boolean; work_mode: string } {
  const lower = text.toLowerCase();
  const isRemote = /\bremote\b/.test(lower);
  const isVaDmv =
    /\b(virginia|va|richmond|mclean|arlington|reston|norfolk|virginia beach|dc|washington|maryland|md|bethesda|charlotte|nc)\b/.test(
      lower
    );
  return {
    zone: isVaDmv ? "VA_DMV" : isRemote ? "REMOTE" : "US_NATIONAL",
    is_remote: isRemote,
    work_mode: isRemote ? "Remote" : "Hybrid",
  };
}

function computeInitialScore(title: string, company: string, location: string): number {
  let score = 84;
  const hay = `${title} ${company} ${location}`.toLowerCase();
  if (/senior|lead|principal|staff|manager|director|architect/.test(hay)) score += 5;
  if (/software|cloud|devops|security|data|snowflake|sql|project|program|product|engineer/.test(hay)) score += 4;
  if (
    /s&p global|synchrony|sysco|jpmorgan|capital one|wells fargo|bank of america|citigroup|citi|goldman|morgan stanley|pnc|truist|dominion|carmax|freddie mac|fannie mae|datadog|cloudflare|stripe|okta|snowflake|databricks|palantir|spotify|netflix/.test(
      hay
    )
  )
    score += 3;
  if (/virginia|mclean|richmond|arlington|remote/.test(hay)) score += 2;
  return Math.min(98, score);
}

// 1. Synchrony US Direct Feed (0 paid API credits)
async function fetchSynchronyUSDirect(customKeyword?: string): Promise<CandidateJob[]> {
  const keywordsList = customKeyword
    ? [customKeyword]
    : ["IT", "Engineer", "Analyst", "Project Manager", "Program Manager", "Security", "Cloud", "Data"];
  const collected: CandidateJob[] = [];

  for (const kw of keywordsList) {
    const apiUrl = `https://www.synchronycareers.com/search-jobs/results?ActiveFacetID=0&CurrentPage=1&RecordsPerPage=50&Distance=0&RadiusUnitType=0&Keywords=${encodeURIComponent(
      kw
    )}&Location=United+States&ShowRadius=False&IsPagination=False&FacetType=0&SearchResultsModuleName=Search+Results&SearchFiltersModuleName=Search+Filters&SortCriteria=0&SortDirection=0&SearchType=1&LocationType=2&LocationPath=6252001&OrganizationIds=49398`;
    try {
      const res = await fetch(apiUrl, {
        headers: {
          "User-Agent": UA,
          Accept: "application/json",
          "X-Requested-With": "XMLHttpRequest",
        },
        signal: AbortSignal.timeout(5500),
      });
      if (!res.ok) continue;
      const data = await res.json().catch(() => null);
      const html = data?.results || "";
      if (!html) continue;

      for (const m of html.matchAll(/<a[^>]+href="(\/job\/[^"]+)"[^>]*>([\s\S]*?)<\/a>/gi)) {
        const path = m[1];
        const rawBlock = m[2].replace(/&amp;/g, "&").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
        if (!rawBlock || rawBlock.length < 4) continue;
        const fullUrl = `https://www.synchronycareers.com${path}`;
        if (NON_US_REGEX.test(`${rawBlock} ${path}`) || EXCLUDE_TITLE_REGEX.test(rawBlock)) continue;

        const locDateMatch = rawBlock.match(/^(.*?)\s+([A-Z][a-zA-Z.\s]+,\s*[A-Z]{2})\s+(\d{2}\/\d{2}\/\d{4})$/);
        const title = (locDateMatch ? locDateMatch[1] : rawBlock.replace(/\s+\d{2}\/\d{2}\/\d{4}$/, "")).trim();
        const location = locDateMatch ? locDateMatch[2].trim() : "United States";
        const postedLabel = locDateMatch ? `Posted ${locDateMatch[3]}` : "Synchrony Live";

        if (!IT_AND_PRO_ROLE_REGEX.test(title)) continue;

        const meta = inferZoneAndMode(`${title} ${location}`);
        collected.push({
          req_id: extractReqId(fullUrl),
          title,
          company: "Synchrony",
          location,
          url: fullUrl,
          score: computeInitialScore(title, "Synchrony", location),
          is_remote: meta.is_remote,
          work_mode: meta.work_mode,
          zone: meta.zone,
          sponsorship_status: "Not Specified",
          sponsorship_code: "NOT_SPECIFIED",
          posted_label: postedLabel,
          salary_range: null,
          keywords: extractKeywords(title),
          source: "Synchrony Direct",
          description: `${title} at Synchrony (${location})`,
        });
      }
    } catch {
      // Continue
    }
  }
  return collected;
}

// 2A. Direct Public Greenhouse JSON APIs (0 search credits)
const GREENHOUSE_BOARDS: Array<{ slug: string; name: string }> = [
  { slug: "datadog", name: "Datadog" },
  { slug: "cloudflare", name: "Cloudflare" },
  { slug: "okta", name: "Okta" },
  { slug: "stripe", name: "Stripe" },
  { slug: "databricks", name: "Databricks" },
  { slug: "coinbase", name: "Coinbase" },
  { slug: "robinhood", name: "Robinhood" },
  { slug: "figma", name: "Figma" },
  { slug: "twilio", name: "Twilio" },
  { slug: "mongodb", name: "MongoDB" },
  { slug: "gitlab", name: "GitLab" },
  { slug: "asana", name: "Asana" },
  { slug: "airbnb", name: "Airbnb" },
  { slug: "lyft", name: "Lyft" },
  { slug: "chime", name: "Chime" },
  { slug: "sofi", name: "SoFi" },
  { slug: "affirm", name: "Affirm" },
  { slug: "brex", name: "Brex" },
  { slug: "gusto", name: "Gusto" },
  { slug: "discord", name: "Discord" },
  { slug: "reddit", name: "Reddit" },
  { slug: "block", name: "Block" },
  { slug: "samsara", name: "Samsara" },
  { slug: "axon", name: "Axon" },
  { slug: "anthropic", name: "Anthropic" },
  { slug: "xai", name: "xAI" },
  { slug: "upstart", name: "Upstart" },
  { slug: "rubrik", name: "Rubrik" },
];

async function fetchGreenhouseBoardsDirect(
  boards: Array<{ slug: string; name: string }>,
  roleFilter?: string
): Promise<CandidateJob[]> {
  const out: CandidateJob[] = [];
  const roleRx = roleFilter ? new RegExp(roleFilter.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i") : null;

  await Promise.all(
    boards.map(async ({ slug, name }) => {
      try {
        const res = await fetch(`https://boards-api.greenhouse.io/v1/boards/${slug}/jobs?content=true&pay_transparency=true`, {
          headers: { "User-Agent": UA, Accept: "application/json" },
          signal: AbortSignal.timeout(6500),
        });
        if (!res.ok) return;
        const data = await res.json().catch(() => null);
        const jobs = Array.isArray(data?.jobs) ? data.jobs : [];
        for (const j of jobs) {
          const title = String(j?.title || "").trim();
          const url = String(j?.absolute_url || "").trim();
          const loc = String(j?.location?.name || "United States").trim();
          if (!title || !url) continue;
          if (NON_US_REGEX.test(`${title} ${loc}`) || EXCLUDE_TITLE_REGEX.test(title)) continue;
          if (!IT_AND_PRO_ROLE_REGEX.test(title)) continue;
          if (roleRx && !roleRx.test(title)) continue;
          if (!US_LOC_REGEX.test(loc)) continue;

          const meta = inferZoneAndMode(`${title} ${loc}`);
          out.push({
            req_id: j?.id ? `GH-${j.id}` : extractReqId(url),
            title,
            company: name,
            location: loc,
            url,
            score: computeInitialScore(title, name, loc),
            is_remote: meta.is_remote,
            work_mode: meta.work_mode,
            zone: meta.zone,
            sponsorship_status: "Not Specified",
            sponsorship_code: "NOT_SPECIFIED",
            posted_label: "Greenhouse Live",
            salary_range: null,
            keywords: extractKeywords(`${title} ${decodeHtmlToCleanText(j?.content).slice(0, 1200)}`),
            source: "Greenhouse Direct",
            country_code: resolveCatalogCountry(loc, /\b(united\s+kingdom|\buk\b|england|scotland|wales|london|manchester|birmingham|edinburgh|bristol|leeds|glasgow|oxford|cambridge|reading)\b/i.test(loc) ? "GB" : undefined),
          country: /\b(united\s+kingdom|\buk\b|london|manchester|birmingham|edinburgh|bristol|leeds|glasgow)\b/i.test(loc) ? "United Kingdom" : "United States",
            description: decodeHtmlToCleanText(j?.content).slice(0, 12000) || `${title} at ${name} (${loc})`,
          });
        }
      } catch {
        // Ignore single board timeout
      }
    })
  );
  return out;
}

// 2B. Direct Public Lever JSON APIs (0 search credits, includes salaryRange when disclosed)
const LEVER_BOARDS: Array<{ slug: string; name: string }> = [
  { slug: "palantir", name: "Palantir Technologies" },
  { slug: "spotify", name: "Spotify" },
  { slug: "zoox", name: "Zoox" },
  { slug: "wealthfront", name: "Wealthfront" },
  { slug: "plaid", name: "Plaid" },
  { slug: "atlassian", name: "Atlassian" },
  { slug: "rigetti", name: "Rigetti Computing" },
  { slug: "anduril", name: "Anduril Industries" },
  { slug: "shieldai", name: "Shield AI" },
  { slug: "cohere", name: "Cohere" },
];

async function fetchLeverBoardsDirect(
  boards: Array<{ slug: string; name: string }>,
  roleFilter?: string
): Promise<CandidateJob[]> {
  const out: CandidateJob[] = [];
  const roleRx = roleFilter ? new RegExp(roleFilter.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i") : null;

  await Promise.all(
    boards.map(async ({ slug, name }) => {
      try {
        const res = await fetch(`https://api.lever.co/v0/postings/${slug}?mode=json`, {
          headers: { "User-Agent": UA, Accept: "application/json" },
          signal: AbortSignal.timeout(6500),
        });
        if (!res.ok) return;
        const jobs = await res.json().catch(() => null);
        if (!Array.isArray(jobs)) return;
        for (const j of jobs) {
          const title = String(j?.text || "").trim();
          const url = String(j?.hostedUrl || "").trim();
          const loc = String(j?.categories?.location || "United States").trim();
          const descPlain = String(j?.descriptionPlain || "").slice(0, 1200);
          if (!title || !url) continue;
          if (NON_US_REGEX.test(`${title} ${loc}`) || EXCLUDE_TITLE_REGEX.test(title)) continue;
          if (!IT_AND_PRO_ROLE_REGEX.test(title)) continue;
          if (roleRx && !roleRx.test(title)) continue;
          if (!US_LOC_REGEX.test(loc)) continue;

          let salaryRange: string | null = null;
          if (j?.salaryRange?.min && j?.salaryRange?.max) {
            salaryRange = `$${Number(j.salaryRange.min).toLocaleString()} - $${Number(j.salaryRange.max).toLocaleString()} / yr`;
          } else {
            salaryRange = extractDisclosedSalary(descPlain);
          }

          const meta = inferZoneAndMode(`${title} ${loc} ${j?.workplaceType || ""}`);
          out.push({
            req_id: j?.id ? `LEV-${String(j.id).slice(0, 12)}` : extractReqId(url),
            title,
            company: name,
            location: loc,
            url,
            score: computeInitialScore(title, name, loc),
            is_remote: meta.is_remote,
            work_mode: meta.work_mode,
            zone: meta.zone,
            sponsorship_status: "Not Specified",
            sponsorship_code: "NOT_SPECIFIED",
            posted_label: "Lever Live",
            salary_range: salaryRange,
            keywords: extractKeywords(`${title} ${descPlain}`),
            source: "Lever Direct",
            country_code: resolveCatalogCountry(loc, /\b(united\s+kingdom|\buk\b|england|scotland|wales|london|manchester|birmingham|edinburgh|bristol|leeds|glasgow|oxford|cambridge|reading)\b/i.test(loc) ? "GB" : undefined),
          country: /\b(united\s+kingdom|\buk\b|london|manchester|birmingham|edinburgh|bristol|leeds|glasgow)\b/i.test(loc) ? "United Kingdom" : "United States",
            description: descPlain || `${title} at ${name} (${loc})`,
          });
        }
      } catch {
        // Ignore single board timeout
      }
    })
  );
  return out;
}

// 2C. Direct Public Ashby JSON APIs (0 search credits)
const ASHBY_BOARDS: Array<{ slug: string; name: string }> = [
  { slug: "ramp", name: "Ramp" },
  { slug: "harvey", name: "Harvey" },
  { slug: "perplexity", name: "Perplexity AI" },
  { slug: "linear", name: "Linear" },
  { slug: "vercel", name: "Vercel" },
  { slug: "notion", name: "Notion" },
  { slug: "openai", name: "OpenAI" },
  { slug: "scaleai", name: "Scale AI" },
];

async function fetchAshbyBoardsDirect(
  boards: Array<{ slug: string; name: string }>,
  roleFilter?: string
): Promise<CandidateJob[]> {
  const out: CandidateJob[] = [];
  const roleRx = roleFilter ? new RegExp(roleFilter.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i") : null;

  await Promise.all(
    boards.map(async ({ slug, name }) => {
      try {
        const res = await fetch(`https://api.ashbyhq.com/posting-api/job-board/${slug}?includeCompensation=true`, {
          headers: { "User-Agent": UA, Accept: "application/json" },
          signal: AbortSignal.timeout(6500),
        });
        if (!res.ok) return;
        const data = await res.json().catch(() => null);
        const jobs = Array.isArray(data?.jobs) ? data.jobs : [];
        for (const j of jobs) {
          const title = String(j?.title || "").trim();
          const url = String(j?.jobUrl || "").trim();
          const loc = String(j?.location || "United States").trim();
          if (!title || !url || isUuidOrHexJunk(title)) continue;
          if (NON_US_REGEX.test(`${title} ${loc}`) || EXCLUDE_TITLE_REGEX.test(title)) continue;
          if (!IT_AND_PRO_ROLE_REGEX.test(title)) continue;
          if (roleRx && !roleRx.test(title)) continue;
          if (!US_LOC_REGEX.test(loc) && !j?.isRemote) continue;

          const meta = inferZoneAndMode(`${title} ${loc} ${j?.isRemote ? "Remote" : ""}`);
          out.push({
            req_id: j?.id ? `ASH-${String(j.id).slice(0, 12)}` : extractReqId(url),
            title,
            company: name,
            location: loc,
            url,
            score: computeInitialScore(title, name, loc),
            is_remote: meta.is_remote,
            work_mode: meta.work_mode,
            zone: meta.zone,
            sponsorship_status: "Not Specified",
            sponsorship_code: "NOT_SPECIFIED",
            posted_label: "Ashby Live",
            salary_range: extractAshbyCompensation(j) || null,
            keywords: extractKeywords(`${title} ${String(j?.descriptionPlain || "").slice(0, 1200)}`),
            source: "Ashby Direct",
            country_code: resolveCatalogCountry(loc, /\b(united\s+kingdom|\buk\b|england|scotland|wales|london|manchester|birmingham|edinburgh|bristol|leeds|glasgow|oxford|cambridge|reading)\b/i.test(loc) ? "GB" : undefined),
          country: /\b(united\s+kingdom|\buk\b|london|manchester|birmingham|edinburgh|bristol|leeds|glasgow)\b/i.test(loc) ? "United Kingdom" : "United States",
            description: decodeHtmlToCleanText(j?.descriptionPlain || j?.descriptionHtml).slice(0, 12000) || `${title} at ${name} (${loc})`,
          });
        }
      } catch {
        // Ignore single board timeout
      }
    })
  );
  return out;
}

function inferCompanyFromUrl(link: string, fallback: string): string {
  const lower = link.toLowerCase();
  if (lower.includes("spglobal.com") || lower.includes("spgi.wd")) return "S&P Global";
  if (lower.includes("synchronycareers.com") || lower.includes("synchrony.wd")) return "Synchrony";
  if (lower.includes("sysco.com") || lower.includes("sysco.wd")) return "Sysco";
  if (lower.includes("jpmorgan") || lower.includes("jpmc.")) return "JPMorgan Chase";
  if (lower.includes("capitalone")) return "Capital One";
  if (lower.includes("wellsfargo")) return "Wells Fargo";
  if (lower.includes("bankofamerica")) return "Bank of America";
  if (lower.includes("citi.com") || lower.includes("citigroup")) return "Citigroup";
  if (lower.includes("goldmansachs")) return "Goldman Sachs";
  if (lower.includes("morganstanley")) return "Morgan Stanley";
  if (lower.includes("pnc.com") || lower.includes("pnc.wd")) return "PNC Financial";
  if (lower.includes("truist")) return "Truist";

  if (fallback === "Workday Enterprise") {
    const hostMatch = link.match(/^https?:\/\/([^.]+)\.wd\d+\.myworkdayjobs\.com/i);
    if (hostMatch) {
      return hostMatch[1].replace(/[-_]/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
    }
  } else if (fallback === "Ashby / Greenhouse" || fallback === "Lever / Greenhouse") {
    const ghMatch = link.match(/boards\.greenhouse\.io\/([^/]+)/i);
    const ashMatch = link.match(/jobs\.ashbyhq\.com\/([^/]+)/i);
    const levMatch = link.match(/jobs\.lever\.co\/([^/]+)/i);
    const slug = (ghMatch?.[1] || ashMatch?.[1] || levMatch?.[1] || "").trim();
    if (slug) return slug.replace(/[-_]/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
  }
  return fallback;
}

async function fetchSerperBatch(
  label: string,
  companyFallback: string,
  query: string,
  urlFilter: RegExp,
  page = 1
): Promise<CandidateJob[]> {
  const key = (process.env.SERPER_API_KEY || "").trim();
  if (Number(process.env.SERPER_CREDITS_REMAINING ?? 1) <= 0) return [];
  if (!key) return [];
  try {
    const res = await fetch("https://google.serper.dev/search", {
      method: "POST",
      headers: { "X-API-KEY": key, "Content-Type": "application/json" },
      body: JSON.stringify({ q: query, num: 20, page }),
      signal: AbortSignal.timeout(6000),
    });
    await logApiUsage({
      provider: "serper",
      endpoint: "/search",
      unitsUsed: 1,
      unitType: "search",
      statusCode: res.status,
    });
    if (!res.ok) return [];
    const data = await res.json();
    const organic = Array.isArray(data?.organic) ? data.organic : [];
    const results: CandidateJob[] = [];

    for (const r of organic) {
      const link = String(r.link || "").trim();
      const rawTitle = String(r.title || "").replace(/\s*[-|@].*$/, "").trim();
      const snippet = String(r.snippet || "");
      const combined = `${rawTitle} ${snippet} ${link}`;
      if (!urlFilter.test(link)) continue;
      if (NON_US_REGEX.test(combined) || EXCLUDE_TITLE_REGEX.test(rawTitle)) continue;
      if (LANDING_PAGE_REGEX.test(`${rawTitle} ${snippet}`)) continue;
      if (!IT_AND_PRO_ROLE_REGEX.test(`${rawTitle} ${snippet}`)) continue;

      const company = inferCompanyFromUrl(link, companyFallback);
      const locMatch = combined.match(
        /\b(New York, NY|McLean, VA|Richmond, VA|Charlotte, NC|Stamford, CT|Houston, TX|Denver, CO|Chicago, IL|Wilmington, DE|Columbus, OH|Seattle, WA|Austin, TX|San Francisco, CA|Boston, MA|Virginia|Remote|United States)\b/i
      );
      const location = locMatch ? locMatch[0] : "United States";
      const meta = inferZoneAndMode(`${rawTitle} ${snippet} ${location}`);

      results.push({
        req_id: extractReqId(link),
        title: rawTitle,
        company,
        location,
        url: link,
        score: computeInitialScore(rawTitle, company, location),
        is_remote: meta.is_remote,
        work_mode: meta.work_mode,
        zone: meta.zone,
        sponsorship_status: "Not Specified",
        sponsorship_code: "NOT_SPECIFIED",
        posted_label: String(r.date || "Live Sync"),
        salary_range: extractDisclosedSalary(snippet),
        keywords: extractKeywords(`${rawTitle} ${snippet}`),
        source: label,
        description: snippet,
      });
    }
    return results;
  } catch {
    return [];
  }
}

// 3. Paginated LinkedIn Guest feed (past 30 days on bulk sweep, past 7 days on standard sync)
async function fetchLinkedInGuest(
  keywords: string,
  location = "United States",
  pages = 4,
  timeWindowSeconds = 2592000
): Promise<CandidateJob[]> {
  const jobs: CandidateJob[] = [];
  const offsets = Array.from({ length: Math.min(5, Math.max(1, pages)) }, (_, i) => i * 25);

  await Promise.all(
    offsets.map(async (start) => {
      try {
        const url = `https://www.linkedin.com/jobs-guest/jobs/api/seeMoreJobPostings/search?keywords=${encodeURIComponent(
          keywords
        )}&location=${encodeURIComponent(location)}&f_TPR=r${timeWindowSeconds}&start=${start}`;
        const res = await fetch(url, {
          headers: { "User-Agent": UA },
          signal: AbortSignal.timeout(6500),
        });
        if (!res.ok) return;
        const html = await res.text();
        for (const [block] of html.matchAll(/<li[\s\S]*?<\/li>/g)) {
          const title = (block.match(/class="base-search-card__title"[^>]*>([\s\S]*?)<\/h3>/)?.[1] || "")
            .replace(/&amp;/g, "&")
            .trim();
          const company = (block.match(/class="hidden-nested-link"[^>]*>([\s\S]*?)<\/a>/)?.[1] || "")
            .replace(/&amp;/g, "&")
            .trim();
          const loc = (block.match(/class="job-search-card__location"[^>]*>([\s\S]*?)<\/span>/)?.[1] || "").trim();
          const link = (block.match(/href="(https:\/\/www\.linkedin\.com\/jobs\/view\/[^"?]+)/)?.[1] || "").trim();
          if (!title || !link || /\bmeeboss\b/i.test(`${title} ${company}`)) continue;
          if (NON_US_REGEX.test(`${title} ${loc}`) || EXCLUDE_TITLE_REGEX.test(title)) continue;
          if (!IT_AND_PRO_ROLE_REGEX.test(title)) continue;
          const meta = inferZoneAndMode(`${title} ${loc}`);
          const cleanCompany = company || "LinkedIn Employer";
          jobs.push({
            req_id: extractReqId(link),
            title,
            company: cleanCompany,
            location: loc || location,
            url: link,
            score: computeInitialScore(title, cleanCompany, loc),
            is_remote: meta.is_remote,
            work_mode: meta.work_mode,
            zone: meta.zone,
            sponsorship_status: "Not Specified",
            sponsorship_code: "NOT_SPECIFIED",
            posted_label: timeWindowSeconds <= 86400 ? "Past 24h" : "LinkedIn Open",
            salary_range: null,
            keywords: extractKeywords(title),
            source: "LinkedIn Live",
            description: `${title} at ${cleanCompany} (${loc || location})`,
          });
        }
      } catch {
        // Ignore single page failure
      }
    })
  );

  return jobs;
}

// 4. USAJOBS Live with real PositionRemuneration salary extraction
async function fetchUsajobsLive(keyword: string, includeItSeries = false): Promise<CandidateJob[]> {
  const apiKey = (process.env.USAJOBS_API_KEY || "").trim();
  const ua = (process.env.USAJOBS_USER_AGENT || "modi.darshan268@gmail.com").trim();
  if (!apiKey) return [];
  try {
    const queryParam = includeItSeries
      ? `JobCategoryCode=2210&ResultsPerPage=100`
      : `Keyword=${encodeURIComponent(keyword)}&ResultsPerPage=100`;
    const res = await fetch(`https://data.usajobs.gov/api/search?${queryParam}`, {
      headers: { "Authorization-Key": apiKey, "User-Agent": ua, Host: "data.usajobs.gov" },
      signal: AbortSignal.timeout(7000),
    });
    await logApiUsage({
      provider: "usajobs",
      endpoint: "/api/search",
      unitsUsed: 1,
      unitType: "request",
      statusCode: res.status,
    });
    if (!res.ok) return [];
    const data = await res.json();
    const items = data?.SearchResult?.SearchResultItems || [];
    const out: CandidateJob[] = [];
    for (const item of items) {
      const m = item?.MatchedObjectDescriptor;
      if (!m?.PositionTitle || !m?.PositionURI) continue;
      const loc = String(m.PositionLocationDisplay || "United States");
      if (NON_US_REGEX.test(loc) || EXCLUDE_TITLE_REGEX.test(m.PositionTitle)) continue;

      let salaryRange: string | null = null;
      const rem = Array.isArray(m.PositionRemuneration) ? m.PositionRemuneration[0] : null;
      if (rem?.MinimumRange && rem?.MaximumRange) {
        const minSal = Math.round(Number(rem.MinimumRange));
        const maxSal = Math.round(Number(rem.MaximumRange));
        if (minSal >= 30000 && maxSal >= minSal) {
          salaryRange = `$${minSal.toLocaleString()} - $${maxSal.toLocaleString()}`;
        }
      }

      const meta = inferZoneAndMode(`${m.PositionTitle} ${loc}`);
      const org = m.OrganizationName || "Federal Agency";
      out.push({
        req_id: extractReqId(m.PositionURI),
        title: m.PositionTitle,
        company: org,
        location: loc,
        url: m.PositionURI,
        score: computeInitialScore(m.PositionTitle, org, loc),
        is_remote: meta.is_remote,
        work_mode: meta.work_mode,
        zone: meta.zone,
        sponsorship_status: "US Citizen Required",
        sponsorship_code: "GC_OR_CITIZEN_REQ",
        posted_label: "USAJOBS Live",
        salary_range: salaryRange,
        keywords: extractKeywords(`${m.PositionTitle} ${m.QualificationSummary || ""}`),
        source: "USAJOBS",
        description: String(m.UserArea?.Details?.JobSummary || m.QualificationSummary || "").slice(0, 1500),
      });
    }
    return out;
  } catch {
    return [];
  }
}

function canonicalizeJobUrlForDedup(rawUrl?: string | null): string {
  const s = (rawUrl || "").trim();
  if (!s) return "";
  try {
    const u = new URL(s);
    for (const key of ["source", "utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content", "gh_src"]) {
      u.searchParams.delete(key);
    }
    return `${u.origin}${u.pathname.replace(/\/+$/, "")}${u.searchParams.toString() ? `?${u.searchParams.toString()}` : ""}`.toLowerCase();
  } catch {
    return s.toLowerCase();
  }
}


const NON_US_TITLE_RX = /\b(anz|cdmx|brazil|japan|emea|apac|german-speaking|french speaking|united kingdom|london|dublin|toronto|bengaluru|bangalore|hyderabad)\b/i;

function normalizeJobUrl(rawUrl: string): string {
  try {
    const u = new URL(String(rawUrl || "").trim());
    for (const k of Array.from(u.searchParams.keys())) {
      if (/^(utm_|gh_src|srsltid|ref|source|trk)/i.test(k)) u.searchParams.delete(k);
    }
    u.hash = "";
    return u.toString().replace(/\/+$/, "").toLowerCase();
  } catch {
    return String(rawUrl || "").trim().toLowerCase();
  }
}

function passesUniversalIngestionGate(row: {
  url?: string | null;
  company?: string | null;
  title?: string | null;
  source?: string | null;
  salary_text?: string | null;
}): boolean {
  const url = String(row.url || "").trim();
  const title = String(row.title || "");
  const salary = String(row.salary_text || "");
  const source = String(row.source || "");

  if (!url) return false;
  if (NON_US_TITLE_RX.test(title)) return false;
  if (/£/.test(salary) || /£/.test(title)) return false;
  if (/linkedin easy apply/i.test(source) && /linkedin\.com\/jobs\/view\//i.test(url)) return true;

  return isDirectJobLandingUrl(url, String(row.company || ""), title);
}


function normalizeRoleKey(company?: string | null, title?: string | null): string {
  const c = String(company || "").toLowerCase().replace(/[^a-z0-9]/g, "");
  const t = String(title || "")
    .toLowerCase()
    .replace(/\s*[-–|]\s*(remote|hybrid|onsite).*$/i, "")
    .replace(/[^a-z0-9]/g, "");
  return c && t ? `${c}::${t}` : "";
}

async function filterAndDedupeAgainstDb<T extends {
  url?: string | null;
  company?: string | null;
  title?: string | null;
  source?: string | null;
  salary_text?: string | null;
}>(client: any, input: T | T[]): Promise<T[]> {
  const rows = Array.isArray(input) ? input : [input];
  if (rows.length === 0) return [];
  const existingUrls = new Set<string>();
  const existingRoleKeys = new Set<string>();

  try {
    const candidateUrls = Array.from(new Set(rows.map((r) => normalizeJobUrl(r.url || "")).filter(Boolean)));
    const candidateCompanies = Array.from(new Set(rows.map((r) => String(r.company || "").trim()).filter(Boolean)));
    for (let i = 0; i < candidateUrls.length; i += 400) {
      const { data: byUrl } = await client
        .from("verified_jobs")
        .select("url, company, title")
        .in("url", candidateUrls.slice(i, i + 400));
      for (const r of byUrl || []) {
        const u = normalizeJobUrl(r.url || "");
        if (u) existingUrls.add(u);
        const rk = normalizeRoleKey(r.company, r.title);
        if (rk) existingRoleKeys.add(rk);
      }
    }
    if (candidateCompanies.length > 0) {
      const { data: byComp } = await client
        .from("verified_jobs")
        .select("url, company, title")
        .eq("is_active", true)
        .in("company", candidateCompanies.slice(0, 80))
        .limit(1000);
      for (const r of byComp || []) {
        const u = normalizeJobUrl(r.url || "");
        if (u) existingUrls.add(u);
        const rk = normalizeRoleKey(r.company, r.title);
        if (rk) existingRoleKeys.add(rk);
      }
    }
  } catch {}

  const out: T[] = [];
  for (const row of rows) {
    if (!passesUniversalIngestionGate(row)) continue;
    const normUrl = normalizeJobUrl(row.url || "");
    const roleKey = normalizeRoleKey(row.company, row.title);

    if (!normUrl || existingUrls.has(normUrl)) continue;
    if (roleKey && existingRoleKeys.has(roleKey)) continue;

    existingUrls.add(normUrl);
    if (roleKey) existingRoleKeys.add(roleKey);

    out.push({
      ...row,
      url: normUrl,
    });
  }

  // Verify incoming candidates within Cloudflare 50-subrequest budget (Sweep-Active audits the full catalog continuously)
  const verifiedLive: T[] = [];
  const candidatesToProbe = out.slice(0, 8);
  const CONCURRENCY = 10;
  for (let i = 0; i < candidatesToProbe.length; i += CONCURRENCY) {
    const batch = candidatesToProbe.slice(i, i + CONCURRENCY);
    const checks = await Promise.all(
      batch.map(async (item) => {
        const res = await verifyJobLiveness(String(item.url || ""));
        return { item, res };
      })
    );
    for (const { item, res } of checks) {
      if (res.status === "LIVE") {
        verifiedLive.push({ ...item, failed_checks: 0 } as T);
      }
    }
  }
  return verifiedLive;
}


async function runTwoStrikeSweep(client: any, limit = 75) {
  const { data: rows } = await client
    .from("verified_jobs")
    .select("id, url, failed_checks")
    .eq("is_active", true)
    .order("last_verified_at", { ascending: true, nullsFirst: true })
    .limit(limit);

  const candidates = rows || [];
  const nowIso = new Date().toISOString();
  let live = 0, closed = 0, strike1 = 0, strike2 = 0;

  for (let i = 0; i < candidates.length; i += 15) {
    const batch = candidates.slice(i, i + 15);
    await Promise.all(
      batch.map(async (row: any) => {
        const res = await verifyJobLiveness(row.url || "");
        const prev = Number(row.failed_checks || 0);
        if (res.status === "LIVE") {
          live++;
          await client.from("verified_jobs").update({ failed_checks: 0, last_verified_at: nowIso }).eq("id", row.id);
        } else if (res.status === "CONFIRMED_CLOSED") {
          closed++;
          await client.from("verified_jobs").update({ is_active: false, failed_checks: prev + 1, last_verified_at: nowIso }).eq("id", row.id);
        } else {
          const next = prev + 1;
          if (next >= 2) {
            strike2++;
            await client.from("verified_jobs").update({ is_active: false, failed_checks: next, last_verified_at: nowIso }).eq("id", row.id);
          } else {
            strike1++;
            await client.from("verified_jobs").update({ failed_checks: next, last_verified_at: nowIso }).eq("id", row.id);
          }
        }
      })
    );
  }
  return { swept: candidates.length, live, closed, strike1, strike2 };
}

async function fetchSpGlobalUsJobs(): Promise<CandidateJob[]> {
  const out: CandidateJob[] = [];
  const nonUsRx = /\b(india|gurgaon|gurugram|hyderabad|bengaluru|bangalore|mumbai|pune|chennai|noida|united kingdom|\buk\b|london|manchester|canada|toronto|vancouver|montreal|germany|frankfurt|munich|berlin|france|paris|ireland|dublin|singapore|japan|tokyo|china|beijing|shanghai|hong kong|korea|seoul|australia|sydney|melbourne|philippines|manila|pakistan|islamabad|poland|warsaw|gdansk|spain|madrid|italy|milan|mexico|brazil|sao paulo|argentina|buenos aires|uae|dubai|sweden|stockholm|netherlands|amsterdam)\b/i;
  const usRx = /\b(united states|usa|\bus\b|new york|nyc|richmond|virginia|virginia beach|princeton|new jersey|chicago|illinois|boston|massachusetts|denver|colorado|charlotte|north carolina|atlanta|georgia|dallas|houston|austin|texas|san francisco|los angeles|california|seattle|washington|washington,?\s*dc|minneapolis|minnesota|tampa|orlando|florida|columbus|ohio|pittsburgh|philadelphia|pennsylvania|remote)\b|,\s*(AL|AK|AZ|AR|CA|CO|CT|DE|FL|GA|HI|ID|IL|IN|IA|KS|KY|LA|ME|MD|MA|MI|MN|MS|MO|MT|NE|NV|NH|NJ|NM|NY|NC|ND|OH|OK|OR|PA|RI|SC|SD|TN|TX|UT|VT|VA|WA|WV|WI|WY)\b/i;

  try {
    let page = 1;
    let total = Infinity;
    while (out.length < total && page <= 15) {
      const res = await fetch(`https://careers.spglobal.com/api/jobs?page=${page}&limit=100`, {
        headers: { Accept: "application/json", "User-Agent": "Mozilla/5.0" },
        signal: AbortSignal.timeout(12000),
      });
      if (!res.ok) break;
      const json = await res.json();
      total = Number(json.totalCount ?? json.count ?? json.total ?? 0);
      const jobs = Array.isArray(json.jobs) ? json.jobs : [];
      if (jobs.length === 0) break;

      for (const item of jobs) {
        const d = item?.data || item;
        const title = String(d?.title || "").trim();
        const loc = String(d?.full_location || d?.location_name || [d?.city, d?.state].filter(Boolean).join(", ") || "United States").trim();
        const countryRaw = String(d?.country || "").trim().toLowerCase();
        const applyUrl = String(d?.apply_url || d?.canonical_url || (d?.slug ? `https://careers.spglobal.com/jobs/${d.slug}` : "")).trim();
        if (!title || !applyUrl) continue;

        const isUkRow = /\b(united\s+kingdom|\buk\b|england|scotland|wales|london|manchester|birmingham|edinburgh|bristol|leeds|glasgow|oxford|cambridge|reading)\b/i.test(loc) || ["uk", "gb", "gbr", "united kingdom"].includes(countryRaw);
        const isUsRow = !isUkRow && (usRx.test(loc) || ["united states", "us", "usa", "united states of america"].includes(countryRaw));
        if (!isUsRow && !isUkRow) continue;

        const reqId = String(d?.req_id || d?.slug || "").trim();
        const isRemote = /remote/i.test(`${title} ${loc} ${d?.location_type || ""}`);
        const isHybrid = /hybrid/i.test(`${title} ${loc} ${d?.location_type || ""}`);
        const cleanDesc = String(d?.description || "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 12000) || `${title} at S&P Global (${loc})`;

        out.push({
          company: "S&P Global",
          title,
          location: loc,
          country_code: isUkRow ? "GB" : "US",
          country: isUkRow ? "United Kingdom" : "United States",
          url: applyUrl,
          req_id: reqId || "SPGI-API",
          source: "S&P Global",
          is_remote: isRemote,
          work_mode: isRemote ? "Remote" : isHybrid ? "Hybrid" : "On-Site",
          salary_range: null,
          description: cleanDesc,
          score: 90,
          zone: isUkRow ? (isRemote ? "UK Remote" : "UK") : (isRemote ? "US Remote" : "National US"),
          sponsorship_status: "Not Specified",
          sponsorship_code: "NOT_SPECIFIED",
          posted_label: "Recently posted",
          keywords: ["S&P Global", "Financial Services", "Analytics"],
        });
      }
      page += 1;
    }
  } catch {
    // Non-blocking fallback
  }
  return out;
}


export async function GET(req: NextRequest) {
  // Auto-trigger full-app 12-gate self-heal on cron ticks whenever Plan B heartbeat is stale (>45m)
  try {
    const u = new URL(req.url);
    if (u.searchParams.get("autoHealCheck") !== "0") {
      const sbUrl = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
      const sbKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
      if (sbUrl && sbKey) {
        const hbRes = await fetch(
          `${sbUrl}/rest/v1/api_usage_logs?select=created_at&provider=eq.plan_b_heartbeat&order=created_at.desc&limit=1`,
          { headers: { apikey: sbKey, Authorization: `Bearer ${sbKey}` }, cache: "no-store" }
        ).catch(() => null);
        const hbRows = hbRes && hbRes.ok ? await hbRes.json().catch(() => []) : [];
        const lastTs = hbRows?.[0]?.created_at ? new Date(hbRows[0].created_at).getTime() : 0;
        if (!lastTs || Date.now() - lastTs > 45 * 60 * 1000) {
          const healSecret = (process.env.CRON_SECRET || process.env.ADMIN_SECRET || "").trim();
          if (healSecret) {
            await fetch(`${u.origin}/api/admin/heal-gates?autoHealCheck=0`, {
              method: "POST",
              headers: { Authorization: `Bearer ${healSecret}`, "x-cloudflare-cron": "1" },
            }).catch(() => {});
          }
        }
      }
    }
  } catch {}
  // Plan B Egress Circuit Breaker: protect Supabase Free Tier (5 GB/month) during cron runs
  if (process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY) {
    const { createClient: createGuardClient } = await import("@supabase/supabase-js");
    const guardSupabase = createGuardClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL,
      process.env.SUPABASE_SERVICE_ROLE_KEY,
      { auth: { persistSession: false } }
    );
    const budget = await checkCronEgressBudget(guardSupabase, 288);
    if (!budget.allowed) {
      // Record Plan B heartbeat telemetry in api_usage_logs so /admin health monitor stays fresh
  try {
    if (process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY) {
      const { createClient: createHbClient } = await import("@supabase/supabase-js");
      const hbSupabase = createHbClient(
        process.env.NEXT_PUBLIC_SUPABASE_URL,
        process.env.SUPABASE_SERVICE_ROLE_KEY,
        { auth: { persistSession: false } }
      );
      await hbSupabase.from("api_usage_logs").insert({
        provider: "plan_b_heartbeat",
        endpoint: JSON.stringify({ source: "cf-worker-live-sync", ts: new Date().toISOString() }).slice(0, 120),
        units_used: 1,
        unit_type: "sync",
        status_code: 200,
        created_at: new Date().toISOString(),
      });
    }
  } catch {}

  return Response.json({ ok: true, skipped: true, reason: budget.reason }, { status: 200 });
    }
  }

  const cronSecret = (process.env.CRON_SECRET || "").trim();
  const auth = req.headers.get("authorization") || "";
  const isInternalCron = req.headers.get("x-cloudflare-cron") === "1";
  if (cronSecret && !isInternalCron && auth !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: "Unauthorized cron trigger" }, { status: 401 });
  }
  const syntheticReq = new NextRequest(req.url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ validateBatchSize: 4 }),
  });
  return POST(syntheticReq);
}

export async function POST(req: NextRequest) {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL || "";
  const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || "";

  if (!supabaseUrl || !supabaseKey) {
    return NextResponse.json({ error: "Supabase credentials missing" }, { status: 500 });
  }

  let body: { role?: string; location?: string; page?: number; bulkItSweep?: boolean; validateBatchSize?: number; validateOnly?: boolean } = {};
  try {
    body = await req.json();
  } catch {
    body = {};
  }

  const requestedRole = typeof body?.role === "string" ? body.role.trim() : "";
  const requestedLocation =
    typeof body?.location === "string" && body.location.trim() ? body.location.trim() : "United States";
  const bulkItSweep = Boolean(body?.bulkItSweep);
  const validateOnly = Boolean(body?.validateOnly);
  const validateBatchSize =
    typeof body?.validateBatchSize === "number" && body.validateBatchSize > 0
      ? Math.min(500, Math.floor(body.validateBatchSize))
      : 4;

  const supabase = createServiceClient();
  const nowIso = new Date().toISOString();

  // Portfolio sync runs on its dedicated ATS-Portfolio cron lane to preserve Serper budget here

  const cycle = Math.floor(Date.now() / (10 * 60 * 1000));
  const trackIndex = cycle % 8;
  const serperPage =
    typeof body?.page === "number" && body.page >= 1 ? Math.min(5, body.page) : (Math.floor(cycle / 8) % 2) + 1;

  const titleTracks = [
    [
      { label: "Sysco Direct", fallback: "Sysco", q: 'site:careers.sysco.com "Analyst"', rx: /careers\.sysco\.com\/.*job/i },
      { label: "Big Bank Direct", fallback: "JPMorgan Chase", q: 'site:jpmc.fa.oraclecloud.com "Data Analyst"', rx: /jpmc\.fa\.oraclecloud\.com/i },
      { label: "Big Bank Direct", fallback: "Wells Fargo", q: 'site:wellsfargojobs.com "Data Analyst"', rx: /wellsfargojobs\.com\/.*job/i },
      { label: "UK ATS Careers", fallback: "UK ATS Careers", q: 'United Kingdom London Manchester Edinburgh Bristol careers', rx: /boards\.greenhouse\.io|jobs\.lever\.co|jobs\.ashbyhq\.com|myworkdayjobs\.com/i },
      { label: "UK Remote Careers", fallback: "UK Remote Careers", q: 'UK Remote corporate careers ATS', rx: /boards\.greenhouse\.io|jobs\.lever\.co|jobs\.ashbyhq\.com|myworkdayjobs\.com/i },
      { label: "Workday Enterprise", fallback: "Workday Enterprise", q: 'site:myworkdayjobs.com "Data Analyst"', rx: /myworkdayjobs\.com\/.+\/job\//i },
      { label: "SmartRecruiters Direct", fallback: "SmartRecruiters Employer", q: 'site:jobs.smartrecruiters.com "Data Analyst"', rx: /jobs\.smartrecruiters\.com\/[^/]+\/[a-z0-9-]+/i },
    ],
    [
      { label: "Workday Enterprise", fallback: "Workday Enterprise", q: 'site:myworkdayjobs.com "IT Project Manager"', rx: /myworkdayjobs\.com\/.+\/job\//i },
      { label: "Ashby / Greenhouse", fallback: "Ashby / Greenhouse", q: 'site:boards.greenhouse.io "Project Manager"', rx: /boards\.greenhouse\.io\/[^/]+\/jobs\/\d+/i },
      { label: "Lever / Greenhouse", fallback: "Lever / Greenhouse", q: 'site:jobs.lever.co "Project Manager"', rx: /jobs\.lever\.co\/[^/]+\/[a-z0-9-]+/i },
      { label: "Workday Enterprise", fallback: "Workday Enterprise", q: 'site:myworkdayjobs.com "Scrum Master"', rx: /myworkdayjobs\.com\/.+\/job\//i },
      { label: "iCIMS Direct", fallback: "Enterprise ATS", q: 'site:icims.com/jobs "Project Manager"', rx: /icims\.com\/jobs\/\d+/i },
    ],
    [
      { label: "Workday Enterprise", fallback: "Workday Enterprise", q: 'site:myworkdayjobs.com "Technical Program Manager"', rx: /myworkdayjobs\.com\/.+\/job\//i },
      { label: "Ashby / Greenhouse", fallback: "Ashby / Greenhouse", q: 'site:boards.greenhouse.io "Technical Program Manager"', rx: /boards\.greenhouse\.io\/[^/]+\/jobs\/\d+/i },
      { label: "Ashby / Greenhouse", fallback: "Ashby / Greenhouse", q: 'site:jobs.ashbyhq.com "Program Manager"', rx: /jobs\.ashbyhq\.com\/[^/]+\/[a-z0-9-]+/i },
      { label: "Big Bank Direct", fallback: "Capital One", q: 'site:capitalonecareers.com "Program Manager"', rx: /capitalonecareers\.com\/.*job/i },
      { label: "SmartRecruiters Direct", fallback: "SmartRecruiters Employer", q: 'site:jobs.smartrecruiters.com "Program Manager"', rx: /jobs\.smartrecruiters\.com\/[^/]+\/[a-z0-9-]+/i },
    ],
    [
      { label: "Ashby / Greenhouse", fallback: "Ashby / Greenhouse", q: 'site:boards.greenhouse.io "Product Manager"', rx: /boards\.greenhouse\.io\/[^/]+\/jobs\/\d+/i },
      { label: "Ashby / Greenhouse", fallback: "Ashby / Greenhouse", q: 'site:jobs.ashbyhq.com "Product Manager"', rx: /jobs\.ashbyhq\.com\/[^/]+\/[a-z0-9-]+/i },
      { label: "Workday Enterprise", fallback: "Workday Enterprise", q: 'site:myworkdayjobs.com "Product Owner"', rx: /myworkdayjobs\.com\/.+\/job\//i },
      { label: "Big Bank Direct", fallback: "Citigroup", q: 'site:jobs.citi.com "Product Manager"', rx: /jobs\.citi\.com\/.*job/i },
      { label: "Workday Enterprise", fallback: "Workday Enterprise", q: 'site:myworkdayjobs.com "Business Intelligence Analyst"', rx: /myworkdayjobs\.com\/.+\/job\//i },
    ],
    [
      { label: "Ashby / Greenhouse", fallback: "Ashby / Greenhouse", q: 'site:boards.greenhouse.io "Software Engineer"', rx: /boards\.greenhouse\.io\/[^/]+\/jobs\/\d+/i },
      { label: "Ashby / Greenhouse", fallback: "Ashby / Greenhouse", q: 'site:jobs.ashbyhq.com "Software Engineer"', rx: /jobs\.ashbyhq\.com\/[^/]+\/[a-z0-9-]+/i },
      { label: "Workday Enterprise", fallback: "Workday Enterprise", q: 'site:myworkdayjobs.com "Software Engineer"', rx: /myworkdayjobs\.com\/.+\/job\//i },
      { label: "Lever / Greenhouse", fallback: "Lever / Greenhouse", q: 'site:jobs.lever.co "Software Engineer"', rx: /jobs\.lever\.co\/[^/]+\/[a-z0-9-]+/i },
      { label: "Ashby / Greenhouse", fallback: "Ashby / Greenhouse", q: 'site:boards.greenhouse.io "Analytics Engineer"', rx: /boards\.greenhouse\.io\/[^/]+\/jobs\/\d+/i },
    ],
    [
      { label: "Workday Enterprise", fallback: "Workday Enterprise", q: 'site:myworkdayjobs.com "Cloud Engineer"', rx: /myworkdayjobs\.com\/.+\/job\//i },
      { label: "Workday Enterprise", fallback: "Workday Enterprise", q: 'site:myworkdayjobs.com "DevOps Engineer"', rx: /myworkdayjobs\.com\/.+\/job\//i },
      { label: "Ashby / Greenhouse", fallback: "Ashby / Greenhouse", q: 'site:boards.greenhouse.io "Site Reliability Engineer"', rx: /boards\.greenhouse\.io\/[^/]+\/jobs\/\d+/i },
      { label: "Workday Enterprise", fallback: "Workday Enterprise", q: 'site:myworkdayjobs.com "Systems Engineer"', rx: /myworkdayjobs\.com\/.+\/job\//i },
      { label: "Ashby / Greenhouse", fallback: "Ashby / Greenhouse", q: 'site:jobs.ashbyhq.com "Data Engineer"', rx: /jobs\.ashbyhq\.com\/[^/]+\/[a-z0-9-]+/i },
    ],
    [
      { label: "Workday Enterprise", fallback: "Workday Enterprise", q: 'site:myworkdayjobs.com "Cybersecurity"', rx: /myworkdayjobs\.com\/.+\/job\//i },
      { label: "Workday Enterprise", fallback: "Workday Enterprise", q: 'site:myworkdayjobs.com "Information Security"', rx: /myworkdayjobs\.com\/.+\/job\//i },
      { label: "Workday Enterprise", fallback: "Workday Enterprise", q: 'site:myworkdayjobs.com "Network Engineer"', rx: /myworkdayjobs\.com\/.+\/job\//i },
      { label: "Ashby / Greenhouse", fallback: "Ashby / Greenhouse", q: 'site:boards.greenhouse.io "QA Engineer"', rx: /boards\.greenhouse\.io\/[^/]+\/jobs\/\d+/i },
      { label: "Workday Enterprise", fallback: "Workday Enterprise", q: 'site:myworkdayjobs.com "Senior Data Analyst"', rx: /myworkdayjobs\.com\/.+\/job\//i },
    ],
    [
      { label: "Workday Enterprise", fallback: "Workday Enterprise", q: 'site:myworkdayjobs.com "Salesforce"', rx: /myworkdayjobs\.com\/.+\/job\//i },
      { label: "Workday Enterprise", fallback: "Workday Enterprise", q: 'site:myworkdayjobs.com "ServiceNow"', rx: /myworkdayjobs\.com\/.+\/job\//i },
      { label: "Workday Enterprise", fallback: "Workday Enterprise", q: 'site:myworkdayjobs.com "SAP"', rx: /myworkdayjobs\.com\/.+\/job\//i },
      { label: "Workday Enterprise", fallback: "Workday Enterprise", q: 'site:myworkdayjobs.com "Solutions Architect"', rx: /myworkdayjobs\.com\/.+\/job\//i },
      { label: "Workday Enterprise", fallback: "Workday Enterprise", q: 'site:myworkdayjobs.com "Snowflake" "Data"', rx: /myworkdayjobs\.com\/.+\/job\//i },
    ],
  ];

  const linkedInQueries = [
    "Data Analyst",
    "Senior Data Analyst",
    "Business Intelligence Analyst",
    "Analytics Engineer",
    "Snowflake Data Analyst",
    "IT Project Manager",
    "Technical Program Manager",
    "Product Manager",
    "Software Engineer",
    "Cloud DevOps Engineer",
    "Cybersecurity Engineer",
    "Solutions Architect",
  ];
  const usajobsKeywords = [
    "Data Analyst",
    "IT Project Manager",
    "Program Manager",
    "Product Manager",
    "Software Engineer",
    "Cloud Engineer",
    "Cybersecurity",
    "Network Engineer",
  ];

  const activeTrack = requestedRole
    ? [
        {
          label: "Workday Enterprise",
          fallback: "Workday Enterprise",
          q: `site:myworkdayjobs.com "${requestedRole}"`,
          rx: /myworkdayjobs\.com\/.+\/job\//i,
        },
        {
          label: "Ashby / Greenhouse",
          fallback: "Ashby / Greenhouse",
          q: `site:boards.greenhouse.io "${requestedRole}"`,
          rx: /boards\.greenhouse\.io\/[^/]+\/jobs\/\d+/i,
        },
        {
          label: "Ashby / Greenhouse",
          fallback: "Ashby / Greenhouse",
          q: `site:jobs.ashbyhq.com "${requestedRole}"`,
          rx: /jobs\.ashbyhq\.com\/[^/]+\/[a-z0-9-]+/i,
        },
        {
          label: "Lever / Greenhouse",
          fallback: "Lever / Greenhouse",
          q: `site:jobs.lever.co "${requestedRole}"`,
          rx: /jobs\.lever\.co\/[^/]+\/[a-z0-9-]+/i,
        },
        {
          label: "Indeed Live",
          fallback: "Indeed Employer",
          q: `site:indeed.com/viewjob "${requestedRole}"`,
          rx: /indeed\.com\/viewjob/i,
        },
      ]
    : bulkItSweep
    ? titleTracks.flat()
    : titleTracks[trackIndex];

  const ghBoardsToQuery =
    bulkItSweep || requestedRole
      ? GREENHOUSE_BOARDS
      : GREENHOUSE_BOARDS.slice((trackIndex * 2) % GREENHOUSE_BOARDS.length, ((trackIndex * 2) % GREENHOUSE_BOARDS.length) + 2);

  const leverBoardsToQuery =
    bulkItSweep || requestedRole
      ? LEVER_BOARDS
      : LEVER_BOARDS.slice(trackIndex % LEVER_BOARDS.length, (trackIndex % LEVER_BOARDS.length) + 1);

  const ashbyBoardsToQuery =
    bulkItSweep || requestedRole
      ? ASHBY_BOARDS
      : ASHBY_BOARDS.slice(trackIndex % ASHBY_BOARDS.length, (trackIndex % ASHBY_BOARDS.length) + 1);

  const liQueriesToRun = bulkItSweep
    ? linkedInQueries
    : requestedRole
    ? [requestedRole]
    : [
        linkedInQueries[trackIndex % linkedInQueries.length],
      ];

  const [synDirect, ghDirect, leverDirect, ashbyDirect, serperResults, liResults, usaResults] = await Promise.all([
    fetchSynchronyUSDirect(requestedRole || undefined),
    fetchGreenhouseBoardsDirect(ghBoardsToQuery, requestedRole || undefined),
    fetchLeverBoardsDirect(leverBoardsToQuery, requestedRole || undefined),
    fetchAshbyBoardsDirect(ashbyBoardsToQuery, requestedRole || undefined),
    Promise.all(
      (bulkItSweep || requestedRole ? activeTrack : activeTrack.slice(0, 3)).map((t) =>
        fetchSerperBatch(t.label, t.fallback, t.q, t.rx, serperPage)
      )
    ).then((arr) => arr.flat()),
    Promise.all(
      liQueriesToRun.map((q) =>
        fetchLinkedInGuest(q, requestedLocation, bulkItSweep ? 4 : 2, bulkItSweep ? 2592000 : 604800)
      )
    ).then((arr) => arr.flat()),
    fetchUsajobsLive(requestedRole || usajobsKeywords[trackIndex], !requestedRole),
  ]);

  const deduped = new Map<string, CandidateJob>();
  for (const job of [...synDirect, ...ghDirect, ...leverDirect, ...ashbyDirect, ...serperResults, ...liResults, ...usaResults]) {
    const cUrl = canonicalizeJobUrl(job.url);
    const compKey = buildJobDedupeKey(job);
    const key = cUrl || compKey || normalizePair(job.company, job.title);
    if (!deduped.has(key)) deduped.set(key, job);
  }
  const allDeduped = Array.from(deduped.values());
  const candidates = (requestedRole || bulkItSweep) ? allDeduped : allDeduped.slice(0, 120);

  const canonicalToDbUrl = new Map<string, string>();
  const existingCompositeSet = new Set<string>();
  const candidateRawUrls = Array.from(new Set(candidates.map((c) => String(c.url || "").trim()).filter(Boolean)));
  const candidateCompanies = Array.from(new Set(candidates.map((c) => String(c.company || "").trim()).filter(Boolean)));
  for (let i = 0; i < candidateRawUrls.length; i += 400) {
    const { data: urlBatch } = await supabase
      .from("verified_jobs")
      .select("url, company, title, location, req_id")
      .in("url", candidateRawUrls.slice(i, i + 400));
    for (const r of urlBatch || []) {
      const cUrl = canonicalizeJobUrl(r.url);
      if (cUrl && r.url && !canonicalToDbUrl.has(cUrl)) canonicalToDbUrl.set(cUrl, r.url);
      if (r.company) {
        existingCompositeSet.add(buildJobDedupeKey(r));
        if (r.title) existingCompositeSet.add(normalizePair(r.company, r.title));
      }
    }
  }
  if (candidateCompanies.length > 0) {
    const { data: compBatch } = await supabase
      .from("verified_jobs")
      .select("url, company, title, location, req_id")
      .eq("is_active", true)
      .in("company", candidateCompanies.slice(0, 80))
      .limit(1000);
    for (const r of compBatch || []) {
      const cUrl = canonicalizeJobUrl(r.url);
      if (cUrl && r.url && !canonicalToDbUrl.has(cUrl)) canonicalToDbUrl.set(cUrl, r.url);
      if (r.company) {
        existingCompositeSet.add(buildJobDedupeKey(r));
        if (r.title) existingCompositeSet.add(normalizePair(r.company, r.title));
      }
    }
  }

  const matchedExistingUrls: string[] = [];
  const seenBatchUrls = new Set<string>();
  const seenBatchKeys = new Set<string>();
  const newRows: any[] = [];

  for (const c of candidates) {
    const cUrl = canonicalizeJobUrl(c.url);
    const compKey = buildJobDedupeKey(c);
    const pairKey = normalizePair(c.company, c.title);
    const matchedDbUrl = cUrl ? canonicalToDbUrl.get(cUrl) : undefined;
    if (matchedDbUrl) {
      matchedExistingUrls.push(matchedDbUrl);
      continue;
    }
    if ((compKey && existingCompositeSet.has(compKey)) || existingCompositeSet.has(pairKey)) {
      continue;
    }
    if ((cUrl && seenBatchUrls.has(cUrl)) || (compKey && seenBatchKeys.has(compKey)) || seenBatchKeys.has(pairKey)) {
      continue;
    }

    if (cUrl) seenBatchUrls.add(cUrl);
    if (compKey) seenBatchKeys.add(compKey);
    seenBatchKeys.add(pairKey);

    newRows.push({
      id: crypto.randomUUID(),
      req_id: c.req_id,
      title: c.title,
      company: c.company,
      location: c.location,
      url: c.url,
      score: c.score,
      is_remote: c.is_remote,
      work_mode: c.work_mode,
      zone: c.zone,
      sponsorship_status: c.sponsorship_status,
      sponsorship_code: c.sponsorship_code,
      posted_label: c.posted_label,
      salary_range: c.salary_range,
      keywords: c.keywords,
      source: c.source,
      description: c.description,
      is_active: true,
      applied: false,
      first_seen_at: nowIso,
      last_verified_at: nowIso,
    });
  }

  let insertedRows: any[] = [];
  let insertError: string | null = null;
  if (newRows.length > 0) {
    for (let i = 0; i < newRows.length; i += 400) {
      const chunk = newRows.slice(i, i + 400);
      const { data: upserted, error } = await supabase
        .from("verified_jobs")
        .upsert(await filterAndDedupeAgainstDb(supabase, chunk), { onConflict: "url", ignoreDuplicates: true })
        .select("id, url");
      if (error) {
        insertError = error.message;
        break;
      }
      if (upserted) insertedRows.push(...upserted);
    }
  }

  if (insertedRows.length > 0) {
    const byUrl = new Map(newRows.map((r: any) => [String(r?.url || "").trim(), r]));
    const enrichedInserted = insertedRows.map((ins: any) => ({
      ...(byUrl.get(String(ins?.url || "").trim()) || {}),
      id: ins.id,
      url: ins.url,
    }));
    await appendJobsToDeltaBuffer(enrichedInserted).catch(() => 0);
  }

  if (matchedExistingUrls.length > 0) {
    for (let i = 0; i < matchedExistingUrls.length; i += 400) {
      await supabase
        .from("verified_jobs")
        .update({ last_verified_at: nowIso }).eq("is_active", true)
        .in("url", matchedExistingUrls.slice(i, i + 400));
    }
  }

  // Validate oldest-verified active jobs in concurrent batches of 25 to purge withdrawn/closed postings
  const { data: staleCandidates } = await supabase
    .from("verified_jobs")
    .select("id, url")
    .eq("is_active", true)
    .order("last_verified_at", { ascending: true, nullsFirst: true })
    .limit(validateBatchSize);

  const removedIds: string[] = [];
  const removedUrls: string[] = [];
  const verifiedIds: string[] = [];

  // Subrequest budget guard: Sweep-Active lane handles expiry checks; keep live-sync under 50 subrequests
  const queue = (bulkItSweep ? (staleCandidates || []).slice(0, 5) : []);
  for (let i = 0; i < queue.length; i += 25) {
    const batch = queue.slice(i, i + 25);
    await Promise.all(
      batch.map(async (row: any) => {
        if (!row?.url) return;
        const check = await validateJobUrl(row.url, 4000);
        if (!check.valid) {
          removedIds.push(row.id);
          removedUrls.push(row.url);
        } else {
          verifiedIds.push(row.id);
        }
      })
    );
  }

  if (removedIds.length > 0) {
    for (let i = 0; i < removedIds.length; i += 400) {
      await supabase
        .from("verified_jobs")
        .update({ is_active: false, last_verified_at: nowIso })
        .in("id", removedIds.slice(i, i + 400));
    }
  }

  if (verifiedIds.length > 0) {
    for (let i = 0; i < verifiedIds.length; i += 400) {
      await supabase
        .from("verified_jobs")
        .update({ last_verified_at: nowIso })
        .in("id", verifiedIds.slice(i, i + 400));
    }
  }

    const liveSweep = bulkItSweep ? await runTwoStrikeSweep(supabase, 10).catch(() => null) : null;
  return NextResponse.json({
    ok: !insertError,
    success: !insertError,
    insertError,
    addedCount: insertedRows.length,
    addedJobs: insertedRows,
    bulkItSweep,
    requestedRole: requestedRole || null,
    trackIndex: requestedRole || bulkItSweep ? null : trackIndex,
    serperPage,
    candidatesFound: candidates.length,
    insertedCount: insertedRows.length,
    refreshedCount: matchedExistingUrls.length,
    removedCount: removedIds.length,
    removedUrls,
    insertedJobs: insertedRows,
  });
}
