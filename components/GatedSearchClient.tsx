"use client";
import GoogleAdBanner from "@/components/GoogleAdBanner";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { createClient } from "@supabase/supabase-js";
import { buildJobSlug, sanitizeJobTitle } from "@/lib/jobSlug";
import { extractJobSkillsAndCourses } from "@/lib/courseRecommendations";
import { AdSlot } from "@/components/AdSlot";

export interface SearchJobRow {
  id: string | number;
  title: string | null;
  company: string | null;
  location: string | null;
  city: string | null;
  state: string | null;
  country_code?: string | null;
  is_remote: boolean | null;
  work_mode: string | null;
  experience_level: string | null;
  salary_range: string | null;
  sponsorship_status: string | null;
  first_seen_at: string | null;
  date_posted: string | null;
  is_active: boolean | null;
  url: string | null;
  description: string | null;
  keywords: string[] | string | null;
}

interface GatedSearchClientProps {
  initialJobs: SearchJobRow[];
  totalActiveCount: number;
}

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;

function parseMinSalaryNumber(label?: string | null): number {
  if (!label) return 0;
  const nums = label.match(/\d[\d,]*/g);
  if (!nums || nums.length === 0) return 0;
  const parsed = Number(nums[0].replace(/,/g, ""));
  if (parsed > 0 && parsed < 500) return parsed * 1000;
  return parsed;
}


function formatPortalAddedEastern(iso?: string | null): string | null {
  if (!iso) return null;
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return null;
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  }).format(dt);
}

function getJobAgeDays(job: SearchJobRow): number {
  const rawDate = job.date_posted || job.first_seen_at;
  if (!rawDate) return 999;
  const diffMs = Date.now() - new Date(rawDate).getTime();
  return Math.max(0, Math.floor(diffMs / (1000 * 60 * 60 * 24)));
}

