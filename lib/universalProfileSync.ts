export interface MasterProfileFields {
  fullName: string;
  location: string;
  headline: string;
  skills: string;
}

const KNOWN_STACK_TOKENS = [
  "SQL",
  "Snowflake",
  "Python",
  "dbt",
  "Tableau",
  "Power BI",
  "QlikView",
  "Qlik Sense",
  "Excel",
  "VBA",
  "TypeScript",
  "JavaScript",
  "Next.js",
  "React",
  "Node.js",
  "Supabase",
  "Cloudflare Workers",
  "AWS",
  "Azure",
  "GCP",
  "ETL",
  "Data Warehousing",
  "Finance Data Mart",
  "A/B Testing",
  "Git",
];

export function extractProfileFieldsFromText(
  rawText: string,
  current: Partial<MasterProfileFields> = {}
): MasterProfileFields {
  const text = String(rawText || "").trim();
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  let fullName = String(current.fullName || "").trim();
  if (!fullName && lines.length > 0) {
    const candidate = lines[0].replace(/^(?:name|full name)[:\-\s]+/i, "").trim();
    if (candidate.length >= 2 && candidate.length <= 70 && !/https?:\/\//i.test(candidate)) {
      fullName = candidate;
    }
  }

  let location = String(current.location || "").trim();
  if (!location) {
    const locLine =
      lines.find((l) => /(?:location|based in|city|region|virginia|london|united states|united kingdom)/i.test(l)) ||
      lines.find((l) => /,\s*(?:[A-Z]{2}|VA|NY|CA|TX|IL|UK|United States|United Kingdom)$/i.test(l));
    if (locLine) {
      location = locLine.replace(/^(?:location|based in)[:\-\s]+/i, "").slice(0, 120).trim();
    }
  }

  let headline = String(current.headline || "").trim();
  if (!headline) {
    const headLine =
      lines.find((l) => /(?:headline|title|role|analyst|engineer|architect|lead|manager|specialist)/i.test(l) && l.length <= 140) ||
      lines[1] ||
      "";
    headline = headLine.replace(/^(?:headline|title)[:\-\s]+/i, "").slice(0, 140).trim();
  }

  const existingSkills = String(current.skills || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

  const detected = KNOWN_STACK_TOKENS.filter((token) =>
    new RegExp(`\\b${token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(text)
  );

  const mergedSkills = Array.from(new Set([...existingSkills, ...detected])).join(", ");

  return {
    fullName,
    location,
    headline,
    skills: mergedSkills,
  };
}

export function normalizeProfilePayload(input: Record<string, any> | null | undefined): MasterProfileFields {
  const src = input && typeof input === "object" ? (input.profile || input.data || input) : {};
  const rawSkills = src.skills ?? src.core_skills ?? src.coreSkills ?? src.skill_list ?? [];
  const skillsStr = Array.isArray(rawSkills)
    ? rawSkills.map((s) => String(s || "").trim()).filter(Boolean).join(", ")
    : String(rawSkills || "").trim();

  const contactBits = [src.email, src.phone, src.linkedin_url || src.linkedinUrl]
    .map((v) => String(v || "").trim())
    .filter(Boolean);

  const locBase = String(src.location || src.location_contact || src.locationContact || src.city || "").trim();
  const location =
    locBase && contactBits.length > 0 && !locBase.includes(contactBits[0])
      ? `${locBase} · ${contactBits.slice(0, 2).join(" · ")}`
      : locBase || contactBits.slice(0, 2).join(" · ");

  return {
    fullName: String(src.fullName || src.full_name || src.name || "").trim(),
    location,
    headline: String(src.headline || src.title || src.current_title || src.summary_headline || "").trim(),
    skills: skillsStr,
  };
}
