export type IndustryId =
  | "ALL"
  | "IT"
  | "HEALTHCARE"
  | "RETAIL"
  | "FINANCE"
  | "ENGINEERING"
  | "LOGISTICS"
  | "SALES_MARKETING"
  | "EDUCATION_LEGAL";

export interface IndustryOption {
  id: IndustryId;
  label: string;
  shortLabel: string;
  sampleRoles: string[];
}

export const INDUSTRY_OPTIONS: IndustryOption[] = [
  {
    id: "ALL",
    label: "All Industries (Full US & UK Catalog)",
    shortLabel: "All Industries",
    sampleRoles: ["All Roles Across Every Sector"],
  },
  {
    id: "IT",
    label: "Information Technology, Data & AI",
    shortLabel: "IT, Data & AI",
    sampleRoles: ["Software Engineer", "Data Analyst", "Data Engineer", "DevOps / Cloud", "Product Manager", "Cybersecurity"],
  },
  {
    id: "HEALTHCARE",
    label: "Healthcare, Medical & Nursing",
    shortLabel: "Healthcare & Nursing",
    sampleRoles: ["Registered Nurse (RN / NHS)", "Doctor / GP", "Pharmacist", "Physiotherapist", "Clinical Coordinator"],
  },
  {
    id: "RETAIL",
    label: "Retail, E-Commerce & Hospitality",
    shortLabel: "Retail & Hospitality",
    sampleRoles: ["Store Manager", "Retail Associate", "Merchandiser", "E-Commerce Manager", "Hospitality Manager"],
  },
  {
    id: "FINANCE",
    label: "Finance, Accounting & Banking",
    shortLabel: "Finance & Banking",
    sampleRoles: ["Accountant (CPA / ACCA)", "Financial Analyst", "Auditor", "Risk & Compliance", "Payroll Specialist"],
  },
  {
    id: "ENGINEERING",
    label: "Engineering, Manufacturing & Construction",
    shortLabel: "Engineering & Construction",
    sampleRoles: ["Mechanical Engineer", "Electrical Engineer", "Civil Engineer", "Quantity Surveyor", "Quality Engineer"],
  },
  {
    id: "LOGISTICS",
    label: "Supply Chain, Logistics & Transportation",
    shortLabel: "Supply Chain & Logistics",
    sampleRoles: ["Supply Chain Analyst", "Logistics Coordinator", "Warehouse Manager", "Procurement Specialist"],
  },
  {
    id: "SALES_MARKETING",
    label: "Sales, Marketing & Design",
    shortLabel: "Sales & Marketing",
    sampleRoles: ["Account Executive", "BDR / SDR", "Customer Success", "Digital Marketing", "UX / UI Designer"],
  },
  {
    id: "EDUCATION_LEGAL",
    label: "Education, Legal, HR & Public Sector",
    shortLabel: "Education, Legal & HR",
    sampleRoles: ["Teacher / Lecturer", "Paralegal / Solicitor", "HR Generalist", "Recruiter", "Policy Analyst"],
  },
];

const INDUSTRY_PATTERNS: Array<{ id: Exclude<IndustryId, "ALL">; regex: RegExp }> = [
  {
    id: "HEALTHCARE",
    regex: /\b(nurse|nursing|registered nurse|\brn\b|\blpn\b|nurse practitioner|physician|doctor|surgeon|dentist|dental|pharmacist|pharmacy|physiotherapist|physical therapist|occupational therapist|radiographer|paramedic|midwife|clinical|medical|hospital|nhs\b|caregiver|healthcare|patient care)\b/i,
  },
  {
    id: "RETAIL",
    regex: /\b(retail|store manager|assistant store manager|sales associate|cashier|merchandis|e-?commerce|barista|hospitality|hotel|restaurant|chef|sous chef|front desk|guest services|grocery|supermarket|warehouse associate)\b/i,
  },
  {
    id: "FINANCE",
    regex: /\b(accountant|accounting|bookkeeper|payroll|auditor|audit|tax\b|financial analyst|fp&a|investment banking|actuary|underwriter|credit analyst|treasury|controller|cpa\b|acca\b|aca\b|wealth management|banking)\b/i,
  },
  {
    id: "ENGINEERING",
    regex: /\b(mechanical engineer|electrical engineer|civil engineer|structural engineer|chemical engineer|manufacturing|process engineer|industrial engineer|cad\b|quantity surveyor|site manager|construction|architect|hse\b|safety officer|aerospace|automotive engineer)\b/i,
  },
  {
    id: "LOGISTICS",
    regex: /\b(supply chain|logistics|warehouse supervisor|warehouse manager|procurement|purchasing|inventory|demand planner|fleet|freight|transportation|customs|import\/export|fulfillment|distribution)\b/i,
  },
  {
    id: "SALES_MARKETING",
    regex: /\b(account executive|business development|\bbdr\b|\bsdr\b|sales manager|sales representative|customer success|digital marketing|seo\b|content strategist|ppc\b|brand manager|copywriter|graphic designer|ux\b|ui\b|product designer|social media)\b/i,
  },
  {
    id: "EDUCATION_LEGAL",
    regex: /\b(teacher|lecturer|professor|tutor|teaching assistant|special education|\bsen\b|paralegal|solicitor|attorney|lawyer|legal counsel|compliance counsel|human resources|\bhr\b|people partner|recruiter|talent acquisition|policy analyst|social worker)\b/i,
  },
  {
    id: "IT",
    regex: /\b(software|developer|engineer|data analyst|data scientist|data engineer|analytics|devops|cloud|cybersecurity|security analyst|product manager|scrum|agile|qa\b|sdet|it support|systems administrator|network|ai\b|machine learning|full.?stack|front.?end|back.?end|sql\b|snowflake)\b/i,
  },
];

export function classifyJobIndustry(job: {
  title?: string | null;
  company?: string | null;
  description?: string | null;
}): Exclude<IndustryId, "ALL"> {
  const titleText = String(job?.title || "");
  for (const entry of INDUSTRY_PATTERNS) {
    if (entry.regex.test(titleText)) return entry.id;
  }
  const combined = `${titleText} ${String(job?.company || "")}`;
  for (const entry of INDUSTRY_PATTERNS) {
    if (entry.regex.test(combined)) return entry.id;
  }
  return "IT";
}

export function normalizeIndustryId(raw?: string | null): IndustryId {
  const upper = String(raw || "").trim().toUpperCase();
  const valid = INDUSTRY_OPTIONS.some((o) => o.id === upper);
  return valid ? (upper as IndustryId) : "ALL";
}
