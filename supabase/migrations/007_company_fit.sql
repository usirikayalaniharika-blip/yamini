-- =============================================================================
-- VidyaGuide AI — Phase B Step 9 (Draft): Company Fit & Candidate Matching
-- Target: Supabase PostgreSQL 17+
-- Wrapped in BEGIN ... COMMIT so any failure rolls back cleanly with zero
-- partial DDL or premature schema-cache notifications.
-- Non-destructive & idempotent: does NOT modify migrations 001–006.
--
-- DRAFT ONLY — DO NOT EXECUTE AGAINST LIVE SUPABASE WITHOUT EXPLICIT APPROVAL.
-- =============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- 1. public.company_profiles
-- Structured company catalog distinguishing illustrative curated sample data
-- from future verified external job data providers.
-- Sample entries are strictly fictional illustrative organizations with
-- data_source = 'curated_sample' and is_sample_data = true.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.company_profiles (
  id TEXT PRIMARY KEY CHECK (id ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
  name TEXT NOT NULL CHECK (char_length(trim(name)) BETWEEN 2 AND 120),
  industry TEXT NOT NULL CHECK (char_length(trim(industry)) BETWEEN 2 AND 80),
  company_type TEXT NOT NULL CHECK (
    company_type IN (
      'product',
      'analytics',
      'cloud_platform',
      'fintech',
      'cybersecurity',
      'enterprise_services'
    )
  ),
  overview TEXT NOT NULL CHECK (char_length(trim(overview)) BETWEEN 20 AND 600),
  headquarters_region TEXT NOT NULL CHECK (char_length(trim(headquarters_region)) BETWEEN 2 AND 80),
  data_source TEXT NOT NULL DEFAULT 'curated_sample' CHECK (
    data_source IN ('curated_sample', 'verified_external_provider')
  ),
  is_sample_data BOOLEAN NOT NULL DEFAULT true,
  external_provider_name TEXT NULL CHECK (
    external_provider_name IS NULL OR char_length(trim(external_provider_name)) BETWEEN 2 AND 80
  ),
  external_company_id TEXT NULL CHECK (
    external_company_id IS NULL OR char_length(trim(external_company_id)) BETWEEN 1 AND 120
  ),
  is_active BOOLEAN NOT NULL DEFAULT true,
  display_order INTEGER NOT NULL DEFAULT 100 CHECK (display_order >= 1),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT chk_company_profiles_source_integrity CHECK (
    (data_source = 'curated_sample' AND is_sample_data = true AND external_provider_name IS NULL AND external_company_id IS NULL)
    OR (data_source = 'verified_external_provider' AND is_sample_data = false AND external_provider_name IS NOT NULL)
  )
);

CREATE INDEX IF NOT EXISTS idx_company_profiles_active_order
  ON public.company_profiles(is_active, display_order);

CREATE INDEX IF NOT EXISTS idx_company_profiles_data_source
  ON public.company_profiles(data_source)
  WHERE is_active = true;

-- -----------------------------------------------------------------------------
-- 2. public.company_roles
-- Structured role definitions tied to public.company_profiles.
-- Enforces strict provenance separation: sample roles cannot carry application
-- URLs or claim verified active hiring status.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.company_roles (
  id TEXT PRIMARY KEY CHECK (id ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
  company_id TEXT NOT NULL REFERENCES public.company_profiles(id) ON DELETE CASCADE,
  career_role_id TEXT NULL REFERENCES public.career_roles(id) ON DELETE SET NULL,
  title TEXT NOT NULL CHECK (char_length(trim(title)) BETWEEN 2 AND 120),
  domain TEXT NOT NULL CHECK (
    domain IN (
      'AI & Machine Learning',
      'Data & Analytics',
      'Software Engineering',
      'Cloud & Infrastructure',
      'Security'
    )
  ),
  experience_level TEXT NOT NULL CHECK (
    experience_level IN ('internship', 'entry', 'junior', 'associate')
  ),
  min_years_experience NUMERIC(3, 1) NOT NULL DEFAULT 0 CHECK (min_years_experience >= 0 AND min_years_experience <= 10),
  work_mode TEXT NOT NULL DEFAULT 'unspecified' CHECK (
    work_mode IN ('onsite', 'hybrid', 'remote', 'unspecified')
  ),
  location_label TEXT NOT NULL CHECK (char_length(trim(location_label)) BETWEEN 2 AND 100),
  overview TEXT NOT NULL CHECK (char_length(trim(overview)) BETWEEN 20 AND 800),
  required_skills JSONB NOT NULL CHECK (
    jsonb_typeof(required_skills) = 'array'
    AND jsonb_array_length(required_skills) BETWEEN 2 AND 16
  ),
  preferred_skills JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (
    jsonb_typeof(preferred_skills) = 'array'
    AND jsonb_array_length(preferred_skills) <= 12
  ),
  responsibilities JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (
    jsonb_typeof(responsibilities) = 'array'
    AND jsonb_array_length(responsibilities) <= 10
  ),
  keywords JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (
    jsonb_typeof(keywords) = 'array'
    AND jsonb_array_length(keywords) <= 20
  ),
  data_source TEXT NOT NULL DEFAULT 'curated_sample' CHECK (
    data_source IN ('curated_sample', 'verified_external_provider')
  ),
  is_sample_data BOOLEAN NOT NULL DEFAULT true,
  hiring_status TEXT NOT NULL DEFAULT 'not_verified' CHECK (
    hiring_status IN ('not_verified', 'open', 'closed')
  ),
  external_provider_name TEXT NULL CHECK (
    external_provider_name IS NULL OR char_length(trim(external_provider_name)) BETWEEN 2 AND 80
  ),
  external_job_id TEXT NULL CHECK (
    external_job_id IS NULL OR char_length(trim(external_job_id)) BETWEEN 1 AND 120
  ),
  source_url TEXT NULL CHECK (
    source_url IS NULL OR source_url ~ '^https://[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}(/.*)?$'
  ),
  is_active BOOLEAN NOT NULL DEFAULT true,
  display_order INTEGER NOT NULL DEFAULT 100 CHECK (display_order >= 1),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT chk_company_roles_source_integrity CHECK (
    (
      data_source = 'curated_sample'
      AND is_sample_data = true
      AND hiring_status = 'not_verified'
      AND external_provider_name IS NULL
      AND external_job_id IS NULL
      AND source_url IS NULL
    )
    OR (
      data_source = 'verified_external_provider'
      AND is_sample_data = false
      AND external_provider_name IS NOT NULL
      AND external_job_id IS NOT NULL
    )
  )
);

CREATE INDEX IF NOT EXISTS idx_company_roles_company
  ON public.company_roles(company_id)
  WHERE is_active = true;

CREATE INDEX IF NOT EXISTS idx_company_roles_domain_exp
  ON public.company_roles(domain, experience_level)
  WHERE is_active = true;

CREATE INDEX IF NOT EXISTS idx_company_roles_career_role
  ON public.company_roles(career_role_id)
  WHERE career_role_id IS NOT NULL AND is_active = true;

-- -----------------------------------------------------------------------------
-- 3. public.company_fit_runs
-- Immutable student-owned match generation runs. Only one active run
-- (pending/processing) may exist per student at any time.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.company_fit_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id UUID NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
  run_number INTEGER NOT NULL CHECK (run_number >= 1),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (
    status IN ('pending', 'processing', 'completed', 'failed')
  ),
  filter_domain TEXT NULL CHECK (
    filter_domain IS NULL OR filter_domain IN (
      'AI & Machine Learning',
      'Data & Analytics',
      'Software Engineering',
      'Cloud & Infrastructure',
      'Security'
    )
  ),
  filter_experience_level TEXT NULL CHECK (
    filter_experience_level IS NULL OR filter_experience_level IN ('internship', 'entry', 'junior', 'associate')
  ),
  filter_company_id TEXT NULL REFERENCES public.company_profiles(id) ON DELETE SET NULL,
  expected_matches_count INTEGER NULL CHECK (
    expected_matches_count IS NULL OR expected_matches_count BETWEEN 1 AND 20
  ),
  scoring_version TEXT NOT NULL CHECK (char_length(trim(scoring_version)) BETWEEN 2 AND 40),
  data_source_summary TEXT NOT NULL CHECK (
    data_source_summary IN ('curated_sample_only', 'verified_external_only', 'mixed')
  ),
  evidence_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (
    jsonb_typeof(evidence_snapshot) = 'object'
    AND pg_column_size(evidence_snapshot) <= 65536
  ),
  model_name TEXT NULL CHECK (
    model_name IS NULL OR char_length(trim(model_name)) BETWEEN 1 AND 100
  ),
  disclaimer TEXT NOT NULL CHECK (char_length(trim(disclaimer)) BETWEEN 20 AND 600),
  prompt_injection_flagged BOOLEAN NOT NULL DEFAULT false,
  error_code TEXT NULL CHECK (
    error_code IS NULL OR char_length(trim(error_code)) BETWEEN 1 AND 80
  ),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at TIMESTAMPTZ NULL,
  CONSTRAINT uq_company_fit_runs_id_student UNIQUE (id, student_id),
  CONSTRAINT uq_company_fit_runs_student_run_number UNIQUE (student_id, run_number),
  CONSTRAINT chk_company_fit_runs_state_integrity CHECK (
    (status = 'pending' AND completed_at IS NULL AND error_code IS NULL AND model_name IS NULL)
    OR (status = 'processing' AND completed_at IS NULL AND error_code IS NULL AND expected_matches_count IS NOT NULL)
    OR (status = 'completed' AND completed_at IS NOT NULL AND error_code IS NULL AND model_name IS NOT NULL AND expected_matches_count IS NOT NULL)
    OR (status = 'failed' AND completed_at IS NOT NULL AND error_code IS NOT NULL)
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_company_fit_runs_one_active_per_student
  ON public.company_fit_runs(student_id)
  WHERE status IN ('pending', 'processing');

CREATE INDEX IF NOT EXISTS idx_company_fit_runs_student_recent
  ON public.company_fit_runs(student_id, run_number DESC);

-- -----------------------------------------------------------------------------
-- 4. public.company_fit_matches
-- Immutable deterministic match rows + qualitative Gemini guidance belonging
-- strictly to the parent run owner (enforced by composite FK).
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.company_fit_matches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id UUID NOT NULL,
  student_id UUID NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
  company_role_id TEXT NOT NULL REFERENCES public.company_roles(id) ON DELETE RESTRICT,
  linked_career_role_id TEXT NULL REFERENCES public.career_roles(id) ON DELETE SET NULL,
  rank_order INTEGER NOT NULL CHECK (rank_order BETWEEN 1 AND 20),
  fit_score INTEGER NOT NULL CHECK (fit_score BETWEEN 0 AND 100),
  skill_evidence_score INTEGER NOT NULL CHECK (skill_evidence_score BETWEEN 0 AND 100),
  experience_fit_score INTEGER NOT NULL CHECK (experience_fit_score BETWEEN 0 AND 100),
  goal_alignment_score INTEGER NOT NULL CHECK (goal_alignment_score BETWEEN 0 AND 100),
  fit_band TEXT NOT NULL CHECK (
    fit_band IN ('Strong Fit', 'Moderate Fit', 'Developing Fit', 'Limited Evidence')
  ),
  confidence_level TEXT NOT NULL CHECK (confidence_level IN ('low', 'medium', 'high')),
  matching_skills JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(matching_skills) = 'array'),
  claimed_skills JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(claimed_skills) = 'array'),
  missing_skills JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(missing_skills) = 'array'),
  experience_evidence JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(experience_evidence) = 'object'),
  qualitative_explanation TEXT NOT NULL CHECK (char_length(trim(qualitative_explanation)) BETWEEN 15 AND 1400),
  improvement_areas JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (
    jsonb_typeof(improvement_areas) = 'array'
    AND jsonb_array_length(improvement_areas) BETWEEN 1 AND 5
  ),
  suggested_next_steps JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (
    jsonb_typeof(suggested_next_steps) = 'array'
    AND jsonb_array_length(suggested_next_steps) BETWEEN 1 AND 4
  ),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT fk_company_fit_matches_run_same_student
    FOREIGN KEY (run_id, student_id)
    REFERENCES public.company_fit_runs(id, student_id)
    ON DELETE CASCADE,
  CONSTRAINT uq_company_fit_matches_run_role UNIQUE (run_id, company_role_id),
  CONSTRAINT uq_company_fit_matches_run_rank UNIQUE (run_id, rank_order)
);

