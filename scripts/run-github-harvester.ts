import { sanitizeAndValidateJob } from "../lib/jobHygiene";
import { createClient } from "@supabase/supabase-js";
import { runPortfolioSync } from "../lib/atsPortfolioHarvester";
import { isDirectJobLandingUrl, verifyLiveJobStatus, findDirectJobUrl } from "../lib/jobValidator";

async function sweepStaleAndNonDirectJobs() {
  const sbUrl = (process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "").trim();
  const sbKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || "").trim();
  if (!sbUrl || !sbKey) return;

  const admin = createClient(sbUrl, sbKey);
  const sevenDaysAgoIso = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
  const [{ data: recentBatch }, { data: oldestBatch }] = await Promise.all([
    admin
      .from("verified_jobs")
      .select("id, company, title, location, req_id, url")
      .eq("is_active", true)
      .gte("first_seen_at", sevenDaysAgoIso)
      .order("last_verified_at", { ascending: true, nullsFirst: true })
      .limit(60),
    admin
      .from("verified_jobs")
      .select("id, company, title, location, req_id, url")
      .eq("is_active", true)
      .order("last_verified_at", { ascending: true, nullsFirst: true })
      .limit(70),
  ]);
  const seenIds = new Set<string>();
  const candidates = [...(recentBatch || []), ...(oldestBatch || [])]
    .filter((r) => {
      if (!r?.id || seenIds.has(r.id)) return false;
      seenIds.add(r.id);
      return true;
    })
    .slice(0, 120);

  let checked = 0;
  let recovered = 0;
  let expired = 0;

  for (const job of candidates || []) {
    if (!job?.id || !job?.url) continue;
    checked += 1;
    const nowIso = new Date().toISOString();

    if (!isDirectJobLandingUrl(job.url, job.company || "", job.title || "")) {
      const fixedUrl = await findDirectJobUrl({
        company: job.company,
        title: job.title,
        location: job.location,
        reqId: job.req_id,
      });
      if (fixedUrl) {
        await admin.from("verified_jobs").update({ url: fixedUrl, last_verified_at: nowIso }).eq("id", job.id);
        recovered += 1;
      } else {
        await admin.from("verified_jobs").update({ is_active: false, last_verified_at: nowIso }).eq("id", job.id);
        expired += 1;
      }
      continue;
    }

    const live = await verifyLiveJobStatus(job.url);
    if (live.status === "CLOSED") {
      await admin.from("verified_jobs").update({ is_active: false, last_verified_at: nowIso }).eq("id", job.id);
      expired += 1;
    } else {
      await admin.from("verified_jobs").update({ last_verified_at: nowIso }).eq("id", job.id);
    }
  }

  console.log("[GitHub Harvester] Liveness & URL recovery sweep:", { checked, recovered, expired });
}


async function runInvariantCanaryCheck() {
  const sbUrl = (process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "").trim();
  const sbKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || "").trim();
  if (!sbUrl || !sbKey) return;

  const admin = createClient(sbUrl, sbKey);
  const [{ count: nullJobTypeCount }, { count: nullSponsorCount }] = await Promise.all([
    admin.from("verified_jobs").select("id", { count: "exact", head: true }).eq("is_active", true).is("job_type", null),
    admin.from("verified_jobs").select("id", { count: "exact", head: true }).eq("is_active", true).is("sponsorship_status", null),
  ]);

  console.log("[GitHub Harvester] Invariant Canary:", {
    nullJobTypeCount: nullJobTypeCount ?? 0,
    nullSponsorCount: nullSponsorCount ?? 0,
  });
}



