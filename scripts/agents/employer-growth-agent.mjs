import fs from "node:fs";
import path from "node:path";

const TODAY = new Date().toISOString().slice(0, 10);

// Curated US & UK high-signal ATS candidates (Greenhouse / Lever / Ashby)
const CANDIDATE_SEED = [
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

export async function runEmployerGrowthAgent() {
  const portfolio = JSON.parse(fs.readFileSync("data/ats-portfolio.json", "utf8"));
  const existingKeys = new Set(
    portfolio.map((e) => `${String(e.ats_provider).toLowerCase()}:${String(e.board_slug).toLowerCase()}`)
  );

  const missing = CANDIDATE_SEED.filter(
    (c) => !existingKeys.has(`${c.ats_provider}:${c.board_slug}`)
  );

  const verifiedUs = [];
  const verifiedUk = [];

  for (const cand of missing) {
    const res = await probeAtsBoard(cand);
    if (res.ok) {
      const entry = { ...cand, activeRoles: res.count };
      if (cand.market === "US") verifiedUs.push(entry);
      else verifiedUk.push(entry);
    }
  }

  const p2 = [];
  if (verifiedUs.length > 0) {
    p2.push(
      `**[G38] Verified US Employer Candidates (${verifiedUs.length})**: ` +
        verifiedUs.map((e) => `${e.company_name} (\`${e.ats_provider}:${e.board_slug}\`, ${e.activeRoles} roles)`).join(", ")
    );
  }
  if (verifiedUk.length > 0) {
    p2.push(
      `**[G38] Verified UK Employer Candidates (${verifiedUk.length})**: ` +
        verifiedUk.map((e) => `${e.company_name} (\`${e.ats_provider}:${e.board_slug}\`, ${e.activeRoles} roles)`).join(", ")
    );
  }

  const md = `# CareerAI Weekly Employer Growth Audit (Gate G38) — ${TODAY}

**Current Portfolio Size:** ${portfolio.length} employers  
**Verified New US Candidates (>=3 active roles):** ${verifiedUs.length}  
**Verified New UK Candidates (>=3 active roles):** ${verifiedUk.length}

## Ready to Onboard (US)
${verifiedUs.length ? verifiedUs.map((e) => `- **${e.company_name}** — \`${e.ats_provider}:${e.board_slug}\` (${e.activeRoles} active roles)`).join("\n") : "- All seeded US candidates already in portfolio."}

## Ready to Onboard (UK)
${verifiedUk.length ? verifiedUk.map((e) => `- **${e.company_name}** — \`${e.ats_provider}:${e.board_slug}\` (${e.activeRoles} active roles)`).join("\n") : "- All seeded UK candidates already in portfolio."}
`;

  fs.mkdirSync("docs/employer-growth", { recursive: true });
  fs.writeFileSync(path.join("docs/employer-growth", `${TODAY}.md`), md);
  fs.writeFileSync(path.join("docs/employer-growth", "LATEST.md"), md);

  return {
    agent: "employer-growth-agent",
    status: "PASS",
    gatesChecked: ["G38"],
    p0: [],
    p1: [],
    p2,
    metrics: {
      portfolioSize: portfolio.length,
      verifiedUsCount: verifiedUs.length,
      verifiedUkCount: verifiedUk.length,
    },
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  runEmployerGrowthAgent()
    .then((r) => {
      console.log(
        `[Employer Growth Agent] Portfolio=${r.metrics.portfolioSize} | Verified New US=${r.metrics.verifiedUsCount} | Verified New UK=${r.metrics.verifiedUkCount}`
      );
    })
    .catch((err) => {
      console.error("[Employer Growth Agent] Fatal:", err);
      process.exit(1);
    });
}
