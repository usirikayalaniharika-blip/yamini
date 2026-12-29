-- =============================================================================
-- VidyaGuide AI — Phase B Step 6 (Draft): Learning Roadmap Generator & RLS
-- Target: Supabase PostgreSQL 17+
-- Wrapped in BEGIN ... COMMIT so any failure rolls back cleanly with zero
-- partial DDL or premature schema-cache notifications.
-- Non-destructive & idempotent: does NOT modify 001_initial_schema.sql,
-- 002_resume_intelligence.sql, 003_skill_assessments.sql, or
-- 004_career_recommendations.sql.
--
-- DRAFT ONLY — DO NOT EXECUTE AGAINST LIVE SUPABASE WITHOUT EXPLICIT APPROVAL.
-- =============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- 1. public.learning_roadmaps
-- Immutable header rows for each personalized roadmap generation run.
-- One active ('pending' or 'processing') generation per student enforced by
-- partial unique index. Progress updates live strictly in roadmap_task_progress.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.learning_roadmaps (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id UUID NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
  roadmap_number INTEGER NOT NULL CHECK (roadmap_number >= 1),
  target_role_id TEXT NOT NULL REFERENCES public.career_roles(id) ON DELETE RESTRICT,
  source_recommendation_run_id UUID NULL REFERENCES public.career_recommendation_runs(id) ON DELETE SET NULL,
  weekly_hours INTEGER NOT NULL CHECK (weekly_hours BETWEEN 2 AND 40),
  duration_weeks INTEGER NOT NULL CHECK (duration_weeks BETWEEN 2 AND 24),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (
    status IN ('pending', 'processing', 'completed', 'failed')
  ),
  expected_milestones_count INTEGER NULL CHECK (
    expected_milestones_count IS NULL OR expected_milestones_count BETWEEN 1 AND 8
  ),
  expected_tasks_count INTEGER NULL CHECK (
    expected_tasks_count IS NULL OR expected_tasks_count BETWEEN 1 AND 48
  ),
  evidence_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (
    jsonb_typeof(evidence_snapshot) = 'object'
  ),
  planning_version TEXT NOT NULL CHECK (
    char_length(trim(planning_version)) BETWEEN 1 AND 32
  ),
  model_name TEXT NULL CHECK (
    model_name IS NULL OR char_length(trim(model_name)) BETWEEN 1 AND 100
  ),
  disclaimer TEXT NOT NULL CHECK (
    char_length(trim(disclaimer)) BETWEEN 20 AND 500
  ),
  prompt_injection_flagged BOOLEAN NOT NULL DEFAULT false,
  error_code TEXT NULL CHECK (
    error_code IS NULL OR char_length(trim(error_code)) BETWEEN 1 AND 80
  ),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at TIMESTAMPTZ NULL,
  CONSTRAINT uq_learning_roadmaps_student_number UNIQUE (student_id, roadmap_number),
  CONSTRAINT chk_learning_roadmaps_state_integrity CHECK (
    (status = 'pending' AND completed_at IS NULL AND model_name IS NULL AND error_code IS NULL
      AND expected_milestones_count IS NULL AND expected_tasks_count IS NULL)
    OR (status = 'processing' AND completed_at IS NULL AND error_code IS NULL
      AND expected_milestones_count IS NOT NULL AND expected_tasks_count IS NOT NULL)
    OR (status = 'completed' AND completed_at IS NOT NULL AND model_name IS NOT NULL
      AND error_code IS NULL AND expected_milestones_count IS NOT NULL AND expected_tasks_count IS NOT NULL)
    OR (status = 'failed' AND completed_at IS NOT NULL AND error_code IS NOT NULL)
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_learning_roadmaps_one_active_per_student
  ON public.learning_roadmaps(student_id)
  WHERE status IN ('pending', 'processing');

CREATE INDEX IF NOT EXISTS idx_learning_roadmaps_student_created
  ON public.learning_roadmaps(student_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_learning_roadmaps_student_completed
  ON public.learning_roadmaps(student_id, completed_at DESC)
  WHERE status = 'completed';

CREATE INDEX IF NOT EXISTS idx_learning_roadmaps_target_role
  ON public.learning_roadmaps(target_role_id);

CREATE INDEX IF NOT EXISTS idx_learning_roadmaps_source_rec
  ON public.learning_roadmaps(source_recommendation_run_id)
  WHERE source_recommendation_run_id IS NOT NULL;

-- -----------------------------------------------------------------------------
-- 2. public.roadmap_milestones
-- Immutable milestone rows belonging to a single roadmap generation.
-- Readable by owning student ONLY once parent roadmap status = 'completed'.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.roadmap_milestones (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  roadmap_id UUID NOT NULL REFERENCES public.learning_roadmaps(id) ON DELETE CASCADE,
  milestone_number INTEGER NOT NULL CHECK (milestone_number BETWEEN 1 AND 8),
  title TEXT NOT NULL CHECK (char_length(trim(title)) BETWEEN 3 AND 160),
  objective TEXT NOT NULL CHECK (char_length(trim(objective)) BETWEEN 15 AND 800),
  week_start INTEGER NOT NULL CHECK (week_start BETWEEN 1 AND 24),
  week_end INTEGER NOT NULL CHECK (week_end BETWEEN 1 AND 24 AND week_end >= week_start),
  focus_skills JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (
    jsonb_typeof(focus_skills) = 'array'
    AND jsonb_array_length(focus_skills) BETWEEN 1 AND 10
  ),
  practical_project JSONB NOT NULL CHECK (
    jsonb_typeof(practical_project) = 'object'
    AND practical_project ? 'title'
    AND practical_project ? 'summary'
    AND practical_project ? 'deliverable'
    AND practical_project ? 'verification_method'
  ),
  checkpoint JSONB NOT NULL CHECK (
    jsonb_typeof(checkpoint) = 'object'
    AND checkpoint ? 'title'
    AND checkpoint ? 'verification_prompt'
    AND checkpoint ? 'pass_criteria'
  ),
  completion_criteria JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (
    jsonb_typeof(completion_criteria) = 'array'
    AND jsonb_array_length(completion_criteria) BETWEEN 1 AND 6
  ),
  linked_assessment_skill_id TEXT NULL CHECK (
    linked_assessment_skill_id IS NULL
    OR (
      char_length(linked_assessment_skill_id) BETWEEN 2 AND 64
      AND linked_assessment_skill_id ~ '^[a-z0-9]+(-[a-z0-9]+)*\Z'
    )
  ),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_roadmap_milestones_id_roadmap UNIQUE (id, roadmap_id),
  CONSTRAINT uq_roadmap_milestones_number UNIQUE (roadmap_id, milestone_number)
);

CREATE INDEX IF NOT EXISTS idx_roadmap_milestones_roadmap_order
  ON public.roadmap_milestones(roadmap_id, milestone_number ASC);

-- -----------------------------------------------------------------------------
-- 3. public.roadmap_tasks
-- Immutable weekly task rows belonging to a milestone and roadmap generation.
-- Stores resource_search_terms (no external URLs) to prevent invented links.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.roadmap_tasks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  roadmap_id UUID NOT NULL REFERENCES public.learning_roadmaps(id) ON DELETE CASCADE,
  milestone_id UUID NOT NULL,
  task_key TEXT NOT NULL CHECK (
    char_length(task_key) BETWEEN 3 AND 80
    AND task_key ~ '^[a-z0-9]+(-[a-z0-9]+)*\Z'
  ),
  week_number INTEGER NOT NULL CHECK (week_number BETWEEN 1 AND 24),
  sequence_order INTEGER NOT NULL CHECK (sequence_order BETWEEN 1 AND 48),
  title TEXT NOT NULL CHECK (char_length(trim(title)) BETWEEN 3 AND 160),
  description TEXT NOT NULL CHECK (char_length(trim(description)) BETWEEN 10 AND 800),
  task_type TEXT NOT NULL CHECK (
    task_type IN ('study', 'practice', 'project', 'assessment', 'review')
  ),
  estimated_hours NUMERIC(4, 1) NOT NULL CHECK (estimated_hours BETWEEN 0.5 AND 20.0),
  measurable_criteria TEXT NOT NULL CHECK (
    char_length(trim(measurable_criteria)) BETWEEN 10 AND 400
  ),
  resource_search_terms JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (
    jsonb_typeof(resource_search_terms) = 'array'
    AND jsonb_array_length(resource_search_terms) BETWEEN 1 AND 4
  ),
  linked_assessment_skill_id TEXT NULL CHECK (
    linked_assessment_skill_id IS NULL
    OR (
      char_length(linked_assessment_skill_id) BETWEEN 2 AND 64
      AND linked_assessment_skill_id ~ '^[a-z0-9]+(-[a-z0-9]+)*\Z'
    )
  ),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT fk_roadmap_tasks_milestone_same_roadmap
    FOREIGN KEY (milestone_id, roadmap_id)
    REFERENCES public.roadmap_milestones(id, roadmap_id)
    ON DELETE CASCADE,
  CONSTRAINT uq_roadmap_tasks_id_roadmap UNIQUE (id, roadmap_id),
  CONSTRAINT uq_roadmap_tasks_key UNIQUE (roadmap_id, task_key),
  CONSTRAINT uq_roadmap_tasks_sequence UNIQUE (roadmap_id, sequence_order)
);

CREATE INDEX IF NOT EXISTS idx_roadmap_tasks_roadmap_week
  ON public.roadmap_tasks(roadmap_id, week_number ASC, sequence_order ASC);

CREATE INDEX IF NOT EXISTS idx_roadmap_tasks_milestone
  ON public.roadmap_tasks(milestone_id, sequence_order ASC);

-- -----------------------------------------------------------------------------
-- 4. public.roadmap_task_progress
-- Separate mutable table tracking each student's task completion progress.
-- Never mutates the immutable roadmap, milestone, or task generation records.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.roadmap_task_progress (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id UUID NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
  roadmap_id UUID NOT NULL,
  task_id UUID NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (
    status IN ('pending', 'in_progress', 'completed')
  ),
  evidence_note TEXT NULL CHECK (
    evidence_note IS NULL OR char_length(evidence_note) <= 500
  ),
  started_at TIMESTAMPTZ NULL,
  completed_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT fk_roadmap_task_progress_task_same_roadmap
    FOREIGN KEY (task_id, roadmap_id)
    REFERENCES public.roadmap_tasks(id, roadmap_id)
    ON DELETE CASCADE,
  CONSTRAINT uq_roadmap_task_progress_student_task UNIQUE (student_id, task_id),
  CONSTRAINT chk_roadmap_task_progress_timestamps CHECK (
    (status = 'pending' AND completed_at IS NULL)
    OR (status = 'in_progress' AND started_at IS NOT NULL AND completed_at IS NULL)
    OR (status = 'completed' AND started_at IS NOT NULL AND completed_at IS NOT NULL)
  )
);

CREATE INDEX IF NOT EXISTS idx_roadmap_task_progress_student_roadmap
  ON public.roadmap_task_progress(student_id, roadmap_id);

CREATE INDEX IF NOT EXISTS idx_roadmap_task_progress_task
  ON public.roadmap_task_progress(task_id);

-- -----------------------------------------------------------------------------
-- 5. Triggers for immutability, state transitions, and cascade-safe deletion
-- -----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.enforce_learning_roadmap_insert()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF NEW.status <> 'pending' THEN
    RAISE EXCEPTION 'New learning roadmaps must start in pending status.'
      USING ERRCODE = '23514';
  END IF;

  IF NEW.expected_milestones_count IS NOT NULL
     OR NEW.expected_tasks_count IS NOT NULL
     OR NEW.model_name IS NOT NULL
     OR NEW.error_code IS NOT NULL
     OR NEW.completed_at IS NOT NULL THEN
    RAISE EXCEPTION 'New learning roadmaps cannot pre-populate completion or failure metadata.'
      USING ERRCODE = '23514';
  END IF;

  -- If linked to a recommendation run, verify ownership and completed status.
  IF NEW.source_recommendation_run_id IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1
      FROM public.career_recommendation_runs r
      WHERE r.id = NEW.source_recommendation_run_id
        AND r.student_id = NEW.student_id
        AND r.status = 'completed'
    ) THEN
      RAISE EXCEPTION 'source_recommendation_run_id must reference a completed run owned by the same student.'
        USING ERRCODE = '23514';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_learning_roadmaps_before_insert ON public.learning_roadmaps;
CREATE TRIGGER trg_learning_roadmaps_before_insert
  BEFORE INSERT ON public.learning_roadmaps
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_learning_roadmap_insert();

CREATE OR REPLACE FUNCTION public.enforce_learning_roadmap_transitions()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_milestone_count INTEGER;
  v_task_count INTEGER;
BEGIN
  -- Allow FK ON DELETE SET NULL cascade solely when the referenced
  -- career_recommendation_runs row is being deleted inside a cascading trigger
  -- and every other column remains strictly unchanged (even on completed/failed rows).
  IF OLD.source_recommendation_run_id IS NOT NULL
     AND NEW.source_recommendation_run_id IS NULL
     AND pg_catalog.pg_trigger_depth() > 1
     AND NOT EXISTS (
       SELECT 1
       FROM public.career_recommendation_runs r
       WHERE r.id = OLD.source_recommendation_run_id
     )
     AND NEW.id = OLD.id
     AND NEW.student_id = OLD.student_id
     AND NEW.roadmap_number = OLD.roadmap_number
     AND NEW.target_role_id = OLD.target_role_id
     AND NEW.weekly_hours = OLD.weekly_hours
     AND NEW.duration_weeks = OLD.duration_weeks
     AND NEW.status = OLD.status
     AND NEW.expected_milestones_count IS NOT DISTINCT FROM OLD.expected_milestones_count
     AND NEW.expected_tasks_count IS NOT DISTINCT FROM OLD.expected_tasks_count
     AND NEW.evidence_snapshot = OLD.evidence_snapshot
     AND NEW.planning_version = OLD.planning_version
     AND NEW.model_name IS NOT DISTINCT FROM OLD.model_name
     AND NEW.disclaimer = OLD.disclaimer
     AND NEW.prompt_injection_flagged = OLD.prompt_injection_flagged
     AND NEW.error_code IS NOT DISTINCT FROM OLD.error_code
     AND NEW.created_at = OLD.created_at
     AND NEW.completed_at IS NOT DISTINCT FROM OLD.completed_at THEN
    RETURN NEW;
  END IF;

  IF NEW.id <> OLD.id
     OR NEW.student_id <> OLD.student_id
     OR NEW.roadmap_number <> OLD.roadmap_number
     OR NEW.target_role_id <> OLD.target_role_id
     OR NEW.source_recommendation_run_id IS DISTINCT FROM OLD.source_recommendation_run_id
     OR NEW.weekly_hours <> OLD.weekly_hours
     OR NEW.duration_weeks <> OLD.duration_weeks
     OR NEW.evidence_snapshot <> OLD.evidence_snapshot
     OR NEW.planning_version <> OLD.planning_version
     OR NEW.disclaimer <> OLD.disclaimer
     OR NEW.created_at <> OLD.created_at THEN
    RAISE EXCEPTION 'Immutable learning roadmap metadata cannot be modified.'
      USING ERRCODE = '23514';
  END IF;

  IF OLD.status IN ('completed', 'failed') THEN
    RAISE EXCEPTION 'Completed or failed learning roadmaps are immutable.'
      USING ERRCODE = '23514';
  END IF;

  IF OLD.status = 'pending' AND NEW.status = 'processing' THEN
    IF NEW.expected_milestones_count IS NULL OR NEW.expected_tasks_count IS NULL THEN
      RAISE EXCEPTION 'Expected milestone and task counts must be set when entering processing.'
        USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END IF;

  IF OLD.status = 'pending' AND NEW.status = 'failed' THEN
    IF NEW.error_code IS NULL OR NEW.completed_at IS NULL THEN
      RAISE EXCEPTION 'Failed roadmaps require error_code and completed_at.'
        USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END IF;

  IF OLD.status = 'processing' AND NEW.status = 'failed' THEN
    IF NEW.error_code IS NULL OR NEW.completed_at IS NULL THEN
      RAISE EXCEPTION 'Failed roadmaps require error_code and completed_at.'
        USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END IF;

  IF OLD.status = 'processing' AND NEW.status = 'completed' THEN
    IF NEW.expected_milestones_count IS NULL
       OR NEW.expected_tasks_count IS NULL
       OR NEW.model_name IS NULL
       OR NEW.completed_at IS NULL THEN
      RAISE EXCEPTION 'Completed roadmaps require expected counts, model_name, and completed_at.'
        USING ERRCODE = '23514';
    END IF;

    IF NEW.expected_milestones_count <> OLD.expected_milestones_count
       OR NEW.expected_tasks_count <> OLD.expected_tasks_count THEN
      RAISE EXCEPTION 'Expected milestone and task counts cannot change during completion.'
        USING ERRCODE = '23514';
    END IF;

    SELECT count(*)::int INTO v_milestone_count
    FROM public.roadmap_milestones
    WHERE roadmap_id = NEW.id;

    SELECT count(*)::int INTO v_task_count
    FROM public.roadmap_tasks
    WHERE roadmap_id = NEW.id;

    IF v_milestone_count <> NEW.expected_milestones_count THEN
      RAISE EXCEPTION 'Milestone count (%) does not match expected count (%).',
        v_milestone_count, NEW.expected_milestones_count
        USING ERRCODE = '23514';
    END IF;

    IF v_task_count <> NEW.expected_tasks_count THEN
      RAISE EXCEPTION 'Task count (%) does not match expected count (%).',
        v_task_count, NEW.expected_tasks_count
        USING ERRCODE = '23514';
    END IF;

    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'Invalid learning roadmap status transition from % to %.',
    OLD.status, NEW.status
    USING ERRCODE = '23514';
END;
$$;

DROP TRIGGER IF EXISTS trg_learning_roadmaps_before_update ON public.learning_roadmaps;
CREATE TRIGGER trg_learning_roadmaps_before_update
  BEFORE UPDATE ON public.learning_roadmaps
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_learning_roadmap_transitions();

CREATE OR REPLACE FUNCTION public.enforce_roadmap_milestone_insert()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_status TEXT;
  v_duration_weeks INTEGER;
BEGIN
  SELECT status, duration_weeks
  INTO v_status, v_duration_weeks
  FROM public.learning_roadmaps
  WHERE id = NEW.roadmap_id;

  IF v_status IS DISTINCT FROM 'processing' THEN
    RAISE EXCEPTION 'Milestones can only be inserted while the parent roadmap is processing.'
      USING ERRCODE = '23514';
  END IF;

  IF NEW.week_end > v_duration_weeks THEN
    RAISE EXCEPTION 'Milestone week_end (%) exceeds roadmap duration_weeks (%).',
      NEW.week_end, v_duration_weeks
      USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_roadmap_milestones_before_insert ON public.roadmap_milestones;
CREATE TRIGGER trg_roadmap_milestones_before_insert
  BEFORE INSERT ON public.roadmap_milestones
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_roadmap_milestone_insert();

CREATE OR REPLACE FUNCTION public.enforce_roadmap_task_insert()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_status TEXT;
  v_week_start INTEGER;
  v_week_end INTEGER;
BEGIN
  SELECT r.status, m.week_start, m.week_end
  INTO v_status, v_week_start, v_week_end
  FROM public.learning_roadmaps r
  JOIN public.roadmap_milestones m
    ON m.roadmap_id = r.id
   AND m.id = NEW.milestone_id
  WHERE r.id = NEW.roadmap_id;

  IF v_status IS DISTINCT FROM 'processing' THEN
    RAISE EXCEPTION 'Tasks can only be inserted while the parent roadmap is processing.'
      USING ERRCODE = '23514';
  END IF;

  IF NEW.week_number < v_week_start OR NEW.week_number > v_week_end THEN
    RAISE EXCEPTION 'Task week_number (%) must lie within milestone weeks %..%.',
      NEW.week_number, v_week_start, v_week_end
      USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_roadmap_tasks_before_insert ON public.roadmap_tasks;
CREATE TRIGGER trg_roadmap_tasks_before_insert
  BEFORE INSERT ON public.roadmap_tasks
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_roadmap_task_insert();

CREATE OR REPLACE FUNCTION public.prevent_roadmap_child_update()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
BEGIN
  RAISE EXCEPTION 'Immutable roadmap records cannot be modified.'
    USING ERRCODE = '42501';
END;
$$;

DROP TRIGGER IF EXISTS trg_roadmap_milestones_prevent_update ON public.roadmap_milestones;
CREATE TRIGGER trg_roadmap_milestones_prevent_update
  BEFORE UPDATE ON public.roadmap_milestones
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_roadmap_child_update();

DROP TRIGGER IF EXISTS trg_roadmap_tasks_prevent_update ON public.roadmap_tasks;
CREATE TRIGGER trg_roadmap_tasks_prevent_update
  BEFORE UPDATE ON public.roadmap_tasks
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_roadmap_child_update();

-- SECURITY DEFINER so the parent existence check sees across RLS during
-- ON DELETE CASCADE from public.students -> public.learning_roadmaps.
CREATE OR REPLACE FUNCTION public.prevent_roadmap_milestone_delete()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF pg_catalog.pg_trigger_depth() > 1
     AND NOT EXISTS (
       SELECT 1
       FROM public.learning_roadmaps r
       WHERE r.id = OLD.roadmap_id
     ) THEN
    RETURN OLD;
  END IF;

  RAISE EXCEPTION 'Direct deletion of roadmap milestone records is prohibited.'
    USING ERRCODE = '42501';
END;
$$;

DROP TRIGGER IF EXISTS trg_roadmap_milestones_prevent_delete ON public.roadmap_milestones;
CREATE TRIGGER trg_roadmap_milestones_prevent_delete
  BEFORE DELETE ON public.roadmap_milestones
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_roadmap_milestone_delete();

CREATE OR REPLACE FUNCTION public.prevent_roadmap_task_delete()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF pg_catalog.pg_trigger_depth() > 1
     AND (
       NOT EXISTS (
         SELECT 1
         FROM public.learning_roadmaps r
         WHERE r.id = OLD.roadmap_id
       )
       OR NOT EXISTS (
         SELECT 1
         FROM public.roadmap_milestones m
         WHERE m.id = OLD.milestone_id
       )
     ) THEN
    RETURN OLD;
  END IF;

  RAISE EXCEPTION 'Direct deletion of roadmap task records is prohibited.'
    USING ERRCODE = '42501';
END;
$$;

DROP TRIGGER IF EXISTS trg_roadmap_tasks_prevent_delete ON public.roadmap_tasks;
CREATE TRIGGER trg_roadmap_tasks_prevent_delete
  BEFORE DELETE ON public.roadmap_tasks
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_roadmap_task_delete();

CREATE OR REPLACE FUNCTION public.enforce_roadmap_task_progress_insert()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_now TIMESTAMPTZ := now();
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM public.learning_roadmaps r
    WHERE r.id = NEW.roadmap_id
      AND r.student_id = NEW.student_id
      AND r.status = 'completed'
  ) THEN
    RAISE EXCEPTION 'Progress can only be recorded for completed roadmaps owned by the student.'
      USING ERRCODE = '42501';
  END IF;

  IF NEW.status = 'pending' THEN
    NEW.started_at := NULL;
    NEW.completed_at := NULL;
  ELSIF NEW.status = 'in_progress' THEN
    NEW.started_at := v_now;
    NEW.completed_at := NULL;
  ELSIF NEW.status = 'completed' THEN
    NEW.started_at := v_now;
    NEW.completed_at := v_now;
  END IF;

  NEW.created_at := v_now;
  NEW.updated_at := v_now;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_roadmap_task_progress_before_insert ON public.roadmap_task_progress;