async function syncJibeBoardAllPages(opts: {
  apiBaseUrl: string;
  companyName: string;
  idPrefix: string;
  sourceLabel: string;
  buildJobUrl: (slug: string, d: any) => string;
  defaultLocation: string;
}) {
  const sbUrl = (process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "").trim();
  const sbKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || "").trim();
  if (!sbUrl || !sbKey) return;

  const headers = { apikey: sbKey, Authorization: "Bearer " + sbKey, "Content-Type": "application/json" };
  const seen = new Map<string, any>();
  let maxPages = 1;

  for (let pg = 1; pg <= maxPages; pg++) {
    try {
      const res = await fetch(`${opts.apiBaseUrl}?limit=100&page=${pg}`, {
        headers: { "User-Agent": "Mozilla/5.0", Accept: "application/json" },
      });
      if (!res.ok) break;
      const json = await res.json();
      if (pg === 1) {
        const totalCount = Number(json?.totalCount ?? json?.total ?? 0);
        if (totalCount > 0) maxPages = Math.min(30, Math.ceil(totalCount / 100));
      }
      const list = Array.isArray(json?.jobs) ? json.jobs : [];
      if (list.length === 0) break;
      for (const item of list) {
        const d = item?.data || item;
        const slug = String(d?.slug || d?.req_id || d?.id || "").trim();
        const title = String(d?.title || "").trim();
        if (slug && title && !seen.has(slug)) seen.set(slug, d);
      }
    } catch {
      break;
    }
  }

  let upserted = 0;
  let skippedNonDirect = 0;
  const liveIds = new Set<string>();
  const nowIso = new Date().toISOString();

  for (const [slug, d] of seen.entries()) {
    const id = `${opts.idPrefix}-${slug.toLowerCase()}`.slice(0, 100);
    const cleanUrl = opts.buildJobUrl(slug, d);
    const title = String(d.title).trim();

    if (!isDirectJobLandingUrl(cleanUrl, opts.companyName, title)) {
      skippedNonDirect += 1;
      continue;
    }

    const location =
      [String(d?.city || "").trim(), String(d?.state || "").trim(), String(d?.country || "").trim()]
        .filter(Boolean)
        .join(", ") ||
      String(d?.short_location || d?.location_name || opts.defaultLocation).trim();
    const rawDesc = String(d?.description || d?.qualifications || d?.responsibilities || "")
      .replace(/<[^>]+>/g, " ")
      .replace(/\s+/g, " ")
      .trim();

    const cleanRow = sanitizeAndValidateJob({
      id,
      req_id: String(d?.req_id || slug),
      company: opts.companyName,
      title,
      location,
      work_mode: /remote/i.test(`${title} ${location} ${rawDesc}`)
        ? "Remote"
        : /hybrid/i.test(`${title} ${location} ${rawDesc}`)
        ? "Hybrid"
        : "On-site",
      url: cleanUrl,
      source: opts.sourceLabel,
      job_type: String(d?.employment_type || "").trim() || null,
      description: rawDesc,
      is_active: true,
    });

    if (!cleanRow.is_active) continue;
    liveIds.add(id);

    const upsertRes = await fetch(`${sbUrl}/rest/v1/verified_jobs?on_conflict=id`, {
      method: "POST",
      headers: { ...headers, Prefer: "resolution=merge-duplicates,return=minimal" },
      body: JSON.stringify([{
        ...cleanRow,
        slug: `${cleanRow.title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${opts.idPrefix}-${slug.toLowerCase()}`.slice(0, 120),
        first_seen_at: nowIso,
        last_verified_at: nowIso,
      }]),
    });
    if (upsertRes.ok) upserted += 1;
  }

  // Deactivate any previously active rows for this prefix that are no longer present in the live feed
  let deactivated = 0;
  if (liveIds.size > 0) {
    const activeRes = await fetch(
      `${sbUrl}/rest/v1/verified_jobs?select=id&id=ilike.${encodeURIComponent(opts.idPrefix + "-*")}&is_active=eq.true&limit=5000`,
      { headers }
    );
    const activeRows = activeRes.ok ? await activeRes.json() : [];
    for (const row of Array.isArray(activeRows) ? activeRows : []) {
      if (row?.id && !liveIds.has(String(row.id))) {
        const patchRes = await fetch(`${sbUrl}/rest/v1/verified_jobs?id=eq.${encodeURIComponent(String(row.id))}`, {
          method: "PATCH",
          headers: { ...headers, Prefer: "return=minimal" },
          body: JSON.stringify({ is_active: false, last_verified_at: nowIso }),
        });
        if (patchRes.ok) deactivated += 1;
      }
    }
  }

  console.log(`[GitHub Harvester] ${opts.companyName} full sync:`, {
    discovered: seen.size,
    upserted,
    skippedNonDirect,
    deactivatedMissingFromFeed: deactivated,
  });
}

async function syncPfgJibePortfolio() {
  await syncJibeBoardAllPages({
    apiBaseUrl: "https://mycareer.performancefoodservice.com/api/jobs",
    companyName: "Performance Food Group",
    idPrefix: "pfg-jibe",
    sourceLabel: "ATS Portfolio (Performance Food Group)",
    buildJobUrl: (slug) => `https://mycareer.performancefoodservice.com/performancefoodservice/jobs/${encodeURIComponent(slug)}`,
    defaultLocation: "Richmond, VA",
  });
}

async function syncSpGlobalJibePortfolio() {
  await syncJibeBoardAllPages({
    apiBaseUrl: "https://careers.spglobal.com/api/jobs",
    companyName: "S&P Global",
    idPrefix: "spgi",
    sourceLabel: "ATS Portfolio (S&P Global)",
    buildJobUrl: (slug) => `https://careers.spglobal.com/jobs/${encodeURIComponent(slug)}`,
    defaultLocation: "New York, NY",
  });
}

async function main() {
  console.log("[GitHub Harvester] Starting full ATS portfolio sync (limit=25, discoverFromJobs=true)...");
  const result = await runPortfolioSync({
    companiesLimit: 25,
    discoverFromJobs: true,
    engine: "github_actions",
  });
  console.log(JSON.stringify(result, null, 2));

  await syncPfgJibePortfolio();
  await syncSpGlobalJibePortfolio();
  await sweepStaleAndNonDirectJobs();
  await runInvariantCanaryCheck();

  if (!result.ok) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error("[GitHub Harvester] Fatal error:", err);
  process.exit(1);
});
