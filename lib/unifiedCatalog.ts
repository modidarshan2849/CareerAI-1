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
  if (/\b(analyst|analytics|business intelligence|\bbi\b|sql|snowflake|reporting|insights)\b/.test(text)) {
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
  if (/\banalyst\b|\banalytics\b|\bbi\b/.test(joined) && /\b(analyst|analytics|business intelligence|\bbi\b|data scientist|data engineer|reporting|insight|insights|\bmi\b|data governance|data quality|data modeler)\b/.test(t)) {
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
