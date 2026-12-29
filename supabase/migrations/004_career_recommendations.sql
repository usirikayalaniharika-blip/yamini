-- =============================================================================
-- VidyaGuide AI — Phase B Step 5 (Draft): Career Recommendation Engine & RLS
-- Target: Supabase PostgreSQL 17+
-- Wrapped in BEGIN ... COMMIT so any failure rolls back cleanly with zero
-- partial DDL or premature schema-cache notifications.
-- Non-destructive & idempotent: does NOT modify 001_initial_schema.sql,
-- 002_resume_intelligence.sql, 003_skill_assessments.sql, or existing tables.
--
-- DRAFT ONLY — DO NOT EXECUTE AGAINST LIVE SUPABASE WITHOUT EXPLICIT APPROVAL.
-- =============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- 1. public.career_roles
-- Extensible catalog of supported career roles (initially 10 roles).
-- Read-only for authenticated students; managed via migrations / service_role.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.career_roles (
  id TEXT PRIMARY KEY CHECK (
    char_length(id) BETWEEN 3 AND 64
    AND id ~ '^[a-z0-9]+(-[a-z0-9]+)*\Z'
  ),
  title TEXT NOT NULL CHECK (char_length(trim(title)) >= 2 AND char_length(title) <= 100),
  domain TEXT NOT NULL CHECK (char_length(trim(domain)) >= 2 AND char_length(domain) <= 80),
  overview TEXT NOT NULL CHECK (char_length(trim(overview)) >= 20 AND char_length(overview) <= 800),
  required_skills JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (
    jsonb_typeof(required_skills) = 'array'
    AND jsonb_array_length(required_skills) BETWEEN 1 AND 20
  ),
  typical_responsibilities JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (
    jsonb_typeof(typical_responsibilities) = 'array'
    AND jsonb_array_length(typical_responsibilities) BETWEEN 1 AND 10
  ),
  related_assessment_skill_ids TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  keywords TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  roadmap_slug TEXT NOT NULL CHECK (
    char_length(roadmap_slug) BETWEEN 3 AND 80
    AND roadmap_slug ~ '^[a-z0-9]+(-[a-z0-9]+)*\Z'
  ),
  is_active BOOLEAN NOT NULL DEFAULT true,
  display_order INTEGER NOT NULL CHECK (display_order >= 1),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_career_roles_display_order UNIQUE (display_order)
);

CREATE INDEX IF NOT EXISTS idx_career_roles_active_order
  ON public.career_roles(is_active, display_order);

CREATE INDEX IF NOT EXISTS idx_career_roles_domain
  ON public.career_roles(domain)
  WHERE is_active = true;

