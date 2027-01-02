import { execSync } from "node:child_process";

function run(cmd) {
  try {
    return execSync(cmd, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  } catch (err) {
    return `ERR: ${(err.stderr || err.message || "").toString().trim().slice(0, 160)}`;
  }
}

const head = run("git rev-parse --short HEAD");
const branch = run("git branch --show-current");
const runs = run("gh run list --limit 5 --json workflowName,conclusion,createdAt 2>/dev/null || true");
const headers = run('curl -sS -m 15 -A "CareerAI-Ops/1.0" -D - -o /dev/null "https://careerai.careerai-intel.workers.dev/api/jobs/verified?page=0&limit=1"');
const totalMatch = headers.match(/x-careerai-total:\s*(\d+)/i);
const laneMatch = headers.match(/x-careerai-failover-lane:\s*([^\r\n]+)/i);

console.log(`Branch/HEAD: ${branch}@${head}`);
console.log(`Feed Total: ${totalMatch ? totalMatch[1] : "unknown"} | Lane: ${laneMatch ? laneMatch[1] : "unknown"}`);
if (runs && !runs.startsWith("ERR:")) {
  console.log("Recent GH Runs:", runs);
}
