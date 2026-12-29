import { useState, type FormEvent } from 'react';
import { CheckCircle2, Loader2 } from 'lucide-react';
import { ACADEMIC_YEARS, type AcademicYear } from '../../shared/types.ts';
import { Link, useRouter } from '../lib/router.tsx';
import { useAuth } from '../context/AuthContext.tsx';
import { validateSignupForm, type FieldErrors } from '../lib/validation.ts';
import { AuthShell } from '../components/AuthShell.tsx';
import { SelectField, TextField } from '../components/FormField.tsx';

export function SignupPage() {
  const { signUp, supabaseConfigured } = useAuth();
  const { navigate } = useRouter();

  const [form, setForm] = useState({
    full_name: '',
    email: '',
    password: '',
    confirmPassword: '',
    college: '',
    branch: '',
    academic_year: '1st Year' as AcademicYear,
    career_interest: '',
  });
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [confirmationEmail, setConfirmationEmail] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const updateField = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    if (errors[key]) {
      setErrors((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
    }
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setFormError(null);
    const validationErrors = validateSignupForm(form);
    setErrors(validationErrors);
    if (Object.keys(validationErrors).length > 0) return;

    setSubmitting(true);
    try {
      const result = await signUp({
        full_name: form.full_name,
        email: form.email,
        password: form.password,
        college: form.college,
        branch: form.branch,
        academic_year: form.academic_year,
        career_interest: form.career_interest,
      });

      if (result.needsEmailConfirmation) {
        setConfirmationEmail(form.email.trim());
      } else {
        navigate('/dashboard', { replace: true });
      }
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to create your account. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  if (confirmationEmail) {
    return (
      <AuthShell
        title="Verify your email address"
        subtitle="One quick step before opening your student dashboard."
      >
        <div className="p-6 rounded-xl border border-teal-300 dark:border-teal-800 bg-teal-50 dark:bg-teal-950/30 space-y-4">
          <div className="flex items-center gap-2.5 text-teal-900 dark:text-teal-200 font-semibold">
            <CheckCircle2 className="w-5 h-5 text-[#14B8A6] shrink-0" aria-hidden="true" />
            <span>Confirmation link sent</span>
          </div>
          <p className="text-sm text-[#334155] dark:text-slate-300 leading-relaxed">
            If your project requires email verification, please follow the link sent to{' '}
            <span className="font-medium text-[#172554] dark:text-white">{confirmationEmail}</span>. Once confirmed, sign in to access your profile.
          </p>
          <Link
            to="/login"
            className="inline-flex items-center justify-center min-h-[42px] px-5 py-2 rounded-lg bg-[#172554] dark:bg-[#6D5AE6] text-white text-sm font-semibold"
          >
            Proceed to Sign In
          </Link>
        </div>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      title="Create your student account"
      subtitle="Register with your academic details so your private student profile is created automatically."
      footer={
        <p className="text-sm text-[#334155] dark:text-slate-400">
          Already have an account?{' '}
          <Link to="/login" className="font-semibold text-[#6D5AE6] dark:text-[#A598FF] hover:underline">
            Sign in
          </Link>
        </p>
      }
    >
      <form onSubmit={handleSubmit} noValidate className="space-y-4">
        {formError && (
          <div
            role="alert"
            className="p-3.5 rounded-lg border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 text-sm text-red-700 dark:text-red-300"
          >
            {formError}
          </div>
        )}

        <TextField
          id="signup-fullname"
          label="Full name"
          autoComplete="name"
          placeholder="e.g., Ananya Rao"
          value={form.full_name}
          onChange={(e) => updateField('full_name', e.target.value)}
          error={errors.full_name}
          required
        />

        <TextField
          id="signup-email"
          label="Email address"
          type="email"
          autoComplete="email"
          placeholder="student@university.edu"
          value={form.email}
          onChange={(e) => updateField('email', e.target.value)}
          error={errors.email}
          required
        />

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <TextField
            id="signup-password"
            label="Password"
            type="password"
            autoComplete="new-password"
            placeholder="Min. 8 characters"
            value={form.password}
            onChange={(e) => updateField('password', e.target.value)}
            error={errors.password}
            helperText="Upper, lower, and a number"
            required
          />

          <TextField
            id="signup-confirm-password"
            label="Confirm password"
            type="password"
            autoComplete="new-password"
            placeholder="Re-enter password"
            value={form.confirmPassword}
            onChange={(e) => updateField('confirmPassword', e.target.value)}
            error={errors.confirmPassword}
            required
          />
        </div>

        <TextField
          id="signup-college"
          label="College / University"
          placeholder="e.g., National Institute of Technology"
          value={form.college}
          onChange={(e) => updateField('college', e.target.value)}
          error={errors.college}
          required
        />

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <TextField
            id="signup-branch"
            label="Degree / Branch"
            placeholder="e.g., B.Tech Computer Science"
            value={form.branch}
            onChange={(e) => updateField('branch', e.target.value)}
            error={errors.branch}
            required
          />

          <SelectField
            id="signup-year"
            label="Academic year"
            options={ACADEMIC_YEARS}
            value={form.academic_year}
            onChange={(e) => updateField('academic_year', e.target.value as AcademicYear)}
            error={errors.academic_year}
          />
        </div>

        <TextField
          id="signup-interest"
          label="Career interest"
          placeholder="e.g., Backend Engineering, Data Science"
          value={form.career_interest}
          onChange={(e) => updateField('career_interest', e.target.value)}
          error={errors.career_interest}
          required
        />

        <button
          type="submit"
          disabled={submitting || !supabaseConfigured}
          className="w-full min-h-[46px] inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-[#6D5AE6] hover:bg-[#5B48D6] disabled:opacity-50 disabled:cursor-not-allowed text-white text-sm font-semibold transition-colors cursor-pointer mt-2"
        >
          {submitting && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
          <span>{submitting ? 'Creating account...' : 'Create Account'}</span>
        </button>

        <p className="text-xs text-[#334155] dark:text-slate-400 leading-relaxed">
          Passwords are managed securely by Supabase Auth and are never stored in plain text or in the students table.
        </p>
      </form>
    </AuthShell>
  );
}
