"use client";
import { annualizeSalaryDisplay } from "@/lib/salaryNormalizer";
function formatJobSalary(raw: any, job: any): string {
  let out = formatJobSalaryRaw(raw, job)
    .replace(/\s+to\s+/gi, " - ")
    .replace(/\s*(?:annually|per\s+year|\/\s*yr|\/\s*year)\b/gi, "")
    .replace(/(\$[0-9,]+(?:\s*[kK])?)\s*([-–—])\s*([0-9][0-9,]+(?:\s*[kK])?)/g, (_, a, d, b) => a + " " + d + " $" + b)
    .replace(/(£[0-9,]+(?:\s*[kK])?)\s*([-–—])\s*([0-9][0-9,]+(?:\s*[kK])?)/g, (_, a, d, b) => `${a} ${d} £${b}`)
    .replace(/([£$])\s*(\d+(?:\.\d+)?)\s*[kK]\b/g, (_, sym, n) => `${sym}${Math.round(Number(n) * 1000).toLocaleString("en-US")}`)
    .replace(/\s{2,}/g, " ")
    .trim();
  if (/^[£$]?\s*0+(?:\.0+)?(?:\s*[-–—]\s*[£$]?\s*0+(?:\.0+)?)?$/i.test(out)) {
    return "Salary Not Disclosed";
  }
  return annualizeSalaryDisplay(out, job).display;
}

function formatJobSalaryRaw(raw: any, job: any): string {
  const s = String(raw || "").replace(/\s*[\r\n]+\s*/g, " ").trim();
  if (!s) return "Salary Not Disclosed";
  if (/^(salary\s+not\s+disclosed|not\s+available|not\s+specified|n\/a|none|—|-)$/i.test(s)) return s;
  const loc = String(job?.location || "").toLowerCase();
  const cc = String(job?.country_code || "").trim().toUpperCase();
  const isUk = cc === "GB" || cc === "UK" || (!/\bukraine\b/i.test(loc) && /\b(united kingdom|\buk\b|london|manchester|edinburgh|birmingham|bristol|leeds|glasgow|cambridge|oxford|england|scotland|wales)\b/i.test(loc));
  const sym = isUk ? "£" : "$";
  const badUpperRe = new RegExp("([£$][\\d,]+(?:\\.\\d+)?(?:\\s*[kK])?)\\s*(?:[-–—]|to)\\s*[£$]?((?<![0-9.,])(?:[1-9]|[1-9][0-9]|[1-9][0-9]{2})(?![0-9.,kKmM]))(?:\\.00)?\\b", "gi");
  let out = s.replace(isUk ? /\$/g : /£/g, sym).replace(badUpperRe, "$1+");
  if (/^\d/.test(out)) out = sym + out;
  out = out.replace(/\s*(?:[-–—]|to)\s*[£$]?3(?:\.00)?\b/gi, "+");
  return /^[£$]0\s*-\s*[£$]0$/.test(out) ? "Salary Not Disclosed" : out;
}

import React, { useMemo, useState } from "react";
import { formatEmployerName, formatJobTitle, formatJobLocation, resolveCleanWorkMode } from "@/lib/formatJobDisplay";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { FormattedJobDescription } from "./FormattedJobDescription";

export interface SplitPaneJobItem {
  job: any;
  fit: {
    score: number;
    salaryLabel: string;
    workStatus: string;
    workStatusText: string;
    isFortune500?: boolean;
    distanceLabel?: string | null;
    highlights: string[];
    formattedBlocks?: string[];
    dates: { postedDate: string; verifiedDate: string; closingDate: string };
  };
}

interface SplitPaneCommandViewProps {
  items: SplitPaneJobItem[];
  totalFilteredCount: number;
  visibleLimit: number;
  onLoadMore: () => void;
  selectedId: string | null;
  onSelectJob: (item: SplitPaneJobItem) => void;
  activeItem: SplitPaneJobItem | null;
  appliedMap: Record<string, boolean>;
  onToggleApplied: (job: any, workStatusText: string) => void;
  onRecordApplyClick: (job: any, workStatusText: string) => void;
  onOpenResumeModal: () => void;
  resolveWorkMode: (job: any) => string;
  resolveJobType: (job: any) => string;
  formatReqBadge: (reqId?: string | null) => string | null;
  formatAddedTime: (firstSeenAt?: string | null) => string | null;
  viewCountsById: Record<string, number>;
  hydratingJobId: string | null;
  unavailableJobIds: Record<string, boolean>;
  onMarkJobClosed: (jobId: string) => void;
  onResetFilters: () => void;
  zone?: "ALL" | "VA_DMV" | "REMOTE";
  setZone?: (v: any) => void;
  workMode?: "ALL" | "Remote" | "Hybrid" | "On-site";
  setWorkMode?: (v: any) => void;
  jobTypeFilter?: string;
  setJobTypeFilter?: (v: any) => void;
  minScore?: number;
  setMinScore?: (v: number) => void;
  workStatus?: string;
  setWorkStatus?: (v: any) => void;
  fortune500Only?: boolean;
  setFortune500Only?: React.Dispatch<React.SetStateAction<boolean>>;
  freshnessFilter?: string;
  setFreshnessFilter?: React.Dispatch<React.SetStateAction<any>>;
  hideGreenCard?: boolean;
  setHideGreenCard?: React.Dispatch<React.SetStateAction<boolean>>;
  hideMandatoryMasters?: boolean;
  setHideMandatoryMasters?: React.Dispatch<React.SetStateAction<boolean>>;
  hideApplied?: boolean;
  setHideApplied?: React.Dispatch<React.SetStateAction<boolean>>;
  showExpiredJobs?: boolean;
  setShowExpiredJobs?: React.Dispatch<React.SetStateAction<boolean>>;
  countryFilter?: string;
  setCountryFilter?: React.Dispatch<React.SetStateAction<string>>;
  bypassTitleScope?: boolean;
  onToggleTitleScope?: () => void;
}

function cleanDisplayDate(val?: string | null): string {
  if (!val) return "Verified Open";
  const t = String(val).trim();
  return !t || /greenhouse|lever|ashby|workday|smartrecruiters|icims|live/i.test(t) ? "Verified Open" : t;
}

