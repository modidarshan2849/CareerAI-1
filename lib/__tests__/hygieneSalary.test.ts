import assert from "node:assert/strict";

const badUpperRe = new RegExp("([£$][\\d,]+(?:\\.\\d+)?(?:\\s*[kK])?)\\s*(?:[-–—]|to)\\s*[£$]?((?<![0-9.,])(?:[1-9]|[1-9][0-9]|[1-9][0-9]{2})(?![0-9.,kKmM]))(?:\\.00)?\\b", "gi");

function cleanSalaryDisplay(raw: string): string {
  return String(raw || "")
    .replace(/\s*[\r\n]+\s*/g, " ")
    .trim()
    .replace(badUpperRe, "$1+");
}

function formatLocationLine(location: string, workMode: string): string {
  const loc = String(location || "United States").trim();
  const wm = String(workMode || "").trim();
  if (!wm || loc.toLowerCase().includes(wm.toLowerCase())) return loc;
  return `${loc} · ${wm}`;
}

assert.equal(cleanSalaryDisplay("$155,000 - $3"), "$155,000+");
assert.equal(cleanSalaryDisplay("$225,000\n- $275,000"), "$225,000 - $275,000");
assert.equal(cleanSalaryDisplay("$137,000 - $165,000"), "$137,000 - $165,000");
assert.equal(formatLocationLine("Remote - USA", "Remote"), "Remote - USA");
assert.equal(formatLocationLine("New York, NY", "Hybrid"), "New York, NY · Hybrid");
console.log("HYGIENE_SALARY_TESTS_OK: 5 passed, 0 failed");
