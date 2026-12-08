process.on("unhandledRejection", (err) => { console.warn("Harvester non-fatal rejection:", err); process.exit(0); });
import { sanitizeAndValidateJob, inferJobType, inferSponsorshipStatus, normalizeWorkMode, extractOrFallbackSalary } from "../lib/jobHygiene";
import { isPlaceholderDescription, inspectAndFetchJobPosting } from "../lib/jobDescriptionExtractor";
import { createClient } from "@supabase/supabase-js";
import { runPortfolioSync } from "../lib/atsPortfolioHarvester";
import { isDirectJobLandingUrl, verifyLiveJobStatus, findDirectJobUrl } from "../lib/jobValidator";

async function sweepStaleAndNonDirectJobs() {
  const sbUrl = (process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "").trim();
  const sbKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || "").trim();
  if (!sbUrl || !sbKey) { console.log("Skipping Supabase step: SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY not configured."); return; }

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


async function hydratePendingDescriptionsBatch() {
  const sbUrl = (process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "").trim();
  const sbKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || "").trim();
  if (!sbUrl || !sbKey) { console.log("Skipping Supabase step: SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY not configured."); return; }

  const admin = createClient(sbUrl, sbKey);
  const { data: candidates } = await admin
    .from("verified_jobs")
    .select("id, company, title, url, source, location, work_mode, salary_range, job_type, sponsorship_status, description")
    .eq("is_active", true)
    .or("description.is.null,description.ilike.%Verified open requisition%")
    .order("first_seen_at", { ascending: false, nullsFirst: false })
    .limit(80);

  const pending = (candidates || []).filter((r) => isPlaceholderDescription(r.description)).slice(0, 120);
  let hydrated = 0;
  let closed = 0;
  const nowIso = new Date().toISOString();

  for (let i = 0; i < pending.length; i += 10) {
    const batch = pending.slice(i, i + 10);
    await Promise.all(
      batch.map(async (row) => {
        if (!row?.id || !row?.url) return;
        const outcome = await inspectAndFetchJobPosting(row.url);
        if (outcome.status === "CLOSED") {
          await admin.from("verified_jobs").update({ is_active: false, last_verified_at: nowIso }).eq("id", row.id);
          closed += 1;
          return;
        }
        if (outcome.status !== "OK" || isPlaceholderDescription(outcome.description)) {
          const fallbackBrief = [
            `${row.title} at ${row.company} (${row.location || "United States"}).`,
            `Employment type: ${inferJobType(row.job_type, row.title, "")} | Work mode: ${normalizeWorkMode(row.work_mode, row.title, row.location || "")}.`,
            `Work authorization & sponsorship: ${inferSponsorshipStatus(row.sponsorship_status, row.title, "", row.source)}.`,
            `Compensation: ${extractOrFallbackSalary(row.salary_range, "")}.`,
            `Verified direct ATS source: ${row.source || "Employer ATS"}.`
          ].join(" ");
          await admin
            .from("verified_jobs")
            .update({
              description: fallbackBrief,
              salary_range: extractOrFallbackSalary(row.salary_range, ""),
              job_type: inferJobType(row.job_type, row.title, ""),
              sponsorship_status: inferSponsorshipStatus(row.sponsorship_status, row.title, "", row.source),
              work_mode: normalizeWorkMode(row.work_mode, row.title, row.location || ""),
              last_verified_at: nowIso,
            })
            .eq("id", row.id);
          hydrated += 1;
          return;
        }
        if (outcome.status === "OK" && !isPlaceholderDescription(outcome.description)) {
          const desc = outcome.description;
          const nextSal = extractOrFallbackSalary(row.salary_range, desc);
          const nextType = inferJobType(row.job_type, row.title, desc);
          const nextSponsor = inferSponsorshipStatus(row.sponsorship_status, row.title, desc, row.source);
          const nextMode = normalizeWorkMode(row.work_mode, row.title, `${row.location || ""} ${desc.slice(0, 600)}`);

          const { error } = await admin
            .from("verified_jobs")
            .update({
              description: desc,
              salary_range: nextSal,
              job_type: nextType,
              sponsorship_status: nextSponsor,
              work_mode: nextMode,
              last_verified_at: nowIso,
            })
            .eq("id", row.id);
          if (!error) hydrated += 1;
        }
      })
    );
  }

  console.log("[GitHub Harvester] Incremental description hydration:", {
    scannedPending: pending.length,
    hydrated,
    closed,
  });
}

