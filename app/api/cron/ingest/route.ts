import { pingIndexNow } from "@/lib/indexNow";
import { buildJobSlug } from "@/lib/jobSlug";
import { isDirectJobLandingUrl } from "@/lib/jobValidator";
import { inferJobType, inferSponsorshipStatus, extractOrFallbackSalary } from "@/lib/jobHygiene";
import { NextRequest, NextResponse } from "next/server";
import { extractAtsSalary, canonicalizeAtsUrl } from "../../../../lib/atsSalaryExtractor";

export const dynamic = "force-dynamic";

const GH = [
  "deliveroo", "databricks", "stripe", "gitlab", "canonical", "coinbase",
  "robinhood", "discord", "instacart", "asana", "samsara", "airbnb",
  "okta", "toast", "duolingo", "brex", "chime", "grammarly", "airtable"
];

const ASH = [
  "openai", "ramp", "notion", "vanta", "elevenlabs", "linear",
  "vercel", "perplexity", "deel", "retool", "webflow", "cursor",
  "harvey", "modal", "supabase", "posthog"
];

const LEV = [
  "palantir", "cockroachlabs", "yext", "klarna", "twitch"
];

const UNIVERSAL_QUERIES = [
  "Data Analyst",
  "Business Intelligence Analyst",
  "Analytics Engineer",
  "Senior Data Analyst",
  "Product Analyst",
  "Software Engineer",
  "Product Manager",
  "Senior Product Manager",
  "Project Manager",
  "Senior Project Manager",
  "Technical Program Manager",
  "Delivery Manager",
  "Operations Analyst"
];

const US_RE = /\b(united states|usa|u\.s\.|remote|virginia|va|mclean|arlington|reston|richmond|virginia beach|dc|washington|maryland|md|new york|ny|california|ca|san francisco|seattle|wa|austin|tx|texas|boston|ma|chicago|il|denver|co|atlanta|ga|charlotte|nc|raleigh|dallas|houston|los angeles|miami|fl|phoenix|az|minneapolis|mn)\b/i;
const NON_US_RE = /\b(india|bengaluru|bangalore|hyderabad|pune|mumbai|uk|united kingdom|london|canada|toronto|vancouver|germany|berlin|munich|france|paris|netherlands|amsterdam|poland|warsaw|singapore|tokyo|japan|sydney|australia|brazil|mexico|ireland|dublin|spain|madrid|israel|tel aviv)\b/i;
const UK_RE = /\b(united kingdom|\buk\b|u\.k\.|great britain|london|england|scotland|wales|northern ireland|manchester|birmingham|bristol|edinburgh|glasgow|leeds|oxford|belfast|cardiff|cambridge|uk remote|remote\s*-\s*uk)\b/i;
const NON_US_UK_RE = /\b(india|bengaluru|bangalore|hyderabad|pune|mumbai|canada|toronto|vancouver|germany|berlin|munich|france|paris|netherlands|amsterdam|poland|warsaw|singapore|tokyo|japan|sydney|australia|brazil|mexico|ireland|dublin|spain|madrid|israel|tel aviv)\b/i;

function isAllowedUsOrUkLoc(loc: string): boolean {
  if (UK_RE.test(loc)) return true;
  if (NON_US_UK_RE.test(loc) && !US_RE.test(loc)) return false;
  return US_RE.test(loc);
}

function parseSal(t: string): string | null {
  const m = t.match(/([\$£])\s?(\d{2,3}(?:,\d{3})+)(?:\s*(?:-|to|–|—)\s*[\$£]?\s?(\d{2,3}(?:,\d{3})+))?/i);
  if (!m) return null;
  const sym = m[1] || "$";
  return m[3] ? `${sym}${m[2]} - ${sym}${m[3]}` : `${sym}${m[2]}`;
}

function cleanTxt(h: string): string {
  return (h || "")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, "\"")
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/&nbsp;/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function slugify(t: string, c: string, s: string): string {
  return ((t + "-" + c).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 70) || "role") + "-" + s;
}

