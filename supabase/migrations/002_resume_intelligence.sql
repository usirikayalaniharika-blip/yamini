-- =============================================================================
-- VidyaGuide AI — Phase A (Final): Resume Intelligence Schema, RLS & Storage
-- Target: Supabase PostgreSQL 17+
-- Wrapped in BEGIN ... COMMIT so any safety guard exception rolls back all
-- changes cleanly with zero partial DDL or schema-cache notifications.
-- Non-destructive & idempotent: preserves public.students, auth triggers,
-- existing RLS policies, unrelated storage policies, and existing records.
-- =============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- 1. public.resumes
-- Multiple resumes per student; at most ONE default (is_active = true).
-- Defaults to false to avoid 23505 collisions on creating additional resumes.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.resumes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id UUID NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
  title TEXT NOT NULL CHECK (char_length(trim(title)) >= 2 AND char_length(title) <= 120),
  is_active BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_resumes_student_id
  ON public.resumes(student_id);

CREATE INDEX IF NOT EXISTS idx_resumes_student_updated
  ON public.resumes(student_id, updated_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS uq_resumes_one_active_per_student
  ON public.resumes(student_id)
  WHERE is_active = true;

CREATE OR REPLACE FUNCTION public.handle_resumes_before_update()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
BEGIN
  IF NEW.id <> OLD.id THEN
    RAISE EXCEPTION 'Modifying resume id is not permitted.'
      USING ERRCODE = '42501';
  END IF;
  IF NEW.student_id <> OLD.student_id THEN
    RAISE EXCEPTION 'Changing resume ownership is not permitted.'
      USING ERRCODE = '42501';
  END IF;
  IF NEW.created_at <> OLD.created_at THEN
    RAISE EXCEPTION 'Modifying created_at is not permitted.'
      USING ERRCODE = '42501';
  END IF;
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_resumes_before_update ON public.resumes;
CREATE TRIGGER trg_resumes_before_update
  BEFORE UPDATE ON public.resumes
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_resumes_before_update();

-- Concurrency-safe, RLS-enforced default resume switcher.
-- Locks the caller's public.students row FOR UPDATE to serialize concurrent
-- switches for the same student inside the calling transaction.
-- Compatible with column-level GRANT UPDATE (title, is_active) on public.resumes:
--   - SELECT ... FOR UPDATE requires SELECT plus UPDATE on at least one column.
--   - Both UPDATE statements mutate only is_active (updated_at is set by trigger).
--   - RETURNING * requires SELECT on all columns (granted at table level).
CREATE OR REPLACE FUNCTION public.set_active_resume(p_resume_id UUID)
RETURNS public.resumes
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_updated public.resumes;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.'
      USING ERRCODE = '42501';
  END IF;

  -- Serialize concurrent default-resume switches for this student
  PERFORM 1
  FROM public.students s
  WHERE s.id = v_uid
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Student profile not found or access denied.'
      USING ERRCODE = '42501';
  END IF;

  -- Verify target belongs to locked student BEFORE clearing existing default
  PERFORM 1
  FROM public.resumes r
  WHERE r.id = p_resume_id
    AND r.student_id = v_uid
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Target resume not found or access denied.'
      USING ERRCODE = '42501';
  END IF;

  -- Deactivate previous default first to satisfy uq_resumes_one_active_per_student
  UPDATE public.resumes
  SET is_active = false
  WHERE student_id = v_uid
    AND is_active = true
    AND id <> p_resume_id;

  -- Activate target default
  UPDATE public.resumes
  SET is_active = true
  WHERE id = p_resume_id
    AND student_id = v_uid
  RETURNING * INTO v_updated;

  RETURN v_updated;
END;
$$;

-- -----------------------------------------------------------------------------
-- 2. public.resume_versions
-- Append-only uploaded file versions (PDF/DOCX, <= 10 MiB).
-- Path rule matches Storage INSERT policy identically:
--   <student_uuid>/<resume_uuid>/<generated_filename>.(pdf|docx)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.resume_versions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  resume_id UUID NOT NULL REFERENCES public.resumes(id) ON DELETE CASCADE,
  version_number INTEGER NOT NULL CHECK (version_number >= 1),
  storage_path TEXT NOT NULL CHECK (
    char_length(storage_path) <= 512
    AND storage_path NOT LIKE '%..%'
    AND storage_path ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[A-Za-z0-9][A-Za-z0-9._-]{0,120}\.(pdf|docx)\Z'
  ),
  original_filename TEXT NOT NULL CHECK (
    char_length(trim(original_filename)) >= 1
    AND char_length(original_filename) <= 255
    AND original_filename !~ '[\\/]'
  ),
  file_type TEXT NOT NULL CHECK (
    file_type IN (
      'application/pdf',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    )
  ),
  file_size BIGINT NOT NULL CHECK (file_size > 0 AND file_size <= 10485760),
  file_hash TEXT NOT NULL CHECK (file_hash ~ '^[0-9a-f]{64}\Z'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_resume_versions_resume_number UNIQUE (resume_id, version_number),
  CONSTRAINT uq_resume_versions_storage_path UNIQUE (storage_path),
  CONSTRAINT chk_resume_versions_mime_ext_match CHECK (
    (file_type = 'application/pdf' AND storage_path ~ '\.pdf\Z')
    OR (
      file_type = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
      AND storage_path ~ '\.docx\Z'
    )
  )
);

CREATE INDEX IF NOT EXISTS idx_resume_versions_resume_created
  ON public.resume_versions(resume_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_resume_versions_resume_hash
  ON public.resume_versions(resume_id, file_hash);

-- -----------------------------------------------------------------------------
-- 3. public.resume_analyses
-- Authenticated users may SELECT own records and INSERT strictly pending rows.
-- Status/score updates occur exclusively via protected backend routes using
-- SUPABASE_SERVICE_ROLE_KEY after independent ownership verification.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.resume_analyses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  resume_version_id UUID NOT NULL REFERENCES public.resume_versions(id) ON DELETE CASCADE,
  analysis_number INTEGER NOT NULL CHECK (analysis_number >= 1),
  career_role TEXT NOT NULL CHECK (char_length(trim(career_role)) >= 2 AND char_length(career_role) <= 160),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'processing', 'completed', 'failed')),
  quality_score INTEGER CHECK (quality_score IS NULL OR (quality_score BETWEEN 0 AND 100)),
  alignment_score INTEGER CHECK (alignment_score IS NULL OR (alignment_score BETWEEN 0 AND 100)),
  extracted_data JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(extracted_data) = 'object'),
  suggestions JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(suggestions) = 'array'),
  error_code TEXT CHECK (error_code IS NULL OR (char_length(trim(error_code)) >= 1 AND char_length(error_code) <= 80)),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at TIMESTAMPTZ,
  CONSTRAINT uq_resume_analyses_version_number UNIQUE (resume_version_id, analysis_number),
  CONSTRAINT chk_resume_analyses_state_integrity CHECK (
    (
      status IN ('pending', 'processing')
      AND quality_score IS NULL
      AND alignment_score IS NULL
      AND error_code IS NULL
      AND completed_at IS NULL
    )
    OR (
      status = 'completed'
      AND quality_score IS NOT NULL AND quality_score BETWEEN 0 AND 100
      AND alignment_score IS NOT NULL AND alignment_score BETWEEN 0 AND 100
      AND error_code IS NULL
      AND completed_at IS NOT NULL
      AND completed_at >= created_at
    )
    OR (
      status = 'failed'
      AND quality_score IS NULL
      AND alignment_score IS NULL
      AND error_code IS NOT NULL
      AND completed_at IS NOT NULL
      AND completed_at >= created_at
    )
  )
);

