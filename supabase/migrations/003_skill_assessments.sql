-- =============================================================================
-- VidyaGuide AI — Phase B Step 4A (Draft): Skill Assessment Engine Schema & RLS
-- Target: Supabase PostgreSQL 17+
-- Wrapped in BEGIN ... COMMIT so any failure rolls back cleanly with zero
-- partial DDL or premature schema-cache notifications.
-- Non-destructive & idempotent: does NOT modify 001_initial_schema.sql,
-- 002_resume_intelligence.sql, public.students, resume tables, or storage.
--
-- DRAFT ONLY — REVISED AFTER REVIEW — DO NOT EXECUTE WITHOUT APPROVAL.
-- =============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- 1. public.assessment_skills
-- Read-only catalog of initial role-critical technical skills.
-- Managed by server/migrations only; students may SELECT active rows.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.assessment_skills (
  id TEXT PRIMARY KEY CHECK (
    char_length(id) BETWEEN 3 AND 64
    AND id ~ '^[a-z0-9]+(-[a-z0-9]+)*\Z'
  ),
  name TEXT NOT NULL CHECK (char_length(trim(name)) >= 2 AND char_length(name) <= 100),
  category TEXT NOT NULL CHECK (char_length(trim(category)) >= 2 AND char_length(category) <= 80),
  description TEXT NOT NULL CHECK (char_length(trim(description)) >= 10 AND char_length(description) <= 400),
  is_active BOOLEAN NOT NULL DEFAULT true,
  display_order INTEGER NOT NULL CHECK (display_order >= 1),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_assessment_skills_display_order UNIQUE (display_order)
);

CREATE INDEX IF NOT EXISTS idx_assessment_skills_active_order
  ON public.assessment_skills(is_active, display_order);

-- Seed the 5 approved initial role-critical skills (idempotent, non-destructive)
INSERT INTO public.assessment_skills (id, name, category, description, is_active, display_order)
VALUES
  (
    'sql-databases',
    'SQL & Databases',
    'Data & Storage',
    'Relational modeling, joins, aggregations, indexing, transactions, normalization, and query performance fundamentals.',
    true,
    1
  ),
  (
    'data-structures-algorithms',
    'Data Structures & Algorithms',
    'Computer Science Core',
    'Arrays, hash maps, trees, graphs, sorting, complexity analysis, and structured problem-solving trade-offs.',
    true,
    2
  ),
  (
    'rest-apis-backend',
    'REST APIs & Backend Design',
    'Backend Engineering',
    'HTTP semantics, resource modeling, authentication, validation, error handling, pagination, and API reliability.',
    true,
    3
  ),
  (
    'javascript-typescript',
    'JavaScript & TypeScript',
    'Programming Languages',
    'Asynchronous programming, closures, event loop, type safety, generics, modules, and runtime pitfalls.',
    true,
    4
  ),
  (
    'git-software-engineering',
    'Git & Software Engineering',
    'Engineering Workflow',
    'Branching strategies, rebasing vs merging, conflict resolution, code review hygiene, testing, and debugging workflows.',
    true,
    5
  )
ON CONFLICT (id) DO NOTHING;

