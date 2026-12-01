import fs from "fs";
import path from "path";

// Load .env.local automatically when run locally outside CI
const envPath = path.resolve(process.cwd(), ".env.local");
if (fs.existsSync(envPath)) {
  for (const line of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
    if (!line || line.startsWith("#") || !line.includes("=")) continue;
    const idx = line.indexOf("=");
    const key = line.slice(0, idx).trim();
    const val = line.slice(idx + 1).trim().replace(/^["']|["']$/g, "");
    if (!process.env[key]) process.env[key] = val;
  }
}

const sbUrl = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "";
const sbKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "";

if (!sbUrl || !sbKey) {
  console.error("Missing SUPABASE_URL / NEXT_PUBLIC_SUPABASE_URL or Supabase key");
  process.exit(1);
}

const restHeaders = {
  apikey: sbKey,
  Authorization: "Bearer " + sbKey,
  "Content-Type": "application/json",
};

const BOARDS = [
  { ats: "greenhouse", slug: "databricks" },
  { ats: "greenhouse", slug: "cloudflare" },
  { ats: "greenhouse", slug: "anthropic" },
  { ats: "greenhouse", slug: "samsara" },
  { ats: "ashby", slug: "openai" },
  { ats: "ashby", slug: "ramp" },
  { ats: "ashby", slug: "notion" },
  { ats: "lever", slug: "palantir" },
  { ats: "lever", slug: "netflix" },
];

const BROAD_QUERIES = [
  "Data Analyst",
  "Business Intelligence Analyst",
  "Analytics Engineer",
  "Senior Data Analyst",
  "Software Engineer",
  "Product Manager",
  "Performance Food Group Analyst",
  "S&P Global Analyst",
];

function cleanText(html) {
  return String(html || "")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

async function logTelemetry(provider, endpoint, statusCode, unitsUsed = 1) {
  try {
    await fetch(`${sbUrl}/rest/v1/api_usage_logs`, {
      method: "POST",
      headers: { ...restHeaders, Prefer: "return=minimal" },
      body: JSON.stringify({
        provider,
        endpoint: String(endpoint).slice(0, 120),
        units_used: unitsUsed,
        unit_type: "request",
        status_code: statusCode,
        created_at: new Date().toISOString(),
      }),
    });
  } catch {}
}

async function main() {
  const nowIso = new Date().toISOString();
  const candidates = [];
  const warnings = [];

  // 1. Dynamic queries from user_preferences
  const queries = [...BROAD_QUERIES];
  let location = "United States";
  try {
    const prefRes = await fetch(`${sbUrl}/rest/v1/user_preferences?select=target_roles,preferred_locations&limit=25`, {
      headers: restHeaders,
    });
    if (prefRes.ok) {
      const rows = await prefRes.json();
      for (const r of Array.isArray(rows) ? rows : []) {
        if (Array.isArray(r?.target_roles)) {
          for (const role of r.target_roles) {
            const clean = String(role || "").trim();
            if (clean.length >= 2 && clean.length <= 80) queries.unshift(clean);
          }
        }
        if (Array.isArray(r?.preferred_locations) && r.preferred_locations.length > 0 && location === "United States") {
          const loc = String(r.preferred_locations[0] || "").trim();
          if (loc.length >= 2 && loc.length <= 60) location = loc;
        }
      }
    }
  } catch (err) {
    warnings.push(`prefs: ${err?.message || "err"}`);
  }

  // 2. Direct ATS boards
  for (const b of BOARDS) {
    try {
      const endpoint =
        b.ats === "greenhouse"
          ? `https://boards-api.greenhouse.io/v1/boards/${b.slug}/jobs?content=true`
          : b.ats === "ashby"
            ? `https://api.ashbyhq.com/posting-api/job-board/${b.slug}`
            : `https://api.lever.co/v0/postings/${b.slug}?mode=json`;

      const res = await fetch(endpoint);
      if (!res.ok) {
        warnings.push(`${b.ats}(${b.slug}) HTTP ${res.status}`);
        continue;
      }
      const payload = await res.json();
      const comp = b.slug.charAt(0).toUpperCase() + b.slug.slice(1);

      if (b.ats === "greenhouse") {
        for (const j of (payload?.jobs || []).slice(0, 50)) {
          if (j?.absolute_url && j?.title) {
            candidates.push({
              company: comp,
              title: String(j.title).trim(),
              location: String(j.location?.name || location).trim(),
              url: String(j.absolute_url).trim(),
              description: cleanText(j.content).slice(0, 6000),
              source: "greenhouse-planb",
            });
          }
        }
      } else if (b.ats === "ashby") {
        for (const j of (payload?.jobs || []).slice(0, 50)) {
          const u = j?.jobUrl || j?.applyUrl;
          if (u && j?.title) {
            candidates.push({
              company: comp,
              title: String(j.title).trim(),
              location: String(j.location || (j.isRemote ? "Remote - US" : location)).trim(),
              url: String(u).trim(),
              description: cleanText(j.descriptionPlain || j.descriptionHtml).slice(0, 6000),
              source: "ashby-planb",
            });
          }
        }
      } else {
        for (const j of (Array.isArray(payload) ? payload : []).slice(0, 50)) {
          if (j?.hostedUrl && j?.text) {
            candidates.push({
              company: comp,
              title: String(j.text).trim(),
              location: String(j.categories?.location || location).trim(),
              url: String(j.hostedUrl).trim(),
              description: cleanText(j.descriptionPlain || j.description).slice(0, 6000),
              source: "lever-planb",
            });
          }
        }
      }
    } catch (err) {
      warnings.push(`${b.ats}(${b.slug}): ${err?.message || "err"}`);
    }
  }

  // 3. Optional Serper query if configured
  const serperKey = process.env.SERPER_API_KEY;
  const activeQuery = Array.from(new Set(queries))[0] || "Data Analyst";
  if (serperKey) {
    try {
      const sRes = await fetch("https://google.serper.dev/search", {
        method: "POST",
        headers: { "X-API-KEY": serperKey, "Content-Type": "application/json" },
        body: JSON.stringify({ q: `${activeQuery} ${location} careers OR jobs`, num: 20, gl: "us" }),
      });
      await logTelemetry("serper", "/search", sRes.status, 1);
      if (sRes.ok) {
        const sData = await sRes.json();
        for (const entry of Array.isArray(sData?.organic) ? sData.organic : []) {
          const u = String(entry?.link || "").trim();
          if (!u.startsWith("http")) continue;
          let comp = "Employer";
          try {
            comp = new URL(u).hostname.replace(/^www\./, "").split(".")[0] || "Employer";
            comp = comp.charAt(0).toUpperCase() + comp.slice(1);
          } catch {}
          candidates.push({
            company: comp,
            title: String(entry?.title || activeQuery).trim(),
            location,
            url: u,
            description: cleanText(entry?.snippet).slice(0, 6000),
            source: "serper-planb",
          });
        }
      } else {
        warnings.push(`serper HTTP ${sRes.status}`);
      }
    } catch (err) {
      warnings.push(`serper: ${err?.message || "err"}`);
    }
  }

  // 4. Deduplicate against verified_jobs (slim url-only lookup)
  const uniqueUrls = Array.from(new Set(candidates.map((c) => c.url).filter(Boolean)));
  const existing = new Set();
  for (let i = 0; i < uniqueUrls.length; i += 50) {
    const chunk = uniqueUrls.slice(i, i + 50).map((u) => `"${u.replace(/"/g, "")}"`).join(",");
    const exRes = await fetch(`${sbUrl}/rest/v1/verified_jobs?select=url&url=in.(${encodeURIComponent(chunk)})`, {
      headers: restHeaders,
    });
    if (exRes.ok) {
      const rows = await exRes.json();
      for (const r of rows || []) existing.add(r.url);
    }
  }

  const toInsert = candidates
    .filter((c) => c.url && c.title && !existing.has(c.url))
    .slice(0, 150)
    .map((c, idx) => {
      const isRemote = /remote/i.test(c.location);
      return {
        title: c.title,
        company: c.company,
        location: c.location,
        url: c.url,
        is_remote: isRemote,
        work_mode: isRemote ? "Remote" : /hybrid/i.test(c.location) ? "Hybrid" : "On-site",
        zone: /virginia|va|mclean|arlington|reston|richmond|dc|washington|maryland|md/i.test(c.location)
          ? "VA_DMV"
          : isRemote
            ? "REMOTE"
            : "US_NATIONAL",
        source: c.source,
        description: c.description,
        job_type: /intern/i.test(c.title) ? "Internship" : /contract/i.test(c.title) ? "Contract" : "Full-time",
        is_active: true,
        first_seen_at: nowIso,
        last_verified_at: nowIso,
        slug: `${c.title}-${c.company}`.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 65) + `-${Date.now().toString(36)}-${idx}`,
      };
    });

  let insertedCount = 0;
  if (toInsert.length > 0) {
    const insRes = await fetch(`${sbUrl}/rest/v1/verified_jobs`, {
      method: "POST",
      headers: { ...restHeaders, Prefer: "return=minimal" },
      body: JSON.stringify(toInsert),
    });
    if (insRes.ok) insertedCount = toInsert.length;
    else warnings.push(`insert: ${(await insRes.text()).slice(0, 120)}`);
  }

  if (warnings.length > 0) {
    await logTelemetry("plan_b_ingest", "warn:" + warnings.join(" | ").slice(0, 100), 207, 0);
  }

  console.log(JSON.stringify({
    ok: true,
    activeQuery,
    candidates: candidates.length,
    alreadyExisted: existing.size,
    insertedCount,
    warnings,
    timestamp: nowIso,
  }));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
