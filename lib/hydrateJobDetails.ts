const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const CUSTOM_GH_BOARDS: Record<string, string> = {
  "block.xyz": "block",
  "coinbase.com": "coinbase",
  "careers.airbnb.com": "airbnb",
  "databricks.com": "databricks",
  "samsara.com": "samsara",
  "mongodb.com": "mongodb",
  "okta.com": "okta",
  "brex.com": "brex",
  "rubrik.com": "rubrik",
  "stripe.com": "stripe",
  "figma.com": "figma",
  "snowflake.com": "snowflake",
};

export function cleanHtmlToText(html: string): string {
  return String(html || "")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(?:p|div|li|h[1-6]|tr|section|article)>/gi, "\n")
    .replace(/<li[^>]*>/gi, "• ")
    .replace(/<[^>]+>/g, " ")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function extractSalaryFromText(text: string): string | null {
  const m = String(text || "").match(
    /(\$[\d,]+(?:\.\d{2})?\s*(?:k|K)?\s*(?:[-–to]{1,3}\s*\$[\d,]+(?:\.\d{2})?\s*(?:k|K)?)(?:\s*(?:per\s+year|annually|\/yr|\/year|USD))?)/
  );
  return m ? m[1].trim() : null;
}


export interface ParsedSalaryRange {
  min: number | null;
  max: number | null;
  formatted: string | null;
}

function normalizeSalaryToken(raw: string, assumeThousands = false): number | null {
  const cleaned = String(raw || "")
    .replace(/[$,]/g, "").replace(/(usd|cad|gbp|eur|aud|inr)/gi, "")
    .trim();
  if (!cleaned) return null;

  const hasK = /k$/i.test(cleaned);
  const num = Number(cleaned.replace(/k$/i, ""));
  if (!Number.isFinite(num) || num <= 0) return null;

  if (hasK) return Math.round(num * 1000);
  if (assumeThousands && num < 1000) return Math.round(num * 1000);
  return Math.round(num);
}

function formatCompactK(val: number): string {
  if (val >= 1000) {
    const kVal = val / 1000;
    return Number.isInteger(kVal) ? `$${kVal}k` : `$${kVal.toFixed(1)}k`;
  }
  return `$${val.toLocaleString("en-US")}`;
}

export function parseSalaryRange(input?: string | null): ParsedSalaryRange {
  const text = String(input || "").trim();
  if (!text) return { min: null, max: null, formatted: null };

  const rangeMatch = text.match(/\$?\s*([\d,]+(?:\.\d+)?\s*[kK]?)\s*(?:[-–—]|to)\s*\$?\s*([\d,]+(?:\.\d+)?\s*[kK]?)/i);

  if (rangeMatch) {
    const minHasK = /[kK]$/.test(rangeMatch[1].trim());
    const maxHasK = /[kK]$/.test(rangeMatch[2].trim());
    const assumeK = minHasK || maxHasK;

    let minVal = normalizeSalaryToken(rangeMatch[1], assumeK);
    let maxVal = normalizeSalaryToken(rangeMatch[2], assumeK);

    if (minVal && maxVal && minVal >= 20000 && maxVal < 1000) { maxVal = null; }
    if (minVal && maxVal && minVal > maxVal) {
      const tmp = minVal;
      minVal = maxVal;
      maxVal = tmp;
    }

    if (minVal && maxVal) {
      return {
        min: minVal,
        max: maxVal,
        formatted: `${formatCompactK(minVal)} – ${formatCompactK(maxVal)}`,
      };
    }
    if (minVal) {
      return {
        min: minVal,
        max: minVal,
        formatted: formatCompactK(minVal),
      };
    }
  }

  const singleMatch = text.match(/\$\s*([\d,]+(?:\.\d+)?\s*[kK]?)|([\d,]{2,3}\s*[kK])/i);
  if (singleMatch) {
    const token = singleMatch[1] || singleMatch[2];
    const val = normalizeSalaryToken(token, false);
    if (val) {
      return {
        min: val,
        max: val,
        formatted: formatCompactK(val),
      };
    }
  }

  return { min: null, max: null, formatted: text };
}

export interface HydratedJobDetails {
  description: string;
  salary_range?: string | null;
  source: string;
}

