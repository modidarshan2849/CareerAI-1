export interface StoredResumeRole {
  title: string;
  org: string;
  period: string;
  bullets: string[];
}

export interface StoredUserProfile {
  candidateName: string;
  candidateHeadline: string;
  candidateContact: string;
  executiveSummary: string;
  profileSkillsText: string;
  skills: string[];
  roles: StoredResumeRole[];
  educationAndCerts: string[];
  awardsAndImpact: string[];
  activeResumeFilename?: string | null;
  updatedAt?: string;
}

const KV_PREFIX = "user_profile:v1:";

export async function getUserProfileKv(): Promise<any | null> {
  try {
    const { getCloudflareContext } = await import("@opennextjs/cloudflare");
    try {
      const asyncCtx = await getCloudflareContext({ async: true });
      const kvAsync = (asyncCtx?.env as any)?.JOBS_FAILOVER_KV;
      if (kvAsync && typeof kvAsync.get === "function") return kvAsync;
    } catch {}
    const kvSync = (getCloudflareContext({ async: false })?.env as any)?.JOBS_FAILOVER_KV;
    if (kvSync && typeof kvSync.get === "function") return kvSync;
  } catch {}
  const fallback = (globalThis as any)?.__env?.JOBS_FAILOVER_KV;
  return fallback && typeof fallback.get === "function" ? fallback : null;
}

export async function readUserProfileFromKv(userId: string): Promise<StoredUserProfile | null> {
  if (!userId) return null;
  try {
    const kv = await getUserProfileKv();
    if (!kv) {
      console.error("[userProfileStore] JOBS_FAILOVER_KV binding unavailable on read");
      return null;
    }
    const raw = await kv.get(KV_PREFIX + userId);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? (parsed as StoredUserProfile) : null;
  } catch (err: any) {
    console.error("[userProfileStore] read failed:", err?.message || err);
    return null;
  }
}

export async function writeUserProfileToKv(userId: string, profile: StoredUserProfile): Promise<boolean> {
  if (!userId) return false;
  try {
    const kv = await getUserProfileKv();
    if (!kv) {
      console.error("[userProfileStore] JOBS_FAILOVER_KV binding unavailable on write");
      return false;
    }
    const payload: StoredUserProfile = {
      ...profile,
      updatedAt: new Date().toISOString(),
    };
    await kv.put(KV_PREFIX + userId, JSON.stringify(payload));
    return true;
  } catch (err: any) {
    console.error("[userProfileStore] write failed:", err?.message || err);
    return false;
  }
}

export function formatRolePeriod(start?: string | null, end?: string | null, isCurrent?: boolean | null): string {
  const fmt = (d?: string | null) => {
    const s = String(d || "").trim();
    if (!s) return "";
    const m = s.match(/^(\d{4})-(\d{2})/);
    if (m) {
      const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
      const mo = months[Math.max(0, Math.min(11, Number(m[2]) - 1))];
      return mo + " " + m[1];
    }
    return s;
  };
  const s = fmt(start);
  const e = isCurrent ? "Present" : fmt(end);
  if (s && e) return s + " - " + e;
  return s || e || "";
}

export function toCleanBullets(val: unknown): string[] {
  if (Array.isArray(val)) return val.map((v) => String(v || "").trim()).filter((s) => s.length > 2);
  if (typeof val === "string") {
    return val
      .split(/\r?\n|[•·]/)
      .map((s) => s.replace(/^[-*]\s*/, "").trim())
      .filter((s) => s.length > 3);
  }
  return [];
}

