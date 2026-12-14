import { getCloudflareContext } from "@opennextjs/cloudflare";

export interface AiGuideTopic {
  slug: string;
  title: string;
  roleFilter: string;
  region: "US" | "UK" | "ALL";
  hubHref: string;
  hubLabel: string;
  salaryHref: string;
  salaryLabel: string;
}

export interface GeneratedAiGuide {
  slug: string;
  title: string;
  executiveSummary: string;
  keyTakeaways: string[];
  sections: Array<{ heading: string; body: string }>;
  faqs: Array<{ question: string; answer: string }>;
  socialPost: string;
  stats: {
    totalActive: number;
    matchingRoles: number;
    remotePct: number;
    salaryDisclosedCount: number;
    topEmployers: string[];
  };
  generatedAt: string;
}

export const AI_GUIDE_TOPICS: AiGuideTopic[] = [
  {
    slug: "2026-data-analyst-salary-remote-report",
    title: "2026 US Data Analyst Salary & Remote Hiring Benchmark Report",
    roleFilter: "Data Analyst",
    region: "US",
    hubHref: "/roles/data-analyst",
    hubLabel: "US Data Analyst Openings",
    salaryHref: "/salaries/data-analyst",
    salaryLabel: "US Data Analyst Salaries",
  },
  {
    slug: "2026-project-manager-hiring-report",
    title: "2026 US Project & Program Manager Direct-ATS Hiring Report",
    roleFilter: "Project Manager",
    region: "US",
    hubHref: "/roles/project-manager",
    hubLabel: "US Project Manager Openings",
    salaryHref: "/salaries/project-manager",
    salaryLabel: "US Project Manager Salaries",
  },
  {
    slug: "2026-product-manager-compensation-guide",
    title: "2026 US Product Manager Compensation & Remote Availability Guide",
    roleFilter: "Product Manager",
    region: "US",
    hubHref: "/roles/product-manager",
    hubLabel: "US Product Manager Openings",
    salaryHref: "/salaries/product-manager",
    salaryLabel: "US Product Manager Salaries",
  },
  {
    slug: "2026-uk-data-analytics-market-report",
    title: "2026 UK Data Analyst & BI Hiring Report (GBP Benchmarks)",
    roleFilter: "Data Analyst",
    region: "UK",
    hubHref: "/uk/roles/data-analyst",
    hubLabel: "UK Data Analyst Openings",
    salaryHref: "/uk/salaries/data-analyst",
    salaryLabel: "UK Data Analyst GBP Salaries",
  },
  {
    slug: "2026-h1b-sponsorship-tech-employers",
    title: "2026 Employers Actively Sponsoring H-1B Visas in Data & Engineering",
    roleFilter: "Engineer",
    region: "US",
    hubHref: "/visa/h1b-sponsorship",
    hubLabel: "H-1B Sponsorship Openings",
    salaryHref: "/roles/data-engineer",
    salaryLabel: "US Data Engineer Roles",
  },
  {
    slug: "2026-analytics-engineer-snowflake-trends",
    title: "2026 Analytics Engineer & Snowflake Stack Hiring Trends",
    roleFilter: "Analytics Engineer",
    region: "ALL",
    hubHref: "/skills/snowflake",
    hubLabel: "Snowflake & Analytics Roles",
    salaryHref: "/roles/analytics-engineer",
    salaryLabel: "Analytics Engineer Openings",
  },
];

function kvKey(slug: string): string {
  return `careerai:seo_guide_v1:${slug}`;
}

export async function readCachedAiGuide(slug: string): Promise<GeneratedAiGuide | null> {
  try {
    const ctx = await getCloudflareContext({ async: true });
    const kv = (ctx?.env as Record<string, any> | undefined)?.JOBS_FAILOVER_KV;
    if (!kv || typeof kv.get !== "function") return null;
    const raw = await kv.get(kvKey(slug), "text");
    if (!raw) return null;
    return JSON.parse(raw) as GeneratedAiGuide;
  } catch {
    return null;
  }
}

export async function writeCachedAiGuide(guide: GeneratedAiGuide): Promise<boolean> {
  try {
    const ctx = await getCloudflareContext({ async: true });
    const kv = (ctx?.env as Record<string, any> | undefined)?.JOBS_FAILOVER_KV;
    if (!kv || typeof kv.put !== "function") return false;
    await kv.put(kvKey(guide.slug), JSON.stringify(guide), { expirationTtl: 60 * 60 * 24 * 30 });
    return true;
  } catch {
    return false;
  }
}
