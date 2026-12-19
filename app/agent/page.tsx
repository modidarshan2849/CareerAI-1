import { latestAgentReport, snapshotHistory } from "@/lib/generated/agentSnapshotData";

export const dynamic = "force-dynamic";

interface CheckItem {
  name: string;
  passed: boolean;
  detail: string;
}

interface AgentReport {
  agent: string;
  status: "PASS" | "WARN" | "FAIL";
  passedCount: number;
  totalCount: number;
  checks: CheckItem[];
  blockers: string[];
  warnings: string[];
  ideas?: string[];
}

interface RollupBucket {
  key: string;
  runs: number;
  readyRuns: number;
  blockedRuns: number;
  avgPassRatePct: number;
  latestDecision: "READY" | "BLOCKED";
  lastUpdated: string;
}

interface HourlyItem {
  hourKey: string;
  mode: "full" | "fast";
  decision: "READY" | "BLOCKED";
  passedChecks: number;
  totalChecks: number;
  warningsCount: number;
}

interface AgentReportShape {
  generatedAt?: string;
  decision?: "READY" | "BLOCKED";
  passedChecks?: number;
  totalChecks?: number;
  totalBlockers?: number;
  totalWarnings?: number;
  agents?: AgentReport[];
}

interface SnapshotHistoryShape {
  hourly?: HourlyItem[];
  daily?: Record<string, RollupBucket>;
  weekly?: Record<string, RollupBucket>;
  monthly?: Record<string, RollupBucket>;
}

