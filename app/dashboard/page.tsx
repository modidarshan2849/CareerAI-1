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
  "description",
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

      for (let page = 0; page < 5; page++) {
        const from = page * 1000;
        const { data, error } = await supabase
          .from("verified_jobs")
          .select(FAST_COLUMNS)
          .eq("is_active", true)
          .order("first_seen_at", { ascending: false, nullsFirst: false })
          .range(from, from + 999);
        if (error) {
          console.error("Dashboard verified_jobs fetch error:", error.message);
          break;
        }
        if (!Array.isArray(data) || data.length === 0) break;
        initialJobs.push(...(data as unknown as JobRecord[]));
        if (data.length < 1000) break;
      }
    } catch (err) {
      console.error("Dashboard SSR query failed:", err);
    }
  }

  return <EnterpriseJobsDashboard initialJobs={initialJobs} />;
}
