import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import {
  formatRolePeriod,
  readUserProfileFromKv,
  StoredUserProfile,
  toCleanBullets,
  writeUserProfileToKv,
} from "@/lib/userProfileStore";

export const dynamic = "force-dynamic";

async function safeQuery<T>(fn: () => PromiseLike<{ data: T | null; error: any }>): Promise<T | null> {
  try {
    const res = await fn();
    return res.error ? null : res.data;
  } catch {
    return null;
  }
}

export async function GET() {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json(
        { authenticated: false, profile: null, reason: "no_session" },
        { headers: { "Cache-Control": "private, no-store, max-age=0" } }
      );
    }

    const [kvProfile, workRows, skillRows, eduRows, resumeRow, upRow] = await Promise.all([
      readUserProfileFromKv(user.id),
      safeQuery(() => supabase.from("work_experience").select("*").eq("user_id", user.id)),
      safeQuery(() => supabase.from("skills").select("*").eq("user_id", user.id)),
      safeQuery(() => supabase.from("education").select("*").eq("user_id", user.id)),
      safeQuery(() =>
        supabase
          .from("resumes")
          .select("filename, created_at")
          .eq("user_id", user.id)
          .eq("is_active", true)
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle()
      ),
      safeQuery(() => supabase.from("user_profiles").select("*").eq("user_id", user.id).maybeSingle()),
    ]);

    const sortedWork = [...(Array.isArray(workRows) ? workRows : [])].sort((a: any, b: any) => {
      if (Boolean(a?.is_current) !== Boolean(b?.is_current)) return a?.is_current ? -1 : 1;
      return String(b?.start_date || "").localeCompare(String(a?.start_date || ""));
    });

    const dbRoles = sortedWork
      .map((row: any) => {
        const primaryBullets = Array.from(
          new Set([...toCleanBullets(row.achievements), ...toCleanBullets(row.responsibilities), ...toCleanBullets(row.description)])
        );
        const techList = toCleanBullets(row.technologies);
        const bullets =
          primaryBullets.length > 0
            ? primaryBullets
            : techList.length > 0
            ? ["Core tools & technologies: " + techList.join(", ") + "."]
            : [];
        return {
          title: String(row.job_title || row.position || "").trim(),
          org: String(row.employer || row.company || "").trim(),
          period: formatRolePeriod(row.start_date, row.end_date, row.is_current),
          bullets,
        };
      })
      .filter((r: any) => r.title || r.org || r.bullets.length > 0);

    const dbSkills = Array.from(
      new Set((Array.isArray(skillRows) ? skillRows : []).map((s: any) => String(s?.skill_name || "").trim()).filter(Boolean))
    );

    const dbEdu = (Array.isArray(eduRows) ? eduRows : [])
      .map((ed: any) => {
        const deg = ed.credential || ed.degree || "";
        const field = ed.field || ed.field_of_study || "";
        const inst = ed.institution || ed.school || "";
        const yr = ed.graduation_date
          ? String(ed.graduation_date).slice(0, 4)
          : ed.graduation_year || ed.year || "";
        return [deg, field, inst, yr].map((x) => String(x || "").trim()).filter(Boolean).join(" — ");
      })
      .filter(Boolean);

    const meta: any = user.user_metadata || {};
    const up: any = upRow || {};

    const roles =
      Array.isArray(kvProfile?.roles) && kvProfile.roles.length > 0
        ? kvProfile.roles
        : dbRoles;
    const skills =
      Array.isArray(kvProfile?.skills) && kvProfile.skills.length > 0
        ? kvProfile.skills
        : dbSkills;
    const educationAndCerts =
      Array.isArray(kvProfile?.educationAndCerts) && kvProfile.educationAndCerts.length > 0
        ? kvProfile.educationAndCerts
        : dbEdu;
    const awardsAndImpact =
      Array.isArray(kvProfile?.awardsAndImpact) && kvProfile.awardsAndImpact.length > 0
        ? kvProfile.awardsAndImpact
        : Array.isArray(meta.awards)
        ? meta.awards.map(String).filter(Boolean)
        : [];

    const candidateName = String(
      kvProfile?.candidateName || up.full_name || up.name || meta.full_name || meta.name || user.email?.split("@")[0] || ""
    ).trim();
    const candidateHeadline = String(
      kvProfile?.candidateHeadline || up.headline || up.current_title || meta.headline || roles[0]?.title || ""
    ).trim();
    const candidateContact = String(
      kvProfile?.candidateContact ||
        [up.location || meta.location, user.email, up.phone || meta.phone].filter(Boolean).join(" • ")
    ).trim();
    const executiveSummary = String(
      kvProfile?.executiveSummary || up.summary || up.executive_summary || meta.executive_summary || meta.summary || ""
    ).trim();

    const profile: StoredUserProfile = {
      candidateName,
      candidateHeadline,
      candidateContact,
      executiveSummary,
      profileSkillsText: kvProfile?.profileSkillsText || skills.join(", "),
      skills,
      roles,
      educationAndCerts,
      awardsAndImpact,
      activeResumeFilename: kvProfile?.activeResumeFilename || (resumeRow as any)?.filename || null,
    };

    return NextResponse.json(
      {
        authenticated: true,
        profile,
        source: kvProfile ? "kv" : dbRoles.length || dbSkills.length ? "db" : "empty",
      },
      { headers: { "Cache-Control": "private, no-store, max-age=0" } }
    );
  } catch (err: any) {
    console.error("[api/profile GET]", err?.message || err);
    return NextResponse.json(
      { authenticated: false, profile: null, reason: "exception" },
      { status: 500, headers: { "Cache-Control": "private, no-store, max-age=0" } }
    );
  }
}

