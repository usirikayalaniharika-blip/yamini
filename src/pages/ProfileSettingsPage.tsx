import { useEffect, useState, type FormEvent } from 'react';
import { CheckCircle2, Loader2 } from 'lucide-react';
import { ACADEMIC_YEARS, type AcademicYear } from '../../shared/types.ts';
import { useAuth } from '../context/AuthContext.tsx';
import { validateProfileFields, type FieldErrors } from '../lib/validation.ts';
import { DashboardShell } from '../components/DashboardShell.tsx';
import { SelectField, TextField } from '../components/FormField.tsx';

export function ProfileSettingsPage() {
  const { user, profile, saveProfile } = useAuth();
  const [form, setForm] = useState({
    full_name: '',
    college: '',
    branch: '',
    academic_year: '1st Year' as AcademicYear,
    career_interest: '',
  });
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const meta = user?.user_metadata ?? {};
    setForm({
      full_name: profile?.full_name ?? String(meta.full_name ?? ''),
      college: profile?.college ?? String(meta.college ?? ''),
      branch: profile?.branch ?? String(meta.branch ?? ''),
      academic_year:
        profile?.academic_year ??
        (ACADEMIC_YEARS.includes(meta.academic_year) ? meta.academic_year : '1st Year'),
      career_interest: profile?.career_interest ?? String(meta.career_interest ?? ''),
    });
  }, [profile, user]);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setFormError(null);
    setSavedAt(null);
    const validationErrors = validateProfileFields(form);
    setErrors(validationErrors);
    if (Object.keys(validationErrors).length > 0) return;

    setSaving(true);
    try {
      const updated = await saveProfile(form);
      setSavedAt(new Date(updated.updated_at).toLocaleString());
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to save profile changes.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <DashboardShell title="Profile Settings" breadcrumb="Profile Settings">
      <div className="max-w-2xl space-y-6">
        <div className="space-y-1">
          <h2 className="font-display text-2xl font-bold text-[#172554] dark:text-white">
            Academic Profile
          </h2>
          <p className="text-sm text-[#334155] dark:text-slate-400">
            Changes are written directly to your isolated student record in Supabase PostgreSQL under Row Level Security.
          </p>
        </div>

        <form
          onSubmit={handleSubmit}
          noValidate
          className="p-6 sm:p-8 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] space-y-5"
        >
          {formError && (
            <div
              role="alert"
              className="p-3.5 rounded-lg border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 text-sm text-red-700 dark:text-red-300"
            >
              {formError}
            </div>
          )}

          {savedAt && (
            <div
              role="status"
              className="p-3.5 rounded-lg border border-teal-300 dark:border-teal-800 bg-teal-50 dark:bg-teal-950/30 flex items-center gap-2 text-sm text-teal-900 dark:text-teal-200"
            >
              <CheckCircle2 className="w-4 h-4 text-[#14B8A6] shrink-0" aria-hidden="true" />
              <span>Profile saved to database ({savedAt}).</span>
            </div>
          )}

          <div className="space-y-1.5">
            <p className="text-sm font-medium text-[#172554] dark:text-slate-200">Account email</p>
            <p className="min-h-[44px] px-3.5 py-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 text-sm text-[#334155] dark:text-slate-400 flex items-center">
              {profile?.email ?? user?.email ?? '—'}
            </p>
            <p className="text-xs text-[#334155] dark:text-slate-500">
              Email addresses are managed through Supabase Auth.
            </p>
          </div>

          <TextField
            id="profile-fullname"
            label="Full name"
            value={form.full_name}
            onChange={(e) => setForm((prev) => ({ ...prev, full_name: e.target.value }))}
            error={errors.full_name}
            required
          />

          <TextField
            id="profile-college"
            label="College / University"
            value={form.college}
            onChange={(e) => setForm((prev) => ({ ...prev, college: e.target.value }))}
            error={errors.college}
            required
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <TextField
              id="profile-branch"
              label="Degree / Branch"
              value={form.branch}
              onChange={(e) => setForm((prev) => ({ ...prev, branch: e.target.value }))}
              error={errors.branch}
              required
            />

            <SelectField
              id="profile-year"
              label="Academic year"
              options={ACADEMIC_YEARS}
              value={form.academic_year}
              onChange={(e) => setForm((prev) => ({ ...prev, academic_year: e.target.value as AcademicYear }))}
              error={errors.academic_year}
            />
          </div>

          <TextField
            id="profile-interest"
            label="Career interest"
            value={form.career_interest}
            onChange={(e) => setForm((prev) => ({ ...prev, career_interest: e.target.value }))}
            error={errors.career_interest}
            required
          />

          <div className="pt-2 flex flex-wrap items-center justify-between gap-4">
            <p className="text-xs font-mono text-[#334155] dark:text-slate-500">
              ID: {profile?.id ?? user?.id ?? '—'}
            </p>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center justify-center gap-2 min-h-[44px] px-6 py-2.5 rounded-lg bg-[#6D5AE6] hover:bg-[#5B48D6] disabled:opacity-50 text-white text-sm font-semibold transition-colors cursor-pointer"
            >
              {saving && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
              <span>{saving ? 'Saving...' : 'Save Changes'}</span>
            </button>
          </div>
        </form>
      </div>
    </DashboardShell>
  );
}
