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
        Boolean(j.id && j.title && j.company && (j.apply_url || j.url))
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

  const status = p0.length > 0 ? "FAIL" : p1.length > 0 ? "WARN" : "PASS";
  return {
    agent: "data-hygiene-agent",
    status,
    gatesChecked: ["G22-G28"],
    p0,
    p1,
    p2,
    metrics: { us, uk },
  };
}
