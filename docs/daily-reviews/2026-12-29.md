# CareerAI Multi-Agent Manager Review (38 Gates) — 2026-12-29

**Status:** ATTENTION REQUIRED (2 P0 issues)  
**Target:** `https://careerai.careerai-intel.workers.dev`  
**Typecheck (`tsc --noEmit`):** PASS | **Logic & Gate Suite (`test:logic`):** PASS

---

## 1. Agent Fleet Quorum
| Agent | Gates | Status | P0 | P1 | P2 |
|---|---|---|---:|---:|---:|
| `sre-edge-agent` | G1-G21 | **FAIL** | 2 | 0 | 0 |
| `data-hygiene-agent` | G22-G31b | **WARN** | 0 | 1 | 0 |
| `seo-growth-agent` | G32, G33, G34, G35, G36, G37 | **PASS** | 0 | 0 | 1 |
| `ui-mobile-agent` | G29-G31 | **PASS** | 0 | 0 | 0 |
| `employer-growth-agent` | G38 | **PASS** | 0 | 0 | 2 |

## 2. Live Production Probes (`sre-edge-agent`)
| Check | Endpoint | HTTP | Latency | Catalog Total | Masked Failure |
|---|---|---:|---:|---:|---|
| Verified Jobs Catalog | `/api/jobs/verified?page=0&limit=25` | 200 | 852ms | 9422 | No |
| Hydrate-Descriptions (POST) | `/api/jobs/hydrate-descriptions?limit=5` | 200 | 275ms | — | No |
| ATS-Portfolio (GET) | `/api/jobs/sync-portfolio` | 200 | 20988ms | — | No |
| Admin Telemetry | `/api/admin/telemetry` | 401 | 966ms | — | No |
| Admin Overview | `/api/admin/overview` | 401 | 92ms | — | No |
| Admin Architecture | `/api/admin/architecture` | 200 | 9289ms | — | No |

## 3. Catalog, SEO & Employer Growth Scorecards
* **Catalog Quality (`G22–G28`):** US `>=1k chars`: **100%** | US Salary: **70%** | UK `>=1k chars`: **100%** | UK Salary: **100%**
* **SEO & Indexing (`G32–G37`):** Sitemap: **1073** URLs | Indexable: **15/15** | JSON-LD: **8/8** | AI Files: **4/4**
* **Employer Growth (`G38`):** Portfolio: **182** | Verified New US: **2** | Verified New UK: **2**

## 4. Findings
### P0 Blockers (2)
- **[SRE] Admin Telemetry** (`/api/admin/telemetry`): HTTP 401 — agent auth rejected.
- **[SRE] Admin Overview** (`/api/admin/overview`): HTTP 401 — agent auth rejected.

### P1 Warnings (1)
- **[G31b] Missing US state rate high**: 10/10.

### P2 Growth & Expansion Proposals (3)
- **[G37] US Hub Expansion Candidates (1)**: `/companies/block` (5 in sample)
- **[G38] Verified US Employer Candidates (2)**: Notion (`ashby:notion`, 174 roles), Snowflake (`ashby:snowflake`, 392 roles)
- **[G38] Verified UK Employer Candidates (2)**: Wise (`greenhouse:wise`, 18 roles), Octopus Energy (`lever:octoenergy`, 165 roles)

## 5. Daily Product & Engineering Suggestions (`gemini-3.5-flash-lite`)
### 1. Top 3 Engineering & Reliability Improvements

1. **Fix `sre-edge-agent` Failure in Edge/Worker Execution (`worker-entry.ts`)**
   * **Path:** `worker-entry.ts`
   * **Action:** Investigate and resolve the `sre-edge-agent=FAIL` state. Ensure Node/Edge runtime boundary checks, memory limits, and request timeouts in `worker-entry.ts` handle high-volume ingress correctly without crashing on heavy job-board sync payloads.

2. **Mitigate US Salary Data Gap (`lib/` salary parsers)**
   * **Path:** `lib/` (referencing salary extraction utilities fixed in `8e53c52`, `efd4c00`, etc.)
   * **Action:** With US salary coverage currently at 70% (against 100% `longDesc`), inspect unstructured job descriptions where salary strings escape current regex bounds. Add targeted pattern matchers in `lib/` for remaining edge-case formats (e.g., non-standard commission structures or opaque OTE ranges) to push US salary coverage closer to 100%.

3. **Automate Data Hygiene Validation Script (`scripts/` or `data/`)**
   * **Path:** `scripts/`
   * **Action:** Address the `data-hygiene-agent=WARN` flag by integrating a pre-commit or CI check within `scripts/` to catch missing fields (like remaining uncovered US salaries or malformed slugs) before KV state synchronization (`f40e2fd`).

---

### 2. Top 2 High-Leverage Product/UX & SEO Growth Improvements

1. **Scale Sitemap and IndexNow Strategy for High-Intent US/UK Job Clusters**
   * **Path:** `app/` (Next.js App Router dynamic routes)
   * **Action:** Leverage the robust sitemap (`sitemap=1073`, `indexable=15/15`) by programmatically pinging search engines via IndexNow whenever new US (`newUS=2`) or UK (`newUK=2`) employer portfolio entries (`portfolio=182`) go live. This accelerates organic indexing for long-tail, high-intent salary and location search queries in both markets.

2. **Optimize Mobile Split-Pane & Zero-Click KV Descriptions for Job Seekers**
   * **Path:** `components/` and `app/`
   * **Action:** Build on the recent zero-click KV description preload (`f40e2fd`) to ensure mobile views render lightning-fast, skeleton-free summaries. Reducing Time-to-Interactive (TTI) for US & UK mobile job seekers directly maximizes engagement and lowers bounce rates on high-value job listings.