CREATE INDEX IF NOT EXISTS idx_company_fit_matches_run_rank
  ON public.company_fit_matches(run_id, rank_order ASC);

CREATE INDEX IF NOT EXISTS idx_company_fit_matches_student
  ON public.company_fit_matches(student_id, created_at DESC);

-- -----------------------------------------------------------------------------
-- 5. Security Triggers (Pinned search_path, cascade-safe delete guard)
-- -----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.enforce_company_fit_run_update()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  -- Allow FK ON DELETE SET NULL strictly when filter_company_id is removed inside a cascade
  IF pg_catalog.pg_trigger_depth() > 1
     AND NEW.id = OLD.id
     AND NEW.student_id = OLD.student_id
     AND NEW.run_number = OLD.run_number
     AND NEW.status = OLD.status
     AND NEW.evidence_snapshot = OLD.evidence_snapshot
     AND NEW.scoring_version = OLD.scoring_version
     AND NEW.created_at = OLD.created_at
     AND OLD.filter_company_id IS NOT NULL
     AND NEW.filter_company_id IS NULL
     AND NOT EXISTS (
       SELECT 1 FROM public.company_profiles cp WHERE cp.id = OLD.filter_company_id
     ) THEN
    RETURN NEW;
  END IF;

  IF NEW.id <> OLD.id
     OR NEW.student_id <> OLD.student_id
     OR NEW.run_number <> OLD.run_number
     OR NEW.evidence_snapshot <> OLD.evidence_snapshot
     OR NEW.scoring_version <> OLD.scoring_version
     OR NEW.created_at <> OLD.created_at THEN
    RAISE EXCEPTION 'Immutable company fit run provenance fields cannot be modified.'
      USING ERRCODE = '23514';
  END IF;

  IF OLD.status IN ('completed', 'failed') THEN
    RAISE EXCEPTION 'Terminal company fit runs cannot be modified.'
      USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_company_fit_runs_before_update ON public.company_fit_runs;
