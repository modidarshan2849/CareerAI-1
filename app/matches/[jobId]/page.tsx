import { Nav } from "@/components/Nav";
import { StatusPill } from "@/components/StatusPill";
import { createClient } from "@/lib/supabase/server";
import { getFullProfile } from "@/lib/data";
import { calculateMatch } from "@/lib/matching";
import { JobPosting } from "@/lib/types";
import { isSupabaseReadEnabled, readJobsFailoverSnapshot } from "@/lib/jobsFailoverLane";
import { notFound } from "next/navigation";

export const dynamic = "force-dynamic";

export default async function JobDetailPage({ params }: { params: Promise<{ jobId: string }> }) {
  const { jobId } = await params;
  const decodedId = decodeURIComponent(jobId);

  let user: { id: string } | null = null;
  let profile: any = null;
  let job: JobPosting | null = null;

  if (isSupabaseReadEnabled()) {
    try {
      const supabase = await createClient();
      const { data } = await supabase.auth.getUser();
      user = data?.user || null;

      if (user) {
        profile = await getFullProfile(user.id);
      }

      const { data: jobRow } = await supabase.from("jobs").select("*").eq("id", decodedId).maybeSingle();
      if (jobRow) {
        job = {
          id: jobRow.id,
          title: jobRow.title,
          employer: jobRow.employer,
          location: jobRow.location,
          remote: jobRow.remote,
          salaryMin: jobRow.salary_min,
          salaryMax: jobRow.salary_max,
          requiresSponsorship: jobRow.requires_sponsorship,
          requirements: jobRow.requirements ?? [],
          isOpen: jobRow.is_open,
        };
      }
    } catch {
      // Fall back to snapshot lane
    }
  }

  if (!job) {
    const snap = await readJobsFailoverSnapshot();
    const snapRows = Array.isArray(snap?.jobs) ? snap!.jobs : [];
    const found = snapRows.find((r) => String(r?.id || "") === decodedId);
    if (found) {
      const salaryText = String(found.salary_range || "");
      const nums = salaryText.match(/\d[\d,]*/g)?.map((n) => {
        const v = Number(n.replace(/,/g, ""));
        return v > 0 && v < 500 ? v * 1000 : v;
      }) || [];
      const sponsorshipText = String(found.sponsorship_status || "").toLowerCase();
      const requiresSponsorship =
        /no sponsorship|without sponsorship|cannot sponsor|will not sponsor|citizen only/i.test(sponsorshipText)
          ? false
          : /sponsor|h1b|green card/i.test(sponsorshipText)
          ? true
          : null;

      job = {
        id: String(found.id),
        title: String(found.title || "Untitled Role"),
        employer: String(found.company || "Verified Employer"),
        location: found.location ? String(found.location) : null,
        remote: Boolean(found.is_remote || /remote/i.test(String(found.work_mode || ""))),
        salaryMin: nums[0] ?? null,
        salaryMax: nums[1] ?? nums[0] ?? null,
        requiresSponsorship,
        requirements: Array.isArray(found.keywords) ? found.keywords.map(String) : [],
        isOpen: found.is_active !== false,
      };
    }
  }

  if (!job) notFound();

  const match = calculateMatch(job, {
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
  });

  const scoreRows = [
    ["Career Match", match.careerMatch],
    ["Eligibility", match.eligibility],
    ["Preference Match", match.preferenceMatch],
    ["Verification Confidence", match.verificationConfidence],
  ] as const;

  return (
    <div className="min-h-screen">
      <Nav active="/matches" />
      <main className="max-w-2xl mx-auto px-6 py-10">
        <div className="flex items-start justify-between mb-2">
          <div>
            <h1 className="font-display text-2xl">{job.title}</h1>
            <p className="text-slate">
              {job.employer} {job.location ? `· ${job.location}` : ""}
            </p>
          </div>
          <StatusPill status={match.status} />
        </div>

        {match.hardExclusionReasons.length > 0 && (
          <section className="card bg-signal-red-bg border-signal-red/30 my-6">
            <p className="font-medium text-signal-red mb-2">Excluded</p>
            <ul className="text-sm space-y-1">
              {match.hardExclusionReasons.map((r, i) => (
                <li key={i}>• {r}</li>
              ))}
            </ul>
          </section>
        )}

        <section className="grid grid-cols-2 gap-4 my-6">
          {scoreRows.map(([label, value]) => (
            <div key={label} className="card !p-4">
              <p className="label">{label}</p>
              <p className="font-display text-3xl">{value}</p>
            </div>
          ))}
        </section>

        <section className="card">
          <p className="font-medium mb-3">Why this score — every claim, traceable</p>
          <ul className="text-sm text-slate space-y-2">
            {match.reasoning.map((r, i) => (
              <li key={i}>• {r}</li>
            ))}
          </ul>
        </section>
      </main>
    </div>
  );
}
