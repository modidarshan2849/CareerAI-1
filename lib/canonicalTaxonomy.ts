export interface CanonicalRoleDef {
  slug: string;
  label: string;
  category: string;
  pattern: string;
}

export const CANONICAL_CATEGORIES = [
  "Management & Operations",
  "Engineering & Tech",
  "Sales & Marketing",
  "Retail, Hospitality & Field",
  "Security & IT",
  "Data & Analytics",
  "Product & Design",
  "Legal & Compliance",
  "Finance & Accounting",
  "Healthcare & Medical",
  "Customer Success & Support",
  "HR & Recruiting",
  "Other Professions",
] as const;

export const CANONICAL_ROLES: CanonicalRoleDef[] = [
  { slug: "management", label: "Management & Leadership", category: "Management & Operations", pattern: "manager" },
  { slug: "operations", label: "Operations & Supply Chain", category: "Management & Operations", pattern: "operations" },
  { slug: "project-manager", label: "Project & Program Manager", category: "Management & Operations", pattern: "project manager" },
  { slug: "software-engineer", label: "Software Engineer", category: "Engineering & Tech", pattern: "software engineer" },
  { slug: "cloud-devops-engineer", label: "Cloud & DevOps Engineer", category: "Engineering & Tech", pattern: "devops" },
  { slug: "sales", label: "Sales & Account Executive", category: "Sales & Marketing", pattern: "sales" },
  { slug: "marketing", label: "Marketing & Growth", category: "Sales & Marketing", pattern: "marketing" },
  { slug: "retail-hospitality", label: "Retail, Hospitality & Field", category: "Retail, Hospitality & Field", pattern: "retail" },
  { slug: "it-systems-engineer", label: "IT & Systems Engineer", category: "Security & IT", pattern: "systems engineer" },
  { slug: "security-engineer", label: "Security Engineer", category: "Security & IT", pattern: "security" },
  { slug: "data-scientist", label: "Data Scientist & AI/ML", category: "Data & Analytics", pattern: "data scientist" },
  { slug: "data-engineer", label: "Data Engineer", category: "Data & Analytics", pattern: "data engineer" },
  { slug: "data-analyst", label: "Data Analyst", category: "Data & Analytics", pattern: "data analyst" },
  { slug: "senior-data-analyst", label: "Senior Data Analyst", category: "Data & Analytics", pattern: "senior data analyst" },
  { slug: "business-intelligence-analyst", label: "Business Intelligence Analyst", category: "Data & Analytics", pattern: "business intelligence" },
  { slug: "product-manager", label: "Product Manager", category: "Product & Design", pattern: "product manager" },
  { slug: "designer", label: "UX / Product Designer", category: "Product & Design", pattern: "designer" },
  { slug: "legal-compliance", label: "Legal & Compliance", category: "Legal & Compliance", pattern: "legal" },
  { slug: "accountant", label: "Accountant & Audit", category: "Finance & Accounting", pattern: "accountant" },
  { slug: "financial-analyst", label: "Financial Analyst", category: "Finance & Accounting", pattern: "financial analyst" },
  { slug: "healthcare-clinical", label: "Doctors, Nurses & Clinical", category: "Healthcare & Medical", pattern: "medical" },
  { slug: "customer-support", label: "Customer Support & Success", category: "Customer Success & Support", pattern: "customer" },
  { slug: "hr-recruiting", label: "HR & Recruiting", category: "HR & Recruiting", pattern: "recruiter" },
  { slug: "other-professions", label: "Other Verified Professions", category: "Other Professions", pattern: "specialist" },
];
