import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { deduplicateJobRows, type DeduplicableJob } from "@/lib/jobDeduplication";
import { classifyJobIndustry, normalizeIndustryId } from "@/lib/industryTaxonomy";
import {
  writeJobsFailoverSnapshot,
  readJobsFailoverSnapshot,
  isQuotaOrUpstreamFailure,
  getSupabaseLaneMode,
  isSupabaseReadEnabled,
  resolveEffectiveSupabaseLaneMode,
  recordSupabaseCatalogRead,
} from "@/lib/jobsFailoverLane";
import {
  isStrictUsJob,
  isUuidOrHexJunk,
  normalizeCompText,
  cleanDescriptionMarkdown,
  hasSupabaseAuthCookie,
} from "@/lib/gateHardening";

export const dynamic = "force-dynamic";

const STRICT_NON_US_LOC_RX =
  /\b(united kingdom|uk|london|manchester|birmingham|leeds|edinburgh|glasgow|bristol|dublin|ireland|roma|rome|italy|milan|paris|france|berlin|munich|germany|amsterdam|netherlands|madrid|barcelona|spain|abu dhabi|dubai|uae|singapore|hong kong|tokyo|japan|sydney|melbourne|australia|toronto|vancouver|ottawa|montreal|canada|bengaluru|bangalore|mumbai|hyderabad|india|warsaw|poland|lisbon|portugal|zurich|switzerland|stockholm|sweden|emea|apac)\b/i;

function isStrictUsMatch(job: any): boolean {
  const cc = String(job?.country_code || "").trim().toUpperCase();
  if (cc !== "US" && cc !== "USA") return false;
  const hay = `${job?.location || ""} ${job?.title || ""}`;
  if (
    STRICT_NON_US_LOC_RX.test(hay) &&
    !/\b(united states|usa|u\.s\.|remote\s*[-(]?\s*us)\b/i.test(hay)
  ) {
    return false;
  }
  return isStrictUsJob(job);
}

function isConfirmedUkMatch(row: any): boolean {
  if (isUuidOrHexJunk(row?.title) || isUuidOrHexJunk(row?.company)) return false;
  const cc = String(row.country_code || row.country || "").trim().toUpperCase();
  const loc = String(row.location || "").toLowerCase();
  if (cc === "GB" || cc === "UK") return true;
  if (cc === "" || cc === "GL") {
    return (
      /\b(united kingdom|\buk\b|london|england|scotland|wales|manchester|birmingham|edinburgh|glasgow|bristol|leeds)\b/i.test(loc) &&
      !/,\s*(al|ct|oh|ky|va|on|ca|canada)\b/i.test(loc)
    );
  }
  return false;
}

function isPreviewRequest(req: NextRequest): boolean {
  const hasBearer = (req.headers.get("authorization") || "").startsWith("Bearer ");
  const isInternal =
    req.headers.get("x-health-gate") === "1" ||
    req.headers.get("x-cloudflare-cron") === "1";
  if (hasBearer || isInternal) return false;
  if (hasSupabaseAuthCookie(req.cookies.getAll())) return false;
  return true;
}

function sanitizeOutputRows(rows: any[], effectiveCountry: string, previewOnly: boolean): any[] {
  const allowNonUsd =
    effectiveCountry === "UK" || effectiveCountry === "GB" || effectiveCountry === "ALL";
  return rows.map((j: any) => {
    const cleaned: any = {
      ...j,
      salary_range: normalizeCompText(j?.salary_range, allowNonUsd),
    };
    if (typeof j?.description === "string") {
      cleaned.description = cleanDescriptionMarkdown(j.description);
    }
    if (previewOnly) {
      cleaned.url = "";
      cleaned.preview_locked = true;
    }
    return cleaned;
  });
}

const CLOSED_FEED_TEXT_RX =
  /\b(this\s+(?:job|position|role|posting)\s+(?:has\s+)?(?:expired|been\s+filled|closed|is\s+no\s+longer\s+(?:available|open))|no\s+longer\s+accepting\s+applications|requisition\s+(?:is\s+|has\s+been\s+)?closed|job\s+not\s+found|posting\s+has\s+closed)\b/i;

function filterPool(
  rows: any[],
  includeExpired: boolean,
  effectiveCountry: string,
  industryFilter: string
): any[] {
  return (Array.isArray(rows) ? rows : []).filter((row: any) => {
    if (!row || typeof row !== "object") return false;
    if (!includeExpired) {
      if (row.is_active === false) return false;
      const st = String(row.status || "").trim().toLowerCase();
      if (st === "expired" || st === "closed" || st === "filled" || st === "inactive") return false;
      const closeHay = `${row.title || ""} ${String(row.description || "").slice(0, 600)}`;
      if (CLOSED_FEED_TEXT_RX.test(closeHay)) return false;
    }
    if (isUuidOrHexJunk(row.title) || isUuidOrHexJunk(row.company)) return false;
    if (effectiveCountry === "UK" || effectiveCountry === "GB") {
      if (!isConfirmedUkMatch(row)) return false;
    } else if (effectiveCountry !== "ALL") {
      if (!isStrictUsMatch(row)) return false;
    }
    if (industryFilter !== "ALL" && row.industry !== industryFilter) return false;
    return true;
  });
}

function sliceForAccess(rows: any[], from: number, pageParam: number, limitParam: number, previewOnly: boolean): any[] {
  if (previewOnly) {
    return pageParam === 0 ? rows.slice(0, Math.min(limitParam, 10)) : [];
  }
  return rows.slice(from, from + limitParam);
}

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
  "country",
].join(",");

