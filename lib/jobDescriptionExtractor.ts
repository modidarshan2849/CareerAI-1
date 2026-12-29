import { CLOSED_POSTING_REGEX } from "@/lib/linkValidator";

const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

export interface JobFetchOutcome {
  status: "OK" | "CLOSED" | "UNAVAILABLE";
  description: string;
}

export function decodeHtmlToCleanText(raw?: string | null): string {
  if (!raw) return "";
  let text = String(raw);
  for (let pass = 0; pass < 2; pass++) {
    text = text
      .replace(/&amp;/gi, "&")
      .replace(/&lt;/gi, "<")
      .replace(/&gt;/gi, ">")
      .replace(/&quot;/gi, '"')
      .replace(/&#39;|&apos;/gi, "'")
      .replace(/&nbsp;|&#160;/gi, " ")
      .replace(/&bull;|&#8226;/gi, "•")
      .replace(/&mdash;|&#8212;/gi, "—")
      .replace(/&ndash;|&#8211;/gi, "–");
  }

  return text
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<\s*br\s*\/?\s*>/gi, "\n")
    .replace(/<\/\s*(p|div|section|article|h1|h2|h3|h4|h5|h6|tr|ul|ol)\s*>/gi, "\n\n")
    .replace(/<\s*li[^>]*>/gi, "\n• ")
    .replace(/<\/\s*li\s*>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+•\s+/g, "\n• ")
    .replace(/[ \t]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function extractSalaryRangeFromText(text?: string | null): string | null {
  if (!text) return null;

  const rangeMatches = [
    ...text.matchAll(
      /\$\s*(\d{2,3}(?:,\d{3})*(?:\.\d+)?|\d{2,3})\s*(k)?(?:\s*\([^)]{1,60}\))?\s*(?:-|–|—|to)\s*\$?\s*(\d{2,3}(?:,\d{3})*(?:\.\d+)?|\d{2,3})\s*(k)?(?:\s*\([^)]{1,60}\))?(?:\s*(?:per\s+year|\/\s*yr|annually|annual|usd))?/gi
    ),
  ];
  for (const m of rangeMatches) {
    const hasExplicitK = Boolean(m[2] || m[4]);
    const toNum = (v: string, k?: string) => {
      const clean = v.replace(/,/g, "");
      const n = parseFloat(clean);
      if (Number.isNaN(n)) return null;
      if (k) return Math.round(n * 1000);
      if (hasExplicitK && !clean.includes(",") && n < 1000) return Math.round(n * 1000);
      return Math.round(n);
    };
    const lo = toNum(m[1], m[2]);
    const hi = toNum(m[3], m[4]);
    if (lo && lo >= 35000 && lo <= 650000) {
      return hi && hi > lo
        ? `${lo.toLocaleString()} - ${hi.toLocaleString()}`
        : hi === lo
          ? `${lo.toLocaleString()}`
          : `${lo.toLocaleString()}+`;
    }
  }

  const hrMatch = text.match(
    /\$\s*(\d{2,3}(?:\.\d{1,2})?)\s*(?:-|–|—|to)?\s*\$?\s*(\d{2,3}(?:\.\d{1,2})?)?\s*(?:per\s+hour|\/\s*hr|hourly)/i
  );
  if (hrMatch) {
    const loHr = parseFloat(hrMatch[1]);
    const hiHr = hrMatch[2] ? parseFloat(hrMatch[2]) : null;
    if (!Number.isNaN(loHr) && loHr >= 18 && loHr <= 300) {
      return hiHr && hiHr >= loHr ? `${loHr}/hr - ${hiHr}/hr` : `${loHr}/hr`;
    }
  }

  const singleMatch = text.match(
    /(?:base\s+salary|annual\s+salary|starting\s+at|up\s+to|compensation|pay\s+rate|salary\s+of)[:\s]+\$?\s*(\d{2,3}(?:,\d{3})+|\d{2,3}k)\b/i
  );
  if (singleMatch) {
    const raw = singleMatch[1].toLowerCase();
    const num = raw.endsWith("k") ? Math.round(parseFloat(raw) * 1000) : parseInt(raw.replace(/,/g, ""), 10);
    if (num >= 35000 && num <= 650000) {
      return `${num.toLocaleString()}`;
    }
  }

  return null;
}

export async function resolveLinkedInDirectAtsUrl(linkedInUrl: string): Promise<string | null> {
  const idMatch = linkedInUrl.match(/linkedin\.com\/jobs\/view\/(?:[^/?#]+-)?(\d{6,})/i);
  if (!idMatch) return null;
  const jobId = idMatch[1];
  try {
    const res = await fetch(`https://www.linkedin.com/jobs-guest/jobs/api/jobPosting/${jobId}`, {
      headers: { "User-Agent": UA, Accept: "text/html" },
      signal: AbortSignal.timeout(3500),
    });
    if (!res.ok) return null;
    const html = await res.text();
    const applyCodeMatch = html.match(/<code[^>]*id=["']applyUrl["'][^>]*><!--"?(https?:\/\/[^"<>\s]+)"?--><\/code>/i);
    const rawTarget = applyCodeMatch?.[1] || "";
    if (!rawTarget) return null;
    const decoded = rawTarget.replace(/&amp;/g, "&");
    const u = new URL(decoded);
    const innerUrl = u.searchParams.get("url");
    const finalUrl = innerUrl ? decodeURIComponent(innerUrl) : decoded;
    if (!finalUrl.includes("linkedin.com")) {
      const outUrl = new URL(finalUrl);
      if (!outUrl.searchParams.has("source")) {
        outUrl.searchParams.set("source", "LinkedIn");
      }
      return outUrl.toString();
    }
  } catch {
    // Ignore if LinkedIn guest endpoint blocks or times out
  }
  return null;
}

export function isPlaceholderDescription(desc?: string | null): boolean {
  const clean = decodeHtmlToCleanText(desc);
  if (!clean || clean.length < 140) return true;
  if (/^[^.\n]{3,120}\s+at\s+[^.\n]{2,80}\s*\([^)]+\)\.?$/i.test(clean)) return true;
  return false;
}

function extractFromJsonLd(html: string): string {
  const matches = html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi);
  for (const m of matches) {
    try {
      const parsed = JSON.parse(m[1].trim());
      const items = Array.isArray(parsed) ? parsed : parsed?.["@graph"] ? parsed["@graph"] : [parsed];
      for (const item of items) {
        if (item?.["@type"] === "JobPosting" && typeof item?.description === "string") {
          const clean = decodeHtmlToCleanText(item.description);
          if (clean.length >= 140) return clean;
        }
      }
    } catch {
      // Ignore malformed JSON-LD block
    }
  }
  return "";
}

async function tryFetchAshbyPosting(u: URL): Promise<JobFetchOutcome | null> {
  if (!u.hostname.toLowerCase().includes("ashbyhq.com")) return null;
  const parts = u.pathname.split("/").filter(Boolean);
  const boardSlug = parts[0];
  const trailingId = (u.pathname.match(/([a-f0-9-]{8,}|\d{5,})(?:\/?$)/i) || [])[1] || "";
  const jobId = (parts[1] === "jobs" && parts[2] ? parts[2] : "") || u.searchParams.get("jobId") || trailingId;
  if (!boardSlug || !jobId) return null;

  try {
    const res = await fetch(
      `https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(boardSlug)}?includeCompensation=true`,
      { headers: { "User-Agent": UA, Accept: "application/json" }, signal: AbortSignal.timeout(4000) }
    );
    if (!res.ok) return null;
    const data = await res.json().catch(() => null);
    const jobs = Array.isArray(data?.jobs) ? data.jobs : [];
    const cleanJobId = jobId.split("?")[0];
    const match = jobs.find((j: any) => {
      const idStr = String(j?.id || "");
      const jUrl = String(j?.jobUrl || "");
      const aUrl = String(j?.applyUrl || "");
      return idStr === cleanJobId || jUrl.includes(cleanJobId) || aUrl.includes(cleanJobId);
    });
    if (!match) return null;
    const clean = decodeHtmlToCleanText(match.descriptionPlain || match.descriptionHtml || "");
    if (clean.length >= 140) {
      return { status: "OK", description: clean.slice(0, 15000) };
    }
  } catch {
    // Fall back to HTML check
  }
  return null;
}

async function tryFetchWorkdayPosting(u: URL): Promise<JobFetchOutcome | null> {
  if (!u.hostname.toLowerCase().includes("myworkdayjobs.com")) return null;
  const tenant = u.hostname.split(".")[0];
  const parts = u.pathname.split("/").filter(Boolean);
  const jobIdx = parts.findIndex((p) => p === "job");
  if (!tenant || jobIdx < 1 || jobIdx + 1 >= parts.length) return null;

  const site = parts[jobIdx - 1];
  const postingSlug = parts.slice(jobIdx + 1).join("/");
  const apiUrl = `${u.origin}/wday/cxs/${encodeURIComponent(tenant)}/${encodeURIComponent(site)}/job/${postingSlug}`;

  try {
    const htmlRes = await fetch(u.toString(), {
      method: "GET",
      headers: {
        "User-Agent": UA,
        Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
      },
      redirect: "follow",
      signal: AbortSignal.timeout(4000),
    });

    if (htmlRes.status === 404 || htmlRes.status === 410) {
      return { status: "CLOSED", description: "" };
    }

    const htmlText = await htmlRes.text().catch(() => "");
    if (CLOSED_POSTING_REGEX.test(htmlText.slice(0, 35000))) {
      return { status: "CLOSED", description: "" };
    }

    const rawCookies =
      typeof htmlRes.headers.getSetCookie === "function"
        ? htmlRes.headers.getSetCookie()
        : (htmlRes.headers.get("set-cookie") || "").split(/,(?=[^;]+=[^;]+)/);
    const cookieHeader = rawCookies
      .map((c) => c.split(";")[0].trim())
      .filter(Boolean)
      .join("; ");

    const res = await fetch(apiUrl, {
      method: "GET",
      headers: {
        "User-Agent": UA,
        Accept: "application/json",
        Referer: u.toString(),
        ...(cookieHeader ? { Cookie: cookieHeader } : {}),
      },
      signal: AbortSignal.timeout(4000),
    });

    if (res.status === 404 || res.status === 410 || res.status === 400) {
      return { status: "CLOSED", description: "" };
    }
    if (!res.ok) return null;

    const data = await res.json().catch(() => null);
    const info = data?.jobPostingInfo;
    if (!info || info.closed === true || info.canApply === false) {
      return { status: "CLOSED", description: "" };
    }

    const combinedText = decodeHtmlToCleanText(
      [info.jobDescription, info.additionalInformation].filter(Boolean).join("\n\n")
    );
    if (CLOSED_POSTING_REGEX.test(combinedText)) {
      return { status: "CLOSED", description: "" };
    }
    if (combinedText.length >= 140) {
      return { status: "OK", description: combinedText.slice(0, 15000) };
    }
  } catch {
    // Fall back to HTML check below
  }

  return null;
}

export async function inspectAndFetchJobPosting(rawUrl: string): Promise<JobFetchOutcome> {
  const urlStr = (rawUrl || "").trim();
  if (!urlStr) return { status: "UNAVAILABLE", description: "" };

  try {
    const u = new URL(urlStr);
    const host = u.hostname.toLowerCase();

    // 0. Ashby board API fast path
    const ashbyOutcome = await tryFetchAshbyPosting(u);
    if (ashbyOutcome) return ashbyOutcome;

    // 1. Workday CXS JSON fast path
    const wdOutcome = await tryFetchWorkdayPosting(u);
    if (wdOutcome) return wdOutcome;

    // 2. Greenhouse API fast path
    if (host.includes("greenhouse.io")) {
      const pathParts = u.pathname.split("/").filter(Boolean);
      const boardSlug = pathParts[0];
      const trailingDigits = (u.pathname.match(/(\d{6,})(?:\/?$)/) || [])[1] || "";
      const jobId =
        u.searchParams.get("gh_jid") ||
        (pathParts[1] === "jobs" && pathParts[2] ? pathParts[2] : "") ||
        trailingDigits;
      if (boardSlug && jobId && /^\d+$/.test(jobId)) {
        const apiRes = await fetch(
          `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(boardSlug)}/jobs/${encodeURIComponent(jobId)}?pay_transparency=true`,
          { headers: { "User-Agent": UA, Accept: "application/json" }, signal: AbortSignal.timeout(3500) }
        );
        if (apiRes.status === 404 || apiRes.status === 410) {
          return { status: "CLOSED", description: "" };
        }
        if (apiRes.ok) {
          const data = await apiRes.json().catch(() => null);
          const clean = decodeHtmlToCleanText(data?.content);
          if (clean.length >= 140) return { status: "OK", description: clean.slice(0, 15000) };
        }
      }
    }

    // 3. Lever API fast path
    if (host.includes("lever.co")) {
      const parts = u.pathname.split("/").filter(Boolean);
      if (parts.length >= 2) {
        const apiRes = await fetch(
          `https://api.lever.co/v0/postings/${encodeURIComponent(parts[0])}/${encodeURIComponent(parts[1])}`,
          { headers: { "User-Agent": UA, Accept: "application/json" }, signal: AbortSignal.timeout(3500) }
        );
        if (apiRes.status === 404 || apiRes.status === 410) {
          return { status: "CLOSED", description: "" };
        }
        if (apiRes.ok) {
          const data = await apiRes.json().catch(() => null);
          const clean = decodeHtmlToCleanText(data?.descriptionPlain || data?.description);
          if (clean.length >= 140) return { status: "OK", description: clean.slice(0, 15000) };
        }
      }
    }

    // 4. Generic HTML + Closed-Banner + JSON-LD JobPosting extraction
    const pageRes = await fetch(urlStr, {
      headers: {
        "User-Agent": UA,
        Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
      },
      redirect: "follow",
      signal: AbortSignal.timeout(4500),
    });

    if (pageRes.status === 404 || pageRes.status === 410) {
      return { status: "CLOSED", description: "" };
    }
    if (!pageRes.ok) {
      return { status: "UNAVAILABLE", description: "" };
    }

    const html = await pageRes.text();
    if (CLOSED_POSTING_REGEX.test(html.slice(0, 35000))) {
      return { status: "CLOSED", description: "" };
    }

    const jsonLdDesc = extractFromJsonLd(html);
    if (jsonLdDesc.length >= 140) {
      return { status: "OK", description: jsonLdDesc.slice(0, 15000) };
    }

    const mainMatch =
      html.match(/<(main|article)[^>]*>([\s\S]*?)<\/\1>/i) ||
      html.match(/<div[^>]*(?:job-description|jobDescription|posting-requirements|description)[^>]*>([\s\S]*?)<\/div>/i);
    const candidateHtml = mainMatch ? mainMatch[mainMatch.length - 1] : html;
    const cleanText = decodeHtmlToCleanText(candidateHtml);
    if (cleanText.length >= 180) {
      return { status: "OK", description: cleanText.slice(0, 15000) };
    }
  } catch {
    // Ignore timeout / network failure
  }

  return { status: "UNAVAILABLE", description: "" };
}

export async function fetchFullJobDescription(rawUrl: string): Promise<string> {
  const res = await inspectAndFetchJobPosting(rawUrl);
  return res.status === "OK" ? res.description : "";
}


export function extractLinkedInGuestMarkup(html: string): string {
  const m =
    html.match(/<div[^>]*class=["'][^"']*show-more-less-html__markup[^"']*["'][^>]*>([\s\S]*?)<\/div>/i) ||
    html.match(/<section[^>]*class=["'][^"']*description[^"']*["'][^>]*>([\s\S]*?)<\/section>/i);
  if (!m?.[1]) return "";
  return decodeHtmlToCleanText(m[1]);
}
