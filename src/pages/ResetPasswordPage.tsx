import { useState, type FormEvent } from 'react';
import { CheckCircle2, Loader2 } from 'lucide-react';
import { Link, useRouter } from '../lib/router.tsx';
import { useAuth } from '../context/AuthContext.tsx';
import { validateResetPasswordForm, type FieldErrors } from '../lib/validation.ts';
import { AuthShell } from '../components/AuthShell.tsx';
import { TextField } from '../components/FormField.tsx';

export function ResetPasswordPage() {
  const { session, isPasswordRecovery, updatePassword } = useAuth();
  const { navigate } = useRouter();
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [completed, setCompleted] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const canUpdate = Boolean(session || isPasswordRecovery);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setFormError(null);
    const validationErrors = validateResetPasswordForm(password, confirmPassword);
    setErrors(validationErrors);
    if (Object.keys(validationErrors).length > 0) return;

    setSubmitting(true);
    try {
      await updatePassword(password);
      setCompleted(true);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to update password.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthShell
      title="Set a new password"
      subtitle="Choose a strong password to protect your VidyaGuide AI account."
      footer={
        <p className="text-sm text-[#334155] dark:text-slate-400">
          Need a new reset link?{' '}
          <Link to="/forgot-password" className="font-semibold text-[#6D5AE6] dark:text-[#A598FF] hover:underline">
            Request password reset
          </Link>
        </p>
      }
    >
      {completed ? (
        <div
          role="status"
          className="p-5 rounded-xl border border-teal-300 dark:border-teal-800 bg-teal-50 dark:bg-teal-950/30 space-y-4"
        >
          <div className="flex items-center gap-2 font-semibold text-teal-900 dark:text-teal-200">
            <CheckCircle2 className="w-5 h-5 text-[#14B8A6] shrink-0" aria-hidden="true" />
            <span>Password updated</span>
          </div>
          <p className="text-sm text-[#334155] dark:text-slate-300">
            Your password has been updated securely via Supabase Auth.
          </p>
          <button
            type="button"
            onClick={() => navigate('/dashboard', { replace: true })}
            className="inline-flex items-center justify-center min-h-[42px] px-5 py-2 rounded-lg bg-[#6D5AE6] hover:bg-[#5B48D6] text-white text-sm font-semibold cursor-pointer"
          >
            Go to Dashboard
          </button>
        </div>
      ) : !canUpdate ? (
        <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] space-y-3">
          <p className="text-sm text-[#334155] dark:text-slate-300 leading-relaxed">
            Open the password-reset link sent to your email address to verify your recovery session before choosing a new password.
          </p>
          <Link
            to="/forgot-password"
            className="inline-flex items-center justify-center min-h-[42px] px-5 py-2 rounded-lg bg-[#172554] dark:bg-[#6D5AE6] text-white text-sm font-semibold"
          >
            Request Reset Link
          </Link>
        </div>
      ) : (
        <form onSubmit={handleSubmit} noValidate className="space-y-5">
          {formError && (
            <div
              role="alert"
              className="p-3.5 rounded-lg border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 text-sm text-red-700 dark:text-red-300"
            >
              {formError}
            </div>
          )}

          <TextField
            id="reset-password"
            label="New password"
            type="password"
            autoComplete="new-password"
            placeholder="Min. 8 characters"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            error={errors.password}
            helperText="Include uppercase, lowercase, and at least one number"
            required
          />

          <TextField
            id="reset-confirm-password"
            label="Confirm new password"
            type="password"
            autoComplete="new-password"
            placeholder="Re-enter new password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            error={errors.confirmPassword}
            required
          />

          <button
            type="submit"
            disabled={submitting}
            className="w-full min-h-[46px] inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-[#6D5AE6] hover:bg-[#5B48D6] disabled:opacity-50 text-white text-sm font-semibold transition-colors cursor-pointer"
          >
            {submitting && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
            <span>{submitting ? 'Updating password...' : 'Update Password'}</span>
          </button>
        </form>
      )}
    </AuthShell>
  );
}
