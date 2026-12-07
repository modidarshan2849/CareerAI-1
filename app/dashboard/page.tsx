import React from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createServerClient } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";
import EnterpriseJobsDashboard, { JobRecord } from "@/components/EnterpriseJobsDashboard";

export const dynamic = "force-dynamic";

const FAST_COLUMNS = [
  "id",
  "req_id",
  "title",
  "company",
  "location",
  "url",
  "score",
  "is_remote",
  "miles_from_home",
  "work_mode",
  "zone",
  "sponsorship_status",
  "sponsorship_code",
  "posted_label",
  "last_date",
  "salary_range",
  "source",
  "is_active",
  "applied",
  "first_seen_at",
  "last_verified_at",
  "slug",
  "city",
  "state",
  "country_code",
  "experience_level",
  "date_posted",
  "job_type",
  "view_count",
  "country"
].join(",");

export default async function DashboardPage() {
  const supabaseUrl = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "";
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "";
  const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || anonKey;

  if (supabaseUrl && anonKey) {
    try {
      const cookieStore = await cookies();
      const authClient = createServerClient(supabaseUrl, anonKey, {
        cookies: {
          getAll() {
            return cookieStore.getAll();
          },
          setAll() {},
        },
      });
      const { data: { user } } = await authClient.auth.getUser();
      if (!user) {
        redirect("/register?next=/dashboard");
      }
    } catch (err: any) {
      if (err?.digest?.startsWith("NEXT_REDIRECT")) throw err;
    }
  }

  let initialJobs: JobRecord[] = [];

  if (supabaseUrl && supabaseKey) {
    try {
      const supabase = createClient(supabaseUrl, supabaseKey, {
        auth: { persistSession: false, autoRefreshToken: false },
        db: { schema: "public" }
      });

      const [usRes, gbRes] = await Promise.all([
        supabase
          .from("verified_jobs")
          .select(FAST_COLUMNS)
          .eq("is_active", true)
          .or("country_code.eq.US,country_code.eq.USA,country_code.is.null")
          .order("first_seen_at", { ascending: false, nullsFirst: false })
          .range(0, 999),
        supabase
          .from("verified_jobs")
          .select(FAST_COLUMNS)
          .eq("is_active", true)
          .eq("country_code", "GB")
          .order("first_seen_at", { ascending: false, nullsFirst: false })
          .range(0, 299),
      ]);
      if (usRes.error) console.error("Dashboard US fetch error:", usRes.error.message);
      if (gbRes.error) console.error("Dashboard GB fetch error:", gbRes.error.message);
      const seenIds = new Set<string>();
      const combined: JobRecord[] = [];
      for (const row of [...(usRes.data || []), ...(gbRes.data || [])]) {
        const id = String((row as any)?.id || "");
        if (id && !seenIds.has(id)) {
          seenIds.add(id);
          combined.push(row as unknown as JobRecord);
        }
      }
      initialJobs = combined;
    } catch (err) {
      console.error("Dashboard SSR query failed:", err);
    }
  }

  return <EnterpriseJobsDashboard initialJobs={initialJobs} />;
}