-- Seed strategy (safe, repeatable, non-destructive):
--   - Uses ON CONFLICT DO NOTHING (no column target) so re-running this migration
--     safely skips BOTH id collisions and uq_career_roles_display_order collisions
--     without aborting or silently overwriting intentionally customized rows.
--   - Any intentional update to an already-seeded role MUST be shipped as a new
--     targeted forward migration (e.g. 005_update_career_roles_*.sql).
--   - Mirrors server/data/careerRoleCatalog.ts for initial inserts.
INSERT INTO public.career_roles (
  id, title, domain, overview, required_skills, typical_responsibilities,
  related_assessment_skill_ids, keywords, roadmap_slug, is_active, display_order
)
VALUES
  (
    'ai-engineer',
    'AI Engineer',
    'AI & Machine Learning',
    'Designs, integrates, and evaluates applied AI systems combining foundation models, APIs, retrieval pipelines, and production software engineering.',
    '[
      {"name":"Python","category":"Programming","importance":"core","mapped_assessment_skill_id":null,"aliases":["python3"]},
      {"name":"REST APIs & Backend Design","category":"Backend","importance":"core","mapped_assessment_skill_id":"rest-apis-backend","aliases":["rest api","rest apis","api design","fastapi","flask","express"]},
      {"name":"Data Structures & Algorithms","category":"CS Core","importance":"core","mapped_assessment_skill_id":"data-structures-algorithms","aliases":["dsa","algorithms","data structures"]},
      {"name":"SQL & Databases","category":"Data & Storage","importance":"supporting","mapped_assessment_skill_id":"sql-databases","aliases":["sql","postgresql","postgres","vector db","database"]},
      {"name":"Machine Learning Fundamentals","category":"AI/ML","importance":"core","mapped_assessment_skill_id":null,"aliases":["machine learning","ml","deep learning","neural networks"]},
      {"name":"LLM Application Design","category":"AI/ML","importance":"core","mapped_assessment_skill_id":null,"aliases":["llm","rag","prompt engineering","genai","generative ai"]},
      {"name":"Git & Software Engineering","category":"Workflow","importance":"supporting","mapped_assessment_skill_id":"git-software-engineering","aliases":["git","github","testing","ci/cd"]}
    ]'::jsonb,
    '["Build and evaluate AI-powered backend services and workflows","Integrate structured model outputs with strict validation and safety checks","Design retrieval pipelines and measure response quality objectively","Collaborate on deployment monitoring and latency trade-offs"]'::jsonb,
    ARRAY['rest-apis-backend','data-structures-algorithms','sql-databases','git-software-engineering'],
    ARRAY['ai','artificial intelligence','llm','genai','rag','nlp','deep learning','ml'],
    'roadmap-ai-engineer',
    true,
    1
  ),
  (
    'machine-learning-engineer',
    'Machine Learning Engineer',
    'AI & Machine Learning',
    'Productionizes machine learning models from feature pipelines and training workflows through evaluation, deployment, and reliability monitoring.',
    '[
      {"name":"Python","category":"Programming","importance":"core","mapped_assessment_skill_id":null,"aliases":["python3","numpy","pandas"]},
      {"name":"Machine Learning","category":"AI/ML","importance":"core","mapped_assessment_skill_id":null,"aliases":["ml","scikit-learn","sklearn","pytorch","tensorflow"]},
      {"name":"Data Structures & Algorithms","category":"CS Core","importance":"core","mapped_assessment_skill_id":"data-structures-algorithms","aliases":["dsa","algorithms","data structures"]},
      {"name":"Statistics & Probability","category":"Math","importance":"core","mapped_assessment_skill_id":null,"aliases":["statistics","probability","linear algebra"]},
      {"name":"SQL & Databases","category":"Data & Storage","importance":"supporting","mapped_assessment_skill_id":"sql-databases","aliases":["sql","postgresql","data warehouse"]},
      {"name":"MLOps & Deployment","category":"Infrastructure","importance":"supporting","mapped_assessment_skill_id":null,"aliases":["mlops","docker","kubernetes","model deployment"]},
      {"name":"Git & Software Engineering","category":"Workflow","importance":"supporting","mapped_assessment_skill_id":"git-software-engineering","aliases":["git","testing","ci/cd"]}
    ]'::jsonb,
    '["Train, validate, and optimize supervised and unsupervised models","Build reproducible feature engineering and training pipelines","Monitor model drift, data quality, and inference latency","Partner with backend and data teams to ship reliable model APIs"]'::jsonb,
    ARRAY['data-structures-algorithms','sql-databases','git-software-engineering'],
    ARRAY['machine learning','ml engineer','mlops','pytorch','tensorflow','deep learning','data science'],
    'roadmap-machine-learning-engineer',
    true,
    2
  ),
  (
    'data-analyst',
    'Data Analyst',
    'Data & Analytics',
    'Transforms structured datasets into clear reports, metrics, and actionable insights using SQL, spreadsheets, statistical reasoning, and visualization tools.',
    '[
      {"name":"SQL & Databases","category":"Data & Storage","importance":"core","mapped_assessment_skill_id":"sql-databases","aliases":["sql","postgresql","mysql","sqlite","joins","aggregations"]},
      {"name":"Data Visualization","category":"Analytics","importance":"core","mapped_assessment_skill_id":null,"aliases":["power bi","tableau","matplotlib","seaborn","dashboard","looker"]},
      {"name":"Excel & Spreadsheets","category":"Analytics","importance":"core","mapped_assessment_skill_id":null,"aliases":["excel","google sheets","pivot table","spreadsheet"]},
      {"name":"Statistics Fundamentals","category":"Math","importance":"core","mapped_assessment_skill_id":null,"aliases":["statistics","hypothesis testing","a/b testing","probability"]},
      {"name":"Python","category":"Programming","importance":"supporting","mapped_assessment_skill_id":null,"aliases":["python3","pandas","numpy"]},
      {"name":"Data Cleaning & EDA","category":"Analytics","importance":"supporting","mapped_assessment_skill_id":null,"aliases":["data cleaning","eda","exploratory data analysis"]}
    ]'::jsonb,
    '["Write clean SQL queries to extract and aggregate business metrics","Clean and validate datasets before publishing reports","Design concise dashboards communicating trends and anomalies","Explain findings clearly to non-technical stakeholders"]'::jsonb,
    ARRAY['sql-databases'],
    ARRAY['data analyst','analytics','bi','business intelligence','sql','tableau','power bi','excel'],
    'roadmap-data-analyst',
    true,
    3
  ),
  (
    'data-scientist',
    'Data Scientist',
    'Data & Analytics',
    'Applies statistical modeling, experimentation, and machine learning to uncover patterns in complex datasets and guide evidence-based decisions.',
    '[
      {"name":"Python","category":"Programming","importance":"core","mapped_assessment_skill_id":null,"aliases":["python3","pandas","numpy","scipy"]},
      {"name":"SQL & Databases","category":"Data & Storage","importance":"core","mapped_assessment_skill_id":"sql-databases","aliases":["sql","postgresql","bigquery","mysql"]},
      {"name":"Statistics & Experimentation","category":"Math","importance":"core","mapped_assessment_skill_id":null,"aliases":["statistics","probability","a/b testing","regression","hypothesis testing"]},
      {"name":"Machine Learning","category":"AI/ML","importance":"core","mapped_assessment_skill_id":null,"aliases":["machine learning","ml","scikit-learn","xgboost","feature engineering"]},
      {"name":"Data Visualization","category":"Analytics","importance":"supporting","mapped_assessment_skill_id":null,"aliases":["matplotlib","seaborn","plotly","tableau","power bi"]},
      {"name":"Data Structures & Algorithms","category":"CS Core","importance":"supporting","mapped_assessment_skill_id":"data-structures-algorithms","aliases":["dsa","algorithms"]},
      {"name":"Git & Software Engineering","category":"Workflow","importance":"supporting","mapped_assessment_skill_id":"git-software-engineering","aliases":["git","notebooks","testing"]}
    ]'::jsonb,
    '["Frame open-ended problems into testable analytical hypotheses","Build predictive models and evaluate them with rigorous validation","Communicate uncertainty, assumptions, and limitations transparently","Collaborate with product and engineering teams to operationalize insights"]'::jsonb,
    ARRAY['sql-databases','data-structures-algorithms','git-software-engineering'],
    ARRAY['data scientist','data science','statistics','analytics','modeling','machine learning','python'],
    'roadmap-data-scientist',
    true,
    4
  ),
  (
    'software-developer',
    'Software Developer',
    'Software Engineering',
    'Builds, tests, debugs, and maintains reliable software applications using strong computer science fundamentals, clean code practices, and version control.',
    '[
      {"name":"Data Structures & Algorithms","category":"CS Core","importance":"core","mapped_assessment_skill_id":"data-structures-algorithms","aliases":["dsa","algorithms","data structures","problem solving"]},
      {"name":"Git & Software Engineering","category":"Workflow","importance":"core","mapped_assessment_skill_id":"git-software-engineering","aliases":["git","github","code review","unit testing","debugging"]},
      {"name":"JavaScript & TypeScript","category":"Programming","importance":"supporting","mapped_assessment_skill_id":"javascript-typescript","aliases":["javascript","typescript","js","ts","node.js"]},
      {"name":"SQL & Databases","category":"Data & Storage","importance":"supporting","mapped_assessment_skill_id":"sql-databases","aliases":["sql","postgresql","mysql","database"]},
      {"name":"REST APIs & Backend Design","category":"Backend","importance":"supporting","mapped_assessment_skill_id":"rest-apis-backend","aliases":["rest api","http","backend","apis"]},
      {"name":"Object-Oriented Design","category":"CS Core","importance":"core","mapped_assessment_skill_id":null,"aliases":["oop","java","c++","python","design patterns"]}
    ]'::jsonb,
    '["Translate product requirements into maintainable, well-tested modules","Debug defects systematically across codebases and data layers","Participate constructively in pull requests and code reviews","Document architectural choices and technical trade-offs"]'::jsonb,
    ARRAY['data-structures-algorithms','git-software-engineering','javascript-typescript','sql-databases','rest-apis-backend'],
    ARRAY['software developer','software engineer','sde','swe','programming','coding','backend','full stack'],
    'roadmap-software-developer',
    true,
    5
  ),
  (
    'frontend-developer',
    'Frontend Developer',
    'Software Engineering',
    'Crafts responsive, accessible, and fast web user interfaces using modern JavaScript/TypeScript frameworks, CSS layout systems, and browser APIs.',
    '[
      {"name":"JavaScript & TypeScript","category":"Programming","importance":"core","mapped_assessment_skill_id":"javascript-typescript","aliases":["javascript","typescript","es6","js","ts"]},
      {"name":"React or Modern UI Framework","category":"Frontend","importance":"core","mapped_assessment_skill_id":null,"aliases":["react","next.js","vue","angular","svelte"]},
      {"name":"HTML & CSS","category":"Frontend","importance":"core","mapped_assessment_skill_id":null,"aliases":["html","html5","css","css3","tailwind","responsive design"]},
      {"name":"Web Accessibility","category":"Frontend","importance":"supporting","mapped_assessment_skill_id":null,"aliases":["accessibility","a11y","aria","wcag"]},
      {"name":"REST APIs & Backend Design","category":"Integration","importance":"supporting","mapped_assessment_skill_id":"rest-apis-backend","aliases":["rest api","fetch","http","json","apis"]},
      {"name":"Git & Software Engineering","category":"Workflow","importance":"core","mapped_assessment_skill_id":"git-software-engineering","aliases":["git","github","testing","code review"]}
    ]'::jsonb,
    '["Implement responsive, accessible components across mobile and desktop","Manage client state, asynchronous requests, and error states cleanly","Optimize rendering performance and bundle efficiency","Collaborate with designers and backend engineers on API contracts"]'::jsonb,
    ARRAY['javascript-typescript','git-software-engineering','rest-apis-backend'],
    ARRAY['frontend','front-end','ui','react','typescript','javascript','css','web developer'],
    'roadmap-frontend-developer',
    true,
    6
  ),
  (
    'backend-developer',
    'Backend Developer',
    'Software Engineering',
    'Architects secure server-side APIs, relational data models, authentication flows, background jobs, and dependable backend services.',
    '[
      {"name":"REST APIs & Backend Design","category":"Backend","importance":"core","mapped_assessment_skill_id":"rest-apis-backend","aliases":["rest api","rest apis","node.js","express","spring boot","django","fastapi"]},
      {"name":"SQL & Databases","category":"Data & Storage","importance":"core","mapped_assessment_skill_id":"sql-databases","aliases":["sql","postgresql","mysql","indexing","transactions","database"]},
      {"name":"Data Structures & Algorithms","category":"CS Core","importance":"core","mapped_assessment_skill_id":"data-structures-algorithms","aliases":["dsa","algorithms","data structures"]},
      {"name":"JavaScript & TypeScript","category":"Programming","importance":"supporting","mapped_assessment_skill_id":"javascript-typescript","aliases":["javascript","typescript","node.js","express"]},
      {"name":"Authentication & Security","category":"Security","importance":"core","mapped_assessment_skill_id":null,"aliases":["jwt","oauth","authentication","authorization","rls","security"]},
      {"name":"Git & Software Engineering","category":"Workflow","importance":"core","mapped_assessment_skill_id":"git-software-engineering","aliases":["git","testing","ci/cd","debugging"]}
    ]'::jsonb,
    '["Design well-validated API endpoints with predictable error handling","Model normalized relational schemas and optimize slow queries","Enforce authentication, authorization, and rate-limiting safeguards","Write automated integration and unit tests for critical paths"]'::jsonb,
    ARRAY['rest-apis-backend','sql-databases','data-structures-algorithms','javascript-typescript','git-software-engineering'],
    ARRAY['backend','back-end','api','server','node','sql','database','microservices'],
    'roadmap-backend-developer',
    true,
    7
  ),
  (
    'full-stack-developer',
    'Full Stack Developer',
    'Software Engineering',
    'Delivers complete end-to-end web features spanning accessible frontend interfaces, server-side APIs, relational databases, and deployment workflows.',
    '[
      {"name":"JavaScript & TypeScript","category":"Programming","importance":"core","mapped_assessment_skill_id":"javascript-typescript","aliases":["javascript","typescript","js","ts","node.js"]},
      {"name":"REST APIs & Backend Design","category":"Backend","importance":"core","mapped_assessment_skill_id":"rest-apis-backend","aliases":["rest api","express","node.js","fastapi","django","backend"]},
      {"name":"SQL & Databases","category":"Data & Storage","importance":"core","mapped_assessment_skill_id":"sql-databases","aliases":["sql","postgresql","mysql","supabase","prisma","drizzle"]},
      {"name":"React or Modern UI Framework","category":"Frontend","importance":"core","mapped_assessment_skill_id":null,"aliases":["react","next.js","vue","angular","html","css","tailwind"]},
      {"name":"Git & Software Engineering","category":"Workflow","importance":"core","mapped_assessment_skill_id":"git-software-engineering","aliases":["git","github","testing","ci/cd"]},
      {"name":"Data Structures & Algorithms","category":"CS Core","importance":"supporting","mapped_assessment_skill_id":"data-structures-algorithms","aliases":["dsa","algorithms","data structures"]}
    ]'::jsonb,
    '["Build cohesive features across database schema, API routes, and UI","Maintain end-to-end type safety and input validation across boundaries","Debug issues spanning browser state, HTTP transport, and SQL queries","Ship iterative releases with automated build and test verification"]'::jsonb,
    ARRAY['javascript-typescript','rest-apis-backend','sql-databases','git-software-engineering','data-structures-algorithms'],
    ARRAY['full stack','fullstack','full-stack','web developer','mern','react','node','typescript'],
    'roadmap-full-stack-developer',
    true,
    8
  ),
  (
    'cloud-engineer',
    'Cloud Engineer',
    'Cloud & Infrastructure',
    'Provisions, automates, and operates scalable cloud infrastructure, containers, CI/CD pipelines, networking, and observability systems.',
    '[
      {"name":"Linux & Networking","category":"Infrastructure","importance":"core","mapped_assessment_skill_id":null,"aliases":["linux","bash","shell","networking","tcp/ip","dns","http"]},
      {"name":"Cloud Platforms (AWS/GCP/Azure)","category":"Cloud","importance":"core","mapped_assessment_skill_id":null,"aliases":["aws","gcp","google cloud","azure","cloud"]},
      {"name":"Containers & Orchestration","category":"Infrastructure","importance":"core","mapped_assessment_skill_id":null,"aliases":["docker","kubernetes","k8s","container"]},
      {"name":"Infrastructure as Code","category":"Automation","importance":"supporting","mapped_assessment_skill_id":null,"aliases":["terraform","iac","ansible","cloudformation"]},
      {"name":"Git & Software Engineering","category":"Workflow","importance":"core","mapped_assessment_skill_id":"git-software-engineering","aliases":["git","ci/cd","github actions","automation"]},
      {"name":"REST APIs & Backend Design","category":"Backend","importance":"supporting","mapped_assessment_skill_id":"rest-apis-backend","aliases":["rest api","http","microservices"]},
      {"name":"SQL & Databases","category":"Data & Storage","importance":"supporting","mapped_assessment_skill_id":"sql-databases","aliases":["sql","rds","postgresql","database"]}
    ]'::jsonb,
    '["Automate cloud environment setup using version-controlled configuration","Build repeatable CI/CD pipelines with health checks and rollback safety","Monitor service uptime, resource usage, and security posture","Troubleshoot distributed networking, storage, and deployment failures"]'::jsonb,
    ARRAY['git-software-engineering','rest-apis-backend','sql-databases'],
    ARRAY['cloud','devops','aws','gcp','azure','docker','kubernetes','sre','infrastructure'],
    'roadmap-cloud-engineer',
    true,
    9
  ),
  (
    'cybersecurity-analyst',
    'Cybersecurity Analyst',
    'Security',
    'Protects applications, networks, and data by monitoring security telemetry, investigating threats, assessing vulnerabilities, and enforcing least-privilege controls.',
    '[
      {"name":"Networking & Security Fundamentals","category":"Security","importance":"core","mapped_assessment_skill_id":null,"aliases":["networking","tcp/ip","dns","firewall","tls","cryptography","security"]},
      {"name":"Web & API Security","category":"Security","importance":"core","mapped_assessment_skill_id":"rest-apis-backend","aliases":["owasp","rest api","authentication","authorization","xss","sql injection","csrf"]},
      {"name":"Linux & Scripting","category":"Systems","importance":"core","mapped_assessment_skill_id":null,"aliases":["linux","bash","python","shell scripting","powershell"]},
      {"name":"SIEM & Log Analysis","category":"Operations","importance":"supporting","mapped_assessment_skill_id":null,"aliases":["siem","splunk","soc","incident response","log analysis"]},
      {"name":"SQL & Databases","category":"Data & Storage","importance":"supporting","mapped_assessment_skill_id":"sql-databases","aliases":["sql","database security","rls"]},
      {"name":"Git & Software Engineering","category":"Workflow","importance":"supporting","mapped_assessment_skill_id":"git-software-engineering","aliases":["git","devsecops","code review","vulnerability"]}
    ]'::jsonb,
    '["Analyze security alerts, access logs, and suspicious network activity","Review application endpoints for common authentication and injection risks","Document incidents, root causes, and concrete remediation steps","Support least-privilege policy reviews and security awareness checks"]'::jsonb,
    ARRAY['rest-apis-backend','sql-databases','git-software-engineering'],
    ARRAY['cybersecurity','security','soc','infosec','owasp','network security','penetration testing'],
    'roadmap-cybersecurity-analyst',
    true,
    10
  )
