export type AtsFetchResult =
  | { status: "OK"; description: string; salary_range: string | null; sourceApi: string }
  | { status: "CLOSED"; reason: string; sourceApi: string }
  | { status: "UNAVAILABLE"; reason: string };

const CUSTOM_GH_BOARD_MAP: Array<[string, string]> = [
  ["careerpuck.com/job-board/lyft", "lyft"],
  ["block.xyz", "block"],
  ["coinbase.com", "coinbase"],
  ["careers.airbnb.com", "airbnb"],
  ["databricks.com", "databricks"],
  ["samsara.com", "samsara"],
  ["mongodb.com", "mongodb"],
  ["okta.com", "okta"],
  ["brex.com", "brex"],
  ["rubrik.com", "rubrik"],
  ["stripe.com", "stripe"],
  ["figma.com", "figma"],
  ["snowflake.com", "snowflake"],
  ["sofi.com", "sofi"],
  ["upstart.com", "upstart"],
  ["datadoghq.com", "datadog"],
  ["chime.com", "chime"],
  ["asana.com", "asana"],
  ["airtable.com", "airtable"],
  ["anthropic.com", "anthropic"],
  ["robinhood.com", "robinhood"],
  ["instacart.com", "instacart"],
  ["doordash.com", "doordash"],
  ["pinterest.com", "pinterest"],
  ["discord.com", "discord"],
  ["ramp.com", "ramp"],
  ["rippling.com", "rippling"],
  ["flexport.com", "flexport"],
  ["scale.com", "scale"],
  ["fivetran.com", "fivetran"],
  ["coursera.org", "coursera"],
  ["affirm.com", "affirm"],
  ["gusto.com", "gusto"],
  ["plaid.com", "plaid"],
  ["duolingo.com", "duolingo"],
  ["cloudflare.com", "cloudflare"],
  ["elastic.co", "elastic"],
  ["gitlab.com", "gitlab"],
  ["toasttab.com", "toast"],
  ["wayfair.com", "wayfair"],
  ["hubspot.com", "hubspot"],
  ["twilio.com", "twilio"],
  ["squarespace.com", "squarespace"],
  ["dropbox.com", "dropbox"],
];

const COMPANY_GH_MAP: Array<[RegExp, string]> = [
  [/\blyft\b/i, "lyft"],
  [/\bblock\b|\bsquare\b|\bcash\s*app\b/i, "block"],
  [/\bsofi\b/i, "sofi"],
  [/\bupstart\b/i, "upstart"],
  [/\bdatadog\b/i, "datadog"],
  [/\bchime\b/i, "chime"],
  [/\bstripe\b/i, "stripe"],
  [/\bmongodb\b/i, "mongodb"],
  [/\basana\b/i, "asana"],
  [/\bbrex\b/i, "brex"],
  [/\bsamsara\b/i, "samsara"],
  [/\bairbnb\b/i, "airbnb"],
  [/\bairtable\b/i, "airtable"],
  [/\bcoinbase\b/i, "coinbase"],
  [/\bdatabricks\b/i, "databricks"],
  [/\brubrik\b/i, "rubrik"],
  [/\bflexport\b/i, "flexport"],
  [/\bfivetran\b/i, "fivetran"],
  [/\bcoursera\b/i, "coursera"],
];

