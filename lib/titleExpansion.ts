const TITLE_FAMILIES: Array<{ triggers: string[]; expansions: string[] }> = [
  {
    triggers: ["data", "analytics", "analyst", "scientist", "bi", "business intelligence", "snowflake", "sql"],
    expansions: [
      "Data Analyst",
      "Senior Data Analyst",
      "Lead Data Analyst",
      "Business Intelligence Analyst",
      "BI Developer",
      "BI Architect",
      "Analytics Engineer",
      "Data Engineer",
      "Data Scientist",
      "Product Analyst",
      "Reporting Analyst",
      "Insights Analyst",
      "Data Architect",
    ],
  },
  {
    triggers: ["software", "engineer", "developer", "frontend", "backend", "full stack", "fullstack"],
    expansions: [
      "Software Engineer",
      "Senior Software Engineer",
      "Full Stack Engineer",
      "Frontend Engineer",
      "Backend Engineer",
      "Staff Software Engineer",
      "Platform Engineer",
    ],
  },
  {
    triggers: ["project", "program", "scrum", "agile", "pmo", "project manager", "program manager"],
    expansions: [
      "Project Manager",
      "Senior Project Manager",
      "IT Project Manager",
      "Technical Project Manager",
      "Program Manager",
      "Technical Program Manager",
      "Scrum Master",
      "Agile Coach",
      "PMO Lead",
    ],
  },
  {
    triggers: ["product", "pm", "product manager"],
    expansions: [
      "Product Manager",
      "Senior Product Manager",
      "Technical Product Manager",
      "Group Product Manager",
      "Product Owner",
    ],
  },
  {
    triggers: ["machine learning", "ml", "ai", "artificial intelligence", "llm"],
    expansions: [
      "Machine Learning Engineer",
      "AI Engineer",
      "Applied Scientist",
      "Data Scientist",
      "MLOps Engineer",
    ],
  },
  {
    triggers: ["cloud", "devops", "sre", "infrastructure"],
    expansions: [
      "Cloud Engineer",
      "DevOps Engineer",
      "Site Reliability Engineer",
      "Infrastructure Engineer",
      "Platform Engineer",
    ],
  },
];

export function expandTargetTitles(rawTitles: string[]): string[] {
  const result = new Set<string>();
  for (const raw of rawTitles) {
    const clean = String(raw || "").trim();
    if (!clean) continue;
    result.add(clean);
    const lower = clean.toLowerCase();
    for (const fam of TITLE_FAMILIES) {
      if (fam.triggers.some((t) => lower.includes(t))) {
        for (const exp of fam.expansions) {
          result.add(exp);
        }
      }
    }
  }
  return Array.from(result);
}

export function normalizeWorkStatusValue(
  raw?: string | null
): "ALL" | "SPONSORSHIP_FRIENDLY" | "GC_OR_CITIZEN_REQ" | "NOT_SPECIFIED" {
  const val = String(raw || "").trim().toUpperCase();
  if (!val || val === "ALL") return "ALL";
  if (
    val === "SPONSORSHIP_FRIENDLY" ||
    val === "SPONSORSHIP_OK" ||
    val === "OPT_CPT_OK" ||
    val === "SPONSORSHIP FRIENDLY"
  ) {
    return "SPONSORSHIP_FRIENDLY";
  }
  if (
    val === "GC_OR_CITIZEN_REQ" ||
    val === "NO_SPONSORSHIP" ||
    val === "GC / CITIZEN REQUIRED"
  ) {
    return "GC_OR_CITIZEN_REQ";
  }
  if (val === "NOT_SPECIFIED" || val === "NO_REQ_STATED" || val === "NOT SPECIFIED") {
    return "NOT_SPECIFIED";
  }
  return "ALL";
}

export interface ExtendedFilterPrefs {
  target_titles: string[];
  expanded_titles?: string[];
  title_contains_keywords?: string[];
  work_modes: string[];
  min_salary: number;
  target_locations: string[];
  country?: string;
  industry?: string;
  industries?: string[];
  zone?: "ALL" | "VA_DMV" | "REMOTE";
  track_filter?: "ALL" | "ANALYST" | "ENGINEER" | "BI" | "SCIENTIST";
  job_type?: string;
  work_status?: string;
  years_exp?: "ALL" | "0-3" | "3-5" | "5-8" | "8+";
  freshness?: "ALL" | "NEW" | "24H" | "48H" | "EXPIRING";
  max_miles?: number;
  min_score?: number;
  fortune_500_only?: boolean;
  hide_green_card?: boolean;
  hide_mandatory_masters?: boolean;
  hide_stale_30d?: boolean;
  show_expired_jobs?: boolean;
  hide_applied?: boolean;
  ai_title_expansion?: boolean;
}

export const FULL_PREFS_STORAGE_KEY = "careerai_full_prefs_v1";
export const DEFAULT_CONTAINS_KEYWORDS: string[] = [];
