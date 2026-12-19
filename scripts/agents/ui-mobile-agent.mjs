import fs from "node:fs";

export async function runUiMobileAgent() {
  const p0 = [];
  const p1 = [];
  const p2 = [];

  const adminPage = fs.readFileSync("app/admin/page.tsx", "utf8");
  const archPage = fs.readFileSync("app/admin/architecture/page.tsx", "utf8");
  if (!adminPage.includes("38-Gate Auto") || !adminPage.includes("6 KV shards")) {
    p1.push("**[G29] Admin Overview Parity**: `app/admin/page.tsx` missing `38-Gate Auto` or `6 KV shards` copy.");
  }
  if (!archPage.includes("Auto-Heal 38 Gates") || !archPage.includes("shards 0..5")) {
    p1.push("**[G29] Admin Architecture Parity**: `app/admin/architecture/page.tsx` missing `Auto-Heal 38 Gates` or `shards 0..5` copy.");
  }

  const pkg = JSON.parse(fs.readFileSync("package.json", "utf8"));
  const capCore = pkg.dependencies?.["@capacitor/core"] || pkg.devDependencies?.["@capacitor/core"] || "";
  const capAndroid = pkg.dependencies?.["@capacitor/android"] || pkg.devDependencies?.["@capacitor/android"] || "";
  if (capCore && capAndroid && capCore.replace(/^\D+/, "").split(".")[0] !== capAndroid.replace(/^\D+/, "").split(".")[0]) {
    p2.push(`**[G30] Capacitor Peer Mismatch**: \`@capacitor/core\` (${capCore}) vs \`@capacitor/android\` (${capAndroid}) — align in Phase 4 to drop \`--legacy-peer-deps\`.`);
  }

  const status = p0.length > 0 ? "FAIL" : p1.length > 0 ? "WARN" : "PASS";
  return {
    agent: "ui-mobile-agent",
    status,
    gatesChecked: ["G29-G31"],
    p0,
    p1,
    p2,
    metrics: { capCore, capAndroid },
  };
}