-- -----------------------------------------------------------------------------
-- 2. public.skill_assessments
-- One immutable-history row per attempt. Retakes always create a new row.
-- All assessments are tagged strictly as 'internal_diagnostic' (never
-- externally verified certifications or proctored credentials).
--
-- Question mix per attempt (enforced at completion by trigger):
--   Easy:     2 MCQs
--   Medium:   2 MCQs + 1 descriptive
--   Hard:     2 MCQs + 1 descriptive
--   Advanced: 1 MCQ  + 1 descriptive
--   Total:    7 MCQs (max 70) + 3 descriptive (max 30) = 100 marks
--
-- Retry lifecycle:
--   in_progress -> evaluating -> completed (terminal, immutable)
--   evaluating  -> failed     -> evaluating (retry_count + 1, same ID/answers)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.skill_assessments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id UUID NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
  skill_id TEXT NOT NULL REFERENCES public.assessment_skills(id) ON DELETE RESTRICT,
  attempt_number INTEGER NOT NULL CHECK (attempt_number >= 1),
  question_bank_version TEXT NOT NULL CHECK (
    char_length(trim(question_bank_version)) >= 1
    AND char_length(question_bank_version) <= 40
  ),
  assessment_type TEXT NOT NULL DEFAULT 'internal_diagnostic' CHECK (
    assessment_type = 'internal_diagnostic'
  ),
  status TEXT NOT NULL DEFAULT 'in_progress' CHECK (
    status IN ('in_progress', 'evaluating', 'completed', 'failed')
  ),
  total_questions INTEGER NOT NULL DEFAULT 10 CHECK (total_questions = 10),
  max_score INTEGER NOT NULL DEFAULT 100 CHECK (max_score = 100),
  mcq_score INTEGER CHECK (mcq_score IS NULL OR (mcq_score BETWEEN 0 AND 70)),
  descriptive_score INTEGER CHECK (descriptive_score IS NULL OR (descriptive_score BETWEEN 0 AND 30)),
  total_score INTEGER CHECK (total_score IS NULL OR (total_score BETWEEN 0 AND 100)),
  proficiency_band TEXT CHECK (
    proficiency_band IS NULL
    OR proficiency_band IN ('Beginner', 'Developing', 'Intermediate', 'Strong')
  ),
  result_summary JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(result_summary) = 'object'),
  error_code TEXT CHECK (
    error_code IS NULL
    OR (char_length(trim(error_code)) >= 1 AND char_length(error_code) <= 80)
  ),
  retry_count INTEGER NOT NULL DEFAULT 0 CHECK (retry_count >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  submitted_at TIMESTAMPTZ,
  last_failed_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  CONSTRAINT uq_skill_assessments_student_skill_attempt
    UNIQUE (student_id, skill_id, attempt_number),
  CONSTRAINT chk_skill_assessments_state_integrity CHECK (
    (
      status = 'in_progress'
      AND mcq_score IS NULL
      AND descriptive_score IS NULL
      AND total_score IS NULL
      AND proficiency_band IS NULL
      AND error_code IS NULL
      AND retry_count = 0
      AND submitted_at IS NULL
      AND last_failed_at IS NULL
      AND completed_at IS NULL
    )
    OR (
      status = 'evaluating'
      AND mcq_score IS NULL
      AND descriptive_score IS NULL
      AND total_score IS NULL
      AND proficiency_band IS NULL
      AND error_code IS NULL
      AND submitted_at IS NOT NULL
      AND submitted_at >= created_at
      AND completed_at IS NULL
      AND (
        (retry_count = 0 AND last_failed_at IS NULL)
        OR (retry_count >= 1 AND last_failed_at IS NOT NULL AND last_failed_at >= submitted_at)
      )
    )
    OR (
      status = 'failed'
      AND mcq_score IS NULL
      AND descriptive_score IS NULL
      AND total_score IS NULL
      AND proficiency_band IS NULL
      AND error_code IS NOT NULL
      AND submitted_at IS NOT NULL
      AND submitted_at >= created_at
      AND last_failed_at IS NOT NULL
      AND last_failed_at >= submitted_at
      AND completed_at IS NULL
    )
    OR (
      status = 'completed'
      AND mcq_score IS NOT NULL AND mcq_score BETWEEN 0 AND 70
      AND descriptive_score IS NOT NULL AND descriptive_score BETWEEN 0 AND 30
      AND total_score IS NOT NULL AND total_score = mcq_score + descriptive_score
      AND proficiency_band IS NOT NULL
      AND (
        (total_score BETWEEN 0 AND 39 AND proficiency_band = 'Beginner')
        OR (total_score BETWEEN 40 AND 59 AND proficiency_band = 'Developing')
        OR (total_score BETWEEN 60 AND 79 AND proficiency_band = 'Intermediate')
        OR (total_score BETWEEN 80 AND 100 AND proficiency_band = 'Strong')
      )
      AND error_code IS NULL
      AND submitted_at IS NOT NULL
      AND submitted_at >= created_at
      AND completed_at IS NOT NULL
      AND completed_at >= submitted_at
      AND (
        (retry_count = 0 AND last_failed_at IS NULL)
        OR (retry_count >= 1 AND last_failed_at IS NOT NULL AND last_failed_at >= submitted_at AND completed_at >= last_failed_at)
      )
    )
  )
);

