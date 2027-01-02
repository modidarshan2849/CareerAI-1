"use client";
import { extractProfileFieldsFromText, normalizeProfilePayload } from "@/lib/universalProfileSync";
import { HistoryView } from "./HistoryView";
import { expandTargetTitles, normalizeWorkStatusValue, FULL_PREFS_STORAGE_KEY, DEFAULT_CONTAINS_KEYWORDS, ExtendedFilterPrefs } from "@/lib/titleExpansion";
import { readStoredMasterProfile, readStoredPreferences, resolveEffectiveTargetTitles, isJobMatchingRoleScope,
  resolveCatalogCountry, normalizeAndDeduplicateCatalog } from "@/lib/unifiedCatalog";
import SplitPaneCommandView from "./SplitPaneCommandView";
import GoogleAdBanner from "@/components/GoogleAdBanner";
import { parseSalaryRange } from "@/lib/hydrateJobDetails";
import { classifyJobIndustry, normalizeIndustryId, INDUSTRY_OPTIONS, type IndustryId } from "@/lib/industryTaxonomy";
import { isPlaceholderDescription } from "@/lib/jobDescriptionExtractor";

import { AdSlot } from "@/components/AdSlot";
import { createClient } from "@/lib/supabase/client";
import React, { useEffect, useMemo, useState } from "react";
import { formatEmployerName, formatJobTitle } from "@/lib/formatJobDisplay";

export interface JobRecord {
  view_count?: number;
  id: string;
  req_id?: string | null;
  title: string;
  company: string;
  location?: string | null;
  url: string;
  score?: number | null;
  is_remote?: boolean | null;
  miles_from_home?: number | null;
  work_mode?: string | null;
  job_type?: string | null;
  zone?: string | null;
  sponsorship_status?: string | null;
  sponsorship_code?: string | null;
  posted_label?: string | null;
  posted_at?: string | null;
  last_date?: string | null;
  last_verified_at?: string | null;
  created_at?: string | null;
  keywords?: string[] | null;
  salary_range?: string | null;
  source?: string | null;
  description?: string | null;
  is_active?: boolean | null;
}

export interface HistoryEntry {
  id: string;
  company: string;
  title: string;
  reqId?: string | null;
  location?: string | null;
  workMode?: string | null;
  workStatus?: string | null;
  url: string;
  status: "APPLIED" | "VIEWED";
  timestamp: string;
}

export interface ResumeExperienceRole {
  title: string;
  org: string;
  period: string;
  bullets: string[];
}

export interface AttachedResumeMeta {
  fileName: string;
  fileSizeKb: number;
  uploadedDate: string;
  extractedPreview?: string;
}

interface Props {
  initialJobs: JobRecord[];
}

export type WorkStatusKey = "SPONSORSHIP_FRIENDLY" | "GC_OR_CITIZEN_REQ" | "NOT_SPECIFIED";
type TopView = "ROLE_COMMAND" | "HISTORY" | "PREFERENCES" | "PROFILE";

const TARGET_STACK = [
  { key: "sql", label: "SQL", weight: 4 },
  { key: "snowflake", label: "Snowflake", weight: 4 },
  { key: "python", label: "Python", weight: 3 },
  { key: "etl", label: "ETL / ELT", weight: 3 },
  { key: "data warehouse", label: "Data Warehouse", weight: 3 },
  { key: "finance", label: "Finance Data Marts", weight: 3 },
  { key: "tableau", label: "Tableau", weight: 2 },
  { key: "power bi", label: "Power BI", weight: 2 },
  { key: "dbt", label: "dbt", weight: 2 },
  { key: "analytics", label: "Analytics", weight: 2 }
];

const ATS_CHECK_TERMS = [
  "SQL",
  "Snowflake",
  "Python",
  "ETL",
  "Data Warehouse",
  "Data Mart",
  "Data Modeling",
  "Data Governance",
  "Data Quality",
  "Business Intelligence",
  "Tableau",
  "Power BI",
  "QlikView",
  "Qlik Sense",
  "KPI",
  "Reporting",
  "Stakeholder"
];

const GC_CITIZEN_REGEX =
  /\b(us citizen|u\.s\. citizen|united states citizen|united states citizenship|green card|permanent resident|lawful permanent|security clearance|secret clearance|top secret|ts\/sci|public trust|will not sponsor|does not sponsor|cannot sponsor|unable to sponsor|no visa sponsorship|visa sponsorship is not available|sponsorship is not available|not offer[^.\n]{0,30}sponsorship|without visa sponsorship|without sponsorship|not eligible for visa sponsorship|must be legally authorized.*without.*sponsorship|itar|export\s+control(?:led|s)?|u\.?s\.?\s*person(?:s)?\s+(?:only|required|as\s+defined)|air\s+force\s+civilian|8\s*u\.?s\.?c\.?\s*1324b)\b/i;

function formatUniformDate(input?: string | null, fallback = "Not Listed"): string {
  if (!input) return fallback;
  const trimmed = input.trim();
  if (!trimmed) return fallback;
  const parsed = new Date(trimmed);
  if (!Number.isNaN(parsed.getTime()) && /\d{4}/.test(trimmed)) {
    return parsed.toLocaleDateString("en-US", {
      timeZone: "America/New_York",
      month: "short",
      day: "2-digit",
      year: "numeric"
    });
  }
  return trimmed;
}


const FORTUNE_500_PATTERNS = [
  /\b(google|alphabet|microsoft|amazon|apple|meta|facebook|nvidia|jpmorgan|bank of america|wells fargo|citigroup|citi|capital one|american express|goldman sachs|morgan stanley|unitedhealth|cvs|cigna|elevance|humana|walmart|target|costco|home depot|lowes|cisco|oracle|salesforce|adobe|intel|ibm|qualcomm|broadcom|servicenow|workday|intuit|paypal|uber|airbnb|netflix|tesla|ford|general motors|boeing|lockheed|northrop|general dynamics|rtx|raytheon|att|verizon|comcast|t-mobile|disney|delta|united airlines|american airlines|fedex|ups|s&p global|synchrony|freddie mac|fannie mae|dominion|carmax|altria)\b/i,

  /\b(performance food group|\bpfg\b|capital one|carmax|dominion energy|dollar tree|hilton|general dynamics|northrop grumman|booz allen|leidos|saic|altria|markel|norfolk southern|huntington ingalls|dxc technology|aes corp|\bnvr\b)\b/i,
  /\b(walmart|amazon|amazon web services|\baws\b|apple|microsoft|alphabet|google|waymo|verily|meta platforms|meta\b|facebook|instagram|whatsapp|berkshire hathaway|unitedhealth|optum|mckesson|cencora|amerisourcebergen|cardinal health|cvs health|aetna|cigna|elevance|anthem|humana|centene|molina)\b/i,
  /\b(s&p global|spgi|s and p global)\b/i,
  /\b(jpmorgan|jp morgan|jpmorganchase|bank of america|wells fargo|citigroup|citi\b|goldman sachs|morgan stanley|american express|visa\b|mastercard|charles schwab|blackrock|fidelity|state street|truist|pnc\b|u\.?s\.? bank|us bank|discover|synchrony|ally financial|progressive|allstate|travelers|chubb|liberty mutual|nationwide|hartford|aflac|metlife|prudential)\b/i,
  /\b(exxon|chevron|conocophillips|marathon petroleum|valero|phillips 66|duke energy|southern company|nextera|exelon|american electric power|sempra)\b/i,
  /\b(lockheed martin|boeing|\brtx\b|raytheon|honeywell|caterpillar|john deere|deere & company|general electric|\bge aerospace\b|3m\b|ford motor|general motors|tesla|paccar|cummins)\b/i,
  /\b(cisco|oracle|ibm\b|salesforce|intel\b|nvidia|amd\b|qualcomm|broadcom|texas instruments|adobe|servicenow|workday|intuit|paycom|adp\b|cognizant|accenture|hp inc|hewlett packard|dell technologies|micron|applied materials)\b/i,
  /\b(verizon|at&t|t-mobile|comcast|charter communications|walt disney|netflix|warner bros|paramount)\b/i,
  /\b(target|costco|home depot|lowe.?s|walgreens|kroger|albertsons|publix|best buy|tjx|ross stores|autozone|o.?reilly|starbucks|mcdonald.?s|yum! brands|marriott|delta air lines|united airlines|american airlines|southwest airlines|\bups\b|fedex)\b/i,
  /\b(procter & gamble|\bp&g\b|johnson & johnson|pfizer|merck|abbvie|bristol-myers|eli lilly|amgen|gilead|abbott|thermo fisher|danaher|medtronic|stryker|becton dickinson|pepsico|coca-cola|mondelez|kraft heinz|general mills|tyson foods|sysco|us foods)\b/i
];

function isNonUsJobLocation(job: any): boolean {
  const loc = String(job?.location || "").toLowerCase();
  const cc = String(job?.country_code || job?.country || "").trim().toUpperCase();
  const hasExplicitUsLoc = /\b(united states|usa|u\.s\.|remote\s*[-–]\s*us|new york|san francisco|california|virginia|texas|washington|chicago|boston|seattle|denver|atlanta|florida|north carolina|colorado|massachusetts)\b/i.test(loc);
  const hasExplicitNonUsLoc = /\b(canada|toronto|vancouver|montreal|ottawa|calgary|waterloo|halifax|united kingdom|\buk\b|london|england|scotland|wales|birmingham|bristol|leeds|glasgow|cambridge|oxford|manchester|edinburgh|belfast|cardiff|india|bengaluru|bangalore|hyderabad|mumbai|pune|delhi|gurgaon|gurugram|noida|chennai|germany|berlin|munich|france|paris|singapore|australia|sydney|melbourne|ireland|dublin|netherlands|amsterdam|poland|warsaw|japan|tokyo|brazil|mexico|spain|madrid|barcelona|switzerland|zurich|israel|tel aviv|malaysia|penang|kuala lumpur|hong kong|turkey|istanbul|pakistan|islamabad|karachi|lahore|emea|apac|latam)\b/i.test(loc);
  if (hasExplicitNonUsLoc && !hasExplicitUsLoc) {
    return true;
  }
  if (cc === "US" || hasExplicitUsLoc) {
    return false;
  }
  return Boolean(cc && cc !== "US" && cc !== "GL");
}

function isFortune500Company(company?: string | null): boolean {
  const c = (company || "").trim();
  if (!c) return false;
  const spaced = c.replace(/([a-z])([A-Z])/g, "$1 $2");
  return FORTUNE_500_PATTERNS.some((re) => re.test(c) || re.test(spaced));
}

