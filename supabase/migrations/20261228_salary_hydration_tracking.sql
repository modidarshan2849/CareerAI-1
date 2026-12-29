alter table public.verified_jobs
  add column if not exists salary_checked_at timestamptz,
  add column if not exists salary_source text;

create index if not exists verified_jobs_salary_checked_idx
  on public.verified_jobs (is_active, salary_checked_at);
