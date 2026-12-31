import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { executeEnterpriseAiJob } from "@/lib/enterpriseAiGateway";
import { readUserProfileFromKv } from "@/lib/userProfileStore";

export const dynamic = "force-dynamic";

function formatPeriod(start?: string | null, end?: string | null, isCurrent?: boolean | null): string {
  const s = String(start || "").trim();
  const e = isCurrent ? "Present" : String(end || "").trim();
  if (s && e) return `${s} - ${e}`;
  return s || e || "";
}

function toStringArray(val: unknown): string[] {
  if (Array.isArray(val)) return val.map((v) => String(v || "").trim()).filter(Boolean);
  if (typeof val === "string") {
    return val
      .split(/\r?\n|[•·]/)
      .map((s) => s.replace(/^[-*]\s*/, "").trim())
      .filter((s) => s.length > 3);
  }
  return [];
}

function buildVerifiedRoles(workHistory: any[], bodyProfileRoles: any[], targetTerms: string[]) {
  const terms = targetTerms.map((t) => t.toLowerCase()).filter(Boolean);
  const rankBullets = (bullets: string[]) =>
    [...bullets].sort((a, b) => {
      const score = (line: string) => {
        const low = line.toLowerCase();
        return terms.reduce((acc, term) => acc + (low.includes(term) ? 1 : 0), 0);
      };
      return score(b) - score(a);
    });

  if (Array.isArray(workHistory) && workHistory.length > 0) {
    return workHistory.map((row: any) => {
      const rawBullets = [
        ...toStringArray(row.achievements),
        ...toStringArray(row.responsibilities),
      ];
      const deduped = Array.from(new Set(rawBullets));
      return {
        company: String(row.employer || "").trim(),
        position: String(row.job_title || "").trim(),
        period: formatPeriod(row.start_date, row.end_date, row.is_current),
        location: String(row.location || "").trim(),
        alignedBullets: rankBullets(deduped),
      };
    });
  }

  if (Array.isArray(bodyProfileRoles) && bodyProfileRoles.length > 0) {
    return bodyProfileRoles
      .map((r: any) => ({
        company: String(r?.company || r?.org || "").trim(),
        position: String(r?.position || r?.title || "").trim(),
        period: String(r?.period || "").trim(),
        location: String(r?.location || "").trim(),
        alignedBullets: rankBullets(toStringArray(r?.alignedBullets || r?.bullets)),
      }))
      .filter((r) => r.position || r.company || r.alignedBullets.length > 0);
  }

  return [];
}

function buildFallbackTailoredResume(
  body: any,
  workHistory: any[],
  userSkills: any[],
  eduRows: any[],
  userMeta: any
) {
  const role = String(body?.jobTitle || body?.title || "Target Role").trim();
  const company = String(body?.company || "").trim();
  const reqSkills: string[] = Array.isArray(body?.requiredSkills)
    ? body.requiredSkills.map((s: any) => String(s).trim()).filter(Boolean)
    : Array.isArray(body?.skills)
    ? body.skills.map((s: any) => String(s).trim()).filter(Boolean)
    : [];

  const dbSkillNames = (Array.isArray(userSkills) ? userSkills : [])
    .map((s: any) => String(s?.skill_name || s || "").trim())
    .filter(Boolean);
  const bodyProfileSkills = toStringArray(body?.profile?.skills || body?.profile?.profileSkillsText);
  const verifiedSkills = Array.from(new Set([...dbSkillNames, ...bodyProfileSkills]));

  const tailoredExperience = buildVerifiedRoles(
    workHistory,
    body?.profile?.roles,
    [...reqSkills, ...role.split(/\s+/)]
  );

  const profileName = String(
    body?.profile?.candidateName ||
      body?.profile?.fullName ||
      body?.profile?.full_name ||
      userMeta?.full_name ||
      userMeta?.name ||
      ""
  ).trim();

  const latestTitle = tailoredExperience[0]?.position || "";
  const latestOrg = tailoredExperience[0]?.company || "";
  const profileHeadline = String(
    body?.profile?.candidateHeadline || body?.profile?.headline || latestTitle || ""
  ).trim();

  const skillSnippet = verifiedSkills.slice(0, 6).join(", ");
  const savedSummary = String(body?.profile?.executiveSummary || body?.profile?.summary || "").trim();
  const summary =
    savedSummary.length >= 40
      ? savedSummary
      : [
          profileHeadline || "Experienced professional",
          latestOrg ? `with verified tenure at ${latestOrg}` : "",
          skillSnippet ? `and core expertise in ${skillSnippet}` : "",
          `. Targeting ${role}${company ? ` at ${company}` : ""} with focus on measurable execution and delivery.`,
        ]
          .filter(Boolean)
          .join(" ")
          .replace(/\s+\./g, ".");

  const education = (Array.isArray(eduRows) ? eduRows : [])
    .map((ed: any) =>
      [ed.credential || ed.degree, ed.field || ed.field_of_study, ed.institution || ed.school, ed.graduation_date ? String(ed.graduation_date).slice(0, 4) : (ed.graduation_year || ed.year)]
        .filter(Boolean)
        .join(" — ")
    )
    .filter(Boolean);

  return {
    candidateName: profileName,
    headline: profileHeadline || role,
    summary,
    coreCompetencies: verifiedSkills.length
      ? [{ category: "Verified Skills", skills: verifiedSkills }]
      : [],
    tailoredExperience,
    education,
    source: "verified-profile-tailor",
  };
}

