import { NextRequest, NextResponse } from "next/server";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";
import {
  harvestBoardJobs,
  inferAtsFromUrl,
  normalizeCompanyKey,
  PORTFOLIO_TABLE_SQL,
  resolveCompanyAtsBoard,
  type PortfolioCompany,
} from "@/lib/atsPortfolioHarvester";

const ROLE_FILTER_RX =
  /\b(data\s*analyst|analytics|bi\s*analyst|business\s*intelligence|data\s*engineer|snowflake|sql|dbt|etl|product\s*analyst|operations\s*analyst|financial\s*analyst|project\s*manager|scrum\s*master|software\s*engineer|solutions\s*architect)\b/i;

const EXCLUDE_ROLE_RX =
  /\b(intern|internship|phd|postdoc|sales\s*development\s*rep|sdr|bdr|account\s*executive|recruiter|nurse|physician|driver|warehouse\s*associate)\b/i;

const NON_US_RX =
  /\b(london|uk|united\s*kingdom|toronto|vancouver|canada|berlin|munich|paris|amsterdam|dublin|bangalore|bengaluru|mumbai|hyderabad|delhi|india|sydney|melbourne|tokyo|singapore)\b/i;

function getServiceClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL || "";
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
  if (!url || !key) return null;
  return createClient(url, key);
}

function loadSeedPortfolio(): PortfolioCompany[] {
  try {
    const p = path.join(process.cwd(), "data", "ats-portfolio.json");
    const raw = JSON.parse(fs.readFileSync(p, "utf8"));
    if (!Array.isArray(raw)) return [];
    return raw
      .filter((r) => r?.company_name && r?.board_slug && r?.ats_provider)
      .map((r) => ({
        company_key: normalizeCompanyKey(String(r.company_name)),
        company_name: String(r.company_name).trim(),
        ats_provider: r.ats_provider,
        board_slug: String(r.board_slug).trim(),
        discovery_source: String(r.discovery_source || "seed"),
        is_active: true,
      }));
  } catch {
    return [];
  }
}

function extractExternalReqId(rawUrl: string, fallbackId: string): string {
  const m = rawUrl.match(/\/jobs\/(\d+)|gh_jid=(\d+)|([a-f0-9]{8}-[a-f0-9-]{27})/i);
  return (m?.[1] || m?.[2] || m?.[3] || fallbackId).slice(0, 64);
}