CREATE TRIGGER trg_roadmap_task_progress_before_insert
  BEFORE INSERT ON public.roadmap_task_progress
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_roadmap_task_progress_insert();

CREATE OR REPLACE FUNCTION public.enforce_roadmap_task_progress_update()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_now TIMESTAMPTZ := now();
BEGIN
  IF NEW.id <> OLD.id
     OR NEW.student_id <> OLD.student_id
     OR NEW.roadmap_id <> OLD.roadmap_id
     OR NEW.task_id <> OLD.task_id
     OR NEW.created_at <> OLD.created_at THEN
    RAISE EXCEPTION 'Progress record ownership and task identity cannot be modified.'
      USING ERRCODE = '42501';
  END IF;

  IF NEW.status = 'pending' THEN
    NEW.started_at := NULL;
    NEW.completed_at := NULL;
  ELSIF NEW.status = 'in_progress' THEN
    NEW.started_at := COALESCE(OLD.started_at, v_now);
    NEW.completed_at := NULL;
  ELSIF NEW.status = 'completed' THEN
    NEW.started_at := COALESCE(OLD.started_at, v_now);
    NEW.completed_at := CASE
      WHEN OLD.status = 'completed' AND OLD.completed_at IS NOT NULL THEN OLD.completed_at
      ELSE v_now
    END;
  END IF;

  IF NEW.status IS DISTINCT FROM OLD.status
     OR NEW.evidence_note IS DISTINCT FROM OLD.evidence_note THEN
    NEW.updated_at := v_now;
  ELSE
    NEW.updated_at := OLD.updated_at;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_roadmap_task_progress_before_update ON public.roadmap_task_progress;
