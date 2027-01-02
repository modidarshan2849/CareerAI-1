import { NextRequest, NextResponse } from "next/server";
import { authorizeAdminOrCron, NO_STORE_HEADERS } from "@/lib/adminRouteAuth";

export const dynamic = "force-dynamic";

const KV_RELIABILITY_KEY = "ops:reliability:latest";

export interface ReliabilityProbeResult {
  measuredAt: string;
  origin: string;
  source?: "browser-edge" | "cli-1000";
  totalRequests: number;
  concurrency: number;
  passed: number;
  failed: number;
  accuracyPct: number;
  targetPct: number;
  meetsTarget: boolean;
  elapsedSec: number;
  latencyMs: { p50: number; p95: number; p99: number };
  statusCounts: Record<string, number>;
  failoverLanes: Record<string, number>;
  endpointBreakdown: Array<{
    name: string;
    passed: number;
    total: number;
    accuracyPct: number;
  }>;
}

async function getKvBinding(): Promise<any | null> {
  try {
    const { getCloudflareContext } = await import("@opennextjs/cloudflare");
    const kv = (getCloudflareContext({ async: false })?.env as any)?.JOBS_FAILOVER_KV;
    if (kv && typeof kv.get === "function") return kv;
  } catch {}
  const fallback = (globalThis as any)?.__env?.JOBS_FAILOVER_KV;
  return fallback && typeof fallback.get === "function" ? fallback : null;
}

export async function GET(req: NextRequest) {
  const auth = await authorizeAdminOrCron(req, {
    allowCronToken: true,
    errorMessage: "Unauthorized: Admin session required.",
  });
  if (!auth.ok) return auth.response;

  try {
    const kv = await getKvBinding();
    let latest: ReliabilityProbeResult | null = null;
    if (kv) {
      const raw = await kv.get(KV_RELIABILITY_KEY).catch(() => null);
      if (raw) {
        try {
          latest = JSON.parse(raw);
        } catch {}
      }
    }
    return NextResponse.json(
      {
        ok: true,
        targetPct: 99.9,
        latest,
        utcNow: new Date().toISOString(),
      },
      { headers: NO_STORE_HEADERS }
    );
  } catch (err: any) {
    return NextResponse.json(
      { ok: false, error: err?.message || "Failed to load reliability probe" },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  const auth = await authorizeAdminOrCron(req, {
    allowCronToken: true,
    errorMessage: "Unauthorized: Admin session or bearer token required.",
  });
  if (!auth.ok) return auth.response;

  try {
    const body = await req.json().catch(() => ({}));
    const incoming = body?.result as ReliabilityProbeResult | undefined;
    if (!incoming || typeof incoming.totalRequests !== "number" || incoming.totalRequests <= 0) {
      return NextResponse.json(
        { ok: false, error: "Missing measured probe payload" },
        { status: 400 }
      );
    }

    const accuracyPct = Number(((incoming.passed / incoming.totalRequests) * 100).toFixed(2));
    const sanitized: ReliabilityProbeResult = {
      measuredAt: incoming.measuredAt || new Date().toISOString(),
      origin: String(incoming.origin || new URL(req.url).origin),
      source: incoming.source === "cli-1000" ? "cli-1000" : "browser-edge",
      totalRequests: Math.round(incoming.totalRequests),
      concurrency: Math.round(incoming.concurrency || 1),
      passed: Math.round(incoming.passed),
      failed: Math.round(incoming.failed),
      accuracyPct,
      targetPct: 99.9,
      meetsTarget: accuracyPct >= 99.9,
      elapsedSec: Number(incoming.elapsedSec || 0),
      latencyMs: {
        p50: Number(incoming.latencyMs?.p50 || 0),
        p95: Number(incoming.latencyMs?.p95 || 0),
        p99: Number(incoming.latencyMs?.p99 || 0),
      },
      statusCounts: incoming.statusCounts || {},
      failoverLanes: incoming.failoverLanes || {},
      endpointBreakdown: Array.isArray(incoming.endpointBreakdown) ? incoming.endpointBreakdown : [],
    };

    const kv = await getKvBinding();
    if (kv && typeof kv.put === "function") {
      await kv.put(KV_RELIABILITY_KEY, JSON.stringify(sanitized)).catch(() => {});
    }

    return NextResponse.json({ ok: true, latest: sanitized }, { headers: NO_STORE_HEADERS });
  } catch (err: any) {
    return NextResponse.json(
      { ok: false, error: err?.message || "Failed to save reliability probe" },
      { status: 500 }
    );
  }
}
