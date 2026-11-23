export interface ValidationResult {
  valid: boolean;
  status: number;
  finalUrl: string;
  reason?: string;
}

const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

export const CLOSED_POSTING_REGEX =
  /\b(position\s+(?:is\s+)?no\s+longer\s+accepted|no\s+longer\s+accepted|no\s+longer\s+accepting\s+applications|not\s+accepting\s+applications|this\s+(?:job|position|role|posting|requisition)\s+(?:is\s+no\s+longer\s+available|has\s+been\s+(?:closed|filled)|has\s+expired|does\s+not\s+exist|doesn['’]t\s+exist)|job\s+(?:is\s+no\s+longer\s+available|not\s+found|has\s+expired|does\s+not\s+exist|doesn['’]t\s+exist)|posting\s+(?:is\s+no\s+longer\s+available|has\s+expired|not\s+found)|requisition\s+(?:is\s+)?closed|job\s+requisition\s+is\s+not\s+available|position\s+(?:has\s+been\s+)?filled|sorry,\s+this\s+job\s+is\s+no\s+longer|sorry,\s+we\s+couldn['’]t\s+find|the\s+page\s+you\s+(?:are\s+looking\s+for|requested)\s+(?:could\s+not\s+be\s+found|doesn['’]t\s+exist|does\s+not\s+exist)|404\s+not\s+found)\b/i;

export const ERROR_REDIRECT_URL_REGEX =
  /(\/404\b|\/not-found\b|\/error\b|[?&](?:error|notfound|closed)=true)/i;

export async function validateJobUrl(url: string, timeoutMs: number = 4500): Promise<ValidationResult> {
  if (!url || !url.startsWith("http")) {
    return { valid: false, status: 400, finalUrl: url, reason: "INVALID_URL" };
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    const res = await fetch(url, {
      method: "GET",
      headers: {
        "User-Agent": UA,
        Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
      },
      signal: controller.signal,
      redirect: "follow",
    }).catch(() => null);

    clearTimeout(timer);

    if (!res) {
      return { valid: false, status: 504, finalUrl: url, reason: "TIMEOUT" };
    }

    const finalUrl = res.url || url;

    if (res.status === 404 || res.status === 410) {
      return { valid: false, status: res.status, finalUrl, reason: "HTTP_GONE" };
    }

    if (ERROR_REDIRECT_URL_REGEX.test(finalUrl)) {
      return { valid: false, status: 410, finalUrl, reason: "ERROR_REDIRECT" };
    }

    if (res.status === 403 || res.status === 429) {
      return { valid: true, status: res.status, finalUrl };
    }

    if (res.status >= 200 && res.status < 400) {
      const bodySample = await res.text().then((t) => t.slice(0, 32000)).catch(() => "");
      if (bodySample && CLOSED_POSTING_REGEX.test(bodySample)) {
        return {
          valid: false,
          status: 410,
          finalUrl,
          reason: "CLOSED_POSTING",
        };
      }
      return {
        valid: true,
        status: res.status,
        finalUrl,
      };
    }

    return { valid: false, status: res.status, finalUrl, reason: "HTTP_ERROR" };
  } catch {
    return { valid: false, status: 500, finalUrl: url, reason: "FETCH_ERROR" };
  }
}