CREATE TRIGGER trg_roadmap_task_progress_before_update
  BEFORE UPDATE ON public.roadmap_task_progress
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_roadmap_task_progress_update();

-- Lock down direct execution of all trigger functions
REVOKE ALL ON FUNCTION public.enforce_learning_roadmap_insert() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.enforce_learning_roadmap_transitions() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.enforce_roadmap_milestone_insert() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.enforce_roadmap_task_insert() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.prevent_roadmap_child_update() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.prevent_roadmap_milestone_delete() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.prevent_roadmap_task_delete() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.enforce_roadmap_task_progress_insert() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.enforce_roadmap_task_progress_update() FROM PUBLIC, anon, authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 6. Row Level Security & Least-Privilege Grants
-- -----------------------------------------------------------------------------

ALTER TABLE public.learning_roadmaps ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.roadmap_milestones ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.roadmap_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.roadmap_task_progress ENABLE ROW LEVEL SECURITY;

-- Policies: public.learning_roadmaps
DROP POLICY IF EXISTS learning_roadmaps_select_own ON public.learning_roadmaps;
CREATE POLICY learning_roadmaps_select_own
  ON public.learning_roadmaps
  FOR SELECT
  TO authenticated
  USING (student_id = auth.uid());

-- Policies: public.roadmap_milestones (completed-only SELECT)
DROP POLICY IF EXISTS roadmap_milestones_select_own_completed ON public.roadmap_milestones;
CREATE POLICY roadmap_milestones_select_own_completed
  ON public.roadmap_milestones
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.learning_roadmaps r
      WHERE r.id = roadmap_milestones.roadmap_id
        AND r.student_id = auth.uid()
        AND r.status = 'completed'
    )
  );

