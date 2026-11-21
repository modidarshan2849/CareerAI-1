import React from "react";
import { createClient } from "@supabase/supabase-js";
import EnterpriseJobsDashboard, { JobRecord } from "@/components/EnterpriseJobsDashboard";

export const dynamic = "force-dynamic";

function canonicalJobUrl(rawUrl?: string | null): string {
  if (!rawUrl) return "";
  try {
    const u = new URL(rawUrl.trim());
    const stripParams = [
      "gh_jid",
      "gh_src",
      "lever-source",
      "lever-origin",
      "ashby_jid",
      "utm_source",
      "utm_medium",
      "utm_campaign",
      "utm_term",
      "utm_content",
      "source",
      "src",
      "ref",
      "referrer",
      "jobid",
    ];
    for (const p of stripParams) u.searchParams.delete(p);
    const cleanPath = u.pathname.replace(/\/+$/, "").toLowerCase();
    const cleanSearch = u.searchParams.toString();
    return `${u.hostname.replace(/^www\./, "").toLowerCase()}${cleanPath}${cleanSearch ? `?${cleanSearch}` : ""}`;
  } catch {
    return rawUrl.trim().toLowerCase().replace(/\/+$/, "");
  }
}

function deduplicateJobs(rows: JobRecord[]): JobRecord[] {
  const seenUrls = new Set<string>();
  const seenKeys = new Set<string>();
  const unique: JobRecord[] = [];

  for (const row of rows) {
    const cUrl = canonicalJobUrl(row.url);
    const companyKey = (row.company || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
    const reqKey = (row.req_id || "").toLowerCase().trim();
    const titleKey = (row.title || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
    const locKey = (row.location || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

    const compositeKey =
      companyKey && reqKey && !/^(ext|gj|li|li-idx|wd)$/i.test(reqKey)
        ? `${companyKey}::req::${reqKey}`
        : `${companyKey}::${titleKey}::${locKey}`;

    if (cUrl && seenUrls.has(cUrl)) continue;
    if (companyKey && seenKeys.has(compositeKey)) continue;

    if (cUrl) seenUrls.add(cUrl);
    if (companyKey) seenKeys.add(compositeKey);
    unique.push(row);
  }

  return unique;
}

export default async function DashboardPage() {
  const supabaseUrl =
    process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL || "";
  const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "";

  let jobs: JobRecord[] = [];

  if (supabaseUrl && supabaseKey) {
    const supabase = createClient(supabaseUrl, supabaseKey, {
      auth: { persistSession: false, autoRefreshToken: false },
      db: { schema: "public" },
    });

    const rawRows: JobRecord[] = [];
    const pageSize = 1000;
    for (let offset = 0; offset < 20000; offset += pageSize) {
      const { data, error } = await supabase
        .from("verified_jobs")
        .select("*")
        .eq("is_active", true)
        .order("score", { ascending: false, nullsFirst: false })
        .order("last_verified_at", { ascending: false, nullsFirst: false })
        .range(offset, offset + pageSize - 1);

      if (error || !Array.isArray(data) || data.length === 0) break;
      rawRows.push(...(data as JobRecord[]));
      if (data.length < pageSize) break;
    }

    jobs = deduplicateJobs(rawRows);
  }

  return <EnterpriseJobsDashboard initialJobs={jobs} />;
}
