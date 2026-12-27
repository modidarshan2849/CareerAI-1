# CareerAI Multi-Agent Manager Review (38 Gates) — 2026-12-27

**Status:** ATTENTION REQUIRED (2 P0 issues)  
**Target:** `https://careerai.careerai-intel.workers.dev`  
**Typecheck (`tsc --noEmit`):** PASS | **Logic & Gate Suite (`test:logic`):** PASS

---

## 1. Agent Fleet Quorum
| Agent | Gates | Status | P0 | P1 | P2 |
|---|---|---|---:|---:|---:|
| `sre-edge-agent` | G1-G21 | **FAIL** | 2 | 0 | 0 |
| `data-hygiene-agent` | G22-G28 | **WARN** | 0 | 1 | 0 |
| `seo-growth-agent` | G32, G33, G34, G35, G36, G37 | **PASS** | 0 | 0 | 0 |
| `ui-mobile-agent` | G29-G31 | **PASS** | 0 | 0 | 0 |
| `employer-growth-agent` | G38 | **PASS** | 0 | 0 | 2 |

## 2. Live Production Probes (`sre-edge-agent`)
| Check | Endpoint | HTTP | Latency | Catalog Total | Masked Failure |
|---|---|---:|---:|---:|---|
| Verified Jobs Catalog | `/api/jobs/verified?page=0&limit=25` | 200 | 1140ms | 9649 | No |
| Hydrate-Descriptions (POST) | `/api/jobs/hydrate-descriptions?limit=5` | 200 | 369ms | — | No |
| ATS-Portfolio (GET) | `/api/jobs/sync-portfolio` | 200 | 5397ms | — | No |
| Admin Telemetry | `/api/admin/telemetry` | 401 | 216ms | — | No |
| Admin Overview | `/api/admin/overview` | 401 | 152ms | — | No |
| Admin Architecture | `/api/admin/architecture` | 200 | 1045ms | — | No |

## 3. Catalog, SEO & Employer Growth Scorecards
* **Catalog Quality (`G22–G28`):** US `>=1k chars`: **0%** | US Salary: **90%** | UK `>=1k chars`: **0%** | UK Salary: **20%**
* **SEO & Indexing (`G32–G37`):** Sitemap: **1074** URLs | Indexable: **15/15** | JSON-LD: **8/8** | AI Files: **4/4**
* **Employer Growth (`G38`):** Portfolio: **179** | Verified New US: **2** | Verified New UK: **2**

## 4. Findings
### P0 Blockers (2)
- **[SRE] Admin Telemetry** (`/api/admin/telemetry`): HTTP 401 — agent auth rejected.
- **[SRE] Admin Overview** (`/api/admin/overview`): HTTP 401 — agent auth rejected.

### P1 Warnings (1)
- **[G25] US catalog completeness low**: 0% (target >= 80%).

### P2 Growth & Expansion Proposals (2)
- **[G38] Verified US Employer Candidates (2)**: Notion (`ashby:notion`, 174 roles), Snowflake (`ashby:snowflake`, 398 roles)
- **[G38] Verified UK Employer Candidates (2)**: Wise (`greenhouse:wise`, 18 roles), Octopus Energy (`lever:octoenergy`, 162 roles)

## 5. Daily Product & Engineering Suggestions (`gemini-3.5-flash-lite`)
### 1. Top 3 Concrete Engineering & Reliability Improvements

1. **Fix `sre-edge-agent` Failure via `worker-entry.ts` and Edge Runtime Checks**
   * **Path:** `worker-entry.ts`
   * **Action:** Investigate and resolve the failing edge audit in `worker-entry.ts`. Ensure all custom worker routes, middleware configurations, and Node.js-specific modules are isolated or polyfilled for the Vercel Edge Runtime to prevent cold-start crashes and timeout regressions.

2. **Mitigate Data Hygiene Warning & Fix 0% Long Description Slugs**
   * **Path:** `scripts/` and `lib/`
   * **Action:** Address the `data-hygiene-agent` warning by auditing ingestion pipelines in `scripts/`. Resolve the critical catalog defect where US and UK long descriptions are at `0%` (`longDesc=0%` out of 9,649 catalog items) while salary data is robust at `90%`. Implement a fallback generator or LLM enrichment script in `scripts/` to populate missing long descriptions.

3. **Prune Excessive CI/Audit Commit Noise**
   * **Path:** `scripts/` (CI workflows / audit scripts)
   * **Action:** Stop committing automated `public/audit-snapshot.json` updates directly to the mainline history on every run (as seen in the recent commit chain `87354a9`, `0e2283a`, `bdf181c`, etc.). Route these snapshots to ephemeral artifact storage or batch them to keep `git log` clean and prevent unnecessary CI build loops.

---

### 2. Top 2 High-Leverage Product/UX & SEO Growth Improvements

1. **Unlock Long-Tail SEO Traffic with Catalog Long Descriptions**
   * **Path:** `app/` and `lib/`
   * **Action:** Capitalize on the healthy indexable sitemap (`1074` entries, 15/15 indexable, JSON-LD implemented). Because US/UK long descriptions are currently at `0%`, individual job/company landing pages under `app/` lack semantic depth. Injecting the newly generated long descriptions (from the data hygiene fix) will drastically improve keyword relevance and organic search conversion for US and UK job seekers.

2. **Leverage 90% US Salary Coverage in UI & Job Seeker Conversion Funnels**
   * **Path:** `components/` and `app/`
   * **Action:** With US salary data at a strong `90%`, prominently surface transparent salary ranges inside job card components and search filters across `components/`. Highlighting upfront compensation acts as a powerful trust signal and conversion lever for US and UK job seekers, directly reducing bounce rates on high-intent landing pages.