CREATE INDEX IF NOT EXISTS idx_resume_analyses_version_created
  ON public.resume_analyses(resume_version_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_resume_analyses_version_status
  ON public.resume_analyses(resume_version_id, status);

CREATE OR REPLACE FUNCTION public.enforce_resume_analysis_transitions()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
BEGIN
  IF OLD.status IN ('completed', 'failed') THEN
    RAISE EXCEPTION 'Completed or failed resume analyses are immutable.'
      USING ERRCODE = '42501';
  END IF;

  IF NEW.id <> OLD.id
     OR NEW.resume_version_id <> OLD.resume_version_id
     OR NEW.analysis_number <> OLD.analysis_number
     OR NEW.career_role <> OLD.career_role
     OR NEW.created_at <> OLD.created_at THEN
    RAISE EXCEPTION 'Analysis identity fields cannot be modified.'
      USING ERRCODE = '42501';
  END IF;

  IF OLD.status = 'pending' AND NEW.status NOT IN ('processing', 'failed') THEN
    RAISE EXCEPTION 'Invalid analysis status transition from pending to %.', NEW.status
      USING ERRCODE = '22023';
  END IF;

  IF OLD.status = 'processing' AND NEW.status NOT IN ('completed', 'failed') THEN
    RAISE EXCEPTION 'Invalid analysis status transition from processing to %.', NEW.status
      USING ERRCODE = '22023';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_resume_analyses_transitions ON public.resume_analyses;
CREATE TRIGGER trg_resume_analyses_transitions
  BEFORE UPDATE ON public.resume_analyses
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_resume_analysis_transitions();

-- -----------------------------------------------------------------------------
-- 4. Explicit Privileges (PUBLIC, anon, authenticated, service_role)
-- Preserves existing public.students permissions and policies untouched.
-- Column-level INSERT/UPDATE grants prevent authenticated clients from
-- supplying forged audit/identity/score columns.
-- -----------------------------------------------------------------------------
ALTER TABLE public.resumes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.resume_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.resume_analyses ENABLE ROW LEVEL SECURITY;

-- Revoke all table-level and column-level defaults from PUBLIC, anon, authenticated
REVOKE ALL ON TABLE public.resumes FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.resume_versions FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.resume_analyses FROM PUBLIC, anon, authenticated;

-- Lock down function EXECUTE privileges explicitly
REVOKE ALL ON FUNCTION public.handle_resumes_before_update() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.enforce_resume_analysis_transitions() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.set_active_resume(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_active_resume(UUID) TO authenticated;

-- Column-scoped least-privilege grants for authenticated users
-- (NO DELETE on any table; NO UPDATE on resume_versions or resume_analyses)
GRANT SELECT ON TABLE public.resumes TO authenticated;
GRANT INSERT (student_id, title, is_active) ON TABLE public.resumes TO authenticated;
GRANT UPDATE (title, is_active) ON TABLE public.resumes TO authenticated;

GRANT SELECT ON TABLE public.resume_versions TO authenticated;
GRANT INSERT (
  resume_id,
  version_number,
  storage_path,
  original_filename,
  file_type,
  file_size,
  file_hash
) ON TABLE public.resume_versions TO authenticated;

GRANT SELECT ON TABLE public.resume_analyses TO authenticated;
GRANT INSERT (resume_version_id, analysis_number, career_role)
  ON TABLE public.resume_analyses TO authenticated;

-- Explicit server-only grants for future protected backend routes
-- (Backend MUST verify student ownership before every privileged operation.)
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.resumes TO service_role;
GRANT SELECT, INSERT ON TABLE public.resume_versions TO service_role;
GRANT SELECT, INSERT, UPDATE ON TABLE public.resume_analyses TO service_role;

-- -----------------------------------------------------------------------------
-- 5. Row Level Security Policies
-- -----------------------------------------------------------------------------

-- public.resumes
DROP POLICY IF EXISTS "Students can view own resumes" ON public.resumes;
DROP POLICY IF EXISTS "Students can insert own resumes" ON public.resumes;
DROP POLICY IF EXISTS "Students can update own resumes" ON public.resumes;

CREATE POLICY "Students can view own resumes"
  ON public.resumes
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.students s
      WHERE s.id = resumes.student_id AND s.id = auth.uid()
    )
  );

