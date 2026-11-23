const AGGREGATOR_HOST_RX =
  /(jobilize\.com|lensa\.com|talent\.com|jooble\.org|adzuna\.|bebee\.com|learn4good\.com|whatjobs\.com|trabajo\.org|ziprecruiter\.com|simplyhired\.com|snagajob\.com)/i;

const GARBAGE_COMPANY_RX =
  /^(enterprise\s*employer|confidential|unknown|hiring\s*company|company\s*name|n\/?a|none|various|stealth|myworkdayjobs\.com|greenhouse\.io|lever\.co|ashbyhq\.com|linkedin\.com|indeed\.com)$/i;

const GARBAGE_TITLE_RX =
  /(\s[-–|]\s*(myworkdayjobs\.com|greenhouse|lever|ashby|workday|icims|smartrecruiters|linkedin|indeed)\s*$|jobs\s*&\s*positions\s+in\b|^jobs\s+at\b|^careers\s+at\b)/i;

const SYNTHETIC_DESC_RX =
  /(blocks automated description retrieval|click apply direct above to open the posting|unable to retrieve job description|javascript is required to view|enable cookies to continue)/i;

const CLOSED_TEXT_RX =
  /(no longer accepting applications|this job is no longer available|the page you are looking for doesn['’]?t exist|job posting is closed|requisition has been closed|position has been filled|error 404)/i;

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

    return { status: "UNKNOWN" };
  } catch {
    return { status: "UNKNOWN" };
  }
}
