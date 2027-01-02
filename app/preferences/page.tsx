"use client";

export const dynamic = "force-dynamic";

import React, { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Nav } from "@/components/Nav";
import {
  expandTargetTitles,
  normalizeWorkStatusValue,
  FULL_PREFS_STORAGE_KEY,
  DEFAULT_CONTAINS_KEYWORDS,
  type ExtendedFilterPrefs,
} from "@/lib/titleExpansion";
import { writeStoredPreferences } from "@/lib/unifiedCatalog";
import { INDUSTRY_OPTIONS, normalizeIndustryId, type IndustryId } from "@/lib/industryTaxonomy";

const POPULAR_ROLES = [
  "Project Manager",
  "Technical Program Manager",
  "Product Manager",
  "Software Engineer",
  "Data Analyst",
  "Senior Data Analyst",
  "Analytics Engineer",
  "Data Engineer",
  "Data Scientist",
  "Cloud / DevOps Engineer",
];

const QUICK_CONTAINS_KEYWORDS = [
  "project",
  "program",
  "product",
  "analyst",
  "data",
  "engineer",
  "manager",
  "scrum",
  "sql",
  "cloud",
];

const WORK_MODES = ["remote", "hybrid", "onsite"];

const US_STATE_NAME_TO_CODE: Record<string, string> = {
  alabama: "AL", alaska: "AK", arizona: "AZ", arkansas: "AR", california: "CA",
  colorado: "CO", connecticut: "CT", delaware: "DE", florida: "FL", georgia: "GA",
  hawaii: "HI", idaho: "ID", illinois: "IL", indiana: "IN", iowa: "IA",
  kansas: "KS", kentucky: "KY", louisiana: "LA", maine: "ME", maryland: "MD",
  massachusetts: "MA", michigan: "MI", minnesota: "MN", mississippi: "MS", missouri: "MO",
  montana: "MT", nebraska: "NE", nevada: "NV", "new hampshire": "NH", "new jersey": "NJ",
  "new mexico": "NM", "new york": "NY", "north carolina": "NC", "north dakota": "ND", ohio: "OH",
  oklahoma: "OK", oregon: "OR", pennsylvania: "PA", "rhode island": "RI", "south carolina": "SC",
  "south dakota": "SD", tennessee: "TN", texas: "TX", utah: "UT", vermont: "VT",
  virginia: "VA", washington: "WA", "west virginia": "WV", wisconsin: "WI", wyoming: "WY",
  "district of columbia": "DC", "washington dc": "DC", "washington, dc": "DC", "d.c.": "DC",
};
const VALID_US_STATE_CODES = new Set(Object.values(US_STATE_NAME_TO_CODE));

function normalizeUsStateCode(raw: string): string {
  const s = String(raw || "").trim();
  if (!s) return "";
  const upper = s.toUpperCase();
  if (VALID_US_STATE_CODES.has(upper)) return upper;
  const lower = s.toLowerCase().replace(/\s+/g, " ");
  if (US_STATE_NAME_TO_CODE[lower]) return US_STATE_NAME_TO_CODE[lower];
  const tail = s.match(/,\s*([A-Za-z]{2})$/);
  if (tail && VALID_US_STATE_CODES.has(tail[1].toUpperCase())) return tail[1].toUpperCase();
  return "";
}