CREATE POLICY "Students can insert own resumes"
  ON public.resumes
  FOR INSERT
  TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.students s
      WHERE s.id = resumes.student_id AND s.id = auth.uid()
    )
  );

CREATE POLICY "Students can update own resumes"
  ON public.resumes
  FOR UPDATE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.students s
      WHERE s.id = resumes.student_id AND s.id = auth.uid()
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.students s
      WHERE s.id = resumes.student_id AND s.id = auth.uid()
    )
  );

-- public.resume_versions (append-only)
DROP POLICY IF EXISTS "Students can view own resume versions" ON public.resume_versions;
DROP POLICY IF EXISTS "Students can insert own resume versions" ON public.resume_versions;

CREATE POLICY "Students can view own resume versions"
  ON public.resume_versions
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.resumes r
      JOIN public.students s ON s.id = r.student_id
      WHERE r.id = resume_versions.resume_id
        AND s.id = auth.uid()
    )
  );

CREATE POLICY "Students can insert own resume versions"
  ON public.resume_versions
  FOR INSERT
  TO authenticated
  WITH CHECK (
    split_part(storage_path, '/', 1) = auth.uid()::text
    AND split_part(storage_path, '/', 2) = resume_id::text
    AND EXISTS (
      SELECT 1
      FROM public.resumes r
      JOIN public.students s ON s.id = r.student_id
      WHERE r.id = resume_versions.resume_id
        AND s.id = auth.uid()
    )
  );

