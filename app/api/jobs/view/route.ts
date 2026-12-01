import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => null);
    const jobId = String(body?.jobId || "").trim();
    if (!jobId) {
      return NextResponse.json({ error: "Missing jobId" }, { status: 400 });
    }

    const supabaseUrl = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "";
    const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
    if (!supabaseUrl || !serviceKey) {
      return NextResponse.json({ error: "Supabase credentials missing" }, { status: 500 });
    }

    const sb = createClient(supabaseUrl, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const { data: rpcCount, error: rpcErr } = await sb.rpc("increment_job_view_count", {
      p_job_id: jobId,
    });

    if (!rpcErr && typeof rpcCount === "number") {
      return NextResponse.json({ ok: true, jobId, view_count: rpcCount });
    }

    // Fallback if RPC is not deployed yet
    const { data: row } = await sb
      .from("verified_jobs")
      .select("view_count")
      .eq("id", jobId)
      .maybeSingle();

    const nextCount = Number(row?.view_count || 0) + 1;
    await sb.from("verified_jobs").update({ view_count: nextCount }).eq("id", jobId);

    return NextResponse.json({ ok: true, jobId, view_count: nextCount });
  } catch (err: unknown) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Failed to record job view" },
      { status: 500 }
    );
  }
}
