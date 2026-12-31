import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

function formatPeriod(start?: string | null, end?: string | null, isCurrent?: boolean | null): string {
  const s = String(start || "").trim();
  const e = isCurrent ? "Present" : String(end || "").trim();
  if (s && e) return `${s} - ${e}`;
  return s || e || "";
}

function toBullets(val: unknown): string[] {
  if (Array.isArray(val)) return val.map((v) => String(v || "").trim()).filter(Boolean);
  if (typeof val === "string") {
    return val
      .split(/\r?\n|[•·]/)
      .map((s) => s.replace(/^[-*]\s*/, "").trim())
      .filter((s) => s.length > 3);
  }
  return [];
}

export async function GET() {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ authenticated: false, profile: null });
    }

    const [workRes, skillRes, eduRes] = await Promise.all([
      supabase.from("work_experience").select("*").eq("user_id", user.id).order("start_date", { ascending: false }),
      supabase.from("skills").select("skill_name, category").eq("user_id", user.id),
      supabase.from("education").select("*").eq("user_id", user.id),
    ]);

    const roles = (workRes.data || []).map((row: any) => ({
      title: String(row.job_title || "").trim(),
      org: String(row.employer || "").trim(),
      period: formatPeriod(row.start_date, row.end_date, row.is_current),
      bullets: Array.from(new Set([...toBullets(row.achievements), ...toBullets(row.responsibilities)])),
    })).filter((r: any) => r.title || r.org || r.bullets.length > 0);

    const skills = Array.from(
      new Set((skillRes.data || []).map((s: any) => String(s?.skill_name || "").trim()).filter(Boolean))
    );

    const educationAndCerts = (eduRes.data || [])
      .map((ed: any) =>
        [ed.degree, ed.field_of_study, ed.institution || ed.school, ed.graduation_year || ed.year]
          .filter(Boolean)
          .join(" — ")
      )
      .filter(Boolean);

    const meta: any = user.user_metadata || {};
    const candidateName = String(meta.full_name || meta.name || "").trim();
    const candidateHeadline = String(meta.headline || roles[0]?.title || "").trim();
    const candidateContact = [meta.location, user.email, meta.phone].filter(Boolean).join(" • ");

    return NextResponse.json({
      authenticated: true,
      profile: {
        candidateName,
        candidateHeadline,
        candidateContact,
        executiveSummary: String(meta.executive_summary || meta.summary || "").trim(),
        profileSkillsText: skills.join(", "),
        skills,
        roles,
        educationAndCerts,
        awardsAndImpact: Array.isArray(meta.awards) ? meta.awards.map(String).filter(Boolean) : [],
      },
    });
  } catch {
    return NextResponse.json({ authenticated: false, profile: null });
  }
}