ON CONFLICT DO NOTHING;

-- Report any seeded role IDs that were skipped due to a display_order collision
-- with an intentionally customized row, without failing or overwriting user data.
DO $$
DECLARE
  v_missing_ids TEXT[];
BEGIN
  SELECT array_agg(expected.id ORDER BY expected.id)
  INTO v_missing_ids
  FROM (
    VALUES
      ('ai-engineer'),
      ('machine-learning-engineer'),
      ('data-analyst'),
      ('data-scientist'),
      ('software-developer'),
      ('frontend-developer'),
      ('backend-developer'),
      ('full-stack-developer'),
      ('cloud-engineer'),
      ('cybersecurity-analyst')
  ) AS expected(id)
  WHERE NOT EXISTS (
    SELECT 1 FROM public.career_roles cr WHERE cr.id = expected.id
  );

  IF v_missing_ids IS NOT NULL AND array_length(v_missing_ids, 1) > 0 THEN
    RAISE NOTICE 'Skipped seeding career_roles IDs due to display_order conflict (existing customized rows preserved): %',
      array_to_string(v_missing_ids, ', ');
  END IF;
END;
$$;

-- Maintain updated_at and protect created_at on public.career_roles
CREATE OR REPLACE FUNCTION public.handle_career_roles_before_update()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'Modifying created_at on career roles is not permitted.'
      USING ERRCODE = '42501';
  END IF;
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_career_roles_before_update ON public.career_roles;
CREATE TRIGGER trg_career_roles_before_update
  BEFORE UPDATE ON public.career_roles
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_career_roles_before_update();

