export const BOILERPLATE_RX = /\b(search for jobs|join our talent community|page is loaded|cookie policy|accept cookies|all rights reserved|sign in|apply now|back to search|powered by workday)\b/gi;
export const CLOSED_RX = /\b(no longer accepting|position has been filled|job has expired|posting has closed|requisition is closed|job not found|no longer available)\b/i;
export const TITLE_DOMAIN_RX = /\s*[-–|•]\s*[a-z0-9-]+\.(?:com|io|org|net|co)\b.*$/i;
export const NEG_SPONSOR_RX = /\b(?:not\s+eligible\s+for|unable\s+to|cannot|will\s+not|does\s+not|do\s+not|no|without(?:\s+current\s+or\s+future)?)\b[^.]{0,50}\bsponsor(?:ship)?\b/i;
export const CITIZEN_RX = /\b(?:must\s+be\s+a?\s*u\.?\s?s\.?\s*citizen|u\.?\s?s\.?\s*citizenship\s+required|permanent\s+resident\s+only|green\s+card\s+required|active\s+(?:secret|top\s+secret|ts\/sci)\s+clearance)\b/i;

export function decodeEntities(s) {
  return String(s || "")
    .replace(/&mdash;|&#8212;|&#x2014;/gi, "—")
    .replace(/&ndash;|&#8211;|&#x2013;/gi, "–")
    .replace(/&nbsp;|&#160;|&#xa0;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">");
}

export function sanitizeTitle(title) {
  return String(title || "").replace(TITLE_DOMAIN_RX, "").trim();
}

export function isLowDensityOrClosed(description) {
  const raw = decodeEntities(description);
  if (CLOSED_RX.test(raw)) return { reject: true, reason: "closed_phrase" };
  const cleaned = raw.replace(BOILERPLATE_RX, " ").replace(/\s+/g, " ").trim();
  const words = cleaned.toLowerCase().split(/\s+/).filter((w) => w.length > 2);
  if (new Set(words).size < 50) return { reject: true, reason: "low_unique_words" };
  return { reject: false, reason: null };
}

export function canonicalAuth({ sponsorship_code, sponsorship_status, description }) {
  const code = String(sponsorship_code || "").trim().toUpperCase();
  const status = String(sponsorship_status || "").trim().toLowerCase();
  const desc = decodeEntities(description);

  if (CITIZEN_RX.test(desc) || status.includes("gc / citizen") || status.includes("citizen required") || code === "GC_OR_CITIZEN_REQ") {
    if (NEG_SPONSOR_RX.test(desc) && !CITIZEN_RX.test(desc)) {
      return { sponsorship_code: "NO_SPONSORSHIP", sponsorship_status: "No Sponsorship" };
    }
    return { sponsorship_code: "GC_OR_CITIZEN_REQ", sponsorship_status: "GC / Citizen Required" };
  }
  if (NEG_SPONSOR_RX.test(desc) || status.includes("no sponsorship") || code === "NO_SPONSORSHIP") {
    return { sponsorship_code: "NO_SPONSORSHIP", sponsorship_status: "No Sponsorship" };
  }
  if (status.includes("sponsorship friendly") || code === "SPONSORSHIP_OK") {
    return { sponsorship_code: "SPONSORSHIP_OK", sponsorship_status: "Sponsorship Friendly" };
  }
  return { sponsorship_code: "NOT_SPECIFIED", sponsorship_status: "Not Specified" };
}
