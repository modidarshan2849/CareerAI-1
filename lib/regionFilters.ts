export function isUkJob(job: { country?: string | null; location?: string | null; salary_range?: string | null }): boolean {
  const c = (job.country || "").trim().toUpperCase();
  if (c === "GB" || c === "UK" || c === "UNITED KINGDOM") return true;
  const loc = (job.location || "").toLowerCase();
  if (/\b(uk|united kingdom|london|manchester|birmingham|edinburgh|glasgow|bristol|leeds|cambridge, uk|oxford, uk)\b/.test(loc) || /,\s*gb\b/.test(loc)) {
    return true;
  }
  return false;
}

export function isUsOrRemoteUsJob(job: { country?: string | null; location?: string | null; salary_range?: string | null }): boolean {
  if (isUkJob(job)) return false;
  const sal = (job.salary_range || "").trim();
  if (/^[€£₹]/.test(sal)) return false;
  const loc = (job.location || "").toLowerCase();
  if (/\b(india|bengaluru|bangalore|hyderabad|pune|mumbai|ireland|dublin|singapore|germany|berlin|france|paris|canada|toronto|vancouver)\b/.test(loc)) {
    return false;
  }
  const c = (job.country || "").trim().toUpperCase();
  if (c && c !== "US" && c !== "USA" && c !== "UNITED STATES") return false;
  return true;
}
