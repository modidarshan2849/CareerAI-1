# CareerAI Data Hygiene, Gates & Agent Runbook

## Completed Fixes (2026-12-29)
- Purged stale `-v2` twins: `gh-airbnb-7107054-v2`, `gh-airbnb-7705262-v2`, `gh-oscar-8233895-v2` (kept 9 active Block/Lyft `-v2` rows).
- Deactivated aggregator/closed rows: `gjobs-4d05ec0c6ff2` (JobzMall), `gjobs-4f3aa3a9e0e3` (NVIDIA `JR2020545` / Match Moth).
- Backfilled `req_id`: `gjobs-756d5dac2dd8` -> `JR-0111299`.
- Patched Block salary: `gh-block-5424561008-v2` -> `$163,600 - $245,400`.
- Applied 43 `global-gate-enforcer.mjs` patches (`ok: 43, fail: 0`); follow-up dry run at `0` patches across `12,227` active rows.

## Gate Rules to Enforce
1. Block `jobzmall`, `match moth`, and `matchmoth` in ingest + enforcer guards.
2. Detect closed phrases (`no longer accepting applications`, `position is closed`, `no longer available`).
3. Flag truncated HTML/entities (`<p style=&q`, trailing `<[^>]*$`) for re-hydration instead of silent pass.
4. Never deactivate Workday/ATS rows on HTTP `429`/`403` or CF challenges.
5. Keep UK and US leaf routes at parity: `Expired Job` banner/label + `similarJobs` capped at 5.

## Agent & Verification Loop
1. Finish `.overnight-10-report.json` scan and drain `truncatedDesc` IDs in small per-host batches.
2. Run `node scripts/global-gate-enforcer.mjs --apply && node scripts/global-gate-enforcer.mjs`.
3. Run `npm run verify:gates && npm run agents:check`.
4. Deploy Worker (`npm run cf:deploy:safe`) and confirm `Snapshot-Refresh` evicts deactivated IDs from KV.
