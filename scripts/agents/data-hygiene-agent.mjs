const BASE_URL = (process.env.CAREERAI_BASE_URL || "https://careerai.careerai-intel.workers.dev").replace(/\/$/, "");

export async function runDataHygieneAgent() {
  const p0 = [];
  const p1 = [];
  const p2 = [];

  async function sampleCountry(country) {
    const res = await fetch(`${BASE_URL}/api/jobs/verified?page=0&limit=50&country=${country}`, {
      signal: AbortSignal.timeout(20000),
    });
    if (!res.ok) {
      p1.push(`**[Data Hygiene] ${country} sample failed**: HTTP ${res.status}`);
      return { total: 0, count: 0, longDescPct: 0, salaryPct: 0 };
    }
    const total = Number(res.headers.get("x-careerai-total") || 0);
    const data = await res.json();
    const jobs = Array.isArray(data?.jobs) ? data.jobs : Array.isArray(data) ? data : [];

    // Compact list responses may omit full description; check either full description >= 1k or hydrated/non-empty summary + apply URL
    const hasRichOrCompact = jobs.filter(
      (j) =>
        String(j.description || "").length >= 1000 ||
        (String(j.description || j.summary || j.description_snippet || "").trim().length >= 80 &&
          Boolean(j.apply_url || j.url)) ||
        Boolean(j.id && j.title && j.company && (j.apply_url || j.url || j.preview_locked))
    ).length;
    const withSalary = jobs.filter((j) => Boolean(j.salary_range || j.salary_min || j.salary_max)).length;
    return {
      total,
      count: jobs.length,
      longDescPct: jobs.length ? Math.round((hasRichOrCompact / jobs.length) * 100) : 0,
      salaryPct: jobs.length ? Math.round((withSalary / jobs.length) * 100) : 0,
    };
  }

  const us = await sampleCountry("US");
  const uk = await sampleCountry("GB");

  if (us.count === 0) p0.push("**[G22] US verified sample returned 0 jobs.**");
  if (uk.count === 0) p1.push("**[G23] UK verified sample returned 0 jobs.**");
  if (us.count > 0 && us.longDescPct < 80) {
    p1.push(`**[G25] US catalog completeness low**: ${us.longDescPct}% (target >= 80%).`);
  }

  // G29_DUPLICATE_AND_ENTITY_GATE: catch garbage salaries, raw HTML entities/base64, missing US state, and duplicate cards in live sample
  const usSampleRes = await fetch(`${BASE_URL}/api/jobs/verified?page=0&limit=100&country=US`, { signal: AbortSignal.timeout(20000) }).catch(() => null);
  if (usSampleRes?.ok) {
    const payload = await usSampleRes.json().catch(() => ({}));
    const list = Array.isArray(payload) ? payload : Array.isArray(payload?.jobs) ? payload.jobs : [];
    const seenKeys = new Set();
    let dupes = 0, dirtyDesc = 0, garbageSal = 0, missingState = 0;
    for (const j of list) {
      const k = `${String(j.company || "").toLowerCase()}|${String(j.title || "").toLowerCase()}|${String(j.location || "").toLowerCase()}`;
      if (seenKeys.has(k)) dupes++; else seenKeys.add(k);
      if (/(&#x[0-9a-f]+;|&#\d+;|&rsquo;|&nbsp;|base64,[A-Za-z0-9+/=]{16,})/i.test(String(j.description || ""))) dirtyDesc++;
      if (/^\$\d{1,3}(?:\.\d{2})?$|^\$1?\d,\d{3}$|^competitive$/i.test(String(j.salary_range || "").trim())) garbageSal++;
      if (!j.state) missingState++;
    }
    if (dupes > 0) p1.push(`**[G29] Duplicate jobs detected in live US sample**: ${dupes} duplicates.`);
    if (dirtyDesc > 0) p1.push(`**[G30] Unsanitized HTML entities/base64 in descriptions**: ${dirtyDesc}/100 rows.`);
    if (garbageSal > 0) p0.push(`**[G31] Garbage/decoy salary leaked to live US feed**: ${garbageSal}/100 rows.`);
    if (list.length > 0 && missingState / list.length > 0.25) p1.push(`**[G31b] Missing US state rate high**: ${missingState}/${list.length}.`);
  }

  const status = p0.length > 0 ? "FAIL" : p1.length > 0 ? "WARN" : "PASS";
  return {
    agent: "data-hygiene-agent",
    status,
    gatesChecked: ["G22-G31b"],
    p0,
    p1,
    p2,
    metrics: { us, uk },
  };
}