export async function POST(req: NextRequest) {
  let parsedBody: any = {};
  let workHistory: any[] = [];
  let userSkills: any[] = [];
  let eduRows: any[] = [];
  let userMeta: any = {};

  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    userMeta = user.user_metadata || {};

    parsedBody = await req.json();
    const { jobTitle, jobDescription, requiredSkills } = parsedBody;

    const [kvProf, workRes, skillRes, eduRes] = await Promise.all([
      readUserProfileFromKv(user.id),
      supabase.from("work_experience").select("*").eq("user_id", user.id).order("start_date", { ascending: false }),
      supabase.from("skills").select("*").eq("user_id", user.id),
      supabase.from("education").select("*").eq("user_id", user.id),
    ]);

    workHistory = workRes.data || [];
    userSkills = skillRes.data || [];
    eduRows = eduRes.data || [];
    if (kvProf) {
      if (!parsedBody.profile || typeof parsedBody.profile !== "object") parsedBody.profile = {};
      if ((!Array.isArray(parsedBody.profile.roles) || parsedBody.profile.roles.length === 0) && Array.isArray(kvProf.roles)) {
        parsedBody.profile.roles = kvProf.roles;
      }
      if ((!Array.isArray(parsedBody.profile.skills) || parsedBody.profile.skills.length === 0) && Array.isArray(kvProf.skills)) {
        parsedBody.profile.skills = kvProf.skills;
      }
      if (!parsedBody.profile.candidateName && kvProf.candidateName) parsedBody.profile.candidateName = kvProf.candidateName;
      if (!parsedBody.profile.candidateHeadline && kvProf.candidateHeadline) parsedBody.profile.candidateHeadline = kvProf.candidateHeadline;
      if (!parsedBody.profile.executiveSummary && kvProf.executiveSummary) parsedBody.profile.executiveSummary = kvProf.executiveSummary;
      if (eduRows.length === 0 && Array.isArray(kvProf.educationAndCerts)) {
        eduRows = kvProf.educationAndCerts.map((line: string) => ({ credential: line }));
      }
    }

    const verifiedFallback = buildFallbackTailoredResume(
      parsedBody,
      workHistory,
      userSkills,
      eduRows,
      userMeta
    );

    if (workHistory.length === 0 && (!Array.isArray(parsedBody?.profile?.roles) || parsedBody.profile.roles.length === 0)) {
      return NextResponse.json({
        success: true,
        needsProfile: true,
        resume: verifiedFallback,
        tailoredResume: verifiedFallback,
      });
    }

    const prompt = `
You are an executive resume writer and ATS optimization engine.
Analyze the target job description and align the candidate's verified background.

STRICT WRITING RULES:
1. ZERO HALLUCINATION: Never invent companies, tools, dates, or metrics not present in the candidate profile.
2. PRESERVE ALL VERIFIED ROLES: Include every role from Work History using the candidate's exact employers, titles, and dates.
3. HUMAN-CONVERTING BULLET FORMULA: Keep bullets concrete, quantified, and free of AI clichés.
4. CONTEXTUAL REORDERING: Place bullets demonstrating the target job's mandatory technical stack at index 0 and 1.

Target Role: ${jobTitle}
Target Stack: ${JSON.stringify(requiredSkills || [])}
Job Context: ${(jobDescription || "").slice(0, 3000)}

Candidate History:
- Verified Skills: ${JSON.stringify(userSkills.length ? userSkills : parsedBody?.profile?.skills || [])}
- Work History: ${JSON.stringify(workHistory.length ? workHistory : parsedBody?.profile?.roles || [])}

Return valid JSON:
{
  "summary": "3-line executive profile targeting ${jobTitle} highlighting verified tenure and key achievements. No first-person pronouns.",
  "coreCompetencies": [
    { "category": "Platforms & Core Tools", "skills": ["Tool 1", "Tool 2"] },
    { "category": "Methodologies & Pipelines", "skills": ["Method 1", "Method 2"] }
  ],
  "tailoredExperience": [
    {
      "company": "Company Name",
      "position": "Verified Position",
      "period": "Start - End Date",
      "location": "City, State / Remote",
      "alignedBullets": ["Action + context + tool + metric bullet..."]
    }
  ]
}
`;

    const rawJson = await executeEnterpriseAiJob({
      systemPrompt: "You are an ATS compliance compiler. Return only verifiable, valid JSON.",
      userPrompt: prompt,
      responseMimeType: "application/json",
    });

    const parsed = JSON.parse(rawJson);
    const aiRoles = Array.isArray(parsed?.tailoredExperience) ? parsed.tailoredExperience : [];
    const aiBulletsCount = aiRoles.reduce(
      (s: number, r: any) => s + (Array.isArray(r?.alignedBullets) ? r.alignedBullets.length : 0),
      0
    );
    const fbBulletsCount = verifiedFallback.tailoredExperience.reduce(
      (s: number, r: any) => s + (r.alignedBullets?.length || 0),
      0
    );

    const merged = {
      ...verifiedFallback,
      ...parsed,
      tailoredExperience: aiRoles.length > 0 && aiBulletsCount >= Math.min(3, fbBulletsCount)
        ? aiRoles
        : verifiedFallback.tailoredExperience,
      coreCompetencies:
        Array.isArray(parsed?.coreCompetencies) && parsed.coreCompetencies.length > 0
          ? parsed.coreCompetencies
          : verifiedFallback.coreCompetencies,
      education:
        Array.isArray(parsed?.education) && parsed.education.length > 0
          ? parsed.education
          : verifiedFallback.education,
    };

    return NextResponse.json({ success: true, resume: merged, tailoredResume: merged });
  } catch (err: any) {
    try {
      const fallback = buildFallbackTailoredResume(parsedBody, workHistory, userSkills, eduRows, userMeta);
      return NextResponse.json({ ok: true, resume: fallback, tailoredResume: fallback });
    } catch {}
    console.error("Resume tailoring error:", err);
    return NextResponse.json({ error: err.message || "Failed to tailor resume" }, { status: 500 });
  }
}
