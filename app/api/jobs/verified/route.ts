
const STRICT_NON_US_LOC_RX = /\b(united kingdom|uk|london|manchester|birmingham|leeds|edinburgh|glasgow|bristol|dublin|ireland|roma|rome|italy|milan|paris|france|berlin|munich|germany|amsterdam|netherlands|madrid|barcelona|spain|abu dhabi|dubai|uae|singapore|hong kong|tokyo|japan|sydney|melbourne|australia|toronto|vancouver|canada|bengaluru|bangalore|mumbai|hyderabad|india|warsaw|poland|lisbon|portugal|zurich|switzerland|stockholm|sweden|emea|apac)\b/i;

function isStrictUsMatch(job: any): boolean {
  const cc = String(job?.country_code || "").trim().toUpperCase();
  if (cc && cc !== "US" && cc !== "USA" && cc !== "GL") return false;
  const hay = `${job?.location || ""} ${job?.title || ""}`;
  if (STRICT_NON_US_LOC_RX.test(hay) && !/\b(united states|usa|u\.s\.|remote\s*-\s*us)\b/i.test(hay)) {
    return false;
  }
  return true;
}

import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { deduplicateJobRows, type DeduplicableJob } from "@/lib/jobDeduplication";
import { classifyJobIndustry, normalizeIndustryId } from "@/lib/industryTaxonomy";
import { writeJobsFailoverSnapshot, readJobsFailoverSnapshot, isQuotaOrUpstreamFailure, getSupabaseLaneMode, isSupabaseReadEnabled, resolveEffectiveSupabaseLaneMode, recordSupabaseCatalogRead } from "@/lib/jobsFailoverLane";

export const dynamic = "force-dynamic";

const LIST_COLUMNS = [
  "id",
  "req_id",
  "title",
  "company",
  "location",
  "url",
  "score",
  "is_remote",
  "miles_from_home",
  "work_mode",
  "zone",
  "sponsorship_status",
  "sponsorship_code",
  "last_date",
  "salary_range",
  "source",
  "is_active",
  "applied",
  "first_seen_at",
  "last_verified_at",
  "state",
  "country_code",
  "job_type",
  "country"
].join(",");

export async function GET(req: NextRequest) {
  const res = await executeVerifiedGet(req);
  try {
    const cacheable = req.nextUrl.searchParams.get("nocache") !== "1";
    const edgeCache = cacheable ? (globalThis as any)?.caches?.default : null;
    if (edgeCache && res.status === 200) {
      await edgeCache.put(new Request(req.url, { method: "GET" }), res.clone());
    }
  } catch {}
  return res;
}