-- Policies: public.roadmap_tasks (completed-only SELECT)
DROP POLICY IF EXISTS roadmap_tasks_select_own_completed ON public.roadmap_tasks;
CREATE POLICY roadmap_tasks_select_own_completed
  ON public.roadmap_tasks
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.learning_roadmaps r
      WHERE r.id = roadmap_tasks.roadmap_id
        AND r.student_id = auth.uid()
        AND r.status = 'completed'
    )
  );

-- Policies: public.roadmap_task_progress (mutable own progress on completed roadmaps)
DROP POLICY IF EXISTS roadmap_task_progress_select_own ON public.roadmap_task_progress;
CREATE POLICY roadmap_task_progress_select_own
  ON public.roadmap_task_progress
  FOR SELECT
  TO authenticated
  USING (student_id = auth.uid());

DROP POLICY IF EXISTS roadmap_task_progress_insert_own ON public.roadmap_task_progress;
CREATE POLICY roadmap_task_progress_insert_own
  ON public.roadmap_task_progress
  FOR INSERT
  TO authenticated
  WITH CHECK (
    student_id = auth.uid()
    AND EXISTS (
      SELECT 1
      FROM public.learning_roadmaps r
      WHERE r.id = roadmap_task_progress.roadmap_id
        AND r.student_id = auth.uid()
        AND r.status = 'completed'
    )
  );