-- -----------------------------------------------------------------------------
-- 2. public.student_career_preferences
-- Optional 1:1 structured extension of public.students (leaves migration 001 intact).
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.student_career_preferences (
  student_id UUID PRIMARY KEY REFERENCES public.students(id) ON DELETE CASCADE,
  career_interests TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[] CHECK (
    COALESCE(array_length(career_interests, 1), 0) <= 8
  ),
  preferred_domains TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[] CHECK (
    COALESCE(array_length(preferred_domains, 1), 0) <= 6
  ),
  target_role_ids TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[] CHECK (
    COALESCE(array_length(target_role_ids, 1), 0) <= 5
  ),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE OR REPLACE FUNCTION public.handle_career_preferences_before_update()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF NEW.student_id IS DISTINCT FROM OLD.student_id THEN
    RAISE EXCEPTION 'Changing student_id on career preferences is not permitted.'
      USING ERRCODE = '42501';
  END IF;
  IF NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'Modifying created_at on career preferences is not permitted.'
      USING ERRCODE = '42501';
  END IF;
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_career_preferences_before_update ON public.student_career_preferences;
CREATE TRIGGER trg_career_preferences_before_update
  BEFORE UPDATE ON public.student_career_preferences
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_career_preferences_before_update();

-- -----------------------------------------------------------------------------
-- 3. public.career_recommendation_runs
-- Immutable history record per recommendation generation request.
-- Prevents partial runs from ever transitioning to 'completed'.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.career_recommendation_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id UUID NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
  run_number INTEGER NOT NULL CHECK (run_number >= 1),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (
    status IN ('pending', 'processing', 'completed', 'failed')
  ),
  expected_recommendations_count INTEGER CHECK (
    expected_recommendations_count IS NULL
    OR expected_recommendations_count BETWEEN 1 AND 10
  ),
  evidence_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (
    jsonb_typeof(evidence_snapshot) = 'object'
  ),
  scoring_version TEXT NOT NULL DEFAULT 'v1.0.0' CHECK (
    char_length(trim(scoring_version)) >= 1
    AND char_length(scoring_version) <= 40
  ),
  model_name TEXT CHECK (
    model_name IS NULL
    OR (char_length(trim(model_name)) >= 1 AND char_length(model_name) <= 100)
  ),
  disclaimer TEXT NOT NULL CHECK (
    char_length(trim(disclaimer)) >= 20 AND char_length(disclaimer) <= 600
  ),
  prompt_injection_flagged BOOLEAN NOT NULL DEFAULT false,
  error_code TEXT CHECK (
    error_code IS NULL
    OR (char_length(trim(error_code)) >= 1 AND char_length(error_code) <= 80)
  ),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at TIMESTAMPTZ,
  CONSTRAINT uq_career_runs_student_run_number UNIQUE (student_id, run_number),
  CONSTRAINT chk_career_runs_state_integrity CHECK (
    (
      status = 'pending'
      AND expected_recommendations_count IS NULL
      AND model_name IS NULL
      AND error_code IS NULL
      AND completed_at IS NULL
    )
    OR (
      status = 'processing'
      AND error_code IS NULL
      AND completed_at IS NULL
    )
    OR (
      status = 'completed'
      AND expected_recommendations_count IS NOT NULL
      AND expected_recommendations_count BETWEEN 1 AND 10
      AND model_name IS NOT NULL
      AND error_code IS NULL
      AND completed_at IS NOT NULL
      AND completed_at >= created_at
    )
    OR (
      status = 'failed'
      AND error_code IS NOT NULL
      AND completed_at IS NOT NULL
      AND completed_at >= created_at
    )
  )
);

