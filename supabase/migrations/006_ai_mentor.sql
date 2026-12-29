-- =============================================================================
-- VidyaGuide AI — Phase B Step 7 (Draft): Interactive AI Mentor & RLS
-- Target: Supabase PostgreSQL 17+
-- Wrapped in BEGIN ... COMMIT so any failure rolls back cleanly with zero
-- partial DDL or premature schema-cache notifications.
-- Non-destructive & idempotent: does NOT modify 001_initial_schema.sql,
-- 002_resume_intelligence.sql, 003_skill_assessments.sql,
-- 004_career_recommendations.sql, or 005_learning_roadmap.sql.
--
-- DRAFT ONLY — DO NOT EXECUTE AGAINST LIVE SUPABASE WITHOUT EXPLICIT APPROVAL.
-- =============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- 1. public.mentor_sessions
-- Stores student-owned AI Mentor conversations, optional completed-only links
-- to a career role, learning roadmap, or career recommendation run, and a
-- lightweight per-session concurrency lock (is_responding / responding_started_at).
-- Retention & deletion: students may archive or permanently delete their own
-- sessions (cascading cleanly to mentor_messages).
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.mentor_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id UUID NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
  title TEXT NOT NULL CHECK (char_length(trim(title)) BETWEEN 2 AND 120),
  focus_topic TEXT NOT NULL DEFAULT 'general' CHECK (
    focus_topic IN (
      'general',
      'career_goal',
      'technical_concept',
      'programming_doubt',
      'interview_prep',
      'project_guidance',
      'roadmap_guidance'
    )
  ),
  target_role_id TEXT NULL REFERENCES public.career_roles(id) ON DELETE SET NULL,
  linked_roadmap_id UUID NULL REFERENCES public.learning_roadmaps(id) ON DELETE SET NULL,
  linked_recommendation_run_id UUID NULL REFERENCES public.career_recommendation_runs(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
  is_responding BOOLEAN NOT NULL DEFAULT false,
  responding_started_at TIMESTAMPTZ NULL,
  message_count INTEGER NOT NULL DEFAULT 0 CHECK (message_count BETWEEN 0 AND 200),
  context_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (
    jsonb_typeof(context_snapshot) = 'object'
    AND pg_column_size(context_snapshot) <= 65536
  ),
  prompt_injection_flagged BOOLEAN NOT NULL DEFAULT false,
  last_message_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_mentor_sessions_id_student UNIQUE (id, student_id),
  CONSTRAINT chk_mentor_sessions_responding_state CHECK (
    (is_responding = false AND responding_started_at IS NULL)
    OR (is_responding = true AND responding_started_at IS NOT NULL)
  )
);

