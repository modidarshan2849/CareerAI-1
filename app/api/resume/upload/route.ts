export const dynamic = "force-dynamic";
import { createClient } from "@/lib/supabase/server";
import { detectFormatFromFilename, extractResumeText } from "@/lib/parsing/extractText";
import { extractProfileFromText } from "@/lib/profileAI";
import { recomputeDerivedProfile } from "@/lib/recompute";
import {
  fallbackExtractFromResumeText,
  formatRolePeriod,
  readUserProfileFromKv,
  StoredResumeRole,
  StoredUserProfile,
  toCleanBullets,
  writeUserProfileToKv,
} from "@/lib/userProfileStore";
import { NextRequest, NextResponse } from "next/server";

function toSqlDate(dateStr: string | null | undefined): string | null {
  if (!dateStr) return null;
  const str = String(dateStr).trim();
  if (/present|current|now/i.test(str)) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) return str;
  if (/^\d{4}-\d{2}$/.test(str)) return str + "-01";
  if (/^\d{4}$/.test(str)) return str + "-01-01";
  const parsed = new Date(str);
  return !isNaN(parsed.getTime()) ? parsed.toISOString().split("T")[0] : null;
}

export async function POST(request: NextRequest) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  }

  const formData = await request.formData();
  const file = formData.get("file") as File | null;
  if (!file) {
    return NextResponse.json({ error: "No file provided" }, { status: 400 });
  }

  const format = detectFormatFromFilename(file.name) || "txt";
  const buffer = Buffer.from(await file.arrayBuffer());

  let extracted: any;
  try {
    extracted = await extractResumeText(buffer, format);
  } catch {
    return NextResponse.json(
      { error: "Could not read that file. Please verify it is not corrupted." },
      { status: 422 }
    );
  }

  const rawResumeText = String(extracted?.rawText ?? extracted?.text ?? "").trim();
  if (rawResumeText.length === 0) {
    return NextResponse.json(
      { error: "No readable text found in this file." },
      { status: 422 }
    );
  }

  const compressedText = rawResumeText
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  const sanitizedName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
  const storagePath = user.id + "/" + Date.now() + "_" + sanitizedName;

  const fallback = fallbackExtractFromResumeText(compressedText);

  let extractedProfile: any = { workExperience: [], skills: [], education: [] };
  try {
    extractedProfile = await extractProfileFromText(compressedText);
  } catch (err) {
    console.warn("[Resume Upload] AI extraction fallback triggered:", err);
  }

  const derived = recomputeDerivedProfile(
    (extractedProfile.workExperience || []) as any,
    (extractedProfile.skills || []) as any,
    (extractedProfile.education || []) as any,
    null
  );

  const rawScore = Number(derived?.strength?.score) || 0;
  const clampedScore = Math.max(0, Math.min(95, Math.round(rawScore)));

  const aiRoles: StoredResumeRole[] = (Array.isArray(extractedProfile.workExperience) ? extractedProfile.workExperience : [])
    .map((w: any) => {
      const bullets = Array.from(
        new Set([...toCleanBullets(w.achievements), ...toCleanBullets(w.responsibilities)])
      );
      const techs = toCleanBullets(w.technologies);
      return {
        title: String(w.jobTitle || "").trim(),
        org: String(w.employer || "").trim(),
        period: formatRolePeriod(w.period?.startDate ?? w.startDate, w.period?.endDate ?? w.endDate, w.period?.isCurrent ?? w.isCurrent),
        bullets: bullets.length > 0 ? bullets : techs.length > 0 ? ["Core technologies: " + techs.join(", ") + "."] : [],
      };
    })
    .filter((r: StoredResumeRole) => r.title || r.org || r.bullets.length > 0);

  const finalRoles = aiRoles.length > 0 ? aiRoles : fallback.roles;

  const aiSkills: string[] = Array.from(
    new Set(
      (Array.isArray(extractedProfile.skills) ? extractedProfile.skills : [])
        .map((s: any) => String(s?.skillName || s || "").trim())
        .filter(Boolean)
    )
  );
  const finalSkills = Array.from(new Set([...aiSkills, ...fallback.skills]));

  const aiEdu: string[] = (Array.isArray(extractedProfile.education) ? extractedProfile.education : [])
    .map((e: any) =>
      [e.credential, e.field, e.institution, e.graduationDate ? String(e.graduationDate).slice(0, 4) : ""]
        .map((v) => String(v || "").trim())
        .filter(Boolean)
        .join(" — ")
    )
    .filter(Boolean);
  const finalEdu = aiEdu.length > 0 ? aiEdu : fallback.educationAndCerts;

  const existingKv = await readUserProfileFromKv(user.id);
  const meta: any = user.user_metadata || {};
  const candidateName = String(
    fallback.candidateName || existingKv?.candidateName || meta.full_name || meta.name || user.email?.split("@")[0] || ""
  ).trim();
  const candidateHeadline = String(
    finalRoles[0]?.title || existingKv?.candidateHeadline || meta.headline || ""
  ).trim();
  const candidateContact = String(
    [meta.location, user.email, fallback.candidateContact].filter(Boolean).join(" • ") || existingKv?.candidateContact || ""
  )
    .replace(/(?:\s*•\s*)+/g, " • ")
    .trim();

  const storedProfile: StoredUserProfile = {
    candidateName,
    candidateHeadline,
    candidateContact,
    executiveSummary: fallback.executiveSummary || existingKv?.executiveSummary || "",
    profileSkillsText: finalSkills.join(", "),
    skills: finalSkills,
    roles: finalRoles,
    educationAndCerts: finalEdu,
    awardsAndImpact:
      fallback.awardsAndImpact.length > 0
        ? fallback.awardsAndImpact
        : existingKv?.awardsAndImpact || [],
    activeResumeFilename: file.name,
  };

  // Primary persistent write to Cloudflare KV (works across all devices & never fails on missing SQL tables)
  const storedInKv = await writeUserProfileToKv(user.id, storedProfile);

  // Best-effort non-blocking writes to Supabase tables (safe if tables are not migrated yet)
  let resumeId: string = "kv_" + Date.now();
  try {
    await Promise.allSettled([
      supabase.storage.from("resumes").upload(storagePath, buffer, {
        contentType: file.type || "application/octet-stream",
        upsert: true,
      }),
      supabase.from("user_profiles").upsert({
        user_id: user.id,
        full_name: candidateName || null,
        location: candidateContact || null,
        profile_source: "resume_upload",
        updated_at: new Date().toISOString(),
      }),
    ]);

    const resumeInsertRes = await supabase
      .from("resumes")
      .insert({
        user_id: user.id,
        filename: file.name,
        storage_path: storagePath,
        format,
        raw_text: rawResumeText,
        is_active: true,
      })
      .select("id")
      .single();

    if (!resumeInsertRes.error && resumeInsertRes.data?.id) {
      resumeId = resumeInsertRes.data.id;
      await Promise.allSettled([
        extractedProfile.workExperience?.length > 0
          ? supabase.from("work_experience").insert(
              extractedProfile.workExperience.map((w: any) => ({
                user_id: user.id,
                resume_id: resumeId,
                job_title: w.jobTitle,
                employer: w.employer,
                start_date: toSqlDate(w.period?.startDate),
                end_date: toSqlDate(w.period?.endDate),
                is_current: Boolean(w.period?.isCurrent),
                responsibilities: w.responsibilities ?? [],
                achievements: w.achievements ?? [],
                technologies: w.technologies ?? [],
                employment_type: w.employmentType ?? "full-time",
                leadership_evidence: w.leadershipEvidence ?? [],
                source: "extracted",
                needs_review: Boolean(w.needsReview),
              }))
            )
          : Promise.resolve(),
        extractedProfile.education?.length > 0
          ? supabase.from("education").insert(
              extractedProfile.education.map((e: any) => ({
                user_id: user.id,
                institution: e.institution,
                credential: e.credential,
                field: e.field ?? null,
                graduation_date: toSqlDate(e.graduationDate),
                source: "extracted",
              }))
            )
          : Promise.resolve(),
        extractedProfile.skills?.length > 0
          ? supabase.from("skills").insert(
              extractedProfile.skills.map((s: any) => ({
                user_id: user.id,
                skill_name: s.skillName,
                confidence: s.confidence ?? "Medium",
                source: "extracted",
                evidence_role_ids: s.sourceRoleIds ?? [],
              }))
            )
          : Promise.resolve(),
        supabase.from("career_strength_snapshots").insert({
          user_id: user.id,
          score: clampedScore,
          breakdown: derived?.strength?.breakdown ?? {},
          strengths: derived?.strength?.strengths ?? [],
          gaps: derived?.gaps ?? [],
          reasoning: derived?.strength?.reasoning ?? [],
          computed_at: new Date().toISOString(),
        }),
      ]);
    }
  } catch (err) {
    console.warn("[Resume Upload] Non-blocking Supabase mirror skipped:", err);
  }

  return NextResponse.json({
    success: true,
    storedInKv,
    resumeId,
    profile: storedProfile,
    redirectUrl: "/profile/review",
  });
}