CREATE INDEX IF NOT EXISTS idx_career_runs_student_created
  ON public.career_recommendation_runs(student_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_career_runs_student_status
  ON public.career_recommendation_runs(student_id, status);

-- Concurrency-safe database guard: at most one active (pending/processing) run per student
CREATE UNIQUE INDEX IF NOT EXISTS uq_career_runs_one_active_per_student
  ON public.career_recommendation_runs(student_id)
  WHERE status IN ('pending', 'processing');

CREATE OR REPLACE FUNCTION public.enforce_career_run_insert()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF NEW.status <> 'pending' THEN
    RAISE EXCEPTION 'New career recommendation runs must start in pending status (got %).', NEW.status
      USING ERRCODE = '22023';
  END IF;
  IF NEW.expected_recommendations_count IS NOT NULL
     OR NEW.model_name IS NOT NULL
     OR NEW.error_code IS NOT NULL
     OR NEW.completed_at IS NOT NULL THEN
    RAISE EXCEPTION 'New career recommendation runs must start uncompleted with null model/error/completed_at.'
      USING ERRCODE = '22023';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_career_runs_before_insert ON public.career_recommendation_runs;
CREATE TRIGGER trg_career_runs_before_insert
  BEFORE INSERT ON public.career_recommendation_runs
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_career_run_insert();

CREATE OR REPLACE FUNCTION public.enforce_career_run_transitions()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_rec_count INTEGER;
BEGIN
  IF OLD.status IN ('completed', 'failed') THEN
    RAISE EXCEPTION 'Completed or failed career recommendation runs are immutable.'
      USING ERRCODE = '42501';
  END IF;

  IF NEW.id <> OLD.id
     OR NEW.student_id <> OLD.student_id
     OR NEW.run_number <> OLD.run_number
     OR NEW.scoring_version <> OLD.scoring_version
     OR NEW.created_at <> OLD.created_at THEN
    RAISE EXCEPTION 'Career run identity fields cannot be modified.'
      USING ERRCODE = '42501';
  END IF;

  IF OLD.status = 'pending' AND NEW.status NOT IN ('processing', 'failed') THEN
    RAISE EXCEPTION 'Invalid transition from pending to %.', NEW.status
      USING ERRCODE = '22023';
  END IF;

  IF OLD.status = 'processing' AND NEW.status NOT IN ('completed', 'failed') THEN
    RAISE EXCEPTION 'Invalid transition from processing to %.', NEW.status
      USING ERRCODE = '22023';
  END IF;

  -- Prevent partially persisted runs from ever being marked completed
  IF NEW.status = 'completed' THEN
    SELECT count(*)
    INTO v_rec_count
    FROM public.career_recommendations cr
    WHERE cr.run_id = NEW.id;

    IF NEW.expected_recommendations_count IS NULL
       OR v_rec_count < 1
       OR v_rec_count <> NEW.expected_recommendations_count THEN
      RAISE EXCEPTION 'Cannot complete run %: found % recommendation rows, expected %.',
        NEW.id, v_rec_count, COALESCE(NEW.expected_recommendations_count, 0)
        USING ERRCODE = '22023';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_career_runs_transitions ON public.career_recommendation_runs;
CREATE TRIGGER trg_career_runs_transitions
  BEFORE UPDATE ON public.career_recommendation_runs
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_career_run_transitions();

-- -----------------------------------------------------------------------------
-- 4. public.career_recommendations
-- Recommended roles belonging to a run (immutable once inserted during processing).
-- Stores separate deterministic evidence, interest, and suitability scores.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.career_recommendations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id UUID NOT NULL REFERENCES public.career_recommendation_runs(id) ON DELETE CASCADE,
  role_id TEXT NOT NULL REFERENCES public.career_roles(id) ON DELETE RESTRICT,
  rank_order INTEGER NOT NULL CHECK (rank_order BETWEEN 1 AND 10),
  suitability_score INTEGER NOT NULL CHECK (suitability_score BETWEEN 0 AND 100),
  evidence_score INTEGER NOT NULL CHECK (evidence_score BETWEEN 0 AND 100),
  interest_alignment_score INTEGER NOT NULL CHECK (interest_alignment_score BETWEEN 0 AND 100),
  confidence_level TEXT NOT NULL CHECK (confidence_level IN ('low', 'medium', 'high')),
  rationale TEXT NOT NULL CHECK (char_length(trim(rationale)) >= 15 AND char_length(rationale) <= 1200),
  matching_skills JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(matching_skills) = 'array'),
  missing_skills JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(missing_skills) = 'array'),
  not_yet_assessed_skills JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(not_yet_assessed_skills) = 'array'),
  development_priorities JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(development_priorities) = 'array'),
  recommended_next_steps JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(recommended_next_steps) = 'array'),
  roadmap_entry_key TEXT NOT NULL CHECK (
    char_length(roadmap_entry_key) BETWEEN 3 AND 80
    AND roadmap_entry_key ~ '^[a-z0-9]+(-[a-z0-9]+)*\Z'
  ),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_career_recommendations_run_role UNIQUE (run_id, role_id),
  CONSTRAINT uq_career_recommendations_run_rank UNIQUE (run_id, rank_order)
);

