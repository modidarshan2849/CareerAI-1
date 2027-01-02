export const dynamic = "force-dynamic";
import { createClient } from "@/lib/supabase/server";
import { getUserProfileKv } from "@/lib/userProfileStore";
import { NextRequest, NextResponse } from "next/server";

const PREFS_KV_PREFIX = "user_preferences:v1:";
const NO_STORE_HEADERS = { "Cache-Control": "private, no-store, max-age=0" };
const PRIVILEGED_KEY_RX = /^(is_?pro|is_?admin|role|stripe_|subscription_|user_?id$|id$|billing_|plan_)/i;

function sanitizeUserPrefs(input: Record<string, any> | null | undefined): Record<string, any> {
  if (!input || typeof input !== "object") return {};
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(input)) {
    if (PRIVILEGED_KEY_RX.test(k)) continue;
    out[k] = v;
  }
  return out;
}

async function readPrefsFromKv(userId: string): Promise<Record<string, any> | null> {
  try {
    const kv = await getUserProfileKv();
    if (!kv) return null;
    const raw = await kv.get(PREFS_KV_PREFIX + userId);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch (err: any) {
    console.error("[api/preferences] KV read failed:", err?.message || err);
    return null;
  }
}

async function writePrefsToKv(userId: string, prefs: Record<string, any>): Promise<boolean> {
  try {
    const kv = await getUserProfileKv();
    if (!kv) return false;
    await kv.put(PREFS_KV_PREFIX + userId, JSON.stringify(prefs));
    return true;
  } catch (err: any) {
    console.error("[api/preferences] KV write failed:", err?.message || err);
    return false;
  }
}

function normalizePrefsOutput(
  dbData: Record<string, any> | null,
  kvData: Record<string, any> | null
): Record<string, any> | null {
  if (!dbData && !kvData) return null;
  const merged: Record<string, any> = {
    ...sanitizeUserPrefs(dbData),
    ...sanitizeUserPrefs(kvData),
  };
  const titles = merged.target_titles ?? merged.target_roles ?? [];
  const modes = merged.work_modes ?? merged.preferred_work_modes ?? [];
  const locs = merged.target_locations ?? [];
  const states = merged.preferred_states ?? merged.selected_states ?? [];
  return {
    ...merged,
    target_titles: Array.isArray(titles) ? titles : [],
    work_modes: Array.isArray(modes) ? modes : [],
    target_locations: Array.isArray(locs) ? locs : [],
    preferred_states: Array.isArray(states) ? states : [],
    country: String(merged.country || "").trim().toUpperCase() === "GB" ? "GB" : "US",
    is_pro: Boolean(dbData?.is_pro),
  };
}

export async function GET() {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401, headers: NO_STORE_HEADERS });
    }

    const kvData = await readPrefsFromKv(user.id);
    let dbData: Record<string, any> | null = null;
    try {
      const { data, error } = await supabase
        .from("user_preferences")
        .select("*")
        .eq("user_id", user.id)
        .maybeSingle();
      if (error) {
        if (error.code !== "42501" && !String(error.message || "").includes("403")) {
          console.warn("[api/preferences] DB read fallback to KV:", error.message);
        }
      } else if (data && typeof data === "object") {
        dbData = data as Record<string, any>;
      }
    } catch (err: any) {
      console.warn("[api/preferences] DB read exception:", err?.message || err);
    }

    const preferences = normalizePrefsOutput(dbData, kvData);
    return NextResponse.json(
      {
        preferences,
        source: kvData && dbData ? "kv+db" : kvData ? "kv" : dbData ? "db" : "empty",
      },
      { headers: NO_STORE_HEADERS }
    );
  } catch (err: any) {
    console.error("[api/preferences GET]", err?.message || err);
    return NextResponse.json({ preferences: null, source: "error" }, { status: 500, headers: NO_STORE_HEADERS });
  }
}

