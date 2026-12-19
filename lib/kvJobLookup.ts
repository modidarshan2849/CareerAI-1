import { createClient } from "@supabase/supabase-js";
import { extractJobIdFromSlug } from "@/lib/jobSlug";

const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL || "https://careerai.careerai-intel.workers.dev").replace(/\/$/, "");

function getServerSupabase() {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "";
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "";
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false } });
}

export async function loadCatalogJobsForSeo(country?: "US" | "GB", limit = 600): Promise<any[]> {
  const kvAny: any = (globalThis as any).__env?.JOBS_FAILOVER_KV || (process as any).env?.JOBS_FAILOVER_KV;
  if (kvAny && typeof kvAny.get === "function") {
    try {
      const raw = await kvAny.get("careerai:jobs_snapshot_v1");
      if (raw) {
        const parsed = typeof raw === "string" ? JSON.parse(raw) : raw;
        const arr = Array.isArray(parsed?.jobs) ? parsed.jobs : Array.isArray(parsed) ? parsed : [];
        if (arr.length > 0) {
          if (!country) return arr.slice(0, limit);
          return arr.filter((j: any) => {
            const cc = String(j.country_code || "").toUpperCase();
            const loc = String(j.location || "").toLowerCase();
            const isUk = cc === "GB" || cc === "UK" || /\b(united kingdom|\buk\b|london|england|scotland|wales|manchester|birmingham|edinburgh|glasgow|bristol|leeds)\b/i.test(loc);
            return country === "GB" ? isUk : !isUk;
          }).slice(0, limit);
        }
      }
    } catch {}
  }

  try {
    const qp = country ? `country=${country}&page=0&limit=${Math.min(limit, 500)}` : `page=0&limit=${Math.min(limit, 500)}`;
    const res = await fetch(`${siteUrl}/api/jobs/verified?${qp}`, {
      headers: { "x-health-gate": "1" },
      next: { revalidate: 3600 },
    });
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data) && data.length > 0) return data.slice(0, limit);
    }
  } catch {}

  const supabase = getServerSupabase();
  if (!supabase) return [];
  try {
    const { data } = await supabase
      .from("verified_jobs")
      .select("id, slug, title, company, location, country_code, salary_range, work_mode, is_remote, is_active, description, last_verified_at")
      .eq("is_active", true)
      .order("last_verified_at", { ascending: false })
      .limit(limit);
    return Array.isArray(data) ? data : [];
  } catch {
    return [];
  }
}

export async function findJobBySlugResilient(slug: string): Promise<any | null> {
  const jobId = extractJobIdFromSlug(slug);
  const supabase = getServerSupabase();
  if (supabase) {
    try {
      const { data } = await supabase
        .from("verified_jobs")
        .select("*")
        .eq("id", jobId)
        .maybeSingle();
      if (data) return data;
    } catch {}
  }

  const all = await loadCatalogJobsForSeo(undefined, 2500);
  const tail = slug.includes("-") ? slug.split("-").pop() || "" : "";
  return (
    all.find(
      (j: any) =>
        String(j?.id) === String(jobId) ||
        String(j?.slug || "") === slug ||
        (tail.length >= 6 && String(j?.id || "").startsWith(tail))
    ) || null
  );
}