DROP POLICY IF EXISTS roadmap_task_progress_update_own ON public.roadmap_task_progress;
CREATE POLICY roadmap_task_progress_update_own
  ON public.roadmap_task_progress
  FOR UPDATE
  TO authenticated
  USING (
    student_id = auth.uid()
    AND EXISTS (
      SELECT 1
      FROM public.learning_roadmaps r
      WHERE r.id = roadmap_task_progress.roadmap_id
        AND r.student_id = auth.uid()
        AND r.status = 'completed'
    )
  )
  WITH CHECK (
    student_id = auth.uid()
    AND EXISTS (
      SELECT 1
      FROM public.learning_roadmaps r
      WHERE r.id = roadmap_task_progress.roadmap_id
        AND r.student_id = auth.uid()
        AND r.status = 'completed'
    )
  );

-- Baseline deny-all revokes
REVOKE ALL ON TABLE public.learning_roadmaps FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public.roadmap_milestones FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public.roadmap_tasks FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public.roadmap_task_progress FROM PUBLIC, anon, authenticated, service_role;

-- Authenticated student grants (no DELETE anywhere, no mutations on immutable tables)
GRANT SELECT ON TABLE public.learning_roadmaps TO authenticated;
GRANT SELECT ON TABLE public.roadmap_milestones TO authenticated;
GRANT SELECT ON TABLE public.roadmap_tasks TO authenticated;
GRANT SELECT ON TABLE public.roadmap_task_progress TO authenticated;
GRANT INSERT (student_id, roadmap_id, task_id, status, evidence_note)
  ON TABLE public.roadmap_task_progress TO authenticated;
GRANT UPDATE (status, evidence_note)
  ON TABLE public.roadmap_task_progress TO authenticated;

-- Backend service_role grants (no DELETE; explicit ownership checks enforced in API/service)
GRANT SELECT, INSERT, UPDATE ON TABLE public.learning_roadmaps TO service_role;
GRANT SELECT, INSERT ON TABLE public.roadmap_milestones TO service_role;
GRANT SELECT, INSERT ON TABLE public.roadmap_tasks TO service_role;
GRANT SELECT, INSERT, UPDATE ON TABLE public.roadmap_task_progress TO service_role;

NOTIFY pgrst, 'reload schema';

COMMIT;