CREATE INDEX IF NOT EXISTS idx_skill_assessments_student_created
  ON public.skill_assessments(student_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_skill_assessments_student_skill_created
  ON public.skill_assessments(student_id, skill_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_skill_assessments_student_status
  ON public.skill_assessments(student_id, status);

CREATE INDEX IF NOT EXISTS idx_skill_assessments_status
  ON public.skill_assessments(status);

-- -----------------------------------------------------------------------------
-- 3. public.assessment_questions
-- Immutable per-attempt snapshot copied from the curated backend question bank.
-- Contains ZERO answer keys, correctness indicators, or grading rubrics.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.assessment_questions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  assessment_id UUID NOT NULL REFERENCES public.skill_assessments(id) ON DELETE CASCADE,
  question_number INTEGER NOT NULL CHECK (question_number BETWEEN 1 AND 10),
  difficulty TEXT NOT NULL CHECK (difficulty IN ('easy', 'medium', 'hard', 'advanced')),
  question_type TEXT NOT NULL CHECK (question_type IN ('mcq', 'descriptive')),
  prompt TEXT NOT NULL CHECK (char_length(trim(prompt)) >= 10 AND char_length(prompt) <= 2000),
  options JSONB,
  max_marks INTEGER NOT NULL DEFAULT 10 CHECK (max_marks = 10),
  CONSTRAINT uq_assessment_questions_number UNIQUE (assessment_id, question_number),
  CONSTRAINT uq_assessment_questions_id_assessment UNIQUE (id, assessment_id),
  CONSTRAINT uq_assessment_questions_id_type UNIQUE (id, question_type),
  CONSTRAINT chk_assessment_questions_options_match_type CHECK (
    (
      question_type = 'mcq'
      AND options IS NOT NULL
      AND jsonb_typeof(options) = 'array'
      AND jsonb_array_length(options) BETWEEN 2 AND 6
    )
    OR (
      question_type = 'descriptive'
      AND options IS NULL
    )
  ),
  CONSTRAINT chk_assessment_questions_difficulty_type CHECK (
    (difficulty = 'easy' AND question_type = 'mcq')
    OR (difficulty IN ('medium', 'hard', 'advanced') AND question_type IN ('mcq', 'descriptive'))
  )
);

CREATE INDEX IF NOT EXISTS idx_assessment_questions_assessment_id
  ON public.assessment_questions(assessment_id, question_number);

-- -----------------------------------------------------------------------------
-- 4. public.assessment_answer_keys
-- STRICTLY BACKEND-ONLY (service_role). Zero grants and zero RLS policies for
-- PUBLIC, anon, or authenticated — impossible to read via PostgREST JWT.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.assessment_answer_keys (
  question_id UUID PRIMARY KEY,
  question_type TEXT NOT NULL CHECK (question_type IN ('mcq', 'descriptive')),
  correct_option_id TEXT CHECK (
    correct_option_id IS NULL
    OR (char_length(trim(correct_option_id)) >= 1 AND char_length(correct_option_id) <= 40)
  ),
  rubric_criteria JSONB CHECK (
    rubric_criteria IS NULL OR jsonb_typeof(rubric_criteria) = 'array'
  ),
  reference_answer TEXT CHECK (
    reference_answer IS NULL OR char_length(reference_answer) <= 3000
  ),
  CONSTRAINT fk_assessment_answer_keys_question_type
    FOREIGN KEY (question_id, question_type)
    REFERENCES public.assessment_questions(id, question_type)
    ON DELETE CASCADE,
  CONSTRAINT chk_assessment_answer_keys_match_type CHECK (
    (
      question_type = 'mcq'
      AND correct_option_id IS NOT NULL
      AND rubric_criteria IS NULL
    )
    OR (
      question_type = 'descriptive'
      AND correct_option_id IS NULL
      AND rubric_criteria IS NOT NULL
      AND jsonb_array_length(rubric_criteria) >= 1
    )
  )
);

-- -----------------------------------------------------------------------------
-- 5. public.assessment_answers
-- Stores submitted student responses and backend-generated grading results.
-- Cross-assessment integrity enforced by composite FK (question_id, assessment_id).
-- Authenticated students have SELECT-only access to their own rows.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.assessment_answers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  assessment_id UUID NOT NULL REFERENCES public.skill_assessments(id) ON DELETE CASCADE,
  question_id UUID NOT NULL,
  selected_option_id TEXT CHECK (
    selected_option_id IS NULL
    OR (
      char_length(selected_option_id) BETWEEN 1 AND 40
      AND selected_option_id = trim(selected_option_id)
    )
  ),
  response_text TEXT CHECK (response_text IS NULL OR char_length(response_text) <= 2500),
  marks_awarded INTEGER CHECK (marks_awarded IS NULL OR (marks_awarded BETWEEN 0 AND 10)),
  evaluation_source TEXT CHECK (
    evaluation_source IS NULL
    OR evaluation_source IN ('deterministic_mcq', 'gemini_rubric')
  ),
  criterion_scores JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(criterion_scores) = 'array'),
  feedback TEXT CHECK (feedback IS NULL OR char_length(feedback) <= 1500),
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  evaluated_at TIMESTAMPTZ,
  CONSTRAINT uq_assessment_answers_assessment_question UNIQUE (assessment_id, question_id),
  CONSTRAINT fk_assessment_answers_question_assessment
    FOREIGN KEY (question_id, assessment_id)
    REFERENCES public.assessment_questions(id, assessment_id)
    ON DELETE CASCADE,
  CONSTRAINT chk_assessment_answers_eval_integrity CHECK (
    (
      marks_awarded IS NULL
      AND evaluation_source IS NULL
      AND evaluated_at IS NULL
      AND criterion_scores = '[]'::jsonb
      AND feedback IS NULL
    )
    OR (
      marks_awarded IS NOT NULL
      AND evaluation_source IS NOT NULL
      AND evaluated_at IS NOT NULL
      AND evaluated_at >= submitted_at
      AND (
        (evaluation_source = 'deterministic_mcq' AND marks_awarded IN (0, 10) AND criterion_scores = '[]'::jsonb)
        OR (evaluation_source = 'gemini_rubric' AND marks_awarded BETWEEN 0 AND 10)
      )
    )
  )
);

CREATE INDEX IF NOT EXISTS idx_assessment_answers_assessment_id
  ON public.assessment_answers(assessment_id);

CREATE INDEX IF NOT EXISTS idx_assessment_answers_question_id
  ON public.assessment_answers(question_id);

-- -----------------------------------------------------------------------------
-- 6. Integrity & State-Transition Trigger Functions (SECURITY INVOKER)
-- -----------------------------------------------------------------------------

-- 6a. Enforce skill_assessments must start strictly in 'in_progress' on INSERT
CREATE OR REPLACE FUNCTION public.enforce_skill_assessment_insert()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
BEGIN
  IF NEW.status <> 'in_progress' THEN
    RAISE EXCEPTION 'New skill assessments must be inserted with status in_progress (got %).', NEW.status
      USING ERRCODE = '22023';
  END IF;

  IF NEW.mcq_score IS NOT NULL
     OR NEW.descriptive_score IS NOT NULL
     OR NEW.total_score IS NOT NULL
     OR NEW.proficiency_band IS NOT NULL
     OR NEW.error_code IS NOT NULL
     OR NEW.retry_count <> 0
     OR NEW.submitted_at IS NOT NULL
     OR NEW.last_failed_at IS NOT NULL
     OR NEW.completed_at IS NOT NULL
     OR NEW.result_summary <> '{}'::jsonb THEN
    RAISE EXCEPTION 'New skill assessments must start unsubmitted with null scores, null timestamps, zero retries, and empty result_summary.'
      USING ERRCODE = '22023';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_skill_assessments_before_insert ON public.skill_assessments;
CREATE TRIGGER trg_skill_assessments_before_insert
  BEFORE INSERT ON public.skill_assessments
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_skill_assessment_insert();