export default function PreferencesPage() {
  const router = useRouter();
  const [selectedRoles, setSelectedRoles] = useState<string[]>([]);
  const [customRole, setCustomRole] = useState("");
  const [containsKeywords, setContainsKeywords] = useState<string[]>(DEFAULT_CONTAINS_KEYWORDS);
  const [customKeyword, setCustomKeyword] = useState("");
  const [aiExpansion, setAiExpansion] = useState(true);
  const [selectedModes, setSelectedModes] = useState<string[]>(["remote", "hybrid"]);
  const [minSalary, setMinSalary] = useState(100000);
  const [location, setLocation] = useState("United States");
  const [country, setCountry] = useState<"US" | "GB">("US");
  const [selectedIndustries, setSelectedIndustries] = useState<Exclude<IndustryId, "ALL">[]>([]);
  const [industryDropdownOpen, setIndustryDropdownOpen] = useState(false);
  const [jobType, setJobType] = useState("ALL");
  const [workStatus, setWorkStatus] = useState<string>("ALL");
  const [minScore, setMinScore] = useState(0);
  const [fortune500Only, setFortune500Only] = useState(false);
  const [hideGreenCard, setHideGreenCard] = useState(false);
  const [hideMandatoryMasters, setHideMandatoryMasters] = useState(false);
  const [zone, setZone] = useState<"ALL" | "VA_DMV" | "REMOTE">("ALL");
  const [trackFilter, setTrackFilter] = useState<"ALL" | "ANALYST" | "ENGINEER" | "BI" | "SCIENTIST">("ALL");
  const [yearsExp, setYearsExp] = useState<"ALL" | "0-3" | "3-5" | "5-8" | "8+">("ALL");
  const [freshness, setFreshness] = useState<"ALL" | "NEW" | "24H" | "48H" | "EXPIRING">("ALL");
  const [maxMiles, setMaxMiles] = useState(0);
  const [hideStale30d, setHideStale30d] = useState(false);
  const [showExpiredJobs, setShowExpiredJobs] = useState(false);
  const [hideApplied, setHideApplied] = useState(false);

  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [savedBanner, setSavedBanner] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const expandedPreview = useMemo(
    () => (aiExpansion ? expandTargetTitles(selectedRoles) : selectedRoles),
    [selectedRoles, aiExpansion]
  );

  useEffect(() => {
    async function loadPreferences() {
      try {
        const localRaw = localStorage.getItem(FULL_PREFS_STORAGE_KEY);
        if (localRaw) {
          const lp = JSON.parse(localRaw) as Partial<ExtendedFilterPrefs>;
          if (Array.isArray(lp.target_titles) && lp.target_titles.length > 0) setSelectedRoles(lp.target_titles);
          if (Array.isArray(lp.title_contains_keywords) && lp.title_contains_keywords.length > 0) {
            setContainsKeywords(lp.title_contains_keywords);
          }
          if (Array.isArray(lp.work_modes) && lp.work_modes.length > 0) setSelectedModes(lp.work_modes);
          if (typeof lp.min_salary === "number") setMinSalary(lp.min_salary);
          if (Array.isArray(lp.target_locations) && lp.target_locations[0]) setLocation(lp.target_locations[0]);
          const savedCountry = localStorage.getItem("careerai_country") || lp.country;
          if (savedCountry === "GB" || savedCountry === "UK") setCountry("GB"); else setCountry("US");
          try {
            const rawMulti = localStorage.getItem("careerai_industries");
            const parsedMulti = rawMulti ? JSON.parse(rawMulti) : lp.industries;
            if (Array.isArray(parsedMulti) && parsedMulti.length > 0) {
              const validList = parsedMulti
                .map((x: any) => normalizeIndustryId(String(x)))
                .filter((id: IndustryId): id is Exclude<IndustryId, "ALL"> => id !== "ALL");
              setSelectedIndustries(Array.from(new Set(validList)));
            } else {
              const savedSingle = localStorage.getItem("careerai_industry") || lp.industry;
              const norm = normalizeIndustryId(savedSingle);
              if (norm !== "ALL") setSelectedIndustries([norm]);
            }
          } catch {}
          if (lp.job_type) setJobType(lp.job_type);
          if (lp.work_status) setWorkStatus(normalizeWorkStatusValue(lp.work_status));
          if (typeof lp.min_score === "number") setMinScore(lp.min_score);
          if (typeof lp.fortune_500_only === "boolean") setFortune500Only(lp.fortune_500_only);
          if (typeof lp.hide_green_card === "boolean") setHideGreenCard(lp.hide_green_card);
          if (typeof lp.hide_mandatory_masters === "boolean") setHideMandatoryMasters(lp.hide_mandatory_masters);
          if (lp.zone) setZone(lp.zone);
          if (lp.track_filter) setTrackFilter(lp.track_filter);
          if (lp.years_exp) setYearsExp(lp.years_exp);
          if (lp.freshness) setFreshness(lp.freshness);
          if (typeof lp.max_miles === "number") setMaxMiles(lp.max_miles);
          if (typeof lp.hide_stale_30d === "boolean") setHideStale30d(lp.hide_stale_30d);
          if (typeof lp.show_expired_jobs === "boolean") setShowExpiredJobs(lp.show_expired_jobs);
          if (typeof lp.hide_applied === "boolean") setHideApplied(lp.hide_applied);
          if (typeof lp.ai_title_expansion === "boolean") setAiExpansion(lp.ai_title_expansion);
        }

        const res = await fetch("/api/preferences", { cache: "no-store", credentials: "include" });
        if (res.ok) {
          const data = await res.json();
          if (data?.preferences && data?.source !== "empty") {
            const p = data.preferences;
            if (Array.isArray(p.target_titles) && p.target_titles.length > 0) setSelectedRoles(p.target_titles);
            if (Array.isArray(p.work_modes) && p.work_modes.length > 0) setSelectedModes(p.work_modes);
            if (typeof p.min_salary === "number") setMinSalary(p.min_salary);
            if (Array.isArray(p.target_locations) && p.target_locations[0]) setLocation(p.target_locations[0]);
            if (p.work_status) setWorkStatus(normalizeWorkStatusValue(p.work_status));
            if (typeof p.hide_green_card === "boolean") setHideGreenCard(p.hide_green_card);
          }
        }
      } catch (err) {
        console.warn("Could not load existing preferences:", err);
      } finally {
        setIsLoading(false);
      }
    }
    loadPreferences();
  }, []);

  function toggleRole(role: string) {
    setSelectedRoles((prev) => (prev.includes(role) ? prev.filter((r) => r !== role) : [...prev, role]));
  }

  function addCustomRole(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = customRole.trim();
    if (!trimmed) return;
    if (!selectedRoles.includes(trimmed)) {
      setSelectedRoles((prev) => [...prev, trimmed]);
    }
    setCustomRole("");
  }

  function toggleContainsKeyword(kw: string) {
    const clean = kw.trim().toLowerCase();
    if (!clean) return;
    setContainsKeywords((prev) => (prev.includes(clean) ? prev.filter((k) => k !== clean) : [...prev, clean]));
  }

  function addCustomContainsKeyword(e: React.FormEvent) {
    e.preventDefault();
    const parts = customKeyword
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    if (parts.length === 0) return;
    setContainsKeywords((prev) => Array.from(new Set([...prev, ...parts])));
    setCustomKeyword("");
  }

  function toggleMode(mode: string) {
    setSelectedModes((prev) => (prev.includes(mode) ? prev.filter((m) => m !== mode) : [...prev, mode]));
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (selectedRoles.length === 0 && containsKeywords.length === 0) {
      setError("Please select at least one target role or title keyword.");
      return;
    }

    setIsSaving(true);
    setError(null);

    const normalizedStatus = normalizeWorkStatusValue(workStatus);
    const mergedTitles = Array.from(new Set([...expandedPreview, ...containsKeywords]));

    const fullPayload: ExtendedFilterPrefs = {
      target_titles: selectedRoles,
      expanded_titles: mergedTitles,
      title_contains_keywords: containsKeywords,
      work_modes: selectedModes,
      min_salary: minSalary,
      target_locations: [location],
          country,
          industry: selectedIndustries.length === 1 ? selectedIndustries[0] : "ALL",
          industries: selectedIndustries,
      job_type: jobType,
      work_status: normalizedStatus,
      min_score: minScore,
      fortune_500_only: fortune500Only,
      hide_green_card: hideGreenCard,
      hide_mandatory_masters: hideMandatoryMasters,
      zone,
      track_filter: trackFilter,
      years_exp: yearsExp,
      freshness,
      max_miles: maxMiles,
      hide_stale_30d: hideStale30d,
      show_expired_jobs: showExpiredJobs,
      hide_applied: hideApplied,
      ai_title_expansion: aiExpansion,
    };

    try {
      const derivedStateCode = normalizeUsStateCode(location);
      const derivedPrefStates: string[] = derivedStateCode ? [derivedStateCode] : [];
      writeStoredPreferences({
        ...fullPayload,
        preferred_states: derivedPrefStates,
      } as ExtendedFilterPrefs);
      try {
        const v32 = JSON.parse(localStorage.getItem("careerai_prefs_v32") || "{}");
        localStorage.setItem(
          "careerai_prefs_v32",
          JSON.stringify({ ...v32, preferredStates: derivedPrefStates })
        );
      } catch {}
      setSavedBanner("Preferences saved locally.");

      const res = await fetch("/api/preferences", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          target_titles: mergedTitles,
          work_modes: selectedModes,
          min_salary: minSalary,
          target_locations: [location],
          preferred_states: derivedPrefStates,
          country,
          industry: selectedIndustries.length === 1 ? selectedIndustries[0] : "ALL",
          work_status: normalizedStatus,
          hide_green_card: hideGreenCard,
        }),
      });

      if (!res.ok && res.status !== 401) {
        const d = await res.json().catch(() => ({}));
        throw new Error(d.error || "Failed to save preferences.");
      }

      router.push("/dashboard");
    } catch (err: any) {
      setError(err.message || "Failed to save preferences.");
      setIsSaving(false);
    }
  }

  if (isLoading) {
    return (
      <div className="min-h-screen bg-zinc-50 text-zinc-900">
        <Nav active="/preferences" />
        <main className="max-w-4xl mx-auto px-6 py-20 text-center">
          <div className="h-6 w-6 border-2 border-[#0F766E] border-t-transparent rounded-full animate-spin mx-auto mb-4" />
          <p className="text-sm text-slate-500">Loading your career preferences...</p>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#FAF8F5] text-[#14261E]">
      <Nav active="/preferences" />

      <main className="max-w-4xl mx-auto px-6 py-10 space-y-6">
        <div>
          <p className="font-mono text-xs uppercase tracking-wider text-[#0F766E] font-bold">
            Auto-Applied Home Feed Preferences
          </p>
          <div className="flex flex-wrap items-center gap-2.5 mt-1">
            <h1 className="text-3xl font-extrabold tracking-tight">Career &amp; Filter Preferences</h1>
            <span className="rounded-full bg-[#0F766E] px-2.5 py-0.5 text-xs font-extrabold text-white">v2.3.0 Live</span>
          </div>
          <p className="text-sm text-slate-500 mt-1">
            Every filter and keyword rule here is automatically applied when you open the Home Requisition Hub.
          </p>
        </div>

        {savedBanner && (
          <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-sm text-emerald-200">
            {savedBanner}
          </div>
        )}
        {error && (
          <div className="p-4 bg-rose-50 border border-rose-200 text-rose-700 text-sm rounded-xl">
            {error}
          </div>
        )}

        
        <section className="rounded-2xl border border-slate-800 bg-[#14261E]/80 p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-white">Target Country &amp; Currency</h2>
              <p className="text-xs text-slate-400">
                Choose one country so your feed shows only that country&apos;s jobs and currency ($ for US, £ for UK).
              </p>
            </div>
            <span className="rounded-full border border-[#0F766E]/40 bg-indigo-500/15 px-3 py-1 font-mono text-xs font-semibold text-indigo-200">
              {country === "GB" ? "United Kingdom (GBP £)" : "United States (USD $)"}
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
            <button
              type="button"
              onClick={() => {
                setCountry("US");
                try { localStorage.setItem("careerai_country", "US"); } catch {}
                if (location === "United Kingdom") setLocation("United States");
              }}
              className={`rounded-xl border p-3.5 text-left transition ${country === "US" ? "border-indigo-400 bg-indigo-500/20 text-white" : "border-slate-800 bg-[#14261E] text-slate-300 hover:border-slate-700"}`}
            >
              <div className="text-sm font-bold">United States (US)</div>
              <div className="mt-0.5 text-xs text-slate-400">US roles only · Salaries in USD ($)</div>
            </button>
            <button
              type="button"
              onClick={() => {
                setCountry("GB");
                try { localStorage.setItem("careerai_country", "GB"); } catch {}
                if (location === "United States") setLocation("United Kingdom");
              }}
              className={`rounded-xl border p-3.5 text-left transition ${country === "GB" ? "border-indigo-400 bg-indigo-500/20 text-white" : "border-slate-800 bg-[#14261E] text-slate-300 hover:border-slate-700"}`}
            >
              <div className="text-sm font-bold">United Kingdom (GB)</div>
              <div className="mt-0.5 text-xs text-slate-400">UK roles only · Salaries in GBP (£)</div>
            </button>
          </div>
        </section>

        <section className="rounded-2xl border border-slate-800 bg-[#14261E]/80 p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-white">Target Industries (Multi-Select · {country === "GB" ? "UK" : "US"})</h2>
              <p className="text-xs text-slate-400">
                Select one or more industries from the dropdown to scope your {country === "GB" ? "UK" : "US"} feed, or leave empty for All Industries.
              </p>
            </div>
            <span className="rounded-full border border-emerald-500/40 bg-emerald-500/15 px-3 py-1 font-mono text-xs font-semibold text-emerald-200">
              {selectedIndustries.length === 0
                ? `All Industries · ${country}`
                : `${selectedIndustries.length} Selected · ${country}`}
            </span>
          </div>

          <div className="relative">
            <button
              type="button"
              onClick={() => setIndustryDropdownOpen((prev) => !prev)}
              className="w-full rounded-xl border border-slate-700 bg-[#14261E] px-4 py-2.5 text-left text-sm text-white flex items-center justify-between hover:border-indigo-400 transition"
            >
              <span>
                {selectedIndustries.length === 0
                  ? "Select industries (All Industries active)..."
                  : selectedIndustries
                      .map((id) => INDUSTRY_OPTIONS.find((o) => o.id === id)?.shortLabel || id)
                      .join(", ")}
              </span>
              <span className="text-xs text-slate-400">{industryDropdownOpen ? "▲" : "▼"}</span>
            </button>

            {industryDropdownOpen && (
              <div className="mt-2 rounded-xl border border-slate-700 bg-[#14261E] p-2 space-y-1 shadow-xl">
                <div className="flex items-center justify-between px-2 py-1 border-b border-slate-800 text-[11px]">
                  <button
                    type="button"
                    onClick={() => {
                      const allIds = INDUSTRY_OPTIONS.filter((o) => o.id !== "ALL").map(
                        (o) => o.id as Exclude<IndustryId, "ALL">
                      );
                      setSelectedIndustries(allIds);
                      try {
                        localStorage.setItem("careerai_industries", JSON.stringify(allIds));
                        localStorage.setItem("careerai_industry", "ALL");
                      } catch {}
                    }}
                    className="text-indigo-300 hover:underline font-semibold"
                  >
                    Select All
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedIndustries([]);
                      try {
                        localStorage.setItem("careerai_industries", JSON.stringify([]));
                        localStorage.setItem("careerai_industry", "ALL");
                      } catch {}
                    }}
                    className="text-slate-400 hover:text-white"
                  >
                    Clear (All Industries)
                  </button>
                </div>

                {INDUSTRY_OPTIONS.filter((o) => o.id !== "ALL").map((opt) => {
                  const typedId = opt.id as Exclude<IndustryId, "ALL">;
                  const checked = selectedIndustries.includes(typedId);
                  return (
                    <label
                      key={opt.id}
                      className="flex items-start gap-2.5 rounded-lg px-2.5 py-2 hover:bg-[#14261E] cursor-pointer text-xs"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => {
                          setSelectedIndustries((prev) => {
                            const next = prev.includes(typedId)
                              ? prev.filter((x) => x !== typedId)
                              : [...prev, typedId];
                            try {
                              localStorage.setItem("careerai_industries", JSON.stringify(next));
                              localStorage.setItem("careerai_industry", next.length === 1 ? next[0] : "ALL");
                            } catch {}
                            return next;
                          });
                        }}
                        className="mt-0.5 rounded border-slate-600 text-[#0F766E] focus:ring-[#0F766E]"
                      />
                      <div>
                        <div className="font-semibold text-white">{opt.shortLabel}</div>
                        <div className="text-[11px] text-slate-400">{opt.sampleRoles.join(" · ")}</div>
                      </div>
                    </label>
                  );
                })}
              </div>
            )}
          </div>

          {selectedIndustries.length > 0 && (
            <div className="flex flex-wrap gap-1.5 pt-1">
              {selectedIndustries.map((id) => {
                const label = INDUSTRY_OPTIONS.find((o) => o.id === id)?.shortLabel || id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => {
                      setSelectedIndustries((prev) => {
                        const next = prev.filter((x) => x !== id);
                        try {
                          localStorage.setItem("careerai_industries", JSON.stringify(next));
                          localStorage.setItem("careerai_industry", next.length === 1 ? next[0] : "ALL");
                        } catch {}
                        return next;
                      });
                    }}
                    className="rounded-full bg-indigo-500/20 border border-indigo-400/40 px-2.5 py-1 text-[11px] font-semibold text-indigo-200 hover:bg-indigo-500/30"
                  >
                    {label} ×
                  </button>
                );
              })}
            </div>
          )}
        </section>
        <form onSubmit={handleSave} className="space-y-6">
          <div className="p-6 bg-white border-2 border-indigo-200 rounded-2xl shadow-xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-xs font-bold uppercase tracking-wider text-[#115E59]">
                  Always Show Jobs Containing Title Words (OR Match)
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Any requisition whose job title contains any word below (such as <strong>analyst</strong> or <strong>data</strong>) will always appear in your feed even when Show All Roles is turned off.
                </p>
              </div>
              <span className="rounded-full bg-indigo-50 border border-indigo-200 px-2.5 py-1 text-[11px] font-bold text-[#115E59]">
                {containsKeywords.length} active word{containsKeywords.length === 1 ? "" : "s"}
              </span>
            </div>

            <div className="flex flex-wrap gap-2">
              {QUICK_CONTAINS_KEYWORDS.map((kw) => {
                const active = containsKeywords.includes(kw);
                return (
                  <button
                    key={kw}
                    type="button"
                    onClick={() => toggleContainsKeyword(kw)}
                    className={
                      active
                        ? "px-3 py-1.5 rounded-xl text-xs font-bold border transition-colors bg-[#0F766E] text-white border-[#0F766E]"
                        : "px-3 py-1.5 rounded-xl text-xs font-bold border transition-colors bg-[#FAF8F5] border-slate-200 text-slate-700 hover:bg-[#FAF8F5]"
                    }
                  >
                    *{kw}* {active && "✓"}
                  </button>
                );
              })}
              {containsKeywords
                .filter((kw) => !QUICK_CONTAINS_KEYWORDS.includes(kw))
                .map((kw) => (
                  <button
                    key={kw}
                    type="button"
                    onClick={() => toggleContainsKeyword(kw)}
                    className="px-3 py-1.5 rounded-xl text-xs font-bold border bg-[#0F766E] text-white border-[#0F766E]"
                  >
                    *{kw}* ✓
                  </button>
                ))}
            </div>

            <div className="flex gap-2">
              <input
                type="text"
                placeholder="Add title words separated by commas (e.g., analyst, data, reporting, sql)..."
                value={customKeyword}
                onChange={(e) => setCustomKeyword(e.target.value)}
                className="flex-1 px-4 py-2 text-sm bg-[#FAF8F5] border border-slate-200 rounded-xl"
              />
              <button
                type="button"
                onClick={addCustomContainsKeyword}
                className="px-4 py-2 bg-[#0F766E] text-white hover:bg-[#115E59] rounded-xl text-xs font-bold"
              >
                Add Word
              </button>
            </div>
          </div>

          <div className="p-6 bg-white border border-slate-200 rounded-2xl shadow-xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Target Job Titles &amp; Role Families
              </h2>
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#115E59] cursor-pointer">
                <input
                  type="checkbox"
                  checked={aiExpansion}
                  onChange={(e) => setAiExpansion(e.target.checked)}
                  className="rounded border-indigo-300 text-[#0F766E] focus:ring-[#0F766E]"
                />
                AI Smart Title Expansion (Auto-include related roles)
              </label>
            </div>

            <div className="flex flex-wrap gap-2">
              {POPULAR_ROLES.map((role) => {
                const active = selectedRoles.includes(role);
                return (
                  <button
                    key={role}
                    type="button"
                    onClick={() => toggleRole(role)}
                    className={
                      active
                        ? "px-3.5 py-2 rounded-xl text-xs font-bold border transition-colors bg-[#0F766E] text-white border-[#0F766E]"
                        : "px-3.5 py-2 rounded-xl text-xs font-bold border transition-colors bg-[#FAF8F5] border-slate-200 text-slate-700 hover:bg-[#FAF8F5]"
                    }
                  >
                    {role} {active && "✓"}
                  </button>
                );
              })}
            </div>

            <div className="flex gap-2">
              <input
                type="text"
                placeholder="Add exact title (e.g., Lead Data Analyst, Snowflake Architect)..."
                value={customRole}
                onChange={(e) => setCustomRole(e.target.value)}
                className="flex-1 px-4 py-2 text-sm bg-[#FAF8F5] border border-slate-200 rounded-xl"
              />
              <button
                type="button"
                onClick={addCustomRole}
                className="px-4 py-2 bg-[#14261E] text-white hover:bg-slate-800 rounded-xl text-xs font-bold"
              >
                Add
              </button>
            </div>

            {aiExpansion && expandedPreview.length > selectedRoles.length && (
              <div className="rounded-xl border border-indigo-100 bg-indigo-50/60 p-3 text-xs text-indigo-900">
                <span className="font-bold">AI Auto-Included ({expandedPreview.length} titles): </span>
                <span className="text-[#115E59]">{expandedPreview.join(", ")}</span>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div className="p-6 bg-white border border-slate-200 rounded-2xl shadow-xs space-y-4">
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500">Location &amp; Country</h2>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Country Scope</label>
                <select value={country} onChange={(e) => { const next = e.target.value === "GB" ? "GB" : "US"; setCountry(next); try { localStorage.setItem("careerai_country", next); } catch {} }} className="w-full px-3 py-2 text-sm bg-[#FAF8F5] border border-slate-200 rounded-xl">
                  <option value="US">United States (US · USD $)</option>
                  <option value="GB">United Kingdom (GB · GBP £)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Preferred City / State</label>
                <input
                  type="text"
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  placeholder="e.g., Virginia Beach, VA or Remote"
                  className="w-full px-3 py-2 text-sm bg-[#FAF8F5] border border-slate-200 rounded-xl"
                />
              </div>
            </div>

            <div className="p-6 bg-white border border-slate-200 rounded-2xl shadow-xs space-y-4">
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500">Employment &amp; Sponsorship</h2>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Employment Type</label>
                <select value={jobType} onChange={(e) => setJobType(e.target.value)} className="w-full px-3 py-2 text-sm bg-[#FAF8F5] border border-slate-200 rounded-xl">
                  <option value="ALL">All Employment Types</option>
                  <option value="Full-time">Full-time</option>
                  <option value="Contract">Contract</option>
                  <option value="Part-time">Part-time</option>
                  <option value="Internship">Internship</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Visa Sponsorship &amp; Authorization</label>
                <select value={workStatus} onChange={(e) => setWorkStatus(e.target.value)} className="w-full px-3 py-2 text-sm bg-[#FAF8F5] border border-slate-200 rounded-xl">
                  <option value="ALL">All Sponsorship Statuses (Any)</option>
                  <option value="SPONSORSHIP_FRIENDLY">Sponsorship Friendly (H1B / OPT / Visa)</option>
                  <option value="NOT_SPECIFIED">Not Specified (Open / Standard US)</option>
                  <option value="GC_OR_CITIZEN_REQ">Requires Green Card / US Citizenship</option>
                </select>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div className="p-6 bg-white border border-slate-200 rounded-2xl shadow-xs space-y-4">
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500">Minimum Base Salary</h2>
              <div className="flex items-baseline gap-2">
                <span className="text-2xl font-extrabold font-mono text-[#14261E]">{"$" + minSalary.toLocaleString()}</span>
                <span className="text-xs text-slate-400">/ year</span>
              </div>
              <input
                type="range"
                min="0"
                max="250000"
                step="10000"
                value={minSalary}
                onChange={(e) => setMinSalary(Number(e.target.value))}
                className="w-full accent-indigo-600 cursor-pointer"
              />
            </div>

            <div className="p-6 bg-white border border-slate-200 rounded-2xl shadow-xs space-y-4">
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500">Work Mode &amp; Min Fit Score</h2>
              <div className="flex gap-2">
                {WORK_MODES.map((mode) => {
                  const active = selectedModes.includes(mode);
                  return (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => toggleMode(mode)}
                      className={
                        active
                          ? "flex-1 py-2 capitalize rounded-xl text-xs font-bold border transition bg-[#14261E] text-white border-slate-900"
                          : "flex-1 py-2 capitalize rounded-xl text-xs font-bold border transition bg-[#FAF8F5] border-slate-200 text-slate-600"
                      }
                    >
                      {mode}
                    </button>
                  );
                })}
              </div>
              <div className="grid grid-cols-4 gap-1.5">
                {[{ val: 0, label: "All Scores" }, { val: 75, label: "75%+" }, { val: 85, label: "85%+" }, { val: 90, label: "90%+" }].map((s) => (
                  <button
                    key={s.val}
                    type="button"
                    onClick={() => setMinScore(s.val)}
                    className={
                      minScore === s.val
                        ? "rounded-lg bg-emerald-700 py-1.5 text-xs font-bold text-white"
                        : "rounded-lg border border-slate-200 bg-[#FAF8F5] py-1.5 text-xs font-semibold text-slate-700"
                    }
                  >
                    {s.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="p-6 bg-white border border-slate-200 rounded-2xl shadow-xs space-y-3">
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500">Eligibility &amp; Feed Quality Filters</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
              <button type="button" onClick={() => setFortune500Only((p) => !p)} className={fortune500Only ? "text-left rounded-xl bg-amber-600 px-3.5 py-2.5 font-bold text-white" : "text-left rounded-xl border border-slate-200 bg-[#FAF8F5] px-3.5 py-2.5 font-semibold text-slate-700"}>
                {fortune500Only ? "✓ Fortune 500 Only" : "Fortune 500 Only"}
              </button>
              <button type="button" onClick={() => setHideGreenCard((p) => !p)} className={hideGreenCard ? "text-left rounded-xl bg-[#0F766E] px-3.5 py-2.5 font-bold text-white" : "text-left rounded-xl border border-slate-200 bg-[#FAF8F5] px-3.5 py-2.5 font-semibold text-slate-700"}>
                {hideGreenCard ? "✓ No GC / Clearance Required" : "No GC / Clearance Required"}
              </button>
              <button type="button" onClick={() => setHideMandatoryMasters((p) => !p)} className={hideMandatoryMasters ? "text-left rounded-xl bg-[#0F766E] px-3.5 py-2.5 font-bold text-white" : "text-left rounded-xl border border-slate-200 bg-[#FAF8F5] px-3.5 py-2.5 font-semibold text-slate-700"}>
                {hideMandatoryMasters ? "✓ No Master's Required" : "No Master's Required"}
              </button>
              <button type="button" onClick={() => setHideApplied((p) => !p)} className={hideApplied ? "text-left rounded-xl bg-[#14261E] px-3.5 py-2.5 font-bold text-white" : "text-left rounded-xl border border-slate-200 bg-[#FAF8F5] px-3.5 py-2.5 font-semibold text-slate-700"}>
                {hideApplied ? "✓ Hide Already Applied Jobs" : "Hide Already Applied Jobs"}
              </button>
              <button type="button" onClick={() => setHideStale30d((p) => !p)} className={hideStale30d ? "text-left rounded-xl bg-[#14261E] px-3.5 py-2.5 font-bold text-white" : "text-left rounded-xl border border-slate-200 bg-[#FAF8F5] px-3.5 py-2.5 font-semibold text-slate-700"}>
                {hideStale30d ? "✓ Hide Stale (>30 Days)" : "Hide Stale (>30 Days)"}
              </button>
              <button type="button" onClick={() => setShowExpiredJobs((p) => !p)} className={showExpiredJobs ? "text-left rounded-xl bg-amber-700 px-3.5 py-2.5 font-bold text-white" : "text-left rounded-xl border border-slate-200 bg-[#FAF8F5] px-3.5 py-2.5 font-semibold text-slate-700"}>
                {showExpiredJobs ? "✓ Include Expired Jobs" : "Include Expired Jobs"}
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-3 border-t border-slate-100">
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">Role Track</label>
                <select value={trackFilter} onChange={(e) => setTrackFilter(e.target.value as any)} className="w-full px-3 py-2 text-xs bg-[#FAF8F5] border border-slate-200 rounded-xl">
                  <option value="ALL">All Tracks</option>
                  <option value="ANALYST">Data Analyst</option>
                  <option value="ENGINEER">Data / Analytics Eng</option>
                  <option value="BI">BI / Reporting</option>
                  <option value="SCIENTIST">Data Scientist / ML</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">Geographic Zone</label>
                <select value={zone} onChange={(e) => setZone(e.target.value as any)} className="w-full px-3 py-2 text-xs bg-[#FAF8F5] border border-slate-200 rounded-xl">
                  <option value="ALL">All Zones</option>
                  <option value="VA_DMV">VA / DMV Metro</option>
                  <option value="REMOTE">Remote US</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">Years of Experience</label>
                <select value={yearsExp} onChange={(e) => setYearsExp(e.target.value as any)} className="w-full px-3 py-2 text-xs bg-[#FAF8F5] border border-slate-200 rounded-xl">
                  <option value="ALL">Any Experience</option>
                  <option value="0-3">0–3 Years</option>
                  <option value="3-5">3–5 Years</option>
                  <option value="5-8">5–8 Years</option>
                  <option value="8+">8+ Years</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">Posted Freshness</label>
                <select value={freshness} onChange={(e) => setFreshness(e.target.value as any)} className="w-full px-3 py-2 text-xs bg-[#FAF8F5] border border-slate-200 rounded-xl">
                  <option value="ALL">Any Time</option>
                  <option value="NEW">New Today</option>
                  <option value="24H">Last 24 Hours</option>
                  <option value="48H">Last 48 Hours</option>
                  <option value="EXPIRING">Expiring Soon</option>
                </select>
              </div>
            </div>
          </div>

          <button
            type="submit"
            disabled={isSaving}
            className="w-full py-4 bg-[#0F766E] hover:bg-[#115E59] disabled:opacity-50 text-white font-bold rounded-xl shadow-sm transition text-sm"
          >
            {isSaving ? "Saving & Applying Filters..." : "Save & Auto-Apply Preferences to Home Feed →"}
          </button>
        </form>
      </main>
    </div>
  );
}
