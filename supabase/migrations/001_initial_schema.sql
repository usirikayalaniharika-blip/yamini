-- =============================================================================
-- VidyaGuide AI — Phase 1 Initial Database Schema & Row Level Security
-- Target: Supabase PostgreSQL
-- Apply via Supabase SQL Editor or `supabase db push`
-- =============================================================================

-- Enable pgcrypto for UUID helpers (already enabled on most Supabase projects)
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- -----------------------------------------------------------------------------
-- 1. Students Profile Table
-- Linked 1:1 with auth.users.id (UUID). Never stores passwords.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.students (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name TEXT NOT NULL CHECK (char_length(trim(full_name)) >= 2 AND char_length(full_name) <= 120),
  email TEXT NOT NULL UNIQUE CHECK (char_length(trim(email)) >= 5 AND char_length(email) <= 254),
  college TEXT NOT NULL CHECK (char_length(trim(college)) >= 2 AND char_length(college) <= 180),
  branch TEXT NOT NULL CHECK (char_length(trim(branch)) >= 2 AND char_length(branch) <= 160),
  academic_year TEXT NOT NULL CHECK (academic_year IN (
    '1st Year',
    '2nd Year',
    '3rd Year',
    '4th Year',
    '5th Year',
    'Postgraduate',
    'Recent Graduate'
  )),
  career_interest TEXT NOT NULL CHECK (char_length(trim(career_interest)) >= 2 AND char_length(career_interest) <= 160),
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now())
);

CREATE INDEX IF NOT EXISTS idx_students_email ON public.students(email);
CREATE INDEX IF NOT EXISTS idx_students_created_at ON public.students(created_at DESC);

-- -----------------------------------------------------------------------------
-- 2. Automatic updated_at Timestamp Trigger
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_students_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  NEW.updated_at = timezone('utc', now());
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_students_updated_at ON public.students;
CREATE TRIGGER trg_students_updated_at
  BEFORE UPDATE ON public.students
  FOR EACH ROW
  EXECUTE FUNCTION public.set_students_updated_at();

-- -----------------------------------------------------------------------------
-- 3. Automatic Profile Provisioning on Auth Signup (when metadata is provided)
-- Ensures a profile row is created even if email confirmation delays client login.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.handle_new_student_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.students (
    id,
    full_name,
    email,
    college,
    branch,
    academic_year,
    career_interest
  )
  VALUES (
    NEW.id,
    COALESCE(NULLIF(trim(NEW.raw_user_meta_data ->> 'full_name'), ''), 'Student'),
    NEW.email,
    COALESCE(NULLIF(trim(NEW.raw_user_meta_data ->> 'college'), ''), 'Not specified'),
    COALESCE(NULLIF(trim(NEW.raw_user_meta_data ->> 'branch'), ''), 'Not specified'),
    CASE
      WHEN NEW.raw_user_meta_data ->> 'academic_year' IN (
        '1st Year','2nd Year','3rd Year','4th Year','5th Year','Postgraduate','Recent Graduate'
      ) THEN NEW.raw_user_meta_data ->> 'academic_year'
      ELSE '1st Year'
    END,
    COALESCE(NULLIF(trim(NEW.raw_user_meta_data ->> 'career_interest'), ''), 'Not specified')
  )
  ON CONFLICT (id) DO NOTHING;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created_student ON auth.users;
CREATE TRIGGER on_auth_user_created_student
  AFTER INSERT ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_new_student_user();

-- -----------------------------------------------------------------------------
-- 4. Row Level Security (RLS)
-- A student can ONLY read, insert, and update their own profile record.
-- -----------------------------------------------------------------------------
ALTER TABLE public.students ENABLE ROW LEVEL SECURITY;

-- Drop existing policies cleanly so script is idempotent
DROP POLICY IF EXISTS "Students can view own profile" ON public.students;
DROP POLICY IF EXISTS "Students can insert own profile" ON public.students;
DROP POLICY IF EXISTS "Students can update own profile" ON public.students;

-- SELECT: Authenticated user may only read the row matching auth.uid()
CREATE POLICY "Students can view own profile"
  ON public.students
  FOR SELECT
  TO authenticated
  USING (auth.uid() = id);

-- INSERT: Authenticated user may only insert a row with their own auth.uid()
CREATE POLICY "Students can insert own profile"
  ON public.students
  FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = id);

-- UPDATE: Authenticated user may only update their own row (and cannot change id)
CREATE POLICY "Students can update own profile"
  ON public.students
  FOR UPDATE
  TO authenticated
  USING (auth.uid() = id)
  WITH CHECK (auth.uid() = id);

-- Prevent anonymous access explicitly by revoking default table privileges
REVOKE ALL ON public.students FROM anon;
GRANT SELECT, INSERT, UPDATE ON public.students TO authenticated;

-- -----------------------------------------------------------------------------
-- 5. Phase 2 Placeholder: Private Resume Storage Bucket (Optional)
-- Uncomment when activating Module 1 (Resume Intelligence Engine).
-- -----------------------------------------------------------------------------
-- INSERT INTO storage.buckets (id, name, public)
-- VALUES ('resumes', 'resumes', false)
-- ON CONFLICT (id) DO NOTHING;
--
-- CREATE POLICY "Students can upload own resume"
--   ON storage.objects FOR INSERT TO authenticated
--   WITH CHECK (bucket_id = 'resumes' AND (storage.foldername(name))[1] = auth.uid()::text);
--
-- CREATE POLICY "Students can read own resume"
--   ON storage.objects FOR SELECT TO authenticated
--   USING (bucket_id = 'resumes' AND (storage.foldername(name))[1] = auth.uid()::text);
--
-- CREATE POLICY "Students can delete own resume"
--   ON storage.objects FOR DELETE TO authenticated
--   USING (bucket_id = 'resumes' AND (storage.foldername(name))[1] = auth.uid()::text);

-- -----------------------------------------------------------------------------
-- 6. Refresh PostgREST Schema Cache
-- Prevents PGRST205 ("Could not find the table 'public.students' in the schema cache")
-- immediately after running this migration.
-- -----------------------------------------------------------------------------
NOTIFY pgrst, 'reload schema';