-- 6b. Validate question inserts occur ONLY while parent is in_progress,
-- and MCQ options contain clean {id, text} entries with NO answer-key markers.
CREATE OR REPLACE FUNCTION public.validate_assessment_question_options()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_parent_status TEXT;
  v_opt JSONB;
  v_seen_ids TEXT[] := ARRAY[]::TEXT[];
  v_id TEXT;
BEGIN
  SELECT sa.status
  INTO v_parent_status
  FROM public.skill_assessments sa
  WHERE sa.id = NEW.assessment_id
  FOR SHARE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Parent skill assessment not found.'
      USING ERRCODE = '23503';
  END IF;

  IF v_parent_status <> 'in_progress' THEN
    RAISE EXCEPTION 'Assessment questions can only be inserted while assessment status is in_progress (current: %).', v_parent_status
      USING ERRCODE = '42501';
  END IF;

  IF NEW.question_type = 'mcq' THEN
    FOR v_opt IN SELECT jsonb_array_elements(NEW.options) LOOP
      IF jsonb_typeof(v_opt) <> 'object'
         OR NOT (v_opt ? 'id')
         OR NOT (v_opt ? 'text')
         OR jsonb_typeof(v_opt -> 'id') <> 'string'
         OR jsonb_typeof(v_opt -> 'text') <> 'string'
         OR char_length(trim(v_opt ->> 'id')) = 0
         OR (v_opt ->> 'id') <> trim(v_opt ->> 'id')
         OR char_length(trim(v_opt ->> 'text')) = 0 THEN
        RAISE EXCEPTION 'Each MCQ option must be an object with non-empty trimmed string id and non-empty string text.'
          USING ERRCODE = '22023';
      END IF;

      -- Reject any accidental correctness/rubric keys in student-readable table
      IF (v_opt ? 'is_correct') OR (v_opt ? 'correct') OR (v_opt ? 'answer') OR (v_opt ? 'rubric') THEN
        RAISE EXCEPTION 'MCQ options in assessment_questions must not contain correctness or rubric fields.'
          USING ERRCODE = '42501';
      END IF;

      v_id := v_opt ->> 'id';
      IF v_id = ANY(v_seen_ids) THEN
        RAISE EXCEPTION 'Duplicate MCQ option id "%" in assessment question.', v_id
          USING ERRCODE = '23505';
      END IF;
      v_seen_ids := array_append(v_seen_ids, v_id);
    END LOOP;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_assessment_questions_validate_options ON public.assessment_questions;
DROP TRIGGER IF EXISTS trg_assessment_questions_validate_insert ON public.assessment_questions;
CREATE TRIGGER trg_assessment_questions_validate_insert
  BEFORE INSERT ON public.assessment_questions
  FOR EACH ROW
  EXECUTE FUNCTION public.validate_assessment_question_options();

-- Block any modification or direct deletion of assessment question snapshots
-- (ON DELETE CASCADE from parent skill_assessments still succeeds because the
-- parent row is already gone before child BEFORE DELETE triggers fire.)
CREATE OR REPLACE FUNCTION public.prevent_assessment_question_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'Assessment question snapshots are immutable and cannot be modified.'
      USING ERRCODE = '42501';
  END IF;

  IF EXISTS (SELECT 1 FROM public.skill_assessments sa WHERE sa.id = OLD.assessment_id) THEN
    RAISE EXCEPTION 'Direct deletion of assessment questions is not permitted.'
      USING ERRCODE = '42501';
  END IF;

  RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS trg_assessment_questions_block_update ON public.assessment_questions;
CREATE TRIGGER trg_assessment_questions_block_update
  BEFORE UPDATE ON public.assessment_questions
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_assessment_question_mutation();

DROP TRIGGER IF EXISTS trg_assessment_questions_block_direct_delete ON public.assessment_questions;
CREATE TRIGGER trg_assessment_questions_block_direct_delete
  BEFORE DELETE ON public.assessment_questions
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_assessment_question_mutation();

-- 6c. Validate answer keys are inserted ONLY while parent is in_progress,
-- match MCQ option IDs, and descriptive rubric integer max_points sum to 10.
CREATE OR REPLACE FUNCTION public.validate_assessment_answer_key()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_parent_status TEXT;
  v_options JSONB;
  v_criterion JSONB;
  v_points_sum INTEGER := 0;
  v_pts INTEGER;