-- public.resume_analyses (SELECT own + INSERT clean pending ONLY; NO UPDATE/DELETE)
DROP POLICY IF EXISTS "Students can view own resume analyses" ON public.resume_analyses;
DROP POLICY IF EXISTS "Students can insert own pending resume analyses" ON public.resume_analyses;

CREATE POLICY "Students can view own resume analyses"
  ON public.resume_analyses
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.resume_versions rv
      JOIN public.resumes r ON r.id = rv.resume_id
      JOIN public.students s ON s.id = r.student_id
      WHERE rv.id = resume_analyses.resume_version_id
        AND s.id = auth.uid()
    )
  );

CREATE POLICY "Students can insert own pending resume analyses"
  ON public.resume_analyses
  FOR INSERT
  TO authenticated
  WITH CHECK (
    status = 'pending'
    AND quality_score IS NULL
    AND alignment_score IS NULL
    AND error_code IS NULL
    AND completed_at IS NULL
    AND extracted_data = '{}'::jsonb
    AND suggestions = '[]'::jsonb
    AND EXISTS (
      SELECT 1
      FROM public.resume_versions rv
      JOIN public.resumes r ON r.id = rv.resume_id
      JOIN public.students s ON s.id = r.student_id
      WHERE rv.id = resume_analyses.resume_version_id
        AND s.id = auth.uid()
    )
  );

-- -----------------------------------------------------------------------------
-- 6. Non-Destructive Private Storage Bucket Check & Creation (resumes)
-- Never alters an existing bucket. On concurrent INSERT conflict, re-selects
-- the bucket unconditionally and validates all settings before proceeding.
-- Aborts (rolling back the entire transaction) on any mismatch.
-- -----------------------------------------------------------------------------
DO $$
DECLARE
  v_bucket RECORD;
  -- True ascending alphabetical order ('p' < 'v'), matching ORDER BY x.mime_type
  v_expected_mimes CONSTANT TEXT[] := ARRAY[
    'application/pdf',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ];
  v_actual_mimes TEXT[];
  v_mismatches TEXT[] := ARRAY[]::TEXT[];
BEGIN
  SELECT public, file_size_limit, allowed_mime_types
  INTO v_bucket
  FROM storage.buckets
  WHERE id = 'resumes';

  IF NOT FOUND THEN
    INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    VALUES ('resumes', 'resumes', false, 10485760, v_expected_mimes)
    ON CONFLICT (id) DO NOTHING;

    -- Re-read unconditionally so a concurrently created bucket is still validated
    SELECT public, file_size_limit, allowed_mime_types
    INTO v_bucket
    FROM storage.buckets
    WHERE id = 'resumes';

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Storage bucket "resumes" could not be created or verified.';
    END IF;
  END IF;

  IF v_bucket.public IS DISTINCT FROM false THEN
    v_mismatches := array_append(
      v_mismatches,
      format('public=%s (expected false)', COALESCE(v_bucket.public::text, 'NULL'))
    );
  END IF;

  IF v_bucket.file_size_limit IS DISTINCT FROM 10485760 THEN
    v_mismatches := array_append(
      v_mismatches,
      format('file_size_limit=%s (expected 10485760)', COALESCE(v_bucket.file_size_limit::text, 'NULL'))
    );
  END IF;

  -- Explicit column alias; handles NULL array, NULL elements, duplicates, and ordering
  SELECT array_agg(DISTINCT x.mime_type ORDER BY x.mime_type)
  INTO v_actual_mimes
  FROM unnest(COALESCE(v_bucket.allowed_mime_types, ARRAY[]::TEXT[])) AS x(mime_type);

  IF v_actual_mimes IS DISTINCT FROM v_expected_mimes THEN
    v_mismatches := array_append(
      v_mismatches,
      format(
        'allowed_mime_types=%s (expected %s)',
        COALESCE(v_actual_mimes::text, 'NULL'),
        v_expected_mimes::text
      )
    );
  END IF;

  IF array_length(v_mismatches, 1) > 0 THEN
    RAISE EXCEPTION
      'Existing storage bucket "resumes" has incompatible settings and was NOT modified: %. Review manually before proceeding.',
      array_to_string(v_mismatches, '; ');
  END IF;