CREATE INDEX IF NOT EXISTS idx_career_recommendations_run_rank
  ON public.career_recommendations(run_id, rank_order);

CREATE INDEX IF NOT EXISTS idx_career_recommendations_role_id
  ON public.career_recommendations(role_id);

CREATE OR REPLACE FUNCTION public.enforce_career_recommendation_insert()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_parent_status TEXT;
BEGIN
  SELECT r.status
  INTO v_parent_status
  FROM public.career_recommendation_runs r
  WHERE r.id = NEW.run_id
  FOR SHARE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Parent career recommendation run not found.'
      USING ERRCODE = '23503';
  END IF;

  IF v_parent_status <> 'processing' THEN
    RAISE EXCEPTION 'Recommendations can only be inserted while run status is processing (current: %).', v_parent_status
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_career_recommendations_before_insert ON public.career_recommendations;
CREATE TRIGGER trg_career_recommendations_before_insert
  BEFORE INSERT ON public.career_recommendations
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_career_recommendation_insert();

-- Block all UPDATEs unconditionally (SECURITY INVOKER; no table access needed).
CREATE OR REPLACE FUNCTION public.prevent_career_recommendation_update()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
BEGIN
  RAISE EXCEPTION 'Career recommendation records are immutable.'
    USING ERRCODE = '42501';