BEGIN
  SELECT sa.status, q.options
  INTO v_parent_status, v_options
  FROM public.assessment_questions q
  JOIN public.skill_assessments sa ON sa.id = q.assessment_id
  WHERE q.id = NEW.question_id
  FOR SHARE OF sa;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Referenced assessment question or parent assessment not found.'
      USING ERRCODE = '23503';
  END IF;

  IF v_parent_status <> 'in_progress' THEN
    RAISE EXCEPTION 'Answer keys can only be inserted while assessment status is in_progress (current: %).', v_parent_status
      USING ERRCODE = '42501';
  END IF;

  IF NEW.question_type = 'mcq' THEN
    IF NEW.correct_option_id <> trim(NEW.correct_option_id) THEN
      RAISE EXCEPTION 'correct_option_id must not contain leading or trailing whitespace.'
        USING ERRCODE = '22023';
    END IF;

    IF NOT EXISTS (
      SELECT 1
      FROM jsonb_array_elements(v_options) AS opt
      WHERE opt ->> 'id' = NEW.correct_option_id
    ) THEN
      RAISE EXCEPTION 'correct_option_id "%" does not match any option on question %.', NEW.correct_option_id, NEW.question_id
        USING ERRCODE = '22023';
    END IF;
  ELSE
    FOR v_criterion IN SELECT jsonb_array_elements(NEW.rubric_criteria) LOOP
      IF jsonb_typeof(v_criterion) <> 'object'
         OR NOT (v_criterion ? 'criterion')
         OR NOT (v_criterion ? 'description')
         OR NOT (v_criterion ? 'max_points')
         OR jsonb_typeof(v_criterion -> 'criterion') <> 'string'
         OR jsonb_typeof(v_criterion -> 'description') <> 'string'
         OR char_length(trim(v_criterion ->> 'criterion')) = 0
         OR char_length(trim(v_criterion ->> 'description')) = 0
         OR jsonb_typeof(v_criterion -> 'max_points') <> 'number'
         OR (v_criterion ->> 'max_points') !~ '^[0-9]+\Z' THEN
        RAISE EXCEPTION 'Each descriptive rubric criterion must specify non-empty criterion, description, and integer max_points.'
          USING ERRCODE = '22023';
      END IF;

      v_pts := (v_criterion ->> 'max_points')::integer;
      IF v_pts < 1 OR v_pts > 10 THEN
        RAISE EXCEPTION 'Rubric criterion max_points must be between 1 and 10.'
          USING ERRCODE = '22023';
      END IF;
      v_points_sum := v_points_sum + v_pts;
    END LOOP;

    IF v_points_sum <> 10 THEN
      RAISE EXCEPTION 'Descriptive rubric criteria max_points must sum to 10 (got %).', v_points_sum
        USING ERRCODE = '22023';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_assessment_answer_keys_validate ON public.assessment_answer_keys;
DROP TRIGGER IF EXISTS trg_assessment_answer_keys_validate_insert ON public.assessment_answer_keys;
CREATE TRIGGER trg_assessment_answer_keys_validate_insert
  BEFORE INSERT ON public.assessment_answer_keys
  FOR EACH ROW
  EXECUTE FUNCTION public.validate_assessment_answer_key();

-- Block any modification or direct deletion of answer keys / rubrics
-- (ON DELETE CASCADE from assessment_questions still succeeds.)
CREATE OR REPLACE FUNCTION public.prevent_assessment_answer_key_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'Assessment answer keys and rubrics are immutable and cannot be modified.'
      USING ERRCODE = '42501';
  END IF;

  IF EXISTS (SELECT 1 FROM public.assessment_questions q WHERE q.id = OLD.question_id) THEN
    RAISE EXCEPTION 'Direct deletion of assessment answer keys is not permitted.'
      USING ERRCODE = '42501';
  END IF;

  RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS trg_assessment_answer_keys_block_update ON public.assessment_answer_keys;
CREATE TRIGGER trg_assessment_answer_keys_block_update
  BEFORE UPDATE ON public.assessment_answer_keys
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_assessment_answer_key_mutation();

DROP TRIGGER IF EXISTS trg_assessment_answer_keys_block_direct_delete ON public.assessment_answer_keys;
CREATE TRIGGER trg_assessment_answer_keys_block_direct_delete
  BEFORE DELETE ON public.assessment_answer_keys
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_assessment_answer_key_mutation();

-- 6d. Guard answer submissions, validate option/text/type/source, and enforce
-- strict immutability of submitted responses and completed grading results.
CREATE OR REPLACE FUNCTION public.enforce_assessment_answer_integrity()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_parent_status TEXT;
  v_q_type TEXT;
  v_q_options JSONB;
