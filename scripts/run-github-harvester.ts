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

async function main() {
  console.log("[GitHub Harvester] Starting full ATS portfolio sync (limit=25, discoverFromJobs=true)...");
  const result = await runPortfolioSync({
    companiesLimit: 25,
    discoverFromJobs: true,
    engine: "github_actions",
  });
  console.log(JSON.stringify(result, null, 2));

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