END;
$$;

-- -----------------------------------------------------------------------------
-- 7. Storage Policy Conflict Guard & Scoped Policies (storage.objects)
-- Evaluates qual and with_check INDEPENDENTLY and flags broad FOR ALL
-- permissive policies. Never drops unrelated policies.
-- NOTE: Text matching cannot catch negated predicates, IN/ANY lists, or custom
-- helper functions — manual inspection of the Step 0 query is mandatory.
-- NOTE: Do NOT run ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY.
-- -----------------------------------------------------------------------------
DO $$
DECLARE
  v_conflicting TEXT;
BEGIN
  SELECT string_agg(
    format('%s (cmd=%s, roles=%s)', policyname, cmd, roles),
    ', ' ORDER BY policyname
  )
  INTO v_conflicting
  FROM pg_policies
  WHERE schemaname = 'storage'
    AND tablename = 'objects'
    AND permissive = 'PERMISSIVE'
    AND policyname NOT IN (
      'Students can read own resume files',
      'Students can upload own resume files'
    )
    AND (
      lower(COALESCE(qual, '')) LIKE '%resumes%'
      OR lower(COALESCE(with_check, '')) LIKE '%resumes%'
      OR (
        cmd IN ('SELECT', 'DELETE', 'UPDATE', 'ALL')
        AND lower(COALESCE(qual, '')) NOT LIKE '%bucket_id%'
      )
      OR (
        cmd = 'INSERT'
        AND lower(COALESCE(with_check, '')) NOT LIKE '%bucket_id%'
      )
      OR (
        cmd IN ('UPDATE', 'ALL')
        AND lower(COALESCE(with_check, qual, '')) NOT LIKE '%bucket_id%'
      )
      OR (
        cmd = 'ALL'
        AND (
          'public' = ANY(roles)
          OR 'anon' = ANY(roles)
          OR lower(COALESCE(qual, '')) ~ '\mtrue\M'
          OR lower(COALESCE(with_check, '')) ~ '\mtrue\M'
        )
      )
    );

  IF v_conflicting IS NOT NULL THEN
    RAISE EXCEPTION
      'Existing permissive storage.objects policy/policies may grant broad access to bucket "resumes" and were NOT dropped: [%]. Review Step 0 audit output manually before applying.',
      v_conflicting;
  END IF;
END;
$$;

-- Recreate ONLY the two migration-owned policies
DROP POLICY IF EXISTS "Students can read own resume files" ON storage.objects;
DROP POLICY IF EXISTS "Students can upload own resume files" ON storage.objects;

CREATE POLICY "Students can read own resume files"
  ON storage.objects
  FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'resumes'
    AND array_length(storage.foldername(name), 1) = 2
    AND (storage.foldername(name))[1] = auth.uid()::text
    AND EXISTS (
      SELECT 1
      FROM public.resumes r
      JOIN public.students s ON s.id = r.student_id
      WHERE r.id::text = (storage.foldername(name))[2]
        AND s.id = auth.uid()
    )
  );

CREATE POLICY "Students can upload own resume files"
  ON storage.objects
  FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'resumes'
    AND char_length(name) <= 512
    AND array_length(storage.foldername(name), 1) = 2
    AND (storage.foldername(name))[1] = auth.uid()::text
    AND name NOT LIKE '%..%'
    AND name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[A-Za-z0-9][A-Za-z0-9._-]{0,120}\.(pdf|docx)\Z'
    AND EXISTS (
      SELECT 1
      FROM public.resumes r
      JOIN public.students s ON s.id = r.student_id
      WHERE r.id::text = (storage.foldername(name))[2]
        AND s.id = auth.uid()
    )
  );

-- -----------------------------------------------------------------------------
-- 8. Refresh PostgREST Schema Cache (delivered only upon COMMIT)
-- -----------------------------------------------------------------------------
NOTIFY pgrst, 'reload schema';

COMMIT;
