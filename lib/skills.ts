import { SkillEvidence, WorkExperience, Confidence } from "./types";

export interface RawSkillMention {
  skillName: string;
  sourceRoleId?: string;
  sourceRoleTitle?: string;
  contextText?: string;
  years?: number | null;
}

export interface ExplicitSkillStatement {
  skillName: string;
  statement?: string;
  sourceText?: string;
  years?: number | null;
}

export function escapeRegExp(s: string): string {
  return String(s || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function normalizeSkill(skill: any): string {
  if (!skill) return "";
  if (typeof skill === "object") {
    const candidate = skill.name || skill.skill || skill.skillName || skill.title || "";
    return String(candidate).trim().toLowerCase();
  }
  return String(skill).trim().toLowerCase();
}

export const normalize = normalizeSkill;

export function skillMentionedIn(skill: string, texts: any[]): boolean {
  const normSkill = normalizeSkill(skill);
  if (!normSkill) return false;

  const flattenedText = texts
    .flatMap((t) => (Array.isArray(t) ? t : [t]))
    .map((t) => (typeof t === "string" ? t : String(t || "")))
    .join(" ")
    .toLowerCase();

  if (!flattenedText.trim()) return false;

  try {
    const escaped = escapeRegExp(normSkill);
    const regex = new RegExp(`(?<![a-z0-9_#+])${escaped}(?![a-z0-9_#+])`, "i");
    return regex.test(flattenedText);
  } catch {
    return flattenedText.includes(normSkill);
  }
}

function parseMonthIndex(dateStr?: string | null): number | null {
  if (!dateStr) return null;
  const trimmed = String(dateStr).trim().toLowerCase();
  if (!trimmed || trimmed === "present" || trimmed === "current") return null;

  const ymMatch = trimmed.match(/^(\d{4})[-/](\d{1,2})(?:[-/]\d{1,2})?$/);
  if (ymMatch) {
    const year = Number(ymMatch[1]);
    const month = Math.min(12, Math.max(1, Number(ymMatch[2])));
    return year * 12 + (month - 1);
  }

  const yOnly = trimmed.match(/^(\d{4})$/);
  if (yOnly) {
    return Number(yOnly[1]) * 12;
  }

  const parsed = Date.parse(dateStr);
  if (!Number.isNaN(parsed)) {
    const d = new Date(parsed);
    return d.getUTCFullYear() * 12 + d.getUTCMonth();
  }
  return null;
}

function computeRolesTotalMonths(roles: WorkExperience[], now = new Date()): number | null {
  if (!Array.isArray(roles) || roles.length === 0) return null;
  const nowMonths = now.getUTCFullYear() * 12 + now.getUTCMonth();

  const intervals: Array<[number, number]> = [];
  for (const r of roles) {
    const startIdx = parseMonthIndex(r.period?.startDate);
    if (startIdx === null) continue;
    let endIdx = parseMonthIndex(r.period?.endDate);
    if (endIdx === null) {
      endIdx = r.period?.isCurrent ? nowMonths : startIdx;
    }
    if (endIdx < startIdx) continue;
    intervals.push([startIdx, Math.max(startIdx, endIdx)]);
  }

  if (intervals.length === 0) return null;
  intervals.sort((a, b) => a[0] - b[0] || a[1] - b[1]);

  const merged: Array<[number, number]> = [intervals[0]];
  for (let i = 1; i < intervals.length; i++) {
    const [s, e] = intervals[i];
    const prev = merged[merged.length - 1];
    if (s <= prev[1]) {
      prev[1] = Math.max(prev[1], e);
    } else {
      merged.push([s, e]);
    }
  }

  return merged.reduce((sum, [s, e]) => sum + Math.max(0, e - s), 0);
}

function extractExplicitYears(stmt: ExplicitSkillStatement): number | null {
  if (typeof stmt.years === "number" && !Number.isNaN(stmt.years)) {
    return stmt.years;
  }
  const text = stmt.sourceText || stmt.statement || "";
  const match = text.match(/(\d+(?:\.\d+)?)\s*\+?\s*(?:years?|yrs?)\b/i);
  if (match) {
    const parsed = parseFloat(match[1]);
    return Number.isNaN(parsed) ? null : parsed;
  }
  return null;
}

function calculateConfidence(roleCount: number, hasExplicitStatement: boolean): SkillEvidence["confidence"] {
  if (roleCount >= 2) return "High";
  if (roleCount === 1 || hasExplicitStatement) return "Medium";
  return "Experience not established";
}

export function buildSkillEvidence(
  rawMentions: RawSkillMention[],
  secondArg?: WorkExperience[] | ExplicitSkillStatement[],
  thirdArg?: ExplicitSkillStatement[] | WorkExperience[]
): SkillEvidence[] {
  let workExperience: WorkExperience[] = [];
  let explicitStatements: ExplicitSkillStatement[] = [];

  if (Array.isArray(secondArg) && secondArg.length > 0 && "jobTitle" in secondArg[0]) {
    workExperience = secondArg as WorkExperience[];
    explicitStatements = Array.isArray(thirdArg) ? (thirdArg as ExplicitSkillStatement[]) : [];
  } else if (Array.isArray(thirdArg) && thirdArg.length > 0 && "jobTitle" in thirdArg[0]) {
    workExperience = thirdArg as WorkExperience[];
    explicitStatements = Array.isArray(secondArg) ? (secondArg as ExplicitSkillStatement[]) : [];
  } else {
    workExperience = Array.isArray(secondArg) ? (secondArg as WorkExperience[]) : [];
    explicitStatements = Array.isArray(thirdArg) ? (thirdArg as ExplicitSkillStatement[]) : [];
  }

  const roleById = new Map<string, WorkExperience>();
  for (const exp of workExperience) {
    if (exp.id) roleById.set(exp.id, exp);
  }

  const evidenceMap = new Map<
    string,
    {
      displayName: string;
      sourceRoleIds: Set<string>;
      evidence: Set<string>;
      hasExplicitStatement: boolean;
      explicitYears: number | null;
    }
  >();

  for (const raw of rawMentions) {
    const cleanName = normalizeSkill(raw.skillName);
    if (!cleanName) continue;

    const displayName =
      typeof raw.skillName === "string" && raw.skillName.trim().length > 0
        ? raw.skillName.trim()
        : cleanName;

    const supportingRoleIds: string[] = [];

    for (const exp of workExperience) {
      const resp = Array.isArray(exp.responsibilities) ? exp.responsibilities : [exp.responsibilities];
      const ach = Array.isArray(exp.achievements) ? exp.achievements : [exp.achievements];
      const tech = Array.isArray(exp.technologies) ? exp.technologies : [exp.technologies];

      if (skillMentionedIn(cleanName, [...resp, ...ach, ...tech, exp.jobTitle])) {
        if (exp.id) supportingRoleIds.push(exp.id);
      }
    }

    if (raw.sourceRoleId && !supportingRoleIds.includes(raw.sourceRoleId)) {
      supportingRoleIds.push(raw.sourceRoleId);
    }

    let entry = evidenceMap.get(cleanName);
    if (!entry) {
      entry = {
        displayName,
        sourceRoleIds: new Set<string>(),
        evidence: new Set<string>(),
        hasExplicitStatement: false,
        explicitYears: typeof raw.years === "number" ? raw.years : null,
      };
      evidenceMap.set(cleanName, entry);
    }

    supportingRoleIds.forEach((id) => entry!.sourceRoleIds.add(id));
    if (raw.contextText) {
      entry.evidence.add(raw.contextText);
    }
    if (typeof raw.years === "number" && !Number.isNaN(raw.years)) {
      entry.explicitYears = raw.years;
    }
  }

  for (const stmt of explicitStatements) {
    const cleanName = normalizeSkill(stmt.skillName);
    if (!cleanName) continue;

    const stmtText = stmt.sourceText || stmt.statement || "";
    const parsedYears = extractExplicitYears(stmt);

    let entry = evidenceMap.get(cleanName);
    if (!entry) {
      entry = {
        displayName: stmt.skillName.trim() || cleanName,
        sourceRoleIds: new Set<string>(),
        evidence: new Set<string>(),
        hasExplicitStatement: true,
        explicitYears: parsedYears,
      };
      evidenceMap.set(cleanName, entry);
    } else {
      entry.hasExplicitStatement = true;
      if (parsedYears !== null) {
        entry.explicitYears = parsedYears;
      }
    }

    if (stmtText) {
      entry.evidence.add(stmtText);
    }
  }

  const result: SkillEvidence[] = [];
  for (const [, val] of evidenceMap.entries()) {
    const roleIds = Array.from(val.sourceRoleIds);
    const matchedRoles = roleIds
      .map((id) => roleById.get(id))
      .filter((r): r is WorkExperience => Boolean(r));

    for (const r of matchedRoles) {
      const label = [r.jobTitle, r.employer].filter(Boolean).join(" at ");
      if (label) val.evidence.add(label);
    }

    const totalMonths = computeRolesTotalMonths(matchedRoles);
    const derivedYears =
      val.explicitYears !== null
        ? val.explicitYears
        : totalMonths !== null
        ? Math.round(totalMonths / 12)
        : null;

    result.push({
      skillName: val.displayName,
      yearsOfExperience: derivedYears,
      monthsOfExperience: totalMonths,
      confidence: calculateConfidence(roleIds.length, val.hasExplicitStatement),
      evidence: Array.from(val.evidence),
      sourceRoleIds: roleIds,
    });
  }

  return result;
}
