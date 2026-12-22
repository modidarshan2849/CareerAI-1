const SITE_URL = (process.env.SITE_URL || "https://careerai.careerai-intel.workers.dev").replace(/\/$/, "");

async function checkSlice(country) {
  const url = `${SITE_URL}/api/jobs/verified?country=${encodeURIComponent(country)}&limit=100`;
  const res = await fetch(url, { signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error(`${country} slice HTTP ${res.status}`);
  const data = await res.json();
  const jobs = Array.isArray(data?.jobs) ? data.jobs : Array.isArray(data) ? data : [];
  const bad = [];
  for (const j of jobs) {
    const sal = String(j.salary_range || "");
    const loc = String(j.location || "");
    if (/(?:£{2,}|€{2,}|\${2,})/.test(sal)) bad.push({ id: j.id, reason: "stacked_currency", sal });
    if (country === "GB" && /€/.test(sal)) bad.push({ id: j.id, reason: "eur_in_gb", sal });
    if (country === "US" && /£/.test(sal) && !/\b(uk|united kingdom|london)\b/i.test(loc)) bad.push({ id: j.id, reason: "gbp_in_us", sal });
    if (j.is_active === false) bad.push({ id: j.id, reason: "inactive_in_shard" });
  }
  console.log(`CANARY ${country}: checked=${jobs.length} violations=${bad.length}`);
  if (bad.length > 0) {
    console.error(bad.slice(0, 10));
    process.exitCode = 1;
  }
}

await checkSlice("US");
await checkSlice("GB");