export function fallbackExtractFromResumeText(rawText: string): {
  roles: StoredResumeRole[];
  skills: string[];
  educationAndCerts: string[];
  awardsAndImpact: string[];
  candidateName: string;
  candidateContact: string;
  executiveSummary: string;
} {
  const isDivider = (l: string) => /^[\s=\-_*~]{4,}$/.test(l);
  const lines = String(rawText || "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !isDivider(l));

  const emailMatch = rawText.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);
  const phoneMatch = rawText.match(/(?:\+?1[-.\s]?)?\(?\d{3}\)?[-.\s]?\d{3}[-.\s]?\d{4}/);
  const firstCandidate = lines.find(
    (l) => l.length >= 3 && l.length <= 50 && !/@|http|linkedin|resume|curriculum|work authorization/i.test(l)
  ) || "";
  const candidateName = firstCandidate.replace(/[|•].*$/, "").trim();
  const candidateContact = [emailMatch?.[0], phoneMatch?.[0]].filter(Boolean).join(" • ");

  const sectionHeaderRx = /^(professional\s+summary|executive\s+summary|summary|core\s+competencies(?:\s*&\s*technical\s+skills)?|(?:technical\s+)?skills|awards(?:\s*&\s*key\s+achievements)?|key\s+achievements|professional\s+experience|work\s+experience|work\s+history|experience|education|certifications|references)\s*:?$/i;
  const dateLineRx = /((?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*\.?\s+\d{4}|\b(?:19|20)\d{2}\b)\s*(?:[-–—]|to)\s*(Present|Current|(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*\.?\s+\d{4}|\b(?:19|20)\d{2}\b)/i;

  const sections: Record<string, string[]> = {};
  let activeSection = "header";
  for (const line of lines) {
    if (sectionHeaderRx.test(line)) {
      const low = line.toLowerCase();
      if (low.includes("summary")) activeSection = "summary";
      else if (low.includes("competenc") || low.includes("skill")) activeSection = "skills";
      else if (low.includes("award") || low.includes("achievement")) activeSection = "awards";
      else if (low.includes("experience") || low.includes("history")) activeSection = "experience";
      else if (low.includes("education")) activeSection = "education";
      else if (low.includes("certif")) activeSection = "certifications";
      else activeSection = "other";
      if (!sections[activeSection]) sections[activeSection] = [];
      continue;
    }
    if (!sections[activeSection]) sections[activeSection] = [];
    sections[activeSection].push(line);
  }

  const executiveSummary = (sections.summary || []).join(" ").replace(/\s+/g, " ").trim();
  const awardsAndImpact = (sections.awards || [])
    .map((l) => l.replace(/^[-•*]\s*/, "").trim())
    .filter((l) => l.length >= 12)
    .slice(0, 8);

  const expLines = sections.experience || lines;
  const roles: StoredResumeRole[] = [];
  let current: StoredResumeRole | null = null;
  let pendingOrg = "";

  for (let i = 0; i < expLines.length; i++) {
    const line = expLines[i];
    if (sectionHeaderRx.test(line)) break;
    if (/^\[.*\]$/.test(line)) continue;
    const dm = line.match(dateLineRx);
    if (dm && line.length < 160 && !/^[-•*]/.test(line)) {
      if (current) roles.push(current);
      const period = dm[0].trim();
      const withoutDate = line.replace(dm[0], "").replace(/[|•–—-]+$/g, "").trim();
      const prevLine = i > 0 ? expLines[i - 1] : "";
      const title = withoutDate || (prevLine.length < 80 ? prevLine : "Role");
      const org =
        pendingOrg ||
        (withoutDate && prevLine.length < 100 && !dateLineRx.test(prevLine) && !/^[-•*]/.test(prevLine)
          ? prevLine
          : "");
      pendingOrg = "";
      current = { title, org, period, bullets: [] };
      continue;
    }
    if (/^[-•*]\s+/.test(line)) {
      if (current && current.bullets.length < 12) {
        current.bullets.push(line.replace(/^[-•*]\s+/, "").trim());
      }
      continue;
    }
    if (current && current.bullets.length > 0 && !/\b(ltd\.?|llc|inc\.?|group|corp\.?|energy|dhs|mdthink)\b|—/i.test(line)) {
      current.bullets[current.bullets.length - 1] =
        (current.bullets[current.bullets.length - 1] + " " + line).trim();
    } else if (line.length < 110 && !dateLineRx.test(line)) {
      pendingOrg = line;
    }
  }
  if (current) roles.push(current);

  const eduAndCertLines = [
    ...(sections.education || []),
    ...(sections.certifications || []).map((l) => l.replace(/^[-•*]\s*/, "").trim()),
  ].filter(Boolean);
  const educationAndCerts =
    eduAndCertLines.length > 0
      ? eduAndCertLines.slice(0, 10)
      : lines
          .filter((l) =>
            /\b(bachelor|master|mba|phd|b\.s\.|m\.s\.|b\.a\.|bca|mca|university|college|certification|certified)\b/i.test(l)
          )
          .slice(0, 8);

  const skillHits = new Set<string>();
  const skillPool = (sections.skills || []).join(", ");
  if (skillPool) {
    for (const part of skillPool.split(/\n|,/)) {
      const clean = part
        .replace(/^[-•*]\s*/, "")
        .replace(/^[^:]{2,40}:\s*/, "")
        .replace(/\s+/g, " ")
        .trim();
      if (clean.length >= 1 && clean.length <= 48 && !/^[\s=\-_*]+$/.test(clean)) {
        skillHits.add(clean);
      }
    }
  }

  return {
    roles: roles.slice(0, 12),
    skills: Array.from(skillHits).slice(0, 35),
    educationAndCerts,
    awardsAndImpact,
    candidateName,
    candidateContact,
    executiveSummary,
  };
}