function decodeAndFormatDescription(raw?: string | null): string[] {
  if (!raw) return [];
  let decoded = String(raw);
  // Decode up to two passes in case HTML entities were double-escaped (&amp;lt;p&amp;gt;)
  decoded = decoded.replace(/\[?\s*data:image\/[a-z0-9+.-]+;base64,[A-Za-z0-9+/=\s]{16,}\s*\]?/gi, " ");
  for (let pass = 0; pass < 2; pass++) {
    decoded = decoded
      .replace(/&#x([0-9a-f]{2,6});/gi, (_, hex) => {
        const cp = parseInt(hex, 16);
        return cp === 160 ? " " : cp >= 32 && cp <= 0x10ffff ? String.fromCodePoint(cp) : " ";
      })
      .replace(/&#(\d{2,6});/g, (_, dec) => {
        const cp = parseInt(dec, 10);
        return cp === 160 ? " " : cp >= 32 && cp <= 0x10ffff ? String.fromCodePoint(cp) : " ";
      })
      .replace(/&amp;/gi, "&")
      .replace(/&lt;/gi, "<")
      .replace(/&gt;/gi, ">")
      .replace(/&quot;|&ldquo;|&rdquo;/gi, '"')
      .replace(/&#39;|&apos;|&rsquo;|&lsquo;/gi, "'")
      .replace(/&nbsp;|&#160;/gi, " ")
      .replace(/&bull;|&#8226;/gi, "•")
      .replace(/&mdash;|&#8212;/gi, "—")
      .replace(/&ndash;|&#8211;/gi, "–")
      .replace(/&hellip;/gi, "...")
      .replace(/&middot;/gi, "·")
      .replace(/&reg;/gi, "®")
      .replace(/&trade;/gi, "™")
      .replace(/&copy;/gi, "©");
  }
  decoded = decoded
    .replace(/[\u200B-\u200D\uFEFF\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "")
    .replace(/[\u00A0\u202F\u2007]/g, " ");

  const structured = decoded
    .replace(/<\s*br\s*\/?\s*>/gi, "\n")
    .replace(/<\/\s*(p|div|section|article|h1|h2|h3|h4|h5|h6|tr|ul|ol)\s*>/gi, "\n\n")
    .replace(/<\s*li[^>]*>/gi, "\n• ")
    .replace(/<\/\s*li\s*>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+•\s+/g, "\n• ")
    .replace(/[ \t]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  const blocks: string[] = [];
  for (const para of structured.split(/\n{2,}/)) {
    const cleanPara = para.trim();
    if (!cleanPara) continue;
    const lines = cleanPara
      .split("\n")
      .map((l) => l.trim())
      .filter((l) => l.length > 0);
    if (lines.length > 1 && lines.some((l) => l.startsWith("•"))) {
      blocks.push(...lines);
    } else {
      blocks.push(cleanPara.replace(/\n+/g, " "));
    }
  }
  return blocks;
}

function extractJobDates(job: JobRecord): {
  postedDate: string;
  closingDate: string;
  verifiedDate: string;
} {
  const plainDesc = (job.description || "").replace(/<[^>]+>/g, " ");
  const descDateMatch = plainDesc.match(
    /(?:posted|date posted|published|closing|deadline|apply by)\s*:?\s*([A-Z][a-z]+\s+\d{1,2},?\s+\d{4}|\d{1,2}\/\d{1,2}\/\d{2,4})/i
  );

  const posted =
    formatUniformDate(job.posted_label || job.posted_at || job.created_at || descDateMatch?.[1] || null, "Active Listing");
  const closing = formatUniformDate(job.last_date || null, "Open Until Filled");
  const verified = formatUniformDate(job.last_verified_at || (job as any).first_seen_at || job.created_at || null, "Active Listing");

  return { postedDate: posted, closingDate: closing, verifiedDate: verified };
}

function extractKeyHighlights(job: JobRecord): string[] {
  const text = `${job.title || ""} ${(job.description || "").replace(/<[^>]+>/g, " ")}`;
  const highlights: string[] = [];

  const techHits = [
    "SQL",
    "Snowflake",
    "Python",
    "dbt",
    "Tableau",
    "Power BI",
    "QlikView",
    "Qlik Sense",
    "ETL",
    "Data Warehouse"
  ].filter((t) => new RegExp(`\\b${t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(text));

  if (techHits.length > 0) {
    highlights.push(`Stack: ${techHits.slice(0, 6).join(", ")}`);
  }

  const expMatch = text.match(/(\d+\+?\s*(?:to\s*\d+\s*)?years?\s+(?:of\s+)?(?:experience|exp)[^.;\n]{0,70})/i);
  if (expMatch?.[1]) {
    highlights.push(`Experience: ${expMatch[1].trim()}`);
  }

  const eduMatch = text.match(/\b(bachelor'?s?|master'?s?|mba|b\.s\.|m\.s\.|degree)\s+(?:in\s+)?[a-z\s,&/]{3,40}/i);
  if (eduMatch?.[0]) {
    highlights.push(`Education: ${eduMatch[0].trim()}`);
  }

  return highlights.slice(0, 3);
}

function estimateMilesFromVirginiaBeach(job: JobRecord): { miles: number | null; label: string } {
  if (typeof job.miles_from_home === "number" && !Number.isNaN(job.miles_from_home)) {
    return {
      miles: job.miles_from_home,
      label: job.miles_from_home === 0 ? "" : `~${Math.round(job.miles_from_home)} mi`
    };
  }

  const loc = `${job.location || ""} ${job.zone || ""} ${job.work_mode || ""}`.toLowerCase();
  if (job.is_remote || /\bremote\b/i.test(loc)) {
    return { miles: 0, label: "Remote (0 mi)" };
  }

  const cityTable: { re: RegExp; miles: number }[] = [
    { re: /\bvirginia beach\b/i, miles: 5 },
    { re: /\bnorfolk\b|\bchesapeake\b|\bportsmouth\b|\bhampton\b|\bnewport news\b/i, miles: 18 },
    { re: /\bwilliamsburg\b/i, miles: 48 },
    { re: /\brichmond\b|\bglen allen\b|\bhenrico\b|\bchesterfield\b/i, miles: 95 },
    { re: /\bcharlottesville\b/i, miles: 155 },
    { re: /\bfredericksburg\b/i, miles: 145 },
    { re: /\bwashington,?\s*dc\b|\barlington\b|\balexandria\b|\bfalls church\b/i, miles: 195 },
    { re: /\bmclean\b|\btysons\b|\breston\b|\bherndon\b|\bashburn\b|\bfairfax\b|\bdmv\b/i, miles: 205 },
    { re: /\bbaltimore\b|\bannapolis\b|\bbethesda\b|\bsilver spring\b|\bmaryland\b|\bmd\b/i, miles: 225 },
    { re: /\braleigh\b|\bdurham\b|\bcharlotte\b|\bnorth carolina\b|\bnc\b/i, miles: 185 }
  ];

  for (const entry of cityTable) {
    if (entry.re.test(loc)) {
      return { miles: entry.miles, label: `~${entry.miles} mi` };
    }
  }

  if (/\bvirginia\b|\bva\b/i.test(loc)) {
    return { miles: 110, label: "~110 mi (VA)" };
  }

  return { miles: null, label: "US / Non-Local" };
}

function isLinkedInDirectAts(job: JobRecord): boolean {
  const rawUrl = String(job.url || "").trim();
  const srcField = String(job.source || "").toLowerCase();
  if (!rawUrl) return false;
  try {
    const u = new URL(rawUrl);
    const host = u.hostname.toLowerCase();
    const isDirectAts =
      !host.includes("linkedin.com") &&
      (host.includes("myworkdayjobs.com") ||
        host.includes("greenhouse.io") ||
        host.includes("ashbyhq.com") ||
        host.includes("lever.co") ||
        host.includes("smartrecruiters.com") ||
        host.includes("icims.com"));
    const hasLinkedInParam =
      (u.searchParams.get("source") || "").toLowerCase().includes("linkedin") ||
      srcField.includes("linkedin");
    return isDirectAts && hasLinkedInParam;
  } catch {
    return false;
  }
}

function normalizeDollarSalaryLabel(raw?: string | null): string {
  const txt = String(raw || "").trim();
  if (!txt || /^(not available|not specified|n\/a|none|—|-|salary not listed)$/i.test(txt)) {
    return "Salary not listed";
  }

  const parsed = parseSalaryRange(txt);
  if (parsed && typeof parsed.min === "number" && typeof parsed.max === "number") {
    const fmt = (n: number) => {
      if (n >= 1000) {
        const k = n / 1000;
        return Number.isInteger(k) ? `${k}k` : `${k.toFixed(1)}k`;
      }
      return `${n.toLocaleString("en-US")}`;
    };
    return parsed.min === parsed.max ? fmt(parsed.min) : `${fmt(parsed.min)} – ${fmt(parsed.max)}`;
  }

  return txt
    .replace(/\s*-\s*|\s*[–—]\s*/g, " – ")
    .replace(/(^|[\s(–—~])(\d+(?:,\d{3})*(?:\.\d+)?\s*[kK]?)(?=$|[\s)–—a-zA-Z])/g, (_m, prefix, numToken) => {
      const cleanToken = String(numToken).trim();
      return cleanToken.startsWith("$") ? `${prefix}${cleanToken}` : `${prefix}${cleanToken}`;
    });
}

function resolveSalaryInfo(job: JobRecord): { label: string; minAnnual: number | null } {
  const isUkSalary = resolveJobCountryAndState(job).country === "GB";
  const fixSym = (txt: string) => (isUkSalary ? txt.replace(/\$/g, "£") : txt.replace(/£/g, "$"));
  const combinedSource = [job.salary_range, job.description].filter(Boolean).join("\n");
  const rawPrimary = (job.salary_range || "").trim().replace(/(\$[\d,]+(?:\.\d+)?)\s*[-–—]+\s*\$?3(?:\.00)?\b/g, "$1+").replace(/(\$[\d,]+(?:\.\d+)?)\s*[-–—]+\s*\$?3(?:\.00)?\b/g, "$1+");

  const parseFromText = (txt: string): { label: string; minAnnual: number | null } | null => {
    if (!txt) return null;
    // Match annual ranges like $120,000 - $165,000, 100,000 - 125,000, or $120k - $150k
    const annualRange = txt.match(
      /(?:\$|USD\s*)?\s*(\d{2,3}(?:,\d{3})*(?:\.\d+)?|\d{2,3})\s*(k)?\s*(?:-|–|—|to)\s*(?:\$|USD\s*)?\s*(\d{2,3}(?:,\d{3})*(?:\.\d+)?|\d{2,3})\s*(k)?(?:\s*(?:per\s+year|per\s+annum|\/?\s*yr|annually|annual|usd))?/i
    );
    if (annualRange) {
      const toNum = (val: string, hasK?: string) => {
        const n = parseFloat(val.replace(/,/g, ""));
        if (Number.isNaN(n)) return null;
        return hasK || n < 1000 ? Math.round(n * 1000) : Math.round(n);
      };
      const lo = toNum(annualRange[1], annualRange[2]);
      const hi = toNum(annualRange[3], annualRange[4]);
      if (lo && lo >= 35000 && lo <= 600000) {
        const fmt = (n: number) => `${Math.round(n / 1000)}k`;
        return {
          label: hi && hi >= lo ? `${fmt(lo)} – ${fmt(hi)}` : `${fmt(lo)}+`,
          minAnnual: lo,
        };
      }
    }

    // Match hourly ranges like $45/hr - $65/hr or $50 - $70 per hour
    const hourlyRange = txt.match(
      /\$\s*(\d{2,3}(?:\.\d{1,2})?)\s*(?:-|–|—|to)?\s*\$?\s*(\d{2,3}(?:\.\d{1,2})?)?\s*(?:per\s+hour|\/\s*hr|hourly)/i
    );
    if (hourlyRange) {
      const loHr = parseFloat(hourlyRange[1]);
      const hiHr = hourlyRange[2] ? parseFloat(hourlyRange[2]) : null;
      if (!Number.isNaN(loHr) && loHr >= 15 && loHr <= 300) {
        const estAnnual = Math.round(loHr * 2080);
        return {
          label:
            hiHr && !Number.isNaN(hiHr) && hiHr >= loHr
              ? `${loHr}–${hiHr}/hr (~${Math.round(estAnnual / 1000)}k)`
              : `${loHr}/hr (~${Math.round(estAnnual / 1000)}k)`,
          minAnnual: estAnnual,
        };
      }
    }
    return null;
  };

  if (rawPrimary && !/^not\s+(available|specified|disclosed)$/i.test(rawPrimary)) {
    const parsedPrimary = parseFromText(rawPrimary);
    if (parsedPrimary) return { ...parsedPrimary, label: fixSym(parsedPrimary.label) };
    const rawCandidate = (job.salary_range || "").trim().replace(/(\$[\d,]+(?:\.\d+)?)\s*[-–—]+\s*\$?3(?:\.00)?\b/g, "$1+").replace(/(\$[\d,]+(?:\.\d+)?)\s*[-–—]+\s*\$?3(?:\.00)?\b/g, "$1+");
  const parsedRange = parseSalaryRange(rawCandidate);
  const isUkJob = resolveJobCountryAndState(job).country === "GB";
  const sym = isUkJob ? "£" : "$";
  const normalizedRaw = rawCandidate.replace(isUkJob ? /\$/g : /£/g, sym);
  const cleanLabel = !normalizedRaw || /^(not available|not specified|n\/a|none|—|-)$/i.test(normalizedRaw)
    ? "Salary not listed"
    : (parsedRange.formatted ? parsedRange.formatted.replace(isUkJob ? /\$/g : /£/g, sym) : normalizedRaw);
  return { label: normalizeDollarSalaryLabel(cleanLabel || rawPrimary), minAnnual: null };
  }

  const parsedFromDesc = parseFromText(combinedSource);
  if (parsedFromDesc) return parsedFromDesc;

  return { label: normalizeDollarSalaryLabel("Not available"), minAnnual: null };
}

function getRoleTrack(title: string): "ANALYST" | "ENGINEER" | "BI" | "SCIENTIST" {
  const t = (title || "").toLowerCase();
  if (/\b(business intelligence|\bbi\b(?!\s*-?\s*lingual\b)|power bi|tableau|reporting)\b/.test(t)) return "BI";
  if (/\b(data engineer|analytics engineer|data architect|data modeler|etl)\b/.test(t)) return "ENGINEER";
  if (/\b(data scientist|decision scien|machine learning|\bml\b|ai\b)\b/.test(t)) return "SCIENTIST";
  return "ANALYST";
}

function detectWorkStatus(job: JobRecord): WorkStatusKey {
  const ukBlob = `${job.title || ""} ${job.location || ""} ${job.description || ""}`;
  if (
    /\b(british citizen(ship)?|uk citizen(ship)?|uk nationals only|uk security clearance|sc clearance|dv clearance|no visa sponsorship|cannot sponsor visa|unable to sponsor)\b/i.test(ukBlob)
  ) {
    return "GC_OR_CITIZEN_REQ";
  }
  const code = (job.sponsorship_code || "").toUpperCase();
  const status = (job.sponsorship_status || "").trim();
  const combinedText = `${job.title || ""} ${status} ${job.description || ""} ${job.source || ""}`;

  if (
    code === "GC_OR_CITIZEN_REQ" ||
    code === "NO_SPONSORSHIP" ||
    code === "CITIZEN_ONLY" ||
    code === "CLEARANCE_REQUIRED" ||
    /gc\s*\/\s*citizen|citizen\s*required|no\s*sponsorship/i.test(status) ||
    /usajobs|federal/i.test(job.source || "") ||
    /\b(air force civilian|air national guard|veterans benefits administration|defense logistics agency|spacex)\b/i.test(job.company || "") ||
    GC_CITIZEN_REGEX.test(combinedText)
  ) {
    return "GC_OR_CITIZEN_REQ";
  }
  return "NOT_SPECIFIED";
}

function workStatusDisplay(key: WorkStatusKey, isUk = false): string {
  if (key === "GC_OR_CITIZEN_REQ") {
    return isUk ? "Requires UK Right to Work / Citizenship" : "Requires Green Card / Citizenship";
  }
  return "Not Specified";
}


  const classifyMastersRequirement = (title: string, desc: string): "MANDATORY" | "PREFERRED" | "NONE" => {
    const plain = [title || "", (desc || "").replace(/<[^>]+>/g, " ")].join(" ").replace(/\bscrum\s+masters?\b/gi, "");
    const hasMastersMention = /\b(master'?s|masters|master of science|master of arts|m\.s\.|m\.a\.|ms\s+degree|mba|graduate degree)\b/i.test(plain);
    if (!hasMastersMention) return "NONE";

    // Explicit preference or Bachelor's-or-Master's equivalence -> PREFERRED (not mandatory)
    const isPreferredOrEquivalent =
      /(master'?s|masters|master of science|m\.s\.|ms\s+degree|mba|graduate degree)[^.\n]{0,80}(preferred|plus|bonus|desired|nice to have|in lieu|or equivalent)/i.test(plain) ||
      /(preferred|plus|bonus|desired|nice to have)[^.\n]{0,80}(master'?s|masters|master of science|m\.s\.|ms\s+degree|mba|graduate degree)/i.test(plain) ||
      /(bachelor'?s|b\.s\.|b\.a\.|b\.c\.a\.|bca|undergraduate)[^.\n]{0,70}(or|\/|,|up to)[^.\n]{0,40}(master'?s|masters|master of science|m\.s\.|ms\s+degree|mba|graduate degree)/i.test(plain);
    if (isPreferredOrEquivalent) return "PREFERRED";

    // Explicit mandatory phrasing OR Master's listed inside Required/Minimum Qualifications section
    const isMandatory =
      /(required|must have|must possess|mandatory|minimum qualification|minimum requirement|basic qualification)[^.\n]{0,90}(master'?s|masters|master of science|m\.s\.|ms\s+degree|mba|graduate degree)/i.test(plain) ||
      /(master'?s|masters|master of science|m\.s\.|ms\s+degree|mba|graduate degree)[^.\n]{0,90}(required|is required|must|mandatory)/i.test(plain) ||
      /(?:required qualifications|minimum qualifications|basic qualifications|what you need)[\s\S]{0,450}\b(master'?s|masters|master of science|m\.s\.|ms\s+degree|mba|graduate degree)\b/i.test(plain);

    return isMandatory ? "MANDATORY" : "PREFERRED";
  };

  const extractYearsExperience = (title: string, desc: string): number | null => {
    const text = [title || "", desc || ""].join(" ").toLowerCase();
    const matches = [...text.matchAll(/(\d{1,2})\s*\+?\s*(?:-\s*\d{1,2})?\s*\+?\s*years?\s+(?:of\s+)?(?:relevant\s+|professional\s+|analytics?\s+|data\s+)?experience/g)];
    if (matches.length === 0) {
      if (/\b(staff|principal|lead|director|head of|vp)\b/.test(text)) return 8;
      if (/\b(senior|sr\.?)\b/.test(text)) return 5;
      return null;
    }
    const nums = matches.map((m) => Number(m[1])).filter((n) => n > 0 && n <= 30);
    return nums.length ? Math.min(...nums) : null;
  };

function getAtsProviderBadge(url?: string | null): string {
  const u = (url || "").toLowerCase();
  if (u.includes("myworkdayjobs.com")) return "Workday";
  if (u.includes("greenhouse.io")) return "Greenhouse";
  if (u.includes("lever.co")) return "Lever";
  if (u.includes("ashbyhq.com")) return "Ashby";
  if (u.includes("icims.com")) return "iCIMS";
  if (u.includes("smartrecruiters.com")) return "SmartRecruiters";
  if (u.includes("taleo.net")) return "Taleo";
  return "Direct ATS";
}

function normalizeCityFacetLabel(rawLocation?: string | null, isRemote?: boolean | null): string {
  const raw = String(rawLocation || "").trim();
  if (!raw) return isRemote ? "Remote" : "";
  const segments = raw.split(/[;|•]/).map((s) => s.trim()).filter(Boolean);
  for (const seg of segments) {
    const cleaned = seg.replace(/\s*-\s*(remote|hybrid|onsite|on-site)$/i, "").trim();
    if (/^(san francisco|sf|san francisco bay area)(\s*,.*)?$/i.test(cleaned) || /^ca\s*-\s*san francisco/i.test(cleaned)) {
      return "San Francisco, CA";
    }
  }
  const first = segments[0].replace(/\s*-\s*(remote|hybrid|onsite|on-site)$/i, "").trim();
  if (isRemote && /^remote$/i.test(first)) return "Remote";
  return first;
}

function formatReqBadge(reqId?: string | null): string | null {
  if (!reqId || /^eyJ[A-Za-z0-9+/=_-]{8,}/.test(String(reqId).trim())) return null;
  if (!reqId) return null;
  const clean = reqId.trim();
  if (!clean || /^(EXT|GJ|LI|LI-IDX|WD)$/i.test(clean)) return null;
  if (clean.length > 14) return `Req #${clean.slice(0, 10)}…`;
  return `Req #${clean}`;
}

function buildMasterProfileSuggestions(
  headline: string,
  skillsText: string,
  summaryText: string,
  rolesList: ResumeExperienceRole[],
  activeTitlesList: string[]
): string[] {
  const blob = `${headline} ${skillsText} ${summaryText} ${rolesList.map((r) => `${r.title} ${r.org}`).join(" ")}`.toLowerCase();
  const candidates: string[] = [];

  if (/analyst|analytics|sql/.test(blob)) {
    candidates.push("Senior Data Analyst", "Lead Data Analyst", "Principal Data Analyst");
  }
  if (/finance|mart|billing|revenue/.test(blob)) {
    candidates.push("Senior Finance Data Analyst", "Revenue & Billing Analytics Lead");
  }
  if (/warehouse|snowflake|etl|data engineering|mapping/.test(blob)) {
    candidates.push("Data Warehouse Analyst", "Senior ETL / Data Mapping Specialist", "Analytics Engineering Lead");
  }
  if (/tableau|power bi|qlik|bi\b|dashboard/.test(blob)) {
    candidates.push("Senior Business Intelligence Analyst", "BI & Reporting Lead");
  }
  if (/lead|team|coach|manage|mentor/.test(blob)) {
    candidates.push("Analytics Manager", "Data & Analytics Lead");
  }

  return Array.from(new Set(candidates)).filter(
    (c) => !activeTitlesList.some((act) => act.toLowerCase() === c.toLowerCase())
  );
}

const DEFAULT_TARGET_TITLES = [
  "Senior Data Analyst",
  "Lead Data Analyst",
  "Principal Data Analyst",
  "Senior Finance Data Analyst",
  "Revenue & Billing Analytics Lead",
  "Data Warehouse Analyst",
  "Senior ETL / Data Mapping Specialist",
  "Analytics Engineering Lead",
  "Senior Business Intelligence Analyst",
  "BI & Reporting Lead",
  "Analytics Manager",
  "Data & Analytics Lead"
].join(", ");

const TITLE_EQUIVALENTS: Record<string, RegExp> = {
  "senior data analyst": /\b(senior|sr\.?|lead|principal|staff)?\s*(data|reporting|insights|product|marketing|operations|supply chain|clinical|healthcare)\s*analyst\b/i,
  "lead data analyst": /\b(lead|senior|sr\.?|principal|staff)\s*(data|bi|business intelligence|analytics)\s*(analyst|lead)\b/i,
  "principal data analyst": /\b(principal|staff|lead|senior)\s*(data|analytics|decision science)\s*(analyst|scientist)\b/i,
  "senior finance data analyst": /\b(finance|financial|fp&a|accounting|revenue|billing)\s*(data\s*)?analyst\b/i,
  "revenue & billing analytics lead": /\b(revenue|billing|pricing|commercial|monetization)\s*(data\s*)?(analyst|analytics|lead|manager)\b/i,
  "data warehouse analyst": /\b(data\s*warehouse|snowflake|dbt|data\s*mart|data\s*modeler|bi\s*warehouse)\s*(analyst|engineer|developer|architect)?\b/i,
  "senior etl / data mapping specialist": /\b(etl|data\s*mapping|data\s*integration|data\s*pipeline|informatica|talend|ssis|data\s*quality|data\s*governance)\s*(specialist|analyst|developer|engineer|lead)?\b/i,
  "analytics engineering lead": /\b(analytics\s*engineer|analytics\s*engineering|dbt|data\s*platform\s*lead)\b/i,
  "senior business intelligence analyst": /\b(business\s*intelligence|\bbi\b(?!\s*-?\s*lingual\b)|power\s*bi|tableau|qlik|looker)\s*(analyst|developer|engineer|specialist)\b/i,
  "bi & reporting lead": /\b(business\s*intelligence|\bbi\b(?!\s*-?\s*lingual\b)|reporting|dashboard)\s*(lead|manager|architect|developer|analyst)\b/i,
  "analytics manager": /\b(analytics|data\s*analytics|business\s*intelligence|\bbi\b(?!\s*-?\s*lingual\b)|data\s*science)\s*(manager|director|head)\b/i,
  "data & analytics lead": /\b(data\s*&\s*analytics|data\s*and\s*analytics|analytics\s*lead|data\s*lead|lead\s*analyst)\b/i
};

function matchesAnyUserTargetTitle(jobTitle: string, targetTitles: string[]): boolean {
  const tLower = (jobTitle || "").toLowerCase().trim();
  if (!tLower) return false;
  return targetTitles.some((rawTarget) => {
    const targetLower = rawTarget.toLowerCase().trim();
    if (!targetLower) return false;
    if (tLower.includes(targetLower)) return true;
    const eqRegex = TITLE_EQUIVALENTS[targetLower];
    if (eqRegex && eqRegex.test(tLower)) return true;
    // Fallback for custom user-entered roles (e.g., "Project Manager", "Cloud Architect"): require all significant words
    const tokens = targetLower
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length >= 3 && !["and", "the", "for", "with", "lead", "senior", "principal"].includes(w));
    return tokens.length > 0 && tokens.every((tok) => new RegExp(`\\b${tok}\\b`, "i").test(tLower));
  });
}

function parseProfileFromUrlOrText(profileUrl: string, pastedText: string) {
  const combined = `${profileUrl} ${pastedText}`.trim();
  const skillsDetected = [
    "SQL",
    "Python",
    "R",
    "Snowflake",
    "Tableau",
    "Power BI",
    "QlikView",
    "Qlik Sense",
    "ETL Optimization",
    "Data Warehouse Design",
    "Data Mapping",
    "Finance Data Mart",
    "Data Governance"
  ].filter((sk) => new RegExp(`\\b${sk.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(combined));

  let slugName: string | null = null;
  const liMatch = profileUrl.match(/linkedin\.com\/in\/([a-z0-9-]+)/i);
  if (liMatch?.[1]) {
    const rawSlug = liMatch[1].replace(/\d+$/, "").replace(/-/g, " ").trim();
    if (rawSlug.length > 2) {
      slugName = rawSlug
        .split(/\s+/)
        .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
        .join(" ");
    }
  }

  const lines = pastedText
    .split(/\n+/)
    .map((l) => l.trim())
    .filter(Boolean);

  return {
    inferredName: slugName || lines[0] || null,
    inferredHeadline: lines.find((l) => /analyst|engineer|data|manager|lead|scientist/i.test(l) && l.length < 130) || null,
    inferredSummary: lines.length > 1 ? lines.slice(0, 4).join(" ").slice(0, 480) : null,
    skillsDetected
  };
}

function evaluateCandidateScore(job: JobRecord, profileSkillsLower: string[]) {
  const title = job.title || "";
  const fullText = `${title} ${job.description || ""} ${(job.keywords || []).join(" ")}`.toLowerCase();
  const track = getRoleTrack(title);

  const trackPts = track === "ANALYST" ? 94 : track === "BI" || track === "ENGINEER" ? 88 : 78;
  const matched = TARGET_STACK.filter((s) => fullText.includes(s.key) || profileSkillsLower.includes(s.key));
  const skillMatchPct = Math.min(100, Math.max(45, 50 + matched.length * 10));

  const distInfo = estimateMilesFromVirginiaBeach(job);
  const locText = `${job.zone || ""} ${job.location || ""} ${job.work_mode || ""}`.toLowerCase();
  const isVA = /virginia|\bva\b|dmv|richmond|mclean|arlington|reston|norfolk|virginia beach|dc|maryland/i.test(locText);
  const isRemote = Boolean(job.is_remote) || /remote/i.test(locText);
  const geoMatchPct = isVA ? 98 : isRemote ? 94 : 68;

  let score = 66;
  const factors: { label: string; delta: string; positive: boolean }[] = [];

  if (track === "ANALYST") {
    score += 15;
    factors.push({ label: "Core Data / Analytics track", delta: "+15", positive: true });
  } else if (track === "BI" || track === "ENGINEER") {
    score += 12;
    factors.push({ label: "Adjacent BI / Data Engineering track", delta: "+12", positive: true });
  } else {
    score += 6;
    factors.push({ label: "Data Science / ML specialization", delta: "+6", positive: true });
  }

  if (/\b(senior|sr\.?|lead|principal)\b/i.test(title)) {
    score += 8;
    factors.push({ label: "Senior / Lead level match", delta: "+8", positive: true });
  } else if (/\b(manager|architect|staff)\b/i.test(title)) {
    score += 6;
    factors.push({ label: "Staff / Architect / Manager scope", delta: "+6", positive: true });
  } else {
    score += 3;
    factors.push({ label: "Mid-level analytics scope", delta: "+3", positive: true });
  }

  const stackPts = Math.min(12, matched.reduce((sum, s) => sum + s.weight, 0));
  if (stackPts > 0) {
    score += stackPts;
    factors.push({
      label: `Stack: ${matched.slice(0, 4).map((m) => m.label).join(", ")}`,
      delta: `+${stackPts}`,
      positive: true
    });
  }

  if (isVA) {
    score += 5;
    factors.push({ label: `VA / DMV corridor (${distInfo.label})`, delta: "+5", positive: true });
  } else if (isRemote) {
    score += 4;
    factors.push({ label: "US Remote eligible", delta: "+4", positive: true });
  } else {
    score -= 5;
    factors.push({ label: `Outside VA / Non-Remote (${distInfo.label})`, delta: "-5", positive: false });
  }

  const isUkRole = resolveJobCountryAndState(job).country === "GB";
  const workStatus = detectWorkStatus(job);
  if (workStatus === "GC_OR_CITIZEN_REQ") {
    factors.push({ label: isUkRole ? "Requires UK Right to Work / Citizenship" : "Requires Green Card / Citizenship", delta: "Note", positive: false });
  } else {
    factors.push({ label: "Work status: Not Specified", delta: "0", positive: true });
  }

  const salaryInfo = resolveSalaryInfo(job);
  const datesInfo = extractJobDates(job);
  const highlights = extractKeyHighlights(job);
  const isFortune500 = isFortune500Company(job.company);
  if (isLinkedInDirectAts(job)) {
    score += 5;
    factors.push({ label: "LinkedIn-sourced direct ATS link", delta: "+5", positive: true });
  }
  const finalScore = Math.max(55, Math.min(98, score));

  return {
    score: finalScore,
    isFortune500,
    track,
    trackPts,
    skillMatchPct,
    geoMatchPct,
    miles: distInfo.miles,
    distanceLabel: distInfo.label,
    factors,
    workStatus,
    workStatusText: workStatusDisplay(workStatus, isUkRole),
    salaryLabel: salaryInfo.label,
    minSalaryAnnual: salaryInfo.minAnnual,
    dates: datesInfo,
    highlights,
    formattedBlocks: [] as string[]
  };
}

const DEFAULT_ROLES: ResumeExperienceRole[] = [];

function resolveCleanWorkMode(job: { work_mode?: string | null; is_remote?: boolean | null; location?: string | null; description?: string | null }): "Remote" | "Hybrid" | "On-site" {
  const raw = String(job.work_mode || "").trim().toLowerCase();
  const locDesc = `${job.location || ""} ${job.description || ""}`.toLowerCase();
  if (raw.includes("remote") || job.is_remote || /\bremote\b/.test(String(job.location || "").toLowerCase())) {
    return "Remote";
  }
  if (raw.includes("hybrid") || /\bhybrid\b/.test(locDesc)) {
    return "Hybrid";
  }
  if (raw.includes("on-?site") || raw.includes("onsite") || raw.includes("in-office") || raw.includes("in office") || /\b(on-?site|onsite)\b/.test(locDesc)) {
    return "On-site";
  }
  return "On-site";
}

function resolveCleanJobType(job: { job_type?: string | null; title?: string | null; description?: string | null }): "Full-time" | "Contract" | "Internship" | "Part-time" {
  const raw = String(job.job_type || "").trim().toLowerCase();
  const title = String(job.title || "").trim().toLowerCase();
  const desc = String(job.description || "").slice(0, 1200).toLowerCase();
  if (/\b(intern|internship|co-op|coop)\b/.test(raw) || /\b(intern|internship|co-op|coop)\b/.test(title)) {
    return "Internship";
  }
  if (/\b(contract|contractor|c2c|corp-to-corp|w2 contract|temporary|temp\b)\b/.test(raw) || /\b(contract|contractor|c2c|temporary)\b/.test(title)) {
    return "Contract";
  }
  if (/\b(part-?time)\b/.test(raw) || /\b(part-?time)\b/.test(title)) {
    return "Part-time";
  }
  if (/\b(contract|corp-to-corp|c2c)\b/.test(desc) && !/\bfull-?time\b/.test(desc)) {
    return "Contract";
  }
  if (/\b(part-?time)\b/.test(desc) && !/\bfull-?time\b/.test(desc)) {
    return "Part-time";
  }
  return "Full-time";
}

const US_STATE_NAMES: Record<string, string> = {
  alabama: "AL", alaska: "AK", arizona: "AZ", arkansas: "AR", california: "CA",
  colorado: "CO", connecticut: "CT", delaware: "DE", florida: "FL", georgia: "GA",
  hawaii: "HI", idaho: "ID", illinois: "IL", indiana: "IN", iowa: "IA",
  kansas: "KS", kentucky: "KY", louisiana: "LA", maine: "ME", maryland: "MD",
  massachusetts: "MA", michigan: "MI", minnesota: "MN", mississippi: "MS", missouri: "MO",
  montana: "MT", nebraska: "NE", nevada: "NV", "new hampshire": "NH", "new jersey": "NJ",
  "new mexico": "NM", "new york": "NY", "north carolina": "NC", "north dakota": "ND", ohio: "OH",
  oklahoma: "OK", oregon: "OR", pennsylvania: "PA", "rhode island": "RI", "south carolina": "SC",
  "south dakota": "SD", tennessee: "TN", texas: "TX", utah: "UT", vermont: "VT",
  virginia: "VA", washington: "WA", "west virginia": "WV", wisconsin: "WI", wyoming: "WY",
  "district of columbia": "DC", "washington, d.c.": "DC", "washington dc": "DC"
};

function resolveJobCountryAndState(job: any): { country: string; state: string; states: string[]; isNationwideRemote: boolean } {
  const rawCountry = String(job.country_code || "").trim().toUpperCase();
  const rawState = String(job.state || "").trim().toUpperCase();
  const loc = String(job.location || "").trim();
  const locLower = loc.toLowerCase();
  const validCodes = new Set(Object.values(US_STATE_NAMES));
  const found = new Set<string>();

  if (rawState && rawState !== "ALL") {
    for (const part of rawState.split(/[,\s;/|]+/)) {
      if (validCodes.has(part)) found.add(part);
    }
  }

  if (loc) {
    for (const [fullName, abbr] of Object.entries(US_STATE_NAMES)) {
      if (new RegExp(`\\b${fullName}\\b`, "i").test(locLower)) found.add(abbr);
    }
    for (const m of loc.matchAll(/,\s*([A-Z]{2})(?=$|[,\s;•|)\/\-])/g)) {
      if (validCodes.has(m[1])) found.add(m[1]);
    }
    for (const m of loc.matchAll(/(?:^|[;|•])\s*([A-Z]{2})\s*[-–—]\s*[A-Za-z]/g)) {
      if (validCodes.has(m[1])) found.add(m[1]);
    }
    for (const m of loc.matchAll(/remote\s*[-–—:]\s*([A-Z]{2}(?:\s*\/\s*[A-Z]{2})*)/gi)) {
      for (const code of m[1].toUpperCase().split(/\s*\/\s*/)) {
        if (validCodes.has(code)) found.add(code);
      }
    }
    const cityMap: Array<[RegExp, string[]]> = [
      [/\b(new york city|nyc|manhattan|brooklyn|queens|white plains|madhive hq)\b/i, ["NY"]],
      [/\b(san francisco|bay area|sf bay|san jose|sunnyvale|mountain view|palo alto|menlo park|cupertino|santa clara|los angeles|san diego|irvine|redwood city|san mateo|foster city|redlands|beverly hills|oakland|el segundo|burbank|hawthorne|commerce|montebello|salinas)\b/i, ["CA"]],
      [/\b(seattle|bellevue|redmond|kirkland|woodinville)\b/i, ["WA"]],
      [/\b(austin|dallas|houston|san antonio|plano|westlake|frisco|starbase|bastrop|addison)\b/i, ["TX"]],
      [/\b(chicago|deerfield|rosemont)\b/i, ["IL"]],
      [/\b(boston|cambridge|waltham|marlborough)\b/i, ["MA"]],
      [/\b(atlanta|alpharetta)\b/i, ["GA"]],
      [/\b(charlotte|raleigh|durham)\b/i, ["NC"]],
      [/\b(denver|boulder|englewood|greenwood village)\b/i, ["CO"]],
      [/\b(miami|tampa|orlando|fort lauderdale|jacksonville|lake mary|st\.?\s*augustine)\b/i, ["FL"]],
      [/\b(mclean|arlington|reston|tysons|herndon|richmond|norfolk|virginia beach|ashburn|vienna|alexandria|sterling|hampton|glen allen|quantico|newport news)\b/i, ["VA"]],
      [/\b(bethesda|rockville|silver spring|baltimore|annapolis|fort meade)\b/i, ["MD"]],
      [/\b(dmv)\b/i, ["DC", "MD", "VA"]],
      [/\b(jersey city|hoboken|newark|princeton|lyndhurst|east brunswick)\b/i, ["NJ"]],
      [/\b(philadelphia|pittsburgh|radnor|york|canonsburg)\b/i, ["PA"]],
      [/\b(phoenix|scottsdale)\b/i, ["AZ"]],
      [/\b(detroit|livonia|ada)\b/i, ["MI"]],
      [/\b(minneapolis|minnetonka|rochester)\b/i, ["MN"]],
      [/\b(milwaukee|madison|menomonee falls)\b/i, ["WI"]],
      [/\b(salt lake city|murray|draper|cottonwood heights)\b/i, ["UT"]],
    ];
    for (const [rx, codes] of cityMap) {
      if (rx.test(loc)) codes.forEach((c) => found.add(c));
    }
  }

  let states = [...found].sort();
  let country = resolveCatalogCountry(`${loc} ${job.salary_range || ""}`, states.length ? "US" : rawCountry, job.zone);
  if (country === "GB" || country === "GL") {
    states = [];
  }

  const wm = String(job.work_mode || "").toLowerCase();
  const explicitlyNonRemote = wm === "hybrid" || wm === "on-site" || /\b(hybrid|on-?site)\b/i.test(loc);
  const explicitlyRemote = Boolean(job.is_remote) || wm === "remote" || /\b(remote|anywhere|virtual)\b/i.test(loc);
  const isNationwideRemote =
    country === "US" &&
    states.length === 0 &&
    (rawState === "ALL" || (explicitlyRemote && !explicitlyNonRemote));

  const state = states[0] || (isNationwideRemote ? "ALL" : "");
  return { country, state, states, isNationwideRemote };
}

// DUP_CURR_FIX
function cleanCurrencyDisplay(val?: string | null): string {
  if (!val) return 'Salary Not Disclosed';
  return String(val)
    .replace(/(£|€|\$)\s*(?=\1)/g, '$1')
    .replace(/(?:£{2,}|€{2,}|\${2,})/g, (m) => m[0])
    .replace(/(\d[\d,.kK]*)\s*(?:£+|€+|\$+)$/g, '$1')
    .trim();
}
function formatAddedEasternTime(iso?: string | null): string | null {
  if (!iso) return null;
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return null;
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  }).format(dt);
}

function extractJobStates(job: any): string[] {
  const raw = [job?.state, job?.location, job?.city].filter(Boolean).join(" ");
  const matches = new Set<string>();
  const codeRe = /\b(AL|AK|AZ|AR|CA|CO|CT|DE|FL|GA|HI|ID|IL|IN|IA|KS|KY|LA|ME|MD|MA|MI|MN|MS|MO|MT|NE|NV|NH|NJ|NM|NY|NC|ND|OH|OK|OR|PA|RI|SC|SD|TN|TX|UT|VT|VA|WA|WV|WI|WY|DC)\b/g;
  for (const m of raw.matchAll(codeRe)) matches.add(m[1]);
  const stateNames: Record<string, string> = {
    virginia: "VA", maryland: "MD", texas: "TX", california: "CA", "new york": "NY",
    florida: "FL", illinois: "IL", massachusetts: "MA", washington: "WA", colorado: "CO",
    "north carolina": "NC", "new jersey": "NJ", pennsylvania: "PA", georgia: "GA", ohio: "OH",
  };
  const lower = raw.toLowerCase();
  for (const [name, code] of Object.entries(stateNames)) {
    if (lower.includes(name)) matches.add(code);
  }
  return Array.from(matches);
}

const US_STATE_NAME_TO_CODE: Record<string, string> = {
  alabama: "AL", alaska: "AK", arizona: "AZ", arkansas: "AR", california: "CA",
  colorado: "CO", connecticut: "CT", delaware: "DE", florida: "FL", georgia: "GA",
  hawaii: "HI", idaho: "ID", illinois: "IL", indiana: "IN", iowa: "IA",
  kansas: "KS", kentucky: "KY", louisiana: "LA", maine: "ME", maryland: "MD",
  massachusetts: "MA", michigan: "MI", minnesota: "MN", mississippi: "MS", missouri: "MO",
  montana: "MT", nebraska: "NE", nevada: "NV", "new hampshire": "NH", "new jersey": "NJ",
  "new mexico": "NM", "new york": "NY", "north carolina": "NC", "north dakota": "ND", ohio: "OH",
  oklahoma: "OK", oregon: "OR", pennsylvania: "PA", "rhode island": "RI", "south carolina": "SC",
  "south dakota": "SD", tennessee: "TN", texas: "TX", utah: "UT", vermont: "VT",
  virginia: "VA", washington: "WA", "west virginia": "WV", wisconsin: "WI", wyoming: "WY",
  "district of columbia": "DC", "washington dc": "DC", "washington, dc": "DC", "d.c.": "DC",
};
const VALID_US_STATE_CODES = new Set(Object.values(US_STATE_NAME_TO_CODE));

function normalizeUsStateCode(raw: string): string {
  const s = String(raw || "").trim();
  if (!s) return "";
  const upper = s.toUpperCase();
  if (VALID_US_STATE_CODES.has(upper)) return upper;
  const lower = s.toLowerCase().replace(/\s+/g, " ");
  if (US_STATE_NAME_TO_CODE[lower]) return US_STATE_NAME_TO_CODE[lower];
  const tail = s.match(/,\s*([A-Za-z]{2})$/);
  if (tail && VALID_US_STATE_CODES.has(tail[1].toUpperCase())) return tail[1].toUpperCase();
  return "";
}

export default function EnterpriseJobsDashboard({ initialJobs }: Props) {
  const [hasMounted, setHasMounted] = useState(false);
  React.useEffect(() => { setHasMounted(true); }, []);
  const [activeIndustry, setActiveIndustry] = useState<IndustryId>("ALL");
  const [selectedIndustries, setSelectedIndustries] = useState<Exclude<IndustryId, "ALL">[]>([]);

  React.useEffect(() => {
    try {
      const savedInd = normalizeIndustryId(localStorage.getItem("careerai_industry") || "ALL");
      if (savedInd !== "ALL") setActiveIndustry(savedInd);
      const raw = localStorage.getItem("careerai_industries");
      const parsed = raw ? JSON.parse(raw) : [];
      if (Array.isArray(parsed)) {
        const cleaned = Array.from(
          new Set(
            parsed
              .map((x: any) => normalizeIndustryId(String(x)))
              .filter((id: IndustryId): id is Exclude<IndustryId, "ALL"> => id !== "ALL")
          )
        );
        if (cleaned.length > 0) setSelectedIndustries(cleaned);
      }
    } catch {}
  }, []);

  const [sidebarIndustryOpen, setSidebarIndustryOpen] = useState(false);
  const [allRolesMode, setAllRolesMode] = useState(false);
  const [bypassTitleGate, setBypassTitleGate] = useState<boolean>(false);
  const [liveJobs, setLiveJobs] = useState<JobRecord[]>(initialJobs || []);
  const [syncingLive, setSyncingLive] = useState<boolean>(false);
  const [syncStatusBanner, setSyncStatusBanner] = useState<string | null>(null);

  React.useEffect(() => {
    // hydrateMasterProfileOnce from saved storage or /api/profile
    try {
      const cached = localStorage.getItem("careerai_master_profile");
      if (cached) {
        const parsed = normalizeProfilePayload(JSON.parse(cached));
      }
    } catch {}
    setLiveJobs(initialJobs || []);
    let cancelled = false;
    const hydrateAllPages = async () => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      const mergedMap = new Map<string, JobRecord>();
      for (const j of initialJobs || []) {
        if (j?.id) mergedMap.set(j.id, j);
      }
      let maxPages = 12;
      let hitBackpressure = false;
      const fetchPage = async (page: number) => {
        try {
          if (page > 0) await new Promise((resolve) => setTimeout(resolve, 260));
          let r = await fetch(`/api/jobs/verified?page=${page}&limit=500`, { credentials: "include" });
          for (let attempt = 0; attempt < 2 && (r.status === 429 || r.status === 503); attempt++) {
            await new Promise((resolve) => setTimeout(resolve, 800 * (attempt + 1)));
            r = await fetch(`/api/jobs/verified?page=${page}&limit=500`, { credentials: "include" });
          }
          if (r.status === 429 || r.status === 503) {
            hitBackpressure = true;
            return [];
          }
          if (!r.ok) return [];
          if (page === 0) {
            const isPreview = r.headers.get("x-careerai-preview-only") === "1";
            const hdrTotal = Number(r.headers.get("x-careerai-total") || "0");
            if (isPreview) {
              setSyncStatusBanner("Preview mode active (10-row page cap): sign in or verify session cookies for full catalog.");
            }
            if (Number.isFinite(hdrTotal) && hdrTotal > 0) {
              maxPages = Math.min(12, Math.max(1, Math.ceil(hdrTotal / 500)));
            }
          }
          const batch = await r.json();
          return Array.isArray(batch) ? batch.filter((item) => item && typeof item === "object" && item.id) : [];
        } catch {
          return [];
        }
      };
      for (let page = 0; page < maxPages && !hitBackpressure; page++) {
        if (cancelled) break;
        const batch = await fetchPage(page);
        if (!Array.isArray(batch) || batch.length === 0) break;
        for (const item of batch) {
          if (item?.id && !/ukraine/i.test(String(item.location || ""))) {
            mergedMap.set(item.id, item);
          }
        }
        if (!cancelled && (page === 0 || page % 2 === 1 || batch.length < 500)) {
          setLiveJobs(normalizeAndDeduplicateCatalog(Array.from(mergedMap.values())));
        }
        if (batch.length < 500) break;
      }
      if (hitBackpressure && mergedMap.size > 0) {
        setSyncStatusBanner(`Rate-limited during hydration; showing ${mergedMap.size} loaded roles.`);
      }
      const savedInitCountry = (() => {
        try {
          const full = JSON.parse(localStorage.getItem("careerai_full_prefs_v1") || "{}");
          return String(full?.country || localStorage.getItem("careerai_country") || "US").toUpperCase();
        } catch {
          return "US";
        }
      })();
      for (let gbPage = 0; savedInitCountry === "GB" && gbPage < 6; gbPage++) {
        if (cancelled) break;
        try {
          const gbRes = await fetch(`/api/jobs/verified?country=GB&page=${gbPage}&limit=500`);
          if (!gbRes.ok) break;
          const gbBatch = await gbRes.json();
          if (!Array.isArray(gbBatch) || gbBatch.length === 0) break;
          for (const item of gbBatch) {
            if (item?.id && !/ukraine/i.test(String(item.location || ""))) {
              mergedMap.set(item.id, item);
            }
          }
          if (!cancelled) {
            setLiveJobs(normalizeAndDeduplicateCatalog(Array.from(mergedMap.values())));
          }
          if (gbBatch.length < 500) break;
        } catch {
          break;
        }
      }
    };
    void hydrateAllPages();
    const intervalId = window.setInterval(hydrateAllPages, 10 * 60 * 1000);
    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
    };
  }, [initialJobs]);

  const runLiveSync = React.useCallback(async (silent = false, roleOverride?: string) => {
    setSyncingLive(true);
    try {
      const cleanRole = (roleOverride || "").trim();
      const res = await fetch("/api/jobs/live-sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(cleanRole ? { role: cleanRole } : {})
      }).catch(() => null);

      let addedFromPayload = 0;
      if (res && res.ok) {
        const payload = await res.json().catch(() => null);
        const incomingList = Array.isArray(payload?.jobs)
          ? payload.jobs
          : Array.isArray(payload?.data)
            ? payload.data
            : [];
        if (incomingList.length > 0) {
          setLiveJobs((prev) => {
            const seen = new Set(prev.map((j) => j.id));
            const merged = [...prev];
            for (const row of incomingList) {
              if (row && row.id && !seen.has(row.id)) {
                seen.add(row.id);
                merged.unshift(row);
                addedFromPayload += 1;
              }
            }
            return merged;
          });
        }
        const reported = Number(payload?.inserted ?? payload?.upserted ?? payload?.count ?? addedFromPayload ?? 0);
        if (reported > 0) {
          setVisibleLimit((prev) => Math.max(prev, prev + Math.min(100, reported)));
        }
      }

      const freshRes = await fetch(`/api/jobs/verified?page=0&limit=500&t=${Date.now()}`, { cache: "no-store" }).catch(() => null);
      if (freshRes && freshRes.ok) {
        const freshRows = await freshRes.json().catch(() => []);
        if (Array.isArray(freshRows) && freshRows.length > 0) {
          setLiveJobs((prev) => {
            const byId = new Map<string, JobRecord>();
            for (const item of freshRows) {
              if (item && typeof item === "object" && item.id) byId.set(item.id, item);
            }
            for (const item of prev) {
              if (item && typeof item === "object" && item.id && !byId.has(item.id)) {
                byId.set(item.id, item);
              }
            }
            return Array.from(byId.values());
          });
        }
      }

      if (!silent) {
        setSyncStatusBanner(
          addedFromPayload > 0
            ? `Refreshed & loaded +${addedFromPayload} new roles.`
            : "Feed refreshed from live catalog."
        );
      }
    } catch {
      if (!silent) setSyncStatusBanner("Feed refresh completed with cached catalog.");
    } finally {
      setSyncingLive(false);
    }
  }, []);
  // CAREERAI_AUTO_POLL_3M: keep dashboard fresh automatically every 3 minutes while visible
  useEffect(() => {
    const refreshLiveCatalog = () => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      const prefCountry = localStorage.getItem("careerai_country") || "";
      const prefIndustry = localStorage.getItem("careerai_industry") || "ALL";
      const pollQs = new URLSearchParams({ page: "0", limit: "250" });
      if (prefCountry) pollQs.set("country", prefCountry);
      if (prefIndustry && prefIndustry !== "ALL") pollQs.set("industry", prefIndustry);
      fetch(`/api/jobs/verified?${pollQs.toString()}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          const safeBatch = Array.isArray(data) ? data.filter((x) => x && typeof x === "object" && x.id) : [];
          if (safeBatch.length > 0) {
            setLiveJobs((prev) => {
              const map = new Map(prev.map((x) => [x.id, x]));
              for (const item of safeBatch) if (item?.id) map.set(item.id, item);
              const nextList = normalizeAndDeduplicateCatalog(Array.from(map.values()));
              for (const item of nextList) {
                const k = String((item as any)?.id || (item as any)?.requisitionId || (item as any)?.slug || "");
                if (k && !stableSessionRankRef.current.has(k)) {
                  stableSessionRankRef.current.set(k, stableSessionRankRef.current.size);
                }
              }
              return nextList;
            });
          }
        })
        .catch(() => {});
    };
    const pollTimer = window.setInterval(refreshLiveCatalog, 3 * 60 * 1000);
    return () => window.clearInterval(pollTimer);
  }, []);

  React.useEffect(() => {
    try {
      const last = Number(localStorage.getItem("careerai_last_live_sync") || "0");
      if (Date.now() - last > 15 * 60 * 1000) {
        const timer = window.setTimeout(() => runLiveSync(true), 8000);
        return () => window.clearTimeout(timer);
      }
    } catch {}
  }, [runLiveSync]);
  const [topView, setTopView] = useState<TopView>("ROLE_COMMAND");
  const [resumeModalOpen, setResumeModalOpen] = useState(false);

  const [search, setSearch] = useState<string>("");
  const [titleQuery, setTitleQuery] = useState<string>("");
  const [zone, setZone] = useState<"ALL" | "VA_DMV" | "REMOTE">("ALL");
  const [trackFilter, setTrackFilter] = useState<"ALL" | "ANALYST" | "ENGINEER" | "BI" | "SCIENTIST">("ALL");
  const [workMode, setWorkMode] = useState<"ALL" | "Remote" | "Hybrid" | "On-site">("ALL");
  const [jobTypeFilter, setJobTypeFilter] = useState<"ALL" | "Full-time" | "Contract" | "Internship" | "Part-time">("ALL");
  const [workStatus, setWorkStatus] = useState<"ALL" | WorkStatusKey>("ALL");
  const [yearsExpFilter, setYearsExpFilter] = useState<"ALL" | "0-3" | "3-5" | "5-8" | "8+">("ALL");
  const [hideGreenCard, setHideGreenCard] = useState<boolean>(false);
  const [hideMandatoryMasters, setHideMandatoryMasters] = useState<boolean>(false);
  const [hideStale30d, setHideStale30d] = useState<boolean>(false);
  const [showExpiredJobs, setShowExpiredJobs] = useState<boolean>(false);
  const [freshnessFilter, setFreshnessFilter] = useState<"ALL" | "NEW" | "24H" | "48H" | "EXPIRING">("ALL");
  const [newJobStamps, setNewJobStamps] = useState<Record<string, number>>({});

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem("careerai_new_job_stamps_v1");
      if (!raw) return;
      const parsed = JSON.parse(raw) || {};
      const cutoff = Date.now() - 48 * 3600000;
      const pruned: Record<string, number> = {};
      for (const [id, ts] of Object.entries(parsed)) {
        if (typeof ts === "number" && ts >= cutoff) pruned[id] = ts;
      }
      setNewJobStamps(pruned);
      window.localStorage.setItem("careerai_new_job_stamps_v1", JSON.stringify(pruned));
    } catch {}
  }, []);

  const [hydratingJobId, setHydratingJobId] = useState<string | null>(null);
  const [unavailableJobIds, setUnavailableJobIds] = useState<Record<string, boolean>>({});
    const handleMarkJobClosed = async (jobId: string) => {
    setLiveJobs((prev) => prev.filter((item) => item.id !== jobId));
    try {
      await fetch("/api/jobs/hydrate-descriptions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: jobId, forceClose: true }),
      });
    } catch {
      // Ignore network error after optimistic removal
    }
  };

  const hydratedAttemptedRef = React.useRef<Set<string>>(new Set());
  const stableSessionRankRef = React.useRef(new Map<string, number>());
  const autoBatchHydratingRef = React.useRef<boolean>(false);
  const attemptedBatchIdsRef = React.useRef<Set<string>>(new Set());

  const [selectedJobTitles, setSelectedJobTitles] = useState<string[]>([]);
  const [selectedCities, setSelectedCities] = useState<string[]>([]);
  const [selectedStates, setSelectedStates] = useState<string[]>([]);
  const [preferredStates, setPreferredStates] = useState<string[]>([]);
  const [historyFilter, setHistoryFilter] = useState<"ALL" | "APPLIED" | "VIEWED">("ALL");
  const [historyQuery, setHistoryQuery] = useState<string>("");
  const toggleStateFilter = (st: string) => {
    const code = normalizeUsStateCode(st) || st;
    setPreferredStates((prev) => {
      const next = prev.includes(code) ? prev.filter((x) => x !== code) : [...prev, code];
      setSelectedStates(next);
      return next;
    });
  };

  const [openDropdown, setOpenDropdown] = useState<"TITLE" | "CITY" | null>(null);
  const [activeKpiFilter, setActiveKpiFilter] = useState<"ALL" | "VA_DMV" | "REMOTE" | "TOP_MATCH" | "FORTUNE_500" | "FRESH_HIGH_FIT">("ALL");
  const [dashCountryFilter, setDashCountryFilter] = useState<string>("ALL");

  useEffect(() => {
    if (!dashCountryFilter || dashCountryFilter === "ALL") return;
    let cancelled = false;
    (async () => {
      for (let p = 0; p < 6; p++) {
        if (cancelled) return;
        try {
          const r = await fetch(`/api/jobs/verified?page=${p}&limit=500&country=${encodeURIComponent(dashCountryFilter)}`);
          if (!r.ok) break;
          const rows = await r.json();
          if (cancelled || !Array.isArray(rows) || rows.length === 0) break;
          setLiveJobs((prev) => {
            const map = new Map<string, JobRecord>();
            for (const j of prev) if (j?.id) map.set(j.id, j);
            for (const j of rows) if (j?.id) map.set(j.id, j);
            return Array.from(map.values());
          });
          if (rows.length < 500) break;
        } catch {
          break;
        }
      }
    })();
    return () => { cancelled = true; };
  }, [dashCountryFilter]);

  const [dashStateFilter, setDashStateFilter] = useState<string>("ALL");
  const [prefCountrySelect, setPrefCountrySelect] = useState<"US" | "GB">("US");
  const [dashCityFilter, setDashCityFilter] = useState<string>("");
  const [titleDropdownSearch, setTitleDropdownSearch] = useState<string>("");
  const [cityDropdownSearch, setCityDropdownSearch] = useState<string>("");
  const [minScore, setMinScore] = useState<number>(0);
  const [fortune500Only, setFortune500Only] = useState<boolean>(false);
  const [minSalaryFloor, setMinSalaryFloor] = useState<number>(0);
  const [maxMiles, setMaxMiles] = useState<number>(0);

  // Target titles in Preferences + staged removals when clicking green active buttons
  const [targetTitlesText, setTargetTitlesText] = useState<string>(DEFAULT_TARGET_TITLES);
  const [pendingRemovalTitles, setPendingRemovalTitles] = useState<string[]>([]);

  const [hideApplied, setHideApplied] = useState<boolean>(false);
  const [appliedMap, setAppliedMap] = useState<Record<string, boolean>>({});
  const [historyLog, setHistoryLog] = useState<HistoryEntry[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [isPro, setIsPro] = useState<boolean>(false);
  const [subscriptionPlan, setSubscriptionPlan] = useState<string | null>(null);

  React.useEffect(() => {
    if (typeof window !== "undefined") {
      try {
        const full = JSON.parse(localStorage.getItem("careerai_full_prefs_v1") || "{}");
        const savedCountry = String(full?.country || localStorage.getItem("careerai_country") || "US").toUpperCase();
        if (savedCountry === "GB") {
          setPrefCountrySelect("GB");
          setDashCountryFilter("GB");
        } else {
          setPrefCountrySelect("US");
          setDashCountryFilter((prev) => (prev === "GB" ? "GB" : "US"));
        }
      } catch {
        setPrefCountrySelect("US");
        setDashCountryFilter((prev) => (prev === "GB" ? "GB" : "US"));
      }
      const params = new URLSearchParams(window.location.search);
      if (params.get("trial_started") === "1") {
        setIsPro(true);
        setSubscriptionPlan("pro_trial");
      }
    }
    let cancelled = false;
    (async () => {
      try {
        const lp = readStoredPreferences();
        const mp = readStoredMasterProfile();
        const resolvedTitles = resolveEffectiveTargetTitles([], mp, lp, lp?.ai_title_expansion ?? true);
        if (resolvedTitles.length > 0 && !cancelled) {
          setTargetTitlesText(resolvedTitles.join(", "));
          setScopeToTargetTitles(true);
        }
        if (lp && !cancelled) {
          if (typeof (lp as any).hide_green_card === "boolean") setHideGreenCard((lp as any).hide_green_card);
          if (typeof (lp as any).hide_mandatory_masters === "boolean") setHideMandatoryMasters((lp as any).hide_mandatory_masters);
          try {
            const v32 = JSON.parse(localStorage.getItem("careerai_prefs_v32") || "{}");
            if (typeof v32.hideGreenCard === "boolean") setHideGreenCard(v32.hideGreenCard);
            if (typeof v32.hideMandatoryMasters === "boolean") setHideMandatoryMasters(v32.hideMandatoryMasters);
          } catch {}
          if (typeof lp.min_salary === "number") setMinSalaryFloor(lp.min_salary);
          if (lp.zone) setZone(lp.zone);
          if (Array.isArray(lp.work_modes) && lp.work_modes.length === 1) {
            const m = String(lp.work_modes[0]).toLowerCase();
            if (m.includes("remote")) setWorkMode("Remote");
            else if (m.includes("hybrid")) setWorkMode("Hybrid");
            else if (m.includes("site") || m.includes("onsite")) setWorkMode("On-site");
          }
          if (lp.work_status) setWorkStatus(normalizeWorkStatusValue(lp.work_status));
          if (lp.job_type === "ALL" || lp.job_type === "Internship" || lp.job_type === "Contract" || lp.job_type === "Full-time" || lp.job_type === "Part-time") {
            setJobTypeFilter(lp.job_type);
          }
          if (typeof lp.min_score === "number") setMinScore(lp.min_score);
          if (typeof lp.max_miles === "number") setMaxMiles(lp.max_miles);
          if (typeof lp.hide_stale_30d === "boolean") setHideStale30d(lp.hide_stale_30d);
          if (typeof lp.hide_green_card === "boolean") setHideGreenCard(lp.hide_green_card);
          if (typeof lp.hide_mandatory_masters === "boolean") setHideMandatoryMasters(lp.hide_mandatory_masters);
          if (typeof lp.show_expired_jobs === "boolean") setShowExpiredJobs(lp.show_expired_jobs);
          if (typeof lp.hide_applied === "boolean") setHideApplied(lp.hide_applied);
          const lpStatesRaw =
            Array.isArray((lp as any).preferred_states) && (lp as any).preferred_states.length > 0
              ? (lp as any).preferred_states
              : Array.isArray((lp as any).target_locations)
              ? (lp as any).target_locations
              : [];
          const lpStates: string[] = Array.from(
            new Set<string>(
              lpStatesRaw
                .map((s: any) => normalizeUsStateCode(String(s || "")))
                .filter((s: string): s is string => s.length > 0)
            )
          );
          if (lpStates.length > 0) {
            setPreferredStates(lpStates);
            setSelectedStates(lpStates);
          }
        }
      } catch {}
      try {
        const prefRes = await fetch("/api/preferences", { cache: "no-store", credentials: "include" });
        if (prefRes.ok && !cancelled) {
          const prefJson = await prefRes.json().catch(() => null);
          const prefs = prefJson?.preferences || null;
          if (prefs) {
            setIsPro(Boolean(prefs.is_pro));
            setSubscriptionPlan(prefs.subscription_plan || null);
            if (Array.isArray(prefs.target_titles) && prefs.target_titles.length > 0) {
              setTargetTitlesText(prefs.target_titles.join(", "));
            }
            const serverStatesRaw =
              Array.isArray(prefs.preferred_states) && prefs.preferred_states.length > 0
                ? prefs.preferred_states
                : Array.isArray(prefs.target_locations)
                ? prefs.target_locations
                : [];
            const serverStates: string[] = Array.from(
              new Set<string>(
                serverStatesRaw
                  .map((s: any) => normalizeUsStateCode(String(s || "")))
                  .filter((s: string): s is string => s.length > 0)
              )
            );
            if (serverStates.length > 0) {
              setPreferredStates(serverStates);
              setSelectedStates(serverStates);
            } else if (prefJson?.source && prefJson.source !== "empty" && Array.isArray(prefs.preferred_states)) {
              setPreferredStates([]);
              setSelectedStates([]);
            }
            if (typeof prefs.min_salary === "number" && prefs.min_salary > 0) setMinSalaryFloor(prefs.min_salary);
            if (typeof prefs.zone === "string" && prefs.zone) setZone(prefs.zone);
            if (typeof prefs.work_status === "string" && prefs.work_status) {
              setWorkStatus(normalizeWorkStatusValue(prefs.work_status));
            }
            if (typeof prefs.hide_green_card === "boolean") setHideGreenCard(prefs.hide_green_card);
            if (typeof prefs.hide_mandatory_masters === "boolean") setHideMandatoryMasters(prefs.hide_mandatory_masters);
          }
        }
      } catch {
        // Ignore if unauthenticated or offline
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const [candidateName, setCandidateName] = useState<string>("");
  const [candidateHeadline, setCandidateHeadline] = useState<string>("");
  const [candidateContact, setCandidateContact] = useState<string>("");
  const [socialProfileUrl, setSocialProfileUrl] = useState<string>("");
  const [profileImportText, setProfileImportText] = useState<string>("");
  const [profileSkillsText, setProfileSkillsText] = useState<string>("");
  const [attachedResume, setAttachedResume] = useState<AttachedResumeMeta | null>(null);
  const [validationMessage, setValidationMessage] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  
function buildRoleAlignedSummary(
  currentSummary: string,
  headline: string,
  skillsText: string,
  rolesList: ResumeExperienceRole[],
  targetRoleTitle?: string,
  targetCompany?: string
): string {
  const trimmed = String(currentSummary || "").trim();
  if (trimmed.length >= 25) return trimmed;
  const cleanHeadline = String(headline || rolesList?.[0]?.title || "Experienced Professional").trim();
  const topSkills = String(skillsText || "")
    .split(/[,;|]+/)
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 6);
  const skillsClause = topSkills.length > 0 ? `, bringing proven strengths in ${topSkills.join(", ")}` : "";
  const topOrg = String(rolesList?.[0]?.org || "").trim();
  const orgPhrase = topOrg ? ` with experience across ${topOrg}` : "";
  const roleTarget = targetRoleTitle
    ? ` Aligned for ${targetRoleTitle}${targetCompany ? ` at ${targetCompany}` : ""}, focusing on measurable outcomes and cross-functional execution.`
    : " Focused on measurable outcomes and cross-functional execution.";
  return `${cleanHeadline}${orgPhrase}${skillsClause}.${roleTarget}`.trim();
}

  const [executiveSummary, setExecutiveSummary] = useState<string>("");

  const [roles, setRoles] = useState<ResumeExperienceRole[]>(DEFAULT_ROLES);

  const [educationAndCerts, setEducationAndCerts] = useState<string[]>([]);

  const [awardsAndImpact, setAwardsAndImpact] = useState<string[]>([]);
  const [modalRoleIdx, setModalRoleIdx] = useState<number>(0);
  const [uploadingResume, setUploadingResume] = useState<boolean>(false);

  const recordHistory = (job: JobRecord, status: "APPLIED" | "VIEWED", workStatusText?: string) => {
    setHistoryLog((prev) => {
      const existing = prev.find((h) => h.id === job.id);
      const formattedTs = formatUniformDate(new Date().toISOString());
      const entry: HistoryEntry = {
        id: job.id,
        company: job.company || "Employer",
        title: job.title || "Role",
        reqId: job.req_id ?? null,
        location: job.location ?? "United States",
        workMode: resolveCleanWorkMode(job),
        workStatus: workStatusText || workStatusDisplay(detectWorkStatus(job), resolveJobCountryAndState(job).country === "GB"),
        url: job.url || "#",
        status: status === "APPLIED" || existing?.status === "APPLIED" ? "APPLIED" : "VIEWED",
        timestamp: formattedTs
      };
      const filteredPrev = prev.filter((h) => h.id !== job.id);
      const next = [entry, ...filteredPrev].slice(0, 200);
      try {
        localStorage.setItem("careerai_history_v27", JSON.stringify(next));
      } catch {}
      return next;
    });
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && resumeModalOpen) {
        setResumeModalOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [resumeModalOpen]);

  useEffect(() => {
    try {
      const savedApplied = localStorage.getItem("careerai_applied_v27");
      if (savedApplied) setAppliedMap(JSON.parse(savedApplied));

      const savedHistory = localStorage.getItem("careerai_history_v27");
      if (savedHistory) {
        const parsedHist = JSON.parse(savedHistory);
        if (Array.isArray(parsedHist)) setHistoryLog(parsedHist);
      }

      const savedPrefs = localStorage.getItem("careerai_prefs_v32");
      if (savedPrefs) {
        const p = JSON.parse(savedPrefs);
        if (typeof p.targetTitlesText === "string" && p.targetTitlesText.trim().length > 0) setTargetTitlesText(p.targetTitlesText);
        if (typeof p.hideApplied === "boolean") setHideApplied(p.hideApplied);
        if (Array.isArray(p.preferredStates)) {
          const stNorm: string[] = Array.from(
            new Set<string>(
              p.preferredStates
                .map((s: any) => normalizeUsStateCode(String(s || "")))
                .filter((s: string): s is string => s.length > 0)
            )
          );
          setPreferredStates(stNorm);
          setSelectedStates(stNorm);
        }
      }

      const savedProfile =
        localStorage.getItem("careerai_master_profile_v27") ||
        localStorage.getItem("careerai_master_profile") ||
        localStorage.getItem("careerai_profile");
      if (savedProfile) {
        const prof = JSON.parse(savedProfile);
        if (prof.candidateName || prof.fullName || prof.full_name) {
          setCandidateName(prof.candidateName || prof.fullName || prof.full_name);
        }
        if (prof.candidateHeadline || prof.headline) {
          setCandidateHeadline(prof.candidateHeadline || prof.headline);
        }
        if (prof.candidateContact || prof.location) {
          setCandidateContact(prof.candidateContact || prof.location);
        }
        if (typeof prof.socialProfileUrl === "string") setSocialProfileUrl(prof.socialProfileUrl);
        const savedSkills = prof.profileSkillsText || (Array.isArray(prof.skills) ? prof.skills.join(", ") : "");
        if (savedSkills) setProfileSkillsText(savedSkills);
        if (typeof prof.executiveSummary === "string") setExecutiveSummary(prof.executiveSummary);
        if (Array.isArray(prof.roles) && prof.roles.length > 0) setRoles(prof.roles);
        if (Array.isArray(prof.educationAndCerts) && prof.educationAndCerts.length > 0) setEducationAndCerts(prof.educationAndCerts);
        if (Array.isArray(prof.awardsAndImpact) && prof.awardsAndImpact.length > 0) setAwardsAndImpact(prof.awardsAndImpact);
        if (prof.attachedResume) setAttachedResume(prof.attachedResume);
      }

      fetch("/api/profile", { cache: "no-store", credentials: "include" })
        .then(async (r) => {
          if (r.status === 429 || r.status === 502 || r.status === 503 || r.status === 504) {
            await new Promise((res) => setTimeout(res, 650));
            r = await fetch("/api/profile", { cache: "no-store", credentials: "include" });
          }
          return r.ok ? r.json() : null;
        })
        .then((data) => {
          const p = data?.profile;
          if (!p) return;
          if (p.candidateName) setCandidateName(p.candidateName);
          if (p.candidateHeadline) setCandidateHeadline(p.candidateHeadline);
          if (p.candidateContact) setCandidateContact(p.candidateContact);
          if (p.profileSkillsText) setProfileSkillsText(p.profileSkillsText);
          if (p.executiveSummary) setExecutiveSummary(p.executiveSummary);
          if (Array.isArray(p.roles) && p.roles.length > 0) setRoles(p.roles);
          if (Array.isArray(p.educationAndCerts) && p.educationAndCerts.length > 0) {
            setEducationAndCerts(p.educationAndCerts);
          }
          if (Array.isArray(p.awardsAndImpact) && p.awardsAndImpact.length > 0) {
            setAwardsAndImpact(p.awardsAndImpact);
          }
          try {
            const cur = JSON.parse(localStorage.getItem("careerai_master_profile_v27") || "{}");
            localStorage.setItem(
              "careerai_master_profile_v27",
              JSON.stringify({
                ...cur,
                candidateName: p.candidateName || cur.candidateName || "",
                candidateHeadline: p.candidateHeadline || cur.candidateHeadline || "",
                candidateContact: p.candidateContact || cur.candidateContact || "",
                profileSkillsText: p.profileSkillsText || cur.profileSkillsText || "",
                executiveSummary: p.executiveSummary || cur.executiveSummary || "",
                roles: Array.isArray(p.roles) && p.roles.length > 0 ? p.roles : (cur.roles || []),
                educationAndCerts: Array.isArray(p.educationAndCerts) && p.educationAndCerts.length > 0 ? p.educationAndCerts : (cur.educationAndCerts || []),
                awardsAndImpact: Array.isArray(p.awardsAndImpact) && p.awardsAndImpact.length > 0 ? p.awardsAndImpact : (cur.awardsAndImpact || []),
              })
            );
          } catch {}
        })
        .catch(() => {});
    } catch {}
  }, []);

  // Country toggle on dashboard is user-controlled (US vs GB) without reverting to ALL

  const handleResumeFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const allowedExt = /\.(pdf|doc|docx|txt)$/i;
    if (!allowedExt.test(file.name)) {
      setValidationMessage({
        type: "err",
        text: "Please attach a valid resume file (.pdf, .doc, .docx, or .txt)."
      });
      return;
    }

    setUploadingResume(true);
    setValidationMessage({ type: "ok", text: `Parsing "${file.name}" and extracting roles & skills...` });

    const meta: AttachedResumeMeta = {
      fileName: file.name,
      fileSizeKb: Math.max(1, Math.round(file.size / 1024)),
      uploadedDate: formatUniformDate(new Date().toISOString()),
    };

    try {
      const formData = new FormData();
      formData.append("file", file);
      const upRes = await fetch("/api/resume/upload", { method: "POST", body: formData });
      if (upRes.ok) {
        const upJson = await upRes.json().catch(() => null);
        let p = upJson?.profile || null;
        if (!p) {
          const profRes = await fetch("/api/profile", { cache: "no-store" });
          const profJson = profRes.ok ? await profRes.json().catch(() => null) : null;
          p = profJson?.profile || null;
        }
        if (p) {
          if (p.candidateName) setCandidateName(p.candidateName);
          if (p.candidateHeadline) setCandidateHeadline(p.candidateHeadline);
          if (p.candidateContact) setCandidateContact(p.candidateContact);
          if (p.profileSkillsText) setProfileSkillsText(p.profileSkillsText);
          if (p.executiveSummary) setExecutiveSummary(p.executiveSummary);
          if (Array.isArray(p.roles) && p.roles.length > 0) setRoles(p.roles);
          if (Array.isArray(p.educationAndCerts) && p.educationAndCerts.length > 0) setEducationAndCerts(p.educationAndCerts);
          if (Array.isArray(p.awardsAndImpact) && p.awardsAndImpact.length > 0) setAwardsAndImpact(p.awardsAndImpact);
          setAttachedResume(meta);
          try {
            const existing = JSON.parse(localStorage.getItem("careerai_master_profile_v27") || "{}");
            localStorage.setItem(
              "careerai_master_profile_v27",
              JSON.stringify({
                ...existing,
                candidateName: p.candidateName || candidateName,
                candidateHeadline: p.candidateHeadline || candidateHeadline,
                candidateContact: p.candidateContact || candidateContact,
                profileSkillsText: p.profileSkillsText || profileSkillsText,
                executiveSummary: p.executiveSummary || executiveSummary,
                roles: Array.isArray(p.roles) && p.roles.length > 0 ? p.roles : roles,
                educationAndCerts: Array.isArray(p.educationAndCerts) && p.educationAndCerts.length > 0 ? p.educationAndCerts : educationAndCerts,
                awardsAndImpact: Array.isArray(p.awardsAndImpact) && p.awardsAndImpact.length > 0 ? p.awardsAndImpact : awardsAndImpact,
                attachedResume: meta,
              })
            );
          } catch {}
          setValidationMessage({
            type: "ok",
            text: `Extracted ${p.roles?.length || 0} roles and ${p.skills?.length || 0} skills from "${file.name}".`
          });
          setUploadingResume(false);
          return;
        }
      } else if (upRes.status === 401) {
        setValidationMessage({
          type: "err",
          text: "Sign in to extract PDF/DOCX resumes to your account (or upload at /profile/upload)."
        });
      }
    } catch {}

    setAttachedResume(meta);
    try {
      const existing = JSON.parse(localStorage.getItem("careerai_master_profile_v27") || "{}");
      localStorage.setItem("careerai_master_profile_v27", JSON.stringify({ ...existing, attachedResume: meta }));
    } catch {}
    setUploadingResume(false);
  };

  const activeTitlesList = useMemo(
    () =>
      (targetTitlesText || "")
        .split(",")
        .map((t) => t.trim())
        .filter(Boolean),
    [targetTitlesText]
  );

  const togglePendingRemovalTitle = (titleItem: string) => {
    setPendingRemovalTitles((prev) =>
      prev.some((x) => x.toLowerCase() === titleItem.toLowerCase())
        ? prev.filter((x) => x.toLowerCase() !== titleItem.toLowerCase())
        : [...prev, titleItem]
    );
  };

  const addSuggestedTitle = (titleToAdd: string) => {
    // If marked for removal, unmark it; otherwise append
    if (pendingRemovalTitles.some((x) => x.toLowerCase() === titleToAdd.toLowerCase())) {
      setPendingRemovalTitles((prev) => prev.filter((x) => x.toLowerCase() !== titleToAdd.toLowerCase()));
      return;
    }
    if (!activeTitlesList.some((t) => t.toLowerCase() === titleToAdd.toLowerCase())) {
      const updated = [...activeTitlesList, titleToAdd].join(", ");
      setTargetTitlesText(updated);
    }
  };

  const validateAndSavePreferences = (next?: {
    zone?: "ALL" | "VA_DMV" | "REMOTE";
    workMode?: "ALL" | "Remote" | "Hybrid" | "On-site";
    workStatus?: "ALL" | WorkStatusKey;
    minSalaryFloor?: number;
    maxMiles?: number;
    targetTitlesText?: string;
    hideApplied?: boolean;
    hideGreenCard?: boolean;
    hideMandatoryMasters?: boolean;
    preferredStates?: string[];
  }) => {
    const remainingTitles = (next?.targetTitlesText ?? targetTitlesText)
      .split(",")
      .map((t) => t.trim())
      .filter(Boolean)
      .filter((t) => !pendingRemovalTitles.some((rem) => rem.toLowerCase() === t.toLowerCase()));

    const finalizedTitlesStr = remainingTitles.join(", ");
    setTargetTitlesText(finalizedTitlesStr);
    setPendingRemovalTitles([]);

    const payload = {
      zone: next?.zone ?? zone,
      workMode: next?.workMode ?? workMode,
      workStatus: next?.workStatus ?? workStatus,
      minSalaryFloor: next?.minSalaryFloor ?? minSalaryFloor,
      maxMiles: next?.maxMiles ?? maxMiles,
      targetTitlesText: finalizedTitlesStr,
      hideApplied: next?.hideApplied ?? hideApplied,
      hideGreenCard: next?.hideGreenCard ?? hideGreenCard,
      hideMandatoryMasters: next?.hideMandatoryMasters ?? hideMandatoryMasters,
      preferredStates: next?.preferredStates ?? preferredStates
    };

    if (payload.minSalaryFloor < 0 || payload.maxMiles < 0) {
      setValidationMessage({ type: "err", text: "Salary and distance thresholds cannot be negative." });
      return false;
    }

    try {
      localStorage.setItem("careerai_prefs_v32", JSON.stringify(payload));
      try {
        const existingFull = JSON.parse(localStorage.getItem(FULL_PREFS_STORAGE_KEY) || "{}");
        const existingLocs: string[] = Array.isArray(existingFull?.target_locations)
          ? existingFull.target_locations
          : [];
        const cleanedLocs =
          prefCountrySelect === "US"
            ? existingLocs.filter((l) => !/^(united kingdom|uk|england|scotland|wales)$/i.test(String(l || "").trim()))
            : existingLocs;
        const mergedFull = {
          ...existingFull,
          country: prefCountrySelect,
          target_locations: cleanedLocs,
          zone: payload.zone,
          work_status: payload.workStatus,
          min_salary: payload.minSalaryFloor,
          max_miles: payload.maxMiles,
          target_titles: remainingTitles,
          hide_green_card: payload.hideGreenCard,
          hide_mandatory_masters: payload.hideMandatoryMasters,
          preferred_states: payload.preferredStates,
        };
        localStorage.setItem("careerai_country", prefCountrySelect);
        localStorage.setItem("careerai_full_prefs_v1", JSON.stringify(mergedFull));
        setDashCountryFilter(prefCountrySelect === "GB" ? "GB" : "ALL");
        localStorage.setItem(FULL_PREFS_STORAGE_KEY, JSON.stringify(mergedFull));
        const normSavedStates = Array.from(
          new Set((payload.preferredStates || []).map((s) => normalizeUsStateCode(String(s || ""))).filter(Boolean))
        );
        setPreferredStates(normSavedStates);
        setSelectedStates(normSavedStates);
        void fetch("/api/preferences", {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...mergedFull, preferred_states: normSavedStates }),
        })
          .then(async (r) => {
            if (!r.ok && r.status !== 401) {
              const errBody = await r.json().catch(() => ({}));
              setValidationMessage({
                type: "err",
                text: `Saved locally, but cloud sync failed (${r.status}${errBody?.error ? `: ${errBody.error}` : ""}).`,
              });
            }
          })
          .catch(() => {});
      } catch {}
      setValidationMessage({
        type: "ok",
        text: remainingTitles.length > 0
          ? `Preferences saved — syncing live roles for "${remainingTitles[0]}"...`
          : "Preferences saved and Requisition Hub updated."
      });
      if (remainingTitles.length > 0) {
        void runLiveSync(false, remainingTitles[0]);
      }
      return true;
    } catch {
      setValidationMessage({ type: "err", text: "Unable to save preferences in browser storage." });
      return false;
    }
  };

  const applyLinkedOrIndeedProfile = () => {
    const urlTrimmed = (socialProfileUrl || "").trim();
    if (urlTrimmed && !/^(https?:\/\/)?(www\.)?(linkedin\.com|indeed\.com)\//i.test(urlTrimmed)) {
      setValidationMessage({
        type: "err",
        text: "Please enter a valid LinkedIn or Indeed profile URL (e.g., https://www.linkedin.com/in/... or https://my.indeed.com/...)."
      });
      return;
    }

    const parsed = parseProfileFromUrlOrText(urlTrimmed, profileImportText || "");
    if (parsed.inferredName) setCandidateName(parsed.inferredName);
    if (parsed.inferredHeadline) setCandidateHeadline(parsed.inferredHeadline);
    if (parsed.inferredSummary) setExecutiveSummary(parsed.inferredSummary);
    const mergedSkills =
      parsed.skillsDetected.length > 0
        ? Array.from(
            new Set([
              ...(profileSkillsText || "").split(",").map((s) => s.trim()).filter(Boolean),
              ...parsed.skillsDetected
            ])
          ).join(", ")
        : profileSkillsText || "";
    setProfileSkillsText(mergedSkills);

    const normalizedUrl = urlTrimmed
      ? /^https?:\/\//i.test(urlTrimmed)
        ? urlTrimmed
        : `https://${urlTrimmed}`
      : "";

    try {
      localStorage.setItem(
        "careerai_master_profile_v27",
        JSON.stringify({
          candidateName: parsed.inferredName || candidateName,
          candidateHeadline: parsed.inferredHeadline || candidateHeadline,
          candidateContact,
          socialProfileUrl: normalizedUrl,
          profileSkillsText: mergedSkills,
          executiveSummary: parsed.inferredSummary || executiveSummary,
          roles,
          educationAndCerts,
          awardsAndImpact,
          attachedResume
        })
      );
    } catch {}

    setValidationMessage({
      type: "ok",
      text: `Master profile updated from ${urlTrimmed || "profile details"}${
        parsed.skillsDetected.length ? ` (${parsed.skillsDetected.length} skills synced)` : ""
      }.`
    });
    const importedRole = (parsed.inferredHeadline || candidateHeadline || "").split("|")[0].trim();
    const syncRole = activeTitlesList[0] || importedRole;
    if (syncRole) {
      void runLiveSync(true, syncRole);
    }
  };

  const validateAndSaveProfile = () => {
    if (!(candidateName || "").trim()) {
      setValidationMessage({ type: "err", text: "Candidate name is required for your master profile and resume." });
      return false;
    }
    if (!(profileSkillsText || "").trim()) {
      setValidationMessage({ type: "err", text: "Enter at least one skill so candidate fit scoring can evaluate roles." });
      return false;
    }
    const urlTrimmed = (socialProfileUrl || "").trim();
    if (urlTrimmed && !/^(https?:\/\/)?(www\.)?(linkedin\.com|indeed\.com)\//i.test(urlTrimmed)) {
      setValidationMessage({
        type: "err",
        text: "Profile link must be a valid LinkedIn or Indeed URL."
      });
      return false;
    }

    try {
      localStorage.setItem(
        "careerai_master_profile_v27",
        JSON.stringify({
          candidateName: candidateName.trim(),
          candidateHeadline: (candidateHeadline || "").trim(),
          candidateContact: (candidateContact || "").trim(),
          socialProfileUrl: urlTrimmed,
          profileSkillsText: profileSkillsText.trim(),
          executiveSummary: (executiveSummary || "").trim(),
          roles,
          educationAndCerts,
          awardsAndImpact,
          attachedResume
        })
      );
      fetch("/api/profile", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          candidateName: candidateName.trim(),
          candidateHeadline: (candidateHeadline || "").trim(),
          candidateContact: (candidateContact || "").trim(),
          profileSkillsText: profileSkillsText.trim(),
          executiveSummary: (executiveSummary || "").trim(),
          roles,
          educationAndCerts,
          awardsAndImpact,
        }),
      }).catch(() => {});
      setValidationMessage({ type: "ok", text: "Master profile validated and saved." });
      const headlineRole = (candidateHeadline || "").split("|")[0].trim();
      const roleToSync = activeTitlesList[0] || headlineRole;
      if (roleToSync) {
        void runLiveSync(true, roleToSync);
      }
      return true;
    } catch {
      setValidationMessage({ type: "err", text: "Failed to persist master profile." });
      return false;
    }
  };

  React.useEffect(() => {
    try {
      const lastTs = Number(localStorage.getItem("careerai_last_auto_sync_ts") || "0");
      if (Date.now() - lastTs > 30 * 60 * 1000) {
        localStorage.setItem("careerai_last_auto_sync_ts", String(Date.now()));
        const roleHint = activeTitlesList[0] || (candidateHeadline || "").split("|")[0].trim();
        void runLiveSync(false, roleHint || undefined);
      }
    } catch {}
  }, []);

  const toggleApplied = (job: JobRecord, workStatusText?: string) => {
    setAppliedMap((prev) => {
      const nextVal = !prev[job.id];
      const next = { ...prev, [job.id]: nextVal };
      try {
        localStorage.setItem("careerai_applied_v27", JSON.stringify(next));
      } catch {}
      if (nextVal) {
        recordHistory(job, "APPLIED", workStatusText);
      }
      return next;
    });
  };

  const profileSkillsLower = useMemo(
    () =>
      (profileSkillsText || "")
        .split(",")
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean),
    [profileSkillsText]
  );

  const suggestedTitlesFromProfile = useMemo(
    () =>
      buildMasterProfileSuggestions(
        candidateHeadline || "",
        profileSkillsText || "",
        executiveSummary || "",
        roles,
        activeTitlesList
      ),
    [candidateHeadline, profileSkillsText, executiveSummary, roles, activeTitlesList]
  );

  const enriched = useMemo(() => {
    const seen = new Set<string>();
    const out: Array<{ job: JobRecord; fit: ReturnType<typeof evaluateCandidateScore> }> = [];
    for (const j of liveJobs || []) {
      if (/\bjobs\s*$/i.test((j.title || "").trim())) continue;
      if ((dashCountryFilter === "ALL" || dashCountryFilter === "US") && isNonUsJobLocation(j)) continue;
      const normUrl = String(j.url || "")
        .trim()
        .toLowerCase()
        .replace(/^https?:\/\/(www\.)?/, "")
        .replace(/[?#].*$/, "")
        .replace(/\/+$/, "");
      const normCompany = String(j.company || "").trim().toLowerCase().replace(/[^a-z0-9]+/g, " ");
      const normTitle = String(j.title || "").trim().toLowerCase().replace(/[^a-z0-9]+/g, " ");
      const normLoc = String(j.location || "").trim().toLowerCase().replace(/[^a-z0-9]+/g, " ");
      const normReq = String(j.req_id || "").trim().toLowerCase();
      const dedupKey = normUrl ? `url:${normUrl}` : `${normCompany}|${normReq}|${normTitle}|${normLoc}`;
      const altKey = `${normCompany}|${normTitle}|${normLoc}`;
      if (seen.has(dedupKey) || seen.has(altKey)) continue;
      seen.add(dedupKey);
      seen.add(altKey);
      out.push({ job: j, fit: evaluateCandidateScore(j, profileSkillsLower) });
    }
    return out.sort((a, b) => {
      if (b.fit.score !== a.fit.score) return b.fit.score - a.fit.score;
      const aId = String((a.job as any).id || (a.job as any).requisitionId || (a.job as any).slug || "");
      const bId = String((b.job as any).id || (b.job as any).requisitionId || (b.job as any).slug || "");
      return aId.localeCompare(bId);
    });
  }, [liveJobs, profileSkillsLower, dashCountryFilter]);

  const [containsKeywordsList, setContainsKeywordsList] = useState<string[]>(DEFAULT_CONTAINS_KEYWORDS);
  const [scopeToTargetTitles, setScopeToTargetTitles] = useState<boolean>(true);
  const [visibleLimit, setVisibleLimit] = useState<number>(50);
  const [viewCountsById, setViewCountsById] = useState<Record<string, number>>({});
  const viewedSessionIdsRef = React.useRef<Set<string>>(new Set());

  const recordJobView = React.useCallback((jobItem: JobRecord) => {
    if (!jobItem?.id) return;
    if (viewedSessionIdsRef.current.has(jobItem.id)) return;
    viewedSessionIdsRef.current.add(jobItem.id);
    const currentBase = viewCountsById[jobItem.id] ?? Number(jobItem.view_count || 0);
    const nextVal = currentBase + 1;
    setViewCountsById((prev) => ({ ...prev, [jobItem.id]: nextVal }));
    void fetch("/api/jobs/view", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jobId: jobItem.id }),
      keepalive: true,
    }).catch(() => {});
  }, [viewCountsById]);
  
  // Fetch expired/inactive jobs when user turns on Show Expired Jobs
  useEffect(() => {
    if (!showExpiredJobs) return;
    let cancelled = false;
    (async () => {
      for (let page = 0; page < 4; page++) {
        if (cancelled) return;
        const r = await fetch(`/api/jobs/verified?expiredOnly=1&page=${page}&limit=500`, { cache: "no-store" }).catch(() => null);
        if (!r || !r.ok) break;
        const rawJson = await r.json().catch(() => null);
        const data = Array.isArray(rawJson) ? rawJson.map((x: any) => ({ ...x, is_active: false })) : null;
        if (!Array.isArray(data) || data.length === 0) break;
        if (!cancelled) {
          setLiveJobs((prev) => {
            const map = new Map(prev.map((x) => [x.id, x]));
            for (const item of data) if (item?.id) map.set(item.id, item);
            return Array.from(map.values());
          });
        }
        if (data.length === 0) break;
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [showExpiredJobs]);

  const hasNonItIndustrySelected = selectedIndustries.some((id) => id !== "IT") || (activeIndustry !== "ALL" && activeIndustry !== "IT");
  const bypassTitleScope = bypassTitleGate || !scopeToTargetTitles || hasNonItIndustrySelected;

  React.useEffect(() => {
    setVisibleLimit(50);
  }, [scopeToTargetTitles, search, fortune500Only, activeKpiFilter, jobTypeFilter, dashCountryFilter, dashStateFilter, workMode, zone, selectedJobTitles]);

  
function isProfileAnalyticalRelevant(job: JobRecord, _fitScore: number, activeTitles: string[], containsKeywords: string[] = DEFAULT_CONTAINS_KEYWORDS): boolean {
  const hasUserCriteria = containsKeywords.length > 0 || activeTitles.length > 0;
  if (!hasUserCriteria) return true;
  const title = String(job.title || "");
  const lowerTitle = title.toLowerCase();
  if (containsKeywords.some((kw) => kw && lowerTitle.includes(kw.toLowerCase()))) {
    return true;
  }
  if (activeTitles.length > 0 && matchesAnyUserTargetTitle(title, activeTitles)) {
    return true;
  }
  return false;
}

    const roleScopedJobs = useMemo(() => {
    const activeOnly = enriched.filter(({ job }) => (showExpiredJobs ? true : job.is_active !== false));
    if (bypassTitleScope || allRolesMode) return activeOnly;
    return activeOnly.filter(({ job }) => isJobMatchingRoleScope(job.title, activeTitlesList, search));
  }, [enriched, activeTitlesList, bypassTitleScope, showExpiredJobs, search, allRolesMode]);

  const fortune500Count = useMemo(() => {
    return roleScopedJobs.filter(({ job, fit }) => {
      if (!fit.isFortune500) return false;
      if (jobTypeFilter !== "ALL" && resolveCleanJobType(job) !== jobTypeFilter) return false;
      const effectiveCountryFilter = dashCountryFilter;
      if (effectiveCountryFilter !== "ALL") {
        const { country } = resolveJobCountryAndState(job);
        if (effectiveCountryFilter.toUpperCase() === "GL") {
          if (country === "US") return false;
        } else if (country !== effectiveCountryFilter.toUpperCase()) {
          return false;
        }
      }
      if (dashStateFilter !== "ALL") {
        const { country, states, isNationwideRemote } = resolveJobCountryAndState(job);
        const targetState = dashStateFilter.toUpperCase();
        const allowsRemote = workMode === "ALL" || workMode === "Remote";
        const matched = states.includes(targetState) || (allowsRemote && country === "US" && isNationwideRemote);
        if (!matched) return false;
      }
      if (workMode !== "ALL" && String(job.work_mode || "").toLowerCase() !== workMode.toLowerCase()) return false;
      if (zone === "REMOTE" && !job.is_remote && !/remote/i.test(`${job.location || ""} ${job.work_mode || ""}`)) return false;
      if (zone === "VA_DMV" && !/virginia|\bva\b|dmv|richmond|mclean|arlington|reston|norfolk|virginia beach|dc|maryland/i.test(`${job.zone || ""} ${job.location || ""}`)) return false;
      return true;
    }).length;
  }, [roleScopedJobs, jobTypeFilter, dashCountryFilter, dashStateFilter, workMode, zone]);


  const recordNewlySyncedJobs = (jobsList: JobRecord[], explicitNewIds?: string[]) => {
    const now = Date.now();
    setNewJobStamps((prev) => {
      const cutoff = now - 48 * 3600000;
      const next: Record<string, number> = {};
      for (const [k, v] of Object.entries(prev)) {
        if (typeof v === "number" && v >= cutoff) next[k] = v;
      }
      if (Array.isArray(explicitNewIds) && explicitNewIds.length > 0) {
        for (const id of explicitNewIds) {
          if (id) next[String(id)] = now;
        }
      } else {
        for (const j of jobsList || []) {
          if (j?.id && !next[String(j.id)]) {
            const ageHrs = (now - Date.parse(String((j as any).first_seen_at || (j as any).created_at || ""))) / 3600000;
            if (!Number.isFinite(ageHrs) || ageHrs <= 24) next[String(j.id)] = now;
          }
        }
      }
      try {
        window.localStorage.setItem("careerai_new_job_stamps_v1", JSON.stringify(next));
      } catch {}
      return next;
    });
  };

  const isPostedWithinHours = (job: JobRecord, hours: number): boolean => {
    const raw = (job as any)?.posted_at || (job as any)?.posted_date || (job as any)?.date_posted || (job as any)?.first_seen_at || (job as any)?.created_at || "";
    const text = String(raw).trim();
    if (!text) return false;
    if (/just now|today|minutes? ago|mins? ago/i.test(text)) return true;
    const hrMatch = text.match(/(\d+)\s*(?:h|hr|hrs|hour|hours)\s*ago/i);
    if (hrMatch) return Number(hrMatch[1]) <= hours;
    const dayMatch = text.match(/(\d+)\s*(?:d|day|days)\s*ago/i);
    if (dayMatch) return Number(dayMatch[1]) * 24 <= hours;
    const ts = Date.parse(text);
    if (!Number.isNaN(ts)) {
      const diffHrs = (Date.now() - ts) / 3600000;
      return diffHrs >= -2 && diffHrs <= hours;
    }
    return false;
  };


  const isFreshNew = (job: JobRecord): boolean => {
    if (!hasMounted) return false;
    if (!job || (job as any)?.is_active === false || (job as any)?.applied === true) {
      return false;
    }
    const id = String(job?.id || "");
    const stampedAt = id ? newJobStamps[id] : undefined;
    if (typeof stampedAt === "number") {
      return (Date.now() - stampedAt) / 3600000 <= 24;
    }
    const firstSeenRaw = (job as any)?.first_seen_at;
    if (firstSeenRaw) {
      const ms = Date.parse(String(firstSeenRaw));
      if (Number.isFinite(ms)) {
        const ageHours = (Date.now() - ms) / 3600000;
        if (ageHours >= 0 && ageHours <= 48) return true;
      }
    }
    return false;
  };

  const getJobAgeDays = (job: JobRecord): number | null => {
    const raw = (job as any)?.first_seen_at || (job as any)?.posted_at || (job as any)?.created_at;
    if (!raw) return null;
    const ms = Date.parse(String(raw));
    if (!Number.isFinite(ms)) return null;
    return Math.max(0, (Date.now() - ms) / 86400000);
  };

  const oldestExpiringCutoffDays = useMemo(() => {
    if (!hasMounted) return null; // oldestExpiringCutoffDays
    const ages = roleScopedJobs
      .map(({ job }) => getJobAgeDays(job))
      .filter((d): d is number => typeof d === "number" && Number.isFinite(d))
      .sort((a, b) => b - a);
    if (ages.length === 0) return null;
    const idx = Math.min(ages.length - 1, Math.max(0, Math.floor(ages.length * 0.1) - 1));
    return ages[idx];
  }, [roleScopedJobs]);

    const matchesSalaryFilter = (job: JobRecord, minFilter?: number | null, maxFilter?: number | null): boolean => {
    if (!minFilter && !maxFilter) return true;
    const rawSal = (job as any)?.salary_range || (job as any)?.salary || "";
    const parsed = parseSalaryRange(String(rawSal));
    const low = parsed.min ?? parsed.max;
    const high = parsed.max ?? parsed.min;
    if (low === null && high === null) return false;
    if (minFilter && (high ?? 0) < minFilter) return false;
    if (maxFilter && (low ?? Infinity) > maxFilter) return false;
    return true;
  };

    const formatDisplaySalary = (rawSalary?: string | null): string => {
    let cleaned = String(rawSalary || "").trim();
    if (!cleaned || /^(not available|not specified|n\/a|none|—|-|salary not disclosed)$/i.test(cleaned)) {
      return "Salary Not Disclosed";
    }
    cleaned = cleaned.replace(/(\$[\d,]+(?:\.\d+)?)\s*[-–—]+\s*\$?3(?:\.00)?\b/g, "$1+");
    const parsed = parseSalaryRange(cleaned);
    if (parsed.min && parsed.max && parsed.min >= 20000 && parsed.max < 1000) {
      return `${parsed.min.toLocaleString("en-US")}+`;
    }
    return parsed.formatted || cleaned;
  };

  const isExpiringSoon = (job: JobRecord): boolean => {
    const raw = (job as any)?.closing_date || (job as any)?.expires_at || (job as any)?.close_date || "";
    const text = String(raw).trim();
    if (text && !/open until filled|n\/a|not specified/i.test(text)) {
      const ts = Date.parse(text);
      if (!Number.isNaN(ts)) {
        const daysLeft = (ts - Date.now()) / 86400000;
        if (daysLeft >= 0 && daysLeft <= 7) return true;
      }
    }
    const ageDays = getJobAgeDays(job);
    if (ageDays !== null && ageDays >= 14 && ageDays <= 35) return true;
    if (ageDays !== null && oldestExpiringCutoffDays !== null && ageDays >= oldestExpiringCutoffDays) {
      return true;
    }
    return false;
  };

  const isStale30d = (job: JobRecord): boolean => {
    const rawDate = (job as any).first_seen_at || (job as any).posted_at || (job as any).created_at;
    if (!rawDate) return false;
    const ms = Date.parse(String(rawDate));
    if (!Number.isFinite(ms)) return false;
    return (Date.now() - ms) / (1000 * 60 * 60 * 24) >= 30;
  };

  const stale30dCount = useMemo(
    () => roleScopedJobs.filter(({ job }) => isStale30d(job)).length,
    [roleScopedJobs]
  );

  const mandatoryMastersCount = useMemo(
    () => roleScopedJobs.filter(({ job }) => classifyMastersRequirement(job.title || "", job.description || "") === "MANDATORY").length,
    [roleScopedJobs]
  );

  const statusCounts = useMemo(() => {
    let gcCitizen = 0;
    let notSpec = 0;
    for (const item of roleScopedJobs) {
      if (item.fit.workStatus === "GC_OR_CITIZEN_REQ") gcCitizen++;
      else notSpec++;
    }
    return { gcCitizen, notSpec };
  }, [roleScopedJobs]);

  const jobTitleOptions = useMemo(() => {
    const counts = new Map<string, number>();
    for (const { job } of roleScopedJobs) {
      const clean = (job.title || "").replace(/\s*[-–|]\s*(remote|hybrid|onsite|us|usa).*$/i, "").trim();
      if (clean) counts.set(clean, (counts.get(clean) || 0) + 1);
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, 60);
  }, [roleScopedJobs]);

  const filtered = useMemo(() => {
    const q = (search || "").trim().toLowerCase();
    const tq = (titleQuery || "").trim().toLowerCase();

    return enriched.filter(({ job, fit }) => {
      if (!showExpiredJobs && job.is_active === false) return false;
      if (hideApplied && appliedMap[job.id]) return false;

      if (tq && !(job.title || "").toLowerCase().includes(tq)) return false;

      if (activeTitlesList.length > 0 && !bypassTitleScope && !q) {
        if (!(allRolesMode || isJobMatchingRoleScope(job.title, activeTitlesList, q))) return false;
      }
    if (hideGreenCard && detectWorkStatus(job) === "GC_OR_CITIZEN_REQ") return false;
    if (hideMandatoryMasters && classifyMastersRequirement(job.title || "", job.description || "") === "MANDATORY") return false;
    if (hideStale30d && isStale30d(job)) return false;
    if (freshnessFilter === "NEW" && !isFreshNew(job)) return false;
    if (freshnessFilter === "24H" && !isPostedWithinHours(job, 24)) return false;
    if (freshnessFilter === "48H" && !isPostedWithinHours(job, 48)) return false;
    if (freshnessFilter === "EXPIRING" && !isExpiringSoon(job)) return false;
    if (selectedJobTitles.length > 0) {
      const jt = (job.title || "").toLowerCase();
      if (!selectedJobTitles.some((sel) => jt.includes(sel.toLowerCase()))) return false;
    }
    if (selectedCities.length > 0) {
      const city = normalizeCityFacetLabel(job.location, job.is_remote);
      if (!selectedCities.some((sel) => city.toLowerCase() === sel.toLowerCase())) return false;
    }
    if (yearsExpFilter !== "ALL") {
      const yrs = extractYearsExperience(job.title || "", job.description || "");
      if (yrs === null) return false;
      if (yearsExpFilter === "0-3" && yrs > 3) return false;
      if (yearsExpFilter === "3-5" && (yrs < 3 || yrs > 5)) return false;
      if (yearsExpFilter === "5-8" && (yrs < 5 || yrs > 8)) return false;
      if (yearsExpFilter === "8+" && yrs < 8) return false;
    }

      if (zone !== "ALL") {
        const locStr = `${job.zone || ""} ${job.location || ""}`.toLowerCase();
        if (zone === "VA_DMV") {
          if (dashCountryFilter === "GB") {
            if (!/london|manchester|edinburgh|birmingham|bristol|leeds|glasgow|cambridge|oxford/i.test(locStr)) {
              return false;
            }
          } else if (!/virginia|\bva\b|dmv|richmond|mclean|arlington|reston|norfolk|virginia beach|dc|maryland/i.test(locStr)) {
            return false;
          }
        }
        if (zone === "REMOTE" && !job.is_remote && !/remote/i.test(`${locStr} ${job.work_mode || ""}`)) {
          return false;
        }
      }

      if (trackFilter !== "ALL" && fit.track !== trackFilter) return false;



      if (workMode !== "ALL") {
        const cleanMode = resolveCleanWorkMode(job).toLowerCase().replace(/[^a-z]/g, "");
        const targetMode = workMode.toLowerCase().replace(/[^a-z]/g, "");
        if (cleanMode !== targetMode) return false;
      }

      if (jobTypeFilter !== "ALL") {
        if (resolveCleanJobType(job) !== jobTypeFilter) return false;
      }

      {
        const { country } = resolveJobCountryAndState(job);
        const targetCountry = dashCountryFilter === "ALL" ? prefCountrySelect : dashCountryFilter.toUpperCase();
        if (targetCountry === "GL") {
          if (country === "US" || country === "GB") return false;
        } else if (country !== targetCountry) {
          return false;
        }
      }
      if (dashStateFilter !== "ALL") {
        const { country, states, isNationwideRemote } = resolveJobCountryAndState(job);
        const targetState = normalizeUsStateCode(dashStateFilter) || dashStateFilter.toUpperCase();
        const jobStates = Array.isArray(states)
          ? states.map((s: string) => normalizeUsStateCode(String(s || "")) || String(s || "").toUpperCase())
          : [];
        const allowsRemote = workMode === "ALL" || workMode === "Remote";
        const matched = jobStates.includes(targetState) || (allowsRemote && country === "US" && isNationwideRemote);
        if (!matched) return false;
      }
      {
        const activePrefStates: string[] = Array.from(
          new Set<string>(
            [...preferredStates, ...selectedStates]
              .map((s) => normalizeUsStateCode(String(s || "")))
              .filter((s): s is string => s.length > 0)
          )
        );
        if (dashStateFilter === "ALL" && activePrefStates.length > 0) {
          const { country, states, isNationwideRemote } = resolveJobCountryAndState(job);
          const jobStates = Array.isArray(states)
            ? states.map((s: string) => normalizeUsStateCode(String(s || "")) || String(s || "").toUpperCase())
            : [];
          const allowsRemote = workMode === "ALL" || workMode === "Remote";
          const matched =
            activePrefStates.some((st) => jobStates.includes(st)) ||
            (allowsRemote && country === "US" && isNationwideRemote);
          if (!matched) return false;
        }
      }
      if (dashCityFilter.trim()) {
        const needleCity = dashCityFilter.trim().toLowerCase();
        const jCity = String((job as any).city || job.location || "").toLowerCase();
        if (!jCity.includes(needleCity)) return false;
      }

      if (workStatus !== "ALL" && fit.workStatus !== workStatus) return false;
      if (minScore > 0 && fit.score < minScore) return false;
      if ((fortune500Only || activeKpiFilter === "FORTUNE_500") && !fit.isFortune500) return false;
      if (activeKpiFilter === "VA_DMV" && zone !== "VA_DMV" && !fit.distanceLabel?.toLowerCase().includes("va") && !fit.distanceLabel?.toLowerCase().includes("dmv") && !(typeof fit.miles === "number" && fit.miles <= 150)) return false;
      if (activeKpiFilter === "REMOTE" && !/remote/i.test(`${job.work_mode || ""} ${job.location || ""}`)) return false;
      if (activeKpiFilter === "TOP_MATCH" && fit.score < 90) return false;
      if (activeKpiFilter === "FRESH_HIGH_FIT") {
        if (fit.score < 80) return false;
        const rawTs = (job as any).first_seen_at || job.posted_at || job.created_at || (job as any).last_verified_at || "";
        const parsedMs = rawTs ? Date.parse(String(rawTs)) : NaN;
        if (Number.isNaN(parsedMs) || Date.now() - parsedMs > 24 * 60 * 60 * 1000) return false;
      }
      if (activeKpiFilter === "FORTUNE_500" && !fit.isFortune500) return false;

      if (minSalaryFloor > 0) {
        if (!fit.minSalaryAnnual || fit.minSalaryAnnual < minSalaryFloor) return false;
      }

      if (maxMiles > 0 && !q) {
        if (fit.miles === null || fit.miles > maxMiles) return false;
      }

      if (q) {
        const hay = `${job.title || ""} ${job.company || ""} ${job.location || ""} ${job.req_id || ""} ${normalizeDollarSalaryLabel(fit.salaryLabel)} ${String(job.description || "").slice(0, 2000)}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }

      return true;
    }).sort((a, b) => {
      const aId = String((a.job as any).id || (a.job as any).requisitionId || (a.job as any).slug || "");
      const bId = String((b.job as any).id || (b.job as any).requisitionId || (b.job as any).slug || "");
      const rankMap = stableSessionRankRef.current;
      // Assign stable monotonically increasing ranks once; never re-assign on card click or expired toggle
      if (!rankMap.has(aId)) rankMap.set(aId, rankMap.size);
      if (!rankMap.has(bId)) rankMap.set(bId, rankMap.size);
      const rA = rankMap.get(aId)!;
      const rB = rankMap.get(bId)!;
      if (rA !== rB) return rA - rB;
      return aId.localeCompare(bId);
    });
  }, [enriched, search, titleQuery, activeTitlesList, bypassTitleScope, zone, trackFilter, workMode, jobTypeFilter, dashCountryFilter, dashStateFilter, dashCityFilter, workStatus, minScore, fortune500Only, minSalaryFloor, maxMiles, hideApplied, appliedMap, yearsExpFilter, hideGreenCard, hideMandatoryMasters, hideStale30d, freshnessFilter, newJobStamps, selectedJobTitles, selectedCities, activeKpiFilter, allRolesMode, preferredStates, selectedStates]);

  const facetCounts = useMemo(() => {
    const countries = new Map<string, number>();
    const states = new Map<string, number>();
    const types = new Map<string, number>();
    for (const { job } of roleScopedJobs) {
      const { country, states: jobStates } = resolveJobCountryAndState(job);
      const cKey = country || "US";
      countries.set(cKey, (countries.get(cKey) || 0) + 1);
      for (const st of jobStates) states.set(st, (states.get(st) || 0) + 1);
      const jt = resolveCleanJobType(job);
      types.set(jt, (types.get(jt) || 0) + 1);
    }
    return {
      total: roleScopedJobs.length,
      countries,
      states,
      types,
    };
  }, [roleScopedJobs]);

  const cityOptions = useMemo(() => {
    const counts = new Map<string, number>();
    for (const { job } of roleScopedJobs) {
      const city = normalizeCityFacetLabel(job.location, job.is_remote);
      if (city) counts.set(city, (counts.get(city) || 0) + 1);
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, 60);
  }, [roleScopedJobs]);
  const initialHydrationDoneRef = React.useRef<boolean>(false);

  useEffect(() => {
    if (autoBatchHydratingRef.current || initialHydrationDoneRef.current) return;
    initialHydrationDoneRef.current = true;
    const pendingVisibleIds = filtered
      .map((item) => item.job)
      .filter((j) => j.url && isPlaceholderDescription(j.description) && !attemptedBatchIdsRef.current.has(j.id))
      .slice(0, 6)
      .map((j) => j.id);
    if (pendingVisibleIds.length === 0) return;

    for (const id of pendingVisibleIds) attemptedBatchIdsRef.current.add(id);
    autoBatchHydratingRef.current = true;
    fetch("/api/jobs/hydrate-descriptions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ids: pendingVisibleIds, limit: 6, pruneStoredErrors: true }),
    })
      .then((r) => r.json())
      .then((res) => {
        const closedSet = new Set<string>(Array.isArray(res?.closedIds) ? res.closedIds : []);
        const updateMap = new Map<string, { description: string; salary_range: string | null }>();
        if (Array.isArray(res?.hydratedUpdates)) {
          for (const u of res.hydratedUpdates) {
            updateMap.set(u.id, { description: u.description, salary_range: u.salary_range });
          }
        }
        if (closedSet.size > 0 || updateMap.size > 0) {
          setLiveJobs((prev) =>
            prev
              .filter((item) => !closedSet.has(item.id))
              .map((item) => {
                const upd = updateMap.get(item.id);
                return upd
                  ? {
                      ...item,
                      description: upd.description,
                      salary_range: upd.salary_range || item.salary_range,
                    }
                  : item;
              })
          );
        }
      })
      .catch(() => {})
      .finally(() => {
        autoBatchHydratingRef.current = false;
      });
  }, [filtered]);


  const kpis = useMemo(() => {
    const total = filtered.length;
    const vaCount = filtered.filter(({ job }) =>
      /virginia|\bva\b|dmv|richmond|mclean|arlington|reston|norfolk|virginia beach|dc|maryland/i.test(`${job.zone || ""} ${job.location || ""}`)
    ).length;
    const remoteCount = filtered.filter(({ job }) =>
      Boolean(job.is_remote) || /remote/i.test(`${job.work_mode || ""} ${job.zone || ""} ${job.location || ""}`)
    ).length;
    const topTierCount = filtered.filter(({ fit }) => fit.score >= 90).length;
    const avgScore = total
      ? Math.round(filtered.reduce((s, x) => s + x.fit.score, 0) / total)
      : 0;

    return { total, vaCount, remoteCount, topTierCount, avgScore };
  }, [filtered]);


  useEffect(() => {
    if (selectedId !== null) return;
    if (filtered.length > 0) {
      setSelectedId(filtered[0].job.id);
    }
  }, [filtered, selectedId]);

  const activeItem = useMemo(() => {
    if (selectedId) {
      const inFiltered = filtered.find((x) => x.job.id === selectedId);
      if (inFiltered) return inFiltered;
      const inEnriched = enriched.find((x) => x.job.id === selectedId);
      if (inEnriched) return inEnriched;
    }
    return filtered[0] || null;
  }, [filtered, selectedId, enriched]);

  const effectiveExecutiveSummary = useMemo(
    () =>
      buildRoleAlignedSummary(
        executiveSummary,
        candidateHeadline,
        profileSkillsText,
        roles,
        activeItem?.job?.title || activeTitlesList?.[0],
        activeItem?.job?.company
      ),
    [executiveSummary, candidateHeadline, profileSkillsText, roles, activeItem, activeTitlesList]
  );

  useEffect(() => {
    const currentJob = activeItem?.job;
    if (!currentJob?.id || !currentJob?.url) return;
    if (!activeItem || !isPlaceholderDescription(currentJob.description)) return;
    if (hydratedAttemptedRef.current.has(currentJob.id)) return;

    hydratedAttemptedRef.current.add(currentJob.id);
    setHydratingJobId(currentJob.id);

    fetch("/api/jobs/hydrate-descriptions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: currentJob.id }),
    })
      .then((r) => r.json())
      .then((res) => {
        if (res?.closed) {
          // Keep active list & selection stable during browsing
        } else if (res?.url || (res?.description && typeof res.description === "string" && res.description.length > 140)) {
          setLiveJobs((prev) =>
            prev.map((item) =>
              item.id === currentJob.id
                ? {
                    ...item,
                    ...(res.description && res.description.length > 140 ? { description: res.description } : {}),
                    ...(res.url ? { url: res.url } : {}),
                    ...(res.source ? { source: res.source } : {}),
                  }
                : item
            )
          );
        } else if (res?.status === "UNAVAILABLE") {
          setUnavailableJobIds((prev) => ({ ...prev, [currentJob.id]: true }));
        }
      })
      .catch(() => {})
      .finally(() => {
        setHydratingJobId((prev) => (prev === currentJob.id ? null : prev));
      });
  }, [activeItem]);

  const atsAudit = useMemo(() => {
    const job = activeItem?.job;
    const jobText = `${job?.title || ""} ${job?.description || ""} ${(job?.keywords || []).join(" ")}`.toLowerCase();
    const resumeBlob = [
      candidateHeadline || "",
      executiveSummary || "",
      profileSkillsText || "",
      ...roles.flatMap((r) => [r.title, r.org, r.period, ...r.bullets]),
      ...educationAndCerts,
      ...awardsAndImpact
    ]
      .join(" ")
      .toLowerCase();

    const matched = ATS_CHECK_TERMS.filter(
      (t) => jobText.includes(t.toLowerCase()) && resumeBlob.includes(t.toLowerCase())
    );
    const missing = ATS_CHECK_TERMS.filter(
      (t) => jobText.includes(t.toLowerCase()) && !resumeBlob.includes(t.toLowerCase())
    );
    const denom = matched.length + missing.length;
    const hasProfileContent = roles.length > 0 || (profileSkillsText || "").trim().length > 0;
    const pct = !hasProfileContent ? 0 : denom > 0 ? Math.round((matched.length / denom) * 100) : 0;
    const skillsList = (profileSkillsText || "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);

    return { job, matched, missing, pct, skillsList };
  }, [activeItem, candidateHeadline, executiveSummary, profileSkillsText, roles, educationAndCerts, awardsAndImpact]);

  const downloadWordDoc = () => {
    const html = `
      <html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word">
      <head><meta charset="utf-8"><style>
        body { font-family: Calibri, Arial, sans-serif; color: #0f172a; line-height: 1.42; margin: 28px; }
        h1 { font-size: 20pt; margin: 0 0 2px 0; color: #0f172a; }
        .headline { font-size: 10.5pt; font-weight: bold; color: #3730a3; margin-bottom: 2px; }
        .contact { font-size: 9.5pt; color: #475569; margin-bottom: 10px; }
        h2 { font-size: 10.5pt; text-transform: uppercase; letter-spacing: 0.6px; color: #1e293b; border-bottom: 1.5px solid #4f46e5; padding-bottom: 2px; margin-top: 12px; }
        .role-title { font-weight: bold; font-size: 10.5pt; margin-top: 8px; color: #0f172a; }
        .role-meta { font-size: 9.5pt; color: #475569; margin-bottom: 3px; }
        ul { margin: 3px 0 8px 18px; }
        li { margin-bottom: 3.5px; font-size: 9.8pt; }
      </style></head>
      <body>
        <h1>${candidateName}</h1>
        <div class="headline">${candidateHeadline}</div>
        <div class="contact">${candidateContact}</div>

        <h2>Professional Summary</h2>
        <p style="font-size:9.8pt;">${effectiveExecutiveSummary}</p>

        <h2>Key Skills</h2>
        <p style="font-size:9.8pt;">${atsAudit.skillsList.join("  •  ")}</p>

        <h2>Professional Experience</h2>
        ${roles
          .map(
            (r) => `
          <div class="role-title">${r.title}</div>
          <div class="role-meta">${r.org} • <strong>${r.period}</strong></div>
          <ul>${r.bullets.map((b) => `<li>${b}</li>`).join("")}</ul>
        `
          )
          .join("")}

        <h2>Education &amp; Certifications</h2>
        <ul>${educationAndCerts.map((b) => `<li>${b}</li>`).join("")}</ul>

        <h2>Awards &amp; Achievements</h2>
        <ul>${awardsAndImpact.map((b) => `<li>${b}</li>`).join("")}</ul>
      </body></html>
    `;
    const blob = new Blob(["\ufeff", html], { type: "application/msword;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${(candidateName || "Resume").replace(/\s+/g, "_")}_Resume.doc`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const exportPdf = () => {
    const win = window.open("", "_blank", "width=940,height=1180");
    if (!win) return;

    win.document.write(`
      <!doctype html>
      <html>
      <head>
        <meta charset="utf-8" />
        <title>${candidateName} - Resume</title>
        <style>
          @page { size: letter; margin: 0.48in; }
          body { font-family: Inter, -apple-system, Arial, sans-serif; color: #0f172a; line-height: 1.44; margin: 0; }
          .header { border-bottom: 2.5px solid #4f46e5; padding-bottom: 8px; margin-bottom: 10px; }
          .name { font-size: 20px; font-weight: 800; letter-spacing: -0.02em; }
          .headline { font-size: 11px; font-weight: 700; color: #4338ca; margin-top: 2px; }
          .contact { font-size: 9.8px; color: #475569; margin-top: 2px; }
          h2 { font-size: 10px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.08em; color: #0f172a; border-bottom: 1px solid #cbd5e1; padding-bottom: 2px; margin: 11px 0 5px; break-after: avoid; }
          p { font-size: 9.8px; margin: 3px 0 7px; color: #1e293b; }
          .role-block { break-inside: avoid; margin-bottom: 7px; }
          .role-hdr { font-size: 10.2px; font-weight: 700; color: #0f172a; }
          .role-meta { font-size: 9.3px; color: #475569; margin-bottom: 2px; }
          ul { margin: 2px 0 6px 16px; padding: 0; }
          li { font-size: 9.6px; margin-bottom: 3px; color: #1e293b; }
          .skills { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 4px; }
          .skill { font-size: 9px; font-weight: 600; background: #eef2ff; color: #3730a3; padding: 1.5px 6px; border-radius: 3px; border: 1px solid #c7d2fe; }
          script { display: none; }
        </style>
      </head>
      <body>
        <div class="header">
          <div class="name">${String(candidateName || "Candidate")}</div>
          <div class="headline">${candidateHeadline}</div>
          <div class="contact">${candidateContact}</div>
        </div>

        <h2>Executive Summary</h2>
        <p>${effectiveExecutiveSummary}</p>

        <h2>Key Skills</h2>
        <div class="skills">
          ${atsAudit.skillsList.map((s) => `<span class="skill">${s}</span>`).join("")}
        </div>

        <h2>Professional Experience</h2>
        ${roles
          .map(
            (r) => `
          <div class="role-block">
            <div class="role-hdr">${r.title}</div>
            <div class="role-meta">${r.org} • <strong>${r.period}</strong></div>
            <ul>${r.bullets.map((b) => `<li>${b}</li>`).join("")}</ul>
          </div>
        `
          )
          .join("")}

        <h2>Education &amp; Certifications</h2>
        <ul>${educationAndCerts.map((b) => `<li>${b}</li>`).join("")}</ul>

        <h2>Awards &amp; Achievements</h2>
        <ul>${awardsAndImpact.map((b) => `<li>${b}</li>`).join("")}</ul>

        <script>window.onload = function() { setTimeout(function() { window.print(); }, 250); };</script>
      </body>
      </html>
    `);
    win.document.close();
  };

  const resetAll = () => {
    setSearch("");
    setTitleQuery("");
    setZone("ALL");
    setSelectedStates([]);
    setPreferredStates([]);
    setTrackFilter("ALL");
    setWorkMode("ALL");
    setJobTypeFilter("ALL");
    setDashCountryFilter("ALL");
    setDashStateFilter("ALL");
    setDashCityFilter("");
    setHideStale30d(false);
    setWorkStatus("ALL");
    setMinScore(0);
    setFortune500Only(false);
    setMinSalaryFloor(0);
    setMaxMiles(0);
    setTargetTitlesText(DEFAULT_TARGET_TITLES);
    setPendingRemovalTitles([]);
    setAllRolesMode(false);
    setBypassTitleGate(false);
    setScopeToTargetTitles(true);
    setHideApplied(false);
    setYearsExpFilter("ALL");
    setHideGreenCard(false);
    setHideMandatoryMasters(false);
    setSelectedJobTitles([]);
    setSelectedCities([]);
    setOpenDropdown(null);
    setActiveKpiFilter("ALL");
    setFreshnessFilter("ALL");
    try {
      localStorage.removeItem("careerai_prefs_v32");
      localStorage.removeItem(FULL_PREFS_STORAGE_KEY);
    } catch {}
    setValidationMessage(null);
  };

  return (
    <div className="min-h-screen bg-[#FAF8F5] text-[#14261E] font-sans">
      <header className="sticky top-0 z-40 border-b border-slate-800 bg-[#0F172A] text-white">
        <div className="mx-auto flex max-w-[1680px] flex-wrap items-center justify-between gap-2.5 px-3 sm:px-6 py-2.5 sm:py-3">
          <div className="flex items-center gap-3">
            <a href="/" className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#0F766E] font-mono text-xs font-bold text-white shadow-sm hover:bg-indigo-500">
              CA
            </a>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-bold tracking-tight text-white">CareerAI Hub</span>
                {isPro ? (
                  <a
                    href="/pricing"
                    className="rounded-md bg-amber-400/15 px-2 py-0.5 font-mono text-[11px] font-semibold text-amber-200 ring-1 ring-inset ring-amber-400/30"
                  >
                    PRO {subscriptionPlan ? subscriptionPlan.toUpperCase() : "ACTIVE"}
                  </a>
                ) : (
                  <a
                    href="/pricing"
                    className="rounded-md bg-white/10 px-2.5 py-0.5 text-[11px] font-semibold text-white transition hover:bg-white/20"
                  >
                    Upgrade →
                  </a>
                )}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="hidden md:inline-flex rounded-lg bg-[#14261E] p-0.5 ring-1 ring-slate-800">
              <button
                type="button"
                onClick={() => {
                  setTopView("ROLE_COMMAND");
                  setValidationMessage(null);
                }}
                className={`rounded-md px-3 py-1.5 text-xs font-semibold transition ${
                  topView === "ROLE_COMMAND" ? "bg-white text-[#0F172A]" : "text-slate-300 hover:text-white"
                }`}
              >
                Jobs ({filtered.length.toLocaleString()})
              </button>
              <button
                type="button"
                onClick={() => {
                  setTopView("HISTORY");
                  setValidationMessage(null);
                }}
                className={`rounded-md px-3 py-1.5 text-xs font-semibold transition ${
                  topView === "HISTORY" ? "bg-white text-[#0F172A]" : "text-slate-300 hover:text-white"
                }`}
              >
                History ({historyLog.length})
              </button>
              <button
                type="button"
                onClick={() => {
                  setTopView("PREFERENCES");
                  setValidationMessage(null);
                }}
                className={`rounded-md px-3 py-1.5 text-xs font-semibold transition ${
                  topView === "PREFERENCES" ? "bg-white text-[#0F172A]" : "text-slate-300 hover:text-white"
                }`}
              >
                Preferences
              </button>
              <button
                type="button"
                onClick={() => {
                  setTopView("PROFILE");
                  setValidationMessage(null);
                }}
                className={`rounded-md px-3 py-1.5 text-xs font-semibold transition ${
                  topView === "PROFILE" ? "bg-white text-[#0F172A]" : "text-slate-300 hover:text-white"
                }`}
              >
                Profile
              </button>
              <a
                href="/search"
                className="rounded-md px-3 py-1.5 text-xs font-semibold text-indigo-300 transition hover:bg-white/10 hover:text-white"
              >
                Advanced Search
              </a>
            </div>
            <button
              type="button"
              disabled={syncingLive}
              onClick={() => runLiveSync(false)}
              className="rounded-lg bg-[#0F766E] px-3 py-1.5 text-xs font-bold text-white shadow-xs transition hover:bg-indigo-500 disabled:opacity-60"
            >
              {syncingLive ? "Syncing..." : "Sync"}
            </button>

            {false && topView === "ROLE_COMMAND" && (
              <>
                <input
                  type="text"
                  value={search ?? ""}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search role, company, SQL..."
                  className="w-48 rounded-lg bg-[#14261E] px-3 py-1.5 text-xs text-white placeholder-slate-400 ring-1 ring-slate-700 focus:ring-emerald-400 focus:outline-none sm:w-56"
                />
                <button
                  type="button"
                  onClick={() => setScopeToTargetTitles((prev) => !prev)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                    scopeToTargetTitles
                      ? "bg-[#0F766E] text-white hover:bg-indigo-500"
                      : "bg-slate-800 text-slate-200 ring-1 ring-slate-700 hover:bg-slate-700"
                  }`}
                  title="Toggle between profile-matched roles and all loaded open jobs"
                >
                  {scopeToTargetTitles
                    ? `Profile (${roleScopedJobs.length.toLocaleString()})`
                    : `All Open (${enriched.length.toLocaleString()})`}
                </button>
                <button
                  type="button"
                  onClick={resetAll}
                  className="rounded-lg bg-slate-800 px-2.5 py-1.5 text-xs font-semibold text-slate-200 ring-1 ring-slate-700 hover:bg-slate-700"
                >
                  Reset
                </button>
                <button
                  type="button"
                  disabled={syncingLive}
                  onClick={() => runLiveSync(false)}
                  className="rounded-lg bg-slate-800 px-2.5 py-1.5 text-xs font-semibold text-emerald-300 ring-1 ring-slate-700 hover:bg-slate-700 disabled:opacity-60"
                >
                  {syncingLive ? "Syncing..." : "Sync"}
                </button>
              </>
            )}
          </div>
        </div>

      </header>

      {/* POP-UP MODAL FOR PER-JOB ATS RESUME */}
      {resumeModalOpen && (
        <div
          className="fixed inset-0 z-[70] bg-[#14261E]/70 backdrop-blur-xs flex items-center justify-center p-4 sm:p-6"
          onClick={() => setResumeModalOpen(false)}
        >
          <div
            className="bg-white w-full max-w-6xl max-h-[92vh] rounded-2xl border border-slate-300 shadow-2xl flex flex-col overflow-x-clip"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bg-[#14261E] text-white px-6 py-3.5 flex flex-wrap items-center justify-between gap-3 shrink-0">
              <div>
                <div className="flex items-center gap-2.5">
                  <span className="text-sm font-extrabold tracking-tight">ATS Resume</span>
                  <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-400/30 text-xs font-bold">
                    {atsAudit.pct}% Keyword Match
                  </span>
                </div>
                <p className="text-xs text-slate-400 mt-0.5">
                  Role:{" "}
                  <span className="text-indigo-300 font-semibold">
                    {atsAudit.job ? `${formatJobTitle(atsAudit.job.title)} — ${formatEmployerName(atsAudit.job.company)}` : "Senior Data Analyst"}
                  </span>
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={downloadWordDoc}
                  className="px-3.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-white border border-slate-700 text-xs font-semibold"
                >
                  Download .DOC
                </button>
                <button
                  type="button"
                  onClick={exportPdf}
                  className="px-3.5 py-1.5 rounded-lg bg-[#0F766E] hover:bg-[#115E59] text-white text-xs font-semibold"
                >
                  Export PDF
                </button>
                <button
                  type="button"
                  onClick={() => setResumeModalOpen(false)}
                  className="px-3.5 py-1.5 rounded-lg bg-rose-600/90 hover:bg-rose-600 text-white text-xs font-semibold"
                >
                  ✕ Close
                </button>
              </div>
            </div>

            <div className="p-6 overflow-y-auto grid grid-cols-1 lg:grid-cols-12 gap-6 items-start bg-[#FAF8F5]">
              <div className="lg:col-span-4 space-y-3.5 text-xs bg-white p-4 rounded-xl border border-slate-200">
                <div className="font-extrabold uppercase tracking-wider text-slate-500 border-b border-slate-100 pb-2">
                  Customize &amp; Keyword Check
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">Professional Summary</label>
                  <textarea
                    rows={5}
                    value={effectiveExecutiveSummary}
                    onChange={(e) => setExecutiveSummary(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white p-2.5 text-slate-800 leading-relaxed"
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-[#FAF8F5] px-2.5 py-1.5 text-[11px] font-bold text-slate-800 hover:bg-slate-100">
                    <span>{uploadingResume ? "Parsing Resume..." : "Upload / Refresh Resume"}</span>
                    <input
                      type="file"
                      accept=".pdf,.doc,.docx,.txt"
                      onChange={handleResumeFileUpload}
                      disabled={uploadingResume}
                      className="hidden"
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      const next = [...roles, { title: "Role Title", org: "Company Name", period: "2024 - Present", bullets: ["Delivered measurable outcomes..."] }];
                      setRoles(next);
                      setModalRoleIdx(next.length - 1);
                      try {
                        const cur = JSON.parse(localStorage.getItem("careerai_master_profile_v27") || "{}");
                        localStorage.setItem("careerai_master_profile_v27", JSON.stringify({ ...cur, roles: next }));
                      } catch {}
                    }}
                    className="rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 text-[11px] font-bold text-[#0F766E] hover:bg-indigo-100"
                  >
                    + Add Role
                  </button>
                </div>

                {roles.length > 0 ? (() => {
                  const idx = Math.min(modalRoleIdx, roles.length - 1);
                  const activeR = roles[idx];
                  const updateRole = (patch: Partial<ResumeExperienceRole>) => {
                    const updated = [...roles];
                    updated[idx] = { ...updated[idx], ...patch };
                    setRoles(updated);
                    try {
                      const cur = JSON.parse(localStorage.getItem("careerai_master_profile_v27") || "{}");
                      const next = { ...cur, roles: updated };
                      localStorage.setItem("careerai_master_profile_v27", JSON.stringify(next));
                      fetch("/api/profile", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(next) }).catch(() => {});
                    } catch {}
                  };
                  return (
                    <div className="space-y-2">
                      {roles.length > 1 && (
                        <select
                          value={idx}
                          onChange={(e) => setModalRoleIdx(Number(e.target.value))}
                          className="w-full rounded-lg border border-slate-300 bg-[#FAF8F5] px-2.5 py-1.5 text-xs font-semibold text-slate-800"
                        >
                          {roles.map((r, i) => (
                            <option key={i} value={i}>
                              {r.title || `Role ${i + 1}`} {r.org ? `— ${r.org.slice(0, 32)}` : ""}
                            </option>
                          ))}
                        </select>
                      )}
                      <div className="grid grid-cols-1 gap-1.5">
                        <input
                          type="text"
                          value={activeR.title}
                          onChange={(e) => updateRole({ title: e.target.value })}
                          placeholder="Job Title"
                          className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800"
                        />
                        <div className="grid grid-cols-2 gap-1.5">
                          <input
                            type="text"
                            value={activeR.org}
                            onChange={(e) => updateRole({ org: e.target.value })}
                            placeholder="Company"
                            className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1 text-[11px] text-slate-700"
                          />
                          <input
                            type="text"
                            value={activeR.period}
                            onChange={(e) => updateRole({ period: e.target.value })}
                            placeholder="Dates (e.g. 2023 - Present)"
                            className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1 text-[11px] text-slate-700"
                          />
                        </div>
                      </div>
                      <label className="block font-bold text-slate-700">Role Bullets (one per line)</label>
                      <textarea
                        rows={6}
                        value={(activeR.bullets || []).join("\n")}
                        onChange={(e) =>
                          updateRole({ bullets: e.target.value.split("\n").filter((l) => l.trim().length > 0) })
                        }
                        className="w-full rounded-lg border border-slate-300 bg-white p-2.5 text-slate-800 leading-relaxed"
                      />
                    </div>
                  );
                })() : (
                <div className="rounded-lg border border-indigo-200 bg-indigo-50/70 p-3 text-[11px] text-slate-700 space-y-2">
                  <p className="font-semibold text-slate-900">No work history on your profile yet.</p>
                  <p>Use <strong>Upload / Refresh Resume</strong> above (or <strong>+ Add Role</strong>) to populate your experience, skills, and education for every job.</p>
                </div>
                )}

                {atsAudit.matched.length > 0 && (
                  <div className="bg-emerald-50 border border-emerald-200 rounded-lg p-2.5 text-[11px] text-emerald-950">
                    <strong>Matched ATS Terms ({atsAudit.matched.length}):</strong> {atsAudit.matched.join(", ")}
                  </div>
                )}

                {atsAudit.missing.length > 0 && (
                  <div className="bg-amber-50 border border-amber-200 rounded-lg p-2.5 text-[11px] text-amber-950 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <strong>Missing ATS Keywords ({atsAudit.missing.length})</strong>
                      <button
                        type="button"
                        onClick={() => {
                          const existing = (profileSkillsText || "").split(",").map((s) => s.trim()).filter(Boolean);
                          const merged = Array.from(new Set([...existing, ...atsAudit.missing])).join(", ");
                          setProfileSkillsText(merged);
                          try {
                            const cur = JSON.parse(localStorage.getItem("careerai_master_profile_v27") || "{}");
                            const next = { ...cur, profileSkillsText: merged, skills: merged.split(",").map((s) => s.trim()).filter(Boolean) };
                            localStorage.setItem("careerai_master_profile_v27", JSON.stringify(next));
                            fetch("/api/profile", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(next) }).catch(() => {});
                          } catch {}
                        }}
                        className="rounded bg-amber-600 px-2 py-0.5 text-[10px] font-bold text-white hover:bg-amber-700"
                      >
                        + Add All to Skills
                      </button>
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {atsAudit.missing.map((kw: string) => (
                        <button
                          key={kw}
                          type="button"
                          onClick={() => {
                            const existing = (profileSkillsText || "").split(",").map((s) => s.trim()).filter(Boolean);
                            const merged = Array.from(new Set([...existing, kw])).join(", ");
                            setProfileSkillsText(merged);
                            try {
                              const cur = JSON.parse(localStorage.getItem("careerai_master_profile_v27") || "{}");
                              const next = { ...cur, profileSkillsText: merged, skills: merged.split(",").map((s) => s.trim()).filter(Boolean) };
                              localStorage.setItem("careerai_master_profile_v27", JSON.stringify(next));
                              fetch("/api/profile", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(next) }).catch(() => {});
                            } catch {}
                          }}
                          className="rounded border border-amber-300 bg-white px-2 py-0.5 text-[10px] font-semibold text-amber-900 hover:bg-amber-100"
                        >
                          + {kw}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              <article className="lg:col-span-8 bg-white rounded-xl border border-slate-300 p-8 shadow-sm space-y-4">
                <div className="border-b-2 border-[#0F766E] pb-3">
                  <h2 className="text-xl sm:text-2xl font-extrabold tracking-tight tabular-nums text-[#14261E] tracking-tight">{candidateName}</h2>
                  <div className="text-xs font-bold text-[#0F766E] mt-0.5">{candidateHeadline}</div>
                  <div className="text-[11px] text-slate-500 mt-0.5">{candidateContact}</div>
                </div>

                <div>
                  <h3 className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500 mb-1">
                    Professional Summary
                  </h3>
                  <p className="text-xs text-slate-700 leading-relaxed">{effectiveExecutiveSummary}</p>
                </div>

                <div>
                  <h3 className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500 mb-1.5">
                    Key Skills
                  </h3>
                  <div className="flex flex-wrap gap-1.5">
                    {atsAudit.skillsList.map((skill) => (
                      <span
                        key={skill}
                        className="px-2 py-0.5 rounded bg-[#FAF8F5] text-slate-800 border border-slate-200 text-[11px] font-medium"
                      >
                        {skill}
                      </span>
                    ))}
                  </div>
                </div>

                <div className="space-y-3.5 pt-1">
                  <h3 className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500 border-b border-slate-100 pb-1">
                    Professional Experience
                  </h3>

                  {roles.map((role, rIdx) => (
                    <div key={rIdx} className="space-y-1">
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <div className="text-xs font-bold text-[#14261E]">{role.title}</div>
                        <span className="text-[11px] font-semibold text-[#0F766E] bg-indigo-50 px-2 py-0.5 rounded">
                          {role.period}
                        </span>
                      </div>
                      <div className="text-[11px] italic text-slate-500">{role.org}</div>
                      <ul className="mt-1 space-y-1.5 list-disc pl-4 text-xs text-slate-700 leading-relaxed">
                        {role.bullets.map((b, bIdx) => (
                          <li key={bIdx}>{b}</li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>

                <div className="space-y-1.5 pt-1">
                  <h3 className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500 border-b border-slate-100 pb-1">
                    Education &amp; Certifications
                  </h3>
                  <ul className="space-y-1.5 list-disc pl-4 text-xs text-slate-700 leading-relaxed">
                    {educationAndCerts.map((b, idx) => (
                      <li key={idx}>{b}</li>
                    ))}
                  </ul>
                </div>

                <div className="space-y-1.5 pt-1">
                  <h3 className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500 border-b border-slate-100 pb-1">
                    Awards &amp; Achievements
                  </h3>
                  <ul className="space-y-1.5 list-disc pl-4 text-xs text-slate-700 leading-relaxed">
                    {awardsAndImpact.map((b, idx) => (
                      <li key={idx}>{b}</li>
                    ))}
                  </ul>
                </div>
              </article>
            </div>
          </div>
        </div>
      )}

      
      <main className="max-w-[1680px] mx-auto px-3 sm:px-6 py-3 sm:py-4 space-y-3 sm:space-y-4">
        <GoogleAdBanner />
      <div data-frozen-kpi-strip="true" className="lg:sticky lg:top-[57px] lg:z-30 bg-white/95 backdrop-blur-xs rounded-2xl border border-slate-200/90 shadow-sm p-2 sm:p-2.5">
        {/* Compact Template 1 Telemetry Strip */}
        <section className="grid grid-cols-2 lg:grid-cols-4 gap-2 sm:gap-3">
          <button
            type="button"
            onClick={() => {
              setZone("ALL");
              setSelectedStates([]);
              setPreferredStates([]);
              setMinScore(0);
              setActiveKpiFilter("ALL");
            }}
            className={`text-left bg-white rounded-xl border px-2.5 py-2 sm:px-3.5 sm:py-2.5 border-l-4 border-l-indigo-600 transition cursor-pointer hover:shadow-md ${
              zone === "ALL" && minScore === 0 && activeKpiFilter === "ALL"
                ? "border-indigo-400 ring-2 ring-[#0F766E]/20"
                : "border-slate-200"
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Matching Roles</span>
              <span className="text-xs font-semibold text-[#0F766E] bg-indigo-50 px-2 py-0.5 rounded-full">
                {kpis.total} Total
              </span>
            </div>
            <div className="text-xl sm:text-2xl font-extrabold tracking-tight tabular-nums text-[#14261E] mt-1">{kpis.total}</div>
            <div className="w-full h-1.5 bg-[#FAF8F5] rounded-full mt-2 overflow-x-clip">
              <div
                className="h-full bg-[#0F766E] rounded-full"
                style={{ width: `${roleScopedJobs.length ? Math.round((kpis.total / roleScopedJobs.length) * 100) : 0}%` }}
              />
            </div>
          </button>

          <button
            type="button"
            onClick={() => setZone((prev) => (prev === "VA_DMV" ? "ALL" : "VA_DMV"))}
            className={`text-left bg-white rounded-xl border px-2.5 py-2 sm:px-3.5 sm:py-2.5 border-l-4 border-l-blue-600 transition cursor-pointer hover:shadow-md ${
              zone === "VA_DMV" ? "border-blue-500 ring-2 ring-blue-500/25 bg-blue-50/20" : "border-slate-200"
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Local / Target Area</span>
              <span className="hidden sm:inline text-xs font-semibold text-blue-700 bg-blue-50 px-2 py-0.5 rounded-full">
                Target Corridor
              </span>
            </div>
            <div className="text-xl sm:text-2xl font-extrabold tracking-tight tabular-nums text-blue-600 mt-1">{kpis.vaCount}</div>
            <div className="w-full h-1.5 bg-[#FAF8F5] rounded-full mt-2 overflow-x-clip">
              <div
                className="h-full bg-blue-600 rounded-full"
                style={{ width: `${kpis.total ? Math.round((kpis.vaCount / kpis.total) * 100) : 0}%` }}
              />
            </div>
          </button>

          <button
            type="button"
            onClick={() => setZone((prev) => (prev === "REMOTE" ? "ALL" : "REMOTE"))}
            className={`text-left bg-white rounded-xl border px-2.5 py-2 sm:px-3.5 sm:py-2.5 border-l-4 border-l-emerald-600 transition cursor-pointer hover:shadow-md ${
              zone === "REMOTE" ? "border-emerald-500 ring-2 ring-emerald-500/25 bg-emerald-50/20" : "border-slate-200"
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">{dashCountryFilter === "GB" ? "UK Remote" : dashCountryFilter === "US" ? "US Remote" : "Remote"}</span>
              <span className="hidden sm:inline text-xs font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full">
                Remote Eligible
              </span>
            </div>
            <div className="text-xl sm:text-2xl font-extrabold tracking-tight tabular-nums text-emerald-600 mt-1">{kpis.remoteCount}</div>
            <div className="w-full h-1.5 bg-[#FAF8F5] rounded-full mt-2 overflow-x-clip">
              <div
                className="h-full bg-emerald-600 rounded-full"
                style={{ width: `${kpis.total ? Math.round((kpis.remoteCount / kpis.total) * 100) : 0}%` }}
              />
            </div>
          </button>

          <button
            type="button"
            onClick={() => setMinScore((prev) => (prev === 90 ? 0 : 90))}
            className={`text-left bg-white rounded-xl border px-2.5 py-2 sm:px-3.5 sm:py-2.5 border-l-4 border-l-violet-600 transition cursor-pointer hover:shadow-md ${
              minScore === 90 ? "border-violet-500 ring-2 ring-violet-500/25 bg-violet-50/20" : "border-slate-200"
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">90%+ Strong Fit</span>
              <span className="hidden sm:inline text-xs font-semibold text-violet-700 bg-violet-50 px-2 py-0.5 rounded-full">
                Avg {kpis.avgScore}%
              </span>
            </div>
            <div className="text-xl sm:text-2xl font-extrabold tracking-tight tabular-nums text-violet-600 mt-1">{kpis.topTierCount}</div>
            <div className="w-full h-1.5 bg-[#FAF8F5] rounded-full mt-2 overflow-x-clip">
              <div
                className="h-full bg-violet-600 rounded-full"
                style={{ width: `${kpis.total ? Math.round((kpis.topTierCount / kpis.total) * 100) : 0}%` }}
              />
            </div>
          </button>
        </section>
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 px-1">
          <button
            type="button"
            onClick={() =>
              setActiveKpiFilter((prev) => (prev === "FRESH_HIGH_FIT" ? "ALL" : "FRESH_HIGH_FIT"))
            }
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-semibold transition cursor-pointer ${
              activeKpiFilter === "FRESH_HIGH_FIT"
                ? "border-emerald-600 bg-emerald-600 text-white shadow-xs"
                : "border-emerald-200 bg-emerald-50/80 text-emerald-800 hover:bg-emerald-100"
            }`}
          >
            <span>&lt;24h + High Fit</span>
          </button>
          {activeKpiFilter === "FRESH_HIGH_FIT" && (
            <span className="text-[11px] font-medium text-emerald-700">
              Showing jobs seen/posted within 24h with fit score &ge; 80
            </span>
          )}
        </div>
      </div>

        {!isPro && topView === "ROLE_COMMAND" && process.env.NEXT_PUBLIC_ADSENSE_CLIENT_ID && (
          <AdSlot slotId="dashboard-feed-banner" format="horizontal" isProUser={isPro} />
        )}

        {!isPro && Array.isArray(liveJobs) && liveJobs.some((j: any) => Boolean((j as any)?.preview_locked)) && (
          <div
            data-testid="careerai-preview-gate-banner"
            className="mb-4 flex flex-col gap-3 rounded-xl border border-amber-400/30 bg-amber-500/10 p-4 text-sm text-amber-100 sm:flex-row sm:items-center sm:justify-between"
          >
            <div>
              <div className="font-semibold text-white">
                Top 10 US Preview Active — Unlock Full Verified Feed &amp; Direct Apply Links
              </div>
              <p className="mt-0.5 text-xs text-amber-100/80">
                Create your free-trial profile or sign in to access all verified US roles, full ATS descriptions, salary intelligence, and direct employer apply links.
              </p>
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-2">
              <a
                href="/register"
                className="rounded-lg bg-emerald-500 px-3.5 py-2 text-xs font-bold text-[#14261E] transition hover:bg-emerald-400"
              >
                Start Free Trial &amp; Profile →
              </a>
              <a
                href="/login"
                className="rounded-lg border border-white/20 bg-white/10 px-3 py-2 text-xs font-semibold text-white transition hover:bg-white/20"
              >
                Sign In
              </a>
              <a
                href="/pricing"
                className="rounded-lg border border-amber-300/30 px-3 py-2 text-xs font-semibold text-amber-200 transition hover:bg-amber-400/10"
              >
                Pro Plans
              </a>
            </div>
          </div>
        )}

        {validationMessage && (
          <div
            className={`rounded-xl border px-4 py-2.5 text-xs font-semibold ${
              validationMessage.type === "ok"
                ? "bg-emerald-50 border-emerald-200 text-emerald-900"
                : "bg-rose-50 border-rose-200 text-rose-900"
            }`}
          >
            {validationMessage.text}
          </div>
        )}

        {topView === "HISTORY" ? (
          <HistoryView
            historyLog={historyLog}
            onBackToHub={() => setTopView("ROLE_COMMAND")}
            onRemoveEntry={(id: string) => {
              setHistoryLog((prev) => {
                const next = prev.filter((h) => h.id !== id);
                try { localStorage.setItem("careerai_history_v27", JSON.stringify(next)); } catch {}
                return next;
              });
            }}
            onClearAll={() => {
              setHistoryLog([]);
              try { localStorage.setItem("careerai_history_v27", JSON.stringify([])); } catch {}
            }}
            formatDate={formatUniformDate}
          />
        ) : topView === "PREFERENCES" ? (
          <div className="bg-white rounded-xl border border-slate-200 p-6 max-w-4xl space-y-5">
            <div className="border-b border-slate-200 pb-3">
              <h2 className="text-base font-extrabold text-[#14261E]">Search &amp; Filtering Preferences</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Click any green active title to mark for removal, or click a suggested title from your Master Profile to add—then save to update Requisition Hub.
              </p>
            </div>

            {/* Active Added Titles as Green Toggle Buttons */}
            <div className="space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <label htmlFor="pref-target-titles" className="font-bold text-slate-700">
                  Active Target Job Titles (Green = Active; Click to Stage Removal Before Saving)
                </label>
                {pendingRemovalTitles.length > 0 && (
                  <span className="text-[11px] font-semibold text-rose-600">
                    Staged for removal on save: {pendingRemovalTitles.join(", ")}
                  </span>
                )}
              </div>

              <div className="flex flex-wrap gap-1.5">
                {activeTitlesList.map((titleItem) => {
                  const markedForRemove = pendingRemovalTitles.some(
                    (rem) => rem.toLowerCase() === titleItem.toLowerCase()
                  );
                  return (
                    <button
                      key={titleItem}
                      type="button"
                      onClick={() => togglePendingRemovalTitle(titleItem)}
                      className={`px-3 py-1 rounded-md text-xs font-semibold transition border ${
                        markedForRemove
                          ? "bg-rose-50 text-rose-700 border-rose-300 line-through"
                          : "bg-emerald-600 hover:bg-emerald-700 text-white border-emerald-700"
                      }`}
                    >
                      {markedForRemove ? `✕ ${titleItem}` : `✓ ${titleItem}`}
                    </button>
                  );
                })}
              </div>

              <input
                id="pref-target-titles"
                type="text"
                value={targetTitlesText ?? ""}
                onChange={(e) => setTargetTitlesText(e.target.value)}
                placeholder="Comma-separated titles (leave empty to match all titles)"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-[#14261E] mt-1"
              />

              {/* Suggested Titles From Master Profile */}
              {suggestedTitlesFromProfile.length > 0 && (
                <div className="pt-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-[#0F766E] block mb-1.5">
                    Suggested Titles From Your Master Profile:
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {suggestedTitlesFromProfile.map((sug) => (
                      <button
                        key={sug}
                        type="button"
                        onClick={() => addSuggestedTitle(sug)}
                        className="px-2.5 py-1 rounded-md bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 text-[11px] font-semibold transition"
                      >
                        + {sug}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <div>
                <label className="block font-bold text-slate-700 mb-1.5">Target Country &amp; Currency</label>
                <select
                  value={prefCountrySelect}
                  onChange={(e) => {
                    const next = e.target.value === "GB" ? "GB" : "US";
                    setPrefCountrySelect(next);
                    setDashCountryFilter(next === "GB" ? "GB" : "ALL");
                    try {
                      localStorage.setItem("careerai_country", next);
                      const raw = localStorage.getItem("careerai_full_prefs_v1");
                      const parsed = raw ? JSON.parse(raw) : {};
                      localStorage.setItem("careerai_full_prefs_v1", JSON.stringify({ ...parsed, country: next }));
                    } catch {}
                    if (next === "GB") setZone("ALL");
                    setSelectedStates([]);
                    setPreferredStates([]);
                  }}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-[#14261E] font-semibold"
                >
                  <option value="US">United States (US · USD $)</option>
                  <option value="GB">United Kingdom (GB · GBP £)</option>
                </select>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1.5">Default Region / Zone</label>
                <select
                  value={zone}
                  onChange={(e) => setZone(e.target.value as "ALL" | "VA_DMV" | "REMOTE")}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-[#14261E]"
                >
                  <option value="ALL">All Zones</option>
                  <option value="VA_DMV">Local / Target Area</option>
                  <option value="REMOTE">{dashCountryFilter === "GB" ? "UK Remote" : dashCountryFilter === "US" ? "US Remote" : "Remote"}</option>
                </select>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1.5">Max Distance From Home Base</label>
                <select
                  value={maxMiles}
                  onChange={(e) => setMaxMiles(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-[#14261E]"
                >
                  <option value={0}>All Distances</option>
                  <option value={25}>Up to 25 miles</option>
                  <option value={50}>Up to 50 miles</option>
                  <option value={100}>Up to 100 miles</option>
                  <option value={200}>Up to 200 miles</option>
                </select>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="block font-bold text-slate-700">Target Industries (Multi-Select)</label>
                  {selectedIndustries.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedIndustries([]);
                        setActiveIndustry("ALL");
                        try {
                          localStorage.setItem("careerai_industries", JSON.stringify([]));
                          localStorage.setItem("careerai_industry", "ALL");
                        } catch {}
                      }}
                      className="text-[11px] font-bold text-[#0F766E] hover:underline"
                    >
                      Clear ({selectedIndustries.length})
                    </button>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setSidebarIndustryOpen((prev) => !prev)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-left text-xs font-medium text-[#14261E] flex items-center justify-between hover:border-[#0F766E] transition"
                >
                  <span className="truncate">
                    {selectedIndustries.length === 0
                      ? "All Industries"
                      : selectedIndustries
                          .map((id) => INDUSTRY_OPTIONS.find((o) => o.id === id)?.shortLabel || id)
                          .join(", ")}
                  </span>
                  <span className="text-[10px] text-slate-500 ml-2">{sidebarIndustryOpen ? "▲" : "▼"}</span>
                </button>
                {sidebarIndustryOpen && (
                  <div className="mt-1.5 max-h-56 overflow-y-auto rounded-lg border border-slate-300 bg-white p-1.5 space-y-1 shadow-md">
                    {INDUSTRY_OPTIONS.filter((o) => o.id !== "ALL").map((opt) => {
                      const typedId = opt.id as Exclude<IndustryId, "ALL">;
                      const checked = selectedIndustries.includes(typedId);
                      return (
                        <label
                          key={opt.id}
                          className="flex items-center gap-2 rounded px-2 py-1.5 hover:bg-[#FAF8F5] cursor-pointer text-xs text-slate-800"
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => {
                              setSelectedIndustries((prev) => {
                                const next = prev.includes(typedId)
                                  ? prev.filter((x) => x !== typedId)
                                  : [...prev, typedId];
                                setActiveIndustry(next.length === 1 ? next[0] : "ALL");
                                try {
                                  localStorage.setItem("careerai_industries", JSON.stringify(next));
                                  localStorage.setItem("careerai_industry", next.length === 1 ? next[0] : "ALL");
                                } catch {}
                                return next;
                              });
                            }}
                            className="rounded border-slate-400 text-[#0F766E]"
                          />
                          <span className="truncate">{opt.shortLabel}</span>
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>

                            <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label className="block font-bold text-slate-700">Preferred States (Default Queue Filter)</label>
                  {preferredStates.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setPreferredStates([]);
                        setSelectedStates([]);
                      }}
                      className="text-[11px] font-semibold text-slate-500 hover:text-slate-800"
                    >
                      Clear States
                    </button>
                  )}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {["VA", "MD", "DC", "CA", "NY", "TX", "WA", "MA", "IL", "NJ", "NC", "FL"].map((st) => {
                    const active = preferredStates.includes(st);
                    return (
                      <button
                        key={st}
                        type="button"
                        onClick={() => {
                          setPreferredStates((prev) => {
                            const next = prev.includes(st) ? prev.filter((x) => x !== st) : [...prev, st];
                            setSelectedStates(next);
                            return next;
                          });
                        }}
                        className={`rounded-md border px-2.5 py-1 text-xs font-semibold transition ${
                          active
                            ? "border-[#0F766E] bg-[#0F766E] text-white"
                            : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
                        }`}
                      >
                        {st}
                      </button>
                    );
                  })}
                </div>
              </div>

<div>
                <label className="block font-bold text-slate-700 mb-1.5">Minimum Base Salary Floor</label>
                <select
                  value={minSalaryFloor}
                  onChange={(e) => setMinSalaryFloor(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-[#14261E]"
                >
                  {(() => { const sym = dashCountryFilter === "GB" ? "£" : "$"; return (<><option value={0}>Any Listed / Unlisted Salary</option><option value={80000}>{sym}80,000+ / yr</option><option value={100000}>{sym}100,000+ / yr</option><option value={110000}>{sym}110,000+ / yr</option><option value={130000}>{sym}130,000+ / yr</option><option value={150000}>{sym}150,000+ / yr</option></>); })()}
                </select>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1.5">Default Work Status Filter</label>
                <select
                  value={workStatus}
                  onChange={(e) => setWorkStatus(e.target.value as "ALL" | WorkStatusKey)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-[#14261E]"
                >
                  <option value="ALL">{dashCountryFilter === "GB" ? "All UK Work Statuses" : "All Work Statuses"}</option>
                  {dashCountryFilter !== "GB" && <option value="SPONSORSHIP_FRIENDLY">Sponsorship Friendly</option>}
                  <option value="GC_OR_CITIZEN_REQ">{dashCountryFilter === "GB" ? "UK Right to Work / Citizenship" : dashCountryFilter === "US" ? "GC / Citizen Required" : "Work Auth Restricted"}</option>
                  <option value="NOT_SPECIFIED">Not Specified</option>
                </select>
              </div>
            </div>

            <div className="space-y-3 pt-3 border-t border-slate-200 text-xs">
              <div>
                <div className="font-bold text-slate-800 mb-1.5">Title Contains Keywords (Match Any Role Containing These Words)</div>
                <div className="flex flex-wrap gap-2">
                  {["analyst", "data", "analytics", "bi", "sql", "project manager", "program manager"].map((kw) => {
                    const current = targetTitlesText.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
                    const active = current.includes(kw);
                    return (
                      <button
                        key={kw}
                        type="button"
                        onClick={() => {
                          const list = targetTitlesText.split(",").map((s) => s.trim()).filter(Boolean);
                          const next = active
                            ? list.filter((item) => item.toLowerCase() !== kw)
                            : [...list, kw];
                          setTargetTitlesText(next.join(", "));
                        }}
                        className={
                          active
                            ? "px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-semibold"
                            : "px-3 py-1.5 rounded-lg border border-slate-300 bg-[#FAF8F5] text-slate-700 font-semibold hover:bg-[#FAF8F5]"
                        }
                      >
                        {active ? "✓ " : "+ "}
                        {kw}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <button
                  type="button"
                  onClick={() => setHideGreenCard((prev) => !prev)}
                  className={
                    hideGreenCard
                      ? "text-left rounded-xl bg-[#0F766E] px-3 py-2 sm:px-3.5 sm:py-2.5 font-bold text-white"
                      : "text-left rounded-xl border border-slate-200 bg-[#FAF8F5] px-3.5 py-2.5 font-semibold text-slate-700 hover:bg-[#FAF8F5]"
                  }
                >
                  {dashCountryFilter === "GB" ? (hideGreenCard ? "✓ Hiding UK Right-to-Work / Citizenship Roles" : "Hide UK Right-to-Work / Citizenship Roles") : dashCountryFilter === "US" ? (hideGreenCard ? "✓ Hiding Green Card / Citizen Only Roles" : "Hide Green Card / Citizen Only Roles") : (hideGreenCard ? "✓ Hiding Work-Auth Restricted Roles" : "Hide Work-Auth Restricted Roles")}
                </button>
                <button
                  type="button"
                  onClick={() => setHideMandatoryMasters((prev) => !prev)}
                  className={
                    hideMandatoryMasters
                      ? "text-left rounded-xl bg-[#0F766E] px-3 py-2 sm:px-3.5 sm:py-2.5 font-bold text-white"
                      : "text-left rounded-xl border border-slate-200 bg-[#FAF8F5] px-3.5 py-2.5 font-semibold text-slate-700 hover:bg-[#FAF8F5]"
                  }
                >
                  {hideMandatoryMasters ? "✓ Hiding Mandatory Master's Degree Roles" : "Hide Mandatory Master's Degree Roles"}
                </button>
              </div>
            </div>

            <div className="flex items-center justify-between pt-3 border-t border-slate-200">
              <button
                type="button"
                onClick={() => {
                  if (validateAndSavePreferences()) setTopView("ROLE_COMMAND");
                }}
                className="px-4 py-2 rounded-lg bg-[#0F766E] text-white text-xs font-semibold hover:bg-[#115E59]"
              >
                Save &amp; Update Requisition Hub →
              </button>
            </div>
          </div>
        ) : topView === "PROFILE" ? (
          <div className="bg-white rounded-xl border border-slate-200 p-6 max-w-4xl space-y-5">
            <div className="border-b border-slate-200 pb-3">
              <h2 className="text-base font-extrabold text-[#14261E]">Master Profile, Resume Attachment &amp; LinkedIn / Indeed Sync</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Attach a resume (.PDF, .DOC, .DOCX, .TXT) or sync from a LinkedIn / Indeed profile link to build your master profile.
              </p>
            </div>

            <div className="bg-[#FAF8F5] border border-slate-200 rounded-xl p-4 space-y-2.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-bold text-[#14261E]">Attach Resume File (.PDF, .DOC, .DOCX, .TXT)</span>
                {attachedResume && (
                  <span className="px-2.5 py-0.5 rounded bg-emerald-100 text-emerald-800 font-semibold text-[11px]">
                    Attached: {attachedResume.fileName} ({attachedResume.fileSizeKb} KB • {attachedResume.uploadedDate})
                  </span>
                )}
              </div>
              <input
                type="file"
                accept=".pdf,.doc,.docx,.txt"
                onChange={handleResumeFileUpload}
                className="block w-full text-xs text-slate-700 file:mr-3 file:py-1.5 file:px-3.5 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-violet-600 file:text-white hover:file:bg-violet-700 cursor-pointer"
              />
            </div>

            <div className="bg-indigo-50/60 border border-indigo-200 rounded-xl p-4 space-y-3 text-xs">
              <div className="font-bold text-indigo-950">Create / Update Master Profile From LinkedIn or Indeed Link</div>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  value={socialProfileUrl ?? ""}
                  onChange={(e) => setSocialProfileUrl(e.target.value)}
                  placeholder="https://www.linkedin.com/in/your-profile or https://my.indeed.com/p/..."
                  className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-[#14261E]"
                />
                <button
                  type="button"
                  onClick={applyLinkedOrIndeedProfile}
                  className="px-4 py-2 rounded-lg bg-[#0F766E] hover:bg-[#115E59] text-white font-semibold shrink-0"
                >
                  Sync From Profile Link
                </button>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Optional: Paste Profile Headline, Summary, or Experience Text
                </label>
                <textarea
                  rows={3}
                  value={profileImportText ?? ""}
                  onChange={(e) => setProfileImportText(e.target.value)}
                  placeholder="Paste summary or experience text from LinkedIn or Indeed..."
                  className="w-full rounded-lg border border-slate-300 bg-white p-2.5 text-slate-800"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Full Name *</label>
                <input
                  type="text"
                  value={candidateName ?? ""}
                  onChange={(e) => setCandidateName(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-[#14261E]"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Location &amp; Contact</label>
                <input
                  type="text"
                  value={candidateContact ?? ""}
                  onChange={(e) => setCandidateContact(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-[#14261E]"
                />
              </div>
            </div>

            <div className="text-xs">
              <label className="block font-bold text-slate-700 mb-1">Headline</label>
              <input
                type="text"
                value={candidateHeadline ?? ""}
                onChange={(e) => setCandidateHeadline(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-[#14261E]"
              />
            </div>

            <div className="text-xs">
              <label className="block font-bold text-slate-700 mb-1">Core Skills &amp; Stack (Comma-Separated) *</label>
              <input
                type="text"
                value={profileSkillsText ?? ""}
                onChange={(e) => setProfileSkillsText(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-[#14261E]"
              />
            </div>

            <div className="flex items-center justify-between pt-3 border-t border-slate-200">
              <button
                type="button"
                onClick={() => {
                  if (validateAndSaveProfile()) setTopView("ROLE_COMMAND");
                }}
                className="px-4 py-2 rounded-lg bg-violet-600 text-white text-xs font-semibold hover:bg-violet-700"
              >
                Validate &amp; Save Master Profile →
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-2 sm:space-y-3">
            <div data-frozen-industries-bar="true" className="lg:sticky lg:top-[132px] lg:z-30 rounded-xl border border-slate-700/90 bg-[#14261E]/95 backdrop-blur-md shadow-md px-2.5 sm:px-4 py-2 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2.5 relative">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-400">Industries:</span>
                <button
                  type="button"
                  onClick={() => setSidebarIndustryOpen((prev) => !prev)}
                  className="rounded-lg border border-slate-700 bg-[#14261E] px-3 py-1.5 text-xs font-semibold text-white flex items-center gap-2 hover:border-indigo-400 transition"
                >
                  <span>
                    {selectedIndustries.length === 0
                      ? "All Industries (8 Sectors)"
                      : selectedIndustries
                          .map((id) => INDUSTRY_OPTIONS.find((o) => o.id === id)?.shortLabel || id)
                          .join(", ")}
                  </span>
                  <span className="text-[10px] text-slate-400">{sidebarIndustryOpen ? "▲" : "▼"}</span>
                </button>
                {selectedIndustries.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedIndustries([]);
                      setActiveIndustry("ALL");
                      try {
                        localStorage.setItem("careerai_industries", JSON.stringify([]));
                        localStorage.setItem("careerai_industry", "ALL");
                      } catch {}
                    }}
                    className="rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-[11px] font-semibold text-slate-200 hover:bg-slate-700"
                  >
                    Clear ({selectedIndustries.length})
                  </button>
                )}
                {sidebarIndustryOpen && (
                  <div className="absolute left-0 top-full z-30 mt-1.5 w-72 max-w-[calc(100vw-2rem)] max-h-64 overflow-y-auto rounded-xl border border-slate-700 bg-[#14261E] p-2 space-y-1 shadow-2xl">
                    {INDUSTRY_OPTIONS.filter((o) => o.id !== "ALL").map((opt) => {
                      const typedId = opt.id as Exclude<IndustryId, "ALL">;
                      const checked = selectedIndustries.includes(typedId);
                      return (
                        <label
                          key={opt.id}
                          className="flex items-center gap-2 rounded-lg px-2.5 py-1.5 hover:bg-[#14261E] cursor-pointer text-xs text-slate-200"
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => {
                              setSelectedIndustries((prev) => {
                                const next = prev.includes(typedId)
                                  ? prev.filter((x) => x !== typedId)
                                  : [...prev, typedId];
                                setActiveIndustry(next.length === 1 ? next[0] : "ALL");
                                try {
                                  localStorage.setItem("careerai_industries", JSON.stringify(next));
                                  localStorage.setItem("careerai_industry", next.length === 1 ? next[0] : "ALL");
                                } catch {}
                                return next;
                              });
                            }}
                            className="rounded border-slate-600 text-[#0F766E]"
                          />
                          <span className="truncate">{opt.shortLabel}</span>
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 w-full sm:w-auto text-xs text-slate-400">
                <button
                  type="button"
                  onClick={() => {
                    const nextAll = !bypassTitleGate;
                    setBypassTitleGate(nextAll);
                    setScopeToTargetTitles(!nextAll);
                  }}
                  className={`whitespace-nowrap rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold transition ${bypassTitleGate ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-200" : "border-slate-700 bg-slate-800 text-slate-300"}`}
                  title="Toggle between all industry roles and strict resume title matching"
                >
                  {bypassTitleScope ? "Scope: All Industry Roles" : "Scope: Title-Matched"}
                </button>
                <span className="hidden sm:inline">Showing <strong className="text-white">{filtered.length}</strong> roles</span>
                <button
                  type="button"
                  onClick={() => runLiveSync(false)}
                  disabled={syncingLive}
                  className="whitespace-nowrap rounded-lg border border-[#0F766E]/40 bg-[#0F766E]/20 px-3 py-1.5 text-xs font-semibold text-indigo-200 hover:bg-[#0F766E]/30 disabled:opacity-50"
                >
                  {syncingLive ? "Syncing..." : "Sync Jobs"}
                </button>
              </div>
            </div>
          <SplitPaneCommandView
            items={filtered}
            totalFilteredCount={filtered.length}
            visibleLimit={visibleLimit}
            onLoadMore={() => setVisibleLimit((prev) => prev + 50)}
            selectedId={selectedId}
            onSelectJob={({ job, fit }) => {
              setSelectedId(job.id);
              recordHistory(job, "VIEWED", fit.workStatusText);
              recordJobView(job);
            }}
            activeItem={activeItem}
            appliedMap={appliedMap}
            onToggleApplied={(job, statusText) => toggleApplied(job, statusText)}
            onRecordApplyClick={(job, statusText) => recordHistory(job, "APPLIED", statusText)}
            onOpenResumeModal={() => setResumeModalOpen(true)}
            resolveWorkMode={resolveCleanWorkMode}
            resolveJobType={resolveCleanJobType}
            formatReqBadge={formatReqBadge}
            formatAddedTime={formatAddedEasternTime}
            viewCountsById={viewCountsById}
            hydratingJobId={hydratingJobId}
            unavailableJobIds={unavailableJobIds}
            onMarkJobClosed={handleMarkJobClosed}
            onResetFilters={resetAll}
            zone={zone}
            setZone={setZone}
            workMode={workMode}
            setWorkMode={setWorkMode}
            jobTypeFilter={jobTypeFilter}
            setJobTypeFilter={setJobTypeFilter}
            minScore={minScore}
            setMinScore={setMinScore}
            workStatus={workStatus}
            setWorkStatus={setWorkStatus}
            fortune500Only={fortune500Only}
            setFortune500Only={setFortune500Only}
            freshnessFilter={freshnessFilter}
            setFreshnessFilter={setFreshnessFilter}
            hideGreenCard={hideGreenCard}
            setHideGreenCard={setHideGreenCard}
            hideMandatoryMasters={hideMandatoryMasters}
            setHideMandatoryMasters={setHideMandatoryMasters}
            hideApplied={hideApplied}
            setHideApplied={setHideApplied}
            showExpiredJobs={showExpiredJobs}
            countryFilter={dashCountryFilter}
            setCountryFilter={setDashCountryFilter}
            setShowExpiredJobs={setShowExpiredJobs}
            bypassTitleScope={bypassTitleScope}
            onToggleTitleScope={() => setScopeToTargetTitles((prev) => !prev)}
          />
          </div>
        )}
      </main>

    </div>
  );
}
