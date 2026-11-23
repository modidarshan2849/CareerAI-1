export type LivenessStatus = "LIVE" | "CONFIRMED_CLOSED" | "TRANSIENT_ERROR";

export interface LivenessResult {
  status: LivenessStatus;
  reason: string;
}

const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const CLOSED_TEXT_RX =
  /(job has expired|no longer accepting applications|position has been filled|this job is no longer available|requisition is closed|this job announcement has closed|posting has closed|job not found|sorry, we couldn't find that job)/i;

export async function verifyJobLiveness(rawUrl: string): Promise<LivenessResult> {
  const url = String(rawUrl || "").trim();
  if (!url) return { status: "CONFIRMED_CLOSED", reason: "Empty URL" };

  try {
    const u = new URL(url);
    const host = u.hostname.toLowerCase();

    // 1. Greenhouse API-first verification
    const ghMatch = url.match(/greenhouse\.io\/([^/?#]+)\/jobs\/(\d+)/i);
    if (ghMatch) {
      const [, board, jobId] = ghMatch;
      const apiRes = await fetch(
        `https://boards-api.greenhouse.io/v1/boards/${board}/jobs/${jobId}`,
        { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(6000) }
      );
      if (apiRes.status === 200) return { status: "LIVE", reason: "Greenhouse API 200" };
      if (apiRes.status === 404 || apiRes.status === 410) {
        return { status: "CONFIRMED_CLOSED", reason: `Greenhouse API ${apiRes.status}` };
      }
      return { status: "TRANSIENT_ERROR", reason: `Greenhouse API ${apiRes.status}` };
    }

    // 2. Lever API-first verification
    const leverMatch = url.match(/jobs\.lever\.co\/([^/?#]+)\/([a-f0-9-]{8,})/i);
    if (leverMatch) {
      const [, company, jobId] = leverMatch;
      const apiRes = await fetch(
        `https://api.lever.co/v0/postings/${company}/${jobId}`,
        { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(6000) }
      );
      if (apiRes.status === 200) return { status: "LIVE", reason: "Lever API 200" };
      if (apiRes.status === 404 || apiRes.status === 410) {
        return { status: "CONFIRMED_CLOSED", reason: `Lever API ${apiRes.status}` };
      }
      return { status: "TRANSIENT_ERROR", reason: `Lever API ${apiRes.status}` };
    }

    // 3. Standard HTTP + closed-text check (Workday, iCIMS, USAJOBS, Ashby, company portals)
    const res = await fetch(url, {
      headers: { "User-Agent": UA, Accept: "text/html,application/xhtml+xml" },
      redirect: "follow",
      signal: AbortSignal.timeout(7000),
    });

    if (res.status === 404 || res.status === 410) {
      return { status: "CONFIRMED_CLOSED", reason: `HTTP ${res.status}` };
    }
    if (res.status === 403 || res.status === 429 || res.status >= 500) {
      return { status: "TRANSIENT_ERROR", reason: `HTTP ${res.status}` };
    }
    if (!res.ok) {
      return { status: "TRANSIENT_ERROR", reason: `HTTP ${res.status}` };
    }

    const html = await res.text();
    if (CLOSED_TEXT_RX.test(html)) {
      return { status: "CONFIRMED_CLOSED", reason: "Closed text detected" };
    }

    // USAJOBS redirects closed jobs to search or shows closed banner
    if (host.endsWith("usajobs.gov") && /\/search/i.test(res.url)) {
      return { status: "CONFIRMED_CLOSED", reason: "USAJOBS redirected to search" };
    }

    return { status: "LIVE", reason: "HTTP 200 verified" };
  } catch (err: unknown) {
    const name = err instanceof Error ? err.name : "NetworkError";
    return { status: "TRANSIENT_ERROR", reason: name };
  }
}