export async function POST(request: NextRequest) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401, headers: NO_STORE_HEADERS });
    }

    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return NextResponse.json({ error: "Invalid preferences payload" }, { status: 400, headers: NO_STORE_HEADERS });
    }

    const existingKv = await readPrefsFromKv(user.id);
    const cleanIncoming = sanitizeUserPrefs(body as Record<string, any>);
    const mergedClean: Record<string, any> = {
      ...sanitizeUserPrefs(existingKv),
      ...cleanIncoming,
    };

    const rawCountry = mergedClean.country ?? "";
    const normalizedCountry = String(rawCountry).trim().toUpperCase() === "GB" ? "GB" : "US";
    const targetTitles = Array.isArray(mergedClean.target_titles) ? mergedClean.target_titles : [];
    const workModes = Array.isArray(mergedClean.work_modes) ? mergedClean.work_modes : ["remote", "hybrid"];
    const targetLocations = Array.isArray(mergedClean.target_locations) ? mergedClean.target_locations : [];
    const preferredStates = Array.isArray(mergedClean.preferred_states)
      ? mergedClean.preferred_states
      : Array.isArray(mergedClean.selected_states)
      ? mergedClean.selected_states
      : [];
    const minSalary = Number(mergedClean.min_salary) || 100000;
    const updatedAt = new Date().toISOString();

    const kvPayload: Record<string, any> = {
      ...mergedClean,
      target_titles: targetTitles,
      work_modes: workModes,
      target_locations: targetLocations,
      preferred_states: preferredStates,
      min_salary: minSalary,
      country: normalizedCountry,
      updated_at: updatedAt,
    };

    const storedInKv = await writePrefsToKv(user.id, kvPayload);

    // Best-effort mirror to Supabase user_preferences across legacy/current schemas
    const basePayload: Record<string, any> = {
      user_id: user.id,
      target_titles: targetTitles,
      work_modes: workModes,
      min_salary: minSalary,
      target_locations: targetLocations,
      country: normalizedCountry,
      updated_at: updatedAt,
    };
    const extendedPayload = {
      ...basePayload,
      ...(mergedClean.work_status ? { work_status: mergedClean.work_status } : {}),
      ...(typeof mergedClean.hide_green_card === "boolean" ? { hide_green_card: mergedClean.hide_green_card } : {}),
    };

    let dbError: any = null;
    try {
      let { error } = await supabase.from("user_preferences").upsert(extendedPayload, { onConflict: "user_id" });
      if (error) {
        error = (await supabase.from("user_preferences").upsert(basePayload, { onConflict: "user_id" })).error;
      }
      if (error) {
        const { country: _dropCountry, ...legacyPayload } = basePayload;
        const cleanedLocs = (legacyPayload.target_locations || []).filter((l: string) => !/^united kingdom$/i.test(l));
        if (normalizedCountry === "GB") cleanedLocs.push("United Kingdom");
        legacyPayload.target_locations = cleanedLocs;
        error = (await supabase.from("user_preferences").upsert(legacyPayload, { onConflict: "user_id" })).error;
      }
      if (error) {
        const schemaAlignedPayload = {
          user_id: user.id,
          target_roles: targetTitles,
          preferred_work_modes: workModes,
          min_salary: minSalary,
          updated_at: updatedAt,
        };
        error = (await supabase.from("user_preferences").upsert(schemaAlignedPayload, { onConflict: "user_id" })).error;
      }
      dbError = error;
      if (dbError) {
        console.warn("[api/preferences] DB mirror failed (KV status=" + storedInKv + "):", dbError.message);
      }
    } catch (err: any) {
      dbError = err;
      console.warn("[api/preferences] DB mirror exception:", err?.message || err);
    }

    if (!storedInKv && dbError) {
      return NextResponse.json(
        { error: String(dbError?.message || "Failed to save preferences") },
        { status: 500, headers: NO_STORE_HEADERS }
      );
    }

    return NextResponse.json(
      {
        success: true,
        storedInKv,
        dbSynced: !dbError,
        preferences: kvPayload,
      },
      { headers: NO_STORE_HEADERS }
    );
  } catch (err: any) {
    console.error("[api/preferences POST]", err?.message || err);
    return NextResponse.json(
      { error: String(err?.message || "Failed to save preferences") },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
