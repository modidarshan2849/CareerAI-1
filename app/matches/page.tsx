import { Nav } from "@/components/Nav";
import { StatusPill } from "@/components/StatusPill";
import { createClient } from "@/lib/supabase/server";
import { getFullProfile } from "@/lib/data";
import { calculateMatch } from "@/lib/matching";
import { JobPosting } from "@/lib/types";
import { redirect } from "next/navigation";
import Link from "next/link";

export default async function MatchesPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const profile = await getFullProfile(user.id);
  const { data: jobRows } = await supabase
    .from("jobs")
    .select("id, title, employer, location, remote, salary_min, salary_max, requires_sponsorship, requirements, is_open")
    .eq("is_open", true);

  const jobs: JobPosting[] = (jobRows ?? []).map((row: any) => ({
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

  const profileForMatching = {
    userId: user.id,
    workExperience: profile.workExperience,
    skills: profile.skills,
    education: profile.education,
    totalExperience: profile.totalExperience,
    careerStrength: profile.careerStrength,
    suggestedRoles: profile.suggestedRoles,
    preferences: profile.preferences,
    validationWarnings: profile.validationWarnings,
    experienceBreakdown: profile.experienceBreakdown,
    activeResumeId: profile.activeResumeId,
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
                : `${results.length} of ${jobs.length} open roles align with your profile and work authorization.`}
            </p>
          </div>
          <div className="flex items-center gap-2.5">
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
              href={`/matches/${job.id}`}
              className="flex items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs hover:border-indigo-400 transition"
            >
              <div className="space-y-0.5">
                <p className="text-base font-bold text-slate-900">{job.title}</p>
                <p className="text-xs text-slate-600">
                  <span className="font-semibold text-indigo-600">{job.employer}</span>
                  {job.location ? ` · ${job.location}` : ""}
                  {job.remote ? " · Remote" : ""}
                </p>
              </div>
              <div className="flex items-center gap-3 shrink-0">
                <span className="rounded-lg bg-slate-100 px-2.5 py-1 font-mono text-xs font-bold text-slate-800">
                  {match.overallFit}% fit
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
