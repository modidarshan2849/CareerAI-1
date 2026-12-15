import fs from "node:fs";
import path from "node:path";

function patchNegativeZero(filePath) {
  if (!fs.existsSync(filePath)) return;
  let content = fs.readFileSync(filePath, "utf8");
  const updated = content
    .replace(/\(([a-zA-Z0-9_$]+)===-0\)/g, "(Object.is($1,-0))")
    .replace(/\(-0===([a-zA-Z0-9_$]+)\)/g, "(Object.is($1,-0))")
    .replace(/([a-zA-Z0-9_$]+)===-0/g, "Object.is($1,-0)")
    .replace(/-0===([a-zA-Z0-9_$]+)/g, "Object.is($1,-0)");
  if (updated !== content) {
    fs.writeFileSync(filePath, updated);
  }
}

const hPath = ".open-next/server-functions/default/handler.mjs";
if (fs.existsSync(hPath)) {
  const patched = fs.readFileSync(hPath, "utf8").replace(
    /function setNextjsServerWorkingDirectory\(\)\{process\.chdir\(""\)\}/g,
    'function setNextjsServerWorkingDirectory(){try{if(process.cwd())process.chdir(process.cwd())}catch{}}'
  );
  fs.writeFileSync(hPath, patched);
  patchNegativeZero(hPath);
}

const chunksDir = ".open-next/server-functions/default/.next/server/chunks";
if (fs.existsSync(chunksDir)) {
  for (const entry of fs.readdirSync(chunksDir)) {
    if (entry.endsWith(".js")) {
      patchNegativeZero(path.join(chunksDir, entry));
    }
  }
}

const wPath = ".open-next/worker.js";
if (fs.existsSync(wPath)) {
  let wCode = fs.readFileSync(wPath, "utf8");
  const scheduledHook = `    async scheduled(controller, env, ctx) {
        const headers = { "x-health-gate": "1", ...(env.CRON_SECRET ? { Authorization: \`Bearer \${env.CRON_SECRET}\` } : {}) };
        ctx.waitUntil((async () => {
            try {
                await fetch("https://careerai.careerai-intel.workers.dev/api/cron/ingest", { headers });
                await fetch("https://careerai.careerai-intel.workers.dev/api/cron/sync-jobs", { headers });
            } catch (err) {
                console.error("Scheduled cron error:", err);
            }
        })());
    },
    async fetch(request, env, ctx) {`;

  if (!wCode.includes("async scheduled(") && wCode.includes("    async fetch(request, env, ctx) {")) {
    wCode = wCode.replace("    async fetch(request, env, ctx) {", scheduledHook);
    fs.writeFileSync(wPath, wCode);
  }
}