CREATE TRIGGER trg_company_fit_runs_before_update
  BEFORE UPDATE ON public.company_fit_runs
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_company_fit_run_update();

CREATE OR REPLACE FUNCTION public.enforce_company_fit_match_insert()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_status TEXT;
BEGIN
  SELECT r.status
    INTO v_status
  FROM public.company_fit_runs r
  WHERE r.id = NEW.run_id
    AND r.student_id = NEW.student_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Owning company fit run not found for student.'
      USING ERRCODE = '23503';
  END IF;

  IF v_status <> 'processing' THEN
    RAISE EXCEPTION 'Company fit matches can only be inserted while run status is processing.'
      USING ERRCODE = '23514';
  END IF;

  NEW.created_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_company_fit_matches_before_insert ON public.company_fit_matches;
CREATE TRIGGER trg_company_fit_matches_before_insert
  BEFORE INSERT ON public.company_fit_matches
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_company_fit_match_insert();

CREATE OR REPLACE FUNCTION public.prevent_company_fit_match_update()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
BEGIN
  RAISE EXCEPTION 'Company fit match records are immutable and cannot be modified.'
    USING ERRCODE = '42501';
END;
$$;

DROP TRIGGER IF EXISTS trg_company_fit_matches_prevent_update ON public.company_fit_matches;
CREATE TRIGGER trg_company_fit_matches_prevent_update
  BEFORE UPDATE ON public.company_fit_matches
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_company_fit_match_update();

-- SECURITY DEFINER so parent existence check ignores RLS during ON DELETE CASCADE
-- from public.students -> public.company_fit_runs -> public.company_fit_matches.
CREATE OR REPLACE FUNCTION public.prevent_company_fit_match_direct_delete()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF pg_catalog.pg_trigger_depth() > 1
     AND NOT EXISTS (
       SELECT 1 FROM public.company_fit_runs r WHERE r.id = OLD.run_id
     ) THEN
    RETURN OLD;
  END IF;

  RAISE EXCEPTION 'Direct deletion of company fit match records is not permitted.'
    USING ERRCODE = '42501';
END;
$$;

DROP TRIGGER IF EXISTS trg_company_fit_matches_prevent_delete ON public.company_fit_matches;
CREATE TRIGGER trg_company_fit_matches_prevent_delete
  BEFORE DELETE ON public.company_fit_matches
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_company_fit_match_direct_delete();