CREATE INDEX IF NOT EXISTS idx_mentor_sessions_student_recent
  ON public.mentor_sessions(student_id, last_message_at DESC NULLS LAST, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_mentor_sessions_student_status
  ON public.mentor_sessions(student_id, status);

CREATE INDEX IF NOT EXISTS idx_mentor_sessions_linked_roadmap
  ON public.mentor_sessions(linked_roadmap_id)
  WHERE linked_roadmap_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_mentor_sessions_linked_rec
  ON public.mentor_sessions(linked_recommendation_run_id)
  WHERE linked_recommendation_run_id IS NOT NULL;

-- -----------------------------------------------------------------------------
-- 2. public.mentor_messages
-- Strictly append-only conversation turns owned by the same student as the
-- parent session (enforced by composite FK (session_id, student_id)).
-- Stores structured evidence_facts, suggestions, referenced_tasks, and
-- follow_up_prompts separately to distinguish verified evidence from guidance.
-- Direct client INSERT/UPDATE/DELETE are denied; writes occur exclusively via
-- the authenticated backend using service_role after ownership checks.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.mentor_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id UUID NOT NULL,
  student_id UUID NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
  sequence_number INTEGER NOT NULL CHECK (sequence_number BETWEEN 1 AND 200),
  role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
  content TEXT NOT NULL CHECK (
    char_length(trim(content)) >= 1
    AND char_length(content) <= 8000
  ),
  status TEXT NOT NULL DEFAULT 'completed' CHECK (status IN ('completed', 'failed')),
  evidence_facts JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (
    jsonb_typeof(evidence_facts) = 'array'
    AND jsonb_array_length(evidence_facts) <= 8
  ),
  suggestions JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (
    jsonb_typeof(suggestions) = 'array'
    AND jsonb_array_length(suggestions) <= 6
  ),
  referenced_tasks JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (
    jsonb_typeof(referenced_tasks) = 'array'
    AND jsonb_array_length(referenced_tasks) <= 6
  ),
  follow_up_prompts JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (
    jsonb_typeof(follow_up_prompts) = 'array'
    AND jsonb_array_length(follow_up_prompts) <= 4
  ),
  model_name TEXT NULL CHECK (
    model_name IS NULL OR char_length(trim(model_name)) BETWEEN 1 AND 100
  ),
  disclaimer TEXT NULL CHECK (
    disclaimer IS NULL OR char_length(trim(disclaimer)) BETWEEN 20 AND 500
  ),
  prompt_injection_flagged BOOLEAN NOT NULL DEFAULT false,
  error_code TEXT NULL CHECK (
    error_code IS NULL OR char_length(trim(error_code)) BETWEEN 1 AND 80
  ),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT fk_mentor_messages_session_same_student
    FOREIGN KEY (session_id, student_id)
    REFERENCES public.mentor_sessions(id, student_id)
    ON DELETE CASCADE,
  CONSTRAINT uq_mentor_messages_session_sequence UNIQUE (session_id, sequence_number),
  CONSTRAINT chk_mentor_messages_state_integrity CHECK (
    (
      role = 'user'
      AND status = 'completed'
      AND model_name IS NULL
      AND error_code IS NULL
      AND jsonb_array_length(evidence_facts) = 0
      AND jsonb_array_length(suggestions) = 0
      AND jsonb_array_length(referenced_tasks) = 0
      AND jsonb_array_length(follow_up_prompts) = 0
    )
    OR (
      role = 'assistant'
      AND status = 'completed'
      AND model_name IS NOT NULL
      AND disclaimer IS NOT NULL
      AND error_code IS NULL
    )
    OR (
      role = 'assistant'
      AND status = 'failed'
      AND model_name IS NULL
      AND error_code IS NOT NULL
      AND jsonb_array_length(evidence_facts) = 0
      AND jsonb_array_length(suggestions) = 0
      AND jsonb_array_length(referenced_tasks) = 0
      AND jsonb_array_length(follow_up_prompts) = 0
    )
  )
);

CREATE INDEX IF NOT EXISTS idx_mentor_messages_session_seq
  ON public.mentor_messages(session_id, sequence_number ASC);

CREATE INDEX IF NOT EXISTS idx_mentor_messages_student_created
  ON public.mentor_messages(student_id, created_at DESC);

-- -----------------------------------------------------------------------------
-- 3. Triggers for ownership integrity, immutability, and cascade-safe deletion
-- -----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.enforce_mentor_session_insert()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF NEW.message_count <> 0
     OR NEW.is_responding <> false
     OR NEW.responding_started_at IS NOT NULL
     OR NEW.last_message_at IS NOT NULL THEN
    RAISE EXCEPTION 'New mentor sessions must start empty and idle.'
      USING ERRCODE = '23514';
  END IF;

  -- Verify optional linked roadmap belongs to this student and is completed
  IF NEW.linked_roadmap_id IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1
      FROM public.learning_roadmaps r
      WHERE r.id = NEW.linked_roadmap_id
        AND r.student_id = NEW.student_id
        AND r.status = 'completed'
    ) THEN
      RAISE EXCEPTION 'linked_roadmap_id must reference a completed roadmap owned by the same student.'
        USING ERRCODE = '23514';
    END IF;
  END IF;

  -- Verify optional linked recommendation run belongs to this student and is completed
  IF NEW.linked_recommendation_run_id IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1
      FROM public.career_recommendation_runs c
      WHERE c.id = NEW.linked_recommendation_run_id
        AND c.student_id = NEW.student_id
        AND c.status = 'completed'
    ) THEN
      RAISE EXCEPTION 'linked_recommendation_run_id must reference a completed recommendation run owned by the same student.'
        USING ERRCODE = '23514';
    END IF;
  END IF;

  NEW.created_at := now();
  NEW.updated_at := NEW.created_at;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_mentor_sessions_before_insert ON public.mentor_sessions;
CREATE TRIGGER trg_mentor_sessions_before_insert
  BEFORE INSERT ON public.mentor_sessions
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_mentor_session_insert();

