export interface DeduplicableJob {
  id?: string | number | null;
  company?: string | null;
  title?: string | null;
  location?: string | null;
  req_id?: string | null;
  url?: string | null;
  score?: number | null;
  description?: string | null;
  last_verified_at?: string | null;
  updated_at?: string | null;
  first_seen_at?: string | null;
}

const STRIP_QUERY_PARAMS = new Set([
  "gh_src",
  "lever-source",
  "lever-origin",
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_term",
  "utm_content",
  "source",
  "src",
  "ref",
  "referrer",
  "fbclid",
  "gclid",
]);

const PLACEHOLDER_REQ_IDS = new Set([
  "",
  "ext",
  "gj",
  "li",
  "li-idx",
  "wd",
  "n/a",
  "na",
  "none",
  "null",
  "undefined",
]);

export function normalizeTextKey(value?: string | null): string {
  return (value || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export function canonicalizeJobUrl(rawUrl?: string | null): string {
  if (!rawUrl) return "";
  const trimmed = rawUrl.trim();
  if (!trimmed) return "";

  try {
    const parsed = new URL(trimmed);
    const keysToDelete: string[] = [];
    parsed.searchParams.forEach((_, key) => {
      if (STRIP_QUERY_PARAMS.has(key.toLowerCase())) {
        keysToDelete.push(key);
      }
    });
    for (const key of keysToDelete) {
      parsed.searchParams.delete(key);
    }

    const sortedParams = new URLSearchParams();
    Array.from(parsed.searchParams.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .forEach(([k, v]) => sortedParams.append(k, v));

    const host = parsed.hostname.replace(/^www\./i, "").toLowerCase();
    const path = parsed.pathname.replace(/\/+$/, "").toLowerCase();
    const query = sortedParams.toString();

    return `${host}${path}${query ? `?${query}` : ""}`;
  } catch {
    return trimmed
      .toLowerCase()
      .replace(/^https?:\/\//, "")
      .replace(/^www\./, "")
      .split("?")[0]
      .replace(/\/+$/, "");
  }
}

export function buildJobDedupeKey(job: DeduplicableJob): string {
  const companyKey = normalizeTextKey(job.company);
  const rawReq = (job.req_id || "").trim().toLowerCase();
  if (companyKey && !PLACEHOLDER_REQ_IDS.has(rawReq)) {
    return `${companyKey}::req::${rawReq}`;
  }
  const titleKey = normalizeTextKey(job.title);
  const locKey = normalizeTextKey(job.location);
  return `${companyKey}::${titleKey}::${locKey}`;
}

function parseTimestampMs(value?: string | null): number {
  if (!value) return 0;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : 0;
}

export function preferHigherQualityJob<T extends DeduplicableJob>(existing: T, candidate: T): T {
  const existingScore = typeof existing.score === "number" ? existing.score : -1;
  const candidateScore = typeof candidate.score === "number" ? candidate.score : -1;
  if (candidateScore !== existingScore) {
    return candidateScore > existingScore ? candidate : existing;
  }

  const existingTs = Math.max(
    parseTimestampMs(existing.last_verified_at),
    parseTimestampMs(existing.updated_at)
  );
  const candidateTs = Math.max(
    parseTimestampMs(candidate.last_verified_at),
    parseTimestampMs(candidate.updated_at)
  );
  if (candidateTs !== existingTs) {
    return candidateTs > existingTs ? candidate : existing;
  }

  const existingDescLen = (existing.description || "").length;
  const candidateDescLen = (candidate.description || "").length;
  return candidateDescLen > existingDescLen ? candidate : existing;
}

export function deduplicateJobRows<T extends DeduplicableJob>(rows: T[]): T[] {
  const winners: T[] = [];
  const urlToIndex = new Map<string, number>();
  const keyToIndex = new Map<string, number>();
  const titleLocToIndex = new Map<string, number>();

  for (const row of rows) {
    const cUrl = canonicalizeJobUrl(row.url);
    const compKey = buildJobDedupeKey(row);
    const hasCompany = Boolean(normalizeTextKey(row.company));

    const titleKey = normalizeTextKey(row.title);
    const locKey = normalizeTextKey(row.location);
    const titleLocKey =
      hasCompany && titleKey && locKey && locKey !== "multiple locations"
        ? `${normalizeTextKey(row.company)}::tl::${titleKey}::${locKey}`
        : "";

    const existingIdxByUrl = cUrl ? urlToIndex.get(cUrl) : undefined;
    const existingIdxByKey = hasCompany ? keyToIndex.get(compKey) : undefined;
    const existingIdxByTitleLoc = titleLocKey ? titleLocToIndex.get(titleLocKey) : undefined;

    const targetIdx =
      existingIdxByUrl !== undefined
        ? existingIdxByUrl
        : existingIdxByKey !== undefined
          ? existingIdxByKey
          : existingIdxByTitleLoc;

    if (targetIdx !== undefined) {
      const merged = preferHigherQualityJob(winners[targetIdx], row);
      const tA = new Date(String(winners[targetIdx]?.first_seen_at || 0)).getTime() || 0;
      const tB = new Date(String(row?.first_seen_at || 0)).getTime() || 0;
      const freshestSeen = tB > tA ? row.first_seen_at : winners[targetIdx]?.first_seen_at;
      winners[targetIdx] = freshestSeen ? { ...merged, first_seen_at: freshestSeen } : merged;
      if (cUrl) urlToIndex.set(cUrl, targetIdx);
      if (hasCompany) keyToIndex.set(compKey, targetIdx);
      if (titleLocKey) titleLocToIndex.set(titleLocKey, targetIdx);
    } else {
      const newIdx = winners.length;
      winners.push(row);
      if (cUrl) urlToIndex.set(cUrl, newIdx);
      if (hasCompany) keyToIndex.set(compKey, newIdx);
      if (titleLocKey) titleLocToIndex.set(titleLocKey, newIdx);
    }
  }

  return winners;
}
