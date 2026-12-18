import { inferJobType, inferSponsorshipStatus, normalizeWorkMode } from "@/lib/jobHygiene";
import { fetchAtsPostingDetails, extractAtsSalaryRange } from "@/lib/atsDetailFetcher";
import { isValidJobMetadata, resolveLinkedInRowToDirectAts, verifyLiveJobStatus } from "@/lib/jobValidator";
import { NextRequest, NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase/server";
import { extractSalaryRangeFromText, inspectAndFetchJobPosting, isPlaceholderDescription } from "@/lib/jobDescriptionExtractor";
import { CLOSED_POSTING_REGEX, ERROR_REDIRECT_URL_REGEX } from "@/lib/linkValidator";
import { markJobsInactiveInFailoverKv } from "@/lib/jobsFailoverLane";

export const dynamic = "force-dynamic";

function isMissingSalary(val?: string | null): boolean {
  const s = String(val || "").trim();
  return !s || /^(salary not disclosed|not available|not specified|n\/a|none|salary not listed)$/i.test(s);
}

function extractHydrationSalary(text: string): string | null {
  if (!text) return null;
  return extractSalaryRangeFromText(text) || extractAtsSalaryRange(text);
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const jobId = body?.id ? String(body.id).trim() : "";
    const requestedIds: string[] = Array.isArray(body?.ids)
      ? body.ids.map((x: unknown) => String(x || "").trim()).filter(Boolean)
      : [];
    const forceClose = Boolean(body?.forceClose);
    const queryLimit = Number(req.nextUrl.searchParams.get("limit") || 0);
    // Default 15 keeps Cloudflare Workers Free Tier safely under the 50-subrequest ceiling
    const batchLimit = Math.min(Math.max(Number(body?.limit || queryLimit) || 15, 1), 100);
    const pruneStoredErrors = body?.pruneStoredErrors !== false;

    const supabase = createServiceClient();

    // Single-job on-demand check, hydration & sponsorship/salary enrichment
    if (jobId) {
      const { data: row, error } = await supabase
        .from("verified_jobs")
        .select("id, company, title, location, country_code, url, source, description, salary_range, sponsorship_status, job_type, work_mode, is_active")
        .eq("id", jobId)
        .maybeSingle();

      if (forceClose) {
        await supabase
          .from("verified_jobs")
          .update({ is_active: false, last_verified_at: new Date().toISOString() })
          .eq("id", jobId);
        await markJobsInactiveInFailoverKv([jobId]).catch(() => {});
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
        await markJobsInactiveInFailoverKv([row.id]).catch(() => {});
        return NextResponse.json({ ok: true, id: row.id, status: "CLOSED", closed: true, updated: true });
      }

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
          await markJobsInactiveInFailoverKv([row.id]).catch(() => {});
          return NextResponse.json({ ok: true, id: row.id, status: "CLOSED", closed: true, updated: true });
        }
        if (resolved.kind === "direct_ats" && resolved.directUrl) {
          activeUrl = resolved.directUrl;
          upgradedUrl = resolved.directUrl;
          upgradedSource = resolved.sourceLabel || "LinkedIn Direct ATS";
        }
      }

      // Already hydrated: verify status and re-check salary/sponsorship without re-fetching ATS text
      if (!isPlaceholderDescription(row.description) && String(row.description || "").trim().length >= 1000) {
        const liveCheck = await verifyLiveJobStatus(activeUrl);
        if (liveCheck.status === "CLOSED") {
          await supabase
            .from("verified_jobs")
            .update({ is_active: false, last_verified_at: new Date().toISOString() })
            .eq("id", row.id);
          await markJobsInactiveInFailoverKv([row.id]).catch(() => {});
          return NextResponse.json({ ok: true, id: row.id, status: "CLOSED", closed: true, updated: true });
        }
        const patch: Record<string, any> = {};
        if (upgradedUrl) patch.url = upgradedUrl;
        if (upgradedSource) patch.source = upgradedSource;
        const checkedSponsor = inferSponsorshipStatus(row.sponsorship_status, row.title, row.description, upgradedSource || row.source);
        if (checkedSponsor !== row.sponsorship_status && checkedSponsor !== "Not Specified") {
          patch.sponsorship_status = checkedSponsor;
        }
        if (isMissingSalary(row.salary_range)) {
          const foundSal = extractHydrationSalary(String(row.description || ""));
          if (foundSal) patch.salary_range = foundSal;
        }
        if (Object.keys(patch).length > 0) {
          patch.last_verified_at = new Date().toISOString();
          await supabase.from("verified_jobs").update(patch).eq("id", row.id);
        }
        return NextResponse.json({
          ok: true,
          id: row.id,
          status: "OK",
          description: row.description,
          salary_range: patch.salary_range || row.salary_range || null,
          sponsorship_status: patch.sponsorship_status || row.sponsorship_status || "Not Specified",
          job_type: row.job_type || null,
          work_mode: row.work_mode || null,
          url: upgradedUrl || activeUrl,
          source: upgradedSource || row.source,
          updated: Object.keys(patch).length > 0,
        });
      }

      // Placeholder description: hit fast generic ATS JSON API first, then HTML extractor
      const atsRes = await fetchAtsPostingDetails(row.company || "", activeUrl);
      if (atsRes.status === "CLOSED") {
        await supabase
          .from("verified_jobs")
          .update({ is_active: false, last_verified_at: new Date().toISOString() })
          .eq("id", row.id);
        await markJobsInactiveInFailoverKv([row.id]).catch(() => {});
        return NextResponse.json({ ok: true, id: row.id, status: "CLOSED", closed: true, updated: true });
      }

      const outcome =
        atsRes.status === "OK"
          ? { status: "OK" as const, description: atsRes.description, salary_range: atsRes.salary_range }
          : { ...(await inspectAndFetchJobPosting(activeUrl)), salary_range: null as string | null };

      if (outcome.status === "CLOSED") {
        await supabase
          .from("verified_jobs")
          .update({ is_active: false, last_verified_at: new Date().toISOString() })
          .eq("id", row.id);
        await markJobsInactiveInFailoverKv([row.id]).catch(() => {});
        return NextResponse.json({ ok: true, id: row.id, status: "CLOSED", closed: true, updated: true });
      }

      if (outcome.status === "OK" && !isPlaceholderDescription(outcome.description)) {
        const extractedSalary = isMissingSalary(row.salary_range)
          ? outcome.salary_range || extractHydrationSalary(outcome.description)
          : null;
        const inferredType = inferJobType(null, row.title, outcome.description);
        const inferredSponsor = inferSponsorshipStatus(null, row.title, outcome.description, upgradedSource || row.source);
        const inferredMode = normalizeWorkMode(row.work_mode, row.title, row.location || outcome.description.slice(0, 600));
        const validMeta = isValidJobMetadata({
          title: row.title || "",
          company: row.company || "",
          url: activeUrl,
          description: outcome.description,
        });
        const updatePayload: Record<string, any> = {
          description: outcome.description,
          job_type: inferredType,
          sponsorship_status: inferredSponsor,
          work_mode: inferredMode,
          last_verified_at: new Date().toISOString(),
          ...(upgradedUrl ? { url: upgradedUrl } : {}),
          ...(upgradedSource ? { source: upgradedSource } : {}),
          ...(extractedSalary ? { salary_range: extractedSalary } : {}),
          ...(!validMeta ? { is_active: false } : {}),
        };
        await supabase.from("verified_jobs").update(updatePayload).eq("id", row.id);
        if (!validMeta) {
          await markJobsInactiveInFailoverKv([row.id]).catch(() => {});
          return NextResponse.json({ ok: true, id: row.id, status: "CLOSED", closed: true, updated: true });
        }
        return NextResponse.json({
          ok: true,
          id: row.id,
          status: "OK",
          description: outcome.description,
          salary_range: extractedSalary || row.salary_range || null,
          sponsorship_status: inferredSponsor,
          job_type: inferredType,
          work_mode: inferredMode,
          url: upgradedUrl || activeUrl,
          source: upgradedSource || row.source,
          updated: true,
        });
      }

      return NextResponse.json({
        ok: true,
        id: row.id,
        status: "UNAVAILABLE",
        description: row.description || "",
        salary_range: row.salary_range || null,
        sponsorship_status: row.sponsorship_status || "Not Specified",
        updated: false,
      });
    }

    // Batch mode: query placeholders directly in Supabase (no blind cap)
    const placeholderFilter =
      "description.is.null,description.eq.,description.ilike.*Visit the direct employer*,description.ilike.*opportunity with*";

    const selectCols = "id, company, title, location, country_code, url, source, description, salary_range, work_mode, sponsorship_status";
    const fetchPoolSize = Math.min(Math.max(batchLimit * 4, 80), 200);

    const { data: queriedPlaceholders, error: listErr, count: totalPlaceholders } = await supabase
      .from("verified_jobs")
      .select(selectCols, { count: "exact" })
      .eq("is_active", true)
      .or(placeholderFilter)
      .not("url", "ilike", "%linkedin.com%")
      .order("first_seen_at", { ascending: false, nullsFirst: false })
      .limit(fetchPoolSize);

    if (listErr || !Array.isArray(queriedPlaceholders)) {
      return NextResponse.json(
        { ok: true, skipped: true, scanned: 0, updated: 0, closed: 0, closedIds: [], hydratedUpdates: [], remainingPlaceholders: 0, error: listErr?.message || "Query skipped" },
        { status: 200 }
      );
    }

    let requestedRows: any[] = [];
    if (requestedIds.length > 0) {
      const { data: reqData } = await supabase
        .from("verified_jobs")
        .select(selectCols)
        .eq("is_active", true)
        .in("id", requestedIds.slice(0, 20));
      if (Array.isArray(reqData)) requestedRows = reqData;
    }

    // Merge requestedIds ahead of US/GB ahead of GL so visible & US/UK placeholders hydrate first
    const seen = new Set<string>();
    const mergedCandidates: any[] = [];
    for (const r of [...requestedRows, ...queriedPlaceholders]) {
      const idStr = String(r?.id || "");
      if (!idStr || seen.has(idStr)) continue;
      seen.add(idStr);
      mergedCandidates.push(r);
    }

    let storedClosedIds: string[] = [];
    if (pruneStoredErrors) {
      storedClosedIds = mergedCandidates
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
    const allPlaceholders = mergedCandidates.filter((r) => {
      if (closedSet.has(r.id) || !r.url || !isPlaceholderDescription(r.description)) return false;
      try {
        const h = new URL(r.url).hostname.toLowerCase();
        if (h.includes("linkedin.com")) return false;
      } catch {}
      return true;
    });

    if (allPlaceholders.length === 0) {
      if (storedClosedIds.length > 0) {
        await markJobsInactiveInFailoverKv(storedClosedIds).catch(() => {});
      }
      return NextResponse.json(
        {
          ok: true,
          skipped: true,
          scanned: mergedCandidates.length,
          updated: 0,
          closed: storedClosedIds.length,
          closedIds: storedClosedIds,
          hydratedUpdates: [],
          remainingPlaceholders: 0,
        },
        { status: 200 }
      );
    }

    const reqSet = new Set(requestedIds);
    const prioritized = [
      ...allPlaceholders.filter((r) => reqSet.has(r.id)),
      ...allPlaceholders.filter((r) => !reqSet.has(r.id) && ["US", "GB", "UK"].includes(String(r.country_code || "").toUpperCase())),
      ...allPlaceholders.filter((r) => !reqSet.has(r.id) && !["US", "GB", "UK"].includes(String(r.country_code || "").toUpperCase())),
    ];
    const targets = prioritized.slice(0, batchLimit);

    let updatedCount = 0;
    const liveClosedIds: string[] = [];
    const hydratedUpdates: Array<{
      id: string;
      description: string;
      salary_range: string | null;
      sponsorship_status: string;
      job_type: string;
      work_mode: string;
    }> = [];

    for (let i = 0; i < targets.length; i += 6) {
      const slice = targets.slice(i, i + 6);
      await Promise.all(
        slice.map(async (item) => {
          const atsRes = await fetchAtsPostingDetails(item.company || "", item.url);
          if (atsRes.status === "CLOSED") {
            const { error: closeErr } = await supabase
              .from("verified_jobs")
              .update({ is_active: false, last_verified_at: new Date().toISOString() })
              .eq("id", item.id);
            if (!closeErr) liveClosedIds.push(item.id);
            return;
          }
          const outcome =
            atsRes.status === "OK"
              ? { status: "OK" as const, description: atsRes.description, salary_range: atsRes.salary_range }
              : { ...(await inspectAndFetchJobPosting(item.url)), salary_range: null as string | null };

          if (outcome.status === "CLOSED") {
            const { error: closeErr } = await supabase
              .from("verified_jobs")
              .update({ is_active: false, last_verified_at: new Date().toISOString() })
              .eq("id", item.id);
            if (!closeErr) liveClosedIds.push(item.id);
          } else if (outcome.status === "OK" && !isPlaceholderDescription(outcome.description)) {
            const extractedSalary = isMissingSalary(item.salary_range)
              ? outcome.salary_range || extractHydrationSalary(outcome.description)
              : null;
            const inferredType = inferJobType(null, item.title, outcome.description);
            const inferredSponsor = inferSponsorshipStatus(null, item.title, outcome.description, item.source);
            const inferredMode = normalizeWorkMode(item.work_mode, item.title, item.location || outcome.description.slice(0, 600));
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
                sponsorship_status: inferredSponsor,
                job_type: inferredType,
                work_mode: inferredMode,
              });
            }
          }
        })
      );
    }

    const allClosedIds = [...storedClosedIds, ...liveClosedIds];
    if (allClosedIds.length > 0) {
      await markJobsInactiveInFailoverKv(allClosedIds).catch(() => {});
    }

    const baseRemaining = typeof totalPlaceholders === "number" ? totalPlaceholders : allPlaceholders.length;
    return NextResponse.json({
      ok: true,
      scanned: targets.length,
      updated: updatedCount,
      closed: allClosedIds.length,
      closedIds: allClosedIds,
      hydratedUpdates,
      remainingPlaceholders: Math.max(0, baseRemaining - updatedCount - liveClosedIds.length),
    });
  } catch (err: any) {
    return NextResponse.json(
      { ok: true, skipped: true, scanned: 0, updated: 0, closed: 0, closedIds: [], hydratedUpdates: [], remainingPlaceholders: 0, error: err?.message || "Hydration skipped" },
      { status: 200 }
    );
  }
}