CREATE OR REPLACE FUNCTION public.enforce_mentor_session_update()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  -- Allow FK ON DELETE SET NULL cascades strictly when a referenced parent row
  -- is deleted inside a cascading trigger and all unrelated columns are unchanged.
  IF pg_catalog.pg_trigger_depth() > 1
     AND NEW.id = OLD.id
     AND NEW.student_id = OLD.student_id
     AND NEW.title = OLD.title
     AND NEW.focus_topic = OLD.focus_topic
     AND NEW.status = OLD.status
     AND NEW.is_responding = OLD.is_responding
     AND NEW.responding_started_at IS NOT DISTINCT FROM OLD.responding_started_at
     AND NEW.message_count = OLD.message_count
     AND NEW.context_snapshot = OLD.context_snapshot
     AND NEW.prompt_injection_flagged = OLD.prompt_injection_flagged
     AND NEW.last_message_at IS NOT DISTINCT FROM OLD.last_message_at
     AND NEW.created_at = OLD.created_at
     AND (
       (OLD.target_role_id IS NOT NULL AND NEW.target_role_id IS NULL AND NOT EXISTS (
         SELECT 1 FROM public.career_roles cr WHERE cr.id = OLD.target_role_id
       ))
       OR (OLD.linked_roadmap_id IS NOT NULL AND NEW.linked_roadmap_id IS NULL AND NOT EXISTS (
         SELECT 1 FROM public.learning_roadmaps lr WHERE lr.id = OLD.linked_roadmap_id
       ))
       OR (OLD.linked_recommendation_run_id IS NOT NULL AND NEW.linked_recommendation_run_id IS NULL AND NOT EXISTS (
         SELECT 1 FROM public.career_recommendation_runs rec WHERE rec.id = OLD.linked_recommendation_run_id
       ))
     ) THEN
    NEW.updated_at := now();
    RETURN NEW;
  END IF;

  IF NEW.id <> OLD.id
     OR NEW.student_id <> OLD.student_id
     OR NEW.target_role_id IS DISTINCT FROM OLD.target_role_id
     OR NEW.linked_roadmap_id IS DISTINCT FROM OLD.linked_roadmap_id
     OR NEW.linked_recommendation_run_id IS DISTINCT FROM OLD.linked_recommendation_run_id
     OR NEW.context_snapshot <> OLD.context_snapshot
     OR NEW.created_at <> OLD.created_at THEN
    RAISE EXCEPTION 'Immutable mentor session ownership or provenance fields cannot be modified.'
      USING ERRCODE = '23514';
  END IF;

  IF NEW.message_count < OLD.message_count THEN
    RAISE EXCEPTION 'Mentor session message_count cannot decrease.'
      USING ERRCODE = '23514';
  END IF;

  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_mentor_sessions_before_update ON public.mentor_sessions;
CREATE TRIGGER trg_mentor_sessions_before_update
  BEFORE UPDATE ON public.mentor_sessions
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_mentor_session_update();

CREATE OR REPLACE FUNCTION public.prevent_mentor_message_update()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
BEGIN
  RAISE EXCEPTION 'Mentor conversation messages are append-only and cannot be modified.'
    USING ERRCODE = '42501';
END;
$$;

DROP TRIGGER IF EXISTS trg_mentor_messages_prevent_update ON public.mentor_messages;
CREATE TRIGGER trg_mentor_messages_prevent_update
  BEFORE UPDATE ON public.mentor_messages
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_mentor_message_update();

-- SECURITY DEFINER so parent existence checks ignore RLS during ON DELETE CASCADE
-- from public.mentor_sessions or public.students.
CREATE OR REPLACE FUNCTION public.prevent_mentor_message_direct_delete()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF pg_catalog.pg_trigger_depth() > 1
     AND NOT EXISTS (
       SELECT 1
       FROM public.mentor_sessions s
       WHERE s.id = OLD.session_id
     ) THEN
    RETURN OLD;
  END IF;

  RAISE EXCEPTION 'Individual mentor messages cannot be deleted directly; delete the owning session instead.'
    USING ERRCODE = '42501';
END;
$$;

DROP TRIGGER IF EXISTS trg_mentor_messages_prevent_delete ON public.mentor_messages;
CREATE TRIGGER trg_mentor_messages_prevent_delete
  BEFORE DELETE ON public.mentor_messages
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_mentor_message_direct_delete();

