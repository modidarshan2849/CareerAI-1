# CareerAI Automation, Auto-Heal & CI Release Gates

## 1. Cloudflare Free-Tier Subrequest & Quota Guardrails ($0/mo)
- **50-Subrequest Hard Cap per Worker Invocation:**
  - `app/api/jobs/live-sync/route.ts`: Uses targeted `.in("url", ...)` (chunk size 400) and company-scoped dedupe queries instead of full-table pagination, caps cron Serper fan-out to 3 tracks and LinkedIn to 1 query x 2 pages, caps cron candidate processing to 120 rows, and bounds inline `verifyJobLiveness` probes to 10 per invocation.
  - `lib/atsPortfolioHarvester.ts`: Pre-filters US/UK titles/locations before detail fetches and caps SmartRecruiters & Workday detail requests at **5 per board** (`GET /api/jobs/sync-portfolio` processes 7 boards per tick).
- **1,000 KV Writes/Day Cap:**
  - Consolidated KV state (`ops:architecture:config_v1`, `ops:architecture:kv_usage_v1`, `cron:lane:*`) with soft-cap throttling in `worker-entry.ts`.

## 2. Cross-Page Admin Telemetry & Cadence Synchronization
- **G10 Discovery Metric (`app/api/admin/overview/route.ts`):** Counts active rows in `verified_jobs` with `first_seen_at >= now() - 24h`, matching `/admin/telemetry`.
- **G26 Egress Hygiene:** Computes live month-to-date egress from `api_usage_logs` unless explicitly overridden; stale `SUPABASE_EGRESS_GB` overrides are prohibited.
- **Dynamic Task 1 SLA (`lib/opsTasksEngine.ts`):** Reads `atsPortfolioIntervalMin` and `liveDiscoveryIntervalMin` from `ops:architecture:config_v1` so Amber (`interval * 2 + 5`) and Red (`interval * 4`) windows adapt automatically when schedules change in `/admin/architecture`.
- **Same-Zone Cron Loopback Guard (`lib/autoHealEngine.ts`):** Handles `cron_*` invocations safely without failing `edgeHttpHealthy` on Worker same-zone subrequests.

## 3. Self-Healing Cron Recovery, Launch Gate & Safe Rollback Deploys
- **Cross-Lane Subrequest Auto-Recovery (`worker-entry.ts`):** `autoRecoverFailedIngestionLanes` inspects `cron:lane:ATS-Portfolio` and `cron:lane:Live-Discovery` on every 5-minute tick and immediately runs a recovery pass if either lane logged `ok: false` or `Too many subrequests`.
- **Portfolio & Launch/AdSense Readiness (`lib/opsTasksEngine.ts`):** Task 6 tracks active `company_ats_portfolio` boards, and Task 7 dynamically reflects `NEXT_PUBLIC_ADSENSE_CLIENT_ID`, `NEXT_PUBLIC_SITE_URL`, and `RESEND_API_KEY`.
- **Safe Rollback Deploys (`npm run cf:deploy:safe`):** Automatically tags the current commit (`predeploy-YYYYMMDD-HHMMSS`) before running TypeScript checks, all 13 CI release gates, OpenNext build, and Cloudflare deployment.

---

## Phase 12 — Global 12k Gate Hardening, Zero-Click Performance & SEO Indexing (2026-12-29)

### 1. Shared Global Guard Functions (`lib/universalJobGuards.mjs`)
- `isAggregatorOrNonJobGlobal`: Blocks editorial listicles and aggregator hosts (`builtin*`, `welcometothejungle.com`, `hiretechladies.com`, `ai-governance-jobs.com`, `meracareer.io`, etc.) while preserving direct `usajobs.gov` postings.
- `isExpiredByDateGlobal`: Parses ISO (`YYYY-MM-DD`) and US (`MM/DD/YYYY`) closing dates across `valid_through` and `last_date`.
- `resolveUsStatesGlobal`: Extracts single states, multi-state CSV (`CA,IL,NY,DC`), and `ALL` exclusively for true nationwide US remote postings.
- `isGarbageSalaryGlobal` + `PLAIN_SIX_DIGIT_RANGE_RX` + `PROSE_FROM_UP_TO_SAL_RX` + `MONTHLY_RANGE_SAL_RX` + `MONTHLY_TRAILING_SAL_RX`: Repairs comma-less 6-digit ranges, Amazon/AWS prose ranges, and monthly bands while stripping `$X B/M` revenue decoys and bare unit-less numbers.
- `isRestrictedWorkAuthGlobal`: Aligns `sponsorship_code = "GC_OR_CITIZEN_REQ"` across explicit citizenship/GC tags, `"visa sponsorship is not available"`, clearance, ITAR, and federal roles.
- `sanitizeJobDescriptionGlobal`: Decodes hex, decimal, and named HTML entities, strips raw tags, `base64` blobs, and zero-width chars, rejoins split salary bullets, and dedupes repeated lead paragraphs.
- `buildJobDedupKeyGlobal` + `normalizeCanonicalUrlGlobal` + `buildCleanSlugGlobal`: Removes exact-URL and `(country, company, title, location)` duplicates and matches `lib/jobSlug.ts` `buildJobSlug()` byte-for-byte.

### 2. Zero-Click Dashboard & Performance
- `worker-entry.ts` + `lib/jobsFailoverLane.ts` + `app/api/jobs/descriptions/route.ts`: `COMPACT_SNAPSHOT_COLS` syncs `state`, `slug`, and `sponsorship_code` into lean KV shards (preventing 45 MB Worker memory bloat), while `SplitPaneCommandView` silently preloads full sanitized descriptions in 30-job batches via indexed PK lookups so clicking any card renders instantly with zero spinner. `lib/jobDeduplication.ts` adds secondary `titleLocToIndex` deduplication across differing ATS UUID `req_id`s.
- `components/EnterpriseJobsDashboard.tsx`: Removed eager 12k `decodeAndFormatDescription()` from `scoreJob()`; upgraded `resolveJobCountryAndState()` for multi-state CSV + `ALL` remote filtering and strict US country filtering.

### 3. SEO & Indexing
- `app/jobs/[slug]/page.tsx` & `app/uk/jobs/[slug]/page.tsx`: Fixed cross-country `hreflang`, enforced ISO-8601 `validThrough` in `JobPosting` JSON-LD, normalized canonical URLs via `buildJobSlug(job)`, and sanitized entities/`base64` from metadata and schema.
- `scripts/submit-indexnow.mjs`: Submits sitemap URLs to Bing IndexNow using `public/42e0f7bdb56d8bbbab8ebba0ac70e83c.txt`.
- Remaining external blocker: Cut over `NEXT_PUBLIC_SITE_URL` from `*.workers.dev` to custom `.com` domain and submit `/sitemap.xml` in Google Search Console and Bing Webmaster Tools.

### 4. Automated Regression & Agent Enforcement
- Test Lock: `PHASE12_GLOBAL_E2E_GATES_LOCK` in `lib/__tests__/hygieneSalary.test.ts`.
- Live Agent Gates: `scripts/agents/data-hygiene-agent.mjs` monitors `G29` (duplicates), `G30` (unsanitized entities/base64), `G31` (garbage salaries), and `G31b` (US state completeness).
- Recurring Enforcer: Run `node scripts/global-gate-enforcer.mjs --apply` after bulk ingests or parser changes.