BEGIN
  SELECT sa.status
  INTO v_parent_status
  FROM public.skill_assessments sa
  WHERE sa.id = NEW.assessment_id
  FOR SHARE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Parent skill assessment not found.'
      USING ERRCODE = '23503';
  END IF;

  SELECT q.question_type, q.options
  INTO v_q_type, v_q_options
  FROM public.assessment_questions q
  WHERE q.id = NEW.question_id AND q.assessment_id = NEW.assessment_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Referenced question does not belong to assessment %.', NEW.assessment_id
      USING ERRCODE = '23503';
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF v_parent_status <> 'in_progress' THEN
      RAISE EXCEPTION 'Answers can only be inserted while assessment status is in_progress (current: %).', v_parent_status
        USING ERRCODE = '42501';
    END IF;

    -- Answers must be inserted ungraded; grading occurs via UPDATE during 'evaluating'
    IF NEW.marks_awarded IS NOT NULL
       OR NEW.evaluation_source IS NOT NULL
       OR NEW.evaluated_at IS NOT NULL
       OR NEW.criterion_scores <> '[]'::jsonb
       OR NEW.feedback IS NOT NULL THEN
      RAISE EXCEPTION 'Assessment answers must be inserted ungraded before evaluation.'
        USING ERRCODE = '22023';
    END IF;

    IF v_q_type = 'mcq' THEN
      IF NEW.response_text IS NOT NULL THEN
        RAISE EXCEPTION 'MCQ answers must have NULL response_text.'
          USING ERRCODE = '22023';
      END IF;
      IF NEW.selected_option_id IS NULL THEN
        RAISE EXCEPTION 'MCQ answers must include a non-null selected_option_id.'
          USING ERRCODE = '22023';
      END IF;
      IF NOT EXISTS (
        SELECT 1
        FROM jsonb_array_elements(v_q_options) AS opt
        WHERE opt ->> 'id' = NEW.selected_option_id
      ) THEN
        RAISE EXCEPTION 'selected_option_id "%" is not a valid option for question %.', NEW.selected_option_id, NEW.question_id
          USING ERRCODE = '22023';
      END IF;
    ELSIF v_q_type = 'descriptive' THEN
      IF NEW.selected_option_id IS NOT NULL THEN
        RAISE EXCEPTION 'Descriptive answers must have NULL selected_option_id.'
          USING ERRCODE = '22023';
      END IF;
      IF NEW.response_text IS NULL OR char_length(trim(NEW.response_text)) = 0 THEN
        RAISE EXCEPTION 'Descriptive answers must include non-empty response_text.'
          USING ERRCODE = '22023';
      END IF;
      IF char_length(NEW.response_text) > 2500 THEN
        RAISE EXCEPTION 'Descriptive response_text cannot exceed 2500 characters.'
          USING ERRCODE = '22023';
      END IF;
    END IF;

    RETURN NEW;
  END IF;

  -- TG_OP = 'UPDATE'
  IF v_parent_status <> 'evaluating' THEN
    RAISE EXCEPTION 'Answers and grading fields may only be updated while assessment status is evaluating (current: %).', v_parent_status
      USING ERRCODE = '42501';
  END IF;

  IF NEW.id <> OLD.id
     OR NEW.assessment_id <> OLD.assessment_id
     OR NEW.question_id <> OLD.question_id
     OR NEW.selected_option_id IS DISTINCT FROM OLD.selected_option_id
     OR NEW.response_text IS DISTINCT FROM OLD.response_text
     OR NEW.submitted_at <> OLD.submitted_at THEN
    RAISE EXCEPTION 'Submitted student responses and identity fields are immutable.'
      USING ERRCODE = '42501';
  END IF;

  -- Validate grading source strictly matches question type
  IF NEW.evaluation_source IS NOT NULL THEN
    IF v_q_type = 'mcq' AND NEW.evaluation_source <> 'deterministic_mcq' THEN
      RAISE EXCEPTION 'MCQ answers must use evaluation_source deterministic_mcq.'
        USING ERRCODE = '22023';
    END IF;
    IF v_q_type = 'descriptive' AND NEW.evaluation_source <> 'gemini_rubric' THEN
      RAISE EXCEPTION 'Descriptive answers must use evaluation_source gemini_rubric.'
        USING ERRCODE = '22023';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_assessment_answers_integrity ON public.assessment_answers;
CREATE TRIGGER trg_assessment_answers_integrity
  BEFORE INSERT OR UPDATE ON public.assessment_answers
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_assessment_answer_integrity();

-- Block direct deletion of answers while allowing ON DELETE CASCADE from parent
CREATE OR REPLACE FUNCTION public.prevent_assessment_answer_direct_delete()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.skill_assessments sa WHERE sa.id = OLD.assessment_id) THEN
    RAISE EXCEPTION 'Direct deletion of assessment answers is not permitted.'
      USING ERRCODE = '42501';
  END IF;

  RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS trg_assessment_answers_block_direct_delete ON public.assessment_answers;
CREATE TRIGGER trg_assessment_answers_block_direct_delete
  BEFORE DELETE ON public.assessment_answers
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_assessment_answer_direct_delete();

-- 6e. Enforce strict state transitions, retry rules, and exact completion math
CREATE OR REPLACE FUNCTION public.enforce_skill_assessment_transitions()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_question_count INTEGER;
  v_easy_mcq INTEGER;
  v_medium_mcq INTEGER;
  v_medium_desc INTEGER;
  v_hard_mcq INTEGER;
  v_hard_desc INTEGER;
  v_adv_mcq INTEGER;
  v_adv_desc INTEGER;
  v_key_count INTEGER;
  v_answer_count INTEGER;
  v_unevaluated_count INTEGER;
  v_mcq_sum INTEGER;
  v_desc_sum INTEGER;
  v_mcq_src_mismatch INTEGER;
  v_desc_src_mismatch INTEGER;
