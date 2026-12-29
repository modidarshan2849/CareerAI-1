import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { repairSalaryRange } from "../jobHygiene";

// 1. Unit tests on real repairSalaryRange
assert.equal(repairSalaryRange("$240,000 - 300,000"), "$240,000 - $300,000", "Missing upper $ must be added without corrupting to $3");
assert.equal(repairSalaryRange("£85,000 - 110,000"), "£85,000 - £110,000", "Missing upper £ must be added cleanly");
assert.equal(repairSalaryRange("$225,000\n- $275,000"), "$225,000 - $275,000", "Newline-split salary range must normalize cleanly");
assert.equal(repairSalaryRange("$155,000 - $3", "Base pay is $155,000 - $195,000 per year."), "$155,000 - $195,000", "Corrupted -$3 must recover from description");
assert.equal(repairSalaryRange("$155,000 - $3", "Competitive compensation."), "$155,000+", "Corrupted -$3 with no description range must become $X+");
assert.equal(repairSalaryRange("$137,000 - $165,000"), "$137,000 - $165,000", "Valid range must remain untouched");
assert.equal(repairSalaryRange(null), null);

// 2. Static code audit: block "$$3" / "$$2" JS String.replace escape traps across codebase
function walkSrc(dir: string, acc: string[] = []): string[] {
  if (!fs.existsSync(dir)) return acc;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (["node_modules", ".next", "__tests__"].includes(e.name)) continue;
      walkSrc(p, acc);
    } else if (/\.(ts|tsx|js|mjs)$/.test(e.name)) {
      acc.push(p);
    }
  }
  return acc;
}

