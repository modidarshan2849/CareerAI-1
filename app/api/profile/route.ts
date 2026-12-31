import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

function formatPeriod(start?: string | null, end?: string | null, isCurrent?: boolean | null): string {
  const fmt = (d?: string | null) => {
    const s = String(d || "").trim();
    if (!s) return "";
    const m = s.match(/^(\d{4})-(\d{2})/);
    if (m) {
      const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
      const mo = months[Math.max(0, Math.min(11, Number(m[2]) - 1))];
      return `${mo} ${m[1]}`;
    }
    return s;
  };
  const s = fmt(start);
  const e = isCurrent ? "Present" : fmt(end);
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

    const [workRes, skillRes, eduRes, resumeRes] = await Promise.all([
      supabase.from("work_experience").select("*").eq("user_id", user.id),
      supabase.from("skills").select("*").eq("user_id", user.id),
      supabase.from("education").select("*").eq("user_id", user.id),
      supabase
        .from("resumes")
        .select("filename, created_at")
        .eq("user_id", user.id)
        .eq("is_active", true)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle(),
    ]);

    const sortedWork = [...(workRes.data || [])].sort((a: any, b: any) => {
      if (Boolean(a?.is_current) !== Boolean(b?.is_current)) return a?.is_current ? -1 : 1;
      return String(b?.start_date || "").localeCompare(String(a?.start_date || ""));
    });

    const roles = sortedWork
      .map((row: any) => {
        const primaryBullets = Array.from(
          new Set([...toBullets(row.achievements), ...toBullets(row.responsibilities)])
        );
        const techList = toBullets(row.technologies);
        const bullets =
          primaryBullets.length > 0
            ? primaryBullets
            : techList.length > 0
            ? [`Core tools & technologies: ${techList.join(", ")}.`]
            : [];
        return {
          title: String(row.job_title || "").trim(),
          org: String(row.employer || "").trim(),
          period: formatPeriod(row.start_date, row.end_date, row.is_current),
          bullets,
        };
      })
      .filter((r: any) => r.title || r.org || r.bullets.length > 0);

    const skills = Array.from(
      new Set((skillRes.data || []).map((s: any) => String(s?.skill_name || "").trim()).filter(Boolean))
    );

    const educationAndCerts = (eduRes.data || [])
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
    const candidateName = String(meta.full_name || meta.name || user.email?.split("@")[0] || "").trim();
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
        activeResumeFilename: resumeRes.data?.filename || null,
      },
    });
  } catch {
    return NextResponse.json({ authenticated: false, profile: null });
  }
}
