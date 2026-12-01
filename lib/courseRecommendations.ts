export interface CourseResource {
  id: string;
  skill: string;
  title: string;
  provider: string;
  badge: "100% Free" | "Free Official Docs" | "Partner Certificate";
  isFree: boolean;
  isAffiliate: boolean;
  estimatedHours: string;
  url: string;
  summary: string;
}

interface SkillMatcher {
  skill: string;
  patterns: RegExp[];
  resources: CourseResource[];
}

const SKILL_CATALOG: SkillMatcher[] = [
  {
    skill: "SQL",
    patterns: [/\bsql\b/i, /\bpostgres(ql)?\b/i, /\bmysql\b/i, /\bt-sql\b/i],
    resources: [
      {
        id: "sql-mode-free",
        skill: "SQL",
        title: "Interactive SQL Tutorial for Data Analysis",
        provider: "Mode Analytics",
        badge: "100% Free",
        isFree: true,
        isAffiliate: false,
        estimatedHours: "6 hrs",
        url: "https://mode.com/sql-tutorial/",
        summary: "Practice window functions, joins, and aggregations in a live browser SQL warehouse."
      },
      {
        id: "sql-coursera-partner",
        skill: "SQL",
        title: "SQL for Data Science (Free Audit or Verified Certificate)",
        provider: "Coursera / UC Davis",
        badge: "Partner Certificate",
        isFree: false,
        isAffiliate: true,
        estimatedHours: "14 hrs",
        url: "https://www.coursera.org/learn/sql-for-data-science",
        summary: "Audit video lectures free or earn a shareable certificate for your LinkedIn profile."
      }
    ]
  },
  {
    skill: "Snowflake",
    patterns: [/\bsnowflake\b/i, /\bcloud data warehouse\b/i],
    resources: [
      {
        id: "snowflake-essentials-free",
        skill: "Snowflake",
        title: "Hands-On Essentials: Data Warehousing Workshop",
        provider: "Snowflake University",
        badge: "100% Free",
        isFree: true,
        isAffiliate: false,
        estimatedHours: "8 hrs",
        url: "https://learn.snowflake.com/",
        summary: "Official free Snowflake labs with automated grading and a digital badge."
      }
    ]
  },
  {
    skill: "ETL & dbt",
    patterns: [/\betl\b/i, /\belt\b/i, /\bdbt\b/i, /\bairflow\b/i, /\bdata pipeline\b/i],
    resources: [
      {
        id: "dbt-fundamentals-free",
        skill: "ETL & dbt",
        title: "dbt Fundamentals (Analytics Engineering)",
        provider: "dbt Labs",
        badge: "100% Free",
        isFree: true,
        isAffiliate: false,
        estimatedHours: "5 hrs",
        url: "https://learn.getdbt.com/",
        summary: "Build modular SQL transformations, automated data tests, and lineage docs."
      }
    ]
  },
  {
    skill: "Power BI & BI Tools",
    patterns: [/\bpower\s*bi\b/i, /\btableau\b/i, /\bdax\b/i, /\bqlik\b/i],
    resources: [
      {
        id: "ms-learn-powerbi-free",
        skill: "Power BI & BI Tools",
        title: "Microsoft Power BI Data Analyst Path (PL-300 Prep)",
        provider: "Microsoft Learn",
        badge: "Free Official Docs",
        isFree: true,
        isAffiliate: false,
        estimatedHours: "12 hrs",
        url: "https://learn.microsoft.com/en-us/training/paths/prepare-data-power-bi/",
        summary: "Official step-by-step data modeling, Power Query, and DAX modules."
      }
    ]
  },
  {
    skill: "Python",
    patterns: [/\bpython\b/i, /\bpandas\b/i, /\bnumpy\b/i],
    resources: [
      {
        id: "kaggle-python-free",
        skill: "Python",
        title: "Python & Pandas Interactive Micro-Courses",
        provider: "Kaggle Learn",
        badge: "100% Free",
        isFree: true,
        isAffiliate: false,
        estimatedHours: "9 hrs",
        url: "https://www.kaggle.com/learn",
        summary: "Browser-based Python exercises with zero local setup."
      }
    ]
  },
  {
    skill: "AWS & Cloud",
    patterns: [/\baws\b/i, /\bamazon web services\b/i, /\bredshift\b/i, /\bs3\b/i],
    resources: [
      {
        id: "aws-cloud-free",
        skill: "AWS & Cloud",
        title: "AWS Cloud Practitioner Essentials",
        provider: "AWS Skill Builder",
        badge: "100% Free",
        isFree: true,
        isAffiliate: false,
        estimatedHours: "6 hrs",
        url: "https://explore.skillbuilder.aws/learn",
        summary: "Official free cloud architecture training directly from AWS."
      }
    ]
  }
];

export function extractJobSkillsAndCourses(title: string, description: string, keywords?: string[] | string | null): {
  detectedSkills: string[];
  courses: CourseResource[];
} {
  const kwText = Array.isArray(keywords) ? keywords.join(" ") : (keywords || "");
  const corpus = `${title}\n${kwText}\n${description}`;
  const detectedSkills: string[] = [];
  const freeFirst: CourseResource[] = [];
  const partners: CourseResource[] = [];

  for (const item of SKILL_CATALOG) {
    if (item.patterns.some((rx) => rx.test(corpus))) {
      detectedSkills.push(item.skill);
      for (const res of item.resources) {
        if (res.isFree) freeFirst.push(res);
        else partners.push(res);
      }
    }
  }

  if (detectedSkills.length === 0) {
    detectedSkills.push("SQL", "Python");
    freeFirst.push(SKILL_CATALOG[0].resources[0], SKILL_CATALOG[4].resources[0]);
  }

  return {
    detectedSkills,
    courses: [...freeFirst, ...partners].slice(0, 6)
  };
}

