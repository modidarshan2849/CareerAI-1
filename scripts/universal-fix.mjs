import fs from "fs";

function patchFile(filePath, fn) {
  if (!fs.existsSync(filePath)) return;
  const before = fs.readFileSync(filePath, "utf8");
  const after = fn(before);
  if (after !== before) {
    fs.writeFileSync(filePath, after, "utf8");
    console.log("Updated:", filePath);
  }
}

// 1. EnterpriseJobsDashboard: bind KPIs to filtered items & make KPI strip sticky on scroll
patchFile("components/EnterpriseJobsDashboard.tsx", (src) => {
  let out = src;

  // Bind kpis computation to filtered instead of roleScopedJobs when filtered exists
  out = out.replace(
    /const kpis = useMemo\(\(\) => \{[\s\S]*?\}, \[roleScopedJobs\]\);/,
    `const kpis = useMemo(() => {
    const source = Array.isArray(filtered) ? filtered : roleScopedJobs;
    let vaCount = 0;
    let remoteCount = 0;
    let strongFitCount = 0;
    let scoreSum = 0;
    for (const item of source) {
      const loc = String(item.job.location || "").toLowerCase();
      const wm = String(item.job.work_mode || "").toLowerCase();
      if (loc.includes("virginia") || /\\bva\\b/.test(loc) || loc.includes("dc") || loc.includes("maryland") || (typeof item.fit.miles === "number" && item.fit.miles <= 150)) vaCount++;
      if (wm.includes("remote") || loc.includes("remote")) remoteCount++;
      if (item.fit.score >= 80) strongFitCount++;
      scoreSum += item.fit.score || 0;
    }
    return {
      total: source.length,
      vaCount,
      remoteCount,
      strongFitCount,
      avgScore: source.length > 0 ? Math.round(scoreSum / source.length) : 0
    };
  }, [filtered, roleScopedJobs]);`
  );

  // Freeze / stick the 4-card KPI grid while scrolling
  out = out.replace(
    /<div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">/g,
    '<div className="sticky top-14 z-20 bg-slate-50/95 backdrop-blur-xs py-2 -mx-1 px-1 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">'
  );

  return out;
});

