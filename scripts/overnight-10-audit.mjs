import fs from "node:fs";
import { extractTextSalary, isAggregatorOrNonJobGlobal } from "../lib/universalJobGuards.mjs";

const APPLY = process.argv.includes("--apply");
const BATCH_SIZE = 10;
const CHECKPOINT_PATH = ".overnight-10-checkpoint.json";
const REPORT_PATH = ".overnight-10-report.json";
const SLEEP_MS = 1200;

const env = Object.fromEntries(
  fs.readFileSync(".env.local", "utf8")
    .split(/\r?\n/)
    .filter((l) => l && !l.startsWith("#") && l.includes("="))
    .map((l) => {
      const i = l.indexOf("=");
      return [l.slice(0, i).trim(), l.slice(i + 1).trim().replace(/^["']|["']$/g, "")];
    })
);

const base = env.NEXT_PUBLIC_SUPABASE_URL || env.SUPABASE_URL;
const key = env.SUPABASE_SERVICE_ROLE_KEY;
if (!base || !key) throw new Error("Missing Supabase URL or service role key in .env.local");

const headers = {
  apikey: key,
  Authorization: `Bearer ${key}`,
  "Content-Type": "application/json",
};

const state = fs.existsSync(CHECKPOINT_PATH)
  ? JSON.parse(fs.readFileSync(CHECKPOINT_PATH, "utf8"))
  : { offset: 0, scanned: 0, aggFlags: 0, truncatedDesc: 0, recoverableSal: 0, patched: 0, errors: 0 };

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

while (true) {
  const url =
    `${base}/rest/v1/verified_jobs?is_active=eq.true` +
    `&order=id.asc&limit=${BATCH_SIZE}&offset=${state.offset}` +
    `&select=id,company,req_id,title,url,source,country_code,state,salary_range,description`;

  const res = await fetch(url, { headers });
  if (!res.ok) {
    console.error("FETCH_ERR", res.status, await res.text());
    state.errors += 1;
    break;
  }

  const batch = await res.json();
  if (!Array.isArray(batch) || batch.length === 0) {
    console.log("COMPLETE", state);
    break;
  }

  for (const job of batch) {
    state.scanned += 1;
    const desc = String(job.description || "");
    const isTruncated = /<[^>]*$|style=&q/i.test(desc.slice(-40));
    if (isTruncated) state.truncatedDesc += 1;

    const isAgg =
      isAggregatorOrNonJobGlobal(job) ||
      /jobzmall/i.test(`${job.source || ""} ${job.url || ""}`);
    if (isAgg) {
      state.aggFlags += 1;
      if (APPLY) {
        const p = await fetch(`${base}/rest/v1/verified_jobs?id=eq.${encodeURIComponent(job.id)}`, {
          method: "PATCH",
          headers,
          body: JSON.stringify({ is_active: false }),
        });
        if (p.ok) state.patched += 1;
      }
    }

    const sal = String(job.salary_range || "").trim();
    if (!sal || /not\s*disclosed/i.test(sal)) {
      const cleaned = desc.replace(/according to jobzmall[^.\n]*[.\n]?/gi, " ");
      const rec = extractTextSalary(cleaned, job.country_code || "US");
      if (rec) {
        state.recoverableSal += 1;
        if (APPLY) {
          const p = await fetch(`${base}/rest/v1/verified_jobs?id=eq.${encodeURIComponent(job.id)}`, {
            method: "PATCH",
            headers,
            body: JSON.stringify({ salary_range: rec }),
          });
          if (p.ok) state.patched += 1;
        }
      }
    }
  }

  state.offset += batch.length;
  fs.writeFileSync(CHECKPOINT_PATH, JSON.stringify(state, null, 2));
  fs.writeFileSync(REPORT_PATH, JSON.stringify({ updatedAt: new Date().toISOString(), apply: APPLY, ...state }, null, 2));

  if (state.scanned % 500 === 0) {
    console.log("PROGRESS", { apply: APPLY, ...state });
  }

  if (batch.length < BATCH_SIZE) {
    console.log("REACHED_END", state);
    break;
  }
  await sleep(SLEEP_MS);
}