-- Lock down direct execution of all trigger functions
REVOKE ALL ON FUNCTION public.enforce_company_fit_run_update() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.enforce_company_fit_match_insert() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.prevent_company_fit_match_update() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.prevent_company_fit_match_direct_delete() FROM PUBLIC, anon, authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 6. Row Level Security & Least-Privilege Grants
-- -----------------------------------------------------------------------------

ALTER TABLE public.company_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.company_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.company_fit_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.company_fit_matches ENABLE ROW LEVEL SECURITY;

-- Catalog tables: read-only active rows for authenticated users
DROP POLICY IF EXISTS company_profiles_select_active ON public.company_profiles;
CREATE POLICY company_profiles_select_active
  ON public.company_profiles
  FOR SELECT
  TO authenticated
  USING (is_active = true);

DROP POLICY IF EXISTS company_roles_select_active ON public.company_roles;
CREATE POLICY company_roles_select_active
  ON public.company_roles
  FOR SELECT
  TO authenticated
  USING (is_active = true);

-- Run & match tables: authenticated students read only own runs;
-- child matches are visible ONLY when the owning run status is 'completed'.
DROP POLICY IF EXISTS company_fit_runs_select_own ON public.company_fit_runs;
CREATE POLICY company_fit_runs_select_own
  ON public.company_fit_runs
  FOR SELECT
  TO authenticated
  USING (student_id = auth.uid());

DROP POLICY IF EXISTS company_fit_matches_select_own_completed ON public.company_fit_matches;
CREATE POLICY company_fit_matches_select_own_completed
  ON public.company_fit_matches
  FOR SELECT
  TO authenticated
  USING (
    student_id = auth.uid()
    AND EXISTS (
      SELECT 1
      FROM public.company_fit_runs r
      WHERE r.id = company_fit_matches.run_id
        AND r.student_id = auth.uid()
        AND r.status = 'completed'
    )
  );

-- Baseline deny-all revokes
REVOKE ALL ON TABLE public.company_profiles FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public.company_roles FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public.company_fit_runs FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public.company_fit_matches FROM PUBLIC, anon, authenticated, service_role;

-- Authenticated grants (read-only; writes strictly via backend service_role)
GRANT SELECT ON TABLE public.company_profiles TO authenticated;
GRANT SELECT ON TABLE public.company_roles TO authenticated;
GRANT SELECT ON TABLE public.company_fit_runs TO authenticated;
GRANT SELECT ON TABLE public.company_fit_matches TO authenticated;

-- Backend service_role grants (no DELETE anywhere; explicit ownership checks in service)
GRANT SELECT ON TABLE public.company_profiles TO service_role;
GRANT SELECT ON TABLE public.company_roles TO service_role;
GRANT SELECT, INSERT, UPDATE ON TABLE public.company_fit_runs TO service_role;
GRANT SELECT, INSERT ON TABLE public.company_fit_matches TO service_role;

-- -----------------------------------------------------------------------------
-- 7. Curated Sample Company & Role Seed (DO NOTHING preserves customizations)
-- All records below are explicitly fictional ILLUSTRATIVE SAMPLE profiles
-- labeled data_source = 'curated_sample', is_sample_data = true,
-- hiring_status = 'not_verified', source_url = NULL.
-- -----------------------------------------------------------------------------