export function GatedSearchClient({
  initialJobs,
  totalActiveCount
}: GatedSearchClientProps) {
  const supabase = useMemo(
    () => createClient(supabaseUrl, supabaseAnonKey),
    []
  );

  const [userId, setUserId] = useState<string | null>(null);
  const [isPro, setIsPro] = useState<boolean>(false);
  const [authLoading, setAuthLoading] = useState<boolean>(true);

  const [freeIndex, setFreeIndex] = useState<number>(0);

  const [titleQuery, setTitleQuery] = useState<string>("");
  const [countryFilter, setCountryFilter] = useState<string>("all");
  const [stateFilter, setStateFilter] = useState<string>("all");
  const [cityQuery, setCityQuery] = useState<string>("");
  const [experienceFilter, setExperienceFilter] = useState<string>("all");
  const [maxAgeDays, setMaxAgeDays] = useState<string>("all");
  const [minSalaryFilter, setMinSalaryFilter] = useState<number>(0);
  const [workModeFilter, setWorkModeFilter] = useState<string>("all");
  const [visaFilter, setVisaFilter] = useState<string>("all");

  const [selectedJob, setSelectedJob] = useState<SearchJobRow | null>(null);
  const [showTrialModal, setShowTrialModal] = useState<boolean>(false);
  const [showAlertModal, setShowAlertModal] = useState<boolean>(false);
  const [alertName, setAlertName] = useState<string>("");
  const [alertFrequency, setAlertFrequency] = useState<"instant" | "daily">("instant");
  const [alertSaving, setAlertSaving] = useState<boolean>(false);
  const [alertFeedback, setAlertFeedback] = useState<string | null>(null);

  useEffect(() => {
    let mounted = true;
    async function loadUserAndPlan() {
      try {
        const { data: authData } = await supabase.auth.getUser();
        const uid = authData?.user?.id || null;
        if (!mounted) return;
        setUserId(uid);

        if (uid) {
          const { data: prefs } = await supabase
            .from("user_preferences")
            .select("is_pro, subscription_status, trial_ends_at")
            .eq("user_id", uid)
            .maybeSingle();

          if (mounted && prefs) {
            const activeTrial =
              prefs.trial_ends_at && new Date(prefs.trial_ends_at).getTime() > Date.now();
            setIsPro(Boolean(prefs.is_pro || activeTrial));
          }
        }
      } finally {
        if (mounted) setAuthLoading(false);
      }
    }
    loadUserAndPlan();
    return () => {
      mounted = false;
    };
  }, [supabase]);



  const orderedInitialJobs = useMemo(() => {
    return [...initialJobs].sort((a, b) => {
      const ta = a.first_seen_at ? Date.parse(a.first_seen_at) : 0;
      const tb = b.first_seen_at ? Date.parse(b.first_seen_at) : 0;
      return tb - ta;
    });
  }, [initialJobs]);

  const countryOptions = useMemo(() => {
    const codes = new Set<string>();
    for (const j of initialJobs) {
      const cc = String(j.country_code || "").trim().toUpperCase();
      if (cc) codes.add(cc);
      else if (/\bunited states\b|\busa\b/i.test(String(j.location || ""))) codes.add("US");
    }
    return Array.from(codes).sort();
  }, [initialJobs]);

  const stateOptions = useMemo(() => {
    const states = new Set<string>();
    for (const j of initialJobs) {
      const cc = String(j.country_code || (j.state ? "US" : "")).trim().toUpperCase();
      if (countryFilter !== "all" && cc !== countryFilter) continue;
      const st = String(j.state || "").trim();
      if (st) states.add(st);
    }
    return Array.from(states).sort();
  }, [initialJobs, countryFilter]);

  const cityOptions = useMemo(() => {
    const cities = new Set<string>();
    for (const j of initialJobs) {
      const cc = String(j.country_code || (j.state ? "US" : "")).trim().toUpperCase();
      if (countryFilter !== "all" && cc !== countryFilter) continue;
      if (stateFilter !== "all" && String(j.state || "").trim().toLowerCase() !== stateFilter.toLowerCase()) continue;
      const ct = String(j.city || "").trim();
      if (ct) cities.add(ct);
    }
    return Array.from(cities).sort();
  }, [initialJobs, countryFilter, stateFilter]);

  const [visibleLimit, setVisibleLimit] = useState<number>(50);

  const filteredJobs = useMemo(() => {
    if (!isPro) return initialJobs;

    return orderedInitialJobs.filter((job) => {
      const cleanTitle = sanitizeJobTitle(job.title).toLowerCase();
      const company = (job.company || "").toLowerCase();
      const loc = `${job.location || ""} ${job.city || ""} ${job.state || ""}`.toLowerCase();
      const mode = `${job.work_mode || ""} ${job.is_remote ? "remote" : ""}`.toLowerCase();
      const exp = (job.experience_level || "").toLowerCase();
      const visa = (job.sponsorship_status || "").toLowerCase();
      const jobCountry = String(job.country_code || (job.state ? "US" : "")).trim().toUpperCase();
      const jobState = String(job.state || "").trim().toLowerCase();

      if (titleQuery.trim()) {
        const q = titleQuery.trim().toLowerCase();
        if (!cleanTitle.includes(q) && !company.includes(q)) return false;
      }

      if (countryFilter !== "all") {
        const matchesCountry = jobCountry === countryFilter || (countryFilter === "US" && !jobCountry && /\b(united states|usa)\b/i.test(loc));
        if (!matchesCountry) return false;
      }

      if (stateFilter !== "all") {
        const isNationwideOrRemoteUs = /\b(united states|usa|remote,\s*us)\b/i.test(loc) && !jobState;
        if (!isNationwideOrRemoteUs && jobState !== stateFilter.toLowerCase() && !loc.includes(stateFilter.toLowerCase())) return false;
      }

      if (cityQuery.trim()) {
        const c = cityQuery.trim().toLowerCase();
        if (!loc.includes(c)) return false;
      }

      if (experienceFilter !== "all") {
        if (experienceFilter === "senior" && !/senior|sr\.?|lead|principal|staff/i.test(`${cleanTitle} ${exp}`)) {
          return false;
        }
        if (experienceFilter === "mid" && !/mid|ii|iii|analyst|engineer/i.test(`${cleanTitle} ${exp}`)) {
          return false;
        }
        if (experienceFilter === "entry" && !/entry|junior|jr\.?|associate|intern/i.test(`${cleanTitle} ${exp}`)) {
          return false;
        }
      }

      if (maxAgeDays !== "all") {
        const limit = Number(maxAgeDays);
        if (getJobAgeDays(job) > limit) return false;
      }

      if (minSalaryFilter > 0) {
        const jobMin = parseMinSalaryNumber(job.salary_range);
        if (jobMin < minSalaryFilter) return false;
      }

      if (workModeFilter !== "all") {
        if (workModeFilter === "remote" && !mode.includes("remote")) return false;
        if (workModeFilter === "hybrid" && !mode.includes("hybrid")) return false;
        if (workModeFilter === "onsite" && (mode.includes("remote") || mode.includes("hybrid"))) return false;
      }

      if (visaFilter !== "all") {
        if (visaFilter === "greencard" && !/green card|gc|h1b|sponsor/i.test(visa)) return false;
        if (visaFilter === "citizen" && !/citizen|usc/i.test(visa)) return false;
        if (visaFilter === "clearance" && !/clearance|secret|ts\/sci/i.test(visa)) return false;
      }

      return true;
    });
  }, [
    initialJobs,
    isPro,
    titleQuery,
    countryFilter,
    stateFilter,
    cityQuery,
    experienceFilter,
    maxAgeDays,
    minSalaryFilter,
    workModeFilter,
    visaFilter
  ]);

  function handleLockedInteraction() {
    setShowTrialModal(true);
  }

  async function handleSaveAlert(e: React.FormEvent) {
    e.preventDefault();
    if (!userId || !isPro) {
      setShowTrialModal(true);
      return;
    }
    setAlertSaving(true);
    setAlertFeedback(null);

    const generatedName =
      alertName.trim() ||
      [titleQuery || "All Roles", cityQuery || "Any Location", minSalaryFilter ? `$${minSalaryFilter / 1000}k+` : ""]
        .filter(Boolean)
        .join(" • ");

    const { error } = await supabase.from("user_job_alerts").insert({
      user_id: userId,
      alert_name: generatedName,
      keywords: titleQuery.trim() || null,
      city: cityQuery.trim() || null,
      experience_level: experienceFilter !== "all" ? experienceFilter : null,
      max_age_days: maxAgeDays !== "all" ? Number(maxAgeDays) : 1,
      min_salary: minSalaryFilter > 0 ? minSalaryFilter : null,
      work_mode: workModeFilter !== "all" ? workModeFilter : null,
      visa_filter: visaFilter !== "all" ? visaFilter : null,
      frequency: alertFrequency,
      is_active: true
    });

    setAlertSaving(false);
    if (error) {
      setAlertFeedback(`Could not save alert: ${error.message}`);
    } else {
      setAlertFeedback("Alert saved! You will receive notifications when new matching roles post.");
      setTimeout(() => {
        setShowAlertModal(false);
        setAlertFeedback(null);
        setAlertName("");
      }, 1400);
    }
  }

  const currentSingleJob = orderedInitialJobs[freeIndex] || orderedInitialJobs[0] || null;

  return (
    <div className="mx-auto max-w-7xl px-4 py-8">

        <div className="mb-6 grid grid-cols-1 gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-500">
              Role or Company
            </label>
            <input
              type="text"
              value={titleQuery}
              onChange={(e) => setTitleQuery(e.target.value)}
              placeholder="e.g. Data Analyst, Snowflake..."
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-500">
              Country
            </label>
            <select
              value={countryFilter}
              onChange={(e) => {
                setCountryFilter(e.target.value);
                setStateFilter("all");
              }}
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none"
            >
              <option value="all">All Countries</option>
              {countryOptions.map((cc) => (
                <option key={cc} value={cc}>
                  {cc}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-500">
              State / Region
            </label>
            <select
              value={stateFilter}
              onChange={(e) => setStateFilter(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none"
            >
              <option value="all">All States / Regions</option>
              {stateOptions.map((st) => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-500">
              City
            </label>
            <input
              type="text"
              list="careerai-city-options"
              value={cityQuery}
              onChange={(e) => setCityQuery(e.target.value)}
              placeholder="Select or type city..."
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none"
            />
            <datalist id="careerai-city-options">
              {cityOptions.map((ct) => (
                <option key={ct} value={ct} />
              ))}
            </datalist>
          </div>
        </div>

      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 sm:text-3xl">
            Verified Role Explorer
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            {isPro
              ? `Pro Unlocked • Searching ${filteredJobs.length} of ${totalActiveCount.toLocaleString()} active verified roles`
              : `Free Preview Mode • Viewing 1 job at a time out of ${totalActiveCount.toLocaleString()} verified active roles`}
          </p>
        </div>

        {isPro ? (
          <button
            type="button"
            onClick={() => setShowAlertModal(true)}
            className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-indigo-700"
          >
            <span>🔔 Save Search as New Role Alert</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setShowTrialModal(true)}
            className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-indigo-700"
          >
            <span>🔓 Start 14-Day Free Trial to Unlock All Filters</span>
          </button>
        )}
      </div>

      <section className="mb-6 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="mb-3 flex items-center justify-between">
          <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            Advanced Search Filters {isPro ? "(Unlocked)" : "(14-Day Free Trial / Pro Required)"}
          </span>
          {!isPro && (
            <button
              type="button"
              onClick={handleLockedInteraction}
              className="text-xs font-semibold text-indigo-600 hover:underline"
            >
              Unlock all 7 filters free for 14 days →
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div onClick={!isPro ? handleLockedInteraction : undefined} className={!isPro ? "cursor-pointer" : ""}>
            <label className="mb-1 block text-xs font-medium text-slate-600">
              Job Title / Keyword {!isPro && "🔒"}
            </label>
            <input
              type="text"
              disabled={!isPro}
              value={titleQuery}
              onChange={(e) => setTitleQuery(e.target.value)}
              placeholder="e.g. Snowflake, Data Analyst"
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 disabled:pointer-events-none disabled:opacity-65"
            />
          </div>

          <div onClick={!isPro ? handleLockedInteraction : undefined} className={!isPro ? "cursor-pointer" : ""}>
            <label className="mb-1 block text-xs font-medium text-slate-600">
              City / State {!isPro && "🔒"}
            </label>
            <input
              type="text"
              disabled={!isPro}
              value={cityQuery}
              onChange={(e) => setCityQuery(e.target.value)}
              placeholder="e.g. Virginia Beach, NYC, TX"
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 disabled:pointer-events-none disabled:opacity-65"
            />
          </div>

          <div onClick={!isPro ? handleLockedInteraction : undefined} className={!isPro ? "cursor-pointer" : ""}>
            <label className="mb-1 block text-xs font-medium text-slate-600">
              Experience Level {!isPro && "🔒"}
            </label>
            <select
              disabled={!isPro}
              value={experienceFilter}
              onChange={(e) => setExperienceFilter(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 disabled:pointer-events-none disabled:opacity-65"
            >
              <option value="all">All Experience Levels</option>
              <option value="entry">Entry / Junior</option>
              <option value="mid">Mid-Level</option>
              <option value="senior">Senior / Lead / Principal</option>
            </select>
          </div>

          <div onClick={!isPro ? handleLockedInteraction : undefined} className={!isPro ? "cursor-pointer" : ""}>
            <label className="mb-1 block text-xs font-medium text-slate-600">
              Posting Age {!isPro && "🔒"}
            </label>
            <select
              disabled={!isPro}
              value={maxAgeDays}
              onChange={(e) => setMaxAgeDays(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 disabled:pointer-events-none disabled:opacity-65"
            >
              <option value="all">Any Time</option>
              <option value="1">Last 24 Hours</option>
              <option value="3">Last 3 Days</option>
              <option value="7">Last 7 Days</option>
              <option value="30">Last 30 Days</option>
            </select>
          </div>

          <div onClick={!isPro ? handleLockedInteraction : undefined} className={!isPro ? "cursor-pointer" : ""}>
            <label className="mb-1 block text-xs font-medium text-slate-600">
              Minimum Salary {!isPro && "🔒"}
            </label>
            <select
              disabled={!isPro}
              value={minSalaryFilter}
              onChange={(e) => setMinSalaryFilter(Number(e.target.value))}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 disabled:pointer-events-none disabled:opacity-65"
            >
              <option value={0}>Any Salary</option>
              <option value={80000}>$80,000+</option>
              <option value={100000}>$100,000+</option>
              <option value={130000}>$130,000+</option>
              <option value={160000}>$160,000+</option>
            </select>
          </div>

          <div onClick={!isPro ? handleLockedInteraction : undefined} className={!isPro ? "cursor-pointer" : ""}>
            <label className="mb-1 block text-xs font-medium text-slate-600">
              Work Mode {!isPro && "🔒"}
            </label>
            <select
              disabled={!isPro}
              value={workModeFilter}
              onChange={(e) => setWorkModeFilter(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 disabled:pointer-events-none disabled:opacity-65"
            >
              <option value="all">All Work Modes</option>
              <option value="remote">100% Remote</option>
              <option value="hybrid">Hybrid</option>
              <option value="onsite">On-Site</option>
            </select>
          </div>

          <div onClick={!isPro ? handleLockedInteraction : undefined} className={!isPro ? "cursor-pointer" : ""}>
            <label className="mb-1 block text-xs font-medium text-slate-600">
              Visa / Clearance {!isPro && "🔒"}
            </label>
            <select
              disabled={!isPro}
              value={visaFilter}
              onChange={(e) => setVisaFilter(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 disabled:pointer-events-none disabled:opacity-65"
            >
              <option value="all">All Eligibility Types</option>
              <option value="greencard">Green Card / Sponsorship Friendly</option>
              <option value="citizen">US Citizenship Required</option>
              <option value="clearance">Security Clearance</option>
            </select>
          </div>

          <div className="flex items-end">
            {isPro ? (
              <button
                type="button"
                onClick={() => {
                  setTitleQuery("");
                  setCityQuery("");
                  setExperienceFilter("all");
                  setMaxAgeDays("all");
                  setMinSalaryFilter(0);
                  setWorkModeFilter("all");
                  setVisaFilter("all");
                }}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Reset Filters
              </button>
            ) : (
              <button
                type="button"
                onClick={handleLockedInteraction}
                className="w-full rounded-xl bg-slate-900 px-3 py-2 text-sm font-semibold text-white hover:bg-slate-800"
              >
                Unlock Full Search
              </button>
            )}
          </div>
        </div>
      </section>

      <GoogleAdBanner />

      {!authLoading && !isPro && currentSingleJob && (
        <div className="space-y-6">
          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <span className="rounded-full bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-800">
                Free Single-Job View • Role {freeIndex + 1} of {totalActiveCount.toLocaleString()}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={freeIndex === 0}
                  onClick={() => setFreeIndex((i) => Math.max(0, i - 1))}
                  className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                >
                  ← Previous Job
                </button>
                <button
                  type="button"
                  onClick={() => setFreeIndex((i) => (i + 1) % initialJobs.length)}
                  className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
                >
                  Next Job →
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <Link
                  href={`/jobs/${buildJobSlug(currentSingleJob)}`}
                  className="text-xl font-bold text-slate-900 hover:text-blue-600"
                >
                  {sanitizeJobTitle(currentSingleJob.title)}
                </Link>
                <p className="mt-1 text-sm font-medium text-slate-600">
                  {currentSingleJob.company} • {currentSingleJob.location || "United States"}
                </p>
              </div>

              <div className="flex flex-wrap gap-2">
                <Link
                  href={`/jobs/${buildJobSlug(currentSingleJob)}`}
                  className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Open Full SEO Page
                </Link>
                {currentSingleJob.url && (
                  <a
                    href={currentSingleJob.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="rounded-xl bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700"
                  >
                    Apply Direct ↗
                  </a>
                )}
              </div>
            </div>

            <div className="mt-4 flex flex-wrap gap-2 text-xs font-medium">
              {currentSingleJob.salary_range && (
                <span className="rounded-full bg-emerald-50 px-3 py-1 text-emerald-700">
                  {currentSingleJob.salary_range}
                </span>
              )}
              {currentSingleJob.work_mode && (
                <span className="rounded-full bg-slate-100 px-3 py-1 text-slate-700">
                  {currentSingleJob.work_mode}
                </span>
              )}
              {currentSingleJob.sponsorship_status && (
                <span className="rounded-full bg-sky-50 px-3 py-1 text-sky-700">
                  {currentSingleJob.sponsorship_status}
                </span>
              )}
              <span className="rounded-full bg-slate-100 px-3 py-1 text-slate-600">
                Posted {getJobAgeDays(currentSingleJob)}d ago
              </span>
            </div>

            <p className="mt-4 line-clamp-5 whitespace-pre-line text-sm text-slate-600">
              {currentSingleJob.description || "Click Open Full SEO Page to view complete role requirements and free skill courses."}
            </p>
          </div>

          <AdSlot slotId="search-free-banner" format="horizontal" isProUser={false} />

          <div className="relative overflow-hidden rounded-2xl border border-slate-200 bg-white p-6">
            <div className="space-y-3 blur-sm select-none pointer-events-none opacity-60">
              {orderedInitialJobs.slice(1, 5).map((teaser) => (
                <div key={teaser.id} className="flex items-center justify-between rounded-xl border border-slate-200 p-4">
                  <div>
                    <p className="font-semibold text-slate-900">{sanitizeJobTitle(teaser.title)}</p>
                    <p className="text-xs text-slate-500">{teaser.company} • {teaser.location}</p>
                  </div>
                  <span className="rounded-full bg-emerald-50 px-3 py-1 text-xs text-emerald-700">
                    {teaser.salary_range || "$120k+"}
                  </span>
                </div>
              ))}
            </div>

            <div className="absolute inset-0 flex flex-col items-center justify-center bg-white/80 p-6 text-center backdrop-blur-[2px]">
              <h2 className="text-lg font-bold text-slate-900">
                Want to Search All {totalActiveCount.toLocaleString()} Jobs at Once?
              </h2>
              <p className="mt-1 max-w-md text-sm text-slate-600">
                Free accounts browse 1 job at a time. Start your <strong>14-Day Free Trial</strong> to filter by City, Title, Experience Level, Posting Age, and Visa/Clearance — plus instant new-role alerts.
              </p>
              <button
                type="button"
                onClick={() => setShowTrialModal(true)}
                className="mt-4 rounded-xl bg-indigo-600 px-6 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-indigo-700"
              >
                Start 14-Day Free Trial
              </button>
            </div>
          </div>
        </div>
      )}

      {!authLoading && isPro && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <div className="space-y-3 lg:col-span-2">
            {filteredJobs.length === 0 ? (
              <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">
                No active roles matched your current filter combination. Try broadening your City or Posting Age filter.
              </div>
            ) : (
              filteredJobs.slice(0, visibleLimit).map((job) => {
                const isSelected = selectedJob?.id === job.id;
                return (
                  <div
                    key={job.id}
                    onClick={() => setSelectedJob(job)}
                    className={`cursor-pointer rounded-2xl border p-4 transition ${
                      isSelected
                        ? "border-indigo-500 bg-indigo-50/40 shadow-sm"
                        : "border-slate-200 bg-white hover:border-slate-300"
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <h3 className="font-bold text-slate-900">
                          {sanitizeJobTitle(job.title)}
                        </h3>
                        <p className="text-xs font-medium text-slate-600">
                          {job.company} • {job.location || "United States"}
                        </p>
                      </div>
                      <Link
                        href={`/jobs/${buildJobSlug(job)}`}
                        onClick={(e) => e.stopPropagation()}
                        className="text-xs font-semibold text-blue-600 hover:underline"
                      >
                        SEO Page ↗
                      </Link>
                    </div>
                    <div className="mt-3 flex flex-wrap gap-2 text-[11px] font-medium">
                      {job.salary_range && (
                        <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-emerald-700">
                          {job.salary_range}
                        </span>
                      )}
                      {job.work_mode && (
                        <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-slate-700">
                          {job.work_mode}
                        </span>
                      )}
                      {job.sponsorship_status && (
                        <span className="rounded-full bg-sky-50 px-2.5 py-0.5 text-sky-700">
                          {job.sponsorship_status}
                        </span>
                      )}
                      {formatPortalAddedEastern(job.first_seen_at) && (
                        <span className="rounded-full bg-slate-50 px-2.5 py-0.5 text-slate-600 border border-slate-200">
                          Added {formatPortalAddedEastern(job.first_seen_at)}
                        </span>
                      )}
                      <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-slate-500">
                        {getJobAgeDays(job)}d ago
                      </span>
                    </div>
                  </div>
                );
              })
            )}
            {filteredJobs.length > visibleLimit && (
              <div className="pt-2 text-center">
                <button
                  type="button"
                  onClick={() => setVisibleLimit((prev) => prev + 100)}
                  className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Show More ({filteredJobs.length - visibleLimit} remaining)
                </button>
              </div>
            )}
          </div>

          <aside className="lg:col-span-1">
            <div className="sticky top-6 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              {selectedJob ? (
                <div className="space-y-4">
                  <div>
                    <h2 className="text-lg font-bold text-slate-900">
                      {sanitizeJobTitle(selectedJob.title)}
                    </h2>
                    <p className="text-xs font-medium text-slate-600">
                      {selectedJob.company} • {selectedJob.location}
                    </p>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    {selectedJob.url && (
                      <a
                        href={selectedJob.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="rounded-xl bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700"
                      >
                        Apply Direct ↗
                      </a>
                    )}
                    <Link
                      href={`/jobs/${buildJobSlug(selectedJob)}`}
                      className="rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      Full Page
                    </Link>
                  </div>

                  <div className="max-h-72 overflow-y-auto whitespace-pre-line border-t border-slate-100 pt-3 text-xs leading-relaxed text-slate-700">
                    {selectedJob.description || "Open full page for complete job description."}
                  </div>

                  <div className="border-t border-slate-100 pt-3">
                    <p className="mb-2 text-xs font-bold text-slate-900">Free-First Skill Courses</p>
                    <ul className="space-y-1.5">
                      {extractJobSkillsAndCourses(
                        sanitizeJobTitle(selectedJob.title),
                        selectedJob.description || "",
                        selectedJob.keywords
                      )
                        .courses.slice(0, 3)
                        .map((c) => (
                          <li key={c.id}>
                            <a
                              href={c.url}
                              target="_blank"
                              rel={c.isAffiliate ? "noopener noreferrer sponsored" : "noopener noreferrer"}
                              className="text-xs text-blue-600 hover:underline"
                            >
                              [{c.isFree ? "Free" : "Partner"}] {c.title} ↗
                            </a>
                          </li>
                        ))}
                    </ul>
                  </div>
                </div>
              ) : (
                <p className="text-sm text-slate-500">
                  Select any role on the left to inspect full details, apply links, and free skill-gap courses here.
                </p>
              )}
            </div>
          </aside>
        </div>
      )}

      {showTrialModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
          <div className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-xl">
            <div className="flex items-start justify-between">
              <div>
                <span className="rounded-full bg-indigo-50 px-3 py-1 text-xs font-semibold text-indigo-700">
                  14-Day Free Trial • Cancel Anytime
                </span>
                <h2 className="mt-2 text-xl font-bold text-slate-900">
                  Unlock Full Multi-Filter Search & Instant Role Alerts
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setShowTrialModal(false)}
                className="text-slate-400 hover:text-slate-600"
              >
                ✕
              </button>
            </div>

            <ul className="mt-4 space-y-2 text-sm text-slate-700">
              <li>✓ Search all {totalActiveCount.toLocaleString()}+ jobs by City, Title, Experience & Posting Age</li>
              <li>✓ Instant & Daily Email/Push notifications when matching jobs post</li>
              <li>✓ 100% Ad-Free workspace + unlimited saved jobs</li>
            </ul>

            <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
              <Link
                href="/pricing?plan=monthly"
                className="rounded-xl border border-slate-200 p-3 text-center hover:border-indigo-500"
              >
                <p className="text-xs font-semibold text-slate-500">Monthly</p>
                <p className="mt-1 text-lg font-bold text-slate-900">$29.99</p>
                <p className="text-[11px] text-slate-500">7-day free trial</p>
              </Link>
              <Link
                href="/pricing?plan=quarterly"
                className="rounded-xl border border-slate-200 p-3 text-center hover:border-indigo-500"
              >
                <p className="text-xs font-semibold text-slate-500">Quarterly</p>
                <p className="mt-1 text-lg font-bold text-slate-900">$69.99</p>
                <p className="text-[11px] text-emerald-600">14-day free trial</p>
              </Link>
              <Link
                href="/pricing?plan=annual"
                className="rounded-xl border-2 border-indigo-600 bg-indigo-50/40 p-3 text-center"
              >
                <p className="text-xs font-semibold text-indigo-700">Annual (Best)</p>
                <p className="mt-1 text-lg font-bold text-slate-900">$149.00</p>
                <p className="text-[11px] text-emerald-700">14-day free trial</p>
              </Link>
            </div>

            <div className="mt-5 flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setShowTrialModal(false)}
                className="rounded-xl px-4 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100"
              >
                Keep Browsing 1 Job at a Time
              </button>
              <Link
                href="/pricing"
                className="rounded-xl bg-indigo-600 px-5 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
              >
                Continue to Trial →
              </Link>
            </div>
          </div>
        </div>
      )}

      {showAlertModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
          <form
            onSubmit={handleSaveAlert}
            className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-slate-900">🔔 Create New Role Alert</h2>
              <button
                type="button"
                onClick={() => setShowAlertModal(false)}
                className="text-slate-400 hover:text-slate-600"
              >
                ✕
              </button>
            </div>
            <p className="mt-1 text-xs text-slate-500">
              We will notify you automatically when new jobs match your current filters.
            </p>

            <div className="mt-4 space-y-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Alert Name</label>
                <input
                  type="text"
                  value={alertName}
                  onChange={(e) => setAlertName(e.target.value)}
                  placeholder="e.g. Remote Snowflake Roles $120k+"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Notification Frequency
                </label>
                <select
                  value={alertFrequency}
                  onChange={(e) => setAlertFrequency(e.target.value as "instant" | "daily")}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value="instant">Instant Alerts (As Soon as Posted)</option>
                  <option value="daily">Daily Morning Digest (8:00 AM)</option>
                </select>
              </div>
            </div>

            {alertFeedback && (
              <p className="mt-3 rounded-lg bg-emerald-50 p-2 text-xs text-emerald-800">
                {alertFeedback}
              </p>
            )}

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowAlertModal(false)}
                className="rounded-xl px-4 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={alertSaving}
                className="rounded-xl bg-indigo-600 px-5 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
              >
                {alertSaving ? "Saving..." : "Save Alert"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

