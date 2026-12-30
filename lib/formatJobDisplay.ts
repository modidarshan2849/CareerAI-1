const UPPER_TOKENS = new Set([
  "AI", "ML", "BI", "SQL", "AWS", "GCP", "API", "ETL", "SRE", "QA", "UI", "UX",
  "IT", "HR", "PR", "VP", "SVP", "EVP", "CFO", "CTO", "CEO", "COO", "CISO",
  "PFG", "S&P", "US", "UK", "EU", "DC", "NYC", "II", "III", "IV", "RN", "LPN",
  "CPA", "CFA", "PMP", "B2B", "B2C", "SAAS", "SOC", "HIPAA", "ITAR", "H1B",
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
    const parts = core.split("-").map((part, i) => formatToken(part, isFirst && i === 0, isLast && i === core.split("-").length - 1));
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

export function formatJobTitle(raw?: string | null): string {
  const cleaned = String(raw || "").replace(/\s+/g, " ").trim();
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