INSERT INTO public.company_profiles (
  id, name, industry, company_type, overview, headquarters_region,
  data_source, is_sample_data, is_active, display_order
) VALUES
  (
    'sample-sahyadri-ai-labs',
    'Sahyadri AI Labs (Sample)',
    'Applied Artificial Intelligence',
    'product',
    'Illustrative sample organization focused on applied language systems, evaluation pipelines, and reliable backend APIs. Not a real employer vacancy.',
    'Bengaluru Region (Sample)',
    'curated_sample', true, true, 1
  ),
  (
    'sample-northstar-analytics',
    'Northstar Analytics Group (Sample)',
    'Data & Business Intelligence',
    'analytics',
    'Illustrative sample organization representing structured analytics, SQL reporting, experimentation, and predictive modeling teams. Not a real employer vacancy.',
    'Hyderabad Region (Sample)',
    'curated_sample', true, true, 2
  ),
  (
    'sample-deccan-fintech',
    'Deccan FinTech Systems (Sample)',
    'Digital Financial Infrastructure',
    'fintech',
    'Illustrative sample organization representing high-reliability API, database integrity, and secure web application engineering teams. Not a real employer vacancy.',
    'Mumbai Region (Sample)',
    'curated_sample', true, true, 3
  ),
  (
    'sample-verve-commerce',
    'Verve Commerce Tech (Sample)',
    'Digital Commerce Platforms',
    'product',
    'Illustrative sample organization focused on responsive web storefronts, full-stack TypeScript services, and product engineering. Not a real employer vacancy.',
    'Pune Region (Sample)',
    'curated_sample', true, true, 4
  ),
  (
    'sample-kaveri-cloud',
    'Kaveri Cloud Platform (Sample)',
    'Cloud & Developer Infrastructure',
    'cloud_platform',
    'Illustrative sample organization representing container orchestration, CI/CD automation, Linux networking, and cloud reliability teams. Not a real employer vacancy.',
    'Chennai Region (Sample)',
    'curated_sample', true, true, 5
  ),
  (
    'sample-sentinelgrid-cyber',
    'SentinelGrid Security (Sample)',
    'Application & Cloud Security',
    'cybersecurity',
    'Illustrative sample organization representing vulnerability triage, web/API hardening, and security operations teams. Not a real employer vacancy.',
    'Delhi NCR Region (Sample)',
    'curated_sample', true, true, 6
  )
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.company_roles (
  id, company_id, career_role_id, title, domain, experience_level,
  min_years_experience, work_mode, location_label, overview,
  required_skills, preferred_skills, responsibilities, keywords,
  data_source, is_sample_data, hiring_status, is_active, display_order
) VALUES
  (
    'sample-sahyadri-ai-eng-entry',
    'sample-sahyadri-ai-labs',
    'ai-engineer',
    'Junior AI Application Engineer (Sample)',
    'AI & Machine Learning',
    'entry', 0.0, 'hybrid', 'Bengaluru (Sample)',
    'Illustrative role benchmark covering backend APIs, Python fundamentals, structured LLM integration, and deterministic evaluation workflows.',
    '[
      {"name":"Python","category":"Programming","importance":"core","mapped_assessment_skill_id":null,"aliases":["python3"]},
      {"name":"REST APIs & Backend Design","category":"Backend","importance":"core","mapped_assessment_skill_id":"rest-apis-backend","aliases":["rest api","fastapi","flask","express"]},
      {"name":"Data Structures & Algorithms","category":"CS Core","importance":"core","mapped_assessment_skill_id":"data-structures-algorithms","aliases":["dsa","algorithms"]},
      {"name":"LLM Application Design","category":"AI/ML","importance":"core","mapped_assessment_skill_id":null,"aliases":["llm","rag","genai","prompt engineering"]},
      {"name":"SQL & Databases","category":"Data & Storage","importance":"supporting","mapped_assessment_skill_id":"sql-databases","aliases":["sql","postgresql","vector db"]},
      {"name":"Git & Software Engineering","category":"Workflow","importance":"supporting","mapped_assessment_skill_id":"git-software-engineering","aliases":["git","testing","ci/cd"]}
    ]'::jsonb,
    '["TypeScript","Evaluation Benchmarks","Docker"]'::jsonb,
    '["Build validated backend endpoints integrating structured AI workflows","Write automated tests and evaluation rubrics for model outputs","Document data privacy boundaries and prompt-safety safeguards"]'::jsonb,
    '["ai","llm","genai","rag","python","api"]'::jsonb,
    'curated_sample', true, 'not_verified', true, 1
  ),
  (
    'sample-sahyadri-ml-intern',
    'sample-sahyadri-ai-labs',
    'machine-learning-engineer',
    'Machine Learning Intern (Sample)',
    'AI & Machine Learning',
    'internship', 0.0, 'remote', 'Remote / India (Sample)',
    'Illustrative internship benchmark emphasizing Python data workflows, foundational ML evaluation, statistics, and reproducible experimentation.',
    '[
      {"name":"Python","category":"Programming","importance":"core","mapped_assessment_skill_id":null,"aliases":["python3","numpy","pandas"]},
      {"name":"Machine Learning","category":"AI/ML","importance":"core","mapped_assessment_skill_id":null,"aliases":["ml","scikit-learn","pytorch","tensorflow"]},
      {"name":"Statistics & Probability","category":"Math","importance":"core","mapped_assessment_skill_id":null,"aliases":["statistics","probability","linear algebra"]},
      {"name":"Data Structures & Algorithms","category":"CS Core","importance":"supporting","mapped_assessment_skill_id":"data-structures-algorithms","aliases":["dsa","algorithms"]},
      {"name":"Git & Software Engineering","category":"Workflow","importance":"supporting","mapped_assessment_skill_id":"git-software-engineering","aliases":["git","github"]}
    ]'::jsonb,
    '["SQL","Feature Engineering","Notebooks"]'::jsonb,
    '["Clean and split datasets without leakage","Train baseline supervised models and report validation metrics","Version experiments and document failure cases clearly"]'::jsonb,
    '["ml","machine learning","python","intern","statistics"]'::jsonb,
    'curated_sample', true, 'not_verified', true, 2
  ),
  (
    'sample-northstar-data-analyst-entry',
    'sample-northstar-analytics',
    'data-analyst',
    'Associate Data Analyst (Sample)',
    'Data & Analytics',
    'entry', 0.0, 'hybrid', 'Hyderabad (Sample)',
    'Illustrative analytics benchmark focused on SQL querying, spreadsheet analysis, KPI visualization, and clear stakeholder communication.',
    '[
      {"name":"SQL & Databases","category":"Data & Storage","importance":"core","mapped_assessment_skill_id":"sql-databases","aliases":["sql","postgresql","mysql","joins"]},
      {"name":"Data Visualization","category":"Analytics","importance":"core","mapped_assessment_skill_id":null,"aliases":["power bi","tableau","matplotlib","dashboard"]},
      {"name":"Excel & Spreadsheets","category":"Analytics","importance":"core","mapped_assessment_skill_id":null,"aliases":["excel","google sheets","pivot table"]},
      {"name":"Statistics Fundamentals","category":"Math","importance":"supporting","mapped_assessment_skill_id":null,"aliases":["statistics","hypothesis testing","a/b testing"]},
      {"name":"Python","category":"Programming","importance":"supporting","mapped_assessment_skill_id":null,"aliases":["python3","pandas"]}
    ]'::jsonb,
    '["Data Cleaning","Storytelling","Looker"]'::jsonb,
    '["Write accurate SQL aggregations for recurring product reports","Audit data quality issues before publishing dashboards","Summarize trends and caveats clearly in plain language"]'::jsonb,
    '["data analyst","sql","tableau","power bi","excel","analytics"]'::jsonb,
    'curated_sample', true, 'not_verified', true, 3
  ),
  (
    'sample-northstar-data-scientist-junior',
    'sample-northstar-analytics',
    'data-scientist',
    'Junior Data Scientist (Sample)',
    'Data & Analytics',
    'junior', 0.5, 'hybrid', 'Hyderabad (Sample)',
    'Illustrative data science benchmark balancing SQL extraction, Python modeling, statistical testing, and disciplined validation.',
    '[
      {"name":"Python","category":"Programming","importance":"core","mapped_assessment_skill_id":null,"aliases":["python3","pandas","numpy","scipy"]},
      {"name":"SQL & Databases","category":"Data & Storage","importance":"core","mapped_assessment_skill_id":"sql-databases","aliases":["sql","postgresql","bigquery"]},
      {"name":"Statistics & Experimentation","category":"Math","importance":"core","mapped_assessment_skill_id":null,"aliases":["statistics","a/b testing","regression","probability"]},
      {"name":"Machine Learning","category":"AI/ML","importance":"core","mapped_assessment_skill_id":null,"aliases":["machine learning","ml","scikit-learn","xgboost"]},
      {"name":"Data Visualization","category":"Analytics","importance":"supporting","mapped_assessment_skill_id":null,"aliases":["matplotlib","seaborn","plotly","tableau"]},
      {"name":"Git & Software Engineering","category":"Workflow","importance":"supporting","mapped_assessment_skill_id":"git-software-engineering","aliases":["git","testing"]}
    ]'::jsonb,
    '["Feature Engineering","Experiment Design","Communication"]'::jsonb,
    '["Formulate measurable analytical hypotheses with product partners","Build and validate predictive models with clear error analysis","Document assumptions, confidence limits, and data gaps"]'::jsonb,
    '["data scientist","statistics","python","sql","modeling"]'::jsonb,
    'curated_sample', true, 'not_verified', true, 4
  ),
  (
    'sample-deccan-backend-entry',
    'sample-deccan-fintech',
    'backend-developer',
    'Backend Software Engineer I (Sample)',
    'Software Engineering',
    'entry', 0.0, 'onsite', 'Mumbai (Sample)',
    'Illustrative backend benchmark emphasizing REST API contracts, relational database integrity, authentication controls, and algorithmic problem solving.',
    '[
      {"name":"REST APIs & Backend Design","category":"Backend","importance":"core","mapped_assessment_skill_id":"rest-apis-backend","aliases":["rest api","node.js","express","spring boot","fastapi"]},
      {"name":"SQL & Databases","category":"Data & Storage","importance":"core","mapped_assessment_skill_id":"sql-databases","aliases":["sql","postgresql","transactions","indexing"]},
      {"name":"Data Structures & Algorithms","category":"CS Core","importance":"core","mapped_assessment_skill_id":"data-structures-algorithms","aliases":["dsa","algorithms"]},
      {"name":"Authentication & Security","category":"Security","importance":"core","mapped_assessment_skill_id":null,"aliases":["jwt","oauth","authentication","authorization","rls"]},
      {"name":"Git & Software Engineering","category":"Workflow","importance":"supporting","mapped_assessment_skill_id":"git-software-engineering","aliases":["git","testing","ci/cd"]},
      {"name":"JavaScript & TypeScript","category":"Programming","importance":"supporting","mapped_assessment_skill_id":"javascript-typescript","aliases":["javascript","typescript","node.js"]}
    ]'::jsonb,
    '["Redis","Automated Testing","Observability"]'::jsonb,
    '["Design validated API endpoints with predictable error responses","Model transactional schemas and enforce access policies","Add integration tests covering edge cases and failure modes"]'::jsonb,
    '["backend","api","sql","postgresql","security","node"]'::jsonb,
    'curated_sample', true, 'not_verified', true, 5
  ),
  (
    'sample-deccan-sde-associate',
    'sample-deccan-fintech',
    'software-developer',
    'Software Development Engineer — Core (Sample)',
    'Software Engineering',
    'associate', 1.0, 'hybrid', 'Mumbai (Sample)',
    'Illustrative associate engineering benchmark requiring solid CS fundamentals, maintainable code reviews, SQL familiarity, and API integration.',
    '[
      {"name":"Data Structures & Algorithms","category":"CS Core","importance":"core","mapped_assessment_skill_id":"data-structures-algorithms","aliases":["dsa","algorithms","problem solving"]},
      {"name":"Object-Oriented Design","category":"CS Core","importance":"core","mapped_assessment_skill_id":null,"aliases":["oop","java","c++","python","design patterns"]},
      {"name":"Git & Software Engineering","category":"Workflow","importance":"core","mapped_assessment_skill_id":"git-software-engineering","aliases":["git","code review","unit testing"]},
      {"name":"SQL & Databases","category":"Data & Storage","importance":"supporting","mapped_assessment_skill_id":"sql-databases","aliases":["sql","postgresql","mysql"]},
      {"name":"REST APIs & Backend Design","category":"Backend","importance":"supporting","mapped_assessment_skill_id":"rest-apis-backend","aliases":["rest api","http","apis"]}
    ]'::jsonb,
    '["TypeScript","System Design Basics","CI/CD"]'::jsonb,
    '["Deliver well-tested modules from technical specifications","Investigate production bugs systematically using logs and tests","Collaborate through structured pull-request reviews"]'::jsonb,
    '["sde","software developer","oop","dsa","git","sql"]'::jsonb,
    'curated_sample', true, 'not_verified', true, 6
  ),
  (
    'sample-verve-frontend-entry',
    'sample-verve-commerce',
    'frontend-developer',
    'Junior Frontend Developer (Sample)',
    'Software Engineering',
    'entry', 0.0, 'hybrid', 'Pune (Sample)',
    'Illustrative frontend benchmark centered on TypeScript/JavaScript fundamentals, component architecture, responsive CSS, accessibility, and REST API integration.',
    '[
      {"name":"JavaScript & TypeScript","category":"Programming","importance":"core","mapped_assessment_skill_id":"javascript-typescript","aliases":["javascript","typescript","es6","js","ts"]},
      {"name":"React or Modern UI Framework","category":"Frontend","importance":"core","mapped_assessment_skill_id":null,"aliases":["react","next.js","vue","angular"]},
      {"name":"HTML & CSS","category":"Frontend","importance":"core","mapped_assessment_skill_id":null,"aliases":["html","css","tailwind","responsive design"]},
      {"name":"Web Accessibility","category":"Frontend","importance":"supporting","mapped_assessment_skill_id":null,"aliases":["accessibility","a11y","aria","wcag"]},
      {"name":"REST APIs & Backend Design","category":"Integration","importance":"supporting","mapped_assessment_skill_id":"rest-apis-backend","aliases":["rest api","fetch","http","json"]},
      {"name":"Git & Software Engineering","category":"Workflow","importance":"supporting","mapped_assessment_skill_id":"git-software-engineering","aliases":["git","testing","code review"]}
    ]'::jsonb,
    '["Performance Profiling","Component Testing","Figma Handoff"]'::jsonb,
    '["Build responsive, WCAG-aware UI screens across mobile and desktop","Handle loading, empty, and error states cleanly for API calls","Maintain reusable typed components with clear state flows"]'::jsonb,
    '["frontend","react","typescript","javascript","css","ui"]'::jsonb,
    'curated_sample', true, 'not_verified', true, 7
  ),
  (
    'sample-verve-fullstack-junior',
    'sample-verve-commerce',
    'full-stack-developer',
    'Full Stack Developer (Sample)',
    'Software Engineering',
    'junior', 0.5, 'remote', 'Remote / India (Sample)',
    'Illustrative full-stack benchmark covering end-to-end TypeScript UI, REST backend endpoints, relational SQL storage, and git delivery practices.',
    '[
      {"name":"JavaScript & TypeScript","category":"Programming","importance":"core","mapped_assessment_skill_id":"javascript-typescript","aliases":["javascript","typescript","node.js"]},
      {"name":"REST APIs & Backend Design","category":"Backend","importance":"core","mapped_assessment_skill_id":"rest-apis-backend","aliases":["rest api","express","node.js","fastapi"]},
      {"name":"SQL & Databases","category":"Data & Storage","importance":"core","mapped_assessment_skill_id":"sql-databases","aliases":["sql","postgresql","supabase"]},
      {"name":"React or Modern UI Framework","category":"Frontend","importance":"core","mapped_assessment_skill_id":null,"aliases":["react","next.js","vue","html","css","tailwind"]},
      {"name":"Git & Software Engineering","category":"Workflow","importance":"supporting","mapped_assessment_skill_id":"git-software-engineering","aliases":["git","ci/cd","testing"]},
      {"name":"Data Structures & Algorithms","category":"CS Core","importance":"supporting","mapped_assessment_skill_id":"data-structures-algorithms","aliases":["dsa","algorithms"]}
    ]'::jsonb,
    '["Schema Validation","Accessibility","Docker"]'::jsonb,
    '["Ship end-to-end features spanning UI, API validation, and SQL tables","Trace bugs across browser state, network calls, and database constraints","Maintain automated build and regression checks"]'::jsonb,
    '["full stack","fullstack","react","typescript","node","sql"]'::jsonb,
    'curated_sample', true, 'not_verified', true, 8
  ),
  (
    'sample-kaveri-cloud-entry',
    'sample-kaveri-cloud',
    'cloud-engineer',
    'Cloud Infrastructure Engineer I (Sample)',
    'Cloud & Infrastructure',
    'entry', 0.0, 'hybrid', 'Chennai (Sample)',
    'Illustrative cloud benchmark focusing on Linux fundamentals, networking, container workflows, cloud platform basics, and automated Git CI/CD.',
    '[
      {"name":"Linux & Networking","category":"Infrastructure","importance":"core","mapped_assessment_skill_id":null,"aliases":["linux","bash","networking","tcp/ip","dns"]},
      {"name":"Cloud Platforms (AWS/GCP/Azure)","category":"Cloud","importance":"core","mapped_assessment_skill_id":null,"aliases":["aws","gcp","azure","google cloud","cloud"]},
      {"name":"Containers & Orchestration","category":"Infrastructure","importance":"core","mapped_assessment_skill_id":null,"aliases":["docker","kubernetes","k8s"]},
      {"name":"Git & Software Engineering","category":"Workflow","importance":"core","mapped_assessment_skill_id":"git-software-engineering","aliases":["git","ci/cd","github actions"]},
      {"name":"Infrastructure as Code","category":"Automation","importance":"supporting","mapped_assessment_skill_id":null,"aliases":["terraform","iac","ansible"]},
      {"name":"REST APIs & Backend Design","category":"Backend","importance":"supporting","mapped_assessment_skill_id":"rest-apis-backend","aliases":["rest api","http"]}
    ]'::jsonb,
    '["Monitoring","Shell Scripting","PostgreSQL"]'::jsonb,
    '["Automate build and deployment checks using version-controlled workflows","Package services in containers with explicit health endpoints","Troubleshoot networking, configuration, and environment issues"]'::jsonb,
    '["cloud","devops","docker","kubernetes","linux","aws","gcp"]'::jsonb,
    'curated_sample', true, 'not_verified', true, 9
  ),
  (
    'sample-kaveri-sre-intern',
    'sample-kaveri-cloud',
    'cloud-engineer',
    'Site Reliability Engineering Intern (Sample)',
    'Cloud & Infrastructure',
    'internship', 0.0, 'remote', 'Remote / India (Sample)',
    'Illustrative SRE internship benchmark centered on Linux CLI comfort, version control, HTTP APIs, basic SQL diagnostics, and operational rigor.',
    '[
      {"name":"Linux & Networking","category":"Infrastructure","importance":"core","mapped_assessment_skill_id":null,"aliases":["linux","bash","shell","http","dns"]},
      {"name":"Git & Software Engineering","category":"Workflow","importance":"core","mapped_assessment_skill_id":"git-software-engineering","aliases":["git","ci/cd","automation"]},
      {"name":"REST APIs & Backend Design","category":"Backend","importance":"supporting","mapped_assessment_skill_id":"rest-apis-backend","aliases":["rest api","http","health checks"]},
      {"name":"SQL & Databases","category":"Data & Storage","importance":"supporting","mapped_assessment_skill_id":"sql-databases","aliases":["sql","postgresql"]},
      {"name":"Containers & Orchestration","category":"Infrastructure","importance":"supporting","mapped_assessment_skill_id":null,"aliases":["docker","kubernetes"]}
    ]'::jsonb,
    '["Python","Observability","Log Parsing"]'::jsonb,
    '["Document incident timelines and repeatable runbook checks","Verify service readiness endpoints in staging environments","Automate small diagnostic scripts under code review"]'::jsonb,
    '["sre","cloud","intern","linux","docker","git"]'::jsonb,
    'curated_sample', true, 'not_verified', true, 10
  ),
  (
    'sample-sentinelgrid-sec-entry',
    'sample-sentinelgrid-cyber',
    'cybersecurity-analyst',
    'Junior Cybersecurity Analyst (Sample)',
    'Security',
    'entry', 0.0, 'hybrid', 'Delhi NCR (Sample)',
    'Illustrative security benchmark focused on network fundamentals, web/API threat awareness, Linux scripting, log triage, and least-privilege practices.',
    '[
      {"name":"Networking & Security Fundamentals","category":"Security","importance":"core","mapped_assessment_skill_id":null,"aliases":["networking","tcp/ip","dns","tls","firewall","security"]},
      {"name":"Web & API Security","category":"Security","importance":"core","mapped_assessment_skill_id":"rest-apis-backend","aliases":["owasp","rest api","xss","csrf","sql injection","authentication"]},
      {"name":"Linux & Scripting","category":"Systems","importance":"core","mapped_assessment_skill_id":null,"aliases":["linux","bash","python","shell scripting"]},
      {"name":"SIEM & Log Analysis","category":"Operations","importance":"supporting","mapped_assessment_skill_id":null,"aliases":["siem","splunk","soc","incident response"]},
      {"name":"SQL & Databases","category":"Data & Storage","importance":"supporting","mapped_assessment_skill_id":"sql-databases","aliases":["sql","rls","database security"]},
      {"name":"Git & Software Engineering","category":"Workflow","importance":"supporting","mapped_assessment_skill_id":"git-software-engineering","aliases":["git","devsecops","code review"]}
    ]'::jsonb,
    '["IAM","Threat Modeling","Vulnerability Triage"]'::jsonb,
    '["Review access logs and alerts to triage common misconfigurations","Check API routes for authorization, validation, and secret-handling gaps","Write clear remediation notes aligned with least privilege"]'::jsonb,
    '["cybersecurity","security","soc","owasp","networking","infosec"]'::jsonb,
    'curated_sample', true, 'not_verified', true, 11
  ),
  (
    'sample-sentinelgrid-appsec-associate',
    'sample-sentinelgrid-cyber',
    'cybersecurity-analyst',
    'Associate Application Security Engineer (Sample)',
    'Security',
    'associate', 1.0, 'hybrid', 'Delhi NCR (Sample)',
    'Illustrative AppSec benchmark combining backend API literacy, relational policy review, secure code review, and vulnerability reporting.',
    '[
      {"name":"Web & API Security","category":"Security","importance":"core","mapped_assessment_skill_id":"rest-apis-backend","aliases":["owasp","rest api","authentication","authorization","csrf","xss"]},
      {"name":"Git & Software Engineering","category":"Workflow","importance":"core","mapped_assessment_skill_id":"git-software-engineering","aliases":["git","code review","devsecops","testing"]},
      {"name":"SQL & Databases","category":"Data & Storage","importance":"core","mapped_assessment_skill_id":"sql-databases","aliases":["sql","rls","parameterized queries"]},
      {"name":"JavaScript & TypeScript","category":"Programming","importance":"supporting","mapped_assessment_skill_id":"javascript-typescript","aliases":["javascript","typescript","node.js"]},
      {"name":"Networking & Security Fundamentals","category":"Security","importance":"supporting","mapped_assessment_skill_id":null,"aliases":["tls","oauth","jwt","networking"]}
    ]'::jsonb,
    '["Threat Modeling","SAST/DAST","Cloud IAM"]'::jsonb,
    '["Perform structured code reviews on authentication and database access paths","Validate schema sanitization and security regression tests","Partner with engineering teams to close verified findings"]'::jsonb,
    '["appsec","security","owasp","api","sql","devsecops"]'::jsonb,
    'curated_sample', true, 'not_verified', true, 12
  )
ON CONFLICT (id) DO NOTHING;

NOTIFY pgrst, 'reload schema';

COMMIT;
