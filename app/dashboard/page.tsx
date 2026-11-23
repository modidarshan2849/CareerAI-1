import React from "react";
import { createClient } from "@supabase/supabase-js";
import EnterpriseJobsDashboard, { JobRecord } from "@/components/EnterpriseJobsDashboard";
import { deduplicateJobRows } from "@/lib/jobDeduplication";
import { isValidJobMetadata } from "@/lib/jobValidator";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const supabaseUrl =
    process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL || "";
  const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "";

  let jobs: JobRecord[] = [];

  if (supabaseUrl && supabaseKey) {
    const supabase = createClient(supabaseUrl, supabaseKey, {
      auth: { persistSession: false, autoRefreshToken: false },
      db: { schema: "public" },
      global: {
        fetch: (input, init) => fetch(input, { ...init, cache: "no-store" }),
      },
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

    jobs = deduplicateJobRows(rawRows).filter((r) => isValidJobMetadata(r).valid);
  }

  return <EnterpriseJobsDashboard initialJobs={jobs} />;
}