-- Guard mentor_messages inserts so rows can only be appended to an active,
-- locked parent session under the 200-message cap (defense-in-depth alongside
-- backend ownership and lock checks).
CREATE OR REPLACE FUNCTION public.enforce_mentor_message_insert()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_status TEXT;
  v_is_responding BOOLEAN;
BEGIN
  SELECT s.status, s.is_responding
    INTO v_status, v_is_responding
  FROM public.mentor_sessions s
  WHERE s.id = NEW.session_id
    AND s.student_id = NEW.student_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Owning mentor session not found for student.'
      USING ERRCODE = '23503';
  END IF;

  IF v_status <> 'active' THEN
    RAISE EXCEPTION 'Cannot append messages to an archived mentor session.'
      USING ERRCODE = '23514';
  END IF;

  IF v_is_responding <> true THEN
    RAISE EXCEPTION 'Cannot append messages without holding the session turn lock.'
      USING ERRCODE = '23514';
  END IF;

  NEW.created_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_mentor_messages_before_insert ON public.mentor_messages;
CREATE TRIGGER trg_mentor_messages_before_insert
  BEFORE INSERT ON public.mentor_messages
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_mentor_message_insert();

-- Lock down direct execution of all trigger functions
REVOKE ALL ON FUNCTION public.enforce_mentor_session_insert() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.enforce_mentor_session_update() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.enforce_mentor_message_insert() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.prevent_mentor_message_update() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.prevent_mentor_message_direct_delete() FROM PUBLIC, anon, authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 4. Row Level Security & Least-Privilege Grants
-- -----------------------------------------------------------------------------

ALTER TABLE public.mentor_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mentor_messages ENABLE ROW LEVEL SECURITY;

-- Policies: public.mentor_sessions
DROP POLICY IF EXISTS mentor_sessions_select_own ON public.mentor_sessions;
CREATE POLICY mentor_sessions_select_own
  ON public.mentor_sessions
  FOR SELECT
  TO authenticated
  USING (student_id = auth.uid());

DROP POLICY IF EXISTS mentor_sessions_insert_own ON public.mentor_sessions;
CREATE POLICY mentor_sessions_insert_own
  ON public.mentor_sessions
  FOR INSERT
  TO authenticated
  WITH CHECK (student_id = auth.uid());

DROP POLICY IF EXISTS mentor_sessions_update_own ON public.mentor_sessions;
CREATE POLICY mentor_sessions_update_own
  ON public.mentor_sessions
  FOR UPDATE
  TO authenticated
  USING (student_id = auth.uid())
  WITH CHECK (student_id = auth.uid());

DROP POLICY IF EXISTS mentor_sessions_delete_own ON public.mentor_sessions;
CREATE POLICY mentor_sessions_delete_own
  ON public.mentor_sessions
  FOR DELETE
  TO authenticated
  USING (student_id = auth.uid());

-- Policies: public.mentor_messages (strictly read-only for authenticated users)
DROP POLICY IF EXISTS mentor_messages_select_own ON public.mentor_messages;
CREATE POLICY mentor_messages_select_own
  ON public.mentor_messages
  FOR SELECT
  TO authenticated
  USING (student_id = auth.uid());

-- Baseline deny-all revokes
REVOKE ALL ON TABLE public.mentor_sessions FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public.mentor_messages FROM PUBLIC, anon, authenticated, service_role;

-- Authenticated student grants (session CRUD under RLS; read-only messages)
GRANT SELECT ON TABLE public.mentor_sessions TO authenticated;
GRANT INSERT (
  student_id,
  title,
  focus_topic,
  target_role_id,
  linked_roadmap_id,
  linked_recommendation_run_id,
  context_snapshot
) ON TABLE public.mentor_sessions TO authenticated;
GRANT UPDATE (title, focus_topic, status) ON TABLE public.mentor_sessions TO authenticated;
GRANT DELETE ON TABLE public.mentor_sessions TO authenticated;

GRANT SELECT ON TABLE public.mentor_messages TO authenticated;

-- Backend service_role grants (no DELETE anywhere; explicit ownership checks in service)
GRANT SELECT, INSERT, UPDATE ON TABLE public.mentor_sessions TO service_role;
GRANT SELECT, INSERT ON TABLE public.mentor_messages TO service_role;

NOTIFY pgrst, 'reload schema';

COMMIT;