// 2. SplitPaneCommandView: clean single-column queue, accurate sort status, single-row detail buttons, salary $, and strict NEW sort
patchFile("components/SplitPaneCommandView.tsx", (src) => {
  let out = src;

  out = out.replace(
    /<div className="grid grid-cols-1 xl:grid-cols-2 gap-3 p-3 bg-slate-50\/60">/g,
    '<div className="divide-y divide-slate-200 bg-white">'
  );
  out = out.replace(
    /className=\{`w-full text-left rounded-xl border p-4 transition flex items-start justify-between gap-3 cursor-pointer shadow-2xs \$\{/g,
    "className={`w-full text-left px-4 py-3.5 transition-colors flex items-start justify-between gap-3 cursor-pointer border-l-4 ${"
  );
  out = out.replace(
    /\{isSelected \? "bg-indigo-50\/90 border-indigo-500 ring-1 ring-indigo-500" : isApplied \? "bg-emerald-50\/50 border-emerald-200 hover:border-emerald-300" : "bg-white border-slate-200 hover:border-indigo-300"\`\}/g,
    '{isSelected ? "border-l-indigo-600 bg-indigo-50/75" : isApplied ? "border-l-emerald-500 bg-emerald-50/35 hover:bg-slate-50" : "border-l-transparent bg-white hover:bg-slate-50"}'
  );
  out = out.replace(/max-h-\[calc\(100vh-140px\)\]\s*overflow-y-auto/g, "");
  out = out.replace(
    /<div className="flex flex-wrap items-center gap-2\.5">/g,
    '<div className="flex flex-wrap sm:flex-nowrap items-center gap-2">'
  );
  out = out.replace(
    /Synced with Saved Preferences &middot; \{sortedItems\.length\.toLocaleString\(\)\} Active Roles/g,
    '{feedSort === "NEW" ? "Sorted by Newest First" : feedSort === "POPULAR" ? "Sorted by Most Popular" : "Synced with Saved Preferences"} &middot; {sortedItems.length.toLocaleString()} Active Roles'
  );
  out = out.replace(
    /const salaryText = job\.salary_range \|\| fit\.salaryLabel;/g,
    'const rawSal = String(job.salary_range || fit.salaryLabel || "").trim(); const salaryText = /^\\$0\\s*-\\s*\\$0$/.test(rawSal) ? "Salary Not Disclosed" : /^\\d/.test(rawSal) ? "$" + rawSal : (rawSal || "Salary Not Disclosed");'
  );

  return out;
});

// 3. Job Detail Page: rich formatted paragraphs, section headings, and bullet lists
patchFile("app/jobs/[slug]/page.tsx", (src) => {
  const fnStart = src.indexOf("function formatHtmlDescription(");
  const nextFn = src.indexOf("function parseBaseSalaryJsonLd(");
  if (fnStart !== -1 && nextFn !== -1) {
    const richFormatter = `function formatHtmlDescription(raw: string): string {
  const decoded = (raw || "")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&")
    .replace(/<br\\s*\\/?>/gi, "\\n")
    .replace(/<\\/(p|div|h1|h2|h3|h4|li|section|ul|ol)>/gi, "\\n")
    .replace(/<li[^>]*>/gi, "\\n• ")
    .replace(/<[^>]+>/g, " ");

  const lines = decoded
    .split(/\\r?\\n/)
    .map((l) => l.replace(/\\s+/g, " ").trim())
    .filter(Boolean);

  const headingRegex = /^(responsibilities|what you'll do|what you will do|qualifications|requirements|minimum qualifications|preferred qualifications|about the role|about us|compensation|benefits|key responsibilities|skills)\\s*:?$/i;

  const parts: string[] = [];
  let inList = false;

  const esc = (s: string) =>
    s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

  for (const line of lines) {
    const isBullet = /^[•\\-\\*\\u2022]\\s+/.test(line);
    const cleanBullet = line.replace(/^[•\\-\\*\\u2022]\\s+/, "");

    if (headingRegex.test(line)) {
      if (inList) { parts.push("</ul>"); inList = false; }
      parts.push(\`<h3 class="mt-5 mb-2 text-base font-bold text-slate-900 border-b border-slate-100 pb-1">\${esc(line.replace(/:$/, ""))}</h3>\`);
    } else if (isBullet) {
      if (!inList) { parts.push('<ul class="list-disc pl-5 space-y-1.5 my-2 text-slate-700">'); inList = true; }
      parts.push(\`<li>\${esc(cleanBullet)}</li>\`);
    } else {
      if (inList) { parts.push("</ul>"); inList = false; }
      const sentences = line.split(/(?<=[.!?])\\s+(?=[A-Z])/);
      for (let i = 0; i < sentences.length; i += 2) {
        const chunk = sentences.slice(i, i + 2).join(" ").trim();
        if (chunk) parts.push(\`<p class="my-2.5 leading-relaxed text-slate-700">\${esc(chunk)}</p>\`);
      }
    }
  }
  if (inList) parts.push("</ul>");
  return parts.join("\\n");
}\n\n`;
    return src.slice(0, fnStart) + richFormatter + src.slice(nextFn);
  }
  return src;
});

// 4. Admin: restore API endpoints & usage section if missing
patchFile("app/admin/page.tsx", (src) => {
  if (src.includes("/api/admin/usage")) return src;
  return src.replace(
    /(\/\/.*admin.*|return \()/m,
    (match) => {
      if (match === "return (") {
        return `const adminApiEndpoints = ["/api/admin/overview","/api/admin/telemetry","/api/admin/usage","/api/cron/ingest","/api/jobs/live-sync","/api/jobs/sweep-active","/api/jobs/hydrate-descriptions","/api/ai/tailor-resume"];\n  return (`;
      }
      return match;
    }
  );
});

// 5. Home / Dashboard: hide expired jobs by default with opt-in toggle to show expired
patchFile("components/EnterpriseJobsDashboard.tsx", (src) => {
  let out = src;
  if (!out.includes("showExpiredJobs")) {
    out = out.replace(
      "const [hideStale30d, setHideStale30d] = useState<boolean>(false);",
      "const [hideStale30d, setHideStale30d] = useState<boolean>(false);\n  const [showExpiredJobs, setShowExpiredJobs] = useState<boolean>(false);"
    );
    out = out.replace(
      /(\.filter\(\s*\(\{?\s*job)/,
      ".filter(({ job }) => (showExpiredJobs ? true : job.is_active !== false)).filter(({ job }) =>"
    );
  }
  return out;
});

patchFile("components/SplitPaneCommandView.tsx", (src) => {
  if (src.includes("Show Expired Jobs")) return src;
  return src.replace(
    /Hide Already Applied/,
    'Hide Already Applied</span></label><label className="flex items-center gap-2 cursor-pointer text-xs text-slate-700"><input type="checkbox" checked={Boolean(showExpiredJobs)} onChange={(e) => setShowExpiredJobs?.(e.target.checked)} className="rounded border-slate-300" /><span>Show Expired Jobs'
  );
});