async function executeVerifiedGet(req: NextRequest) {
  // VERIFIED_TOP_GUARD
  // VERIFIED_WORKER_CACHE
  const cacheable = req.nextUrl.searchParams.get("nocache") !== "1";
  const edgeCache = cacheable ? (globalThis as any)?.caches?.default : null;
  const cacheReq = edgeCache ? new Request(req.url, { method: "GET" }) : null;
  if (edgeCache && cacheReq) {
    try {
      const hit = await edgeCache.match(cacheReq);
      if (hit) {
        const cloned = new Response(hit.body, hit);
        cloned.headers.set("x-careerai-edge-cache", "HIT");
        return cloned;
      }
    } catch {}
  }
  try {

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL || "";
  const supabaseKey =
    process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "";

  if (!supabaseUrl || !supabaseKey) {
    return NextResponse.json({ error: "Supabase credentials missing" }, { status: 500 });
  }

  const includeExpired = req.nextUrl.searchParams.get("includeExpired") === "1";
  const expiredOnly = req.nextUrl.searchParams.get("expiredOnly") === "1";
  const pageParam = Math.max(0, Number(req.nextUrl.searchParams.get("page") || "0") || 0);
  const limitParam = Math.min(500, Math.max(25, Number(req.nextUrl.searchParams.get("limit") || "250") || 250));
  const countryFilter = (req.nextUrl.searchParams.get("country") || "").trim().toUpperCase();
  const industryFilter = normalizeIndustryId(req.nextUrl.searchParams.get("industry"));

  const supabase = createClient(supabaseUrl, supabaseKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const from = pageParam * limitParam;
  const laneMode = await resolveEffectiveSupabaseLaneMode();
  if (laneMode !== "primary" && !expiredOnly) {
    const snapFirst = await readJobsFailoverSnapshot();
    if (snapFirst && snapFirst.jobs.length > 0) {
      const filteredSnap = snapFirst.jobs.filter((row: any) => {
        if (!row || typeof row !== "object") return false;
        if (!includeExpired && row.is_active === false) return false;
        if (countryFilter === "UK" || countryFilter === "GB") {
          const cc = String(row.country_code || row.country || "").trim().toUpperCase();
          const loc = String(row.location || "").toLowerCase();
          if (cc === "GB" || cc === "UK") {
            // confirmed UK
          } else if (cc === "" || cc === "GL") {
            const isUkLoc = /\b(united kingdom|\buk\b|london|england|scotland|wales|manchester|birmingham|edinburgh|glasgow|bristol|leeds)\b/i.test(loc) && !/,\s*(al|ct|oh|ky|va|on|ca|canada)\b/i.test(loc);
            if (!isUkLoc) return false;
          } else {
            return false;
          }
        } else if (countryFilter === "US") {
          // Strict US filter removes international boards (e.g. Roma, Abu Dhabi, UK)
          const cc = String(row.country_code || row.country || "").trim().toUpperCase();
          if (cc === "GB" || cc === "UK" || cc === "INTL") return false;
        }
        if (industryFilter !== "ALL" && row.industry !== industryFilter) return false;
        return true;
      });
      const strictSnap = countryFilter === "US" ? filteredSnap.filter(isStrictUsMatch) : filteredSnap;
      const slicedSnap = strictSnap.slice(from, from + limitParam);
      return NextResponse.json(slicedSnap, {
        headers: {
          "Cache-Control": "public, max-age=30, s-maxage=120, stale-while-revalidate=300",
          "CDN-Cache-Control": "public, s-maxage=120, stale-while-revalidate=300",
          "x-careerai-failover-lane": `${snapFirst.lane}-primary`,
          "x-careerai-supabase-lane": laneMode,
          "x-careerai-total": String(strictSnap.length),
        },
      });
    }
    if (laneMode === "off") {
      return NextResponse.json([], {
        headers: {
          "Cache-Control": "public, s-maxage=60, stale-while-revalidate=180",
          "x-careerai-failover-lane": "supabase-disabled",
          "x-careerai-supabase-lane": "off",
        },
      });
    }
  }
  const to = from + limitParam - 1;

  let q = supabase
    .from("verified_jobs")
    .select(LIST_COLUMNS);

  if (expiredOnly) {
    q = q
      .eq("is_active", false)
      .order("last_verified_at", { ascending: false, nullsFirst: false })
      .order("id", { ascending: true })
      .range(from, to);
  } else {
    q = q
      .order("first_seen_at", { ascending: false, nullsFirst: false })
      .order("id", { ascending: true })
      .range(from, to);
    if (!includeExpired) q = q.eq("is_active", true);
    if (countryFilter === "GB" || countryFilter === "UK") {
      q = q.in("country_code", ["GB", "UK"]);
    } else if (countryFilter === "US") {
      q = q.or("country_code.eq.US,country_code.eq.USA,country_code.is.null");
    }
  }

  const { data, error } = await q;
  if (error) {
    const fallbackSnap = await readJobsFailoverSnapshot().catch(() => null);
    if (fallbackSnap && Array.isArray(fallbackSnap.jobs) && fallbackSnap.jobs.length > 0) {
      const filteredFallback = fallbackSnap.jobs.filter((row: any) => {
        if (!row || typeof row !== "object") return false;
        if (!includeExpired && row.is_active === false) return false;
        if (countryFilter === "UK" || countryFilter === "GB") {
          const cc = String(row.country_code || row.country || "").trim().toUpperCase();
          const loc = String(row.location || "").toLowerCase();
          if (cc === "GB" || cc === "UK") {
            // confirmed UK
          } else if (cc === "" || cc === "GL") {
            const isUkLoc = /\b(united kingdom|\buk\b|london|england|scotland|wales|manchester|birmingham|edinburgh|glasgow|bristol|leeds)\b/i.test(loc) && !/,\s*(al|ct|oh|ky|va|on|ca|canada)\b/i.test(loc);
            if (!isUkLoc) return false;
          } else {
            return false;
          }
        } else if (countryFilter === "US") {
          const cc = String(row.country_code || row.country || "").trim().toUpperCase();
          if (cc === "GB" || cc === "UK" || cc === "INTL") return false;
        }
        if (industryFilter !== "ALL" && row.industry !== industryFilter) return false;
        return true;
      });
      const strictFallback = countryFilter === "US" ? filteredFallback.filter(isStrictUsMatch) : filteredFallback;
      const slicedFallback = strictFallback.slice(from, from + limitParam);
      return NextResponse.json(slicedFallback, {
        headers: {
          "Cache-Control": "public, s-maxage=60, stale-while-revalidate=180",
          "x-careerai-failover-lane": String(fallbackSnap.lane || "kv") + "-error-fallback",
          "x-careerai-supabase-lane": laneMode,
          "x-careerai-total": String(strictFallback.length),
        },
      });
    }
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const deduped = deduplicateJobRows((data || []) as unknown as DeduplicableJob[]).map((row: any) => ({
    ...row,
    industry: row.industry || classifyJobIndustry(row),
  }));
  const scoped = deduped.filter((row: any) => {
    if (countryFilter === "GB" || countryFilter === "UK") {
      const cc = String(row.country_code || row.country || "").trim().toUpperCase();
      const loc = String(row.location || "").toLowerCase();
      if (cc === "GB" || cc === "UK") {
        // confirmed UK
      } else if (cc === "" || cc === "GL") {
        const isUkLoc = /\b(united kingdom|\buk\b|london|england|scotland|wales|manchester|birmingham|edinburgh|glasgow|bristol|leeds)\b/i.test(loc) && !/,\s*(al|ct|oh|ky|va|on|ca|canada)\b/i.test(loc);
        if (!isUkLoc) return false;
      } else {
        return false;
      }
    } else if (countryFilter === "US") {
      const cc = String(row.country_code || row.country || "").trim().toUpperCase();
      if (cc === "GB" || cc === "UK" || cc === "INTL") return false;
    }
    if (industryFilter !== "ALL" && row.industry !== industryFilter) {
      return false;
    }
    return true;
  });
  const safeRows = Array.isArray(scoped) ? scoped.filter((r) => r && typeof r === "object") : [];
  if (safeRows.length >= 500 && pageParam === 0 && !expiredOnly && !includeExpired && !countryFilter && industryFilter === "ALL") {
    const existingSnap = await readJobsFailoverSnapshot().catch(() => null);
    if (!existingSnap || existingSnap.jobs.length <= safeRows.length) {
      await writeJobsFailoverSnapshot(safeRows as Array<Record<string, unknown>>).catch(() => {});
    }
  }
  return NextResponse.json(safeRows, {
    headers: {
      "Cache-Control": "public, max-age=30, s-maxage=120, stale-while-revalidate=300",
        "CDN-Cache-Control": "public, s-maxage=120, stale-while-revalidate=300",
      "x-careerai-failover-lane": laneMode === "lane-x" ? "supabase-lane-x" : "supabase-primary",
      "x-careerai-total": String(safeRows.length),
    },
  });
  } catch (err) {
    const snap = await readJobsFailoverSnapshot().catch(() => null);
    if (snap && Array.isArray(snap.jobs) && snap.jobs.length > 0) {
      const pageParam = Math.max(0, Number(req.nextUrl.searchParams.get("page") || "0") || 0);
      const limitParam = Math.min(10000, Math.max(25, Number(req.nextUrl.searchParams.get("limit") || "250") || 250));
      const from = pageParam * limitParam;
      const reqUrl = new URL(req.url);
      const reqIncludeExpired = reqUrl.searchParams.get("includeExpired") === "1";
      const reqCountry = (reqUrl.searchParams.get("country") || "").trim().toUpperCase();
      const activeOnly = snap.jobs.filter((row: any) => row && typeof row === "object" && (reqIncludeExpired || row.is_active !== false));
      const strictJobs = reqCountry === "UK" || reqCountry === "GB"
        ? activeOnly.filter((row: any) => {
            const cc = String(row.country_code || row.country || "").trim().toUpperCase();
            if (cc === "GB" || cc === "UK") return true;
            if (cc !== "" && cc !== "GL") return false;
            const loc = String(row.location || "").toLowerCase();
            return /\b(united kingdom|\buk\b|london|england|scotland|wales|manchester|birmingham|edinburgh|glasgow|bristol|leeds)\b/i.test(loc) && !/,\s*(al|ct|oh|ky|va|on|ca|canada)\b/i.test(loc);
          })
        : reqCountry === "US"
          ? activeOnly.filter((row: any) => {
              const cc = String(row.country_code || row.country || "").trim().toUpperCase();
              return cc !== "GB" && cc !== "UK" && cc !== "INTL" && isStrictUsMatch(row);
            })
          : activeOnly;
      const sliced = strictJobs.slice(from, from + limitParam);
      return NextResponse.json(sliced, {
        headers: {
          "Cache-Control": "public, max-age=30, s-maxage=120, stale-while-revalidate=300",
          "CDN-Cache-Control": "public, s-maxage=120, stale-while-revalidate=300",
          "x-careerai-failover-lane": String(snap.lane || "kv") + "-guard-fallback",
          "x-careerai-total": String(strictJobs.length),
        },
      });
    }
    const message = err instanceof Error ? err.message : "Transient upstream error";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
