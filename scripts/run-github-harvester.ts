import { runPortfolioSync } from "../lib/atsPortfolioHarvester";

async function main() {
  console.log("[GitHub Harvester] Starting full ATS portfolio sync (limit=25, discoverFromJobs=true)...");
  const result = await runPortfolioSync({
    companiesLimit: 25,
    discoverFromJobs: true,
    engine: "github_actions",
  });
  console.log(JSON.stringify(result, null, 2));
  if (!result.ok) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error("[GitHub Harvester] Fatal error:", err);
  process.exit(1);
});
