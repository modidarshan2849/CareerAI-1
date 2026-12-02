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

export interface ExtendedFilterPrefs {
  target_titles: string[];
  expanded_titles?: string[];
  work_modes: string[];
  min_salary: number;
  target_locations: string[];
  country?: string;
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
