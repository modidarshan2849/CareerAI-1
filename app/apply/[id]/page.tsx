const ZERO_SAL_DISPLAY_RX = /^\$?\s*0+(?:\.0+)?\s*[kK]?(?:\s*(?:[-–—]|to)\s*\$?\s*0+(?:\.0+)?\s*[kK]?)?$/i;
function cleanApplySalary(val?: string | null): string {
  const s = String(val || "").trim();
  if (!s || ZERO_SAL_DISPLAY_RX.test(s)) return "Salary Not Disclosed";
  return s;
}
import { formatJobTitle, formatEmployerName } from "@/lib/formatJobDisplay";
import { resolveLocationSalary } from "@/lib/resolveLocationSalary";
import type { Metadata } from "next";
import { verifyLiveJobStatus } from "@/lib/jobValidator";
import { pingIndexNow } from "@/lib/indexNow";
import { fetchAtsPostingDetails } from "@/lib/atsDetailFetcher";
import { inferJobType, inferSponsorshipStatus, normalizeWorkMode } from "@/lib/jobHygiene";
import { isPlaceholderDescription } from "@/lib/jobDescriptionExtractor";
import { markJobsInactiveInFailoverKv } from "@/lib/jobsFailoverLane";
import React from "react";
import Link from "next/link";
import { headers } from "next/headers";
import { FormattedJobDescription } from "@/components/FormattedJobDescription";
import { matchCoursesForJob } from "@/lib/affiliateCourses";
import { buildCompanySlug } from "@/lib/jobSlug";
import { ApplyTailorPanel } from "@/components/ApplyTailorPanel";
import { ApplyActionBar } from "@/components/ApplyActionBar";

export const dynamic = "force-dynamic";

interface VerifiedJobRow {
  id: string;
  req_id?: string | null;
  title: string;
  company: string;
  location?: string | null;
  url: string;
  work_mode?: string | null;
  salary_range?: string | null;
  description?: string | null;
  sponsorship_status?: string | null;
  experience_level?: string | null;
  job_type?: string | null;
  date_posted?: string | null;
  first_seen_at?: string | null;
  view_count?: number | null;
  is_active?: boolean | null;
  source?: string | null;
  country_code?: string | null;
  skills_extracted?: string[] | null;
}