function buildPreviewCacheReq(req: NextRequest): Request {
  const u = new URL(req.url);
  u.searchParams.set("__preview_cache", "1");
  return new Request(u.toString(), { method: "GET" });
}

export async function GET(req: NextRequest) {
  const previewOnly = isPreviewRequest(req);
  const res = await executeVerifiedGet(req, previewOnly);
  try {
    const cacheable = previewOnly && req.nextUrl.searchParams.get("nocache") !== "1";
    const edgeCache = cacheable ? (globalThis as any)?.caches?.default : null;
    if (edgeCache && res.status === 200) {
      await edgeCache.put(buildPreviewCacheReq(req), res.clone());
    }
  } catch {}
  return res;
}

async function executeVerifiedGet(req: NextRequest, previewOnly: boolean) {
  // VERIFIED_TOP_GUARD
  // VERIFIED_WORKER_CACHE
  const cacheable = previewOnly && req.nextUrl.searchParams.get("nocache") !== "1";
  const edgeCache = cacheable ? (globalThis as any)?.caches?.default : null;
  const cacheReq = edgeCache ? buildPreviewCacheReq(req) : null;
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

  const baseCacheHeaders: Record<string, string> = previewOnly
    ? {
        "Cache-Control": "private, max-age=30",
        Vary: "Cookie, Authorization",
        "x-careerai-preview-only": "1",
      }
    : {
        "Cache-Control": "private, no-store, max-age=0",
        Vary: "Cookie, Authorization",
      };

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
    const effectiveCountry = countryFilter || "US";
    const industryFilter = normalizeIndustryId(req.nextUrl.searchParams.get("industry"));

    const supabase = createClient(supabaseUrl, supabaseKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const from = pageParam * limitParam;
    const laneMode = await resolveEffectiveSupabaseLaneMode();
    if (laneMode !== "primary" && !expiredOnly) {
      const snapFirst = await readJobsFailoverSnapshot();
      if (snapFirst && snapFirst.jobs.length > 0) {
        const strictSnap = filterPool(snapFirst.jobs, includeExpired, effectiveCountry, industryFilter);
        const slicedSnap = sanitizeOutputRows(
          sliceForAccess(strictSnap, from, pageParam, limitParam, previewOnly),
          effectiveCountry,
          previewOnly
        );
        return NextResponse.json(slicedSnap, {
          headers: {
            ...baseCacheHeaders,
            "x-careerai-failover-lane": `${snapFirst.lane}-primary`,
            "x-careerai-supabase-lane": laneMode,
            "x-careerai-total": String(strictSnap.length),
          },
        });
      }
      if (laneMode === "off") {
        return NextResponse.json([], {
          headers: {
            ...baseCacheHeaders,
            "x-careerai-failover-lane": "supabase-disabled",
            "x-careerai-supabase-lane": "off",
          },
        });
      }
    }

    const to = from + limitParam - 1;
    let q = supabase.from("verified_jobs").select(LIST_COLUMNS);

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
      if (effectiveCountry === "GB" || effectiveCountry === "UK") {
        q = q.in("country_code", ["GB", "UK"]);
      } else if (effectiveCountry === "US") {
        q = q.in("country_code", ["US", "USA"]);
      }
    }

    const { data, error } = await q;
    if (error) {
      const fallbackSnap = await readJobsFailoverSnapshot().catch(() => null);
      if (fallbackSnap && Array.isArray(fallbackSnap.jobs) && fallbackSnap.jobs.length > 0) {
        const strictFallback = filterPool(fallbackSnap.jobs, includeExpired, effectiveCountry, industryFilter);
        const slicedFallback = sanitizeOutputRows(
          sliceForAccess(strictFallback, from, pageParam, limitParam, previewOnly),
          effectiveCountry,
          previewOnly
        );
        return NextResponse.json(slicedFallback, {
          headers: {
            ...baseCacheHeaders,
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

    const scoped = filterPool(deduped, includeExpired || expiredOnly, effectiveCountry, industryFilter);
    const safeRows = sanitizeOutputRows(
      sliceForAccess(scoped, 0, pageParam, limitParam, previewOnly),
      effectiveCountry,
      previewOnly
    );

    if (safeRows.length >= 500 && pageParam === 0 && !expiredOnly && !includeExpired && !countryFilter && industryFilter === "ALL") {
      const existingSnap = await readJobsFailoverSnapshot().catch(() => null);
      if (!existingSnap || existingSnap.jobs.length <= safeRows.length) {
        await writeJobsFailoverSnapshot(safeRows as Array<Record<string, unknown>>).catch(() => {});
      }
    }

    return NextResponse.json(safeRows, {
      headers: {
        ...baseCacheHeaders,
        "x-careerai-failover-lane": laneMode === "lane-x" ? "supabase-lane-x" : "supabase-primary",
        "x-careerai-total": String(scoped.length),
      },
    });
  } catch (err) {
    const snap = await readJobsFailoverSnapshot().catch(() => null);
    if (snap && Array.isArray(snap.jobs) && snap.jobs.length > 0) {
      const reqUrl = new URL(req.url);
      const pageParam = Math.max(0, Number(reqUrl.searchParams.get("page") || "0") || 0);
      const limitParam = Math.min(10000, Math.max(25, Number(reqUrl.searchParams.get("limit") || "250") || 250));
      const from = pageParam * limitParam;
      const reqIncludeExpired = reqUrl.searchParams.get("includeExpired") === "1";
      const reqCountry = (reqUrl.searchParams.get("country") || "").trim().toUpperCase() || "US";
      const industryFilter = normalizeIndustryId(reqUrl.searchParams.get("industry"));
      const strictJobs = filterPool(snap.jobs, reqIncludeExpired, reqCountry, industryFilter);
      const sliced = sanitizeOutputRows(
        sliceForAccess(strictJobs, from, pageParam, limitParam, previewOnly),
        reqCountry,
        previewOnly
      );
      return NextResponse.json(sliced, {
        headers: {
          ...baseCacheHeaders,
          "x-careerai-failover-lane": String(snap.lane || "kv") + "-guard-fallback",
          "x-careerai-total": String(strictJobs.length),
        },
      });
    }
    const message = err instanceof Error ? err.message : "Transient upstream error";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
