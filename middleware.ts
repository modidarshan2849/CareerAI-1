import { NextResponse, type NextRequest } from "next/server";

const ALLOWED_BOTS =
  /googlebot|google-inspectiontool|google-extended|google-cloudvertexbot|gemini-deep-research|bingbot|applebot|duckduckbot|duckassistbot|slurp|bravebot|perplexitybot|perplexity-user|oai-searchbot|chatgpt-user|gptbot|claudebot|claude-web|claude-searchbot|claude-user|anthropic-ai|amazonbot|meta-externalagent|linkedinbot|twitterbot/i;

const BLOCKED_SCRAPERS =
  /curl\/|python-requests|python-urllib|scrapy|httpclient|go-http-client|java\/|wget\/|headlesschrome|puppeteer|playwright|phantomjs|mechanize|aiohttp|node-fetch|undici/i;

const ipWindowMap = new Map<string, { count: number; resetAt: number }>();

function getClientIp(request: NextRequest): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0].trim();
  const realIp = request.headers.get("x-real-ip");
  if (realIp) return realIp.trim();
  return "unknown";
}

export function middleware(request: NextRequest) {
  const cfCountry = (request.headers.get("cf-ipcountry") || request.headers.get("x-vercel-ip-country") || "").toUpperCase();
  const nextHeaders = new Headers(request.headers);
  if (cfCountry) nextHeaders.set("x-user-country", cfCountry);
  const mwPath = request.nextUrl?.pathname || "";
  const hasAuthCookie = request.cookies.getAll().some((c) => Boolean(c.value) && (/^sb-[a-z0-9_-]+-auth-token(?:\.\d+)?$/i.test(c.name) || c.name === "sb-access-token" || c.name === "careerai_session"));
  const hasAuthHeader = (request.headers.get("authorization") || "").startsWith("Bearer ");
  const isInternalGate = request.headers.get("x-health-gate") === "1" || request.headers.get("x-cloudflare-cron") === "1";
  if ((mwPath.startsWith("/api/jobs/verified") || mwPath === "/dashboard" || mwPath.startsWith("/dashboard/")) && !hasAuthCookie && !hasAuthHeader && !isInternalGate) {
    nextHeaders.set("x-careerai-preview-only", "1");
  }
  if (request.nextUrl?.pathname?.endsWith(".html") && request.nextUrl?.pathname?.includes("google")) return NextResponse.next({ request: { headers: nextHeaders } });
  if (request.nextUrl?.pathname?.startsWith("/api/cron/") || request.headers.get("x-cloudflare-cron") === "1") return NextResponse.next({ request: { headers: nextHeaders } });
  const { pathname, hostname } = request.nextUrl;

  if (
    pathname.startsWith("/_next") ||
    pathname.startsWith("/api/tarpit") ||
    pathname.startsWith("/api/stripe/webhook") ||
    pathname === "/robots.txt" ||
    pathname === "/sitemap.xml" ||
    pathname === "/llms.txt" ||
    pathname === "/ads.txt" ||
    pathname.startsWith("/google") ||
    request.headers.get("rsc") === "1" ||
    request.headers.get("next-router-prefetch") === "1" ||
    request.headers.get("purpose") === "prefetch"
  ) {
    return NextResponse.next({ request: { headers: nextHeaders } });
  }

  // Automatic 301 redirect from workers.dev to custom .com once NEXT_PUBLIC_SITE_URL is updated
  const configuredSiteUrl = (process.env.NEXT_PUBLIC_SITE_URL || "").replace(/\/$/, "");
  const reqHost = (request.headers.get("host") || "").toLowerCase();
  if (
    configuredSiteUrl.startsWith("https://") &&
    !configuredSiteUrl.includes("workers.dev") &&
    reqHost.endsWith(".workers.dev") &&
    !pathname.startsWith("/api/cron") &&
    !pathname.startsWith("/api/admin")
  ) {
    const targetUrl = new URL(pathname + request.nextUrl.search, configuredSiteUrl);
    return NextResponse.redirect(targetUrl, 301);
  }

  const ua = request.headers.get("user-agent") || "";

  if (ALLOWED_BOTS.test(ua)) {
    return NextResponse.next({ request: { headers: nextHeaders } });
  }

  const hasBearerAuth = (request.headers.get("authorization") || "").startsWith("Bearer ");
  const isHealthGate = request.headers.get("x-health-gate") === "1" || request.headers.get("x-cloudflare-cron") === "1";
  const isHealGates = pathname === "/api/admin/heal-gates" || pathname.startsWith("/api/admin/heal-gates/") || pathname === "/api/admin/reliability-probe" || pathname.startsWith("/api/admin/reliability-probe/");

  if (
    !hasBearerAuth &&
    !isHealthGate &&
    !isHealGates &&
    (pathname.startsWith("/jobs") || pathname.startsWith("/roles") || pathname.startsWith("/locations") || pathname.startsWith("/visa") || pathname.startsWith("/api") || pathname.startsWith("/search")) &&
    (!ua || BLOCKED_SCRAPERS.test(ua))
  ) {
    return NextResponse.rewrite(new URL("/api/tarpit", request.url));
  }

  // Skip IP burst throttling on local development hosts
  if (hostname === "localhost" || hostname === "127.0.0.1") {
    return NextResponse.next({ request: { headers: nextHeaders } });
  }

  if (!isHealthGate && !hasBearerAuth && !isHealGates && (pathname.startsWith("/jobs") || pathname.startsWith("/roles") || pathname.startsWith("/locations") || pathname.startsWith("/visa") || pathname.startsWith("/guides") || pathname.startsWith("/api"))) {
    const ip = getClientIp(request);
    if (ip !== "unknown") {
      const now = Date.now();
      const isAppApi =
        pathname.startsWith("/api/profile") ||
        pathname.startsWith("/api/preferences") ||
        pathname.startsWith("/api/ai/") ||
        pathname.startsWith("/api/resume/") ||
        pathname.startsWith("/api/applications") ||
        pathname.startsWith("/api/jobs/interact") ||
        pathname.startsWith("/api/jobs/view") ||
        pathname.startsWith("/api/admin/");
      const bucket = pathname.startsWith("/api/jobs/verified")
        ? "verified"
        : isAppApi && hasAuthCookie
        ? "authed_api"
        : pathname.startsWith("/api/")
        ? "api"
        : "page";
      const bucketKey = `${ip}:${bucket}`;
      const entry = ipWindowMap.get(bucketKey);
      if (!entry || now > entry.resetAt) {
        ipWindowMap.set(bucketKey, { count: 1, resetAt: now + 60_000 });
      } else {
        entry.count += 1;
        const maxPerMinute =
          bucket === "verified" ? 1200 : bucket === "authed_api" ? 600 : 180;
        if (entry.count > maxPerMinute) {
          return NextResponse.rewrite(new URL("/api/tarpit", request.url));
        }
      }
    }
  }

  return NextResponse.next({ request: { headers: nextHeaders } });
}

export const config = {
  matcher: ["/jobs/:path*", "/roles/:path*", "/locations/:path*", "/visa/:path*", "/guides/:path*", "/search/:path*", "/api/:path*"]
};