export async function fetchWorkdayJobDescription(rawUrl: string): Promise<HydratedJobDetails | null> {
  try {
    const u = new URL(rawUrl);
    if (!u.hostname.toLowerCase().includes("myworkdayjobs.com")) return null;
    if (!/\/job\//i.test(u.pathname)) return null;

    const tenant = u.hostname.split(".")[0];
    const parts = u.pathname.split("/").filter(Boolean);
    const jobIdx = parts.findIndex((p) => p.toLowerCase() === "job");
    if (jobIdx < 1 || jobIdx >= parts.length - 1) return null;

    const site =
      jobIdx >= 2 && /^[a-z]{2}-[A-Z]{2}$/.test(parts[0]) ? parts[1] : parts[jobIdx - 1];
    const jobSlug = parts.slice(jobIdx + 1).join("/");
    const apiUrl = `${u.origin}/wday/cxs/${tenant}/${site}/job/${jobSlug}`;

    const res = await fetch(apiUrl, {
      headers: {
        "User-Agent": UA,
        Accept: "application/json",
      },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return null;

    const json = await res.json();
    const info = json?.jobPostingInfo || {};
    const desc = cleanHtmlToText(info?.jobDescription || "");
    if (desc.length < 220) return null;

    const sal = extractSalaryFromText(`${info?.title || ""} ${desc}`);
    return { description: desc, salary_range: sal, source: "workday-cxs" };
  } catch {
    return null;
  }
}

export async function fetchGenericPortalDescription(rawUrl: string): Promise<HydratedJobDetails | null> {
  try {
    const u = new URL(rawUrl);
    if (!/^https?:$/.test(u.protocol)) return null;
    if (/linkedin\.com/i.test(u.hostname)) return null;

    const res = await fetch(rawUrl, {
      headers: {
        "User-Agent": UA,
        Accept: "text/html,application/xhtml+xml",
      },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return null;

    const html = await res.text();
    const stripped = html
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<nav[\s\S]*?<\/nav>/gi, " ")
      .replace(/<header[\s\S]*?<\/header>/gi, " ")
      .replace(/<footer[\s\S]*?<\/footer>/gi, " ");

    const mainMatch =
      stripped.match(/<(?:main|article)[^>]*>([\s\S]*?)<\/(?:main|article)>/i) ||
      stripped.match(/<body[^>]*>([\s\S]*?)<\/body>/i);

    const desc = cleanHtmlToText(mainMatch ? mainMatch[1] : stripped);
    if (desc.length < 260) return null;

    const sal = extractSalaryFromText(desc);
    return { description: desc, salary_range: sal, source: "portal-html" };
  } catch {
    return null;
  }
}

export async function hydrateFromKnownApis(rawUrl: string): Promise<HydratedJobDetails | null> {
  const url = String(rawUrl || "").trim();
  if (!url) return null;

  try {
    const u = new URL(url);
    const host = u.hostname.replace(/^www\./, "").toLowerCase();

    // 1. Ashby posting API
    const ashbyMatch = url.match(/jobs\.ashbyhq\.com\/([^/?#]+)\/([a-f0-9-]{8,})/i);
    if (ashbyMatch) {
      const [, org, jobId] = ashbyMatch;
      const res = await fetch(
        `https://api.ashbyhq.com/posting-api/job-board/${org}?includeCompensation=true`,
        { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(9000) }
      );
      if (res.ok) {
        const json = await res.json();
        const found = (json?.jobs || []).find((j: any) => String(j.id) === jobId);
        const desc = String(
          found?.descriptionPlain || cleanHtmlToText(found?.descriptionHtml || "")
        ).trim();
        if (desc.length >= 220) {
          const comp = found?.compensationTierSummary || extractSalaryFromText(desc);
          return { description: desc, salary_range: comp || null, source: "ashby-api" };
        }
      }
    }

    // 2. Greenhouse direct or custom domain (with pay_transparency=true + metadata extraction)
    const directGh = url.match(/greenhouse\.io\/([^/?#]+)\/jobs\/(\d+)/i);
    const ghId = directGh?.[2] || u.searchParams.get("gh_jid") || url.match(/\/jobs\/(\d+)/i)?.[1];
    const ghBoard = directGh?.[1] || CUSTOM_GH_BOARDS[host];

    if (ghBoard && ghId) {
      const res = await fetch(
        `https://boards-api.greenhouse.io/v1/boards/${ghBoard}/jobs/${ghId}?pay_transparency=true`,
        { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(7000) }
      );
      if (res.ok) {
        const json = await res.json();
        const desc = cleanHtmlToText(json?.content || "");
        let structuredSal: string | null = null;
        if (Array.isArray(json?.pay_input_ranges) && json.pay_input_ranges.length > 0) {
          const pr = json.pay_input_ranges.find((p: any) => p?.min_cents && p?.max_cents) || json.pay_input_ranges[0];
          if (pr?.min_cents && pr?.max_cents) {
            const sym = pr.currency_type === "GBP" ? "£" : pr.currency_type === "EUR" ? "€" : "$";
            structuredSal = `${sym}${Math.round(pr.min_cents / 100).toLocaleString("en-US")} - ${sym}${Math.round(pr.max_cents / 100).toLocaleString("en-US")}`;
          }
        }
        if (!structuredSal && Array.isArray(json?.metadata)) {
          const payMeta = json.metadata.find((m: any) => /salary|compensation|pay/i.test(String(m?.name || "")) && m?.value);
          if (payMeta) {
            structuredSal = extractSalaryFromText(String(Array.isArray(payMeta.value) ? payMeta.value.join(" ") : payMeta.value));
          }
        }
        if (desc.length >= 220) {
          const sal = structuredSal || extractSalaryFromText(desc);
          return { description: desc, salary_range: sal, source: "greenhouse-api" };
        }
      }
    }

    // 2b. SmartRecruiters public JSON API
    const srMatch = url.match(/jobs\.smartrecruiters\.com\/([^/?#]+)\/(\d+)/i);
    if (srMatch) {
      const [, companySlug, postingId] = srMatch;
      const res = await fetch(
        `https://api.smartrecruiters.com/v1/companies/${companySlug}/postings/${postingId}`,
        { headers: { "User-Agent": UA, Accept: "application/json" }, signal: AbortSignal.timeout(7000) }
      );
      if (res.ok) {
        const json = await res.json();
        const sections = json?.jobAd?.sections || {};
        const rawHtml = [
          sections?.companyDescription?.text || "",
          sections?.jobDescription?.text || "",
          sections?.qualifications?.text || "",
          sections?.additionalInformation?.text || "",
        ].join("\n\n");
        const desc = cleanHtmlToText(rawHtml);
        if (desc.length >= 220) {
          const sal = extractSalaryFromText(desc);
          return { description: desc, salary_range: sal, source: "smartrecruiters-api" };
        }
      }
    }

    // 2c. Rippling ATS public JSON API
    const ripMatch = url.match(/ats\.rippling\.com\/([^/?#]+)\/jobs\/([a-f0-9-]{8,})/i);
    if (ripMatch) {
      const [, boardSlug, jobUuid] = ripMatch;
      const res = await fetch(
        `https://api.rippling.com/platform/api/ats/v1/board/${boardSlug}/jobs/${jobUuid}`,
        { headers: { "User-Agent": UA, Accept: "application/json" }, signal: AbortSignal.timeout(7000) }
      );
      if (res.ok) {
        const json = await res.json();
        const desc = cleanHtmlToText(json?.description?.role || json?.description || "");
        if (desc.length >= 220) {
          const sal = extractSalaryFromText(desc);
          return { description: desc, salary_range: sal, source: "rippling-api" };
        }
      }
    }
    
    // 3. Lever posting API
    const leverMatch = url.match(/jobs\.lever\.co\/([^/?#]+)\/([a-f0-9-]{8,})/i);
    if (leverMatch) {
      const [, company, jobId] = leverMatch;
      const res = await fetch(
        `https://api.lever.co/v0/postings/${company}/${jobId}`,
        { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(7000) }
      );
      if (res.ok) {
        const json = await res.json();
        const rawHtml = [
          json?.description || "",
          ...(json?.lists || []).map(
            (l: any) => `${l?.text || ""}\n${(l?.content || "").replace(/<li>/gi, "\n• ")}`
          ),
          json?.additional || "",
        ].join("\n\n");
        const desc = cleanHtmlToText(rawHtml);
        if (desc.length >= 220) {
          const sal = extractSalaryFromText(desc);
          return { description: desc, salary_range: sal, source: "lever-api" };
        }
      }
    }
  } catch {}

  const wd = await fetchWorkdayJobDescription(url);
  if (wd) return wd;

  const portal = await fetchGenericPortalDescription(url);
  if (portal) return portal;

  return null;
}

export async function persistHydratedJobPatch(
  jobId: string,
  fields: {
    salary_range?: string | null;
    salary_source?: string | null;
    sponsorship_code?: string | null;
    sponsorship_status?: string | null;
    description?: string | null;
    state?: string | null;
  }
) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key || !jobId) return;
  const payload: Record<string, unknown> = { last_verified_at: new Date().toISOString() };
  if (fields.salary_range !== undefined) {
    payload.salary_range = fields.salary_range;
    payload.salary_checked_at = new Date().toISOString();
  }
  if (fields.salary_source) payload.salary_source = fields.salary_source;
  if (fields.sponsorship_code) payload.sponsorship_code = fields.sponsorship_code;
  if (fields.sponsorship_status) payload.sponsorship_status = fields.sponsorship_status;
  if (fields.description) payload.description = fields.description;
  if (fields.state) payload.state = fields.state;
  await fetch(`${url}/rest/v1/verified_jobs?id=eq.${encodeURIComponent(jobId)}`, {
    method: "PATCH",
    headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json", Prefer: "return=minimal" },
    body: JSON.stringify(payload),
  }).catch(() => {});
}

export async function persistHydratedSalary(jobId: string, salaryRange: string | null, source: string) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key || !jobId) return;
  await fetch(`${url}/rest/v1/verified_jobs?id=eq.${encodeURIComponent(jobId)}`, {
    method: "PATCH",
    headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json", Prefer: "return=minimal" },
    body: JSON.stringify({ salary_range: salaryRange, salary_source: source, salary_checked_at: new Date().toISOString() }),
  }).catch(() => {});
}