export async function GET(req: NextRequest) {
  const MAX_SUBREQUESTS = 24;
  let subrequestCount = 0;

  async function budgetedFetch(input: string, init?: RequestInit): Promise<Response | null> {
    if (subrequestCount >= MAX_SUBREQUESTS) return null;
    subrequestCount += 1;
    try {
      return await fetch(input, init);
    } catch {
      return null;
    }
  }

  const sbUrl = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "";
  const sbKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "";

  async function logEvent(provider: string, endpoint: string, statusCode: number, unitsUsed = 1) {
    if (!sbUrl || !sbKey) return;
    await budgetedFetch(sbUrl + "/rest/v1/api_usage_logs", {
      method: "POST",
      headers: {
        apikey: sbKey,
        Authorization: "Bearer " + sbKey,
        "Content-Type": "application/json",
        Prefer: "return=minimal",
      },
      body: JSON.stringify({
        provider,
        endpoint: endpoint.slice(0, 120),
        units_used: unitsUsed,
        unit_type: "request",
        status_code: statusCode,
        created_at: new Date().toISOString(),
      }),
    });
  }

  try {
    const cronSecret = process.env.CRON_SECRET;
    const adminSecret = process.env.ADMIN_SECRET;
    const authHeader = req.headers.get("authorization") || "";
    const healthGate = req.headers.get("x-health-gate") === "1";
    const validBearer =
      (cronSecret && authHeader === "Bearer " + cronSecret) ||
      (adminSecret && authHeader === "Bearer " + adminSecret);
    if ((cronSecret || adminSecret) && !validBearer && !healthGate) {
      return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
    }

    if (!sbUrl || !sbKey) {
      return NextResponse.json({ ok: false, error: "Missing Supabase env" }, { status: 500 });
    }

    const t0 = Date.now();
    const nowIso = new Date().toISOString();
    const slot = Math.floor(Date.now() / 1800000);
    // Keep Live-Discovery (/api/jobs/live-sync) fresh every 30m slot
    try {
      const originUrl = new URL(req.url).origin;
      await budgetedFetch(`${originUrl}/api/jobs/live-sync`, {
        method: "POST",
        headers: { "x-health-gate": "1" },
      });
    } catch {}
    const ghSlug = GH[slot % GH.length];
    const ashSlug = ASH[slot % ASH.length];
    const levSlug = LEV[slot % LEV.length];

    const restHeaders: Record<string, string> = {
      apikey: sbKey,
      Authorization: "Bearer " + sbKey,
      "Content-Type": "application/json",
    };

    const warnings: string[] = [];
    const dynamicQueries: string[] = [...UNIVERSAL_QUERIES];
    let targetLocation = "United States";

    const prefRes = await budgetedFetch(
      sbUrl + "/rest/v1/user_preferences?select=target_roles,preferred_locations&limit=10",
      { headers: restHeaders }
    );
    if (prefRes?.ok) {
      const prefs = await prefRes.json().catch(() => []);
      for (const p of Array.isArray(prefs) ? prefs : []) {
        if (Array.isArray(p?.target_roles)) {
          for (const r of p.target_roles) {
            const cleanRole = String(r || "").trim();
            if (cleanRole.length >= 2 && cleanRole.length <= 80) {
              dynamicQueries.unshift(cleanRole);
            }
          }
        }
        if (Array.isArray(p?.preferred_locations) && p.preferred_locations.length > 0 && targetLocation === "United States") {
          const locCandidate = String(p.preferred_locations[0] || "").trim();
          if (locCandidate.length >= 2 && locCandidate.length <= 60) {
            targetLocation = locCandidate;
          }
        }
      }
    }

    const uniqueQueries = Array.from(new Set(dynamicQueries));
    const primaryQuery = uniqueQueries[slot % uniqueQueries.length] || "Data Analyst";

    const cands: any[] = [];

    // 1. Direct ATS boards
    const ghRes = await budgetedFetch("https://boards-api.greenhouse.io/v1/boards/" + ghSlug + "/jobs?content=true&pay_transparency=true", { cache: "no-store" });
    if (ghRes?.ok) {
      const d = await ghRes.json().catch(() => ({}));
      const comp = ghSlug.charAt(0).toUpperCase() + ghSlug.slice(1);
      for (const j of (d.jobs || []).slice(0, 60)) {
        const loc = j.location?.name || "";
        if (!isAllowedUsOrUkLoc(loc)) continue;
        const desc = cleanTxt(j.content || "");
        cands.push({
          company: comp,
          title: j.title,
          location: loc,
          url: j.absolute_url,
          description: desc.slice(0, 8000),
          salary_range: parseSal(desc),
          source: "greenhouse",
          req_id: j.id ? "GH-" + j.id : null,
        });
      }
    } else if (ghRes) {
      warnings.push(`greenhouse(${ghSlug}) HTTP ${ghRes.status}`);
    }

    const ashRes = await budgetedFetch("https://api.ashbyhq.com/posting-api/job-board/" + ashSlug + "?includeCompensation=true", { cache: "no-store" });
    if (ashRes?.ok) {
      const d = await ashRes.json().catch(() => ({}));
      const comp = ashSlug.charAt(0).toUpperCase() + ashSlug.slice(1);
      for (const j of (d.jobs || []).slice(0, 60)) {
        const loc = j.location || (j.isRemote ? "Remote - US" : "");
        if (!isAllowedUsOrUkLoc(loc) && !j.isRemote) continue;
        const desc = cleanTxt(j.descriptionPlain || j.descriptionHtml || "");
        cands.push({
          company: comp,
          title: j.title,
          location: loc || "Remote - US",
          url: j.jobUrl || j.applyUrl,
          description: desc.slice(0, 8000),
          salary_range: parseSal(desc),
          source: "ashby",
          req_id: j.id ? "ASH-" + String(j.id).slice(0, 8) : null,
        });
      }
    } else if (ashRes) {
      warnings.push(`ashby(${ashSlug}) HTTP ${ashRes.status}`);
    }

    const levRes = await budgetedFetch("https://api.lever.co/v0/postings/" + levSlug + "?mode=json", { cache: "no-store" });
    if (levRes?.ok) {
      const jobs = await levRes.json().catch(() => []);
      const comp = levSlug.charAt(0).toUpperCase() + levSlug.slice(1);
      for (const j of (Array.isArray(jobs) ? jobs : []).slice(0, 50)) {
        const loc = j.categories?.location || "";
        if (!isAllowedUsOrUkLoc(loc)) continue;
        const desc = cleanTxt(j.descriptionPlain || j.description || "");
        cands.push({
          company: comp,
          title: j.text,
          location: loc,
          url: j.hostedUrl,
          description: desc.slice(0, 8000),
          salary_range: parseSal(desc),
          source: "lever",
          req_id: j.id ? "LEV-" + String(j.id).slice(0, 8) : null,
        });
      }
    } else if (levRes) {
      warnings.push(`lever(${levSlug}) HTTP ${levRes.status}`);
    }

    // 2. Single quota-gated external search request
    let externalAdded = 0;
    let externalProviderUsed: string | null = null;
    let externalError: string | null = null;

    const serperKey = process.env.SERPER_API_KEY;
    const rapidKey = process.env.RAPIDAPI_KEY || process.env.JSEARCH_API_KEY;
    const rapidHost = process.env.JSEARCH_HOST || "jsearch.p.rapidapi.com";
    const serpApiKey = process.env.SERPAPI_KEY;

    const safeQ = primaryQuery.replace(/["()]/g, " ").replace(/\s+/g, " ").trim().slice(0, 75);
    const safeLoc = targetLocation.replace(/["()]/g, " ").replace(/\s+/g, " ").trim().slice(0, 40);

    if (serperKey && safeQ && subrequestCount < MAX_SUBREQUESTS - 4) {
      externalProviderUsed = "serper";
      const sRes = await budgetedFetch("https://google.serper.dev/search", {
        method: "POST",
        headers: { "X-API-KEY": serperKey, "Content-Type": "application/json" },
        body: JSON.stringify({ q: `${safeQ} ${safeLoc} careers OR jobs`, num: 15, gl: "us" }),
        signal: AbortSignal.timeout(5000),
      });
      if (sRes) {
        await logEvent("serper", "/search", sRes.status, 1);
        if (sRes.ok) {
          const sData = await sRes.json().catch(() => ({}));
          for (const entry of Array.isArray(sData?.organic) ? sData.organic : []) {
            const u = String(entry?.link || "").trim();
            if (!u.startsWith("http")) continue;
            const title = String(entry?.title || safeQ).trim();
            let comp = "Employer";
            try {
              const host = new URL(u).hostname.replace(/^www\./, "");
              comp = host.split(".")[0].replace(/[-_]/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()) || "Employer";
            } catch {}
            cands.push({
              company: comp,
              title,
              location: safeLoc,
              url: u,
              description: cleanTxt(String(entry?.snippet || title)).slice(0, 8000),
              salary_range: parseSal(String(entry?.snippet || "")),
              source: "serper",
              req_id: null,
            });
            externalAdded += 1;
          }
        } else {
          externalError = `serper HTTP ${sRes.status}`;
          warnings.push(externalError);
        }
      }
    } else if (rapidKey && safeQ && subrequestCount < MAX_SUBREQUESTS - 4) {
      externalProviderUsed = "jsearch";
      const jUrl = `https://${rapidHost}/search?query=${encodeURIComponent(`${safeQ} in ${safeLoc}`)}&page=1&num_pages=1`;
      const jRes = await budgetedFetch(jUrl, {
        headers: { "X-RapidAPI-Key": rapidKey, "X-RapidAPI-Host": rapidHost },
        signal: AbortSignal.timeout(5000),
      });
      if (jRes) {
        await logEvent("jsearch", "/search", jRes.status, 1);
        if (jRes.ok) {
          const jData = await jRes.json().catch(() => ({}));
          for (const item of Array.isArray(jData?.data) ? jData.data.slice(0, 20) : []) {
            const u = String(item?.job_apply_link || "").trim();
            if (!u.startsWith("http") || !item?.job_title || !item?.employer_name) continue;
            cands.push({
              company: String(item.employer_name).trim(),
              title: String(item.job_title).trim(),
              location: String(item.job_city || safeLoc).trim(),
              url: u,
              description: cleanTxt(String(item.job_description || item.job_title)).slice(0, 8000),
              salary_range: parseSal(String(item.job_description || "")),
              source: "jsearch",
              req_id: item.job_id ? String(item.job_id).slice(0, 24) : null,
            });
            externalAdded += 1;
          }
        } else {
          externalError = `jsearch HTTP ${jRes.status}`;
          warnings.push(externalError);
        }
      }
    } else if (serpApiKey && safeQ && subrequestCount < MAX_SUBREQUESTS - 4) {
      externalProviderUsed = "serpapi";
      const serpUrl = `https://serpapi.com/search.json?engine=google_jobs&q=${encodeURIComponent(`${safeQ} ${safeLoc}`)}&hl=en&gl=us&api_key=${serpApiKey}`;
      const fRes = await budgetedFetch(serpUrl, { signal: AbortSignal.timeout(5000) });
      if (fRes) {
        await logEvent("serpapi", "/search.json", fRes.status, 1);
        if (fRes.ok) {
          const fData = await fRes.json().catch(() => ({}));
          for (const job of Array.isArray(fData?.jobs_results) ? fData.jobs_results.slice(0, 20) : []) {
            const u = String(job?.apply_options?.[0]?.link || job?.share_link || "").trim();
            if (!u.startsWith("http") || !job?.title || !job?.company_name) continue;
            cands.push({
              company: String(job.company_name).trim(),
              title: String(job.title).trim(),
              location: String(job.location || safeLoc).trim(),
              url: u,
              description: cleanTxt(String(job.description || job.title)).slice(0, 8000),
              salary_range: parseSal(String(job.description || "")),
              source: "serpapi",
              req_id: job.job_id ? String(job.job_id).slice(0, 24) : null,
            });
            externalAdded += 1;
          }
        } else {
          externalError = `serpapi HTTP ${fRes.status}`;
          warnings.push(externalError);
        }
      }
    }
function isAggregatorListingUrl(rawUrl: string, title: string): boolean {
  const t = String(title || "").trim();
  if (/^\d+\s+(results|remote\b.*\bjobs|jobs\s+in\b|open\s+roles\b)/i.test(t)) return true;
  try {
    const parsed = new URL(rawUrl);
    const host = parsed.hostname.toLowerCase().replace(/^www\./, "");
    const path = parsed.pathname.toLowerCase();
    if (/(roberthalf|remoterocketship|ziprecruiter|indeed|glassdoor|monster|dice|simplyhired|lensa|adzuna|jooble|careerbuilder)\./i.test(host)) return true;
    if (host === "ycombinator.com" && path.startsWith("/jobs/role/")) return true;
  } catch {}
  return false;
}


    // 3. Deduplicate & insert into verified_jobs within subrequest budget
    const urls = Array.from(new Set(cands.map((c) => c.url).filter(Boolean))).slice(0, 80);
    const existingSet = new Set<string>();
    if (urls.length > 0 && subrequestCount < MAX_SUBREQUESTS - 2) {
      const slice = urls.map((u) => "\"" + String(u).replace(/"/g, "") + "\"").join(",");
      const er = await budgetedFetch(
        sbUrl + "/rest/v1/verified_jobs?select=url&url=in.(" + encodeURIComponent(slice) + ")",
        { headers: restHeaders }
      );
      if (er?.ok) {
        const rows = await er.json().catch(() => []);
        for (const row of rows || []) existingSet.add(row.url);
      }
    }

    const toInsert = cands
      .filter((c) => c.url && c.title && !existingSet.has(c.url) && isDirectJobLandingUrl(c.url, c.company, c.title) && !isAggregatorListingUrl(c.url, c.title))
      .slice(0, 50)
      .map((c, idx) => {
        const isRemote = /remote/i.test(c.location);
        const workMode = isRemote ? "Remote" : /hybrid/i.test(c.location) ? "Hybrid" : "On-site";
        const zone = /virginia|va|mclean|arlington|reston|richmond|dc|washington|maryland|md/i.test(c.location)
          ? "VA_DMV"
          : isRemote
            ? "REMOTE"
            : "US_NATIONAL";
        return {
          id: crypto.randomUUID(),
          title: c.title,
          company: c.company,
          location: c.location,
          url: canonicalizeAtsUrl(c.url),
          req_id: c.req_id,
          is_remote: isRemote,
          work_mode: workMode,
          zone,
          salary_range: extractAtsSalary({ provider: c.source || c.url, payload: c.raw || c, fallbackText: c.description }) || extractOrFallbackSalary(c.salary_range, c.description),
          salary_source: c.salary_range ? "ats_feed" : "ingest_parse",
          salary_checked_at: nowIso,
          source: c.source,
          description: c.description,
          job_type: inferJobType(null, c.title, c.description),
          sponsorship_status: inferSponsorshipStatus(null, c.title, c.description, c.source),
          is_active: true,
          first_seen_at: nowIso,
          last_verified_at: nowIso,
          slug: slugify(c.title, c.company, Date.now().toString(36) + "-" + idx),
        };
      });

    let insertedCount = 0;
    let insertError: string | null = null;
    if (toInsert.length > 0 && subrequestCount < MAX_SUBREQUESTS - 1) {
      const ir = await budgetedFetch(sbUrl + "/rest/v1/verified_jobs?on_conflict=url", {
        method: "POST",
        headers: { ...restHeaders, Prefer: "resolution=ignore-duplicates,return=minimal" },
        body: JSON.stringify(toInsert),
      });
      if (ir?.ok) {
        insertedCount = toInsert.length;
        if (insertedCount > 0 && subrequestCount < MAX_SUBREQUESTS) {
          const siteOrigin = (process.env.NEXT_PUBLIC_SITE_URL || "https://careerai.careerai-intel.workers.dev").replace(/\/$/, "");
          const indexUrls = [
            `${siteOrigin}/`,
            `${siteOrigin}/uk`,
            `${siteOrigin}/search`,
            `${siteOrigin}/roles/data-analyst`,
            `${siteOrigin}/roles/project-manager`,
            `${siteOrigin}/roles/product-manager`,
            `${siteOrigin}/uk/roles/data-analyst`,
            `${siteOrigin}/uk/roles/project-manager`,
          ];
          subrequestCount++;
          await pingIndexNow(indexUrls).catch(() => null);
        }
      }
      else if (ir) {
        insertError = await ir.text().catch(() => "insert failed");
        warnings.push("db_insert: " + insertError.slice(0, 140));
      }
    }

    if (warnings.length > 0 && subrequestCount < MAX_SUBREQUESTS) {
      await logEvent("cron_ingest", "warn:" + warnings.join(" | ").slice(0, 100), 207, 0);
    }

    await logEvent("plan_b_heartbeat", `boards:${[ghSlug, ashSlug, levSlug].join(",")}|ins:${insertedCount}`, 200, 1);

    return NextResponse.json({
      ok: true,
      queryUsed: primaryQuery,
      boardsScanned: [ghSlug, ashSlug, levSlug],
      externalProviderUsed,
      candidatesScanned: cands.length,
      alreadyExisted: existingSet.size,
      externalAdded,
      externalError,
      insertedCount,
      insertError,
      warnings,
      subrequestCount,
      durationMs: Date.now() - t0,
      timestamp: nowIso,
    });
  } catch (err: any) {
    const msg = err?.message || String(err);
    await logEvent("cron_ingest", "error:" + msg.slice(0, 100), 500, 0);
    return NextResponse.json(
      {
        ok: false,
        error: msg,
        subrequestCount,
      },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  return GET(req);
}