export function decodeAtsHtml(raw: string): string {
  if (!raw) return "";
  let s = String(raw);
  // Two-pass entity decode handles Greenhouse's double-escaped HTML (&lt;li&gt;...&lt;/li&gt;)
  for (let pass = 0; pass < 2; pass++) {
    s = s
      .replace(/&lt;/gi, "<")
      .replace(/&gt;/gi, ">")
      .replace(/&quot;/gi, '"')
      .replace(/&#39;|&#x27;|&apos;/gi, "'")
      .replace(/&nbsp;|&#160;/gi, " ")
      .replace(/&mdash;|&#8212;|&#x2014;/gi, " — ")
      .replace(/&ndash;|&#8211;|&#x2013;/gi, " – ")
      .replace(/&bull;|&#8226;/gi, "• ")
      .replace(/&amp;/gi, "&");
  }
  return s
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<h[1-6][^>]*>([\s\S]*?)<\/h[1-6]>/gi, "\n\n### $1\n")
    .replace(/<(?:strong|b)[^>]*>([^<]{3,65}:?)<\/(?:strong|b)>\s*(?:<br\s*\/?>|<\/p>|<\/div>)/gi, "\n\n### $1\n")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(?:p|div|li|tr|section|article|ul|ol)>/gi, "\n")
    .replace(/<li[^>]*>/gi, "\n• ")
    .replace(/<[^>]+>/g, " ")
    .replace(/[ \t]+/g, " ")
    .replace(/\n +/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function extractAtsSalaryRange(text: string): string | null {
  if (!text) return null;
  const cleaned = String(text)
    .replace(/&mdash;|&#8212;|&#x2014;/gi, " — ")
    .replace(/&ndash;|&#8211;|&#x2013;/gi, " – ")
    .replace(/&amp;/gi, "&");

  const flexCurrencyRe =
    /(?:(USD|CAD|AUD|GBP|EUR)\s*)?([\$£€])\s*(\d{2,3}(?:,\d{3})+|\d{5,7})(?:\.\d{1,2})?\s*(?:[-–—]+|\bto\b|\s+and\s+)\s*(?:(USD|CAD|AUD|GBP|EUR)\s*)?([\$£€])?\s*(\d{2,3}(?:,\d{3})+|\d{5,7})(?:\.\d{1,2})?/i;
  const m1 = cleaned.match(flexCurrencyRe);
  if (m1) {
    const code = (m1[1] || m1[4] || "").toUpperCase();
    const sym = m1[2] || m1[5] || (code === "GBP" ? "£" : code === "EUR" ? "€" : "$");
    const lo = parseInt(m1[3].replace(/,/g, ""), 10);
    const hi = parseInt(m1[6].replace(/,/g, ""), 10);
    if (lo >= 25000 && hi >= lo && hi <= 1500000) {
      const prefix = code && code !== "USD" && code !== "GBP" ? `${code} ` : "";
      return `${prefix}${sym}${lo.toLocaleString("en-US")} - ${prefix}${sym}${hi.toLocaleString("en-US")}`;
    }
  }

  const kRangeRe =
    /(?:(USD|CAD|AUD|GBP|EUR)\s*)?([\$£€])\s*(\d{2,3})\s*[kK]\s*(?:[-–—]+|\bto\b)\s*([\$£€])?\s*(\d{2,3})\s*[kK]/;
  const mk = cleaned.match(kRangeRe);
  if (mk) {
    const sym = mk[2] || mk[4] || "$";
    const lo = parseInt(mk[3], 10) * 1000;
    const hi = parseInt(mk[5], 10) * 1000;
    if (lo >= 25000 && hi >= lo && hi <= 1500000) {
      return `${sym}${lo.toLocaleString("en-US")} - ${sym}${hi.toLocaleString("en-US")}`;
    }
  }

  const noSymbolPayRe =
    /(?:pay\s+range|salary\s+range|base\s+salary|compensation|annual\s+salary)[^0-9]{0,45}(\d{2,3},\d{3}|\d{5,7})\s*(?:[-–—]+|\bto\b)\s*(\d{2,3},\d{3}|\d{5,7})/i;
  const m2 = cleaned.match(noSymbolPayRe);
  if (m2) {
    const lo = parseInt(m2[1].replace(/,/g, ""), 10);
    const hi = parseInt(m2[2].replace(/,/g, ""), 10);
    if (lo >= 25000 && hi >= lo && hi <= 1500000) {
      return `$${lo.toLocaleString("en-US")} - $${hi.toLocaleString("en-US")}`;
    }
  }

  return null;
}

function resolveGreenhouseTarget(company: string, url: string): { board: string; jobId: string } | null {
  const u = String(url || "").trim();
  const directMatch = u.match(/(?:job-)?boards(?:\.eu)?\.greenhouse\.io\/([^/?#]+)\/jobs\/(\d+)/i);
  if (directMatch) {
    return { board: directMatch[1].toLowerCase(), jobId: directMatch[2] };
  }
  const ghJid = u.match(/[?&]gh_jid=(\d+)/i)?.[1] || u.match(/\/jobs?\/(\d{6,})(?:[/?#]|$)/i)?.[1];
  if (!ghJid) return null;

  const urlLower = u.toLowerCase();
  const fromDomain = CUSTOM_GH_BOARD_MAP.find(([needle]) => urlLower.includes(needle))?.[1];
  if (fromDomain) return { board: fromDomain, jobId: ghJid };

  const fromCompany = COMPANY_GH_MAP.find(([re]) => re.test(company || ""))?.[1];
  if (fromCompany) return { board: fromCompany, jobId: ghJid };

  // Fallback for standard careers domains containing ?gh_jid=
  if (/[?&]gh_jid=\d+/i.test(u)) {
    try {
      const host = new URL(u).hostname.toLowerCase().replace(/^www\./, "").replace(/^careers\./, "").replace(/^jobs\./, "");
      const rootSlug = host.split(".")[0];
      if (rootSlug && rootSlug.length >= 2 && /^[a-z0-9-]+$/.test(rootSlug)) {
        return { board: rootSlug, jobId: ghJid };
      }
    } catch {}
  }

  return null;
}

function formatGreenhousePayRanges(payRanges: any): string | null {
  if (!Array.isArray(payRanges) || payRanges.length === 0) return null;
  const pr = payRanges.find((p: any) => p && Number(p.min_cents) > 0 && Number(p.max_cents) >= Number(p.min_cents));
  if (!pr) return null;
  const cur = String(pr.currency_type || "USD").toUpperCase();
  const sym = cur === "GBP" ? "£" : cur === "EUR" ? "€" : "$";
  const minVal = Math.round(Number(pr.min_cents) / 100);
  const maxVal = Math.round(Number(pr.max_cents) / 100);
  if (minVal < 15000 || maxVal > 2000000) return null;
  return `${sym}${minVal.toLocaleString("en-US")} - ${sym}${maxVal.toLocaleString("en-US")}`;
}

export async function fetchAtsPostingDetails(company: string, url: string): Promise<AtsFetchResult> {
  const u = String(url || "").trim();
  if (!u || !/^https?:\/\//i.test(u)) {
    return { status: "UNAVAILABLE", reason: "invalid_url" };
  }

  // 1. Generic Greenhouse API (handles job-boards.greenhouse.io, boards.greenhouse.io, and ?gh_jid=)
  const gh = resolveGreenhouseTarget(company, u);
  if (gh) {
    try {
      const res = await fetch(
        `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(gh.board)}/jobs/${gh.jobId}?pay_transparency=true`,
        { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(6500) }
      );
      if (res.status === 404 || res.status === 410) {
        return { status: "CLOSED", reason: `greenhouse_http_${res.status}`, sourceApi: "greenhouse" };
      }
      if (res.ok) {
        const j: any = await res.json();
        const desc = decodeAtsHtml(j?.content || "");
        let metaSalary: string | null = null;
        if (Array.isArray(j?.metadata)) {
          for (const m of j.metadata) {
            if (!m || !/(pay|salary|compensation)\s*(range|transparency)?/i.test(String(m.name || ""))) continue;
            if (typeof m.value === "string") {
              metaSalary = extractAtsSalaryRange(m.value);
              if (metaSalary) break;
            } else if (m.value && typeof m.value === "object" && Number(m.value.min_value) > 0 && Number(m.value.max_value) >= Number(m.value.min_value)) {
              const cur = String(m.value.unit || "USD").toUpperCase();
              const sym = cur === "GBP" ? "£" : cur === "EUR" ? "€" : "$";
              metaSalary = `${sym}${Math.round(Number(m.value.min_value)).toLocaleString("en-US")} - ${sym}${Math.round(Number(m.value.max_value)).toLocaleString("en-US")}`;
              break;
            }
          }
        }
        const apiSalary = formatGreenhousePayRanges(j?.pay_input_ranges) || metaSalary;
        if (desc.length >= 160) {
          return {
            status: "OK",
            description: desc.slice(0, 14000),
            salary_range: apiSalary || extractAtsSalaryRange(desc),
            sourceApi: "greenhouse",
          };
        }
      }
    } catch {}
  }

  // 2. SmartRecruiters public postings API
  const srMatch = u.match(/(?:jobs|careers)\.smartrecruiters\.com\/([^/?#]+)\/([A-Za-z0-9_-]+)/i);
  if (srMatch) {
    try {
      const res = await fetch(
        `https://api.smartrecruiters.com/v1/companies/${encodeURIComponent(srMatch[1])}/postings/${encodeURIComponent(srMatch[2])}`,
        { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(6500) }
      );
      if (res.status === 404 || res.status === 410) {
        return { status: "CLOSED", reason: `smartrecruiters_http_${res.status}`, sourceApi: "smartrecruiters" };
      }
      if (res.ok) {
        const j: any = await res.json();
        const secs = j?.jobAd?.sections || {};
        const parts = [
          secs.companyDescription?.text,
          secs.jobDescription?.text,
          secs.qualifications?.text,
          secs.additionalInformation?.text,
        ]
          .filter(Boolean)
          .map((p: string) => decodeAtsHtml(p));
        const desc = parts.join("\n\n").trim();
        let sal: string | null = null;
        if (j?.compensation?.min && j?.compensation?.max) {
          const cur = String(j.compensation.currency || "USD").toUpperCase();
          const sym = cur === "GBP" ? "£" : cur === "EUR" ? "€" : "$";
          const lo = Math.round(Number(j.compensation.min));
          const hi = Math.round(Number(j.compensation.max));
          if (lo >= 20000 && hi >= lo && hi <= 2000000) {
            sal = `${sym}${lo.toLocaleString("en-US")} - ${sym}${hi.toLocaleString("en-US")}`;
          }
        }
        if (desc.length >= 160) {
          return {
            status: "OK",
            description: desc.slice(0, 14000),
            salary_range: sal || extractAtsSalaryRange(desc),
            sourceApi: "smartrecruiters",
          };
        }
      }
    } catch {}
  }

  // 3. Lever public postings API
  const lvMatch = u.match(/jobs\.(eu\.)?lever\.co\/([^/?#]+)\/([a-f0-9-]{8,})/i);
  if (lvMatch) {
    try {
      const apiHost = lvMatch[1] ? "api.eu.lever.co" : "api.lever.co";
      const res = await fetch(
        `https://${apiHost}/v0/postings/${encodeURIComponent(lvMatch[2])}/${encodeURIComponent(lvMatch[3])}`,
        { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(6500) }
      );
      if (res.status === 404 || res.status === 410) {
        return { status: "CLOSED", reason: `lever_http_${res.status}`, sourceApi: "lever" };
      }
      if (res.ok) {
        const j: any = await res.json();
        const listsText = Array.isArray(j?.lists)
          ? j.lists.map((l: any) => `${l?.text ? `### ${l.text}\n` : ""}${decodeAtsHtml(l?.content || "")}`).join("\n\n")
          : "";
        const desc = [
          decodeAtsHtml(j?.descriptionPlain || j?.description || ""),
          listsText,
          decodeAtsHtml(j?.additionalPlain || j?.additional || ""),
        ]
          .filter(Boolean)
          .join("\n\n")
          .trim();
        let sal: string | null = null;
        if (j?.salaryRange?.min && j?.salaryRange?.max) {
          const cur = String(j.salaryRange.currency || "USD").toUpperCase();
          const sym = cur === "GBP" ? "£" : cur === "EUR" ? "€" : "$";
          const lo = Math.round(Number(j.salaryRange.min));
          const hi = Math.round(Number(j.salaryRange.max));
          if (lo >= 20000 && hi >= lo && hi <= 2000000) {
            sal = `${sym}${lo.toLocaleString("en-US")} - ${sym}${hi.toLocaleString("en-US")}`;
          }
        }
        if (desc.length >= 160) {
          return {
            status: "OK",
            description: desc.slice(0, 14000),
            salary_range: sal || extractAtsSalaryRange(desc),
            sourceApi: "lever",
          };
        }
      }
    } catch {}
  }

  // 4. Amazon Jobs JSON
  const amzMatch = u.match(/amazon\.jobs\/(?:en\/)?jobs\/(\d+)/i);
  if (amzMatch) {
    try {
      const res = await fetch(`https://www.amazon.jobs/en/jobs/${amzMatch[1]}.json`, {
        headers: { Accept: "application/json" },
        signal: AbortSignal.timeout(6500),
      });
      if (res.status === 404 || res.status === 410) {
        return { status: "CLOSED", reason: `amazon_http_${res.status}`, sourceApi: "amazon" };
      }
      if (res.ok) {
        const j: any = await res.json();
        const desc = decodeAtsHtml(
          `${j?.description || ""}\n\n### Basic Qualifications\n${j?.basic_qualifications || ""}\n\n### Preferred Qualifications\n${j?.preferred_qualifications || ""}`
        );
        if (desc.length >= 160) {
          return {
            status: "OK",
            description: desc.slice(0, 14000),
            salary_range: extractAtsSalaryRange(desc),
            sourceApi: "amazon",
          };
        }
      }
    } catch {}
  }

  return { status: "UNAVAILABLE", reason: "no_matching_ats_api" };
}