BEGIN
  -- Completed assessments are permanently locked
  IF OLD.status = 'completed' THEN
    RAISE EXCEPTION 'Completed skill assessments are immutable and cannot be reopened or modified.'
      USING ERRCODE = '42501';
  END IF;

  -- Identity & structural fields can never change
  IF NEW.id <> OLD.id
     OR NEW.student_id <> OLD.student_id
     OR NEW.skill_id <> OLD.skill_id
     OR NEW.attempt_number <> OLD.attempt_number
     OR NEW.question_bank_version <> OLD.question_bank_version
     OR NEW.assessment_type <> OLD.assessment_type
     OR NEW.total_questions <> OLD.total_questions
     OR NEW.max_score <> OLD.max_score
     OR NEW.created_at <> OLD.created_at THEN
    RAISE EXCEPTION 'Assessment identity and structural fields cannot be modified.'
      USING ERRCODE = '42501';
  END IF;

  -- Once submitted, submitted_at is permanently locked (preserved across retries)
  IF OLD.submitted_at IS NOT NULL AND NEW.submitted_at IS DISTINCT FROM OLD.submitted_at THEN
    RAISE EXCEPTION 'submitted_at cannot be modified after submission.'
      USING ERRCODE = '42501';
  END IF;

  -- Allowed transitions:
  --   in_progress -> evaluating
  --   evaluating  -> completed | failed
  --   failed      -> evaluating (controlled retry with preserved answers)
  IF OLD.status = 'in_progress' THEN
    IF NEW.status <> 'evaluating' THEN
      RAISE EXCEPTION 'Invalid transition from in_progress to %.', NEW.status
        USING ERRCODE = '22023';
    END IF;
    IF NEW.retry_count <> 0 THEN
      RAISE EXCEPTION 'Initial evaluation must have retry_count = 0.'
        USING ERRCODE = '22023';
    END IF;
  ELSIF OLD.status = 'evaluating' THEN
    IF NEW.status NOT IN ('completed', 'failed') THEN
      RAISE EXCEPTION 'Invalid transition from evaluating to %.', NEW.status
        USING ERRCODE = '22023';
    END IF;
    IF NEW.retry_count <> OLD.retry_count THEN
      RAISE EXCEPTION 'retry_count cannot be changed when leaving evaluating state.'
        USING ERRCODE = '22023';
    END IF;
    IF OLD.last_failed_at IS NOT NULL AND NEW.last_failed_at IS DISTINCT FROM OLD.last_failed_at
       AND NEW.status = 'completed' THEN
      RAISE EXCEPTION 'Previous failure timestamp must be preserved when completing after retry.'
        USING ERRCODE = '42501';
    END IF;
    IF NEW.status = 'failed' AND OLD.last_failed_at IS NOT NULL AND NEW.last_failed_at < OLD.last_failed_at THEN
      RAISE EXCEPTION 'last_failed_at cannot move backwards.'
        USING ERRCODE = '22023';
    END IF;
  ELSIF OLD.status = 'failed' THEN
    IF NEW.status <> 'evaluating' THEN
      RAISE EXCEPTION 'Invalid transition from failed to %. Only failed -> evaluating retry is permitted.', NEW.status
        USING ERRCODE = '22023';
    END IF;
    IF NEW.retry_count <> OLD.retry_count + 1 THEN
      RAISE EXCEPTION 'Failed-evaluation retry must increment retry_count by exactly 1.'
        USING ERRCODE = '22023';
    END IF;
    IF NEW.last_failed_at IS DISTINCT FROM OLD.last_failed_at THEN
      RAISE EXCEPTION 'last_failed_at must be preserved when initiating a retry.'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  -- Strictly verify question mix, answer keys, and grading math on completion
  IF NEW.status = 'completed' THEN
    SELECT
      count(*),
      count(*) FILTER (WHERE difficulty = 'easy' AND question_type = 'mcq'),
      count(*) FILTER (WHERE difficulty = 'medium' AND question_type = 'mcq'),
      count(*) FILTER (WHERE difficulty = 'medium' AND question_type = 'descriptive'),
      count(*) FILTER (WHERE difficulty = 'hard' AND question_type = 'mcq'),
      count(*) FILTER (WHERE difficulty = 'hard' AND question_type = 'descriptive'),
      count(*) FILTER (WHERE difficulty = 'advanced' AND question_type = 'mcq'),
      count(*) FILTER (WHERE difficulty = 'advanced' AND question_type = 'descriptive')
    INTO
      v_question_count,
      v_easy_mcq,
      v_medium_mcq,
      v_medium_desc,
      v_hard_mcq,
      v_hard_desc,
      v_adv_mcq,
      v_adv_desc
    FROM public.assessment_questions q
    WHERE q.assessment_id = NEW.id;

    IF v_question_count <> 10
       OR v_easy_mcq <> 2
       OR v_medium_mcq <> 2 OR v_medium_desc <> 1
       OR v_hard_mcq <> 2 OR v_hard_desc <> 1
       OR v_adv_mcq <> 1 OR v_adv_desc <> 1 THEN
      RAISE EXCEPTION 'Completed assessment must contain exactly 2 easy MCQ, 2 medium MCQ + 1 descriptive, 2 hard MCQ + 1 descriptive, and 1 advanced MCQ + 1 descriptive question.'
        USING ERRCODE = '22023';
    END IF;

    SELECT count(*)
    INTO v_key_count
    FROM public.assessment_answer_keys k
    JOIN public.assessment_questions q ON q.id = k.question_id
    WHERE q.assessment_id = NEW.id;

    IF v_key_count <> 10 THEN
      RAISE EXCEPTION 'All 10 assessment questions must have answer keys before completion.'
        USING ERRCODE = '22023';
    END IF;

    SELECT
      count(*),
      count(*) FILTER (WHERE a.marks_awarded IS NULL OR a.evaluation_source IS NULL OR a.evaluated_at IS NULL),
      COALESCE(sum(a.marks_awarded) FILTER (WHERE q.question_type = 'mcq'), 0),
      COALESCE(sum(a.marks_awarded) FILTER (WHERE q.question_type = 'descriptive'), 0),
      count(*) FILTER (WHERE q.question_type = 'mcq' AND a.evaluation_source IS DISTINCT FROM 'deterministic_mcq'),
      count(*) FILTER (WHERE q.question_type = 'descriptive' AND a.evaluation_source IS DISTINCT FROM 'gemini_rubric')
    INTO
      v_answer_count,
      v_unevaluated_count,
      v_mcq_sum,
      v_desc_sum,
      v_mcq_src_mismatch,
      v_desc_src_mismatch
    FROM public.assessment_answers a
    JOIN public.assessment_questions q
      ON q.id = a.question_id AND q.assessment_id = a.assessment_id
    WHERE a.assessment_id = NEW.id;

    IF v_answer_count <> 10 OR v_unevaluated_count > 0 THEN
      RAISE EXCEPTION 'All 10 assessment answers must be present and evaluated before completion.'
        USING ERRCODE = '22023';
    END IF;

    IF v_mcq_src_mismatch > 0 OR v_desc_src_mismatch > 0 THEN
      RAISE EXCEPTION 'Evaluation source mismatch: MCQs require deterministic_mcq and descriptive answers require gemini_rubric.'
        USING ERRCODE = '22023';
    END IF;

    IF NEW.mcq_score <> v_mcq_sum OR NEW.descriptive_score <> v_desc_sum THEN
      RAISE EXCEPTION 'Assessment score breakdown (mcq=%, desc=%) does not match summed answer marks (mcq=%, desc=%).',
        NEW.mcq_score, NEW.descriptive_score, v_mcq_sum, v_desc_sum
        USING ERRCODE = '22023';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_skill_assessments_transitions ON public.skill_assessments;
