import { expandTargetTitles, normalizeWorkStatusValue, FULL_PREFS_STORAGE_KEY, type ExtendedFilterPrefs } from "./titleExpansion";
import { deduplicateJobRows, type DeduplicableJob } from "./jobDeduplication";

export const MASTER_PROFILE_STORAGE_KEY = "careerai_master_profile_v27";
export const LEGACY_PREFS_STORAGE_KEY = "careerai_prefs_v32";

export interface MasterProfileState {
  candidateName?: string;
  candidateHeadline?: string;
  profileSkillsText?: string;
  executiveSummary?: string;
}

export function readStoredMasterProfile(): MasterProfileState | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(MASTER_PROFILE_STORAGE_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as MasterProfileState;
  } catch {
    return null;
  }
}

export function inferProfileRoles(profile?: MasterProfileState | null): string[] {
  if (!profile) return [];
  const text = `${profile.candidateHeadline || ""} ${profile.profileSkillsText || ""} ${profile.executiveSummary || ""}`.toLowerCase();
  const roles: string[] = [];
  if (/\b(analyst|analytics|business intelligence|\bbi\b(?!\s*-?\s*lingual\b)|sql|snowflake|reporting|insights)\b/.test(text)) {
    roles.push("Data Analyst", "Business Intelligence Analyst");
  }
  if (/\b(project manager|program manager|scrum|agile|\bpmo\b)\b/.test(text)) {
    roles.push("Project Manager", "Program Manager");
  }
  if (/\b(product manager|product owner)\b/.test(text)) {
    roles.push("Product Manager");
  }
  if (/\b(data engineer|etl|pipeline|warehouse)\b/.test(text)) {
    roles.push("Data Engineer");
  }
  return Array.from(new Set(roles));
}

export function readStoredPreferences(): Partial<ExtendedFilterPrefs> | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(FULL_PREFS_STORAGE_KEY);
    if (raw) return JSON.parse(raw) as Partial<ExtendedFilterPrefs>;
    const legacy = window.localStorage.getItem(LEGACY_PREFS_STORAGE_KEY);
    if (legacy) return JSON.parse(legacy) as Partial<ExtendedFilterPrefs>;
    return null;
  } catch {
    return null;
  }
}

export function writeStoredPreferences(payload: Partial<ExtendedFilterPrefs>): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(FULL_PREFS_STORAGE_KEY, JSON.stringify(payload));
    window.localStorage.setItem(LEGACY_PREFS_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage quota errors
  }
}

export function resolveEffectiveTargetTitles(
  explicitTitles: string[],
  profile?: MasterProfileState | null,
  prefs?: Partial<ExtendedFilterPrefs> | null,
  useAiExpansion = true
): string[] {
  const base =
    explicitTitles.length > 0
      ? explicitTitles
      : Array.isArray(prefs?.target_titles) && prefs.target_titles.length > 0
      ? prefs.target_titles
      : inferProfileRoles(profile ?? readStoredMasterProfile());

  if (base.length === 0) return [];
  const expanded = useAiExpansion ? expandTargetTitles(base) : base;
  const extraKeywords = Array.isArray(prefs?.title_contains_keywords) ? prefs.title_contains_keywords : [];
  return Array.from(new Set([...base, ...expanded, ...extraKeywords].map((s) => String(s).trim()).filter(Boolean)));
}

export function isJobMatchingRoleScope(
  title: string | null | undefined,
  activeTitles: string[],
  searchQuery = ""
): boolean {
  const q = searchQuery.trim().toLowerCase();
  const t = String(title || "").toLowerCase();
  if (q && t.includes(q)) return true;
  if (activeTitles.length === 0) return true;

  const joined = activeTitles.join(" ").toLowerCase();
  if (/\banalyst\b|\banalytics\b|\bbi\b(?!\s*-?\s*lingual\b)/.test(joined) && /\b(analyst|analytics|business intelligence|\bbi\b(?!\s*-?\s*lingual\b)|data scientist|data engineer|reporting|insight|insights|\bmi\b|data governance|data quality|data modeler)\b/.test(t)) {
    return true;
  }
  if (/\bproject manager\b|\bprogram manager\b/.test(joined) && /\b(project manager|program manager|scrum master|agile|\bpmo\b)\b/.test(t)) {
    return true;
  }
  if (/\bproduct manager\b/.test(joined) && /\b(product manager|product owner)\b/.test(t)) {
    return true;
  }

  return activeTitles.some((target) => {
    const clean = target.trim().toLowerCase();
    return clean.length > 0 && t.includes(clean);
  });
}

export function normalizeAndDeduplicateCatalog<T extends DeduplicableJob>(rows: T[]): T[] {
  return deduplicateJobRows(rows);
}

export { normalizeWorkStatusValue };