function cleanDescription(raw?: string | null): string {
  if (!raw) return "";
  const stripped = raw
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<h[1-6][^>]*>([\s\S]*?)<\/h[1-6]>/gi, "\n\n### $1\n")
    .replace(/<(?:strong|b)[^>]*>([^<]{3,60}:?)<\/(?:strong|b)>\s*(?:<br\s*\/?>|<\/p>|<\/div>)/gi, "\n\n### $1\n")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>|<\/div>|<\/li>/gi, "\n")
    .replace(/<li[^>]*>/gi, "\n• ")
    .replace(/<(?:[^>"']|"[^"]*"|'[^']*')*>/g, " ")
    .replace(/&nbsp;|&#160;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&#x27;/gi, "'")
    .replace(/&bull;|&#8226;/gi, "•")
    .replace(/&ndash;|&mdash;/gi, "–")
    .replace(/[ \t]+/g, " ")
    .replace(/\n +/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  if (/availableJobTitleOptions|location-dropdown-new-look-input|x-on:keydown|x-ref=|searchedLocationResults/i.test(stripped)) {
    return "";
  }
  return stripped;
}

function inferFromIdentifier(rawId: string): {
  title: string;
  company: string;
  keyword: string;
  reqId: string | null;
} {
  const decoded = decodeURIComponent(rawId || "").trim();
  const reqMatch = decoded.match(/([0-9]{4,})$/);
  const reqId = reqMatch ? reqMatch[1] : null;

  let company = "Verified Employer";
  if (/^pfg[-_]/i.test(decoded) || /performance-food/i.test(decoded)) {
    company = "Performance Food Group";
  } else if (/^spgi[-_]|^sandp[-_]/i.test(decoded)) {
    company = "S&P Global";
  } else if (/^syf[-_]|synchrony/i.test(decoded)) {
    company = "Synchrony";
  }

  const words = decoded
    .replace(/^(pfg|jibe|gh|ashby|lever|wd|workday|icims|smartrecruiters)[-_]+/gi, "")
    .replace(/[-_]+[0-9]+$/g, "")
    .split(/[-_]+/)
    .filter((w) => w && !/^(jibe|gh|ashby|lever|wd|workday|req|job)$/i.test(w));

  const title =
    words.length > 0 && !/^(pfg|spgi|syf)$/i.test(words.join(""))
      ? words.map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ")
      : "Archived ATS Requisition";

  const keyword =
    words.find((w) => w.length > 3 && !/^(senior|lead|staff|jibe|workday|greenhouse|ashby|lever)$/i.test(w)) ||
    "Analyst";

  return { title, company, keyword, reqId };
}

async function revalidateClosedJobUrl(
  url: string,
  title: string,
  reqId?: string | null
): Promise<boolean> {
  if (!url || !/^https?:\/\//i.test(url)) return false;
  try {
    const res = await fetch(url, {
      method: "GET",
      redirect: "follow",
      signal: AbortSignal.timeout(6000),
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
        Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
      },
    });
    if (res.status === 404 || res.status === 410) return false;
    if (!res.ok) {
      if (/careers|jobs|apply|workday|greenhouse|lever|ashby|icims|smartrecruiters|jobvite|reynolds/i.test(url)) {
        return true;
      }
      return false;
    }
    const rawHtml = (await res.text()).slice(0, 100000);
    const visibleText = rawHtml
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<[^>]+>/g, " ");
    if (
      /no longer accepting applications|not currently accepting applications|no longer available|position has been filled|job is closed|requisition is closed|this role is no longer open|this job has expired|posting has expired|page not found|404 not found|sorry, this job|we couldn't find that job|job opening is no longer active/i.test(
        visibleText
      )
    ) {
      return false;
    }
    return true;
  } catch {
    // Do not mark live ATS jobs expired on transient fetch timeouts or network errors
    return true;
  }
}

function formatViewLabel(viewCount?: number | null): string {
  const n = Number(viewCount || 0);
  if (!Number.isFinite(n) || n < 25) return "New today";
  return `${String(Math.trunc(n))} views`;
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const siteBase = (process.env.NEXT_PUBLIC_SITE_URL || "https://careerai.careerai-intel.workers.dev").replace(/\/$/, "");
  const supabaseUrl = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "";
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "";

  let roleTitle = "Verified Open Role";
  let companyName = "Verified Employer";
  let locLabel = "United States";
  let workModeLabel = "";
  let salLabel = "";
  let descClean = "";
  let isClosed = false;

  try {
    if (supabaseUrl && serviceKey) {
      const res = await fetch(
        `${supabaseUrl}/rest/v1/verified_jobs?select=title,company,location,work_mode,salary_range,description,is_active&id=eq.${encodeURIComponent(id)}&limit=1`,
        {
          headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` },
          cache: "no-store",
        }
      );
      if (res.ok) {
        const rows = await res.json();
        if (Array.isArray(rows) && rows[0]) {
          roleTitle = String(rows[0].title || roleTitle).trim();
          companyName = String(rows[0].company || companyName).trim();
          if (rows[0].location) locLabel = String(rows[0].location).trim();
          if (rows[0].work_mode) workModeLabel = String(rows[0].work_mode).trim();
          const rawSal = resolveLocationSalary(rows[0].location, rows[0].salary_range, rows[0].description);
          if (rawSal && !/not disclosed|not available/i.test(rawSal)) {
            salLabel = rawSal;
          }
          descClean = String(rows[0].description || "")
            .replace(/<[^>]+>/g, " ")
            .replace(/\s+/g, " ")
            .trim();
          isClosed = rows[0].is_active === false;
        }
      }
    }
  } catch {}

  const skillList = [
    "SQL",
    "Python",
    "Snowflake",
    "dbt",
    "Tableau",
    "Power BI",
    "AWS",
    "GCP",
    "Azure",
    "Analytics",
    "Data Engineering",
  ];
  const detectedSkills = skillList.filter((kw) =>
    descClean.toLowerCase().includes(kw.toLowerCase())
  );

  const jdHighlights = descClean
    .split(/(?<=[.!?])\s+/)
    .filter((s) => s.length > 20 && s.length < 110)
    .slice(0, 2)
    .join(" ");

  const fullTitle = `Apply: ${roleTitle} at ${companyName} | CareerAI`;
  const description = [
    `${roleTitle} at ${companyName}`,
    locLabel,
    workModeLabel || null,
    salLabel ? `Compensation: ${salLabel}` : null,
    detectedSkills.length ? `Skills: ${detectedSkills.slice(0, 5).join(", ")}` : null,
    jdHighlights || null,
  ]
    .filter(Boolean)
    .join(" · ")
    .slice(0, 160);

  return {
    title: { absolute: fullTitle },
    description,
    keywords: [roleTitle, companyName, locLabel, workModeLabel, salLabel, ...detectedSkills, "verified ATS jobs", "AI resume tailor"].filter(Boolean),
    alternates: { canonical: `${siteBase}/apply/${encodeURIComponent(id)}` },
    robots: isClosed ? { index: false, follow: true } : { index: true, follow: true },
    openGraph: { title: fullTitle, description, type: "article" },
    twitter: { card: "summary_large_image", title: fullTitle, description },
  };
}

export default async function ApplyPreCheckPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const reqHeaders = await headers();
  const supabaseUrl =
    process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseKey =
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  let job: VerifiedJobRow | null = null;
  let similarJobs: VerifiedJobRow[] = [];
  let popularJobs: VerifiedJobRow[] = [];
  const inferred = inferFromIdentifier(id);

  if (supabaseUrl && supabaseKey) {
    const headers = {
      apikey: supabaseKey,
      Authorization: `Bearer ${supabaseKey}`,
    };

    // 1. Exact ID match
    let jobRes = await fetch(
      `${supabaseUrl}/rest/v1/verified_jobs?select=*&id=eq.${encodeURIComponent(id)}&limit=1`,
      { headers, cache: "no-store" }
    );
    let rows = jobRes.ok ? await jobRes.json() : [];

    // 2. Fallback: match trailing ID suffix only for non-UUID slugs
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
    if ((!Array.isArray(rows) || rows.length === 0) && !isUuid && inferred.reqId) {
      jobRes = await fetch(
        `${supabaseUrl}/rest/v1/verified_jobs?select=*&id=ilike.*-${encodeURIComponent(inferred.reqId)}&limit=1`,
        { headers, cache: "no-store" }
      );
      rows = jobRes.ok ? await jobRes.json() : [];
    }

    if (Array.isArray(rows) && rows.length > 0) {
      job = rows[0];

      const uaHeader = reqHeaders?.get("user-agent") || "";
      const isBotUa = /bot|crawl|spider|slurp|curl|wget|headless|lighthouse|preview/i.test(uaHeader);
      const nextViews = Number(job?.view_count || 0) + (isBotUa ? 0 : 1);
      let reactivated = false;
      let newlyExpired = false;
      if (job?.is_active === false) {
        // Keep deactivated/expired rows closed on render; never auto-resurrect from HTTP 200
      } else if (job?.url) {
        const atsPatch: Record<string, any> = {};
        if (isPlaceholderDescription(job.description)) {
          const atsRes = await fetchAtsPostingDetails(job.company || "", job.url);
          if (atsRes.status === "CLOSED") {
            newlyExpired = true;
            job.is_active = false;
          } else if (atsRes.status === "OK" && !isPlaceholderDescription(atsRes.description)) {
            job.description = atsRes.description;
            atsPatch.description = atsRes.description;
            const currentSal = cleanApplySalary(job.salary_range);
            if (atsRes.salary_range && (!currentSal || /not disclosed|not listed/i.test(currentSal))) {
              job.salary_range = atsRes.salary_range;
              atsPatch.salary_range = atsRes.salary_range;
            }
            const nextSponsor = inferSponsorshipStatus(null, job.title, atsRes.description, job.source);
            const nextType = inferJobType(null, job.title, atsRes.description);
            const nextMode = normalizeWorkMode(job.work_mode, job.title, job.location || atsRes.description.slice(0, 600));
            job.sponsorship_status = nextSponsor;
            job.job_type = nextType;
            job.work_mode = nextMode;
            atsPatch.sponsorship_status = nextSponsor;
            atsPatch.job_type = nextType;
            atsPatch.work_mode = nextMode;
            atsPatch.last_verified_at = new Date().toISOString();
          }
        } else {
          const checkedSponsor = inferSponsorshipStatus(job.sponsorship_status, job.title, job.description, job.source);
          if (checkedSponsor !== job.sponsorship_status && checkedSponsor !== "Not Specified") {
            job.sponsorship_status = checkedSponsor;
            atsPatch.sponsorship_status = checkedSponsor;
          }
        }
        if (!newlyExpired && !atsPatch.description) {
          const liveCheck = await verifyLiveJobStatus(job.url);
          if (liveCheck.status === "CLOSED") {
            newlyExpired = true;
            job.is_active = false;
          }
        }
        if (newlyExpired) {
          const siteBase = (process.env.NEXT_PUBLIC_SITE_URL || "https://careerai.careerai-intel.workers.dev").replace(/\/$/, "");
          await pingIndexNow([`${siteBase}/apply/${encodeURIComponent(job.id)}`]).catch(() => {});
          await markJobsInactiveInFailoverKv([job.id]).catch(() => {});
        }
        await fetch(
          `${supabaseUrl}/rest/v1/verified_jobs?id=eq.${encodeURIComponent(job!.id)}`,
          {
            method: "PATCH",
            headers: { ...headers, "Content-Type": "application/json" },
            body: JSON.stringify({
              view_count: nextViews,
              ...atsPatch,
              ...(newlyExpired ? { is_active: false, last_verified_at: new Date().toISOString() } : {}),
            }),
          }
        ).catch(() => {});
      }
      if (reactivated) {
        await fetch(
          `${supabaseUrl}/rest/v1/verified_jobs?id=eq.${encodeURIComponent(job!.id)}`,
          {
            method: "PATCH",
            headers: { ...headers, "Content-Type": "application/json" },
            body: JSON.stringify({
              view_count: nextViews,
              is_active: true,
              last_verified_at: new Date().toISOString(),
            }),
          }
        ).catch(() => {});
      }
      if (job) job.view_count = nextViews;
    }

    const activeTitle = job?.title || inferred.title;
    const activeCompany = job?.company || inferred.company;
    const keyword = encodeURIComponent(
      activeTitle
        .split(/\s+/)
        .find((w) => w.length > 3 && !/senior|lead|staff|archived|requisition/i.test(w)) ||
        inferred.keyword
    );

    const [simRes, compRes, popRes] = await Promise.all([
      fetch(
        `${supabaseUrl}/rest/v1/verified_jobs?select=id,title,company,location,work_mode,salary_range,view_count&is_active=neq.false&id=neq.${encodeURIComponent(job?.id || id)}&title=ilike.*${keyword}*&order=last_verified_at.desc.nullslast&limit=4`,
        { headers, cache: "no-store" }
      ),
      activeCompany !== "Verified Employer"
        ? fetch(
            `${supabaseUrl}/rest/v1/verified_jobs?select=id,title,company,location,work_mode,salary_range,view_count&is_active=neq.false&id=neq.${encodeURIComponent(job?.id || id)}&company=ilike.*${encodeURIComponent(activeCompany)}*&order=last_verified_at.desc.nullslast&limit=4`,
            { headers, cache: "no-store" }
          )
        : Promise.resolve(null),
      fetch(
        `${supabaseUrl}/rest/v1/verified_jobs?select=id,title,company,location,work_mode,salary_range,view_count&is_active=neq.false&id=neq.${encodeURIComponent(job?.id || id)}&order=view_count.desc.nullslast&limit=4`,
        { headers, cache: "no-store" }
      ),
    ]);

    const simList: VerifiedJobRow[] = simRes.ok ? await simRes.json() : [];
    const compList: VerifiedJobRow[] = compRes && compRes.ok ? await compRes.json() : [];
    const merged = [...compList, ...simList];
    const seen = new Set<string>();
    similarJobs = merged
      .filter((r) => {
        if (!r?.id || seen.has(r.id)) return false;
        seen.add(r.id);
        return true;
      })
      .slice(0, 4);

    if (popRes.ok) popularJobs = await popRes.json();
    if (similarJobs.length === 0 && popularJobs.length > 0) {
      similarJobs = popularJobs.slice(0, 4);
    }
  }

  // Render full normal page even if the expired requisition was purged from verified_jobs
  const displayJob: VerifiedJobRow = job || {
    id,
    req_id: inferred.reqId,
    title: inferred.title,
    company: inferred.company,
    location: "United States",
    url: "",
    work_mode: "Full-time",
    is_active: false,
    view_count: 1,
  };

  const rawCleanedDesc = cleanDescription(displayJob.description);
  const formattedDescription =
    /^(is no longer|this job is no longer|position has been filled|no longer accepting)/i.test(rawCleanedDesc)
      ? "This role has been closed by the employer. Use the active similar roles above or browse all open jobs at this company."
      : rawCleanedDesc;
  const isExpired = displayJob.is_active === false;
  const companySlug = buildCompanySlug(displayJob.company);
  const hasSpecificCompany = displayJob.company !== "Verified Employer";

  return (
    <div className="min-h-screen bg-[#FAF8F5] text-[#14261E]">
      <header className="sticky top-0 z-30 border-b border-white/10 bg-[#14261E] text-white shadow-sm">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 sm:px-6 py-3.5">
          <div className="flex items-center gap-3">
            <Link
              href="/dashboard"
              className="rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-700 transition"
            >
              &larr; Back to Jobs
            </Link>
            <span className="text-xs font-semibold text-slate-400">
              CareerAI Verified Application Gateway
            </span>
          </div>
          {isExpired ? (
            <span className="rounded-full bg-rose-500/20 px-3 py-1 text-xs font-semibold text-rose-200 ring-1 ring-rose-400/40">
              Expired / Closed Requisition &middot; {formatViewLabel(displayJob.view_count)}
            </span>
          ) : (
            <span className="rounded-full bg-emerald-500/15 px-3 py-1 text-xs font-semibold text-emerald-300 ring-1 ring-emerald-400/30">
              Active ATS Requisition &middot; {formatViewLabel(displayJob.view_count)}
            </span>
          )}
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 sm:px-6 py-6 sm:py-8 space-y-6 pb-24">
        {isExpired && (
          <section className="rounded-2xl border border-amber-300 bg-amber-50/95 p-5 shadow-sm space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <span className="rounded bg-rose-100 px-2 py-0.5 text-[11px] font-bold text-rose-800 mr-2">
                  Expired Role
                </span>
                <span className="text-sm font-bold text-[#14261E]">
                  This posting has expired — explore active recommended roles below
                </span>
              </div>
              <Link
                href={hasSpecificCompany ? `/companies/${companySlug}` : "/search"}
                className="text-xs font-semibold text-[#115E59] hover:underline"
              >
                {hasSpecificCompany ? `View all open ${formatEmployerName(displayJob.company)} roles →` : "Browse all active jobs →"}
              </Link>
            </div>
            {similarJobs.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                {similarJobs.map((item) => (
                  <Link
                    key={item.id}
                    href={`/apply/${item.id}`}
                    className="rounded-xl border border-amber-200 bg-white p-3.5 hover:border-indigo-400 transition block"
                  >
                    <div className="text-[11px] font-bold text-[#0F766E] truncate">{formatEmployerName(item.company)}</div>
                    <div className="text-xs font-bold text-[#14261E] line-clamp-2 mt-0.5">{formatJobTitle(item.title)}</div>
                    <div className="text-[11px] text-slate-500 mt-1 truncate">{item.location || "United States"}</div>
                  </Link>
                ))}
              </div>
            )}
          </section>
        )}

        <section className="rounded-2xl border border-slate-200 bg-white p-6 sm:p-8 shadow-sm space-y-6">
          <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-6 border-b border-slate-200 pb-6">
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <Link
                  href={hasSpecificCompany ? `/companies/${companySlug}` : "/companies"}
                  className="font-bold text-[#0F766E] uppercase tracking-wider hover:underline"
                >
                  {displayJob.company}
                </Link>
                {displayJob.work_mode && (
                  <span className="rounded-md bg-[#FAF8F5] px-2.5 py-0.5 font-medium text-slate-700">
                    {displayJob.work_mode}
                  </span>
                )}
                {displayJob.job_type && (
                  <span className="rounded-md bg-[#FAF8F5] px-2.5 py-0.5 font-medium text-slate-700">
                    {displayJob.job_type}
                  </span>
                )}
                {displayJob.req_id && (
                  <span className="rounded-md bg-[#FAF8F5] px-2.5 py-0.5 font-mono text-slate-600">
                    Req #{displayJob.req_id}
                  </span>
                )}
              </div>

              <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#14261E]">
                {displayJob.title}
              </h1>

              <div className="flex flex-wrap items-center gap-3 text-sm text-slate-600">
                <span>{displayJob.location || "United States"}</span>
                {displayJob.salary_range && (
                  <>
                    <span className="text-slate-300">&bull;</span>
                    <span className="font-mono font-bold text-emerald-700">
                      {displayJob.salary_range}
                    </span>
                  </>
                )}
                {displayJob.sponsorship_status && (
                  <>
                    <span className="text-slate-300">&bull;</span>
                    <span className={/citizen|gc\s*\/\s*citizen|no\s*sponsorship|clearance/i.test(String(displayJob.sponsorship_status || "")) ? "rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-900" : "rounded-md bg-indigo-50 px-2 py-0.5 text-xs font-medium text-indigo-800"}>
                      {displayJob.sponsorship_status}
                    </span>
                  </>
                )}
              </div>
            </div>

            <div className="flex flex-col sm:flex-row lg:flex-col gap-2.5 shrink-0">
              {isExpired ? (
                <>
                  <span className="inline-flex items-center justify-center rounded-xl bg-rose-50 border border-rose-200 px-4 py-1.5 text-xs font-bold text-rose-700">
                    Expired / Closed Role
                  </span>
                  <Link
                    href={
                      similarJobs.length > 0
                        ? `/apply/${encodeURIComponent(similarJobs[0].id)}`
                        : hasSpecificCompany
                          ? `/companies/${companySlug}`
                          : "/search"
                    }
                    className="inline-flex items-center justify-center rounded-xl bg-[#0F766E] px-6 py-3 text-sm font-bold text-white shadow-sm hover:bg-[#115E59] transition"
                  >
                    {similarJobs.length > 0
                      ? "Apply to Active Similar Role →"
                      : hasSpecificCompany
                        ? `View Active ${displayJob.company} Roles →`
                        : "Browse Active Open Jobs →"}
                  </Link>
                  {displayJob.url && (
                    <a
                      href={displayJob.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center justify-center rounded-xl border border-slate-300 bg-white px-5 py-2.5 text-xs font-bold text-slate-800 hover:bg-[#FAF8F5] transition"
                    >
                      Check Original {displayJob.company} Link ↗
                    </a>
                  )}
                  <Link
                    href={hasSpecificCompany ? `/companies/${companySlug}` : "/companies"}
                    className="inline-flex items-center justify-center rounded-xl border border-indigo-200 bg-indigo-50 px-5 py-2 text-xs font-bold text-[#115E59] hover:bg-indigo-100 transition"
                  >
                    {hasSpecificCompany ? `All Open Roles at ${displayJob.company}` : "Browse All Hiring Companies"}
                  </Link>
                </>
              ) : (
                <>
                  
                  <ApplyTailorPanel
              jobId={String(job?.id || id)}
              title={String(job?.title || inferred?.title || "Verified Role")}
              company={String(job?.company || inferred?.company || "Verified Employer")}
              location={job?.location}
              workMode={job?.work_mode}
              description={rawCleanedDesc}
              skills={Array.isArray(job?.skills_extracted) ? job.skills_extracted : []}
              applyUrl={String(job?.url || "")}
            />
                  <Link
                    href={`/companies/${companySlug}`}
                    className="inline-flex items-center justify-center rounded-xl border border-indigo-100 bg-indigo-50/70 px-5 py-2 text-xs font-semibold text-[#115E59] hover:bg-indigo-100 transition"
                  >
                    More Roles at {displayJob.company} &rarr;
                  </Link>
                </>
              )}
            </div>
          </div>

          {Array.isArray(displayJob.skills_extracted) && displayJob.skills_extracted.length > 0 && (
            <div className="space-y-2">
              <div className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Extracted Key Skills
              </div>
              <div className="flex flex-wrap gap-1.5">
                {displayJob.skills_extracted.slice(0, 14).map((skill) => (
                  <span
                    key={skill}
                    className="rounded-md border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-xs font-medium text-indigo-900"
                  >
                    {skill}
                  </span>
                ))}
              </div>
            </div>
          )}

          <div className="space-y-2">
            <div className="text-xs font-bold uppercase tracking-wider text-slate-500">
              Full Requisition Description
            </div>
            {formattedDescription ? (
              <div className="rounded-xl border border-slate-200 bg-[#FAF8F5]/50 p-6 sm:p-7">
                <FormattedJobDescription text={formattedDescription} />
              </div>
            ) : (
              <div className="rounded-xl border border-slate-200 bg-[#FAF8F5] p-5 text-sm text-slate-600 space-y-2">
                <p>
                  {isExpired
                    ? "This requisition has closed on the employer's Applicant Tracking System, so the full archived text is no longer available."
                    : `Click Apply Directly on Employer Website above to view full role details on the official career site.`}
                </p>
                <p>
                  Use the <strong>Recommended Roles</strong> below to apply directly to active verified positions.
                </p>
              </div>
            )}
          </div>
        </section>

        <section className="rounded-2xl border border-indigo-200/80 bg-white p-6 shadow-sm space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
            <div>
              <h2 className="text-sm font-bold text-[#14261E]">
                Recommended Courses to Close Skill Gaps
              </h2>
              <p className="text-xs text-slate-500">
                Matched to {formatJobTitle(displayJob.title)} &middot; Partner affiliate links (at no extra cost to you)
              </p>
            </div>
            <Link href="/courses" className="text-xs font-semibold text-[#0F766E] hover:underline">
              Browse all courses &rarr;
            </Link>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {matchCoursesForJob(displayJob.title, displayJob.skills_extracted, formattedDescription, 3).map((course) => (
              <a
                key={course.id}
                href={`/api/out/course?id=${encodeURIComponent(course.id)}&src=job_detail`}
                target="_blank"
                rel="noopener noreferrer"
                className="rounded-xl border border-slate-200 bg-[#FAF8F5]/70 p-4 hover:border-indigo-300 hover:bg-indigo-50/30 transition flex flex-col justify-between gap-3"
              >
                <div className="space-y-1.5">
                  <span className="inline-block rounded-md bg-indigo-100 px-2 py-0.5 text-[10px] font-bold text-indigo-800">
                    {course.provider}
                  </span>
                  <div className="text-xs font-bold text-[#14261E] leading-snug">{course.title}</div>
                  <div className="text-[11px] text-slate-500">{course.duration} &middot; {course.level}</div>
                </div>
                <span className="text-xs font-bold text-[#0F766E]">View Course &rarr;</span>
              </a>
            ))}
          </div>
        </section>

        <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h2 className="text-sm font-bold text-[#14261E]">
                Jobs You May Also Be Interested In
              </h2>
              <Link href="/dashboard" className="text-xs font-semibold text-[#0F766E] hover:underline">
                View all &rarr;
              </Link>
            </div>
            <div className="divide-y divide-slate-100">
              {similarJobs.length > 0 ? (
                similarJobs.map((item) => (
                  <Link
                    key={item.id}
                    href={`/apply/${item.id}`}
                    className="block py-3 hover:bg-[#FAF8F5] rounded-lg px-2 transition"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <div className="text-xs font-bold text-[#0F766E]">{formatEmployerName(item.company)}</div>
                        <div className="text-sm font-bold text-[#14261E]">{formatJobTitle(item.title)}</div>
                        <div className="text-xs text-slate-500 mt-0.5">
                          {item.location || "United States"} &middot; {item.work_mode || "Remote"}
                          {item.salary_range ? ` · ${item.salary_range}` : ""}
                        </div>
                      </div>
                      <span className="shrink-0 rounded-lg bg-[#FAF8F5] px-2.5 py-1 text-xs font-semibold text-slate-700">
                        View &rarr;
                      </span>
                    </div>
                  </Link>
                ))
              ) : (
                <p className="text-xs text-slate-500 py-4">Explore more matching roles on your dashboard.</p>
              )}
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h2 className="text-sm font-bold text-[#14261E]">
                Most Popular Roles Right Now
              </h2>
              <span className="text-[11px] font-semibold text-amber-700 bg-amber-50 px-2 py-0.5 rounded">
                Trending
              </span>
            </div>
            <div className="divide-y divide-slate-100">
              {popularJobs.map((item) => (
                <Link
                  key={item.id}
                  href={`/apply/${item.id}`}
                  className="block py-3 hover:bg-[#FAF8F5] rounded-lg px-2 transition"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="text-xs font-bold text-slate-700">{formatEmployerName(item.company)}</div>
                      <div className="text-sm font-bold text-[#14261E]">{formatJobTitle(item.title)}</div>
                      <div className="text-xs text-slate-500 mt-0.5">
                        {item.location || "United States"}
                        {item.salary_range ? ` · ${item.salary_range}` : ""}
                      </div>
                    </div>
                    <span className="shrink-0 rounded-lg bg-indigo-50 px-2.5 py-1 text-xs font-semibold text-[#115E59]">
                      {formatViewLabel(item.view_count)}
                    </span>
                  </div>
                </Link>
              ))}
            </div>
          </div>
        </section>
            <ApplyActionBar
        jobId={String(job?.id || id)}
        title={String(displayJob.title || "Verified Role")}
        company={String(displayJob.company || "Verified Employer")}
        applyUrl={String(job?.url || "")}
        isClosed={displayJob?.is_active === false}
      />
    </main>
    </div>
  );
}