async function saveProfilePatch(req: NextRequest) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ ok: false, error: "Not authenticated" }, { status: 401 });
    }

    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return NextResponse.json({ ok: false, error: "Invalid payload" }, { status: 400 });
    }

    const existing = await readUserProfileFromKv(user.id);
    const incomingSkillsText =
      typeof (body as any).profileSkillsText === "string"
        ? (body as any).profileSkillsText
        : existing?.profileSkillsText || "";
    const incomingSkills = Array.isArray((body as any).skills)
      ? (body as any).skills.map((s: any) => String(s || "").trim()).filter(Boolean)
      : incomingSkillsText
          .split(/[,;|]+/)
          .map((s: string) => s.trim())
          .filter(Boolean);

    const merged: StoredUserProfile = {
      candidateName:
        typeof (body as any).candidateName === "string"
          ? (body as any).candidateName.trim()
          : existing?.candidateName || String(user.user_metadata?.full_name || ""),
      candidateHeadline:
        typeof (body as any).candidateHeadline === "string"
          ? (body as any).candidateHeadline.trim()
          : existing?.candidateHeadline || "",
      candidateContact:
        typeof (body as any).candidateContact === "string"
          ? (body as any).candidateContact.trim()
          : existing?.candidateContact || user.email || "",
      executiveSummary:
        typeof (body as any).executiveSummary === "string"
          ? (body as any).executiveSummary.trim()
          : existing?.executiveSummary || "",
      profileSkillsText: incomingSkillsText || incomingSkills.join(", "),
      skills: incomingSkills,
      roles: Array.isArray((body as any).roles) ? (body as any).roles : existing?.roles || [],
      educationAndCerts: Array.isArray((body as any).educationAndCerts)
        ? (body as any).educationAndCerts
        : existing?.educationAndCerts || [],
      awardsAndImpact: Array.isArray((body as any).awardsAndImpact)
        ? (body as any).awardsAndImpact
        : existing?.awardsAndImpact || [],
      activeResumeFilename:
        typeof (body as any).activeResumeFilename === "string"
          ? (body as any).activeResumeFilename
          : existing?.activeResumeFilename || null,
    };

    const storedInKv = await writeUserProfileToKv(user.id, merged);

    // Best-effort mirror to user_profiles if table schema matches
    try {
      await supabase.from("user_profiles").upsert({
        user_id: user.id,
        full_name: merged.candidateName || null,
        location: merged.candidateContact || null,
        updated_at: new Date().toISOString(),
      });
    } catch {}

    return NextResponse.json({ ok: true, storedInKv, profile: merged });
  } catch (err: any) {
    return NextResponse.json({ ok: false, error: err?.message || "Save failed" }, { status: 500 });
  }
}

export async function PUT(req: NextRequest) {
  return saveProfilePatch(req);
}

export async function POST(req: NextRequest) {
  return saveProfilePatch(req);
}
