import { hydrateFromKnownApis } from "@/lib/hydrateJobDetails";
import { isValidJobMetadata, resolveLinkedInRowToDirectAts, verifyLiveJobStatus } from "@/lib/jobValidator";
import { NextRequest, NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase/server";
import { extractSalaryRangeFromText, inspectAndFetchJobPosting, isPlaceholderDescription } from "@/lib/jobDescriptionExtractor";
import { CLOSED_POSTING_REGEX, ERROR_REDIRECT_URL_REGEX } from "@/lib/linkValidator";

export const dynamic = "force-dynamic";


async function tryHydrateRowWithApi(supabase: any, job: any): Promise<boolean> {
  if (!job?.id || !job?.url) return false;
  const apiData = await hydrateFromKnownApis(job.url);
  if (!apiData || !apiData.description || apiData.description.length < 220) return false;
  const patch: Record<string, any> = { description: apiData.description };
  if (apiData.salary_text && !job.salary_text) patch.salary_text = apiData.salary_text;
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
        return NextResponse.json({ ok: false, error: "Job not found" }, { status: 404 });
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
        const extractedSalary = !row.salary_range ? extractSalaryRangeFromText(outcome.description) : null;
        await supabase
          .from("verified_jobs")
          .update({
            description: outcome.description,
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

    // Batch mode across ALL active rows (no 800-row ceiling)
    const { data: activeRows, error: listErr } = await supabase
      .from("verified_jobs")
      .select("id, title, url, description, salary_range, score")
      .eq("is_active", true)
      .order("score", { ascending: false, nullsFirst: false })
      .limit(10000);

    if (listErr || !Array.isArray(activeRows)) {
      return NextResponse.json({ ok: false, error: listErr?.message || "Query failed" }, { status: 500 });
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
          const outcome = await inspectAndFetchJobPosting(item.url);
          if (outcome.status === "CLOSED") {
            const { error: closeErr } = await supabase
              .from("verified_jobs")
              .update({ is_active: false, last_verified_at: new Date().toISOString() })
              .eq("id", item.id);
            if (!closeErr) liveClosedIds.push(item.id);
          } else if (outcome.status === "OK" && !isPlaceholderDescription(outcome.description)) {
            const extractedSalary = !item.salary_range ? extractSalaryRangeFromText(outcome.description) : null;
            const { error: updErr } = await supabase
              .from("verified_jobs")
              .update({
                description: outcome.description,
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
    return NextResponse.json({ ok: false, error: err?.message || "Hydration failed" }, { status: 500 });
  }
}
