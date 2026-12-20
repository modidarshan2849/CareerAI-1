# CareerAI Multi-Agent Manager Review (38 Gates) — 2026-12-20

**Status:** ATTENTION REQUIRED (3 P0 issues)  
**Target:** `https://careerai.careerai-intel.workers.dev`  
**Typecheck (`tsc --noEmit`):** PASS | **Logic & Gate Suite (`test:logic`):** PASS

---

## 1. Agent Fleet Quorum
| Agent | Gates | Status | P0 | P1 | P2 |
|---|---|---|---:|---:|---:|
| `sre-edge-agent` | G1-G21 | **FAIL** | 3 | 0 | 0 |
| `data-hygiene-agent` | G22-G28 | **PASS** | 0 | 0 | 0 |
| `seo-growth-agent` | G32, G33, G34, G35, G36, G37 | **PASS** | 0 | 0 | 2 |
| `ui-mobile-agent` | G29-G31 | **PASS** | 0 | 0 | 0 |
| `employer-growth-agent` | G38 | **PASS** | 0 | 0 | 2 |

## 2. Live Production Probes (`sre-edge-agent`)
| Check | Endpoint | HTTP | Latency | Catalog Total | Masked Failure |
|---|---|---:|---:|---:|---|
| Verified Jobs Catalog | `/api/jobs/verified?page=0&limit=25` | 200 | 1466ms | 12704 | No |
| Hydrate-Descriptions (POST) | `/api/jobs/hydrate-descriptions?limit=5` | 200 | 1497ms | — | No |
| ATS-Portfolio (GET) | `/api/jobs/sync-portfolio` | 200 | 8973ms | — | No |
| Admin Telemetry | `/api/admin/telemetry` | 401 | 247ms | — | No |
| Admin Overview | `/api/admin/overview` | 401 | 145ms | — | No |
| Admin Architecture | `/api/admin/architecture` | 200 | 1151ms | — | YES |

## 3. Catalog, SEO & Employer Growth Scorecards
* **Catalog Quality (`G22–G28`):** US `>=1k chars`: **100%** | US Salary: **84%** | UK `>=1k chars`: **100%** | UK Salary: **84%**
* **SEO & Indexing (`G32–G37`):** Sitemap: **1074** URLs | Indexable: **15/15** | JSON-LD: **8/8** | AI Files: **4/4**
* **Employer Growth (`G38`):** Portfolio: **177** | Verified New US: **2** | Verified New UK: **2**

## 4. Findings
### P0 Blockers (3)
- **[SRE] Admin Telemetry** (`/api/admin/telemetry`): HTTP 401 — agent auth rejected.
- **[SRE] Admin Overview** (`/api/admin/overview`): HTTP 401 — agent auth rejected.
- **[SRE] Admin Architecture** (`/api/admin/architecture`): HTTP 200 (1151ms) — `{"ok":true,"kvBound":true,"config":{"planTier":"free","supabaseReadMode":"lane-x","dailyKvPutLimit":1000,"dailyKvPutSoftCap":850,"snapshotIntervalMin":15,"autoH`

### P1 Warnings (0)
- None detected.

### P2 Growth & Expansion Proposals (4)
- **[G37] US Hub Expansion Candidates (1)**: `/companies/cloudflare` (99 in sample)
- **[G37] UK Hub Expansion Candidates (5)**: `/companies/axle-energy` (12 in sample), `/companies/harvey` (9 in sample), `/companies/reddit` (9 in sample), `/companies/monzo` (6 in sample), `/companies/radiant-system` (5 in sample)
- **[G38] Verified US Employer Candidates (2)**: Notion (`ashby:notion`, 172 roles), Snowflake (`ashby:snowflake`, 404 roles)
- **[G38] Verified UK Employer Candidates (2)**: Wise (`greenhouse:wise`, 17 roles), Octopus Energy (`lever:octoenergy`, 165 roles)

## 5. Daily Product & Engineering Suggestions (`gemini-3.5-flash-lite`)
As Principal Staff Engineer & Product Reviewer for CareerAI, here is my review of the 38-gate audit (specifically noting the `sre-edge-agent=FAIL` fleet signal, the 84% US salary coverage, and the 1,074 sitemap size against 12,704 catalog items).

### 1. Top 3 Engineering & Reliability Improvements
1. **Resolve `sre-edge-agent` Failure & Pool Clamp Parity:**
   * **Action:** Inspect and patch worker timeouts and connection pooling in `worker-entry.ts` and database helper files under `lib/`. Given recent commit `6c0add6` (clamping placeholder fetch pool to prevent PG timeouts), ensure edge route handlers and background workers share strict concurrency limits to flip the `sre-edge-agent` back to PASS.
2. **Optimize Database Queries for 16% Missing US Salaries:**
   * **Action:** Update data aggregation queries in `lib/` (or wherever salary data is processed) to backfill or cleanly handle the 16% missing US salary records (Catalog status: US salary=84%), preventing runtime `null` reference exceptions in salary-band components under `components/`.
3. **Audit Google Fonts Runtime CSS Loading:**
   * **Action:** Review the recent fix (`efd1315`) in `app/layout.tsx` or global CSS files to ensure the runtime CSS font loading fallback does not cause Cumulative Layout Shift (CLS) or hydration mismatches on initial mobile/desktop render.

---

### 2. Top 2 Product/UX & SEO Growth Improvements (US & UK)
1. **Bridge the Sitemap Indexing Gap (SEO Growth):**
   * **Action:** Investigate the discrepancy between the full catalog size (12,704 items) and the current sitemap count (1,074 items) via generation scripts in `scripts/`. Expand dynamic sitemap chunking to expose high-value US and UK long-tail job landing pages, driving organic search traffic.
2. **Enhance Employer Portfolio & Conversion UX:**
   * **Action:** With only 2 new US and 2 new UK employers added alongside a portfolio of 177, refine the employer onboarding and preview components in `components/` and `app/` to streamline conversion for companies utilizing the weekly G38 auto-onboarding workflow.
