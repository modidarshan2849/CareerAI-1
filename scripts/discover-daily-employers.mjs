import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

// Load .env.local if present
const envPath = path.resolve(process.cwd(), ".env.local");
if (fs.existsSync(envPath)) {
  for (const line of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
    if (!line || line.startsWith("#") || !line.includes("=")) continue;
    const idx = line.indexOf("=");
    const k = line.slice(0, idx).trim();
    const v = line.slice(idx + 1).trim().replace(/^["']|["']$/g, "");
    if (!process.env[k]) process.env[k] = v;
  }
}

const sbUrl = (process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "").trim();
const sbKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || "").trim();
const portfolioPath = path.resolve(process.cwd(), "data/ats-portfolio.json");

if (!sbUrl || !sbKey) {
  console.error("Missing SUPABASE_URL / NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY");
  process.exit(1);
}

const sbHeaders = {
  apikey: sbKey,
  Authorization: `Bearer ${sbKey}`,
  "Content-Type": "application/json",
};

const NON_US_RX =
  /\b(india|bengaluru|bangalore|hyderabad|pune|mumbai|chennai|united kingdom|\buk\b|london|canada|toronto|vancouver|montreal|germany|berlin|munich|france|paris|ireland|dublin|netherlands|amsterdam|poland|warsaw|singapore|australia|sydney|melbourne|philippines|manila|japan|tokyo|brazil|mexico|spain|madrid)\b/i;
const DIR_TITLE_RX = /^(team\s*[-–—]\s*|.*?\bjobs\s+in\b.*|\bcareers\b|\bopen\s+positions\b|\bsearch\s+jobs\b)/i;

function slugCandidatesFromCompany(companyName) {
  const clean = String(companyName || "")
    .toLowerCase()
    .replace(/\b(inc|llc|ltd|corp|corporation|co|group|holdings|technologies|technology|labs|hq|us|usa)\b/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
  if (!clean) return [];
  const compact = clean.replace(/\s+/g, "");
  const hyphen = clean.replace(/\s+/g, "-");
  const firstWord = clean.split(/\s+/)[0];
  return Array.from(new Set([compact, hyphen, firstWord].filter((s) => s.length >= 2 && s.length <= 40)));
}

async function probeAtsSlug(slug, companyDisplay) {
  // 1. Greenhouse
  try {
    const r = await fetch(`https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(slug)}/jobs`, {
      signal: AbortSignal.timeout(6000),
    });
    if (r.ok) {
      const j = await r.json().catch(() => null);
      if (Array.isArray(j?.jobs) && j.jobs.length > 0) {
        return {
          company_name: companyDisplay,
          board_slug: slug,
          ats_provider: "greenhouse",
          jobs: j.jobs.map((x) => ({
            title: String(x.title || "").trim(),
            location: String(x.location?.name || "United States").trim(),
            url: String(x.absolute_url || "").trim(),
            source: "Greenhouse Direct",
          })),
        };
      }
    }
  } catch {}

  // 2. Ashby
  try {
    const r = await fetch(`https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(slug)}`, {
      signal: AbortSignal.timeout(6000),
    });
    if (r.ok) {
      const j = await r.json().catch(() => null);
      const listed = (j?.jobs || []).filter((x) => x.isListed !== false);
      if (listed.length > 0) {
        return {
          company_name: companyDisplay,
          board_slug: slug,
          ats_provider: "ashby",
          jobs: listed.map((x) => ({
            title: String(x.title || "").trim(),
            location: String(x.location || "United States").trim(),
            url: String(x.jobUrl || "").trim(),
            source: "Ashby Direct",
          })),
        };
      }
    }
  } catch {}

  // 3. Lever
  try {
    const r = await fetch(`https://api.lever.co/v0/postings/${encodeURIComponent(slug)}?mode=json`, {
      signal: AbortSignal.timeout(6000),
    });
    if (r.ok) {
      const j = await r.json().catch(() => null);
      if (Array.isArray(j) && j.length > 0) {
        return {
          company_name: companyDisplay,
          board_slug: slug,
          ats_provider: "lever",
          jobs: j.map((x) => ({
            title: String(x.text || "").trim(),
            location: String(x.categories?.location || "United States").trim(),
            url: String(x.hostedUrl || "").trim(),
            source: "Lever Direct",
          })),
        };
      }
    }
  } catch {}

  return null;
}

async function main() {
  const portfolio = fs.existsSync(portfolioPath)
    ? JSON.parse(fs.readFileSync(portfolioPath, "utf8"))
    : [];

  const knownKeys = new Set(
    portfolio.map((b) => `${String(b.ats_provider || "").toLowerCase()}::${String(b.board_slug || "").toLowerCase()}`)
  );
  const knownCompanies = new Set(portfolio.map((b) => String(b.company_name || "").toLowerCase().trim()));

  // Pull distinct recent companies & active URLs from Supabase
  const recentCompanies = new Map();
  const activeUrls = new Set();

  for (let offset = 0; offset < 25000; offset += 1000) {
    const res = await fetch(
      `${sbUrl}/rest/v1/verified_jobs?select=company,url&is_active=eq.true&order=first_seen_at.desc.nullslast`,
      { headers: { ...sbHeaders, Range: `${offset}-${offset + 999}` }, signal: AbortSignal.timeout(12000) }
    );
    if (!res.ok) break;
    const rows = await res.json();
    if (!Array.isArray(rows) || rows.length === 0) break;
    for (const r of rows) {
      if (r.url) activeUrls.add(String(r.url).trim().toLowerCase());
      const comp = String(r.company || "").trim();
      if (comp && !knownCompanies.has(comp.toLowerCase())) {
        recentCompanies.set(comp.toLowerCase(), comp);
      }
    }
    if (rows.length < 1000) break;
  }

  // Also include high-signal employers to probe if not yet present
  const seedEmployers = [
    "Stripe",
    "DoorDash",
    "Snowflake",
    "Uber",
    "Instacart",
    "Brex",
    "Ramp",
    "Plaid",
    "Figma",
    "Notion",
    "Linear",
    "Vercel",
    "Scale AI",
    "Anthropic",
  ];
  for (const s of seedEmployers) {
    if (!knownCompanies.has(s.toLowerCase())) {
      recentCompanies.set(s.toLowerCase(), s);
    }
  }

  // Cap daily probe batch to ~60 candidate slugs to keep execution fast & polite
  const probeTasks = [];
  for (const comp of recentCompanies.values()) {
    for (const slug of slugCandidatesFromCompany(comp)) {
      probeTasks.push({ company: comp, slug });
      if (probeTasks.length >= 60) break;
    }
    if (probeTasks.length >= 60) break;
  }

  const discoveredBoards = [];
  for (let i = 0; i < probeTasks.length; i += 10) {
    const batch = probeTasks.slice(i, i + 10);
    const results = await Promise.all(batch.map((t) => probeAtsSlug(t.slug, t.company)));
    for (const hit of results) {
      if (!hit) continue;
      const key = `${hit.ats_provider}::${hit.board_slug.toLowerCase()}`;
      if (!knownKeys.has(key)) {
        knownKeys.add(key);
        discoveredBoards.push(hit);
        portfolio.push({
          company_name: hit.company_name,
          board_slug: hit.board_slug,
          ats_provider: hit.ats_provider,
          discovered_at: new Date().toISOString(),
        });
      }
    }
  }

  if (discoveredBoards.length > 0) {
    fs.mkdirSync(path.dirname(portfolioPath), { recursive: true });
    fs.writeFileSync(portfolioPath, JSON.stringify(portfolio, null, 2) + "\n");
  }

  // Sync US/Remote roles from newly discovered boards into verified_jobs
  let addedJobs = 0;
  const nowIso = new Date().toISOString();

  for (const board of discoveredBoards) {
    for (const j of board.jobs) {
      if (!j.title || !j.url) continue;
      if (DIR_TITLE_RX.test(j.title) || NON_US_RX.test(`${j.title} ${j.location}`)) continue;
      const cleanUrl = j.url.trim();
      if (activeUrls.has(cleanUrl.toLowerCase())) continue;
      activeUrls.add(cleanUrl.toLowerCase());

      const hash = crypto.createHash("sha256").update(cleanUrl).digest("hex").slice(0, 24);
      const slug = `${board.company_name}-${j.title}-${hash.slice(0, 8)}`
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "")
        .slice(0, 120);

      const up = await fetch(`${sbUrl}/rest/v1/verified_jobs?on_conflict=url`, {
        method: "POST",
        headers: { ...sbHeaders, Prefer: "resolution=ignore-duplicates,return=minimal" },
        body: JSON.stringify({
          id: crypto.randomUUID(),
          req_id: `live_${hash}`,
          slug,
          title: j.title,
          company: board.company_name,
          location: j.location,
          country: "US",
          country_code: "US",
          url: cleanUrl,
          description: `${j.title} at ${board.company_name} (${j.location})`,
          salary_range: "Salary Not Disclosed",
          sponsorship_status: "Not Specified",
          sponsorship_code: "NOT_SPECIFIED",
          source: j.source,
          is_active: true,
          is_remote: /remote/i.test(j.location),
          work_mode: /remote/i.test(j.location) ? "Remote" : "On-site",
          score: 88,
          last_verified_at: nowIso,
        }),
        signal: AbortSignal.timeout(8000),
      }).catch(() => null);

      if (up && up.ok) addedJobs++;
    }
  }

  console.log(
    JSON.stringify(
      {
        probedCandidates: probeTasks.length,
        newBoardsDiscovered: discoveredBoards.map((b) => ({
          company: b.company_name,
          provider: b.ats_provider,
          slug: b.board_slug,
          openingsOnBoard: b.jobs.length,
        })),
        newJobsInserted: addedJobs,
        totalPortfolioBoards: portfolio.length,
      },
      null,
      2
    )
  );
}

main();
