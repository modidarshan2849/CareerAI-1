import type { SupabaseClient } from "@supabase/supabase-js";

export interface EgressGuardStatus {
  allowed: boolean;
  recentRuns24h: number;
  maxRuns24h: number;
  reason?: string;
}

/**
 * Plan B Egress Circuit Breaker:
 * Protects Supabase Free Tier (5 GB/month egress) by capping background cron
 * ingestion runs in any rolling 24h window so live users & SEO crawlers always have headroom.
 */
export async function checkCronEgressBudget(
  supabase: SupabaseClient,
  maxRuns24h = 36
): Promise<EgressGuardStatus> {
  try {
    const since24h = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const { count, error } = await supabase
      .from("ingestion_runs")
      .select("id", { count: "exact", head: true })
      .gte("started_at", since24h);

    if (error) {
      return { allowed: true, recentRuns24h: 0, maxRuns24h };
    }

    const recentRuns24h = count ?? 0;
    if (recentRuns24h >= maxRuns24h) {
      return {
        allowed: false,
        recentRuns24h,
        maxRuns24h,
        reason: `Plan B Egress Guard active: ${recentRuns24h}/${maxRuns24h} ingestion runs in last 24h; deferring background harvest to protect Supabase Free Tier quota.`,
      };
    }

    return { allowed: true, recentRuns24h, maxRuns24h };
  } catch {
    return { allowed: true, recentRuns24h: 0, maxRuns24h };
  }
}
