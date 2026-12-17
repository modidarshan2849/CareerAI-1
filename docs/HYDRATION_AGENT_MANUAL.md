# CareerAI Bulk ATS Hydration & Citizenship Agent — Manual

A standalone, zero-dependency Node script (`scripts/bulk-hydrate-agent.mjs`) that drains placeholder job descriptions, extracts missing salaries, flags US Citizen / Security Clearance / No-Sponsorship roles (ignoring EEO boilerplate), closes confirmed 404/410 postings, and triggers `/api/admin/heal-gates` when rows change—all at **$0** without touching Cloudflare Workers CPU or subrequest limits.

## What It Does
1. Finds active `verified_jobs` rows with empty or placeholder descriptions (`"Visit the direct employer..."` or `"opportunity with..."`).
2. Groups **Greenhouse** rows by company board and fetches `/v1/boards/{board}/jobs?content=true` **once per board** to avoid HTTP `429` throttling.
3. Individually re-checks any missing-from-bulk Greenhouse row and closes **only** confirmed `404`/`410` postings (never closes on `429` or timeout).
4. Hydrates **SmartRecruiters**, **Lever** (US & EU), and **Amazon Jobs** rows via their public JSON endpoints.
5. Extracts salary ranges (`pay_input_ranges` / `salaryRange` / text fallback) and applies EEO-safe `GC / Citizen Required` classification.
6. Calls `POST /api/admin/heal-gates` **only** when `hydrated + closed + reclassified > 0`.

## Manual Commands (Local Mac)
Ensure `node` is on `PATH` when opening a fresh shell:
```bash
export PATH="/usr/local/opt/libpq/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin"
cd /Users/home/Downloads/careerai-1
```

| Action | Command |
| --- | --- |
| **Inspect remaining placeholders (read-only)** | `node scripts/bulk-hydrate-agent.mjs --status` |
| **Preview changes (no DB writes)** | `npm run agent:hydrate:dry` |
| **Run full live pass now** | `npm run agent:hydrate` |
| **Run + re-scan all `'Not Specified'` rows** | `node scripts/bulk-hydrate-agent.mjs --reclassify` |
| **Skip triggering `heal-gates`** | `node scripts/bulk-hydrate-agent.mjs --no-heal` |

## Automatic Schedule (Every 4 Hours, $0)
Configured in `.github/workflows/bulk-hydrate-agent.yml` (`cron: "15 */4 * * *"`).

### One-Time Setup on GitHub
1. Open **GitHub repo -> Settings -> Secrets and variables -> Actions -> New repository secret**.
2. Add two secrets (values copied from `.env.local`):
   - `SUPABASE_URL` (your `https://<ref>.supabase.co` URL)
   - `SUPABASE_SERVICE_ROLE_KEY` (your service-role key)
3. Open **Actions** -> **CareerAI Bulk ATS Hydration Agent** -> click **Run workflow** once to test (leave `dry_run` checked for the first run).

### Pause or Change Frequency
- **Pause:** GitHub **Actions** -> **CareerAI Bulk ATS Hydration Agent** -> `...` menu -> **Disable workflow**.
- **Change cadence:** Edit `cron: "15 */4 * * *"` in `.github/workflows/bulk-hydrate-agent.yml` (e.g., `"15 */6 * * *"` for every 6 hours).

## Reading Output & Troubleshooting
- `hydrated=0 closed=0`: Queue is clean; `heal=skipped` is expected so no Worker/KV quota is spent.
- `skipped=N` with `UNSUPPORTED`: Custom ATS portals outside Greenhouse, SmartRecruiters, Lever, or Amazon.
- `heal=HTTP 200` but stale KV count unchanged: `autoHealEngine.ts` uses a 15-minute rebuild cooldown; the Worker `:10` / `:40` cron rebuild syncs it automatically.
- `FATAL: Missing SUPABASE_URL...`: Check your two GitHub Action secrets or `.env.local`.
