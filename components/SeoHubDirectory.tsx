"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";

const HUB_COLUMNS = [
  {
    title: "Top Roles",
    badge: "Role Hubs",
    links: [
      { label: "Data Analyst Jobs", href: "/roles/data-analyst" },
      { label: "Senior Data Analyst Jobs", href: "/roles/senior-data-analyst" },
      { label: "Data Engineer Jobs", href: "/roles/data-engineer" },
      { label: "Software Engineer Jobs", href: "/roles/software-engineer" },
      { label: "Product Manager Jobs", href: "/roles/product-manager" },
    ],
  },
  {
    title: "Top Locations",
    badge: "Geo Hubs",
    links: [
      { label: "Remote Jobs", href: "/locations/remote" },
      { label: "Virginia Jobs", href: "/locations/virginia" },
      { label: "Washington, DC Jobs", href: "/locations/washington-dc" },
      { label: "Texas Jobs", href: "/locations/texas" },
      { label: "California Jobs", href: "/locations/california" },
    ],
  },
  {
    title: "Top Companies",
    badge: "Direct ATS",
    links: [
      { label: "SpaceX Careers", href: "/companies/spacex" },
      { label: "Performance Food Group Careers", href: "/companies/performance-food-group" },
      { label: "Databricks Careers", href: "/companies/databricks" },
      { label: "OpenAI Careers", href: "/companies/openai" },
      { label: "Stripe Careers", href: "/companies/stripe" },
    ],
  },
  {
    title: "Visa, Pay & Skills",
    badge: "Signals",
    links: [
      { label: "H1B Sponsorship Jobs", href: "/visa/h1b-sponsorship" },
      { label: "Green Card & Citizen Jobs", href: "/visa/green-card-citizen" },
      { label: "Data Analyst Salaries", href: "/salaries/data-analyst" },
      { label: "SQL Jobs", href: "/skills/sql" },
      { label: "Verified Job Market Report", href: "/guides/verified-job-market-report" },
    ],
  },
];

export function SeoHubDirectory() {
  const [query, setQuery] = useState("");

    const [hubCounts, setHubCounts] = useState<Record<string, number>>({
    "/roles/data-analyst": 154,
    "/roles/senior-data-analyst": 51,
    "/roles/data-engineer": 115,
    "/roles/software-engineer": 1657,
    "/roles/product-manager": 274,
    "/locations/remote": 1501,
    "/locations/virginia": 317,
    "/locations/washington-dc": 423,
    "/locations/texas": 337,
    "/locations/california": 1141,
    "/companies/spacex": 70,
    "/companies/performance-food-group": 1400,
    "/companies/databricks": 681,
    "/companies/openai": 161,
    "/companies/stripe": 545,
  });

  React.useEffect(() => {
    let active = true;
    try {
      const cached = sessionStorage.getItem("careerai_hub_counts_v1");
      if (cached) {
        const parsed = JSON.parse(cached);
        if (parsed?.ts && Date.now() - parsed.ts < 10 * 60 * 1000 && parsed.counts) {
          setHubCounts((prev) => ({ ...prev, ...parsed.counts }));
          return;
        }
      }
    } catch {}
    const timer = window.setTimeout(() => {
      if (!active || document.visibilityState === "hidden") return;
      fetch("/api/jobs/search?counts=1")
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (!active || !d || !d.counts || typeof d.counts !== "object") return;
          const clean: Record<string, number> = {};
          for (const [k, v] of Object.entries(d.counts as Record<string, unknown>)) {
            if (typeof v === "number" && v > 0) clean[k] = v;
          }
          try {
            sessionStorage.setItem("careerai_hub_counts_v1", JSON.stringify({ ts: Date.now(), counts: clean }));
          } catch {}
          setHubCounts((prev) => ({ ...prev, ...clean }));
        })
        .catch(() => {});
    }, 3500);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, []);
  const filteredColumns = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return HUB_COLUMNS;
    return HUB_COLUMNS.map((col) => ({
      ...col,
      links: col.links.filter((item) => item.label.toLowerCase().includes(q)),
    })).filter((col) => col.links.length > 0);
  }, [query]);

  return (
    <>
      <section
      aria-label="Explore Verified Career Hubs"
      className="w-full border-t border-slate-800/80 bg-slate-950 text-slate-100"
    >
      <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8 space-y-8">
        <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between border-b border-slate-800/80 pb-6">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-2 rounded-full border border-indigo-500/30 bg-indigo-500/10 px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-indigo-300">
              <span>Programmatic ATS Index</span>
            </div>
            <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-white">
              Explore Verified Career Hubs
            </h2>
            <p className="text-xs sm:text-sm text-slate-400 max-w-2xl">
              Direct employer openings, salary benchmarks, visa signals, and skills—continuously verified with zero aggregator clutter.
            </p>
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter hubs (e.g., SQL, Remote, SpaceX)..."
              aria-label="Filter career hubs"
              className="w-full sm:w-64 rounded-xl border border-slate-700/80 bg-slate-900/90 px-3.5 py-2 text-xs text-white placeholder:text-slate-500 focus:border-indigo-400 focus:outline-none"
            />
            <Link
              prefetch={false}
              href="/search"
              className="inline-flex items-center justify-center rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-indigo-500 whitespace-nowrap"
            >
              Browse All Verified Roles →
            </Link>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {filteredColumns.map((col) => (
            <div
              key={col.title}
              className="rounded-2xl border border-slate-800/90 bg-slate-900/60 p-5 shadow-sm transition hover:border-slate-700"
            >
              <div className="mb-3.5 flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-white">{col.title}</h3>
                <span className="rounded-md bg-slate-800 px-2 py-0.5 font-mono text-[10px] font-medium text-slate-300">
                  {col.badge}
                </span>
              </div>
              <ul className="space-y-2">
                {col.links.map((item) => (
                  <li key={item.href}>
                    <Link
                      prefetch={false}
                      href={item.href}
                      className="group flex items-center justify-between rounded-lg px-2 py-1.5 text-xs font-medium text-slate-300 transition hover:bg-slate-800/80 hover:text-white"
                    >
                      <span>{item.label}</span>
                      <span className="font-mono text-[11px] font-bold text-indigo-300 tabular-nums">{typeof hubCounts[item.href] === "number" ? `${hubCounts[item.href]} roles` : "Live"}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </div>
    </section>
  
      <div className="mt-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 rounded-xl border border-indigo-500/30 bg-indigo-950/50 px-4 py-3 text-xs text-slate-200">
        <div>
          <span className="font-bold text-white">Top 10 Preview Active:</span> Showing top matches per hub with live counts. Subscribe to unlock full hub access and alerts.
        </div>
        <a
          href="/pricing"
          className="inline-flex items-center justify-center rounded-lg bg-emerald-500 px-3.5 py-1.5 font-bold text-slate-950 transition hover:bg-emerald-400 whitespace-nowrap"
        >
          Subscribe for Full Access →
        </a>
      </div>
    </>
  );
}