CREATE TRIGGER trg_skill_assessments_transitions
  BEFORE UPDATE ON public.skill_assessments
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_skill_assessment_transitions();

-- -----------------------------------------------------------------------------
-- 7. Row Level Security & Explicit Least-Privilege Grants
-- Matches migration 002 security posture:
--   - PUBLIC & anon: zero access on all 5 tables and trigger functions.
--   - authenticated: SELECT-only on active catalog and own attempts/questions/
--     answers. ZERO access to assessment_answer_keys. ZERO direct writes.
--   - service_role: strictly scoped backend privileges after JWT ownership checks.
-- -----------------------------------------------------------------------------
ALTER TABLE public.assessment_skills ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.skill_assessments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.assessment_questions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.assessment_answer_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.assessment_answers ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.assessment_skills FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.skill_assessments FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.assessment_questions FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.assessment_answer_keys FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.assessment_answers FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.enforce_skill_assessment_insert() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.validate_assessment_question_options() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.prevent_assessment_question_mutation() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.validate_assessment_answer_key() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.prevent_assessment_answer_key_mutation() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.enforce_assessment_answer_integrity() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.prevent_assessment_answer_direct_delete() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.enforce_skill_assessment_transitions() FROM PUBLIC, anon, authenticated;

-- Authenticated minimum read-only grants (NO INSERT/UPDATE/DELETE anywhere)
GRANT SELECT ON TABLE public.assessment_skills TO authenticated;
GRANT SELECT ON TABLE public.skill_assessments TO authenticated;
GRANT SELECT ON TABLE public.assessment_questions TO authenticated;
GRANT SELECT ON TABLE public.assessment_answers TO authenticated;
-- Intentionally NO grant of any kind on public.assessment_answer_keys

-- Server-only least-privilege grants (MUST verify student ownership first)
REVOKE ALL ON TABLE public.assessment_skills FROM service_role;
REVOKE ALL ON TABLE public.skill_assessments FROM service_role;
REVOKE ALL ON TABLE public.assessment_questions FROM service_role;
REVOKE ALL ON TABLE public.assessment_answer_keys FROM service_role;
REVOKE ALL ON TABLE public.assessment_answers FROM service_role;

GRANT SELECT ON TABLE public.assessment_skills TO service_role;
GRANT SELECT, INSERT, UPDATE ON TABLE public.skill_assessments TO service_role;
GRANT SELECT, INSERT ON TABLE public.assessment_questions TO service_role;
GRANT SELECT, INSERT ON TABLE public.assessment_answer_keys TO service_role;
GRANT SELECT, INSERT, UPDATE ON TABLE public.assessment_answers TO service_role;

-- Policies: public.assessment_skills
DROP POLICY IF EXISTS "Authenticated users can view active assessment skills" ON public.assessment_skills;
CREATE POLICY "Authenticated users can view active assessment skills"
  ON public.assessment_skills
  FOR SELECT
  TO authenticated
  USING (is_active = true);

-- Policies: public.skill_assessments
DROP POLICY IF EXISTS "Students can view own skill assessments" ON public.skill_assessments;
CREATE POLICY "Students can view own skill assessments"
  ON public.skill_assessments
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.students s
      WHERE s.id = skill_assessments.student_id
        AND s.id = auth.uid()
    )
  );

-- Policies: public.assessment_questions (no keys/rubrics stored here)
DROP POLICY IF EXISTS "Students can view own assessment questions" ON public.assessment_questions;
CREATE POLICY "Students can view own assessment questions"
  ON public.assessment_questions
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.skill_assessments sa
      JOIN public.students s ON s.id = sa.student_id
      WHERE sa.id = assessment_questions.assessment_id
        AND s.id = auth.uid()
    )
  );

-- Policies: public.assessment_answer_keys
-- Intentionally ZERO policies for PUBLIC, anon, or authenticated (deny-all by default).

-- Policies: public.assessment_answers (read-only own records)
DROP POLICY IF EXISTS "Students can view own assessment answers" ON public.assessment_answers;
CREATE POLICY "Students can view own assessment answers"
  ON public.assessment_answers
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.skill_assessments sa
      JOIN public.students s ON s.id = sa.student_id
      WHERE sa.id = assessment_answers.assessment_id
        AND s.id = auth.uid()
    )
  );

-- -----------------------------------------------------------------------------
-- 8. Refresh PostgREST Schema Cache (delivered only upon COMMIT)
-- -----------------------------------------------------------------------------
NOTIFY pgrst, 'reload schema';

COMMIT;
