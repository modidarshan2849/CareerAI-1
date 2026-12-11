import { NextRequest, NextResponse } from "next/server";

export const dynamic = "force-dynamic";

const KV_RELIABILITY_KEY = "ops:reliability:latest";

export interface ReliabilityProbeResult {
  measuredAt: string;
  origin: string;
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

export async function GET() {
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
    return NextResponse.json({
      ok: true,
      targetPct: 99.9,
      latest,
      utcNow: new Date().toISOString(),
    });
  } catch (err: any) {
    return NextResponse.json(
      { ok: false, error: err?.message || "Failed to load reliability probe" },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const total = Math.min(200, Math.max(20, Number(body?.totalRequests) || 80));
    const concurrency = Math.min(10, Math.max(2, Number(body?.concurrency) || 5));
    const origin = new URL(req.url).origin;

    const endpoints = [
      { name: "/api/jobs/verified?page=0&limit=500", url: `${origin}/api/jobs/verified?page=0&limit=500`, ok: [200] },
      { name: "/api/jobs/verified?page=1&limit=500", url: `${origin}/api/jobs/verified?page=1&limit=500`, ok: [200] },
      { name: "/dashboard", url: `${origin}/dashboard`, ok: [200] },
      { name: "/favicon.ico", url: `${origin}/favicon.ico`, ok: [200, 307] },
    ];

    const latencies: number[] = [];
    let passed = 0;
    let failed = 0;
    const statusCounts: Record<string, number> = {};
    const failoverLanes: Record<string, number> = {};
    const epStats = endpoints.map((e) => ({ name: e.name, passed: 0, total: 0 }));

    let nextIdx = 0;
    const tStart = performance.now();

    async function worker() {
      while (nextIdx < total) {
        const i = nextIdx++;
        const epIdx = i % endpoints.length;
        const ep = endpoints[epIdx];
        epStats[epIdx].total++;
        const t0 = performance.now();
        try {
          const res = await fetch(ep.url, {
            redirect: "manual",
            headers: { "User-Agent": "CareerAI-Reliability-Probe/1.0" },
          });
          latencies.push(performance.now() - t0);
          const codeKey = String(res.status);
          statusCounts[codeKey] = (statusCounts[codeKey] || 0) + 1;
          const lane = res.headers.get("x-careerai-failover-lane");
          if (lane) failoverLanes[lane] = (failoverLanes[lane] || 0) + 1;
          if (ep.ok.includes(res.status)) {
            passed++;
            epStats[epIdx].passed++;
          } else {
            failed++;
          }
        } catch {
          latencies.push(performance.now() - t0);
          statusCounts["NETWORK_ERR"] = (statusCounts["NETWORK_ERR"] || 0) + 1;
          failed++;
        }
      }
    }

    await Promise.all(Array.from({ length: concurrency }, () => worker()));
    const elapsedSec = Number(((performance.now() - tStart) / 1000).toFixed(2));

    latencies.sort((a, b) => a - b);
    const pctVal = (p: number) =>
      Number((latencies[Math.min(latencies.length - 1, Math.floor(latencies.length * p))] || 0).toFixed(1));
    const accuracyPct = Number(((passed / total) * 100).toFixed(2));

    const result: ReliabilityProbeResult = {
      measuredAt: new Date().toISOString(),
      origin,
      totalRequests: total,
      concurrency,
      passed,
      failed,
      accuracyPct,
      targetPct: 99.9,
      meetsTarget: accuracyPct >= 99.9,
      elapsedSec,
      latencyMs: {
        p50: pctVal(0.5),
        p95: pctVal(0.95),
        p99: pctVal(0.99),
      },
      statusCounts,
      failoverLanes,
      endpointBreakdown: epStats.map((e) => ({
        ...e,
        accuracyPct: e.total > 0 ? Number(((e.passed / e.total) * 100).toFixed(2)) : 0,
      })),
    };

    const kv = await getKvBinding();
    if (kv && typeof kv.put === "function") {
      await kv.put(KV_RELIABILITY_KEY, JSON.stringify(result)).catch(() => {});
    }

    return NextResponse.json({ ok: true, latest: result });
  } catch (err: any) {
    return NextResponse.json(
      { ok: false, error: err?.message || "Reliability probe failed" },
      { status: 500 }
    );
  }
}
