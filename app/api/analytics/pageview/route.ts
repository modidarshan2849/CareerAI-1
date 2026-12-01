import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => null);
    const rawPath = String(body?.path || "/").trim().slice(0, 300);
    const visitorId = String(body?.visitorId || "").trim().slice(0, 120);
    const userId = body?.userId ? String(body.userId).trim().slice(0, 80) : null;
    const referrer = body?.referrer ? String(body.referrer).trim().slice(0, 400) : null;

    if (!visitorId || rawPath.startsWith("/admin")) {
      return NextResponse.json({ ok: true, skipped: true });
    }

    const supabaseUrl = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "";
    const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
    if (!supabaseUrl || !serviceKey) {
      return NextResponse.json({ ok: false, error: "Missing Supabase config" }, { status: 500 });
    }

    const sb = createClient(supabaseUrl, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const { error } = await sb.from("page_views").insert({
      path: rawPath || "/",
      visitor_id: visitorId,
      user_id: userId || null,
      referrer: referrer || null,
    });

    if (error) {
      return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
    }

    return NextResponse.json({ ok: true });
  } catch (err: unknown) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Failed to record pageview" },
      { status: 500 }
    );
  }
}