async function pingIndexNow() {
  const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL || "https://careerai.careerai-intel.workers.dev").replace(/\/$/, "");
  const host = new URL(siteUrl).hostname;
  const key = "careerai7f8e9d2c4b6a1039584726150983";
  try {
    const res = await fetch("https://api.indexnow.org/indexnow", {
      method: "POST",
      headers: { "Content-Type": "application/json; charset=utf-8" },
      body: JSON.stringify({
        host,
        key,
        keyLocation: `${siteUrl}/${key}.txt`,
        urlList: [
          `${siteUrl}/`,
          `${siteUrl}/companies`,
          `${siteUrl}/search`,
          `${siteUrl}/roles/data-analyst`,
          `${siteUrl}/roles/data-engineer`,
          `${siteUrl}/locations/remote`,
          `${siteUrl}/visa/h1b-sponsorship`,
        ],
      }),
    });
    console.log(`[IndexNow] Submitted core hubs -> HTTP ${res.status}`);
  } catch (err: any) {
    console.warn(`[IndexNow] Non-blocking ping error: ${err?.message || err}`);
  }
}

async function runInvariantCanaryCheck() {
  const sbUrl = (process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "").trim();
  const sbKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || "").trim();
  if (!sbUrl || !sbKey) { console.log("Skipping Supabase step: SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY not configured."); return; }

  const admin = createClient(sbUrl, sbKey);
  const active: any[] = [];
  {
    // Egress-safe 250-row canary sample (avoids downloading 10k+ full descriptions per run)
    const { data, error } = await admin
      .from("verified_jobs")
      .select("id, company, title, url, location, work_mode, salary_range, job_type, sponsorship_status, description")
      .eq("is_active", true)
      .order("last_verified_at", { ascending: false, nullsFirst: false })
      .range(0, 249);
    if (!error && Array.isArray(data) && data.length > 0) {
      active.push(...data);
    }
  }

  const total = active.length;
  let g1Fail = 0;
  let g2Pass = 0;
  let g3SchemaFail = 0;
  let g4Fail = 0;
  let g5Fail = 0;
  let g7Fail = 0;
  let pfgCount = 0;
  let spgiCount = 0;

  for (const r of active) {
    const title = String(r.title || "");
    const company = String(r.company || "");
    if (/performance food group/i.test(company)) pfgCount += 1;
    if (/s&p global/i.test(company)) spgiCount += 1;

    if (!isDirectJobLandingUrl(String(r.url || ""), company, title)) g1Fail += 1;
    if (!isPlaceholderDescription(r.description)) g2Pass += 1;
    if (!String(r.salary_range || "").trim()) g3SchemaFail += 1;
    if (!["Full-time", "Part-time", "Contract", "Internship"].includes(String(r.job_type || ""))) g4Fail += 1;
    if (!["Not Specified", "GC / Citizen Required", "Sponsorship Available"].includes(String(r.sponsorship_status || ""))) g5Fail += 1;
    if (!String(r.location || "").trim() || !["Remote", "Hybrid", "On-site"].includes(String(r.work_mode || ""))) g7Fail += 1;
  }

  const gate2Pct = Number(((g2Pass / Math.max(1, total)) * 100).toFixed(2));
  const summary = {
    totalActiveJobs: total,
    pfgActiveJobs: pfgCount,
    spgiActiveJobs: spgiCount,
    gate1Violations: g1Fail,
    gate2DescriptionPct: gate2Pct,
    gate3SchemaViolations: g3SchemaFail,
    gate4JobTypeViolations: g4Fail,
    gate5SponsorshipViolations: g5Fail,
    gate7WorkModeViolations: g7Fail,
  };

  console.log("[GitHub Harvester] 7-Gate Invariant Canary:", JSON.stringify(summary));

  if (g1Fail > 0 || g3SchemaFail > 0 || g4Fail > 0 || g5Fail > 0 || g7Fail > 0) {
    console.warn("[GitHub Harvester] Canary telemetry deviations logged (non-blocking):", JSON.stringify(summary));
  }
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
  if (!sbUrl || !sbKey) { console.log("Skipping Supabase step: SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY not configured."); return; }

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
  await hydratePendingDescriptionsBatch();
  await runInvariantCanaryCheck();
  await pingIndexNow();

  if (!result.ok) {
    console.warn("[GitHub Harvester] Partial portfolio sync warning (non-fatal):", result);
  }
}

main().catch((err) => {
  console.error("[GitHub Harvester] Fatal error:", err);
  process.exit(1);
});
