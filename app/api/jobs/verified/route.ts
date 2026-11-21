import { NextResponse } from 'next/server';
import { createServiceClient } from "@/lib/supabase/server";

export async function GET() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL;
  const supabaseKey =
    (process.env.SUPABASE_SERVICE_ROLE_KEY?.startsWith("eyJ")
      ? process.env.SUPABASE_SERVICE_ROLE_KEY
      : process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) || "";

  if (!supabaseUrl || !supabaseKey) {
    return NextResponse.json({ error: "Supabase credentials missing" }, { status: 500 });
  }

  const supabase = createServiceClient();
  const { data, error } = await supabase
    .from('verified_jobs')
    .select('*')
    .eq('is_active', true)
    .gte('score', 80)
    .order('score', { ascending: false })
    .order('first_seen_at', { ascending: false });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const now = Date.now();
  const enriched = (data || []).map((job, idx) => {
    const seenMs = job.first_seen_at ? Date.parse(job.first_seen_at) : now;
    const hoursOld = Math.max(1, Math.round((now - seenMs) / 3600000));
    return {
      ...job,
      rank: idx + 1,
      hours_old: hoursOld,
      is_under_24h: hoursOld <= 24,
      is_under_48h: hoursOld <= 48,
      is_expiring_soon: Boolean(job.last_date && /closes in [0-7]d|closing soon/i.test(job.last_date))
    };
  });

  return NextResponse.json(enriched);
}
