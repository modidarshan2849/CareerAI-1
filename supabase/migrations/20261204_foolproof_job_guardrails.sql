-- 1. Auto-normalizing trigger so no route or script can bypass Gates 1, 4, 5, or 7
CREATE OR REPLACE FUNCTION public.fn_enforce_verified_jobs_hygiene()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  -- Normalize work_mode strictly to Remote | Hybrid | On-site
  IF NEW.title ~* '\mremote\M' AND NEW.title !~* '\mhybrid\M' THEN
    NEW.work_mode := 'Remote';
  ELSIF COALESCE(NEW.work_mode, '') ~* '^remote$' OR COALESCE(NEW.location, '') ~* '\m(100%\s*remote|fully\s*remote|remote\s*-\s*us)\M' THEN
    NEW.work_mode := 'Remote';
  ELSIF COALESCE(NEW.work_mode, '') || ' ' || COALESCE(NEW.title, '') || ' ' || COALESCE(NEW.location, '') ~* 'hybrid' THEN
    NEW.work_mode := 'Hybrid';
  ELSE
    NEW.work_mode := 'On-site';
  END IF;

  -- Enforce title-first job_type overrides
  IF NEW.title ~* '\m(intern|internship|co-op|summer\s+analyst|student\s+trainee)\M' THEN
    NEW.job_type := 'Internship';
  ELSIF NEW.title ~* '\m(contract|contractor|c2c|corp-to-corp|1099|temp|temporary)\M' THEN
    NEW.job_type := 'Contract';
  ELSIF NEW.title ~* '\mpart[-\s]?time\M' THEN
    NEW.job_type := 'Part-time';
  ELSIF COALESCE(NEW.job_type, '') NOT IN ('Full-time', 'Part-time', 'Contract', 'Internship') THEN
    NEW.job_type := 'Full-time';
  END IF;

  -- Enforce sponsorship_status canonical values & strict citizenship/clearance detection
  IF COALESCE(NEW.sponsorship_status, '') ~* '(gc\s*/\s*citizen|us\s*citizen|no\s*sponsorship|green\s*card)'
     OR COALESCE(NEW.title, '') || ' ' || LEFT(COALESCE(NEW.description, ''), 6000) ~* '\m(u\.?s\.?\s+citizen(s|ship)?\s*(only|required)|must\s+be\s+(a\s+)?u\.?s\.?\s+citizen|green\s+card\s*(only|required|holder)|lawful\s+permanent\s+resident|no\s+(visa\s+)?sponsorship|will\s+not\s+sponsor|unable\s+to\s+sponsor|not\s+eligible\s+for\s+(visa\s+)?sponsorship|security\s+clearance|ts/sci|secret\s+clearance|top\s+secret|itar\s+restricted)\M' THEN
    NEW.sponsorship_status := 'GC / Citizen Required';
  ELSIF COALESCE(NEW.sponsorship_status, '') NOT IN ('Not Specified', 'GC / Citizen Required', 'Sponsorship Available') THEN
    NEW.sponsorship_status := 'Not Specified';
  END IF;

  -- Never allow salary_range to be NULL/blank
  IF COALESCE(BTRIM(NEW.salary_range), '') = '' THEN
    NEW.salary_range := 'Salary Not Disclosed';
  END IF;

  -- Block aggregator URLs, /login URLs, or bare /careers|/jobs roots from being active
  IF COALESCE(NEW.url, '') ~* '(linkedin\.com|indeed\.|glassdoor\.|ziprecruiter\.com|simplyhired\.com|monster\.com|/login([/?#]|$)|^https?://[^/]+/(en(-us)?/)?(careers?|jobs?|search-jobs)/?$)' THEN
    NEW.is_active := false;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_verified_jobs_hygiene ON public.verified_jobs;
CREATE TRIGGER trg_enforce_verified_jobs_hygiene
  BEFORE INSERT OR UPDATE ON public.verified_jobs
  FOR EACH ROW
  EXECUTE FUNCTION public.fn_enforce_verified_jobs_hygiene();

-- 2. Database CHECK constraints to guarantee canonical values permanently
ALTER TABLE public.verified_jobs DROP CONSTRAINT IF EXISTS chk_verified_jobs_job_type;
ALTER TABLE public.verified_jobs
  ADD CONSTRAINT chk_verified_jobs_job_type
  CHECK (job_type IN ('Full-time', 'Part-time', 'Contract', 'Internship'));

ALTER TABLE public.verified_jobs DROP CONSTRAINT IF EXISTS chk_verified_jobs_work_mode;
ALTER TABLE public.verified_jobs
  ADD CONSTRAINT chk_verified_jobs_work_mode
  CHECK (work_mode IN ('Remote', 'Hybrid', 'On-site'));

ALTER TABLE public.verified_jobs DROP CONSTRAINT IF EXISTS chk_verified_jobs_sponsorship;
ALTER TABLE public.verified_jobs
  ADD CONSTRAINT chk_verified_jobs_sponsorship
  CHECK (sponsorship_status IN ('Not Specified', 'GC / Citizen Required', 'Sponsorship Available'));
