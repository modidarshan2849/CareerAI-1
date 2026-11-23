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
    .replace(/<\/(p|div|li|h[1-6]|tr|section|article)>/gi, "\n")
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

export interface HydratedJobDetails {
  description: string;
  salary_range?: string | null;
  source: string;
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
        const desc = String(found?.descriptionPlain || cleanHtmlToText(found?.descriptionHtml || "")).trim();
        if (desc.length >= 220) {
          const comp = found?.compensationTierSummary || extractSalaryFromText(desc);
          return { description: desc, salary_range: comp || null, source: "ashby-api" };
        }
      }
    }

    // 2. Greenhouse direct or custom domain (including block.xyz?gh_jid=...)
    const directGh = url.match(/greenhouse\.io\/([^/?#]+)\/jobs\/(\d+)/i);
    const ghId = directGh?.[2] || u.searchParams.get("gh_jid") || url.match(/\/jobs\/(\d+)/i)?.[1];
    const ghBoard = directGh?.[1] || CUSTOM_GH_BOARDS[host];

    if (ghBoard && ghId) {
      const res = await fetch(
        `https://boards-api.greenhouse.io/v1/boards/${ghBoard}/jobs/${ghId}`,
        { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(7000) }
      );
      if (res.ok) {
        const json = await res.json();
        const desc = cleanHtmlToText(json?.content || "");
        if (desc.length >= 220) {
          const sal = extractSalaryFromText(desc);
          return { description: desc, salary_range: sal, source: "greenhouse-api" };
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
          ...(json?.lists || []).map((l: any) => `${l?.text || ""}\n${(l?.content || "").replace(/<li>/gi, "\n• ")}`),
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

  return null;
}
