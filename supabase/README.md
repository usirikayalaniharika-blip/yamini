# Supabase Setup Guide — VidyaGuide AI (Phase 1)

## 1. Create a Supabase Project
1. Create a project at [supabase.com](https://supabase.com).
2. In **Project Settings → API**, locate:
   - **Project URL** (`SUPABASE_URL`)
   - **Publishable / anon key** (`SUPABASE_ANON_KEY`)
   - *(Optional, server-only)* **service_role key** (`SUPABASE_SERVICE_ROLE_KEY`)

## 2. Configure Secrets
Set these variables in your deployment platform (in AI Studio: **Settings → Secrets**):
- `SUPABASE_URL`
- `SUPABASE_ANON_KEY`
- `GEMINI_API_KEY`
- Optional: `GEMINI_MODEL` (defaults to `gemini-helium`), `SUPABASE_SERVICE_ROLE_KEY`

Do **not** prefix server-only keys (`GEMINI_API_KEY`, `SUPABASE_SERVICE_ROLE_KEY`) with `VITE_`.

## 3. Apply the Database Schema & RLS
Run `/supabase/migrations/001_initial_schema.sql` in the Supabase **SQL Editor** (or via `supabase db push`).

## 4. Configure Auth Redirect URLs
In **Authentication → URL Configuration**:
- Set **Site URL** to your deployed `APP_URL`.
- Add `<APP_URL>/reset-password` and `<APP_URL>/dashboard` to **Redirect URLs**.

## 5. Verify RLS Isolation
1. Register two separate test users (`userA`, `userB`).
2. Confirm `userA` can `SELECT` and `UPDATE` their own row in `public.students`.
3. Confirm `userA` querying `public.students` with `eq('id', userB.id)` returns **0 rows** (and `UPDATE` affects **0 rows**).
4. Confirm anonymous (`anon`) requests to `public.students` are rejected.
