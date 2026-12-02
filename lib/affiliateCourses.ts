export interface AffiliateCourse {
  id: string;
  title: string;
  provider: "Coursera" | "DataCamp" | "Udemy" | "edX";
  track: "Data & Analytics" | "Data Engineering" | "Software & Cloud" | "AI & ML" | "Product";
  level: "Beginner" | "Intermediate" | "Advanced";
  duration: string;
  priceLabel: string;
  keywords: string[];
  // Replace with your Impact / Rakuten / Awin tracking links once approved
  affiliateUrl: string;
}

export const AFFILIATE_COURSES: AffiliateCourse[] = [
  {
    id: "coursera-google-data-analytics",
    title: "Google Data Analytics Professional Certificate",
    provider: "Coursera",
    track: "Data & Analytics",
    level: "Beginner",
    duration: "6 months (flexible)",
    priceLabel: "Coursera Plus / Free Trial",
    keywords: ["data analyst", "analytics", "sql", "tableau", "r", "bi", "reporting", "excel"],
    affiliateUrl: "https://www.coursera.org/professional-certificates/google-data-analytics",
  },
  {
    id: "datacamp-sql-snowflake",
    title: "Associate Data Analyst in SQL & Cloud Warehouses",
    provider: "DataCamp",
    track: "Data & Analytics",
    level: "Intermediate",
    duration: "36 hours",
    priceLabel: "Subscription",
    keywords: ["sql", "snowflake", "data analyst", "analytics", "business intelligence", "power bi", "dbt"],
    affiliateUrl: "https://www.datacamp.com/tracks/associate-data-analyst-in-sql",
  },
  {
    id: "coursera-ibm-data-engineering",
    title: "IBM Data Engineering Professional Certificate",
    provider: "Coursera",
    track: "Data Engineering",
    level: "Intermediate",
    duration: "5 months (flexible)",
    priceLabel: "Coursera Plus / Free Trial",
    keywords: ["data engineer", "spark", "kafka", "airflow", "etl", "data pipeline", "data lake", "python"],
    affiliateUrl: "https://www.coursera.org/professional-certificates/ibm-data-engineering",
  },
  {
    id: "udemy-snowflake-masterclass",
    title: "Snowflake — The Complete Masterclass (SQL, Architecture & Tuning)",
    provider: "Udemy",
    track: "Data Engineering",
    level: "Intermediate",
    duration: "22 hours",
    priceLabel: "One-time purchase",
    keywords: ["snowflake", "data warehouse", "etl", "sql", "analytics engineer", "dbt"],
    affiliateUrl: "https://www.udemy.com/topic/snowflake/",
  },
  {
    id: "coursera-ml-specialization",
    title: "Machine Learning Specialization (Andrew Ng)",
    provider: "Coursera",
    track: "AI & ML",
    level: "Intermediate",
    duration: "3 months",
    priceLabel: "Coursera Plus / Free Trial",
    keywords: ["machine learning", "data scientist", "ai", "llm", "python", "applied scientist"],
    affiliateUrl: "https://www.coursera.org/specializations/machine-learning-introduction",
  },
  {
    id: "udemy-aws-solutions-architect",
    title: "Ultimate AWS Certified Solutions Architect Associate",
    provider: "Udemy",
    track: "Software & Cloud",
    level: "Intermediate",
    duration: "27 hours",
    priceLabel: "One-time purchase",
    keywords: ["aws", "cloud", "devops", "software engineer", "infrastructure", "kubernetes", "eks"],
    affiliateUrl: "https://www.udemy.com/topic/aws-certified-solutions-architect-associate/",
  },
  {
    id: "edx-product-management",
    title: "Digital Product Management MicroMasters",
    provider: "edX",
    track: "Product",
    level: "Intermediate",
    duration: "5 months",
    priceLabel: "Certificate Track",
    keywords: ["product manager", "product owner", "roadmap", "strategy", "agile"],
    affiliateUrl: "https://www.edx.org/learn/product-management",
  },
];

export function matchCoursesForJob(
  title?: string | null,
  skills?: string[] | null,
  description?: string | null,
  limit = 3
): AffiliateCourse[] {
  const haystack = [
    String(title || ""),
    ...(Array.isArray(skills) ? skills : []),
    String(description || "").slice(0, 1500),
  ]
    .join(" ")
    .toLowerCase();

  const scored = AFFILIATE_COURSES.map((course) => {
    let score = 0;
    for (const kw of course.keywords) {
      if (haystack.includes(kw)) score += kw.includes(" ") ? 3 : 2;
    }
    return { course, score };
  }).sort((a, b) => b.score - a.score);

  const matched = scored.filter((s) => s.score > 0).map((s) => s.course);
  return (matched.length > 0 ? matched : AFFILIATE_COURSES).slice(0, limit);
}
