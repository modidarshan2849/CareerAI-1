import { isDirectJobLandingUrl } from "./jobValidator";

export type LivenessStatus = "LIVE" | "CONFIRMED_CLOSED" | "TRANSIENT_ERROR";

export interface LivenessResult {
  status: LivenessStatus;
  reason: string;
}

const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const CLOSED_TEXT_RX =
  /(not currently accepting applications|no longer accepting applications|job has expired|job posting has expired|position has been filled|position is no longer available|this job is no longer available|job you are looking for is no longer|job you are trying to apply for is no longer|no longer active|job could not be found|no longer open|requisition is closed|requisition has been closed|requisition is no longer|this job announcement has closed|posting has closed|job not found|sorry, we couldn't find that job)/i;

const GENERIC_REDIRECT_PATH_RX =
  /^\/?$|^\/(en(-us)?\/)?(careers?|jobs?|search-jobs|search-results|search|go)\/?$/i;

export async function verifyJobLiveness(rawUrl: string): Promise<LivenessResult> {
  const url = String(rawUrl || "").trim();
  if (!url) return { status: "CONFIRMED_CLOSED", reason: "Empty URL" };

  // 0. Reject board roots / non-requisition URLs across all ATS platforms
  if (!isDirectJobLandingUrl(url)) {
    return { status: "CONFIRMED_CLOSED", reason: "Non-requisition board root URL" };
  }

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

    // 3. Ashby API-first verification
    const ashbyMatch = url.match(/jobs\.ashbyhq\.com\/([^/?#]+)\/([a-f0-9-]{8,})/i);
    if (ashbyMatch) {
      const [, org, jobId] = ashbyMatch;
      const apiRes = await fetch(
        `https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(org)}`,
        { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(6000) }
      );
      if (apiRes.status === 200) {
        const data = await apiRes.json();
        const jobs = Array.isArray(data?.jobs) ? data.jobs : [];
        const stillOpen = jobs.some(
          (j: { id?: string; jobUrl?: string }) =>
            String(j?.id || "").toLowerCase() === jobId.toLowerCase() ||
            String(j?.jobUrl || "").toLowerCase().includes(jobId.toLowerCase())
        );
        return stillOpen
          ? { status: "LIVE", reason: "Ashby API posting active" }
          : { status: "CONFIRMED_CLOSED", reason: "Ashby posting no longer listed" };
      }
      if (apiRes.status === 404) {
        return { status: "CONFIRMED_CLOSED", reason: "Ashby board 404" };
      }
      return { status: "TRANSIENT_ERROR", reason: `Ashby API ${apiRes.status}` };
    }

    // 4. Workday CXS JSON API verification (prevents SPA empty-shell false positives)
    if (host.endsWith("myworkdayjobs.com")) {
      const tenant = host.split(".")[0];
      const cleanPath = u.pathname.replace(/^\/[a-z]{2}(?:-[A-Z]{2})?\//i, "/");
      const wdMatch = cleanPath.match(/^\/([^/]+)\/job\/(.+)$/i);
      if (wdMatch && tenant) {
        const [, site, jobRest] = wdMatch;
        const cxsUrl = `https://${host}/wday/cxs/${tenant}/${site}/job/${jobRest}`;
        const apiRes = await fetch(cxsUrl, {
          headers: { "User-Agent": UA, Accept: "application/json" },
          signal: AbortSignal.timeout(7000),
        });
        if (apiRes.status === 404 || apiRes.status === 410 || apiRes.status === 422) {
          return { status: "CONFIRMED_CLOSED", reason: `Workday CXS ${apiRes.status}` };
        }
        if (apiRes.status === 200) {
          const payload = await apiRes.json().catch(() => null);
          if (payload?.jobPostingInfo?.title) {
            return { status: "LIVE", reason: "Workday CXS 200 active" };
          }
          return { status: "CONFIRMED_CLOSED", reason: "Workday CXS missing jobPostingInfo" };
        }
        return { status: "TRANSIENT_ERROR", reason: `Workday CXS ${apiRes.status}` };
      }
    }

    // 5. Universal HTTP + redirect-collapse + soft-404 closed-text check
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

    try {
      const finalUrl = new URL(res.url);
      if (
        finalUrl.pathname !== u.pathname &&
        (GENERIC_REDIRECT_PATH_RX.test(finalUrl.pathname) ||
          (host.endsWith("usajobs.gov") && /\/search/i.test(finalUrl.pathname)))
      ) {
        return { status: "CONFIRMED_CLOSED", reason: `Redirected to index (${finalUrl.pathname})` };
      }
    } catch {
      // Ignore malformed final URL
    }

    const html = await res.text();
    if (CLOSED_TEXT_RX.test(html)) {
      return { status: "CONFIRMED_CLOSED", reason: "Closed text detected" };
    }

    return { status: "LIVE", reason: "HTTP 200 verified" };
  } catch (err: unknown) {
    const name = err instanceof Error ? err.name : "NetworkError";
    return { status: "TRANSIENT_ERROR", reason: name };
  }
}
