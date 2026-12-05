const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL || "https://careerai.careerai-intel.workers.dev").replace(/\/$/, "");

/**
 * Deterministic 32-char hex IndexNow key (overridable via INDEXNOW_KEY env var).
 */
export function getIndexNowKey(): string {
  if (process.env.INDEXNOW_KEY && /^[a-zA-Z0-9-]{8,128}$/.test(process.env.INDEXNOW_KEY)) {
    return process.env.INDEXNOW_KEY;
  }
  return "8f4b2c91e7a34d60b5c81920f3e7a4d2";
}

export async function pingIndexNow(urls: string[]): Promise<{ ok: boolean; submitted: number; status?: number }> {
  const uniqueUrls = Array.from(
    new Set(
      urls
        .filter((u) => typeof u === "string" && u.startsWith(SITE_URL))
        .slice(0, 100)
    )
  );
  if (uniqueUrls.length === 0) {
    return { ok: true, submitted: 0 };
  }

  const key = getIndexNowKey();
  const host = new URL(SITE_URL).host;

  try {
    const res = await fetch("https://api.indexnow.org/indexnow", {
      method: "POST",
      headers: { "Content-Type": "application/json; charset=utf-8" },
      body: JSON.stringify({
        host,
        key,
        keyLocation: `${SITE_URL}/indexnow-key.txt`,
        urlList: uniqueUrls,
      }),
    });
    return { ok: res.ok, submitted: uniqueUrls.length, status: res.status };
  } catch {
    return { ok: false, submitted: 0 };
  }
}
