import { Nav } from "@/components/Nav";
import { StatusPill } from "@/components/StatusPill";
import { createClient } from "@/lib/supabase/server";
import { getFullProfile } from "@/lib/data";
import { calculateMatch } from "@/lib/matching";
import { JobPosting } from "@/lib/types";
import { isSupabaseReadEnabled, readJobsFailoverSnapshot } from "@/lib/jobsFailoverLane";
import Link from "next/link";

export const dynamic = "force-dynamic";

function mapSnapshotRowToJobPosting(row: Record<string, unknown>, idx: number): JobPosting {
  const salaryText = String(row.salary_range || "");
  const nums = salaryText.match(/\d[\d,]*/g)?.map((n) => {
    const v = Number(n.replace(/,/g, ""));
    return v > 0 && v < 500 ? v * 1000 : v;
  }) || [];
  const sponsorshipText = String(row.sponsorship_status || "").toLowerCase();
  const requiresSponsorship =
    /no sponsorship|without sponsorship|cannot sponsor|will not sponsor|citizen only/i.test(sponsorshipText)
      ? false
      : /sponsor|h1b|green card/i.test(sponsorshipText)
      ? true
      : null;

  return {
    id: String(row.id || `snap-${idx}`),
    title: String(row.title || "Untitled Role"),
    employer: String(row.company || "Verified Employer"),
    location: row.location ? String(row.location) : null,
    remote: Boolean(row.is_remote || /remote/i.test(String(row.work_mode || ""))),
    salaryMin: nums[0] ?? null,
    salaryMax: nums[1] ?? nums[0] ?? null,
    requiresSponsorship,
    requirements: Array.isArray(row.keywords) ? row.keywords.map(String) : [],
    isOpen: row.is_active !== false,
  };
}

export default async function MatchesPage() {
  let user: { id: string } | null = null;
  let profile: any = null;
  let jobs: JobPosting[] = [];

  if (isSupabaseReadEnabled()) {
    try {
      const supabase = await createClient();
      const { data } = await supabase.auth.getUser();
      user = data?.user || null;

      if (user) {
        profile = await getFullProfile(user.id);
      }

      const { data: jobRows } = await supabase
        .from("jobs")
        .select("id, title, employer, location, remote, salary_min, salary_max, requires_sponsorship, requirements, is_open")
        .eq("is_open", true)
        .limit(200);

      if (Array.isArray(jobRows) && jobRows.length > 0) {
        jobs = jobRows.map((row: any) => ({
          id: row.id,
          title: row.title,
          employer: row.employer,
          location: row.location,
          remote: row.remote,
          salaryMin: row.salary_min,
          salaryMax: row.salary_max,
          requiresSponsorship: row.requires_sponsorship,
          requirements: row.requirements ?? [],
          isOpen: row.is_open,
        }));
      }
    } catch {
      // Fall back cleanly to snapshot lane
    }
  }

  if (jobs.length === 0) {
    const snap = await readJobsFailoverSnapshot();
    const snapRows = Array.isArray(snap?.jobs) ? snap!.jobs : [];
    jobs = snapRows
      .filter((r) => r && r.is_active !== false)
      .slice(0, 150)
      .map(mapSnapshotRowToJobPosting);
  }

  const profileForMatching = {
    userId: user?.id || "guest-preview",
    workExperience: profile?.workExperience || [],
    skills: profile?.skills || [],
    education: profile?.education || [],
    totalExperience: profile?.totalExperience || { years: null, months: 0, isUnknown: true },
    careerStrength: profile?.careerStrength || { score: 0, breakdown: {} },
    suggestedRoles: profile?.suggestedRoles || [],
    preferences: profile?.preferences || null,
    validationWarnings: profile?.validationWarnings || [],
    experienceBreakdown: profile?.experienceBreakdown || undefined,
    activeResumeId: profile?.activeResumeId || null,
    updatedAt: new Date().toISOString(),
  };

  const results = jobs
    .map((job) => ({ job, match: calculateMatch(job, profileForMatching) }))
    .filter((r) => r.match.status !== "RED")
    .sort((a, b) => b.match.overallFit - a.match.overallFit);

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <Nav active="/matches" />
      <main className="mx-auto max-w-5xl px-6 py-10 space-y-6">
        <header className="rounded-2xl border border-slate-800 bg-slate-950 p-6 sm:p-7 text-white shadow-sm flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <p className="font-mono text-[11px] font-bold uppercase tracking-wider text-indigo-300">
              AI Fit &amp; Eligibility Engine
            </p>
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">
              Your Matched Roles
            </h1>
            <p className="text-sm text-slate-300">
              {jobs.length === 0
                ? "No tracked roles in your workspace yet — explore live verified openings on your dashboard."
                : user
                ? `${results.length} of ${jobs.length} open roles align with your profile and work authorization.`
                : `Previewing ${results.length} verified openings — upload your resume or sign in to personalize fit scores.`}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            {!user && (
              <Link
                href="/profile/upload"
                className="rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-bold text-white hover:bg-emerald-500 transition"
              >
                Upload Resume for Personal Fit
              </Link>
            )}
            <Link
              href="/dashboard"
              className="rounded-xl bg-indigo-600 px-4 py-2.5 text-xs font-bold text-white hover:bg-indigo-500 transition"
            >
              Open Live Job Feed →
            </Link>
            <Link
              href="/search"
              className="rounded-xl border border-slate-700 bg-slate-900 px-4 py-2.5 text-xs font-semibold text-slate-200 hover:border-slate-500 transition"
            >
              Search All Roles
            </Link>
          </div>
        </header>

        <div className="space-y-3">
          {results.map(({ job, match }) => (
            <Link
              key={job.id}
              href={`/matches/${encodeURIComponent(job.id)}`}
              className="flex items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs hover:border-indigo-400 transition"
            >
              <div className="min-w-0">
                <p className="font-bold text-slate-900 truncate">{job.title}</p>
                <p className="text-xs text-slate-600 mt-0.5">
                  {job.employer} {job.location ? `· ${job.location}` : ""} {job.remote ? "· Remote" : ""}
                </p>
              </div>
              <div className="flex items-center gap-3 shrink-0">
                <span className="font-mono text-xs font-bold text-slate-700">
                  {match.overallFit}% Fit
                </span>
                <StatusPill status={match.status} />
              </div>
            </Link>
          ))}
        </div>
      </main>
    </div>
  );
}