export async function runPortfolioSync(options?: {
  companiesLimit?: number;
  discoverFromJobs?: boolean;
}) {
  const sb = getServiceClient();
  if (!sb) {
    return { ok: false, error: "Supabase credentials missing" };
  }

  const companiesLimit = Math.min(25, Math.max(1, options?.companiesLimit ?? 10));
  const discoverFromJobs = options?.discoverFromJobs !== false;

  let tableAvailable = true;
  const checkTable = await sb.from("company_ats_portfolio").select("company_key").limit(1);
  if (checkTable.error) {
    tableAvailable = false;
  }

  const seedCompanies = loadSeedPortfolio();
  let queue: PortfolioCompany[] = [...seedCompanies];

  if (tableAvailable) {
    if (seedCompanies.length > 0) {
      await sb
        .from("company_ats_portfolio")
        .upsert(seedCompanies, { onConflict: "company_key", ignoreDuplicates: true });
    }

    if (discoverFromJobs) {
      const { data: recentJobs } = await sb
        .from("verified_jobs")
        .select("company, url, source")
        .eq("is_active", true)
        .limit(300);

      const discoveredMap = new Map<string, PortfolioCompany>();
      for (const row of recentJobs || []) {
        const comp = String(row?.company || "").trim();
        if (!comp) continue;
        const key = normalizeCompanyKey(comp);
        if (!key || discoveredMap.has(key)) continue;

        const inferred = inferAtsFromUrl(row?.url);
        const isLinkedIn = String(row?.source || "").toLowerCase().includes("linkedin");
        discoveredMap.set(key, {
          company_key: key,
          company_name: comp,
          ats_provider: inferred ? inferred.provider : "unknown",
          board_slug: inferred ? inferred.slug : null,
          discovery_source: isLinkedIn ? "linkedin" : "verified_jobs",
          is_active: true,
        });
      }

      const toInsert = Array.from(discoveredMap.values()).slice(0, 60);
      if (toInsert.length > 0) {
        await sb
          .from("company_ats_portfolio")
          .upsert(toInsert, { onConflict: "company_key", ignoreDuplicates: true });
      }
    }

    const { data: unresolved } = await sb
      .from("company_ats_portfolio")
      .select("company_key, company_name, ats_provider, board_slug, discovery_source, last_synced_at, is_active")
      .eq("is_active", true)
      .eq("ats_provider", "unknown")
      .limit(6);

    for (const u of unresolved || []) {
      const resolved = await resolveCompanyAtsBoard(u.company_name);
      await sb
        .from("company_ats_portfolio")
        .update({
          ats_provider: resolved.provider,
          board_slug: resolved.slug,
          last_synced_at: new Date().toISOString(),
        })
        .eq("company_key", u.company_key);
    }

    const { data: resolvedRows } = await sb
      .from("company_ats_portfolio")
      .select("company_key, company_name, ats_provider, board_slug, discovery_source, last_synced_at, is_active")
      .eq("is_active", true)
      .in("ats_provider", ["greenhouse", "ashby", "lever"])
      .order("last_synced_at", { ascending: true, nullsFirst: true })
      .limit(companiesLimit);

    if (resolvedRows && resolvedRows.length > 0) {
      queue = resolvedRows as PortfolioCompany[];
    }
  }

  let companiesSynced = 0;
  let jobsUpserted = 0;
  let jobsPruned = 0;
  let upsertError: string | null = null;
  const nowIso = new Date().toISOString();

  for (const company of queue.slice(0, companiesLimit)) {
    const { ok, jobs } = await harvestBoardJobs(company);
    if (tableAvailable) {
      await sb
        .from("company_ats_portfolio")
        .update({ last_synced_at: nowIso })
        .eq("company_key", company.company_key);
    }
    if (!ok) continue;

    companiesSynced += 1;

    const matching = jobs.filter((j) => {
      const combined = `${j.title} ${j.location}`;
      if (NON_US_RX.test(combined)) return false;
      if (EXCLUDE_ROLE_RX.test(j.title)) return false;
      return ROLE_FILTER_RX.test(j.title);
    });

    const liveUrls = new Set(matching.map((m) => m.url.trim()));

    if (matching.length > 0) {
      const rowsToUpsert = matching.slice(0, 35).map((m) => {
        const isRemote = /remote/i.test(`${m.title} ${m.location}`);
        return {
          id: crypto.randomUUID(),
          req_id: extractExternalReqId(m.url, m.external_id),
          title: m.title,
          company: m.company,
          location: m.location,
          url: m.url,
          score: 88,
          is_remote: isRemote,
          work_mode: isRemote ? "Remote" : "Hybrid",
          sponsorship_code: "NOT_SPECIFIED",
          description: m.description,
          salary_range: m.salary_range,
          source: m.source,
          is_active: true,
          applied: false,
          first_seen_at: nowIso,
          last_verified_at: nowIso,
        };
      });

      const { error: upErr } = await sb
        .from("verified_jobs")
        .upsert(rowsToUpsert, { onConflict: "url", ignoreDuplicates: false });
      if (upErr) {
        upsertError = upErr.message;
      } else {
        jobsUpserted += rowsToUpsert.length;
      }
    }

    const { data: existingCompanyRows } = await sb
      .from("verified_jobs")
      .select("id, url")
      .eq("is_active", true)
      .ilike("company", company.company_name)
      .limit(200);

    const staleIds = (existingCompanyRows || [])
      .filter((r) => {
        const u = String(r?.url || "").trim();
        const isAtsBoardUrl =
          u.includes("greenhouse.io") || u.includes("ashbyhq.com") || u.includes("lever.co");
        return isAtsBoardUrl && u && !liveUrls.has(u);
      })
      .map((r) => r.id);

    if (staleIds.length > 0) {
      await sb
        .from("verified_jobs")
        .update({ is_active: false, last_verified_at: nowIso })
        .in("id", staleIds);
      jobsPruned += staleIds.length;
    }
  }

  return {
    ok: !upsertError,
    mode: tableAvailable ? "supabase_portfolio_table" : "zero_ddl_hybrid",
    tableSql: tableAvailable ? undefined : PORTFOLIO_TABLE_SQL,
    companiesSynced,
    jobsUpserted,
    jobsPruned,
    ...(upsertError ? { error: upsertError } : {}),
  };
}

export async function POST(req: NextRequest) {
  let body: { companiesLimit?: number; discoverFromJobs?: boolean } = {};
  try {
    body = await req.json();
  } catch {
    body = {};
  }
  const result = await runPortfolioSync({
    companiesLimit: typeof body?.companiesLimit === "number" ? body.companiesLimit : 10,
    discoverFromJobs: body?.discoverFromJobs !== false,
  });
  return NextResponse.json(result, { status: result.ok ? 200 : 500 });
}

export async function GET() {
  const result = await runPortfolioSync({ companiesLimit: 8, discoverFromJobs: true });
  return NextResponse.json(result, { status: result.ok ? 200 : 500 });
}