function cleanDescriptionText(raw?: string | null): string {
  if (!raw) return "";
  let pre = String(raw)
    .replace(/\[?\s*data:image\/[a-z0-9+.-]+;base64,[A-Za-z0-9+/=\s]{16,}\s*\]?/gi, " ");
  for (let p = 0; p < 2; p++) {
    pre = pre
      .replace(/&#x([0-9a-f]{2,6});/gi, (_, h) => {
        const cp = parseInt(h, 16);
        return cp === 160 ? " " : cp >= 32 && cp <= 0x10ffff ? String.fromCodePoint(cp) : " ";
      })
      .replace(/&#(\d{2,6});/g, (_, d) => {
        const cp = parseInt(d, 10);
        return cp === 160 ? " " : cp >= 32 && cp <= 0x10ffff ? String.fromCodePoint(cp) : " ";
      })
      .replace(/&rsquo;|&lsquo;/gi, "'")
      .replace(/&rdquo;|&ldquo;/gi, '"')
      .replace(/&hellip;/gi, "...")
      .replace(/&middot;/gi, "·")
      .replace(/&reg;/gi, "®")
      .replace(/&trade;/gi, "™")
      .replace(/&copy;/gi, "©");
  }
  pre = pre
    .replace(/[\u200B-\u200D\uFEFF\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "")
    .replace(/[\u00A0\u202F\u2007]/g, " ")
    .replace(/([\$£€]\d[\d,.]*)\s*\n\s*[-–—]\s*([\$£€]?\d[\d,.]*)/g, "$1 - $2");
  return pre
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>|<\/div>|<\/li>|<\/h[1-6]>/gi, "\n")
    .replace(/<li[^>]*>/gi, "• ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, String.fromCharCode(34))
    .replace(/&#39;/g, "'")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function companyInitials(company?: string): string {
  const w = String(company || "CO").trim().split(/\s+/).filter(Boolean);
  return w.length === 1 ? w[0].slice(0, 2).toUpperCase() : (w[0][0] + w[1][0]).toUpperCase();
}


const US_STATE_NAMES: Array<[RegExp, string]> = [
  [/\bwest\s+virginia\b/gi, "WV"],
  [/\bdistrict\s+of\s+columbia\b|\bwashington,?\s*d\.?c\.?\b/gi, "DC"],
  [/\bnorth\s+carolina\b/gi, "NC"], [/\bsouth\s+carolina\b/gi, "SC"],
  [/\bnorth\s+dakota\b/gi, "ND"], [/\bsouth\s+dakota\b/gi, "SD"],
  [/\bnew\s+hampshire\b/gi, "NH"], [/\bnew\s+jersey\b/gi, "NJ"],
  [/\bnew\s+mexico\b/gi, "NM"], [/\bnew\s+york\b/gi, "NY"],
  [/\brhode\s+island\b/gi, "RI"],
  [/\balabama\b/gi, "AL"], [/\balaska\b/gi, "AK"], [/\barizona\b/gi, "AZ"],
  [/\barkansas\b/gi, "AR"], [/\bcalifornia\b/gi, "CA"], [/\bcolorado\b/gi, "CO"],
  [/\bconnecticut\b/gi, "CT"], [/\bdelaware\b/gi, "DE"], [/\bflorida\b/gi, "FL"],
  [/\bgeorgia\b/gi, "GA"], [/\bhawaii\b/gi, "HI"], [/\bidaho\b/gi, "ID"],
  [/\billinois\b/gi, "IL"], [/\bindiana\b/gi, "IN"], [/\biowa\b/gi, "IA"],
  [/\bkansas\b/gi, "KS"], [/\bkentucky\b/gi, "KY"], [/\blouisiana\b/gi, "LA"],
  [/\bmaine\b/gi, "ME"], [/\bmaryland\b/gi, "MD"], [/\bmassachusetts\b/gi, "MA"],
  [/\bmichigan\b/gi, "MI"], [/\bminnesota\b/gi, "MN"], [/\bmississippi\b/gi, "MS"],
  [/\bmissouri\b/gi, "MO"], [/\bmontana\b/gi, "MT"], [/\bnebraska\b/gi, "NE"],
  [/\bnevada\b/gi, "NV"], [/\bohio\b/gi, "OH"], [/\boklahoma\b/gi, "OK"],
  [/\boregon\b/gi, "OR"], [/\bpennsylvania\b/gi, "PA"], [/\btennessee\b/gi, "TN"],
  [/\btexas\b/gi, "TX"], [/\butah\b/gi, "UT"], [/\bvermont\b/gi, "VT"],
  [/\bvirginia\b/gi, "VA"], [/\bwashington\b/gi, "WA"], [/\bwisconsin\b/gi, "WI"],
  [/\bwyoming\b/gi, "WY"],
];

const US_MAJOR_CITY_STATES: Array<[RegExp, string]> = [
  [/\b(san\s+francisco|menlo\s+park|foster\s+city|santa\s+clara|san\s+ramon|beverly\s+hills|los\s+angeles|san\s+diego|san\s+jose|palo\s+alto|mountain\s+view|sunnyvale)\b/i, "CA"],
  [/\b(new\s+york\s+city|manhattan|brooklyn)\b/i, "NY"],
  [/\b(chicago)\b/i, "IL"],
  [/\b(seattle|bellevue|redmond)\b/i, "WA"],
  [/\b(boston|cambridge)\b/i, "MA"],
  [/\b(austin|dallas|houston|westlake|plano)\b/i, "TX"],
  [/\b(mclean|sterling|reston|arlington|richmond|virginia\s+beach|herndon|tysons)\b/i, "VA"],
  [/\b(rockville|bethesda|baltimore|columbia)\b/i, "MD"],
  [/\b(philadelphia|pittsburgh)\b/i, "PA"],
  [/\b(atlanta)\b/i, "GA"],
  [/\b(denver|boulder)\b/i, "CO"],
  [/\b(scottsdale|phoenix)\b/i, "AZ"],
  [/\b(miami|tampa|orlando|lake\s+mary)\b/i, "FL"],
  [/\b(raleigh|charlotte|durham)\b/i, "NC"],
  [/\b(newark|jersey\s+city|lyndhurst|hoboken)\b/i, "NJ"],
  [/\b(madison|milwaukee)\b/i, "WI"],
  [/\b(minneapolis)\b/i, "MN"],
  [/\b(salt\s+lake\s+city|lehi)\b/i, "UT"],
];

const US_STATE_CODE_RX = /\b(AL|AK|AZ|AR|CA|CO|CT|DE|FL|GA|HI|ID|IL|IN|IA|KS|KY|LA|ME|MD|MA|MI|MN|MS|MO|MT|NE|NV|NH|NJ|NM|NY|NC|ND|OH|OK|OR|PA|RI|SC|SD|TN|TX|UT|VT|VA|WA|WV|WI|WY|DC)\b/g;

function extractItemStates(job: any): { states: string[]; isAllStates: boolean } {
  const raw = [job?.state, job?.location, job?.city].filter(Boolean).join(" ; ");
  const found = new Set<string>();
  let scrub = raw;
  for (const [rx, code] of US_STATE_NAMES) {
    if (rx.test(scrub)) {
      found.add(code);
      scrub = scrub.replace(rx, " ");
    }
  }
  for (const m of scrub.matchAll(US_STATE_CODE_RX)) {
    found.add(m[1]);
  }
  for (const [rx, code] of US_MAJOR_CITY_STATES) {
    if (rx.test(raw)) found.add(code);
  }
  const explicitAll = /\b(all\s+states|nationwide|us[-\s]?wide|anywhere\s+in\s+(?:the\s+)?u\.?s\.?|multiple\s+locations|\d+\s+locations|in-office)\b/i.test(raw);
  const implicitAll =
    found.size === 0 &&
    (!raw.trim() ||
      /\b(united\s+states|usa|u\.s\.a?\.?|remote)\b/i.test(raw) ||
      String(job?.work_mode || "").toLowerCase().includes("remote"));
  return { states: Array.from(found), isAllStates: explicitAll || implicitAll };
}

export default function SplitPaneCommandView(props: SplitPaneCommandViewProps) {
  const {
    items, totalFilteredCount, visibleLimit, onLoadMore, selectedId, onSelectJob,
    activeItem, appliedMap, onToggleApplied, onRecordApplyClick, onOpenResumeModal,
    resolveWorkMode, resolveJobType, formatReqBadge, formatAddedTime, viewCountsById,
    hydratingJobId, onResetFilters, zone = "ALL", setZone, workMode = "ALL", setWorkMode,
    jobTypeFilter = "ALL", setJobTypeFilter, minScore = 0, setMinScore, workStatus = "ALL",
    setWorkStatus, fortune500Only = false, setFortune500Only, freshnessFilter = "ALL",
    setFreshnessFilter, hideGreenCard = false, setHideGreenCard, hideMandatoryMasters = false,
    setHideMandatoryMasters, hideApplied = false, setHideApplied,
    showExpiredJobs = false, setShowExpiredJobs,
    countryFilter = "ALL", setCountryFilter,
    bypassTitleScope = false, onToggleTitleScope
  } = props;

  const router = useRouter();
  const [sidebarOpen, setSidebarOpen] = useState<boolean>(true);
  const [selectedStates, setSelectedStates] = useState<string[]>([]);
  const [mobileDetailOpen, setMobileDetailOpen] = useState<boolean>(false);
  const [isDesktopViewport, setIsDesktopViewport] = useState<boolean>(true);
  React.useEffect(() => {
    const syncViewport = () => setIsDesktopViewport(window.innerWidth >= 1024);
    syncViewport();
    if (window.innerWidth < 1024) setSidebarOpen(false);
    window.addEventListener("resize", syncViewport);
    return () => window.removeEventListener("resize", syncViewport);
  }, []);
  const [feedSort, setFeedSort] = useState<"PREFS" | "POPULAR" | "NEW">("NEW");
  const [sidebarTitleFilter, setSidebarTitleFilter] = useState("");
  const [sidebarLocationFilter, setSidebarLocationFilter] = useState("");
  const [sidebarMinSalary, setSidebarMinSalary] = useState(0);
  const baselineViewCountsRef = React.useRef<Record<string, number>>({});
  for (const it of items) {
    const jid = it?.job?.id;
    if (jid && baselineViewCountsRef.current[jid] === undefined) {
      baselineViewCountsRef.current[jid] = Number(viewCountsById[jid] ?? it.job.view_count ?? 0);
    }
  }

  const [hydratedById, setHydratedById] = useState<Record<string, { description?: string; salary_range?: string | null; sponsorship_code?: string | null; sponsorship_status?: string | null; state?: string | null; job_type?: string | null; work_mode?: string | null; closed?: boolean }>>({});
  const availableStates = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const it of items) {
      const { states } = extractItemStates(it.job);
      for (const st of states) counts[st] = (counts[st] || 0) + 1;
    }
    return Object.entries(counts).sort((a, b) => a[0].localeCompare(b[0]));
  }, [items]);

  const sortedItems = useMemo(() => {
    const tq = sidebarTitleFilter.trim().toLowerCase();
    const lq = sidebarLocationFilter.trim().toLowerCase();
    let base = items;
    if (tq) base = base.filter(({ job }) => (job.title || "").toLowerCase().includes(tq) || (job.company || "").toLowerCase().includes(tq));
    if (lq) base = base.filter(({ job }) => (job.location || "").toLowerCase().includes(lq) || (job.city || "").toLowerCase().includes(lq) || (job.state || "").toLowerCase().includes(lq));
    if (sidebarMinSalary > 0) base = base.filter(({ job, fit }) => { const raw = String(job.salary_range || fit.salaryLabel || ""); const nums = (raw.match(/\d{2,3}(?:,\d{3})+|\d{2,3}k/gi) || []).map(x => Number(x.replace(/[^0-9]/g, "")) * (x.toLowerCase().endsWith("k") ? 1000 : 1)); const maxSal = nums.length ? Math.max(...nums) : 0; return maxSal >= sidebarMinSalary * 1000; });
    if (selectedStates.length > 0) {
      const wanted = new Set(selectedStates);
      base = base.filter(({ job }) => {
        const info = extractItemStates(job);
        if (info.isAllStates) return true;
        return info.states.some((st) => wanted.has(st));
      });
    }
    const itemsToSort = base;
    if (feedSort === "POPULAR") {
      return [...itemsToSort].sort((a, b) => ((baselineViewCountsRef.current[b.job.id] ?? Number(b.job.view_count || 0)) - (baselineViewCountsRef.current[a.job.id] ?? Number(a.job.view_count || 0))) || b.fit.score - a.fit.score);
    }
    if (feedSort === "NEW") {
      return [...itemsToSort].sort((a, b) => (new Date(b.job.first_seen_at || 0).getTime() - new Date(a.job.first_seen_at || 0).getTime()) || b.fit.score - a.fit.score);
    }
    return itemsToSort;
  }, [items, feedSort, sidebarTitleFilter, sidebarLocationFilter, sidebarMinSalary, selectedStates]);

  const popularSpotlight = useMemo(() => [...items].sort((a, b) => ((baselineViewCountsRef.current[b.job.id] ?? Number(b.job.view_count || 0)) - (baselineViewCountsRef.current[a.job.id] ?? Number(a.job.view_count || 0))) || b.fit.score - a.fit.score).slice(0, 2), [items, viewCountsById]);
  const newestSpotlight = useMemo(() => [...items].sort((a, b) => new Date(b.job.first_seen_at || 0).getTime() - new Date(a.job.first_seen_at || 0).getTime()).slice(0, 2), [items]);

  const openSortedItems = useMemo(
    () => sortedItems.filter((it) => !hydratedById[it.job.id]?.closed),
    [sortedItems, hydratedById]
  );
  const feedPool = openSortedItems.length > 0 ? openSortedItems : sortedItems;
  const visibleItems = feedPool.slice(0, visibleLimit);
  const currentDetail = (activeItem && feedPool.some((it) => it.job.id === activeItem.job.id) ? activeItem : null) ?? visibleItems.find((it) => it.job.id === selectedId) ?? visibleItems[0] ?? null;
  const remainingCount = Math.max(0, sortedItems.length - visibleLimit);

  const similarJobs = useMemo(() => {
    if (!currentDetail) return [];
    const word = (currentDetail.job.title || "").toLowerCase().split(/\s+/).find((w: string) => w.length > 3 && !["senior", "lead", "staff", "manager"].includes(w));
    return items.filter((it) => it.job.id !== currentDetail.job.id && (!word || (it.job.title || "").toLowerCase().includes(word))).slice(0, 3);
  }, [items, currentDetail]);

  const detailPaneRef = React.useRef<HTMLDivElement | null>(null);
  const attemptedHydrateRef = React.useRef<Set<string>>(new Set());
  const batchRequestedIdsRef = React.useRef<Set<string>>(new Set());
  const batchLoadedIdsRef = React.useRef<Set<string>>(new Set());
  const [batchTick, setBatchTick] = useState<number>(0);
  const [localHydratingId, setLocalHydratingId] = useState<string | null>(null);

  const activeJobId = currentDetail?.job?.id || null;
  const activeJobRawDesc = currentDetail?.job?.description || "";
  const activeJobInactive = currentDetail?.job?.is_active === false;

  // Silent background batch preload of descriptions for top 30 visible jobs (indexed PK lookup, zero click spinner)
  React.useEffect(() => {
    const candidates: string[] = [];
    if (activeJobId && !activeJobInactive && !batchRequestedIdsRef.current.has(activeJobId) && cleanDescriptionText(activeJobRawDesc).length < 180) {
      candidates.push(activeJobId);
    }
    const activeIdx = activeJobId ? sortedItems.findIndex((it) => String(it?.job?.id || "") === activeJobId) : 0;
    const startIdx = activeIdx > 5 ? activeIdx - 5 : 0;
    for (const entry of sortedItems.slice(startIdx, startIdx + 30)) {
      const id = String(entry?.job?.id || "");
      if (!id || entry?.job?.is_active === false) continue;
      if (batchRequestedIdsRef.current.has(id) || candidates.includes(id)) continue;
      if (cleanDescriptionText(entry?.job?.description || "").length >= 180) continue;
      candidates.push(id);
      if (candidates.length >= 12) break;
    }
    if (candidates.length === 0) return;
    candidates.forEach((id) => batchRequestedIdsRef.current.add(id));

    let cancelled = false;
    fetch(`/api/jobs/descriptions?ids=${encodeURIComponent(candidates.join(","))}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        const map = data?.items && typeof data.items === "object" ? data.items : null;
        if (map) {
          setHydratedById((prev) => {
            const next = { ...prev };
            for (const [id, item] of Object.entries<any>(map)) {
              next[id] = {
                ...next[id],
                description: item.description || next[id]?.description,
                salary_range: item.salary_range ?? next[id]?.salary_range ?? null,
                sponsorship_code: item.sponsorship_code ?? next[id]?.sponsorship_code ?? null,
                sponsorship_status: item.sponsorship_status ?? next[id]?.sponsorship_status ?? null,
                state: item.state ?? next[id]?.state ?? null,
                job_type: item.job_type ?? next[id]?.job_type ?? null,
                work_mode: item.work_mode ?? next[id]?.work_mode ?? null,
                closed: item.is_active === false,
              };
            }
            return next;
          });
        }
      })
      .catch(() => {})
      .finally(() => {
        candidates.forEach((id) => batchLoadedIdsRef.current.add(id));
        if (!cancelled) setBatchTick((t) => t + 1);
      });
    return () => { cancelled = true; };
  }, [sortedItems, activeJobId, activeJobRawDesc, activeJobInactive]);

  React.useEffect(() => {
    if (detailPaneRef.current) detailPaneRef.current.scrollTop = 0;
    if (!activeJobId || activeJobInactive) return;
    const preloadedDesc = hydratedById[activeJobId]?.description || "";
    const bestRaw = preloadedDesc.length > activeJobRawDesc.length ? preloadedDesc : activeJobRawDesc;
    const cleaned = cleanDescriptionText(bestRaw);
    const isPlaceholder = cleaned.length < 180 || /visit the direct employer application link/i.test(cleaned);
    // Wait for fast batch PK lookup before falling back to live ATS scrape
    if (isPlaceholder && batchRequestedIdsRef.current.has(activeJobId) && !batchLoadedIdsRef.current.has(activeJobId)) return;
    if (!isPlaceholder || attemptedHydrateRef.current.has(activeJobId)) return;
    attemptedHydrateRef.current.add(activeJobId);
    setLocalHydratingId(activeJobId);
    fetch("/api/jobs/hydrate-descriptions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: activeJobId }),
    })
      .then((r) => r.json())
      .then((res) => {
        if (res?.status === "CLOSED" || res?.closed) {
          setHydratedById((prev) => ({ ...prev, [activeJobId]: { ...prev[activeJobId], closed: true } }));
        } else if (res?.description) {
          setHydratedById((prev) => ({
            ...prev,
            [activeJobId]: {
              description: res.description,
              salary_range: res.salary_range ?? null,
              sponsorship_status: res.sponsorship_status ?? null,
              job_type: res.job_type ?? null,
              work_mode: res.work_mode ?? null,
              closed: false,
            },
          }));
        }
      })
      .catch(() => {})
      .finally(() => {
        setLocalHydratingId((prev) => (prev === activeJobId ? null : prev));
      });
  }, [activeJobId, activeJobRawDesc, activeJobInactive, batchTick]);

  const hydratedMeta = activeJobId ? hydratedById[activeJobId] : undefined;
  const effectiveClosed = Boolean(activeJobInactive || hydratedMeta?.closed);
  const isHydratingNow = Boolean(activeJobId && (hydratingJobId === activeJobId || localHydratingId === activeJobId));
  const effectiveDescriptionSource = hydratedMeta?.description && cleanDescriptionText(hydratedMeta.description).length > cleanDescriptionText(activeJobRawDesc).length ? hydratedMeta.description : activeJobRawDesc;
  const resolvedDescription = currentDetail ? cleanDescriptionText(effectiveDescriptionSource) : "";
  const resolvedSalary = currentDetail ? formatJobSalary(hydratedMeta?.salary_range || currentDetail.job.salary_range || currentDetail.fit.salaryLabel || "Competitive / Unlisted", currentDetail.job) : "";
  const effectiveSponsorship = hydratedMeta?.sponsorship_status || currentDetail?.job?.sponsorship_status || currentDetail?.fit?.workStatusText || "Standard Eligibility";
  const isCitizenOrRestricted = hydratedMeta?.sponsorship_code === "GC_OR_CITIZEN_REQ" || hydratedMeta?.sponsorship_code === "NO_SPONSORSHIP" || /citizen|gc\s*\/\s*citizen|no\s*sponsorship|clearance/i.test(effectiveSponsorship) || currentDetail?.fit?.workStatus === "GC_OR_CITIZEN_REQ";

  const handleApplyClick = React.useCallback((e: React.MouseEvent<HTMLAnchorElement>, href: string, job: any, workStatusText: string) => {
    onRecordApplyClick(job, workStatusText);
    const isMobileNow = typeof window !== "undefined" && (window.innerWidth < 1024 || /iPhone|iPad|iPod|Android/i.test(navigator.userAgent || ""));
    if (isMobileNow) {
      e.preventDefault();
      router.push(href);
    }
  }, [onRecordApplyClick, router]);

  return (
    <div className="mx-auto max-w-[1540px] px-1 sm:px-4 lg:px-6 pb-28 md:pb-12 space-y-3 sm:space-y-4">
      

      <div className="relative z-20 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200/90 bg-white/95 backdrop-blur-xs px-2.5 sm:px-4 py-2 shadow-xs">
        <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
          <button type="button" onClick={() => setSidebarOpen((p: boolean) => !p)} className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-300 bg-[#FAF8F5] px-3 py-1.5 text-xs font-bold text-slate-800 hover:bg-[#FAF8F5] transition">
            <span>{sidebarOpen ? "Hide Filters" : "Filters"}</span>
            {(() => {
              const activeCount = [
                Boolean(sidebarTitleFilter.trim()),
                Boolean(sidebarLocationFilter.trim()),
                sidebarMinSalary > 0,
                zone !== "ALL",
                workMode !== "ALL",
                minScore > 0,
                selectedStates.length > 0,
              ].filter(Boolean).length;
              return activeCount > 0 ? (
                <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-[#0F766E] px-1 font-mono text-[10px] font-bold text-white">
                  {activeCount}
                </span>
              ) : null;
            })()}
          </button>
          <span className="hidden md:inline-flex items-center rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-800 ring-1 ring-emerald-200">
            {feedSort === "NEW" ? "Sorted by Newest First" : feedSort === "POPULAR" ? "Sorted by Most Popular" : "Synced with Saved Preferences"} &middot; {sortedItems.length.toLocaleString("en-US")} Active Roles
          </span>
        </div>
        <div className="flex items-center gap-1 sm:gap-1.5 text-[11px] sm:text-xs shrink-0">
          {(["PREFS", "POPULAR", "NEW"] as const).map((tab) => (
            <button key={tab} type="button" onClick={() => setFeedSort(tab)} className={feedSort === tab ? "whitespace-nowrap rounded-lg bg-[#14261E] px-2 sm:px-3 py-1 font-bold text-white transition" : "whitespace-nowrap rounded-lg bg-[#FAF8F5] px-2 sm:px-3 py-1 font-semibold text-slate-700 hover:bg-slate-200 transition"}>
              {tab === "PREFS" ? "Best Match" : tab === "POPULAR" ? "Popular" : "Newest"}
            </button>
          ))}
          <button
            type="button"
            onClick={() => {
              setSidebarTitleFilter("");
              setSidebarLocationFilter("");
              setSidebarMinSalary(0);
              onResetFilters();
            }}
            className="whitespace-nowrap rounded-lg border border-slate-300 bg-white px-2 sm:px-2.5 py-1 font-bold text-slate-700 hover:bg-[#FAF8F5] transition"
          >
            Reset
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch lg:h-[calc(100vh-116px)] lg:min-h-[620px]">
        {sidebarOpen && (
          <aside className="lg:col-span-3 min-w-0 lg:h-full lg:overflow-y-auto rounded-2xl border border-slate-200 bg-white p-4 shadow-xs space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 pb-2.5">
              <span className="text-xs font-extrabold uppercase tracking-wider text-slate-700">All Job Filters</span>
              <button type="button" onClick={() => { setSidebarTitleFilter(""); setSidebarLocationFilter(""); setSidebarMinSalary(0); setSelectedStates([]); onResetFilters(); }} className="text-xs font-bold text-[#0F766E] hover:underline">Reset All</button>
            </div>

            <div className="space-y-2 text-xs">
              
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block font-bold text-slate-800">State (Multi-Select)</label>
                  {selectedStates.length > 0 && (
                    <button type="button" onClick={() => setSelectedStates([])} className="text-[11px] font-semibold text-[#0F766E] hover:underline">
                      Clear ({selectedStates.length})
                    </button>
                  )}
                </div>
                <div className="max-h-32 overflow-y-auto flex flex-wrap gap-1 rounded-lg border border-slate-200 bg-[#FAF8F5] p-1.5">
                  <button
                    type="button"
                    onClick={() => setSelectedStates([])}
                    className={selectedStates.length === 0 ? "rounded-md bg-[#0F766E] px-2 py-0.5 text-[11px] font-bold text-white" : "rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-700 hover:border-slate-300"}
                  >
                    All
                  </button>
                  {availableStates.map(([st, count]) => {
                    const active = selectedStates.includes(st);
                    return (
                      <button
                        key={st}
                        type="button"
                        onClick={() => setSelectedStates((prev) => prev.includes(st) ? prev.filter((x) => x !== st) : [...prev, st])}
                        className={active ? "rounded-md bg-[#14261E] px-2 py-0.5 text-[11px] font-bold text-white" : "rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-700 hover:border-slate-300"}
                      >
                        {st} <span className="opacity-70">({count})</span>
                      </button>
                    );
                  })}
                </div>
                <p className="mt-1 text-[10px] text-slate-500">Multi-state roles list each state; US-wide / All roles stay included.</p>
              </div>
              <div><label className="block font-bold text-slate-800 mb-1">Role Title / Company</label><input type="text" value={sidebarTitleFilter} onChange={(e) => setSidebarTitleFilter(e.target.value)} placeholder="e.g. Data Analyst, Stripe..." className="w-full rounded-lg border border-slate-200 bg-[#FAF8F5] px-2.5 py-1.5 text-xs text-[#14261E] placeholder-slate-400 focus:border-[#0F766E] focus:bg-white focus:outline-none" /></div>
              <div><label className="block font-bold text-slate-800 mb-1">City, State, or Area</label><input type="text" value={sidebarLocationFilter} onChange={(e) => setSidebarLocationFilter(e.target.value)} placeholder="e.g. Virginia, NY, Remote..." className="w-full rounded-lg border border-slate-200 bg-[#FAF8F5] px-2.5 py-1.5 text-xs text-[#14261E] placeholder-slate-400 focus:border-[#0F766E] focus:bg-white focus:outline-none" /></div>
              <div><label className="block font-bold text-slate-800 mb-1">Minimum Salary</label>{(() => { const isUkComp = String(countryFilter || "").toUpperCase() === "GB"; const sym = isUkComp ? "£" : "$"; return (<select value={sidebarMinSalary} onChange={(e) => setSidebarMinSalary(Number(e.target.value))} className="w-full rounded-lg border border-slate-200 bg-[#FAF8F5] px-2.5 py-1.5 text-xs font-semibold text-slate-800"><option value={0}>Any Compensation</option><option value={80}>{sym}80k+ / yr</option><option value={100}>{sym}100k+ / yr</option><option value={120}>{sym}120k+ / yr</option><option value={150}>{sym}150k+ / yr</option><option value={180}>{sym}180k+ / yr</option></select>); })()}</div>
            </div>
            <div className="space-y-1.5 text-xs">
              <label className="block font-bold text-slate-800">Country</label>
              <select
                value={countryFilter === "GB" ? "GB" : "US"}
                  onChange={(e) => {
                    const nextC = e.target.value === "GB" ? "GB" : "US";
                    if (setCountryFilter) setCountryFilter(nextC);
                    try {
                      localStorage.setItem("careerai_country", nextC);
                      const raw = localStorage.getItem("careerai_full_prefs_v1");
                      const parsed = raw ? JSON.parse(raw) : {};
                      localStorage.setItem("careerai_full_prefs_v1", JSON.stringify({ ...parsed, country: nextC }));
                    } catch {}
                    if (nextC === "GB" && setWorkStatus && workStatus === "SPONSORSHIP_FRIENDLY") setWorkStatus("ALL");
                  }}
                className="w-full rounded-lg border border-slate-200 bg-[#FAF8F5] px-2.5 py-2 text-xs font-semibold text-slate-800"
              >
                {[
                  { value: "US", label: "United States ($)" },
                  { value: "GB", label: "United Kingdom (£)" },
                ].map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5 text-xs">
              <div className="font-bold text-slate-800">Target Zone</div>
              <div className="grid grid-cols-3 gap-1.5">
                {([
                  { id: "ALL", label: String(countryFilter || "").toUpperCase() === "GB" ? "All UK" : "All US" },
                  { id: "VA_DMV", label: String(countryFilter || "").toUpperCase() === "GB" ? "UK Metro" : "Local / Target" },
                  { id: "REMOTE", label: String(countryFilter || "").toUpperCase() === "GB" ? "UK Remote" : "Remote" },
                ] as const).map((z) => (
                  <button key={z.id} type="button" onClick={() => setZone && setZone(z.id)} className={zone === z.id ? "rounded-lg bg-[#14261E] py-1.5 font-bold text-white shadow-xs" : "rounded-lg border border-slate-200 bg-[#FAF8F5] py-1.5 font-semibold text-slate-700 hover:bg-[#FAF8F5]"}>{z.label}</button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5 text-xs">
              <div className="font-bold text-slate-800">Work Mode</div>
              <div className="grid grid-cols-2 gap-1.5">
                {["ALL", "Remote", "Hybrid", "On-site"].map((m) => (
                  <button key={m} type="button" onClick={() => setWorkMode && setWorkMode(m)} className={workMode === m ? "rounded-lg bg-[#14261E] py-1.5 font-bold text-white" : "rounded-lg border border-slate-200 bg-[#FAF8F5] py-1.5 font-semibold text-slate-700 hover:bg-[#FAF8F5]"}>{m === "ALL" ? "Any Mode" : m}</button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5 text-xs">
              <div className="font-bold text-slate-800">Minimum Fit Score</div>
              <div className="grid grid-cols-4 gap-1.5">
                {[{ val: 0, label: "All" }, { val: 75, label: "75%+" }, { val: 85, label: "85%+" }, { val: 90, label: "90%+" }].map((s) => (
                  <button key={s.val} type="button" onClick={() => setMinScore && setMinScore(s.val)} className={minScore === s.val ? "rounded-lg bg-[#14261E] py-1.5 font-bold text-white shadow-xs" : "rounded-lg border border-slate-200 bg-[#FAF8F5] py-1.5 font-semibold text-slate-700 hover:bg-[#FAF8F5]"}>{s.label}</button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5 text-xs">
              <label className="block font-bold text-slate-800">Employment Type</label>
              <select value={jobTypeFilter} onChange={(e) => setJobTypeFilter && setJobTypeFilter(e.target.value)} className="w-full rounded-lg border border-slate-200 bg-[#FAF8F5] px-2.5 py-2 text-xs font-semibold text-slate-800">
                <option value="ALL">All Employment Types</option>
                <option value="Full-time">Full-time</option>
                <option value="Contract">Contract</option>
                <option value="Part-time">Part-time</option>
                <option value="Internship">Internship</option>
              </select>
            </div>

            <div className="space-y-1.5 text-xs">
              <label className="block font-bold text-slate-800">Work Authorization</label>
              <select value={workStatus} onChange={(e) => setWorkStatus && setWorkStatus(e.target.value)} className="w-full rounded-lg border border-slate-200 bg-[#FAF8F5] px-2.5 py-2 text-xs font-semibold text-slate-800">
                <option value="ALL">{String(countryFilter || "").toUpperCase() === "GB" ? "All UK Work Statuses" : "All Work Statuses"}</option>
                {String(countryFilter || "").toUpperCase() !== "GB" && <option value="SPONSORSHIP_FRIENDLY">Sponsorship Friendly</option>}
                <option value="GC_OR_CITIZEN_REQ">{String(countryFilter || "").toUpperCase() === "GB" ? "UK Right to Work / Citizenship" : String(countryFilter || "").toUpperCase() === "US" ? "GC / Citizen Required" : "Work Auth Restricted"}</option>
                <option value="NOT_SPECIFIED">Not Specified</option>
              </select>
            </div>

            <div className="space-y-1.5 text-xs">
              <div className="font-bold text-slate-800">Freshness Window</div>
              <div className="grid grid-cols-3 gap-1.5">
                {[{ id: "24H", label: "< 24h" }, { id: "48H", label: "< 48h" }, { id: "EXPIRING", label: "Closing" }].map((f) => (
                  <button key={f.id} type="button" onClick={() => setFreshnessFilter && setFreshnessFilter((prev: string) => (prev === f.id ? "ALL" : f.id))} className={freshnessFilter === f.id ? "rounded-lg bg-[#14261E] py-1.5 font-bold text-white shadow-xs" : "rounded-lg border border-slate-200 bg-[#FAF8F5] py-1.5 font-semibold text-slate-700 hover:bg-[#FAF8F5]"}>{f.label}</button>
                ))}
              </div>
            </div>

            <div className="space-y-2 border-t border-slate-200 pt-3 text-xs">
              <div className="font-bold text-slate-800">Eligibility &amp; Quality</div>
              <button type="button" onClick={() => setFortune500Only && setFortune500Only((p) => !p)} className={fortune500Only ? "w-full text-left rounded-lg bg-[#14261E] px-3 py-2 font-bold text-white shadow-xs" : "w-full text-left rounded-lg border border-slate-200 bg-[#FAF8F5] px-3 py-2 font-semibold text-slate-700 hover:bg-[#FAF8F5]"}>{fortune500Only ? "✓ Fortune 500 Only" : "Fortune 500 Only"}</button>
              <button type="button" onClick={() => setHideGreenCard && setHideGreenCard((p) => !p)} className={hideGreenCard ? "w-full text-left rounded-lg bg-[#14261E] px-3 py-2 font-bold text-white shadow-xs" : "w-full text-left rounded-lg border border-slate-200 bg-[#FAF8F5] px-3 py-2 font-semibold text-slate-700 hover:bg-[#FAF8F5]"}>{String(countryFilter || "").toUpperCase() === "GB" ? (hideGreenCard ? "✓ Hiding UK Right-to-Work Only" : "Hide UK Right-to-Work Only") : String(countryFilter || "").toUpperCase() === "US" ? (hideGreenCard ? "✓ No GC / Citizen Req" : "No GC / Citizen Req") : (hideGreenCard ? "✓ No Work-Auth Restricted" : "No Work-Auth Restricted")}</button>
              <button type="button" onClick={() => setHideMandatoryMasters && setHideMandatoryMasters((p) => !p)} className={hideMandatoryMasters ? "w-full text-left rounded-lg bg-[#14261E] px-3 py-2 font-bold text-white shadow-xs" : "w-full text-left rounded-lg border border-slate-200 bg-[#FAF8F5] px-3 py-2 font-semibold text-slate-700 hover:bg-[#FAF8F5]"}>{hideMandatoryMasters ? "✓ No Master's Required" : "No Master's Required"}</button>
              <button type="button" onClick={() => setHideApplied && setHideApplied((p) => !p)} className={hideApplied ? "w-full text-left rounded-lg bg-[#14261E] px-3 py-2 font-bold text-white" : "w-full text-left rounded-lg border border-slate-200 bg-[#FAF8F5] px-3 py-2 font-semibold text-slate-700 hover:bg-[#FAF8F5]"}>{hideApplied ? "✓ Hiding Applied Jobs" : "Hide Already Applied"}</button>
              <button type="button" onClick={() => setShowExpiredJobs && setShowExpiredJobs((p) => !p)} className={showExpiredJobs ? "w-full text-left rounded-lg bg-[#14261E] px-3 py-2 font-bold text-white shadow-xs" : "w-full text-left rounded-lg border border-slate-200 bg-[#FAF8F5] px-3 py-2 font-semibold text-slate-700 hover:bg-[#FAF8F5]"}>{showExpiredJobs ? "✓ Showing Expired Jobs" : "Include Expired Jobs"}</button>
              <button type="button" onClick={() => onToggleTitleScope && onToggleTitleScope()} className={bypassTitleScope ? "w-full text-left rounded-lg bg-[#14261E] px-3 py-2 font-bold text-white shadow-xs" : "w-full text-left rounded-lg border border-slate-200 bg-[#FAF8F5] px-3 py-2 font-semibold text-slate-700 hover:bg-[#FAF8F5]"}>{bypassTitleScope ? "✓ All Roles (Unfiltered)" : "Show All Roles (Incl. New)"}</button>
            </div>
          </aside>
        )}

        <div className={(sidebarOpen ? "lg:col-span-4" : "lg:col-span-5") + " min-w-0 lg:h-full lg:overflow-y-auto rounded-2xl border border-slate-200 bg-white shadow-xs max-lg:overflow-visible"}>
          <div className="flex items-center justify-between border-b border-slate-200 bg-[#FAF8F5] px-4 py-2.5 text-xs">
            <span className="font-semibold text-slate-700">Showing <span className="font-mono font-bold text-[#14261E]">{visibleItems.length}</span> of <span className="font-mono font-bold text-[#14261E]">{sortedItems.length.toLocaleString("en-US")}</span></span>
            <span className="font-mono text-[11px] font-bold uppercase tracking-wider text-[#0F766E]">Verified Queue</span>
          </div>

          {totalFilteredCount === 0 ? (
            <div className="p-10 text-center space-y-3">
              <div className="text-sm font-bold text-[#14261E]">No roles match these filters</div>
              <button type="button" onClick={onResetFilters} className="rounded-lg bg-[#0F766E] px-4 py-2 text-xs font-bold text-white">Reset Filters</button>
            </div>
          ) : (
            <div className="divide-y divide-slate-200 bg-white">
              {visibleItems.map(({ job, fit }) => {
                const isSelected = currentDetail?.job?.id === job.id;
                const isApplied = Boolean(appliedMap[job.id]);
                const addedStamp = formatAddedTime(job.first_seen_at);
                const vCount = viewCountsById[job.id] ?? Number(job.view_count || 0);
                const salaryText = formatJobSalary(hydratedById[job.id]?.salary_range || job.salary_range || fit.salaryLabel, job);

                return (
                  <button key={job.id} type="button" onClick={() => { onSelectJob({ job, fit }); if (typeof window !== "undefined" && window.innerWidth < 1024) setMobileDetailOpen(true); }} className={(job.is_active === false ? "opacity-55 grayscale bg-[#FAF8F5]/80 " : "") + (isSelected ? "w-full text-left px-3 py-3 sm:px-4 sm:py-4 transition-colors block border-l-4 border-l-indigo-600 bg-indigo-50/75 active:bg-indigo-100/60" : "w-full text-left px-3 py-3 sm:px-4 sm:py-4 transition-colors block border-l-4 border-l-transparent bg-white hover:bg-[#FAF8F5] active:bg-[#FAF8F5]/80")}>
                    <div className="flex items-start gap-3">
                      <div className="h-8 w-8 sm:h-9 sm:w-9 shrink-0 rounded-lg sm:rounded-xl border border-slate-200 bg-[#FAF8F5] flex items-center justify-center text-[11px] sm:text-xs font-extrabold text-slate-700">{companyInitials(job.company)}</div>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5 text-xs">
                          <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-slate-500 truncate">{formatEmployerName(job.company)}</span>
                          {fit.isFortune500 && <span className="rounded-md border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">F500</span>}
                          {isApplied && <span className="rounded-md border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700">Applied</span>}
                          {job.is_active === false && <span className="rounded-md border border-rose-200 bg-rose-50 px-1.5 py-0.5 text-[10px] font-bold text-rose-700">Expired</span>}
                        </div>
                        <h3 className="mt-0.5 text-base font-semibold leading-snug tracking-tight text-[#14261E] line-clamp-2">{formatJobTitle(job.title)}</h3>
                        <p className="mt-1 text-xs text-slate-600 truncate">{(() => { const loc = String(job.location || "United States"); const wm = String(resolveWorkMode(job) || ""); return !wm || loc.toLowerCase().includes(wm.toLowerCase()) ? loc : `${loc} · ${wm}`; })()}</p>
                        <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
                          <span className={/not disclosed|not listed/i.test(salaryText) ? "text-[11px] font-medium text-slate-400" : "font-mono font-semibold text-emerald-700"}>{salaryText}</span>
                          {addedStamp && <span className="text-[11px] text-slate-500">Added {addedStamp}</span>}
                          {vCount > 0 && <span className="font-mono text-[11px] text-slate-500">{vCount.toLocaleString("en-US")} {vCount === 1 ? "view" : "views"}</span>}
                        </div>
                      </div>
                      <span className={fit.score >= 90 ? "shrink-0 inline-flex items-center rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-0.5 sm:px-2.5 sm:py-1 font-mono text-[11px] sm:text-xs font-bold text-emerald-700" : "shrink-0 inline-flex items-center rounded-lg border border-indigo-200 bg-indigo-50 px-2 py-0.5 sm:px-2.5 sm:py-1 font-mono text-[11px] sm:text-xs font-bold text-[#0F766E]"}>{fit.score}%</span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          {remainingCount > 0 && (
            <div className="border-t border-slate-200 bg-[#FAF8F5] p-3">
              <button type="button" onClick={onLoadMore} className="w-full rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-xs font-bold text-slate-800 hover:bg-indigo-50 hover:text-[#0F766E] transition">
                Load More Roles ({Math.min(50, remainingCount)} next &middot; {remainingCount.toLocaleString("en-US")} remaining)
              </button>
            </div>
          )}
        </div>

        <div ref={detailPaneRef} className={(sidebarOpen ? "lg:col-span-5" : "lg:col-span-7") + " hidden lg:block min-w-0 lg:h-full lg:overflow-y-auto rounded-2xl"}>
          {currentDetail ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs space-y-5">
              <div className="flex flex-col gap-4 border-b border-slate-200 pb-5">
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#0F766E]">{formatEmployerName(currentDetail.job.company)}</span>
                    {currentDetail.fit.isFortune500 && <span className="rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-bold text-amber-800">Fortune 500</span>}
                    {effectiveClosed && <span className="rounded-md border border-rose-200 bg-rose-50 px-2 py-0.5 text-[11px] font-bold text-rose-700">Expired</span>}
                    <span className="rounded-md border border-slate-200 bg-[#FAF8F5] px-2 py-0.5 text-[11px] font-medium text-slate-700">{resolveCleanWorkMode(currentDetail.job.location, resolveCleanWorkMode(currentDetail.job.location, resolveWorkMode(currentDetail.job)))}</span>
                    <span className="rounded-md border border-slate-200 bg-[#FAF8F5] px-2 py-0.5 text-[11px] font-medium text-slate-700">{resolveJobType(currentDetail.job) === "Not Specified" ? (/intern/i.test(currentDetail.job.title || "") ? "Internship" : /contract/i.test(currentDetail.job.title || "") ? "Contract" : "Full-time") : resolveJobType(currentDetail.job)}</span>
                    {isCitizenOrRestricted && <span className="rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800">{effectiveSponsorship}</span>}
                    {formatReqBadge(currentDetail.job.req_id) && <span className="rounded-md border border-slate-200 bg-[#FAF8F5] px-2 py-0.5 font-mono text-[11px] text-slate-600">{formatReqBadge(currentDetail.job.req_id)}</span>}
                  </div>
                  <h2 className="text-xl sm:text-2xl font-semibold tracking-tight text-[#14261E] leading-snug">{formatJobTitle(currentDetail.job.title)}</h2>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-slate-600">
                    <span>{currentDetail.job.location || "United States"}</span>
                    <span className="text-slate-300">&bull;</span>
                    <span className={/not disclosed|not listed/i.test(resolvedSalary) ? "text-xs font-medium text-slate-500" : "font-mono font-bold text-emerald-700"}>{resolvedSalary}</span>
                  </div>
                </div>

                <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
                  {effectiveClosed ? (
                    <>
                      <Link href={"/apply/" + encodeURIComponent(currentDetail.job.id)} target={isDesktopViewport ? "_blank" : undefined} rel={isDesktopViewport ? "noopener noreferrer" : undefined} className="inline-flex items-center justify-center rounded-xl border border-rose-200 bg-rose-50 px-5 py-2.5 text-xs font-bold text-rose-700 hover:bg-rose-100 transition">
                        Expired Role &middot; View Alternatives &rarr;
                      </Link>
                      <button type="button" onClick={onOpenResumeModal} className="rounded-xl border border-indigo-200 bg-indigo-50 px-3.5 py-2.5 text-xs font-bold text-[#0F766E] hover:bg-indigo-100 transition">
                        Tailor ATS Resume
                      </button>
                      <button type="button" onClick={() => onToggleApplied(currentDetail.job, currentDetail.fit.workStatusText)} className={appliedMap[currentDetail.job.id] ? "rounded-xl border border-slate-900 bg-[#14261E] px-3.5 py-2.5 text-xs font-semibold text-white transition" : "rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-xs font-semibold text-slate-700 hover:bg-[#FAF8F5] transition"}>
                        {appliedMap[currentDetail.job.id] ? "Applied" : "Mark Applied"}
                      </button>
                    </>
                  ) : (
                    <>
                      <Link href={"/apply/" + encodeURIComponent(currentDetail.job.id)} target={isDesktopViewport ? "_blank" : undefined} rel={isDesktopViewport ? "noopener noreferrer" : undefined} onClick={(e) => handleApplyClick(e, "/apply/" + encodeURIComponent(currentDetail.job.id), currentDetail.job, currentDetail.fit.workStatusText)} className="inline-flex items-center justify-center rounded-xl bg-[#0F766E] px-5 py-2.5 text-xs font-bold text-white shadow-xs hover:bg-[#115E59] transition">
                        Apply Now &rarr;
                      </Link>
                      <button type="button" onClick={onOpenResumeModal} className="rounded-xl border border-indigo-200 bg-indigo-50 px-3.5 py-2.5 text-xs font-bold text-[#0F766E] hover:bg-indigo-100 transition">Tailor ATS Resume</button>
                      <button type="button" onClick={() => onToggleApplied(currentDetail.job, currentDetail.fit.workStatusText)} className={appliedMap[currentDetail.job.id] ? "rounded-xl border border-slate-900 bg-[#14261E] px-3.5 py-2.5 text-xs font-semibold text-white transition" : "rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-xs font-semibold text-slate-700 hover:bg-[#FAF8F5] transition"}>
                        {appliedMap[currentDetail.job.id] ? "Applied" : "Mark Applied"}
                      </button>
                    </>
                  )}
                </div>
              </div>

              {effectiveClosed && (
                <div className="rounded-xl border border-amber-200 bg-amber-50/90 p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-amber-950">This role is expired — open roles matching your queue:</span>
                    <span className="rounded bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">Open Now</span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {(items || []).filter((r: any) => r.job.is_active !== false && r.job.id !== currentDetail.job.id).slice(0, 4).map((r: any) => (
                      <button
                        key={r.job.id}
                        type="button"
                        onClick={() => onSelectJob(r)}
                        className="text-left rounded-lg border border-amber-200/80 bg-white p-2.5 hover:border-indigo-400 transition"
                      >
                        <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#0F766E] truncate">{formatEmployerName(r.job.company)}</div>
                        <div className="text-[13px] font-semibold text-[#14261E] truncate">{formatJobTitle(r.job.title)}</div>
                        <div className="text-[11px] text-slate-500 truncate">{r.job.location || "United States"}</div>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 rounded-xl border border-slate-200 bg-[#FAF8F5] p-3.5 text-xs">
                <div><span className="block text-[10px] font-bold uppercase tracking-wider text-slate-400">Compensation</span><span className="mt-0.5 block font-mono font-bold text-emerald-700">{resolvedSalary}</span></div>
                <div><span className="block text-[10px] font-bold uppercase tracking-wider text-slate-400">Verification</span><span className="mt-0.5 block font-semibold text-slate-800">{cleanDisplayDate(currentDetail.fit.dates.verifiedDate)}</span></div>
                <div><span className="block text-[10px] font-bold uppercase tracking-wider text-slate-400">Authorization</span><span className={isCitizenOrRestricted ? "mt-0.5 block font-bold text-amber-800" : "mt-0.5 block font-semibold text-slate-800"}>{effectiveSponsorship}</span></div>
              </div>

              <div className="space-y-2.5">
                <div className="flex items-center justify-between text-xs font-bold uppercase tracking-wider text-slate-500">
                  <span>Full Requisition Description</span>
                  {isHydratingNow && <span className="text-[11px] font-semibold text-[#0F766E] normal-case animate-pulse">Fetching live ATS description...</span>}
                </div>
                {resolvedDescription.length > 40 ? (
                  <FormattedJobDescription text={resolvedDescription} />
                ) : currentDetail.fit.formattedBlocks && currentDetail.fit.formattedBlocks.length > 0 ? (
                  <FormattedJobDescription text={currentDetail.fit.formattedBlocks.join("\n\n")} />
                ) : (
                  <div className="rounded-xl border border-slate-200 bg-[#FAF8F5] p-4 text-sm leading-relaxed text-slate-600">
                    Verified open requisition for <strong className="text-[#14261E]">{formatJobTitle(currentDetail.job.title)}</strong> at <strong className="uppercase text-[#14261E]">{formatEmployerName(currentDetail.job.company)}</strong> ({(currentDetail.job.location || "United States").toLowerCase() === resolveWorkMode(currentDetail.job).toLowerCase() ? resolveWorkMode(currentDetail.job) : `${currentDetail.job.location || "United States"} · ${resolveWorkMode(currentDetail.job)}`}). Use <strong className="text-[#0F766E]">Tailor ATS Resume</strong> to align your background or click <strong className="text-[#0F766E]">Apply Now &rarr;</strong> to open the full posting and apply.
                  </div>
                )}
              </div>

              {similarJobs.length > 0 && (
                <div className="border-t border-slate-200 pt-5 space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">Jobs You May Also Be Interested In</h3>
                    <span className="text-[11px] font-semibold text-[#0F766E]">Similar Roles</span>
                  </div>
                  <div className="space-y-2">
                    {similarJobs.map((sim) => (
                      <div key={"sim-" + sim.job.id} className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-[#FAF8F5] p-3 hover:border-indigo-300 transition">
                        <button type="button" onClick={() => onSelectJob(sim)} className="text-left min-w-0 flex-1">
                          <div className="text-[13px] font-semibold text-[#14261E] truncate">{formatJobTitle(sim.job.title)}</div>
                          <div className="text-[11px] text-slate-500 truncate">{formatEmployerName(sim.job.company)} &middot; {formatJobSalary(hydratedById[sim.job.id]?.salary_range || sim.job.salary_range || sim.fit.salaryLabel, sim.job)}</div>
                        </button>
                        <Link href={"/apply/" + encodeURIComponent(sim.job.id)} target={isDesktopViewport ? "_blank" : undefined} rel={isDesktopViewport ? "noopener noreferrer" : undefined} onClick={(e) => handleApplyClick(e, "/apply/" + encodeURIComponent(sim.job.id), sim.job, sim.fit.workStatusText)} className="shrink-0 rounded-lg bg-white border border-slate-200 px-2.5 py-1 text-xs font-bold text-[#0F766E] hover:bg-indigo-50">Apply ({sim.fit.score}%)</Link>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500 shadow-xs">Select a role on the left to inspect its full description and fit breakdown.</div>
          )}
        </div>
      </div>
      {items.length > 0 && (
        <div className="mt-6 pt-5 border-t border-slate-200">
          <div className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-500">Trending Now</div>
          <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {popularSpotlight.map((spot) => {
            const views = viewCountsById[spot.job.id] ?? Number(spot.job.view_count || 0);
            return (
              <button key={"pop-" + spot.job.id} type="button" onClick={() => { onSelectJob(spot); if (typeof window !== "undefined" && window.innerWidth < 1024) setMobileDetailOpen(true); }} className="text-left rounded-xl border border-slate-200 bg-white p-3.5 shadow-xs hover:border-indigo-400 hover:shadow-sm transition">
                <div className="flex items-center justify-between text-[11px] font-bold">
                  <span className="rounded-md bg-amber-50 px-2 py-0.5 text-amber-800 ring-1 ring-amber-200">Most Popular &middot; {views > 0 ? views.toLocaleString("en-US") + (views === 1 ? " view" : " views") : "Trending"}</span>
                  <span className="font-mono text-emerald-700">{spot.fit.score}%</span>
                </div>
                <div className="mt-2 text-[15px] font-semibold tracking-tight text-[#14261E] truncate">{formatJobTitle(spot.job.title)}</div>
                <div className="mt-0.5 text-xs text-slate-500 truncate">{formatEmployerName(spot.job.company)} &middot; {formatJobSalary(hydratedById[spot.job.id]?.salary_range || spot.job.salary_range || spot.fit.salaryLabel, spot.job)}</div>
              </button>
            );
          })}
          {newestSpotlight.map((spot) => {
            const added = formatAddedTime(spot.job.first_seen_at);
            return (
              <button key={"new-" + spot.job.id} type="button" onClick={() => { onSelectJob(spot); if (typeof window !== "undefined" && window.innerWidth < 1024) setMobileDetailOpen(true); }} className="text-left rounded-xl border border-slate-200 bg-white p-3.5 shadow-xs hover:border-indigo-400 hover:shadow-sm transition">
                <div className="flex items-center justify-between text-[11px] font-bold">
                  <span className="rounded-md bg-indigo-50 px-2 py-0.5 text-[#0F766E] ring-1 ring-indigo-200">Just Added {added ? "· " + added : "Today"}</span>
                  <span className="font-mono text-emerald-700">{spot.fit.score}%</span>
                </div>
                <div className="mt-2 text-[15px] font-semibold tracking-tight text-[#14261E] truncate">{formatJobTitle(spot.job.title)}</div>
                <div className="mt-0.5 text-xs text-slate-500 truncate">{formatEmployerName(spot.job.company)} &middot; {formatJobSalary(hydratedById[spot.job.id]?.salary_range || spot.job.salary_range || spot.fit.salaryLabel, spot.job)}</div>
              </button>
            );
          })}
        </section>
        </div>
      )}

      {mobileDetailOpen && currentDetail && (
        <div className="lg:hidden fixed inset-0 z-[60] flex flex-col bg-white">
          <div className="flex items-center justify-between border-b border-slate-200 bg-[#0F172A] px-4 py-3 text-white pt-[max(0.75rem,env(safe-area-inset-top))]">
            <button
              type="button"
              onClick={() => setMobileDetailOpen(false)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-white/10 px-3 py-1.5 text-xs font-bold text-white hover:bg-white/20"
            >
              &larr; Back to Roles
            </button>
            <span className="font-mono text-xs font-bold text-emerald-300">{currentDetail.fit.score}% Match</span>
          </div>
          <div className="flex-1 overflow-y-auto p-4 space-y-4">
            <div className="space-y-1.5 border-b border-slate-200 pb-4">
              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#0F766E]">{formatEmployerName(currentDetail.job.company)}</span>
                {currentDetail.fit.isFortune500 && <span className="rounded border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">F500</span>}
                <span className="rounded border border-slate-200 bg-[#FAF8F5] px-2 py-0.5 text-[11px] font-medium text-slate-700">{resolveWorkMode(currentDetail.job)}</span>
              </div>
              <h2 className="text-lg sm:text-xl font-semibold tracking-tight text-[#14261E] leading-snug">{formatJobTitle(currentDetail.job.title)}</h2>
              <div className="text-xs text-slate-600">{currentDetail.job.location || "United States"}</div>
              <div className="font-mono text-sm font-bold text-emerald-700">{resolvedSalary}</div>
            </div>

            <div className="grid grid-cols-2 gap-2.5 rounded-xl border border-slate-200 bg-[#FAF8F5] p-3 text-xs">
              <div>
                <span className="block text-[10px] font-bold uppercase text-slate-400">Status</span>
                <span className="font-semibold text-slate-800">{cleanDisplayDate(currentDetail.fit.dates.verifiedDate)}</span>
              </div>
              <div>
                <span className="block text-[10px] font-bold uppercase text-slate-400">Authorization</span>
                <span className={isCitizenOrRestricted ? "font-bold text-amber-800" : "font-semibold text-slate-800"}>{effectiveSponsorship}</span>
              </div>
            </div>

            <div className="text-sm text-slate-700 leading-relaxed whitespace-pre-line">
              {resolvedDescription ? (
                <FormattedJobDescription text={resolvedDescription} />
              ) : (
                <p className="text-xs text-slate-500">
                  {isHydratingNow
                    ? "Loading full requisition details..."
                    : "Verified open requisition. Tap Apply Now below to view full posting on employer ATS."}
                </p>
              )}
            </div>
          </div>

          <div className="border-t border-slate-200 bg-white px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] flex items-center gap-2">
            <Link
              href={"/apply/" + encodeURIComponent(currentDetail.job.id)}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => handleApplyClick(e, "/apply/" + encodeURIComponent(currentDetail.job.id), currentDetail.job, currentDetail.fit.workStatusText)}
              className="flex-1 inline-flex items-center justify-center rounded-xl bg-[#0F766E] px-4 py-3 text-xs font-bold text-white shadow-sm hover:bg-[#115E59]"
            >
              Apply Now &rarr;
            </Link>
            <button
              type="button"
              onClick={() => {
                setMobileDetailOpen(false);
                onOpenResumeModal();
              }}
              className="rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-3 text-xs font-bold text-[#0F766E]"
            >
              Tailor
            </button>
            <button
              type="button"
              onClick={() => onToggleApplied(currentDetail.job, currentDetail.fit.workStatusText)}
              className={appliedMap[currentDetail.job.id] ? "rounded-xl border border-slate-900 bg-[#14261E] px-3 py-3 text-xs font-semibold text-white" : "rounded-xl border border-slate-300 bg-white px-3 py-3 text-xs font-semibold text-slate-700"}
            >
              {appliedMap[currentDetail.job.id] ? "Applied" : "Save"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
