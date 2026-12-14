export const dynamic = "force-dynamic";
import { createClient } from "@/lib/supabase/server";
import { NextRequest, NextResponse } from "next/server";

export async function GET() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { data, error } = await supabase
    .from("user_preferences")
    .select("*")
    .eq("user_id", user.id)
    .maybeSingle();

  if (error) {
    if (error.code === "42501" || String(error.message || "").includes("403")) {
      return NextResponse.json({ preferences: null });
    }
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ preferences: data ? { ...data, target_titles: data.target_titles ?? data.target_roles ?? [], work_modes: data.work_modes ?? data.preferred_work_modes ?? [] } : null });
}

export async function POST(request: NextRequest) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = await request.json();
  const { target_titles, work_modes, min_salary, target_locations, country, work_status, hide_green_card } = body;

  const normalizedCountry = String(country || "").trim().toUpperCase() === "GB" ? "GB" : "US";
  const basePayload: Record<string, any> = {
    user_id: user.id,
    target_titles: Array.isArray(target_titles) ? target_titles : [],
    work_modes: Array.isArray(work_modes) ? work_modes : ["remote", "hybrid"],
    min_salary: Number(min_salary) || 100000,
    target_locations: Array.isArray(target_locations) ? target_locations : [],
    country: normalizedCountry,
    updated_at: new Date().toISOString(),
  };

  const extendedPayload = {
    ...basePayload,
    ...(work_status ? { work_status } : {}),
    ...(typeof hide_green_card === "boolean" ? { hide_green_card } : {}),
  };

  let { error } = await supabase.from("user_preferences").upsert(extendedPayload, { onConflict: "user_id" });
  if (error) {
    const retry = await supabase.from("user_preferences").upsert(basePayload, { onConflict: "user_id" });
    error = retry.error;
  }
  if (error) {
    const { country: _dropCountry, ...legacyPayload } = basePayload;
    const cleanedLocs = (legacyPayload.target_locations || []).filter((l: string) => !/^united kingdom$/i.test(l));
    if (normalizedCountry === "GB") cleanedLocs.push("United Kingdom");
    legacyPayload.target_locations = cleanedLocs;
    const legacyRetry = await supabase.from("user_preferences").upsert(legacyPayload, { onConflict: "user_id" });
    error = legacyRetry.error;
  }

  if (error) {
    const schemaAlignedPayload = {
      user_id: user.id,
      target_roles: Array.isArray(target_titles) ? target_titles : [],
      preferred_work_modes: Array.isArray(work_modes) ? work_modes : ["remote", "hybrid"],
      min_salary: Number(min_salary) || 100000,
      updated_at: new Date().toISOString(),
    };
    const schemaRetry = await supabase.from("user_preferences").upsert(schemaAlignedPayload, { onConflict: "user_id" });
    error = schemaRetry.error;
  }

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ success: true });
}
