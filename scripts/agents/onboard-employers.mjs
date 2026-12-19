import fs from "node:fs";
import path from "node:path";

const TODAY = new Date().toISOString().slice(0, 10);
const PORTFOLIO_PATH = "data/ats-portfolio.json";

const CANDIDATE_POOL = [
  // US Employers
  { company_name: "Figma", ats_provider: "greenhouse", board_slug: "figma", market: "US" },
  { company_name: "Linear", ats_provider: "ashby", board_slug: "linear", market: "US" },
  { company_name: "Scale AI", ats_provider: "lever", board_slug: "scaleai", market: "US" },
  { company_name: "Ramp", ats_provider: "ashby", board_slug: "ramp", market: "US" },
  { company_name: "Plaid", ats_provider: "lever", board_slug: "plaid", market: "US" },
  { company_name: "Cloudflare", ats_provider: "greenhouse", board_slug: "cloudflare", market: "US" },
  { company_name: "Notion", ats_provider: "ashby", board_slug: "notion", market: "US" },
  { company_name: "Snowflake", ats_provider: "ashby", board_slug: "snowflake", market: "US" },
  // UK Employers
  { company_name: "Wise", ats_provider: "greenhouse", board_slug: "wise", market: "UK" },
  { company_name: "Starling Bank", ats_provider: "greenhouse", board_slug: "starlingbank", market: "UK" },
  { company_name: "Octopus Energy", ats_provider: "lever", board_slug: "octoenergy", market: "UK" },
  { company_name: "Synthesia", ats_provider: "ashby", board_slug: "synthesia", market: "UK" },
  { company_name: "ElevenLabs", ats_provider: "ashby", board_slug: "elevenlabs", market: "UK" },
  { company_name: "Wayve", ats_provider: "greenhouse", board_slug: "wayve", market: "UK" },
  { company_name: "Checkout.com", ats_provider: "greenhouse", board_slug: "checkoutcom", market: "UK" },
  { company_name: "GoCardless", ats_provider: "greenhouse", board_slug: "gocardless", market: "UK" },
];

async function probeAtsBoard(candidate) {
  let url = "";
  if (candidate.ats_provider === "greenhouse") {
    url = `https://boards-api.greenhouse.io/v1/boards/${candidate.board_slug}/jobs`;
  } else if (candidate.ats_provider === "lever") {
    url = `https://api.lever.co/v0/postings/${candidate.board_slug}?mode=json`;
  } else if (candidate.ats_provider === "ashby") {
    url = `https://api.ashbyhq.com/posting-api/job-board/${candidate.board_slug}`;
  } else {
    return { ok: false, count: 0 };
  }

  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(10000) });
    if (!res.ok) return { ok: false, count: 0 };
    const data = await res.json();
    const jobs = Array.isArray(data) ? data : Array.isArray(data?.jobs) ? data.jobs : [];
    return { ok: jobs.length >= 3, count: jobs.length };
  } catch {
    return { ok: false, count: 0 };
  }
}

async function main() {
  const portfolio = JSON.parse(fs.readFileSync(PORTFOLIO_PATH, "utf8"));
  const existingKeys = new Set(
    portfolio.map((e) => `${String(e.ats_provider).toLowerCase()}:${String(e.board_slug).toLowerCase()}`)
  );

  const added = [];
  for (const cand of CANDIDATE_POOL) {
    const key = `${cand.ats_provider}:${cand.board_slug}`;
    if (existingKeys.has(key)) continue;
    const res = await probeAtsBoard(cand);
    if (res.ok) {
      portfolio.push({
        company_name: cand.company_name,
        ats_provider: cand.ats_provider,
        board_slug: cand.board_slug,
        discovery_source: "g38_weekly_auto",
      });
      existingKeys.add(key);
      added.push({ ...cand, activeRoles: res.count });
    }
  }

  if (added.length > 0) {
    fs.writeFileSync(PORTFOLIO_PATH, JSON.stringify(portfolio, null, 2) + "\n");
    const md = `# CareerAI Weekly Employer Onboarding (Gate G38) — ${TODAY}

**Onboarded This Run:** ${added.length} employers  
**New Portfolio Total:** ${portfolio.length} employers

## Added to \`data/ats-portfolio.json\`
${added.map((e) => `- **${e.company_name}** (${e.market}) — \`${e.ats_provider}:${e.board_slug}\` (${e.activeRoles} verified active roles)`).join("\n")}
`;
    fs.mkdirSync("docs/employer-growth", { recursive: true });
    fs.writeFileSync(path.join("docs/employer-growth", `${TODAY}-onboarded.md`), md);
    fs.writeFileSync(path.join("docs/employer-growth", "LATEST.md"), md);
  }

  console.log(`[G38 Onboard] Added=${added.length} | TotalPortfolio=${portfolio.length}`);
}

main().catch((err) => {
  console.error("[G38 Onboard] Fatal:", err);
  process.exit(1);
});
