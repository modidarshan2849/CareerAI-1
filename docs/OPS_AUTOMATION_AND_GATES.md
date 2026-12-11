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
