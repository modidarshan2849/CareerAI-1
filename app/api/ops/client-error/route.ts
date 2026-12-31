import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";
const KV_CLIENT_ERRORS_KEY = "ops:client_errors:v1";

async function getKv(): Promise<any | null> {
  try {
    const { getCloudflareContext } = await import("@opennextjs/cloudflare");
    const kv = (getCloudflareContext({ async: false })?.env as any)?.JOBS_FAILOVER_KV;
    if (kv && typeof kv.get === "function") return kv;
  } catch {}
  const fallback = (globalThis as any)?.__env?.JOBS_FAILOVER_KV;
  return fallback && typeof fallback.get === "function" ? fallback : null;
}

export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return NextResponse.json({ ok: false, error: "invalid_payload" }, { status: 400 });
    }
    const kv = await getKv();
    if (!kv) return NextResponse.json({ ok: true, stored: false });

    const raw = await kv.get(KV_CLIENT_ERRORS_KEY);
    const list: any[] = raw ? JSON.parse(raw) : [];
    const entry = {
      kind: String((body as any).kind || "client_error").slice(0, 64),
      message: String((body as any).message || "").slice(0, 500),
      path: String((body as any).path || "").slice(0, 200),
      viewport: String((body as any).viewport || "").slice(0, 32),
      ua: String((body as any).ua || "").slice(0, 160),
      autoHealSuggested: Boolean((body as any).autoHealSuggested),
      ts: String((body as any).ts || new Date().toISOString()),
    };
    const next = [entry, ...list].slice(0, 100);
    await kv.put(KV_CLIENT_ERRORS_KEY, JSON.stringify(next), { expirationTtl: 60 * 60 * 24 * 7 });
    return NextResponse.json({ ok: true, stored: true, count: next.length });
  } catch {
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}
