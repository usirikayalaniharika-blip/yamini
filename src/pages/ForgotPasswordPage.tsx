import { useState, type FormEvent } from 'react';
import { CheckCircle2, Loader2 } from 'lucide-react';
import { Link } from '../lib/router.tsx';
import { useAuth } from '../context/AuthContext.tsx';
import { validateEmail } from '../lib/validation.ts';
import { AuthShell } from '../components/AuthShell.tsx';
import { TextField } from '../components/FormField.tsx';

export function ForgotPasswordPage() {
  const { sendPasswordReset, supabaseConfigured } = useAuth();
  const [email, setEmail] = useState('');
  const [emailError, setEmailError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setFormError(null);
    const err = validateEmail(email);
    setEmailError(err);
    if (err) return;

    setSubmitting(true);
    try {
      await sendPasswordReset(email);
      setSubmitted(true);
    } catch (submitErr) {
      setFormError(
        submitErr instanceof Error ? submitErr.message : 'Unable to send reset request right now.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthShell
      title="Reset your password"
      subtitle="Enter your email address to receive a secure password-reset link."
      footer={
        <p className="text-sm text-[#334155] dark:text-slate-400">
          Remembered your password?{' '}
          <Link to="/login" className="font-semibold text-[#6D5AE6] dark:text-[#A598FF] hover:underline">
            Return to sign in
          </Link>
        </p>
      }
    >
      {submitted ? (
        <div
          role="status"
          className="p-5 rounded-xl border border-teal-300 dark:border-teal-800 bg-teal-50 dark:bg-teal-950/30 space-y-3"
        >
          <div className="flex items-center gap-2 font-semibold text-teal-900 dark:text-teal-200">
            <CheckCircle2 className="w-5 h-5 text-[#14B8A6] shrink-0" aria-hidden="true" />
            <span>Check your inbox</span>
          </div>
          <p className="text-sm text-[#334155] dark:text-slate-300 leading-relaxed">
            If an account matches that email address, a password-reset link has been sent. For your privacy, we do not confirm whether an address is registered.
          </p>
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
            id="forgot-email"
            label="Email address"
            type="email"
            autoComplete="email"
            placeholder="student@university.edu"
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
              if (emailError) setEmailError(null);
            }}
            error={emailError ?? undefined}
            required
          />

          <button
            type="submit"
            disabled={submitting || !supabaseConfigured}
            className="w-full min-h-[46px] inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-[#6D5AE6] hover:bg-[#5B48D6] disabled:opacity-50 disabled:cursor-not-allowed text-white text-sm font-semibold transition-colors cursor-pointer"
          >
            {submitting && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
            <span>{submitting ? 'Sending link...' : 'Send Reset Link'}</span>
          </button>
        </form>
      )}
    </AuthShell>
  );
}