END;
$$;

-- Allow DELETE strictly during ON DELETE CASCADE from a deleted parent run
-- (e.g. auth.users -> public.students -> public.career_recommendation_runs -> public.career_recommendations).
-- SECURITY DEFINER prevents RLS from hiding a still-existing parent run during a
-- direct DELETE attempt, and pg_catalog.pg_trigger_depth() <= 1 blocks direct DELETEs
-- even when invoked by a privileged or non-RLS role.
CREATE OR REPLACE FUNCTION public.prevent_career_recommendation_delete()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF pg_catalog.pg_trigger_depth() <= 1
     OR EXISTS (
       SELECT 1
       FROM public.career_recommendation_runs r
       WHERE r.id = OLD.run_id
     ) THEN
    RAISE EXCEPTION 'Direct deletion of career recommendations is not permitted.'
      USING ERRCODE = '42501';
  END IF;

  RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS trg_career_recommendations_block_update ON public.career_recommendations;
CREATE TRIGGER trg_career_recommendations_block_update
  BEFORE UPDATE ON public.career_recommendations
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_career_recommendation_update();

DROP TRIGGER IF EXISTS trg_career_recommendations_block_delete ON public.career_recommendations;
CREATE TRIGGER trg_career_recommendations_block_delete
  BEFORE DELETE ON public.career_recommendations
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_career_recommendation_delete();

