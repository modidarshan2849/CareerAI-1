const AGGREGATOR_HOST_RX =
  /(jobilize\.com|lensa\.com|talent\.com|jooble\.org|adzuna\.|bebee\.com|learn4good\.com|whatjobs\.com|trabajo\.org|ziprecruiter\.com|simplyhired\.com|snagajob\.com)/i;

const GARBAGE_COMPANY_RX =
  /^(enterprise\s*employer|confidential|unknown|hiring\s*company|company\s*name|n\/?a|none|various|stealth|myworkdayjobs\.com|greenhouse\.io|lever\.co|ashbyhq\.com|linkedin\.com|indeed\.com)$/i;

const GARBAGE_TITLE_RX =
  /(\s[-–|]\s*(myworkdayjobs\.com|greenhouse|lever|ashby|workday|icims|smartrecruiters|linkedin|indeed)\s*$|jobs\s*&\s*positions\s+in\b|^jobs\s+at\b|^careers\s+at\b)/i;

const SYNTHETIC_DESC_RX =
  /(blocks automated description retrieval|click apply direct above to open the posting|unable to retrieve job description|javascript is required to view|enable cookies to continue)/i;

const CLOSED_TEXT_RX =
  /(not\s+currently\s+accepting\s+applications|no\s+longer\s+accepting\s+applications|applications\s+are\s+closed|this\s+job\s+is\s+no\s+longer\s+available|the\s+page\s+you\s+are\s+looking\s+for\s+doesn['’]?t\s+exist|job\s+posting\s+is\s+closed|requisition\s+has\s+been\s+closed|position\s+has\s+been\s+filled|closed-job|error\s+404)/i;

const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

export function isValidJobMetadata(job: {
  company?: string | null;
  title?: string | null;
  url?: string | null;
  description?: string | null;
}): { valid: boolean; reason?: string } {
  const company = String(job.company || "").trim();
  const title = String(job.title || "").trim();
  const url = String(job.url || "").trim();
  const desc = String(job.description || "").trim();

  if (!company || company.length < 2 || GARBAGE_COMPANY_RX.test(company)) {
    return { valid: false, reason: `invalid_company:${company}` };
  }
  if (!title || title.length < 4 || GARBAGE_TITLE_RX.test(title)) {
    return { valid: false, reason: `invalid_title:${title}` };
  }
  if (!url || !/^https?:\/\//i.test(url)) {
    return { valid: false, reason: "invalid_url" };
  }
  try {
    const parsedHost = new URL(url).hostname.toLowerCase();
    if (AGGREGATOR_HOST_RX.test(parsedHost)) {
      return { valid: false, reason: `aggregator_url:${parsedHost}` };
    }
  } catch {
    return { valid: false, reason: "invalid_url" };
  }
  if (SYNTHETIC_DESC_RX.test(desc)) {
    return { valid: false, reason: "synthetic_placeholder_description" };
  }
  return { valid: true };
}

function stripHtml(html: string): string {
  return String(html || "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|h[1-6])>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export async function verifyLiveJobStatus(rawUrl: string): Promise<{
  status: "OPEN" | "CLOSED" | "UNKNOWN";
  description?: string;
  location?: string;
  title?: string;
}> {
  const urlStr = String(rawUrl || "").trim();
  if (!urlStr) return { status: "CLOSED" };

  try {
    const u = new URL(urlStr);
    const host = u.hostname.toLowerCase();

    // 1. Workday CXS JSON API verification (bypasses HTML shell & detects closed reqs accurately)
    // Example: https://christianacare.wd5.myworkdayjobs.com/CCHS/job/Wilmington-DE/Title_JR94395
    if (host.includes("myworkdayjobs.com")) {
      const tenant = host.split(".")[0];
      const parts = u.pathname.split("/").filter(Boolean);
      const jobIdx = parts.findIndex((p) => p.toLowerCase() === "job");
      if (jobIdx >= 1 && parts.length > jobIdx + 1) {
        // Site is the segment right before /job (skipping locale like en-US if present)
        const site = parts[jobIdx - 1];
        const jobPath = parts.slice(jobIdx).join("/");
        const cxsUrl = `https://${host}/wday/cxs/${tenant}/${site}/${jobPath}`;
        const refererToUse = urlStr;
        const res = await fetch(cxsUrl, {
          headers: {
            "User-Agent": UA,
            Accept: "application/json",
            "Content-Type": "application/json",
            Referer: refererToUse,
          },
          signal: AbortSignal.timeout(6500),
        });
        if (res.status === 404 || res.status === 410 || res.status === 422) {
          return { status: "CLOSED" };
        }
        if (res.ok) {
          const data = await res.json().catch(() => null);
          const info = data?.jobPostingInfo;
          if (!info || !info.title) {
            return { status: "CLOSED" };
          }
          const cleanDesc = info.jobDescription ? stripHtml(info.jobDescription) : undefined;
          return {
            status: "OPEN",
            title: String(info.title || "").trim() || undefined,
            location: String(info.location || "").trim() || undefined,
            description: cleanDesc && cleanDesc.length > 140 ? cleanDesc.slice(0, 15000) : undefined,
          };
        }
      }
      return { status: "UNKNOWN" };
    }

    // 2. Greenhouse JSON API verification
    const ghMatch = urlStr.match(/(?:boards|job-boards)\.greenhouse\.io\/([^/]+)\/jobs\/(\d+)/i);
    if (ghMatch) {
      const res = await fetch(
        `https://boards-api.greenhouse.io/v1/boards/${ghMatch[1]}/jobs/${ghMatch[2]}`,
        { signal: AbortSignal.timeout(5500) }
      );
      if (res.status === 404 || res.status === 410) return { status: "CLOSED" };
      if (res.ok) {
        const data = await res.json().catch(() => null);
        if (!data?.id) return { status: "CLOSED" };
        const cleanDesc = data.content ? stripHtml(data.content) : undefined;
        return {
          status: "OPEN",
          title: data.title,
          location: data.location?.name,
          description: cleanDesc && cleanDesc.length > 140 ? cleanDesc.slice(0, 15000) : undefined,
        };
      }
      return { status: "UNKNOWN" };
    }

    // 3. Lever JSON API verification
    const leverMatch = urlStr.match(/jobs\.lever\.co\/([^/]+)\/([a-f0-9-]{20,})/i);
    if (leverMatch) {
      const res = await fetch(
        `https://api.lever.co/v0/postings/${leverMatch[1]}/${leverMatch[2]}`,
        { signal: AbortSignal.timeout(5500) }
      );
      if (res.status === 404 || res.status === 410) return { status: "CLOSED" };
      if (res.ok) {
        const data = await res.json().catch(() => null);
        if (!data?.id) return { status: "CLOSED" };
        return { status: "OPEN", title: data.text };
      }
      return { status: "UNKNOWN" };
    }

    // 4. LinkedIn guest job endpoint verification
    const liMatch = urlStr.match(/linkedin\.com\/jobs\/view\/(?:[^/?#]+-)?(\d{6,})/i);
    if (liMatch) {
      const res = await fetch(
        `https://www.linkedin.com/jobs-guest/jobs/api/jobPosting/${liMatch[1]}`,
        {
          headers: {
            "User-Agent": UA,
            Accept: "text/html,application/xhtml+xml",
            Referer: "https://www.linkedin.com/jobs/search/",
          },
          signal: AbortSignal.timeout(5500),
        }
      );
      if (res.status === 404 || res.status === 410) return { status: "CLOSED" };
      if (res.ok) {
        const html = await res.text();
        if (CLOSED_TEXT_RX.test(html) || html.includes("closed-job")) {
          return { status: "CLOSED" };
        }
        return { status: "OPEN" };
      }
      return { status: "UNKNOWN" };
    }

    const ghParamId = u.searchParams.get("gh_jid");
    if (ghParamId && /^\d{5,}$/.test(ghParamId)) {
      const orgSlug = host.replace(/^www\./, "").split(".")[0];
      try {
        const ghRes = await fetch(
          `https://boards-api.greenhouse.io/v1/boards/${orgSlug}/jobs/${ghParamId}`,
          { signal: AbortSignal.timeout(5000) }
        );
        if (ghRes.status === 404 || ghRes.status === 410) return { status: "CLOSED" };
        if (ghRes.ok) {
          const gData = await ghRes.json().catch(() => null);
          if (gData?.id) return { status: "OPEN", title: gData.title };
        }
      } catch {}
    }

    if (/\/(careers|jobs|positions)\/[^/]+/i.test(u.pathname)) {
      try {
        const pageRes = await fetch(urlStr, {
          headers: { "User-Agent": UA, Accept: "text/html" },
          signal: AbortSignal.timeout(5500),
          redirect: "follow",
        });
        if (pageRes.status === 404 || pageRes.status === 410) return { status: "CLOSED" };
        if (pageRes.ok) {
          const html = await pageRes.text();
          if (CLOSED_TEXT_RX.test(html)) return { status: "CLOSED" };
          return { status: "OPEN" };
        }
      } catch {}
    }

    // 5. BrassRing / generic career page check for closed requisitions
    if (host.includes("brassring.com") || /\/(careers|jobs|positions)\/[^/]+/i.test(u.pathname)) {
      try {
        const pageRes = await fetch(urlStr, {
          headers: { "User-Agent": UA, Accept: "text/html" },
          signal: AbortSignal.timeout(5500),
          redirect: "follow",
        });
        if (pageRes.status === 404 || pageRes.status === 410) return { status: "CLOSED" };
        if (pageRes.ok) {
          const html = await pageRes.text();
          const textOnly = stripHtml(html);
          if (
            CLOSED_TEXT_RX.test(html) ||
            CLOSED_TEXT_RX.test(textOnly) ||
            /job\s*(id|requisition)?\s*(is\s*)?(no\s+longer\s+available|closed|expired|filled|inactive)/i.test(textOnly)
          ) {
            return { status: "CLOSED" };
          }
          return { status: "OPEN" };
        }
      } catch {}
    }

    return { status: "UNKNOWN" };
  } catch {
    return { status: "UNKNOWN" };
  }
}


const ATS_HOST_RX =
  /(myworkdayjobs\.com|greenhouse\.io|ashbyhq\.com|lever\.co|smartrecruiters\.com|icims\.com|taleo\.net|jobvite\.com|bamboohr\.com|workable\.com|brassring\.com|usajobs\.gov|careers\.|jobs\.)/i;

function appendLinkedInSourceParam(rawUrl: string): string {
  try {
    const u = new URL(rawUrl);
    if (!u.searchParams.has("source")) u.searchParams.set("source", "LinkedIn");
    return u.toString();
  } catch {
    return rawUrl;
  }
}


const STRICT_BLOCKED_HOSTS_RX =
  /(linkedin\.com|indeed\.|glassdoor\.|ziprecruiter\.com|lensa\.com|jooble\.org|jobleads\.com|simplyhired\.com|talent\.com|bebee\.com|ladders\.com|theladders\.com|monster\.com|careerbuilder\.com|jobright\.ai|bandana\.com|oneroadmap\.io|builtin\.com|hiring\.cafe|hiringcafe\.com|simplify\.jobs|dice\.com|flexjobs\.com|flexwork\.co\.za|snagajob\.com|adzuna\.|jobilize\.com|learn4good\.com|wellfound\.com|remotive\.com|weworkremotely\.com|find\.jobsjobsjobs\.app|nomondays\.io|poachdev\.com|trabajo\.org|bespree\.com|karmyajobs\.com|skilledtrades\.com|jobs\.a16z\.com|jobs\.sequoiacap\.com|jobs\.greylock\.com|jobs\.accel\.com|jobs\.khoslaventures\.com|haystackapp\.io|jobmesh\.io|mccarthysearch\.com|talents\.vaia\.com|clearancejobs\.com|joinhandshake\.com|remoote\.app|builtinla\.com|builtin\.com|insidehighered\.com|amstat\.org|jobs\.performancefoodservice\.com|jaabz\.com|hercjobs\.org|joindevops\.com)/i;

const GENERIC_LANDING_PATH_RX =
  /^\/?$|^\/(en(-us)?\/)?(careers?|jobs?|search-jobs|job-search|find-jobs|browse-jobs)\/?$|^\/(en(-us)?\/)?(careers?|jobs?)\/(overview|search|search-jobs|search-results|home|index|careers\.html|all-jobs)\/?$|\/(search-jobs|search-results|job-search|find-jobs|browse-jobs)\/?$|\/careers\.html$/i;

const COMPANY_STOPWORDS = new Set([
  "inc", "llc", "ltd", "corp", "corporation", "company", "co", "group", "the",
  "and", "of", "for", "us", "usa", "america", "american", "global", "international",
  "services", "solutions", "technologies", "technology", "systems", "holdings", "partners"
]);

export function companyTokens(company: string): string[] {
  return String(company || "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !COMPANY_STOPWORDS.has(w));
}

export function isDirectJobLandingUrl(rawUrl: string, company = "", resultTitle = ""): boolean {
  try {
    const u = new URL(rawUrl);
    const lowerPath = u.pathname.toLowerCase().replace(/\/+$/, "");
    const hasExplicitJobIdParam =
      u.searchParams.has("gh_jid") ||
      u.searchParams.has("ashby_jid") ||
      u.searchParams.has("lever-source") ||
      u.searchParams.has("jobId") ||
      u.searchParams.has("jobid") ||
      u.searchParams.has("jid") ||
      u.searchParams.has("reqId") ||
      u.searchParams.has("requisitionId");
    if ((lowerPath.endsWith("/jobs") || lowerPath.endsWith("/careers") || lowerPath.endsWith("/open-positions")) && !hasExplicitJobIdParam) {
      return false;
    }
    if (
      (u.searchParams.has("tags1") ||
        u.searchParams.has("tags") ||
        u.searchParams.has("keywords") ||
        u.searchParams.has("facet")) &&
      !hasExplicitJobIdParam &&
      !/\/job\/[^/]+/i.test(lowerPath)
    ) {
      return false;
    }
    const host = u.hostname.toLowerCase();
    const path = u.pathname;
    const full = rawUrl.toLowerCase();

    if (STRICT_BLOCKED_HOSTS_RX.test(full)) return false;
    if (/\/login(?:[/?#]|$)/i.test(path)) return false;
    if (host.endsWith("usajobs.gov") && /\/job\/\d+/i.test(path)) return true;
    if (u.searchParams.get("gh_jid") && /^\d+$/.test(u.searchParams.get("gh_jid") || "")) return true;
    if (GENERIC_LANDING_PATH_RX.test(path)) return false;

    // Reject search/facet/tag landing URLs (e.g. /jobs?tags1=... or /search?q=...) lacking a job ID
    const hasSearchOrTagParam = Array.from(u.searchParams.keys()).some((k) =>
      /^(tags?\d*|facet|facets|filter|filters|keyword|keywords|query|q|location|category|department|page|sort)$/i.test(k)
    );
    const hasExplicitJobId =
      Boolean(u.searchParams.get("jobid") || u.searchParams.get("reqid") || u.searchParams.get("gh_jid")) ||
      /\/(job|jobs|position|positions|requisition|opening|jobdetail|details)\/[^/?#]{2,}|-\d{4,}(?:[/?#]|$)/i.test(path);
    if (hasSearchOrTagParam && !hasExplicitJobId) {
      return false;
    }


    // ATS-specific deep-link checks (reject portal roots)
    if (host.includes("myworkdayjobs.com")) {
      if (!/\/job\//i.test(path)) return false;
    } else if (host.includes("greenhouse.io")) {
      if (!/\/jobs\/\d+/i.test(path)) return false;
    } else if (host.includes("icims.com")) {
      if (!/\/jobs\/\d+\//i.test(path)) return false;
    } else if (host.includes("lever.co") || host.includes("ashbyhq.com")) {
      if (!/\/[a-f0-9-]{8,}/i.test(path)) return false;
    } else if (host.includes("rippling.com")) {
      if (!/\/jobs\/[a-f0-9-]{8,}/i.test(path)) return false;
    } else if (host.includes("smartrecruiters.com")) {
      if (!/\/\d{6,}/i.test(path)) return false;
    } else if (host.includes("paylocity.com")) {
      if (!/\/details\/\d+/i.test(path)) return false;
    } else if (host.includes("jobvite.com")) {
      if (!/\/job\//i.test(path)) return false;
    } else if (host.includes("oraclecloud.com") || host.includes("taleo.net")) {
      if (!/(job|requisition|careersection\/[^/]+\/jobdetail)/i.test(full)) return false;
    } else {
      // Reject Radancy/TMP multi-value facet & taxonomy browse paths (e.g. /business/multivaluefield1/.../33647/5)
      if (/\/(multivaluefield\d*|business|category|categories|job-titles|talent-areas|department|departments)\//i.test(path)) {
        return false;
      }
      // Direct company career portal must have a specific job detail slug or requisition ID (not a section/program landing page)
      const isSectionOrProgramPath =
        /\/(search|search-jobs|search-results|job-search|find-jobs|browse-jobs|overview|about|benefits|culture|teams|locations|students|internships|why-[^/]+|departments|programs|all-jobs|job-opportunities|job-listings|current-openings)\/?$/i.test(path) ||
        /students-early-careers\.html$/i.test(path);
      const hasJobDetailPath =
        !isSectionOrProgramPath &&
        (/\/(job|jobs|position|positions|requisition|opening|openings|opportunity|jobdetail|details)\/[^/]+/i.test(path) ||
          /\/careers\/(?:[^/]+\/)?[^/?#]*(?:\d{4,}|[a-z0-9]+-[a-z0-9]+-[a-z0-9-]+)[^/?#]*$/i.test(path));
      if (!hasJobDetailPath) return false;
    }

    // Company match sanity check (skip for official ATS deep links when resultTitle is empty/stored row)
    const isKnownAtsHost = /(myworkdayjobs\.com|greenhouse\.io|icims\.com|lever\.co|ashbyhq\.com|rippling\.com|smartrecruiters\.com|paylocity\.com|jobvite\.com|applicantpro\.com|taleo\.net|oraclecloud\.com)/i.test(host);
    const tokens = companyTokens(company);
    if (tokens.length > 0 && (!isKnownAtsHost || resultTitle.length > 0)) {
      const urlHay = `${host} ${path}`.toLowerCase().replace(/[^a-z0-9]/g, "");
      const titleHay = `${resultTitle}`.toLowerCase().replace(/[^a-z0-9]/g, "");
      const matchedUrl = tokens.some((t) => urlHay.includes(t));
      const matchedTitle = tokens.some((t) => titleHay.includes(t));
      // For known ATS hosts during search, require company match in the ATS tenant/URL itself to prevent cross-company hits
      if (isKnownAtsHost && resultTitle.length > 0 && !matchedUrl) return false;
      if (!matchedUrl && !matchedTitle) return false;
    }

    return true;
  } catch {
    return false;
  }
}

export async function resolveLinkedInRowToDirectAts(row: {
  company: string;
  title: string;
  url: string;
}): Promise<{
  kind: "direct_ats" | "easy_apply" | "closed" | "unresolved";
  directUrl?: string;
  description?: string;
  sourceLabel?: string;
}> {
  const rawUrl = String(row?.url || "").trim();
  const idMatch = rawUrl.match(/linkedin\.com\/jobs\/view\/(?:[^/?#]+-)?(\d{6,})/i);
  if (!idMatch) return { kind: "unresolved" };

  let guestBlocked = false;
  try {
    const res = await fetch(
      `https://www.linkedin.com/jobs-guest/jobs/api/jobPosting/${idMatch[1]}`,
      {
        headers: {
          "User-Agent": UA,
          Accept: "text/html,application/xhtml+xml",
          Referer: "https://www.linkedin.com/jobs/search/",
        },
        signal: AbortSignal.timeout(5500),
      }
    );

    if (res.status === 404 || res.status === 410) {
      return { kind: "closed" };
    }

    if (res.status === 429 || res.status === 999 || res.status === 403) {
      guestBlocked = true;
    } else if (res.ok) {
      const html = await res.text();
      if (CLOSED_TEXT_RX.test(html) || html.includes("closed-job")) {
        return { kind: "closed" };
      }

      const descMatch =
        html.match(/<div[^>]*class=["'][^"']*show-more-less-html__markup[^"']*["'][^>]*>([\s\S]*?)<\/div>/i) ||
        html.match(/<section[^>]*class=["'][^"']*description[^"']*["'][^>]*>([\s\S]*?)<\/section>/i);
      const description = descMatch?.[1] ? stripHtml(descMatch[1]) : "";

      const applyMatch = html.match(
        /<code[^>]*id=["']applyUrl["'][^>]*><!--"?(https?:\/\/[^"<>\s]+)"?--><\/code>/i
      );
      if (applyMatch?.[1]) {
        const decoded = applyMatch[1].replace(/&amp;/g, "&");
        const parsed = new URL(decoded);
        const inner = parsed.searchParams.get("url");
        const external = inner ? decodeURIComponent(inner) : decoded;
        if (external && !external.includes("linkedin.com")) {
          const atsCheck = await verifyLiveJobStatus(external);
          if (atsCheck.status === "CLOSED") return { kind: "closed" };
          return {
            kind: "direct_ats",
            directUrl: appendLinkedInSourceParam(external),
            description,
            sourceLabel: "LinkedIn Direct ATS",
          };
        }
      }

      const isTrueEasyApply =
        /sign-up-modal__outlet[\s\S]{0,600}?Easy Apply/i.test(html) &&
        !/Responses managed off LinkedIn/i.test(html);

      if (isTrueEasyApply) {
        return {
          kind: "easy_apply",
          description,
          sourceLabel: "LinkedIn Easy Apply",
        };
      }

      // Open external posting where LinkedIn guest HTML omitted applyUrl -> fall through to Serper ATS lookup
      guestBlocked = true;
    }
  } catch {
    guestBlocked = true;
  }

  const serperKey = process.env.SERPER_API_KEY || "";
  if (guestBlocked && serperKey && row.company && row.title) {
    try {
      const cleanTitle = row.title.replace(/\s*[-–|]\s*(remote|hybrid|onsite).*$/i, "").replace(/["()]/g, " ").trim().slice(0, 70);
      const cleanCompany = String(row.company || "").replace(/["()]/g, " ").trim().slice(0, 50);
      const q = `${cleanCompany} ${cleanTitle} careers job`.trim();
      const sRes = await fetch("https://google.serper.dev/search", {
        method: "POST",
        headers: {
          "X-API-KEY": serperKey,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ q, num: 5 }),
        signal: AbortSignal.timeout(5500),
      });
      if (sRes.ok) {
        const sJson = await sRes.json().catch(() => null);
        const hit = (sJson?.organic || []).find(
          (item: { link?: string; title?: string }) =>
            typeof item?.link === "string" &&
            isDirectJobLandingUrl(item.link, row.company || "", item.title || "")
        );
        if (hit?.link) {
          return {
            kind: "direct_ats",
            directUrl: appendLinkedInSourceParam(hit.link),
            sourceLabel: "LinkedIn Direct ATS",
          };
        }
      }
    } catch {}
  }

  if (guestBlocked) {
    return { kind: "easy_apply", sourceLabel: "LinkedIn External" };
  }
  return { kind: "closed" };
}


export async function findDirectJobUrl(params: {
  company?: string | null;
  title?: string | null;
  location?: string | null;
  reqId?: string | null;
}): Promise<string | null> {
  const company = String(params.company || "").replace(/["()]/g, " ").trim().slice(0, 60);
  const title = String(params.title || "")
    .replace(/\s*[-–|]\s*(remote|hybrid|onsite).*$/i, "")
    .replace(/["()]/g, " ")
    .trim()
    .slice(0, 75);
  const reqId = String(params.reqId || "").replace(/^(GH|LV|AB|SR)-/i, "").trim().slice(0, 32);
  const loc = String(params.location || "").replace(/["()]/g, " ").trim().slice(0, 35);
  const serperKey = process.env.SERPER_API_KEY || "";

  if (!serperKey || !company || !title) return null;

  const queries = [
    reqId ? `${company} ${reqId} ${title} job` : `${company} "${title}" ${loc} job`.trim(),
    `${company} ${title} careers apply`.trim(),
  ];

  for (const q of queries) {
    try {
      const res = await fetch("https://google.serper.dev/search", {
        method: "POST",
        headers: {
          "X-API-KEY": serperKey,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ q, num: 6 }),
        signal: AbortSignal.timeout(5500),
      });
      if (!res.ok) continue;
      const json = await res.json().catch(() => null);
      const organic = Array.isArray(json?.organic) ? json.organic : [];

      for (const item of organic) {
        const candidate = typeof item?.link === "string" ? item.link.trim() : "";
        if (!candidate) continue;
        if (!isDirectJobLandingUrl(candidate, company, item?.title || title)) continue;
        const live = await verifyLiveJobStatus(candidate);
        if (live.status === "CLOSED") continue;
        return candidate;
      }
    } catch {}
  }

  return null;
}
