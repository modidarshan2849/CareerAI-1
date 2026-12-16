import { inferJobType, inferSponsorshipStatus, normalizeWorkMode } from "@/lib/jobHygiene";
import { hydrateFromKnownApis } from "@/lib/hydrateJobDetails";
import { isValidJobMetadata, resolveLinkedInRowToDirectAts, verifyLiveJobStatus } from "@/lib/jobValidator";
import { NextRequest, NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase/server";
import { extractSalaryRangeFromText, inspectAndFetchJobPosting, isPlaceholderDescription } from "@/lib/jobDescriptionExtractor";
import { CLOSED_POSTING_REGEX, ERROR_REDIRECT_URL_REGEX } from "@/lib/linkValidator";

export const dynamic = "force-dynamic";



function extractHydrationSalary(text: string): string | null {
  if (!text) return null;
  const cleaned = String(text)
    .replace(/&mdash;|&#8212;|&#x2014;/gi, " — ")
    .replace(/&ndash;|&#8211;|&#x2013;/gi, " – ")
    .replace(/&amp;/gi, "&");
  const base = extractSalaryRangeFromText(cleaned);
  if (base) return base;

  const flexCurrencyRe =
    /(?:(USD|CAD|AUD|GBP|EUR)\s*)?([\$£€])\s*(\d{2,3}(?:,\d{3})+|\d{5,7})(?:\.\d{1,2})?\s*(?:[-–—]+|\bto\b|\s+and\s+)\s*(?:(USD|CAD|AUD|GBP|EUR)\s*)?([\$£€])?\s*(\d{2,3}(?:,\d{3})+|\d{5,7})(?:\.\d{1,2})?/i;
  const m1 = cleaned.match(flexCurrencyRe);
  if (m1) {
    const code = (m1[1] || m1[4] || "").toUpperCase();
    const sym = m1[2] || m1[5] || (code === "GBP" ? "£" : code === "EUR" ? "€" : "$");
    const lo = parseInt(m1[3].replace(/,/g, ""), 10);
    const hi = parseInt(m1[6].replace(/,/g, ""), 10);
    if (lo >= 30000 && hi >= lo && hi <= 1500000) {
      const prefix = code && code !== "USD" ? `${code} ` : "";
      return `${prefix}${sym}${lo.toLocaleString("en-US")} - ${prefix}${sym}${hi.toLocaleString("en-US")}`;
    }
  }

  const noSymbolPayRe =
    /(?:pay\s+range|salary\s+range|base\s+salary|compensation|annual\s+salary)[^0-9]{0,45}(\d{2,3},\d{3}|\d{5,7})\s*(?:[-–—]+|\bto\b)\s*(\d{2,3},\d{3}|\d{5,7})/i;
  const m2 = cleaned.match(noSymbolPayRe);
  if (m2) {
    const lo = parseInt(m2[1].replace(/,/g, ""), 10);
    const hi = parseInt(m2[2].replace(/,/g, ""), 10);
    if (lo >= 30000 && hi >= lo && hi <= 1500000) {
      return `${lo.toLocaleString("en-US")} - ${hi.toLocaleString("en-US")}`;
    }
  }

  return null;
}


async function fetchCustomAtsOrAmazon(company: string, url: string): Promise<{ description: string; salary_range: string | null } | null> {
  const u = String(url || "").trim();
  const ghJid = u.match(/[?&]gh_jid=(\d+)/i)?.[1] || u.match(/\/jobs?\/(\d{6,})(?:[/?#]|$)/i)?.[1];
  const boardMap: Array<[string, string]> = [
    ["careerpuck.com/job-board/lyft", "lyft"], ["lyft", "lyft"],
    ["block.xyz", "block"], ["block", "block"], ["square", "block"],
    ["upstart", "upstart"], ["datadog", "datadog"],
    ["chime", "chime"], ["stripe", "stripe"], ["mongodb", "mongodb"],
    ["sofi", "sofi"], ["asana", "asana"], ["brex", "brex"], ["samsara", "samsara"],
  ];
  const hay = `${company} ${u}`.toLowerCase();
  const matchedBoard = boardMap.find(([needle]) => hay.includes(needle))?.[1];

  if (matchedBoard && ghJid) {
    try {
      const res = await fetch(
        `https://boards-api.greenhouse.io/v1/boards/${matchedBoard}/jobs/${ghJid}?pay_transparency=true`,
        { signal: AbortSignal.timeout(6000) }
      );
      if (res.ok) {
        const j = await res.json();
        const desc = String(j?.content || "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
        let sal: string | null = null;
        if (Array.isArray(j?.pay_input_ranges) && j.pay_input_ranges[0]?.min_cents && j.pay_input_ranges[0]?.max_cents) {
          const pr = j.pay_input_ranges[0];
          const sym = pr.currency_type === "GBP" ? "£" : pr.currency_type === "EUR" ? "€" : "$";
          sal = `${sym}${Math.round(pr.min_cents / 100).toLocaleString("en-US")} - ${sym}${Math.round(pr.max_cents / 100).toLocaleString("en-US")}`;
        }
        if (desc.length >= 160) {
          return { description: desc.slice(0, 12000), salary_range: sal || extractHydrationSalary(desc) };
        }
      }
    } catch {}
  }

  const amzMatch = u.match(/amazon\.jobs\/(?:en\/)?jobs\/(\d+)/i);
  if (amzMatch) {
    try {
      const res = await fetch(`https://www.amazon.jobs/en/jobs/${amzMatch[1]}.json`, {
        headers: { Accept: "application/json" },
        signal: AbortSignal.timeout(6000),
      });
      if (res.ok) {
        const j = await res.json();
        const desc = `${j?.description || ""} ${j?.basic_qualifications || ""} ${j?.preferred_qualifications || ""}`
          .replace(/<[^>]+>/g, " ")
          .replace(/\s+/g, " ")
          .trim();
        if (desc.length >= 160) {
          return { description: desc.slice(0, 12000), salary_range: extractHydrationSalary(desc) };
        }
      }
    } catch {}
  }

  return null;
}

async function tryHydrateRowWithApi(supabase: any, job: any): Promise<boolean> {
  if (!job?.id || !job?.url) return false;
  const apiData = await hydrateFromKnownApis(job.url);
  if (!apiData || !apiData.description || apiData.description.length < 220) return false;
  const patch: Record<string, any> = { description: apiData.description };
  if (apiData.salary_range && (!job.salary_range || /not disclosed/i.test(String(job.salary_range)))) {
    patch.salary_range = apiData.salary_range;
  }
    const { error } = await supabase.from("verified_jobs").update(patch).eq("id", job.id);
  return !error;
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const jobId = body?.id ? String(body.id).trim() : "";
    const requestedIds: string[] = Array.isArray(body?.ids) ? body.ids.map((x: unknown) => String(x || "").trim()).filter(Boolean) : [];
    const forceClose = Boolean(body?.forceClose);
    const batchLimit = Math.min(Math.max(Number(body?.limit) || 50, 1), 100);
    const pruneStoredErrors = body?.pruneStoredErrors !== false;

    const supabase = createServiceClient();

    // Single-job on-demand check & hydration
    if (jobId) {
      const { data: row, error } = await supabase
        .from("verified_jobs")
        .select("id, company, title, url, source, description, salary_range")
        .eq("id", jobId)
        .maybeSingle();

      if (forceClose && jobId) {
        await supabase
          .from("verified_jobs")
          .update({ is_active: false, last_verified_at: new Date().toISOString() })
          .eq("id", jobId);
        return NextResponse.json({ ok: true, id: jobId, status: "CLOSED", closed: true, updated: true });
      }
      if (error || !row) {
        return NextResponse.json({ ok: false, skipped: true, error: "Job not found" }, { status: 200 });
      }

      const storedSample = `${row.title || ""} ${row.description || ""}`;
      if (CLOSED_POSTING_REGEX.test(storedSample) || ERROR_REDIRECT_URL_REGEX.test(row.url || "")) {
        await supabase
          .from("verified_jobs")
          .update({ is_active: false, last_verified_at: new Date().toISOString() })
          .eq("id", row.id);
        return NextResponse.json({ ok: true, id: row.id, status: "CLOSED", closed: true, updated: true });
      }

      // Always verify live URL liveness & upgrade LinkedIn external links to direct ATS URLs on selection
      let activeUrl = String(row.url || "").trim();
      let upgradedUrl: string | null = null;
      let upgradedSource: string | null = null;

      if (/linkedin\.com\/jobs\/view\//i.test(activeUrl)) {
        const resolved = await resolveLinkedInRowToDirectAts({
          company: row.company || "",
          title: row.title || "",
          url: activeUrl,
        });
        if (resolved.kind === "closed") {
          await supabase
            .from("verified_jobs")
            .update({ is_active: false, last_verified_at: new Date().toISOString() })
            .eq("id", row.id);
          return NextResponse.json({ ok: true, id: row.id, status: "CLOSED", closed: true, updated: true });
        }
        if (resolved.kind === "direct_ats" && resolved.directUrl) {
          activeUrl = resolved.directUrl;
          upgradedUrl = resolved.directUrl;
          upgradedSource = resolved.sourceLabel || "LinkedIn Direct ATS";
        }
      }

      const liveCheck = await verifyLiveJobStatus(activeUrl);
      if (liveCheck.status === "CLOSED") {
        await supabase
          .from("verified_jobs")
          .update({ is_active: false, last_verified_at: new Date().toISOString() })
          .eq("id", row.id);
        return NextResponse.json({ ok: true, id: row.id, status: "CLOSED", closed: true, updated: true });
      }

      if (upgradedUrl) {
        await supabase
          .from("verified_jobs")
          .update({
            url: upgradedUrl,
            ...(upgradedSource ? { source: upgradedSource } : {}),
            last_verified_at: new Date().toISOString(),
          })
          .eq("id", row.id);
      }

      if (!isPlaceholderDescription(row.description)) {
        return NextResponse.json({
          ok: true,
          id: row.id,
          status: "OK",
          description: row.description,
          url: upgradedUrl || activeUrl,
          source: upgradedSource || row.source,
          updated: Boolean(upgradedUrl),
        });
      }

      const outcome = await inspectAndFetchJobPosting(row.url || "");
      if (outcome.status === "CLOSED") {
        await supabase
          .from("verified_jobs")
          .update({ is_active: false, last_verified_at: new Date().toISOString() })
          .eq("id", row.id);
        return NextResponse.json({ ok: true, id: row.id, status: "CLOSED", closed: true, updated: true });
      }

      if (outcome.status === "OK" && !isPlaceholderDescription(outcome.description)) {
        const isMissingSal = !row.salary_range || /^(salary not disclosed|not available|not specified|n\/a|none|salary not listed)$/i.test(String(row.salary_range).trim());
        const extractedSalary = isMissingSal ? extractHydrationSalary(outcome.description) : null;
        const inferredType = inferJobType(null, row.title, outcome.description);
        const inferredSponsor = inferSponsorshipStatus(null, row.title, outcome.description, row.source);
        await supabase
          .from("verified_jobs")
          .update({
            description: outcome.description,
            job_type: inferredType,
            sponsorship_status: inferredSponsor,
            last_verified_at: new Date().toISOString(),
            ...(extractedSalary ? { salary_range: extractedSalary } : {}),
          })
          .eq("id", row.id);
        return NextResponse.json({
          ok: true,
          id: row.id,
          status: "OK",
          description: outcome.description,
          salary_range: extractedSalary || row.salary_range || null,
          updated: true,
        });
      }

      return NextResponse.json({
        ok: true,
        id: row.id,
        status: "UNAVAILABLE",
        description: row.description || "",
        updated: false,
      });
    }

    // Batch mode: query lean columns and short-circuit immediately if no placeholders exist
    const { data: activeRows, error: listErr } = await supabase
      .from("verified_jobs")
      .select("id, title, url, description, salary_range")
      .eq("is_active", true)
      .limit(2000);

    if (listErr || !Array.isArray(activeRows)) {
      return NextResponse.json({ ok: true, skipped: true, scanned: 0, updated: 0, closed: 0, closedIds: [], hydratedUpdates: [], remainingPlaceholders: 0, error: listErr?.message || "Query skipped" }, { status: 200 });
    }

    let storedClosedIds: string[] = [];
    if (pruneStoredErrors) {
      storedClosedIds = activeRows
        .filter(
          (r) =>
            CLOSED_POSTING_REGEX.test(`${r.title || ""} ${String(r.description || "").slice(0, 4000)}`) ||
            ERROR_REDIRECT_URL_REGEX.test(r.url || "")
        )
        .map((r) => r.id);

      if (storedClosedIds.length > 0) {
        for (let i = 0; i < storedClosedIds.length; i += 100) {
          const chunk = storedClosedIds.slice(i, i + 100);
          await supabase
            .from("verified_jobs")
            .update({ is_active: false, last_verified_at: new Date().toISOString() })
            .in("id", chunk);
        }
      }
    }

    const closedSet = new Set(storedClosedIds);
    const allPlaceholders = activeRows.filter((r) => {
      if (closedSet.has(r.id) || !r.url || !isPlaceholderDescription(r.description)) return false;
      try {
        const h = new URL(r.url).hostname.toLowerCase();
        if (h.includes("linkedin.com")) return false;
      } catch {}
      return true;
    });

    if (allPlaceholders.length === 0) {
      return NextResponse.json(
        {
          ok: true,
          skipped: true,
          scanned: activeRows.length,
          updated: 0,
          closed: storedClosedIds.length,
          closedIds: storedClosedIds,
          hydratedUpdates: [],
          remainingPlaceholders: 0,
        },
        { status: 200 },
      );
    }
    const prioritized =
      requestedIds.length > 0
        ? [
            ...allPlaceholders.filter((r) => requestedIds.includes(r.id)),
            ...allPlaceholders.filter((r) => !requestedIds.includes(r.id)),
          ]
        : allPlaceholders;
    const targets = prioritized.slice(0, batchLimit);

    let updatedCount = 0;
    const liveClosedIds: string[] = [];
    const hydratedUpdates: Array<{ id: string; description: string; salary_range: string | null }> = [];

    for (let i = 0; i < targets.length; i += 8) {
      const slice = targets.slice(i, i + 8);
      await Promise.all(
        slice.map(async (item) => {
          const customApi = await fetchCustomAtsOrAmazon("", item.url);
          const outcome = customApi
            ? { status: "OK" as const, description: customApi.description }
            : await inspectAndFetchJobPosting(item.url);
          if (outcome.status === "CLOSED") {
            const { error: closeErr } = await supabase
              .from("verified_jobs")
              .update({ is_active: false, last_verified_at: new Date().toISOString() })
              .eq("id", item.id);
            if (!closeErr) liveClosedIds.push(item.id);
          } else if (outcome.status === "OK" && !isPlaceholderDescription(outcome.description)) {
            const isMissingSalBatch = !item.salary_range || /^(salary not disclosed|not available|not specified|n\/a|none|salary not listed)$/i.test(String(item.salary_range).trim());
            const extractedSalary = isMissingSalBatch ? extractHydrationSalary(outcome.description) : null;
            const inferredType = inferJobType(null, item.title, outcome.description);
            const inferredSponsor = inferSponsorshipStatus(null, item.title, outcome.description, null);
            const inferredMode = normalizeWorkMode(null, item.title, outcome.description.slice(0, 600));
            const { error: updErr } = await supabase
              .from("verified_jobs")
              .update({
                description: outcome.description,
                job_type: inferredType,
                sponsorship_status: inferredSponsor,
                work_mode: inferredMode,
                last_verified_at: new Date().toISOString(),
                ...(extractedSalary ? { salary_range: extractedSalary } : {}),
              })
              .eq("id", item.id);
            if (!updErr) {
              updatedCount += 1;
              hydratedUpdates.push({
                id: item.id,
                description: outcome.description,
                salary_range: extractedSalary || item.salary_range || null,
              });
            }
          }
        })
      );
    }

    return NextResponse.json({
      ok: true,
      scanned: targets.length,
      updated: updatedCount,
      closed: storedClosedIds.length + liveClosedIds.length,
      closedIds: [...storedClosedIds, ...liveClosedIds],
      hydratedUpdates,
      remainingPlaceholders: Math.max(0, allPlaceholders.length - targets.length),
    });
  } catch (err: any) {
    return NextResponse.json({ ok: true, skipped: true, scanned: 0, updated: 0, closed: 0, closedIds: [], hydratedUpdates: [], remainingPlaceholders: 0, error: err?.message || "Hydration skipped" }, { status: 200 });
  }
}