const UK_LOC_RX = /\b(united\s+kingdom|\buk\b|u\.k\.|great\s+britain|london|england|scotland|wales|northern\s+ireland|manchester|birmingham|bristol|edinburgh|glasgow|leeds|oxford|reading|guildford|slough|milton\s+keynes|belfast|cardiff|uk\s+remote|remote\s*-\s*uk)\b/i;
const NON_US_GB_RX = /\b(luxembourg|\buae\b|dubai|abu\s+dhabi|belgrade|serbia|escazu|costa\s+rica|\bcri\b|americas|worldwide|remote,\s*global|global\s*remote|\bemea\b|\bapac\b|europe|poland|warsaw|romania|bucharest|spain|madrid|barcelona|france|paris|netherlands|amsterdam|ireland|dublin|switzerland|zurich|sweden|stockholm|singapore|australia|sydney|melbourne|japan|tokyo|brazil|s[aã]o\s+paulo|campinas|mexico|latin\s+america|latam|india|bengaluru|bangalore|hyderabad|mumbai|pune|delhi|gurgaon|noida|chennai|canada|toronto|vancouver|montreal|ottawa|germany|berlin|munich|estonia|tallinn|taiwan|hsinchu|korea|seoul|hong\s+kong|malaysia|kuala\s+lumpur|penang|turkey|istanbul|pakistan|islamabad|philippines|manila|indonesia|jakarta|china|beijing|shanghai|argentina|buenos\s+aires|italy|milan|south\s+africa|bulgaria|sofia|cyprus|limassol|johannesburg|colombia|medell[ií]n)\b|(?:^|[\s,;])(br|ee|de|fr|nl|jp|sg|in|ca|au|ch|se|ae|cr|cri|ar|co|bg|cy|za)(?:$|[\s,;])|€/i;

export function resolveCatalogCountry(
  location?: string | null,
  explicitCountryCode?: string | null,
  zone?: string | null
): "US" | "GB" | "GL" {
  const loc = String(location || "").trim();
  const locLower = loc.toLowerCase();
  const rawCc = String(explicitCountryCode || "").trim().toUpperCase();

  if (UK_LOC_RX.test(locLower) || rawCc === "GB" || rawCc === "UK") {
    return "GB";
  }
  const usGeoRx = /\b(united\s+states|usa|u\.s\.|remote\s*-\s*us|remote\s*\(\s*us\s*\)|us\s*-\s*remote|remote,\s*us|new\s+york|nyc|los\s+angeles|san\s+francisco|chicago|seattle|austin|boston|denver|atlanta|dallas|houston|miami|washington,\s*dc|virginia|california|texas|florida|illinois|massachusetts|washington|colorado|georgia|north\s+carolina|new\s+jersey|maryland|pennsylvania|arizona|la\s+costa|woodbury)\b/i;
  const usStateAbbrRx = /[,;]\s*(AL|AK|AZ|AR|CA|CO|CT|DE|FL|GA|HI|ID|IL|IN|IA|KS|KY|LA|ME|MD|MA|MI|MN|MS|MO|MT|NE|NV|NH|NJ|NM|NY|NC|ND|OH|OK|OR|PA|RI|SC|SD|TN|TX|UT|VT|VA|WA|WV|WI|WY|DC)(?:\b|$)/;
  const streetOrZipRx = /\b(ave|avenue|blvd|boulevard|st|street|rd|road|dr|drive|suite|ste)\b/i;
  if (usStateAbbrRx.test(loc) || usGeoRx.test(locLower)) {
    return "US";
  }
  const foreignCityRx = /\b(s[aã]o\s+paulo|rio\s+de\s+janeiro|brazil|brasil|medell[ií]n|antioquia|bogot[aá]|colombia|buenos\s+aires|argentina|santiago|chile|mexico\s+city|cdmx|guadalajara|monterrey|toronto|montreal|ottawa|calgary|canada|dublin|ireland|bengaluru|bangalore|hyderabad|pune|mumbai|chennai|gurgaon|gurugram|noida|new\s+delhi|singapore|tokyo|sydney|melbourne|berlin|munich|paris|amsterdam|zurich|madrid|barcelona|lisbon|warsaw|krakow|stockholm|tel\s+aviv)\b/i;
  const foreignLowerIsoRx = /,\s*(?:br|co|mx|ar|cl|pe|ec|uy|pt|es|de|fr|nl|be|ch|at|se|no|dk|fi|pl|cz|ie|it|in|sg|jp|kr|cn|tw|au|nz|il|ae|za|ph|id|vn|th|my|ro|hu|bg|hr|ua|ca)\s*$/;
  if (NON_US_GB_RX.test(locLower) || foreignCityRx.test(locLower) || foreignLowerIsoRx.test(loc) || rawCc === "GL" || rawCc === "INTL") {
    return "GL";
  }
  if (rawCc === "US" || String(zone || "").toUpperCase() === "VA_DMV" || /^remote$/i.test(loc) || streetOrZipRx.test(locLower)) {
    return "US";
  }
  return loc ? "GL" : "US";
}
