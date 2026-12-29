import fs from "node:fs";

const SITE = (process.env.NEXT_PUBLIC_SITE_URL || "https://careerai.careerai-intel.workers.dev").replace(/\/$/, "");
const HOST = new URL(SITE).host;
const KEY = "42e0f7bdb56d8bbbab8ebba0ac70e83c";
const KEY_LOC = `${SITE}/${KEY}.txt`;

async function main() {
  const res = await fetch(`${SITE}/sitemap.xml`, { signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error(`Sitemap fetch failed: HTTP ${res.status}`);
  const xml = await res.text();
  const urls = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]).slice(0, 500);
  if (!urls.length) throw new Error("No URLs found in sitemap.xml");

  const payload = { host: HOST, key: KEY, keyLocation: KEY_LOC, urlList: urls };
  const ping = await fetch("https://api.indexnow.org/indexnow", {
    method: "POST",
    headers: { "Content-Type": "application/json; charset=utf-8" },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(15000),
  });
  console.log({ host: HOST, submittedUrls: urls.length, status: ping.status, ok: ping.ok });
}

main().catch((e) => {
  console.error("IndexNow failed:", e.message);
  process.exit(1);
});
