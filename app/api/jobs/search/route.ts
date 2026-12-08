import { readJobsFailoverSnapshot, isQuotaOrUpstreamFailure } from "@/lib/jobsFailoverLane";
import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

export const dynamic = "force-dynamic";

function localizeApiJobSalary(job: any) {
  const cc = String(job?.country_code || "").trim().toUpperCase();
  const loc = String(job?.location || "").toLowerCase();
  const isUk =
    cc === "GB" ||
    cc === "UK" ||
    (!/\bukraine\b/i.test(loc) &&
      !/\b(united\s*states|usa|cambridge,\s*ma|massachusetts)\b/i.test(loc) &&
      /\b(united\s*kingdom|\buk\b|london|manchester|edinburgh|birmingham|bristol|leeds|glasgow|cambridge|oxford|england|scotland|wales)\b/i.test(loc));
  if (!isUk || !job?.salary_range) return job;
  return {
    ...job,
    country_code: "GB",
    salary_range: String(job.salary_range).replace(/\$/g, "£"),
  };
}

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const q = (searchParams.get("q") || "").trim();
  const country = (searchParams.get("country") || "").trim().toUpperCase();
  const offset = Math.max(0, Number(searchParams.get("offset") || 0));
  const limit = Math.min(200, Math.max(10, Number(searchParams.get("limit") || 100)));

  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "";
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "";
  const sb = createClient(url, key, { auth: { persistSession: false } });

  let query = sb
    .from("verified_jobs")
    .select("*", { count: "exact" })
    .or("is_active.eq.true,is_active.is.null")
    .order("first_seen_at", { ascending: false, nullsFirst: false })
    .range(offset, offset + limit - 1);

  if (country === "GB" || country === "UK") {
    query = query.not("location", "ilike", "%United States%").not("location", "ilike", "%Cambridge, MA%").not("location", "ilike", "%Ukraine%").not("location", "ilike", "%Manchester, NH%").not("location", "ilike", "%London, OH%").not("location", "ilike", "%Oxford, MS%").not("location", "ilike", "%USA%");
    query = query.or("country_code.eq.GB,location.ilike.%United Kingdom%,location.ilike.%London%,location.ilike.%Manchester%,location.ilike.%Edinburgh%,location.ilike.%Birmingham%,location.ilike.%Bristol%,location.ilike.%Leeds%,location.ilike.%Glasgow%,location.ilike.%Cambridge%,location.ilike.%Oxford%,location.ilike.%England%,location.ilike.%Scotland%");
  } else if (country === "US") {
    query = query.or("country_code.eq.US,country_code.is.null");
  }
  if (q) {
    const safe = q.replace(/[%_,()]/g, " ").trim();
    query = query.or(`title.ilike.%${safe}%,company.ilike.%${safe}%,location.ilike.%${safe}%,req_id.ilike.%${safe}%`);
  }

  const countsOnly = searchParams.get("counts") === "1";
  if (countsOnly) {
    const activeFilter = (qBuilder: any) => qBuilder.or("is_active.eq.true,is_active.is.null");
    const exactCount = async (applyFilter: (q: any) => any) => {
      const base = activeFilter(sb.from("verified_jobs").select("id", { count: "exact", head: true }));
      const { count } = await applyFilter(base);
      return count ?? 0;
    };

    const [
      dataAnalyst,
      seniorDataAnalyst,
      dataEngineer,
      softwareEngineer,
      productManager,
      remote,
      virginia,
      washingtonDc,
      texas,
      california,
      spacex,
      pfg,
      databricks,
      openai,
      stripe,
      h1b,
      greenCard,
      salaryDa,
      sqlJobs,
    ] = await Promise.all([
      exactCount((q) => q.ilike("title", "%data analyst%")),
      exactCount((q) => q.ilike("title", "%senior%data analyst%")),
      exactCount((q) => q.ilike("title", "%data engineer%")),
      exactCount((q) => q.ilike("title", "%software engineer%")),
      exactCount((q) => q.ilike("title", "%product manager%")),
      exactCount((q) => q.or("location.ilike.%remote%,work_mode.ilike.%remote%")),
      exactCount((q) => q.or("location.ilike.%virginia%,location.ilike.% Virginia%,location.ilike.% VA")),
      exactCount((q) => q.or("location.ilike.%washington%,location.ilike.%dc%")),
      exactCount((q) => q.or("location.ilike.%texas%,location.ilike.% Texas%,location.ilike.% TX")),
      exactCount((q) => q.or("location.ilike.%california%,location.ilike.% California%,location.ilike.% CA")),
      exactCount((q) => q.ilike("company", "%spacex%")),
      exactCount((q) => q.or("company.ilike.%performance food%,company.ilike.%pfg%")),
      exactCount((q) => q.ilike("company", "%databricks%")),
      exactCount((q) => q.ilike("company", "%openai%")),
      exactCount((q) => q.ilike("company", "%stripe%")),
      exactCount((q) => q.or("sponsorship_status.ilike.%h1b%,sponsorship_status.ilike.%sponsor%,title.ilike.%h1b%")),
      exactCount((q) => q.or("sponsorship_status.ilike.%green card%,sponsorship_status.ilike.%citizen%,title.ilike.%clearance%")),
      exactCount((q) => q.ilike("title", "%data analyst%").not("salary_range", "is", null)),
      exactCount((q) => q.or("title.ilike.%sql%,title.ilike.%data analyst%,title.ilike.%data engineer%,title.ilike.%analytics engineer%,title.ilike.%business intelligence%")),
    ]);

    return NextResponse.json({
      counts: {
        "/roles/data-analyst": dataAnalyst,
        "/roles/senior-data-analyst": seniorDataAnalyst,
        "/roles/data-engineer": dataEngineer,
        "/roles/software-engineer": softwareEngineer,
        "/roles/product-manager": productManager,
        "/locations/remote": remote,
        "/locations/virginia": virginia,
        "/locations/washington-dc": washingtonDc,
        "/locations/texas": texas,
        "/locations/california": california,
        "/companies/spacex": spacex,
        "/companies/performance-food-group": pfg,
        "/companies/databricks": databricks,
        "/companies/openai": openai,
        "/companies/stripe": stripe,
        "/visa/h1b-sponsorship": h1b,
        "/visa/green-card-citizen": greenCard,
        "/salaries/data-analyst": salaryDa,
        "/skills/sql": sqlJobs,
      },
    });
  }

  const { data, count, error } = await query;
  if (error) {
    if (isQuotaOrUpstreamFailure(error)) {
      const snap = await readJobsFailoverSnapshot();
      if (snap && snap.jobs.length > 0) {
        const fallbackJobs = snap.jobs.slice(0, 100).map((row: Record<string, unknown>) => ({
          ...row,
          description: row.description ? String(row.description).slice(0, 2200) : "",
        }));
        return NextResponse.json(
          { jobs: fallbackJobs, total: fallbackJobs.length, failoverLane: snap.lane },
          { headers: { "x-careerai-failover-lane": snap.lane } }
        );
      }
    }
    return NextResponse.json({ jobs: [], total: 0, error: error.message }, { status: 500 });
  }

  const jobs = (data || []).map((row: Record<string, unknown>) => ({
    ...row,
    description: row.description ? String(row.description).slice(0, 2200) : ""
  }));

  return NextResponse.json({ jobs, total: count ?? jobs.length });
}
