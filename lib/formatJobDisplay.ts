const UPPER_TOKENS = new Set([
  "AI", "ML", "BI", "SQL", "AWS", "GCP", "API", "ETL", "SRE", "QA", "UI", "UX",
  "IT", "HR", "PR", "VP", "SVP", "EVP", "CFO", "CTO", "CEO", "COO", "CISO",
  "PFG", "S&P", "US", "USA", "UK", "EU", "DC", "NYC", "II", "III", "IV", "RN", "LPN",
  "CPA", "CFA", "PMP", "B2B", "B2C", "SAAS", "SOC", "HIPAA", "ITAR", "H1B",
  "FP&A", "GTM", "WMS", "SEC", "RCSA", "ADP", "COGS", "ESOP",
]);

const LOWER_WORDS = new Set([
  "a", "an", "and", "as", "at", "by", "for", "in", "of", "on", "or", "the", "to", "with",
]);

const COMPANY_ALIASES: Record<string, string> = {
  "performance food group": "Performance Food Group",
  "pfg": "Performance Food Group",
  "s&p global": "S&P Global",
  "spglobal": "S&P Global",
  "amazon web services": "Amazon Web Services",
  "sofi": "SoFi",
  "databricks": "Databricks",
  "capital one": "Capital One",
  "openai": "OpenAI",
  "ashby uk": "Ashby",
};

function formatToken(token: string, isFirst: boolean, isLast: boolean): string {
  const match = token.match(/^([^A-Za-z0-9&]*)([A-Za-z0-9&.'/-]+?)([^A-Za-z0-9&]*)$/);
  if (!match) return token;

  const [, prefix, core, suffix] = match;
  const lowerCore = core.toLowerCase();
  const upperCore = core.toUpperCase();

  if (UPPER_TOKENS.has(upperCore)) {
    return `${prefix}${upperCore}${suffix}`;
  }

  if (!isFirst && !isLast && LOWER_WORDS.has(lowerCore)) {
    return `${prefix}${lowerCore}${suffix}`;
  }

  if (core.includes("-")) {
    const dashParts = core.split("-");
    const parts = dashParts.map((part, i) =>
      formatToken(part, isFirst && i === 0, isLast && i === dashParts.length - 1),
    );
    return `${prefix}${parts.join("-")}${suffix}`;
  }

  if (core.includes("/")) {
    const parts = core.split("/").map((part) => {
      const u = part.toUpperCase();
      if (UPPER_TOKENS.has(u)) return u;
      return part.charAt(0).toUpperCase() + part.slice(1).toLowerCase();
    });
    return `${prefix}${parts.join("/")}${suffix}`;
  }

  const normalized = core.charAt(0).toUpperCase() + core.slice(1).toLowerCase();
  return `${prefix}${normalized}${suffix}`;
}

export function formatInitials(raw?: string | null): string {
  const cleaned = String(raw || "")
    .replace(/\([^)]*\)/g, " ")
    .replace(/[^A-Za-z0-9 ]+/g, " ")
    .trim();
  if (!cleaned) return "CA";
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] || ""}${parts[1][0] || ""}`.toUpperCase();
}

export function formatJobTitle(raw?: string | null): string {
  const cleaned = String(raw || "")
    .replace(/\s+/g, " ")
    .replace(/\.\.\.\s*$/g, "")
    .replace(/^\(usa\)\s*/i, "")
    .replace(/\s+at\s+[A-Z][A-Za-z0-9&.'\- ]+(?:\s+United States)?$/i, "")
    .trim();
  if (!cleaned) return "Untitled Role";

  const words = cleaned.split(" ");
  return words
    .map((word, idx) => formatToken(word, idx === 0, idx === words.length - 1))
    .join(" ");
}

export function formatEmployerName(raw?: string | null): string {
  const cleaned = String(raw || "").replace(/\s+/g, " ").trim();
  if (!cleaned) return "DIRECT EMPLOYER";

  const key = cleaned.toLowerCase();
  if (COMPANY_ALIASES[key]) {
    return COMPANY_ALIASES[key].toUpperCase();
  }

  const words = cleaned.split(" ");
  const titleCased = words
    .map((word, idx) => formatToken(word, idx === 0, idx === words.length - 1))
    .join(" ");

  return titleCased.toUpperCase();
}

export function formatJobLocation(raw?: string | null): string {
  const cleaned = String(raw || "").replace(/\s+/g, " ").trim();
  if (!cleaned) return "United States";
  return cleaned
    .replace(/,\s*us\b/gi, ", US")
    .replace(/,\s*usa\b/gi, ", USA")
    .replace(/\s+-\s+us\b/gi, " - US");
}

export function resolveCleanWorkMode(locationRaw?: string | null, workMode?: string | null): string {
  const loc = String(locationRaw || "").toLowerCase();
  const mode = String(workMode || "").trim();
  if (!mode) return "";
  if (loc.includes("onsite") || loc.includes("on-site")) return "On-site";
  if (loc.includes("remote") && mode.toLowerCase() === "hybrid") return "Remote";
  return mode;
}

export function repairSplitTitleAndLocation(titleRaw?: string | null, locationRaw?: string | null): { title: string; location: string } {
  const title = String(titleRaw || "").trim();
  const location = String(locationRaw || "").trim();
  // Detect titles cut off mid-phrase (ending with &, -, or ,) where the rest leaked into location
  if (/[&\-,]\s*$/.test(title) && location) {
    const m = location.match(/^(.*)\s+([A-Z][a-zA-Z.]+(?:\s+[A-Z][a-zA-Z.]+){0,2},\s*[A-Z]{2})$/);
    if (m && m[1].trim()) {
      return {
        title: `${title} ${m[1].trim()}`.replace(/\s+/g, " "),
        location: m[2].trim(),
      };
    }
  }
  return { title, location };
}