export default function AgentCommandPage() {
  const report = latestAgentReport as unknown as AgentReportShape;
  const store = snapshotHistory as unknown as SnapshotHistoryShape;

  const agents: AgentReport[] = Array.isArray(report.agents) ? report.agents : [];
  const hourly: HourlyItem[] = Array.isArray(store.hourly)
    ? [...store.hourly].reverse().slice(0, 24)
    : [];
  const dailyList: RollupBucket[] = Object.values(store.daily ?? {}).reverse().slice(0, 7);
  const weeklyList: RollupBucket[] = Object.values(store.weekly ?? {}).reverse().slice(0, 4);
  const monthlyList: RollupBucket[] = Object.values(store.monthly ?? {}).reverse().slice(0, 6);

  const decision = report.decision ?? "READY";
  const passedChecks = report.passedChecks ?? 0;
  const totalChecks = report.totalChecks ?? 0;
  const blockers = report.totalBlockers ?? 0;
  const warnings = report.totalWarnings ?? 0;

  return (
    <main className="mx-auto max-w-6xl space-y-8 px-4 py-8 text-slate-900">
      <OpsTrafficLightBanner />
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">CareerAI Multi-Agent Command Center</h1>
          <p className="text-sm text-slate-600">
            Manager scorecard, 11 specialist agents, hourly snapshots, and day/week/month growth rollups ($0 cost)
          </p>
        </div>
        <div className="flex items-center gap-3">
          <span
            className={`rounded-full px-3 py-1 text-xs font-semibold ${
              decision === "READY"
                ? "bg-emerald-100 text-emerald-800"
                : "bg-rose-100 text-rose-800"
            }`}
          >
            Manager Decision: {decision}
          </span>
          <span className="text-xs text-slate-500">
            {report.generatedAt ? `Updated: ${report.generatedAt}` : "Run npm run agents:check"}
          </span>
        </div>
      </header>

      <section className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        <div className="rounded-lg border border-slate-200 bg-white p-4">
          <div className="text-xs font-medium text-slate-500">Checks Passed</div>
          <div className="mt-1 text-2xl font-bold">
            {passedChecks}/{totalChecks}
          </div>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-4">
          <div className="text-xs font-medium text-slate-500">Blockers</div>
          <div className="mt-1 text-2xl font-bold">{blockers}</div>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-4">
          <div className="text-xs font-medium text-slate-500">Warnings</div>
          <div className="mt-1 text-2xl font-bold">{warnings}</div>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-4">
          <div className="text-xs font-medium text-slate-500">Active Agents</div>
          <div className="mt-1 text-2xl font-bold">{agents.length}</div>
        </div>
      </section>

      <section className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <div className="rounded-lg border border-slate-200 bg-white p-4">
          <h2 className="text-sm font-semibold text-slate-800">Daily Rollups</h2>
          <div className="mt-3 space-y-2 text-xs">
            {dailyList.length === 0 ? (
              <p className="text-slate-500">No daily snapshots recorded yet.</p>
            ) : (
              dailyList.map((b) => (
                <div key={b.key} className="flex items-center justify-between border-b border-slate-100 pb-1.5">
                  <span className="font-medium">{b.key}</span>
                  <span>
                    {b.runs} runs · {b.avgPassRatePct}% · {b.latestDecision}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-4">
          <h2 className="text-sm font-semibold text-slate-800">Weekly Rollups</h2>
          <div className="mt-3 space-y-2 text-xs">
            {weeklyList.length === 0 ? (
              <p className="text-slate-500">No weekly snapshots recorded yet.</p>
            ) : (
              weeklyList.map((b) => (
                <div key={b.key} className="flex items-center justify-between border-b border-slate-100 pb-1.5">
                  <span className="font-medium">{b.key}</span>
                  <span>
                    {b.runs} runs · {b.avgPassRatePct}% · {b.latestDecision}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-4">
          <h2 className="text-sm font-semibold text-slate-800">Monthly Rollups</h2>
          <div className="mt-3 space-y-2 text-xs">
            {monthlyList.length === 0 ? (
              <p className="text-slate-500">No monthly snapshots recorded yet.</p>
            ) : (
              monthlyList.map((b) => (
                <div key={b.key} className="flex items-center justify-between border-b border-slate-100 pb-1.5">
                  <span className="font-medium">{b.key}</span>
                  <span>
                    {b.runs} runs · {b.avgPassRatePct}% · {b.latestDecision}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      </section>

      <section className="space-y-4">
        <h2 className="text-lg font-semibold">Specialist Agent Reports</h2>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {agents.map((a) => (
            <article key={a.agent} className="rounded-lg border border-slate-200 bg-white p-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-semibold text-slate-900">{a.agent}</h3>
                <span
                  className={`rounded px-2 py-0.5 text-xs font-semibold ${
                    a.status === "PASS"
                      ? "bg-emerald-100 text-emerald-800"
                      : a.status === "WARN"
                        ? "bg-amber-100 text-amber-800"
                        : "bg-rose-100 text-rose-800"
                  }`}
                >
                  {a.status} ({a.passedCount}/{a.totalCount})
                </span>
              </div>

              <ul className="mt-3 space-y-1 text-xs text-slate-700">
                {(a.checks ?? []).map((c) => (
                  <li key={c.name}>
                    <span className="font-semibold">{c.passed ? "✓" : "✗"} {c.name}:</span> {c.detail}
                  </li>
                ))}
              </ul>

              {(a.warnings ?? []).length > 0 && (
                <div className="mt-2 space-y-1 text-xs text-amber-800">
                  {a.warnings.map((w) => (
                    <div key={w}>WARN: {w}</div>
                  ))}
                </div>
              )}

              {(a.ideas ?? []).length > 0 && (
                <div className="mt-2 space-y-1 text-xs text-indigo-800">
                  {(a.ideas ?? []).map((idea) => (
                    <div key={idea}>IDEA: {idea}</div>
                  ))}
                </div>
              )}
            </article>
          ))}
        </div>
      </section>

      <section className="rounded-lg border border-slate-200 bg-white p-4">
        <h2 className="text-base font-semibold">Recent Hourly Snapshots (Latest 24)</h2>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500">
                <th className="py-2 pr-4">Hour (UTC)</th>
                <th className="py-2 pr-4">Mode</th>
                <th className="py-2 pr-4">Decision</th>
                <th className="py-2 pr-4">Checks</th>
                <th className="py-2 pr-4">Warnings</th>
              </tr>
            </thead>
            <tbody>
              {hourly.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-3 text-slate-500">
                    No hourly snapshots yet.
                  </td>
                </tr>
              ) : (
                hourly.map((h) => (
                  <tr key={h.hourKey} className="border-b border-slate-100">
                    <td className="py-2 pr-4 font-mono">{h.hourKey}</td>
                    <td className="py-2 pr-4">{h.mode}</td>
                    <td className="py-2 pr-4 font-semibold">{h.decision}</td>
                    <td className="py-2 pr-4">
                      {h.passedChecks}/{h.totalChecks}
                    </td>
                    <td className="py-2 pr-4">{h.warningsCount}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </main>
  );
}


function OpsTrafficLightBanner() {
  const r = (latestAgentReport || {}) as unknown as AgentReportShape;
  const blockers = Number(r.totalBlockers || 0);
  const warnings = Number(r.totalWarnings || 0);
  const tone = r.decision === "BLOCKED" || blockers > 0 ? "RED" : warnings > 0 ? "YELLOW" : "GREEN";
  const styles =
    tone === "RED"
      ? "border-rose-500/40 bg-rose-500/10 text-rose-200"
      : tone === "YELLOW"
      ? "border-amber-500/40 bg-amber-500/10 text-amber-200"
      : "border-emerald-500/40 bg-emerald-500/10 text-emerald-200";
  const msg =
    tone === "RED"
      ? `Blocked: ${blockers} blocker(s) detected in latest agent sweep. Review failed checks below.`
      : tone === "YELLOW"
      ? `Healthy with ${warnings} warning(s): All ${r.passedChecks ?? 0}/${r.totalChecks ?? 0} checks passed.`
      : `All Clear: ${r.passedChecks ?? 0}/${r.totalChecks ?? 0} checks passed with 0 blockers.`;
  return (
    <div className={`mb-4 rounded-xl border px-4 py-3 text-xs font-medium flex flex-wrap items-center justify-between gap-2 ${styles}`}>
      <span><strong>AGENT FLEET: {tone}</strong> — {msg}</span>
      <span className="font-mono text-[11px] opacity-80">38-Gate Autonomous Ops</span>
    </div>
  );
}