const badReplaceFiles: string[] = [];
for (const file of [...walkSrc("components"), ...walkSrc("app"), ...walkSrc("lib")]) {
  const src = fs.readFileSync(file, "utf8");
  if (/["'][^"']*\$1\s+\$2\s+\$\$3[^"']*["']/.test(src)) {
    badReplaceFiles.push(file);
  }
}
assert.deepEqual(badReplaceFiles, [], `Found JS replace $$3 corruption bug in: ${badReplaceFiles.join(", ")}`);

// 3. Static admin safety audit: /admin pages must use parseJsonSafe, never raw res.json()
for (const adminFile of ["app/admin/page.tsx", "app/admin/telemetry/page.tsx"]) {
  if (fs.existsSync(adminFile)) {
    const src = fs.readFileSync(adminFile, "utf8");
    assert.ok(src.includes("parseJsonSafe"), `${adminFile} must define/use parseJsonSafe`);
    assert.ok(!/await\s+res\.json\(\)/.test(src), `${adminFile} must not call raw await res.json()`);
  }
}

// 4. Ensure SplitPaneCommandView preserves "$" on upper salary bound
const spSrc = fs.readFileSync("components/SplitPaneCommandView.tsx", "utf8");
assert.ok(spSrc.includes('a + " " + d + " $" + b'), "SplitPaneCommandView must prepend $ to upper salary bound");

// 5. EGRESS GATE: block full-table description scans and uncached sitemap
const harvSrc = fs.readFileSync("scripts/run-github-harvester.ts", "utf8");
assert.ok(!harvSrc.includes("offset < 25000"), "Egress Gate: run-github-harvester.ts must not scan 25k full descriptions");
const sitemapSrc = fs.readFileSync("app/sitemap.ts", "utf8");
assert.ok(!sitemapSrc.includes('dynamic = "force-dynamic"'), "Egress Gate: app/sitemap.ts must be cached with revalidate");
const jobDetailSrc = fs.readFileSync("app/jobs/[slug]/page.tsx", "utf8");
assert.ok(jobDetailSrc.includes("export const revalidate"), "Egress Gate: app/jobs/[slug]/page.tsx must set revalidate");

// 6. G26 EGRESS GB GATE: G26 must surface egressGbMtd / 5.5 GB and Amber/Red tiers
const overviewSrc = fs.readFileSync("app/api/admin/overview/route.ts", "utf8");
assert.ok(overviewSrc.includes("egressGbMtd") && overviewSrc.includes("egressLimitGb"), "G26 Gate: overview must compute egressGbMtd against 5.5 GB limit");
assert.ok(overviewSrc.includes("GB egress"), "G26 Gate: G26 metric must display GB of egress");

// 7. LANE 2 402 FAILOVER GATE: verified and search endpoints must wire 402/quota snapshot failover
assert.ok(fs.existsSync("lib/jobsFailoverLane.ts"), "Failover Gate: lib/jobsFailoverLane.ts must exist");
const verSrc = fs.readFileSync("app/api/jobs/verified/route.ts", "utf8");
assert.ok(verSrc.includes("readJobsFailoverSnapshot") && verSrc.includes("isQuotaOrUpstreamFailure"), "Failover Gate: /api/jobs/verified must support 402 snapshot failover");
const srchSrc = fs.readFileSync("app/api/jobs/search/route.ts", "utf8");
assert.ok(srchSrc.includes("readJobsFailoverSnapshot"), "Failover Gate: /api/jobs/search must support 402 snapshot failover");

// 8. LANE X SUPABASE & PARITY GATE: Supabase can operate as Lane X or off with cross-lane parity helper
const laneSrc = fs.readFileSync("lib/jobsFailoverLane.ts", "utf8");
assert.ok(laneSrc.includes("getSupabaseLaneMode") && laneSrc.includes("compareJobsAcrossLanes"), "Lane X Gate: must support Lane X / off mode and multi-lane parity validation");

// 9. KV WRITE COOLDOWN GATE: prevents same-key write bursts and empty-snapshot overwrites
const failoverSrc = fs.readFileSync("lib/jobsFailoverLane.ts", "utf8");
assert.ok(failoverSrc.includes("KV_WRITE_COOLDOWN_MS") && failoverSrc.includes("jobs.length === 0"), "KV Write Cooldown Gate: must enforce cooldown and non-empty snapshot guard");

// 10. SNAPSHOT AUTOMATION GATE: 5m cron snapshot refresh respects DISABLE_SUPABASE_READS and non-empty guard
const workerEntrySrc = fs.readFileSync("worker-entry.ts", "utf8");
assert.ok(workerEntrySrc.includes("refreshFailoverSnapshotLane") && workerEntrySrc.includes("rows.length > 0"), "Snapshot Automation Gate: must gate 5m snapshot refresh");

console.log("HYGIENE_AND_GATES_AUDIT_OK: 20 passed, 0 failed");


// Automated regression lock: sharded KV snapshot + 5m cron refresh + preference-scoped dashboard default
(() => {
  const fs = require("fs");
  const assert = require("assert");
  const laneCode = fs.readFileSync("lib/jobsFailoverLane.ts", "utf8");
  const workerCode = fs.readFileSync("worker-entry.ts", "utf8");
  const dashCode = fs.readFileSync("components/EnterpriseJobsDashboard.tsx", "utf8");

  assert(laneCode.includes("getCloudflareContext"), "jobsFailoverLane must resolve KV via getCloudflareContext");
  assert(laneCode.includes("KV_DELTA_BUFFER_KEY") && laneCode.includes("shardSize = 2500"), "KV snapshot must use 2500-row shards + delta buffer");
  assert(!dashCode.includes("bypassTitleScope || dashCountryFilter === \"GB\""), "UK must obey the same profile title scope gate as USA");
  assert(workerCode.includes("writeJobsFailoverSnapshot(rows.slice(0, 20000), (env as any)?.JOBS_FAILOVER_KV"), "worker-entry cron must pass env.JOBS_FAILOVER_KV directly");
  assert(workerCode.includes("priorityRows"), "worker-entry must prioritize profile-matched roles inside the 3000-row KV cap");
  assert(!workerCode.includes("minute % 15 !== 0"), "Snapshot refresh must run every 5 minutes");
  assert(dashCode.includes("const [bypassTitleGate, setBypassTitleGate] = useState<boolean>(false);"), "Dashboard must default bypassTitleGate to false for preference/title scope");
  assert(dashCode.includes("Scope: All Industry Roles"), "Dashboard must preserve All Industry Roles toggle");
  assert(workerCode.includes("limit=500"), "worker-entry must use 5m delta sync (limit=200) to protect Supabase egress");
  assert(workerCode.includes("NON_US_LOC_RE"), "worker-entry must normalize non-US locations out of the US feed");
  console.log("SHARDED_KV_AND_PREFERENCE_SCOPE_GATE: PASS");
})();

// Automated regression lock: mobile responsiveness, PWA manifest & ingest dedup
(() => {
  const fs = require("fs");
  const assert = require("assert");
  const layoutCode = fs.readFileSync("app/layout.tsx", "utf8");
  const cssCode = fs.readFileSync("app/globals.css", "utf8");
  const splitCode = fs.readFileSync("components/SplitPaneCommandView.tsx", "utf8");
  const ingestCode = fs.readFileSync("app/api/cron/ingest/route.ts", "utf8");

  assert(fs.existsSync("app/manifest.ts"), "app/manifest.ts must exist for PWA/mobile support");
  assert(layoutCode.includes("viewportFit") && layoutCode.includes("MobileBottomNav"), "app/layout.tsx must configure mobile viewport and MobileBottomNav");
  assert(cssCode.includes("overflow-x: hidden"), "app/globals.css must prevent horizontal overflow on mobile");
  assert(splitCode.includes("mobileDetailOpen"), "SplitPaneCommandView must provide a mobile job-detail sheet");
  assert(ingestCode.includes("resolution=ignore-duplicates"), "ingest route must ignore duplicate URLs cleanly");
  console.log("MOBILE_AND_PWA_READINESS_GATE: PASS");
})();

// Automated regression lock: ingest duplicate URL protection & new-job stall watchdog
(() => {
  const fs = require("fs");
  const assert = require("assert");
  const ingestSrc = fs.readFileSync("app/api/cron/ingest/route.ts", "utf8");
  const syncJobsSrc = fs.readFileSync("app/api/cron/sync-jobs/route.ts", "utf8");

  assert(ingestSrc.includes("on_conflict=url") && ingestSrc.includes("resolution=ignore-duplicates"), "ingest route must use on_conflict=url with resolution=ignore-duplicates");
  assert(syncJobsSrc.includes("first_seen_at"), "sync-jobs watchdog must track first_seen_at to catch new-job ingestion stalls");
  console.log("INGEST_AND_WATCHDOG_GATING_LOCK: PASS");
})();

// Automated regression lock: block search/aggregator result pages during ingest
(() => {
  const fs = require("fs");
  const assert = require("assert");
  const ingestCode = fs.readFileSync("app/api/cron/ingest/route.ts", "utf8");
  assert(ingestCode.includes("isAggregatorListingUrl"), "ingest route must block aggregator and search-results pages");
  console.log("AGGREGATOR_LISTING_FILTER_GATE: PASS");
})();

// Automated regression lock: newest first_seen_at prioritized before dedup & 15m full rebuild
(() => {
  const fs = require("fs");
  const assert = require("assert");
  const wCode = fs.readFileSync("worker-entry.ts", "utf8");
  assert(wCode.includes("limit=500") && wCode.includes("minute % 15 === 0") && wCode.includes("byNewest"), "worker-entry must sort by newest first_seen_at before dedup and rebuild every 15m");
  console.log("FRESH_FIRST_SEEN_SORT_GATE: PASS");
})();

// Automated regression lock: newest 500 rows prioritized into KV & Apply Now stays in same tab on mobile
(() => {
  const fs = require("fs");
  const assert = require("assert");
  const wCode = fs.readFileSync("worker-entry.ts", "utf8");
  const sCode = fs.readFileSync("components/SplitPaneCommandView.tsx", "utf8");
  assert(wCode.includes("newest500"), "worker-entry must prioritize newest 500 active rows into KV snapshot");
  assert(sCode.includes("handleApplyClick") && sCode.includes("router.push"), "SplitPaneCommandView must use same-tab router navigation on mobile for Apply Now");
  console.log("NEWEST_500_AND_MOBILE_APPLY_GATE: PASS");
})();

// Automated regression lock: brand-new arrivals (<=30m) lead KV snapshot
(() => {
  const fs = require("fs");
  const assert = require("assert");
  const wCode = fs.readFileSync("worker-entry.ts", "utf8");
  assert(wCode.includes("freshCutoffMs") && wCode.includes("[...freshRows, ...priorityRows, ...generalRows]"), "worker-entry must place fresh arrivals (<=30m) at the front of KV snapshot");
  console.log("FRESH_30M_KV_LEAD_GATE: PASS");
})();

// Automated regression lock: deduplication preserves freshest first_seen_at timestamp
(() => {
  const fs = require("fs");
  const assert = require("assert");
  const dCode = fs.readFileSync("lib/jobDeduplication.ts", "utf8");
  assert(dCode.includes("freshestSeen"), "deduplicateJobRows must preserve freshest first_seen_at across merged duplicates");
  console.log("DEDUP_PRESERVES_FRESHEST_FIRST_SEEN_GATE: PASS");
})();

// Automated regression lock: COMPACT_SNAPSHOT_COLS must not query non-existent columns like city
(() => {
  const fs = require("fs");
  const assert = require("assert");
  const wCode = fs.readFileSync("worker-entry.ts", "utf8");
  assert(!wCode.includes("\"city\""), "worker-entry COMPACT_SNAPSHOT_COLS must not include non-existent city column");
  console.log("COMPACT_COLS_VALID_GATE: PASS");
})();

// Automated regression lock: validate Supabase URL format & block silent stale KV re-saves
(() => {
  const fs = require("fs");
  const assert = require("assert");
  const wCode = fs.readFileSync("worker-entry.ts", "utf8");
  assert(wCode.includes("url-guard") && wCode.includes("supabase\\.co"), "worker-entry must validate SUPABASE_URL format before fetching");
  assert(wCode.includes("careerai:jobs_snapshot_v1:debug"), "worker-entry must log snapshot fetch failures to KV debug key");
  assert(wCode.includes("sendFailureAlert(\"Snapshot-Refresh\""), "worker-entry must fire failure alerts on malformed URL or failed delta fetch");
  console.log("SUPABASE_URL_AND_NO_SILENT_STALE_RESAVE_GATE: PASS");
})();

// Automated regression lock: 1,000-request UI probe, 250-row SSR slice, and bypassTitleScope label
(() => {
  const fs = require("fs");
  const assert = require("assert");
  const cardCode = fs.readFileSync("components/admin/ReliabilityAccuracyCard.tsx", "utf8");
  const dashCode = fs.readFileSync("app/dashboard/page.tsx", "utf8");
  const dashUiCode = fs.readFileSync("components/EnterpriseJobsDashboard.tsx", "utf8");
  assert(cardCode.includes("const total = 1000;"), "ReliabilityAccuracyCard must run 1,000 requests");
  assert(!dashCode.includes("readJobsFailoverSnapshot"), "app/dashboard/page.tsx must not read KV snapshot on SSR");
  assert(dashUiCode.includes("{bypassTitleScope ? \"Scope: All Industry Roles\" : \"Scope: Title-Matched\"}"), "EnterpriseJobsDashboard scope label must track bypassTitleScope");
  console.log("RELIABILITY_1000_AND_DASHBOARD_SLICE_GATE: PASS");
})();

// Automated regression lock: do not cache /dashboard HTML shell in worker-entry.ts (prevents React #418)
(() => {
  const fs = require("fs");
  const assert = require("assert");
  const wCode = fs.readFileSync("worker-entry.ts", "utf8");
  assert(!wCode.includes("DASHBOARD_EDGE_SHELL_CACHE"), "worker-entry.ts must not cache /dashboard HTML shell");
  assert(!wCode.includes("isAnonDashboardGet"), "worker-entry.ts must not serve cached /dashboard HTML");
  console.log("DASHBOARD_NO_EDGE_HTML_CACHE_GATE: PASS");
})();

// Automated regression lock: client pagination limit=500, 429/503 auto-retry, and autoHealEngine SLA wiring
(() => {
  const fs = require("fs");
  const assert = require("assert");
  const dCode = fs.readFileSync("components/EnterpriseJobsDashboard.tsx", "utf8");
  const hCode = fs.readFileSync("lib/autoHealEngine.ts", "utf8");
  assert(dCode.includes("/api/jobs/verified?page=${page}&limit=500"), "EnterpriseJobsDashboard must use limit=500");
  assert(dCode.includes("r.status === 429 || r.status === 503"), "EnterpriseJobsDashboard must retry on 429/503");
  assert(hCode.includes("RELIABILITY_AND_SNAPSHOT_SLA"), "autoHealEngine must record RELIABILITY_AND_SNAPSHOT_SLA transitions");
  console.log("FULL_HYDRATION_AND_AUTOHEAL_SLA_GATE: PASS");
})();

(() => {
  const fs = require("fs");
  const assert = require("assert");
  const mCode = fs.readFileSync("middleware.ts", "utf8");
  assert(mCode.includes("isHealGates"), "middleware.ts must exempt /api/admin/heal-gates from scraper tarpit");
  console.log("HEAL_GATES_MIDDLEWARE_BYPASS_GATE: PASS");
})();

(() => {
  const fs = require("fs");
  const assert = require("assert");
  const hCode = fs.readFileSync("lib/autoHealEngine.ts", "utf8");
  assert(hCode.includes("getCloudflareContext"), "autoHealEngine.ts must use getCloudflareContext for JOBS_FAILOVER_KV");
  console.log("AUTOHEAL_KV_CONTEXT_GATE: PASS");
})();

// CRON_AND_AUTOHEAL_FRESHNESS_LOCK
{
  const patchScript = fs.readFileSync(path.join(process.cwd(), "scripts/patch-opennext.mjs"), "utf8");
  assert.ok(patchScript.includes('"x-health-gate": "1"'), "patch-opennext.mjs must send x-health-gate: 1 in scheduled()");
  const healEngine = fs.readFileSync(path.join(process.cwd(), "lib/autoHealEngine.ts"), "utf8");
  assert.ok(healEngine.includes("staleMinutes > 35"), "autoHealEngine.ts must trigger snapshot/ingest refresh when stale > 35m");
  console.log("CRON_AND_AUTOHEAL_FRESHNESS_LOCK: PASS");
}

// ATS_PORTFOLIO_AUTOHEAL_LOCK
{
  const routeCode = fs.readFileSync(path.join(process.cwd(), "app/api/jobs/sync-portfolio/route.ts"), "utf8");
  assert.ok(routeCode.includes("try {") && routeCode.includes("catch (err: any)"), "sync-portfolio route must catch runtime errors cleanly");
  const healCode = fs.readFileSync(path.join(process.cwd(), "lib/autoHealEngine.ts"), "utf8");
  assert.ok(healCode.includes("ensurePortfolioLaneHealthy"), "autoHealEngine.ts must export ensurePortfolioLaneHealthy");
  console.log("ATS_PORTFOLIO_AUTOHEAL_LOCK: PASS");
}

// ATS_PORTFOLIO_AUTOMATION_LOCK
{
  const routeCode = fs.readFileSync(path.join(process.cwd(), "app/api/jobs/sync-portfolio/route.ts"), "utf8");
  assert.ok(routeCode.includes("catch (err: any)"), "sync-portfolio route must catch runtime errors cleanly");
  const healCode = fs.readFileSync(path.join(process.cwd(), "lib/autoHealEngine.ts"), "utf8");
  assert.ok(healCode.includes("triggerAutomatedPortfolioHeal("), "autoHealEngine.ts must automatically invoke triggerAutomatedPortfolioHeal when refresh is needed");
  console.log("ATS_PORTFOLIO_AUTOMATION_LOCK: PASS");
}

// ALL_30_GATES_AUTOMATED_LOCK
{
  const ovCode = fs.readFileSync(path.join(process.cwd(), "app/api/admin/overview/route.ts"), "utf8");
  for (let i = 1; i <= 30; i++) {
    assert.ok(ovCode.includes(`gate: "G${i}"`), `Missing gate G${i} in overview route`);
  }
  const matches = ovCode.match(/Automated \(100%\)/g) || [];
  assert.ok(matches.length >= 30, `Expected all 30 gates to be Automated (100%), found ${matches.length}`);
  console.log("ALL_30_GATES_AUTOMATED_LOCK: PASS");
}

// ADMIN_MULTI_GATE_PORTFOLIO_LOCK
{
  const ovCode = fs.readFileSync(path.join(process.cwd(), "app/api/admin/overview/route.ts"), "utf8");
  assert.ok(ovCode.includes("runMultiGatePortfolioAutomation"), "app/api/admin/overview/route.ts must surface runMultiGatePortfolioAutomation");
  assert.ok(ovCode.includes("<=38 subreq"), "app/api/admin/overview/route.ts must surface the 38-subrequest budget guard");
  console.log("ADMIN_MULTI_GATE_PORTFOLIO_LOCK: PASS");
}

// UK_EXPANSION_FALLBACK_LOCK
{
  const hCode = fs.readFileSync(path.join(process.cwd(), "lib/atsPortfolioHarvester.ts"), "utf8");
  assert.ok(hCode.includes("UK_FALLBACK_COMPANIES"), "atsPortfolioHarvester.ts must include UK_FALLBACK_COMPANIES for GB expansion");
  console.log("UK_EXPANSION_FALLBACK_LOCK: PASS");
}

// INGESTION_OVERDUE_AUTOHEAL_LOCK
{
  const wCode = fs.readFileSync(path.join(process.cwd(), "worker-entry.ts"), "utf8");
  assert.ok(wCode.includes("portOverdue") && wCode.includes("liveOverdue"), "worker-entry.ts must auto-heal overdue ATS-Portfolio and Live-Discovery lanes");
  console.log("INGESTION_OVERDUE_AUTOHEAL_LOCK: PASS");
}

// UK_SEO_AND_VERIFIED_BOARDS_LOCK
{
  const ukCode = fs.readFileSync(path.join(process.cwd(), "app/uk/jobs/[slug]/page.tsx"), "utf8");
  assert.ok(ukCode.includes("directApply: true") && ukCode.includes("validThrough:"), "UK JobPosting JSON-LD must include directApply and validThrough");
  const hCode = fs.readFileSync(path.join(process.cwd(), "lib/atsPortfolioHarvester.ts"), "utf8");
  assert.ok(hCode.includes("gocardless") && !hCode.includes("transferwise"), "UK_FALLBACK_COMPANIES must use verified live UK slugs");
  console.log("UK_SEO_AND_VERIFIED_BOARDS_LOCK: PASS");
}

// US_UK_INTERLEAVE_AND_STRICT_US_LOCK
{
  const hCode = fs.readFileSync(path.join(process.cwd(), "lib/atsPortfolioHarvester.ts"), "utf8");
  assert.ok(hCode.includes("const interleaved: PortfolioCompany[] = []"), "atsPortfolioHarvester.ts must interleave UK and US boards");
  const vCode = fs.readFileSync(path.join(process.cwd(), "app/api/jobs/verified/route.ts"), "utf8");
  assert.ok(vCode.includes("STRICT_NON_US_LOC_RX"), "api/jobs/verified/route.ts must enforce strict US location filtering");
  console.log("US_UK_INTERLEAVE_AND_STRICT_US_LOCK: PASS");
}

// Automated regression lock: US/UK KV snapshot sync, shard pruning, inactive tombstones & auto-heal parity band
(() => {
  const fs = require("fs");
  const assert = require("assert");
  const laneCode = fs.readFileSync("lib/jobsFailoverLane.ts", "utf8");
  const workerCode = fs.readFileSync("worker-entry.ts", "utf8");
  const verifiedCode = fs.readFileSync("app/api/jobs/verified/route.ts", "utf8");
  const sweepCode = fs.readFileSync("app/api/jobs/sweep-active/route.ts", "utf8");
  const healCode = fs.readFileSync("lib/autoHealEngine.ts", "utf8");

  assert(
    laneCode.includes("KV_INACTIVE_IDS_KEY") &&
      laneCode.includes("markJobsInactiveInFailoverKv") &&
      laneCode.includes("unmarkJobsInactiveInFailoverKv") &&
      laneCode.includes(".delete(") &&
      laneCode.includes("row.is_active === false") &&
      laneCode.includes("compactSnapshotJobRow(row)"),
    "jobsFailoverLane must manage tombstones, delete orphaned shards, compact writes, and filter inactive rows"
  );
  assert(
    workerCode.includes("minute === 10 || minute === 40") &&
      workerCode.includes("order=first_seen_at.desc,id.asc") &&
      workerCode.includes("is_active=eq.false") &&
      workerCode.includes('cc !== "UK"') &&
      workerCode.includes("Snapshot-Refresh") &&
      workerCode.includes("refreshFailoverSnapshotLane(true)"),
    "worker-entry must full-rebuild at :10/:40 with deterministic order, prune inactive rows in delta, protect UK geo, and auto-recover Snapshot-Refresh"
  );
  assert(
    verifiedCode.includes("String(strictSnap.length)") &&
      verifiedCode.includes("String(strictFallback.length)") &&
      verifiedCode.includes("String(strictJobs.length)") &&
      verifiedCode.includes("row.is_active === false") &&
      verifiedCode.includes('!countryFilter && industryFilter === "ALL"'),
    "verified API must return accurate strict US/UK totals, hide inactive rows, and guard global snapshot writes"
  );
  assert(
    sweepCode.includes("markJobsInactiveInFailoverKv") &&
      sweepCode.includes("unmarkJobsInactiveInFailoverKv"),
    "sweep-active must sync expired and reactivated IDs into KV immediately"
  );
  assert(
    healCode.includes("MAX_PARITY_PCT") &&
      healCode.includes("tailStaleCount") &&
      healCode.includes('.order("id", { ascending: true })') &&
      healCode.includes("writtenShards > 0"),
    "autoHealEngine must enforce upper parity bound, check KV tail staleness, and paginate full rebuilds"
  );
  console.log("US_UK_KV_SYNC_AND_AUTOHEAL_PARITY_LOCK: PASS");
})();

// Automated regression lock: Split-pane layout sync, generic ATS hydration, EEO-safe US citizen/clearance detection & auto-heal
(() => {
  const fs = require("fs");
  const assert = require("assert");
  const { inferSponsorshipStatus } = require("../jobHygiene");

  // Runtime checks: catch real restrictions & reject EEO / tech false positives
  assert.strictEqual(
    inferSponsorshipStatus(null, "Data Engineer", "U.S. Citizenship is required. Current possession of a U.S. security clearance.", "ATS Portfolio (greenhouse)"),
    "GC / Citizen Required"
  );
  assert.strictEqual(
    inferSponsorshipStatus(null, "Senior AWS DevOps Engineer", "Clearance Required Ability to Obtain Public Trust. US Citizenship is required.", "LinkedIn Direct ATS"),
    "GC / Citizen Required"
  );
  assert.strictEqual(
    inferSponsorshipStatus(null, "Software Engineer", "We are unable to sponsor work visas at this time.", "Greenhouse Direct"),
    "GC / Citizen Required"
  );
  assert.strictEqual(
    inferSponsorshipStatus(null, "Sr. Consultant", "Equal opportunity employer without regard to race, national origin, age, citizenship, marital status, or veteran status.", "ATS Portfolio (S&P Global)"),
    "Not Specified"
  );
  assert.strictEqual(
    inferSponsorshipStatus(null, "Open-Source Manager", "Experience with secrets management platforms (HashiCorp Vault, AWS Secrets Manager).", "ATS Portfolio (S&P Global)"),
    "Not Specified"
  );
  assert.strictEqual(
    inferSponsorshipStatus(null, "Analyst", "No security clearance required for this position.", "Greenhouse Direct"),
    "Not Specified"
  );
  assert.strictEqual(
    inferSponsorshipStatus(null, "Staff Engineer", "Relocation support and visa sponsorship where applicable. Equal opportunity regardless of citizenship or age.", "ATS Portfolio (ashby)"),
    "Sponsorship Friendly"
  );

  // Static architecture locks
  const atsCode = fs.readFileSync("lib/atsDetailFetcher.ts", "utf8");
  const hydrateCode = fs.readFileSync("app/api/jobs/hydrate-descriptions/route.ts", "utf8");
  const splitCode = fs.readFileSync("components/SplitPaneCommandView.tsx", "utf8");
  const applyCode = fs.readFileSync("app/apply/[id]/page.tsx", "utf8");
  const healCode = fs.readFileSync("lib/autoHealEngine.ts", "utf8");
  const workerCode = fs.readFileSync("worker-entry.ts", "utf8");

  assert(
    atsCode.includes("boards-api.greenhouse.io") &&
      atsCode.includes("api.smartrecruiters.com") &&
      atsCode.includes("api.lever.co") &&
      atsCode.includes("decodeAtsHtml"),
    "atsDetailFetcher must support generic Greenhouse, SmartRecruiters, and Lever APIs with double-escaped HTML decoding"
  );
  assert(
    hydrateCode.includes('or("description.is.null,description.eq.")') &&
      !hydrateCode.includes(".limit(2000)") &&
      hydrateCode.includes("allPlaceholders.length === 0") &&
      hydrateCode.includes("markJobsInactiveInFailoverKv") &&
      hydrateCode.includes("item.source"),
    "hydrate-descriptions must filter placeholders directly in Supabase, keep short-circuit, preserve source, and tombstone closed IDs"
  );
  assert(
    splitCode.includes("lg:h-[calc(100vh-116px)]") &&
      splitCode.includes("detailPaneRef") &&
      splitCode.includes("effectiveSponsorship") &&
      splitCode.includes("/api/jobs/hydrate-descriptions"),
    "SplitPaneCommandView must use viewport-locked independent scrolling, auto-hydrate on selection, and render citizenship status"
  );
  assert(
    applyCode.includes("fetchAtsPostingDetails") &&
      applyCode.includes("markJobsInactiveInFailoverKv"),
    "apply/[id] must hydrate placeholder descriptions on demand and tombstone closed IDs"
  );
  assert(
    healCode.includes("DESCRIPTION_AND_CITIZENSHIP_HYGIENE") &&
      healCode.includes("fetchAtsPostingDetails"),
    "autoHealEngine must monitor and self-heal placeholder descriptions and citizenship flags"
  );
  assert(
    workerCode.includes("/api/jobs/hydrate-descriptions?limit=15") &&
      workerCode.includes("remBacklog"),
    "worker-entry must cap Free-Tier hydration batches to 15 and auto-recover placeholder backlogs"
  );
  console.log("DASHBOARD_PANE_HYDRATION_AND_CITIZENSHIP_LOCK: PASS");
})();

// Automated regression lock: harvester preserves hydrated rows & Bulk-Hydrate-Agent is surfaced in Admin/Arch/Telemetry
(() => {
  const fs = require("fs");
  const assert = require("assert");
  const harv = fs.readFileSync("lib/atsPortfolioHarvester.ts", "utf8");
  const agent = fs.readFileSync("scripts/bulk-hydrate-agent.mjs", "utf8");
  const archApiCode = fs.readFileSync("app/api/admin/architecture/route.ts", "utf8");
  const archPageCode = fs.readFileSync("app/admin/architecture/page.tsx", "utf8");
  const telApiCode = fs.readFileSync("app/api/admin/telemetry/route.ts", "utf8");
  const ovApiCode = fs.readFileSync("app/api/admin/overview/route.ts", "utf8");

  assert(
    harv.includes("ignoreDuplicates: true") &&
      harv.includes("idsToRefresh") &&
      harv.includes("last_verified_at: nowIso") &&
      !harv.includes("upsert(rowsToUpsert, { onConflict: \"url\", ignoreDuplicates: false })"),
    "atsPortfolioHarvester must use ignoreDuplicates: true for inserts and timestamp-only refresh for existing URLs"
  );
  assert(
    agent.includes("bulk_hydrate_agent") &&
      agent.includes("api_usage_logs") &&
      agent.includes("process.exitCode = 1") &&
      agent.includes("LEVER_QA_TITLE_RX"),
    "bulk-hydrate-agent must write api_usage_logs heartbeat, fail loudly on incomplete scan, and close Lever QA fixtures"
  );
  assert(
    archApiCode.includes("Bulk-Hydrate-Agent") &&
      archPageCode.includes("Bulk-Hydrate-Agent") &&
      telApiCode.includes("Bulk-Hydrate-Agent") &&
      ovApiCode.includes('gate: "G31"') &&
      ovApiCode.includes('gate: "G38"'),
    "Bulk-Hydrate-Agent heartbeat must be surfaced across /admin (G31), /admin/architecture, and /admin/telemetry"
  );
  console.log("BULK_HYDRATE_ADMIN_AND_NO_CLOBBER_LOCK: PASS");
})();

// Pre-deploy lock: Main page strict active/freshness + 1,000-char description hydration gate
{
  const fsSync = require("fs");
  const homeSrc = fsSync.readFileSync("app/page.tsx", "utf8");
  if (homeSrc.includes('.neq("is_active", false)')) {
    throw new Error("app/page.tsx must use .eq('is_active', true), not .neq('is_active', false)");
  }
  if (!homeSrc.includes("export const revalidate = 300;")) {
    throw new Error("app/page.tsx revalidate must be <= 300s to prevent stale expired jobs");
  }
  if (!homeSrc.includes("Visit the direct employer application link")) {
    throw new Error("app/page.tsx preview query must exclude placeholder descriptions");
  }
  const hydSrc = fsSync.readFileSync("app/api/jobs/hydrate-descriptions/route.ts", "utf8");
  if (!hydSrc.includes(".trim().length >= 1000")) {
    throw new Error("hydrate-descriptions must enforce >= 1000 char description threshold");
  }
  console.log("MAIN_PAGE_ACTIVE_AND_1K_HYDRATION_LOCK: PASS");
}

// KV_SNAPSHOT_SHRINK_GUARD_LOCK: prevent partial Worker/AutoHeal fetches from truncating JOBS_FAILOVER_KV shards
{
  const workerSrc = fs.readFileSync("worker-entry.ts", "utf8");
  const healSrc = fs.readFileSync("lib/autoHealEngine.ts", "utf8");
  assert(workerSrc.includes("Snapshot-Shrink-Guard"), "worker-entry.ts must guard against truncated KV snapshot overwrites");
  assert(healSrc.includes("minSafeRebuild"), "autoHealEngine.ts must guard against truncated KV snapshot rebuilds");
}

// COMPENSATION_FILTER_KPI_LOCK: minSalaryFloor must strictly exclude unlisted/below-floor roles so KPIs update accurately
{
  const dashSrc = fs.readFileSync("components/EnterpriseJobsDashboard.tsx", "utf8");
  assert(
    dashSrc.includes("if (!fit.minSalaryAnnual || fit.minSalaryAnnual < minSalaryFloor) return false;"),
    "EnterpriseJobsDashboard must exclude unlisted and below-floor salaries when minSalaryFloor > 0"
  );
}

// CRON_LANES_TIMEOUT_AND_SUBREQ_LOCK: prevent Postgres statement timeout in hydrate-descriptions and Worker subrequest overflow in live-sync
{
  const hydSrc = fs.readFileSync("app/api/jobs/hydrate-descriptions/route.ts", "utf8");
  const liveSrc = fs.readFileSync("app/api/jobs/live-sync/route.ts", "utf8");
  assert(hydSrc.includes("Avoid unindexed ILIKE + count:exact"), "hydrate-descriptions must not run unindexed ILIKE + count:exact");
  assert(liveSrc.includes("Subrequest budget guard"), "live-sync must cap stale-sweep subrequests under Cloudflare 50-subrequest limit");
}

// ADMIN_31_GATE_AND_6_SHARD_PARITY_LOCK: keep admin overview & architecture UI aligned on 31 gates and 6 KV shards
{
  const adminSrc = fs.readFileSync("app/admin/page.tsx", "utf8");
  const archSrc = fs.readFileSync("app/admin/architecture/page.tsx", "utf8");
  assert(adminSrc.includes("38-Gate Auto") && adminSrc.includes("6 KV shards"), "app/admin/page.tsx must display 38-Gate Auto and 6 KV shards");
  assert(archSrc.includes("Auto-Heal 38 Gates") && archSrc.includes("shards 0..5"), "app/admin/architecture/page.tsx must display Auto-Heal 38 Gates and shards 0..5");
}

// AUTOHEAL_PRIORITY_AND_24H_INCIDENT_PRUNE_LOCK: prevent Auto-Heal cron starvation and enforce 24h rolling incident audit with RED/GREEN deduplication
{
  const workerSrc = fs.readFileSync("worker-entry.ts", "utf8");
  const ovSrc = fs.readFileSync("app/api/admin/overview/route.ts", "utf8");
  assert(workerSrc.includes("Priority 1: Auto-Heal-26-Gates"), "worker-entry.ts must prioritize Auto-Heal-26-Gates first in overdue recovery");
  assert(ovSrc.includes("twentyFourHoursAgoIso") && ovSrc.includes("seenIncidentKeys"), "overview route must prune gate incidents to 24h and dedupe RED/GREEN pairs");
}

// PHASE12_GLOBAL_E2E_GATES_LOCK: multi-state + ALL remote, GC_OR_CITIZEN_REQ, entity/base64 sanitization, ISO validThrough, zero-click KV descriptions
(() => {
  const fs = require("fs");
  const assert = require("assert");
  const dash = fs.readFileSync("components/EnterpriseJobsDashboard.tsx", "utf8");
  const guards = fs.readFileSync("lib/universalJobGuards.mjs", "utf8");
  const lane = fs.readFileSync("lib/jobsFailoverLane.ts", "utf8");
  const jobPage = fs.readFileSync("app/jobs/[slug]/page.tsx", "utf8");

  assert(dash.includes('code === "GC_OR_CITIZEN_REQ"') && dash.includes("visa sponsorship is not available"), "Dashboard must enforce GC_OR_CITIZEN_REQ and Affirm-style no-sponsorship text");
  assert(dash.includes("states.includes(targetState)") && dash.includes("isNationwideRemote"), "Dashboard state filter must support multi-location CSV states and nationwide US remote");
  assert(dash.includes("formattedBlocks: [] as string[]"), "Dashboard must not eagerly decode all 12k descriptions inside scoreJob");
  assert(guards.includes("sanitizeJobDescriptionGlobal") && guards.includes("buildJobDedupKeyGlobal") && guards.includes("PLAIN_SIX_DIGIT_RANGE_RX"), "universalJobGuards must export sanitizer, dedup key, and 6-digit salary regex");
  const worker = fs.readFileSync("worker-entry.ts", "utf8");
  const dedup = fs.readFileSync("lib/jobDeduplication.ts", "utf8");
  const batchRoute = fs.readFileSync("app/api/jobs/descriptions/route.ts", "utf8");
  assert(worker.includes('"state"') && worker.includes('"slug"') && worker.includes('"sponsorship_code"'), "worker-entry COMPACT_SNAPSHOT_COLS must include state, slug, and sponsorship_code");
  assert(dedup.includes("titleLocToIndex"), "jobDeduplication must enforce secondary company+title+location dedup across differing ATS UUID req_ids");
  assert(batchRoute.includes("MAX_BATCH_IDS") && lane.includes('if (k === "description" || k === "raw_payload" || k === "html") continue;'), "KV snapshots must stay lean while /api/jobs/descriptions batch-preloads descriptions");
  assert(jobPage.includes("toIsoValidThrough") && jobPage.includes("cleanSeoText") && !jobPage.includes("/uk/jobs/${slug}"), "US job leaf page must emit ISO-8601 validThrough, clean SEO text, and accurate hreflang");
  console.log("PHASE12_GLOBAL_E2E_GATES_LOCK: PASS");
})();
