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
  candidateName: string;
  candidateContact: string;
  executiveSummary: string;
} {
  const lines = String(rawText || "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const emailMatch = rawText.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);
  const phoneMatch = rawText.match(/(?:\+?1[-.\s]?)?\(?\d{3}\)?[-.\s]?\d{3}[-.\s]?\d{4}/);
  const firstLine = (lines[0] || "").replace(/[|•].*$/, "").trim();
  const candidateName =
    firstLine.length >= 3 && firstLine.length <= 50 && !/@|http|resume|curriculum/i.test(firstLine)
      ? firstLine
      : "";
  const candidateContact = [emailMatch?.[0], phoneMatch?.[0]].filter(Boolean).join(" • ");

  const dateLineRx = /((?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*\.?\s+\d{4}|\b(?:19|20)\d{2}\b)\s*(?:[-–—]|to)\s*(Present|Current|(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*\.?\s+\d{4}|\b(?:19|20)\d{2}\b)/i;

  const roles: StoredResumeRole[] = [];
  let current: StoredResumeRole | null = null;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^(education|certifications|skills|awards|references)\b/i.test(line)) {
      if (current) {
        roles.push(current);
        current = null;
      }
      continue;
    }
    const dm = line.match(dateLineRx);
    if (dm && line.length < 140) {
      if (current) roles.push(current);
      const period = dm[0].trim();
      const withoutDate = line.replace(dm[0], "").replace(/[|•–—-]+$/g, "").trim();
      const prevLine = i > 0 ? lines[i - 1] : "";
      const title = withoutDate || (prevLine.length < 80 ? prevLine : "Role");
      const org = withoutDate && prevLine.length < 80 && !dateLineRx.test(prevLine) && !/^(experience|work history|professional experience)/i.test(prevLine) ? prevLine : "";
      current = { title, org, period, bullets: [] };
      continue;
    }
    if (current && line.length >= 20 && current.bullets.length < 6) {
      current.bullets.push(line.replace(/^[-•*]\s*/, ""));
    }
  }
  if (current) roles.push(current);

  const eduLines = lines.filter((l) =>
    /\b(bachelor|master|mba|phd|b\.s\.|m\.s\.|b\.a\.|bca|mca|university|college|certification|certified)\b/i.test(l)
  ).slice(0, 6);

  const skillHits = new Set<string>();
  const skillsSectionIdx = lines.findIndex((l) => /^(technical\s+)?skills\b|core\s+competencies/i.test(l));
  if (skillsSectionIdx >= 0) {
    const chunk = lines.slice(skillsSectionIdx, skillsSectionIdx + 5).join(", ").replace(/^[^:]*:/, "");
    for (const tok of chunk.split(/[,|•;/]+/)) {
      const clean = tok.trim();
      if (clean.length >= 2 && clean.length <= 36 && !/^skills$/i.test(clean)) {
        skillHits.add(clean);
      }
    }
  }

  return {
    roles: roles.slice(0, 8),
    skills: Array.from(skillHits).slice(0, 25),
    educationAndCerts: eduLines,
    candidateName,
    candidateContact,
    executiveSummary: "",
  };
}
