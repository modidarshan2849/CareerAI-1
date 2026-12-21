import assert from "node:assert/strict";
import {
  isUuidOrHexJunk,
  isStrictUsJob,
  normalizeCompText,
  extractAshbyCompensation,
  cleanDescriptionMarkdown,
  hasSupabaseAuthCookie,
} from "../gateHardening";

// 1. UUID/hex title rejection
assert.equal(isUuidOrHexJunk("110e3471 63a1 45da A6e1 6744c7ca3d79"), true);
assert.equal(
  isStrictUsJob({
    title: "110e3471 63a1 45da A6e1 6744c7ca3d79",
    company: "VERIFIED EMPLOYER",
    country_code: "US",
    location: "United States",
  }),
  false
);

// 2. Foreign currency, GL/GB codes & stray ### rejection
assert.equal(
  isStrictUsJob({
    title: "Deal Intelligence Analyst",
    company: "Cloudflare",
    country_code: "US",
    location: "Hybrid",
    salary_range: "€40,000 - €54,000",
  }),
  false
);
assert.equal(
  isStrictUsJob({
    title: "Forward Deployed Engineer",
    company: "Cohere",
    country_code: "GL",
    location: "Ottawa",
  }),
  false
);
assert.equal(
  isStrictUsJob({
    title: "Director, Enterprise Sales",
    company: "Databricks",
    country_code: "GL",
    location: "Milan, Italy",
    salary_range: "€236,000 - €320,000",
  }),
  false
);
assert.equal(
  isStrictUsJob({
    title: "Enterprise Sales Director",
    company: "Databricks",
    country_code: "GB",
    location: "London, United Kingdom",
  }),
  false
);
assert.equal(cleanDescriptionMarkdown("###\n\nABOUT US\n\n### Details"), "ABOUT US\n\nDetails");

// 3. Ashby OpenAI & Ramp structured compensation + multi-location US eligibility
assert.equal(normalizeCompText("$266K – $385K • Offers Equity"), "$266,000 - $385,000");
assert.equal(normalizeCompText("$167.2K – $229.9K • Offers Equity"), "$167,200 - $229,900");
assert.equal(
  extractAshbyCompensation({
    compensation: { compensationTierSummary: "$266K – $385K • Offers Equity" },
  }),
  "$266,000 - $385,000"
);
assert.equal(
  extractAshbyCompensation({
    compensation: {
      summaryComponents: [
        { compensationType: "Salary", currencyCode: "USD", minValue: 167200, maxValue: 229900 },
      ],
    },
  }),
  "$167,200 - $229,900"
);
assert.equal(
  isStrictUsJob({
    title: "Senior Business Systems Analyst, Post-Sales",
    company: "Ramp",
    country_code: "US",
    location: "New York, NY (HQ); Remote (Canada); Remote (US); San Francisco, CA",
    salary_range: "$167,200 - $229,900",
  }),
  true
);

// 4. Real Supabase SSR auth cookie detection
assert.equal(hasSupabaseAuthCookie([{ name: "sb-abcdefghij-auth-token.0", value: "jwt" }]), true);
assert.equal(hasSupabaseAuthCookie([{ name: "unrelated", value: "1" }]), false);

// 5. Foreign URL paths (Taiwan-Hsinchu), France titles tagged US, and Lever QA junk
assert.equal(isStrictUsJob({ title: "Data Systems Analyst", company: "NVIDIA", country_code: "US", location: "United States", url: "https://nvidia.wd5.myworkdayjobs.com/en-US/NVIDIAExternalCareerSite/job/Taiwan-Hsinchu/Data-Systems-Analyst_JR2020799" } as any), false);
assert.equal(isStrictUsJob({ title: "Global Payroll Operations Specialist - France", company: "Rippling", country_code: "US", location: "Remote" }), false);
assert.equal(isStrictUsJob({ title: "Kritika Bug Bash Job 2", company: "LinkedIn Live", country_code: "US", location: "United States" }), false);
console.log("GATE_HARDENING_END_TO_END: ALL PASSED");