-- Clean up superseded combined mutation trigger function if migrating from an earlier draft
DROP FUNCTION IF EXISTS public.prevent_career_recommendation_mutation();

-- -----------------------------------------------------------------------------
-- 5. Row Level Security & Least-Privilege Grants
-- -----------------------------------------------------------------------------
ALTER TABLE public.career_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.student_career_preferences ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.career_recommendation_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.career_recommendations ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.career_roles FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.student_career_preferences FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.career_recommendation_runs FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.career_recommendations FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.handle_career_roles_before_update() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.handle_career_preferences_before_update() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.enforce_career_run_insert() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.enforce_career_run_transitions() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.enforce_career_recommendation_insert() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.prevent_career_recommendation_update() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.prevent_career_recommendation_delete() FROM PUBLIC, anon, authenticated, service_role;

-- Authenticated least-privilege grants
GRANT SELECT ON TABLE public.career_roles TO authenticated;

GRANT SELECT ON TABLE public.student_career_preferences TO authenticated;
GRANT INSERT (student_id, career_interests, preferred_domains, target_role_ids)
  ON TABLE public.student_career_preferences TO authenticated;
GRANT UPDATE (career_interests, preferred_domains, target_role_ids)
  ON TABLE public.student_career_preferences TO authenticated;

GRANT SELECT ON TABLE public.career_recommendation_runs TO authenticated;
GRANT SELECT ON TABLE public.career_recommendations TO authenticated;

-- Server-only least-privilege grants (backend verifies JWT ownership first)
REVOKE ALL ON TABLE public.career_roles FROM service_role;
REVOKE ALL ON TABLE public.student_career_preferences FROM service_role;
REVOKE ALL ON TABLE public.career_recommendation_runs FROM service_role;
REVOKE ALL ON TABLE public.career_recommendations FROM service_role;

GRANT SELECT ON TABLE public.career_roles TO service_role;
GRANT SELECT, INSERT, UPDATE ON TABLE public.student_career_preferences TO service_role;
GRANT SELECT, INSERT, UPDATE ON TABLE public.career_recommendation_runs TO service_role;
GRANT SELECT, INSERT ON TABLE public.career_recommendations TO service_role;

-- Policies: public.career_roles
DROP POLICY IF EXISTS "Authenticated users can view active career roles" ON public.career_roles;
CREATE POLICY "Authenticated users can view active career roles"
  ON public.career_roles
  FOR SELECT
  TO authenticated
  USING (is_active = true);

-- Policies: public.student_career_preferences
DROP POLICY IF EXISTS "Students can view own career preferences" ON public.student_career_preferences;
DROP POLICY IF EXISTS "Students can insert own career preferences" ON public.student_career_preferences;
DROP POLICY IF EXISTS "Students can update own career preferences" ON public.student_career_preferences;

CREATE POLICY "Students can view own career preferences"
  ON public.student_career_preferences
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.students s
      WHERE s.id = student_career_preferences.student_id
        AND s.id = auth.uid()
    )
  );

CREATE POLICY "Students can insert own career preferences"
  ON public.student_career_preferences
  FOR INSERT
  TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.students s
      WHERE s.id = student_career_preferences.student_id
        AND s.id = auth.uid()
    )
  );

CREATE POLICY "Students can update own career preferences"
  ON public.student_career_preferences
  FOR UPDATE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.students s
      WHERE s.id = student_career_preferences.student_id
        AND s.id = auth.uid()
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.students s
      WHERE s.id = student_career_preferences.student_id
        AND s.id = auth.uid()
    )
  );

-- Policies: public.career_recommendation_runs (read-only for authenticated)
DROP POLICY IF EXISTS "Students can view own career recommendation runs" ON public.career_recommendation_runs;
CREATE POLICY "Students can view own career recommendation runs"
  ON public.career_recommendation_runs
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.students s
      WHERE s.id = career_recommendation_runs.student_id
        AND s.id = auth.uid()
    )
  );

-- Policies: public.career_recommendations (read-only for authenticated via run ownership)
DROP POLICY IF EXISTS "Students can view own career recommendations" ON public.career_recommendations;
CREATE POLICY "Students can view own career recommendations"
  ON public.career_recommendations
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.career_recommendation_runs r
      JOIN public.students s ON s.id = r.student_id
      WHERE r.id = career_recommendations.run_id
        AND s.id = auth.uid()
        AND r.status = 'completed'
    )
  );

-- -----------------------------------------------------------------------------
-- 6. Refresh PostgREST Schema Cache (delivered only upon COMMIT)
-- -----------------------------------------------------------------------------
NOTIFY pgrst, 'reload schema';

COMMIT;
