import { ACADEMIC_YEARS, type AcademicYear, type StudentProfileInput } from '../../shared/types.ts';

export type FieldErrors = Record<string, string>;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function validateEmail(email: string): string | null {
  const trimmed = email.trim();
  if (!trimmed) return 'Email address is required.';
  if (trimmed.length > 254 || !EMAIL_RE.test(trimmed)) {
    return 'Enter a valid email address.';
  }
  return null;
}

export function validatePassword(password: string): string | null {
  if (!password) return 'Password is required.';
  if (password.length < 8) return 'Password must be at least 8 characters long.';
  if (!/[A-Z]/.test(password) || !/[a-z]/.test(password) || !/[0-9]/.test(password)) {
    return 'Include uppercase, lowercase, and at least one number.';
  }
  return null;
}

export function validateLoginForm(email: string, password: string): FieldErrors {
  const errors: FieldErrors = {};
  const emailErr = validateEmail(email);
  if (emailErr) errors.email = emailErr;
  if (!password) errors.password = 'Password is required.';
  return errors;
}

export function validateProfileFields(input: StudentProfileInput): FieldErrors {
  const errors: FieldErrors = {};
  if (input.full_name.trim().length < 2) {
    errors.full_name = 'Enter your full name (at least 2 characters).';
  }
  if (input.college.trim().length < 2) {
    errors.college = 'Enter your college or university name.';
  }
  if (input.branch.trim().length < 2) {
    errors.branch = 'Enter your degree or branch.';
  }
  if (!ACADEMIC_YEARS.includes(input.academic_year as AcademicYear)) {
    errors.academic_year = 'Select your academic year.';
  }
  if (input.career_interest.trim().length < 2) {
    errors.career_interest = 'Specify your primary career interest.';
  }
  return errors;
}

export function validateSignupForm(
  data: StudentProfileInput & { email: string; password: string; confirmPassword: string },
): FieldErrors {
  const errors = validateProfileFields(data);
  const emailErr = validateEmail(data.email);
  if (emailErr) errors.email = emailErr;
  const pwdErr = validatePassword(data.password);
  if (pwdErr) errors.password = pwdErr;
  if (data.password !== data.confirmPassword) {
    errors.confirmPassword = 'Passwords do not match.';
  }
  return errors;
}

export function validateResetPasswordForm(password: string, confirmPassword: string): FieldErrors {
  const errors: FieldErrors = {};
  const pwdErr = validatePassword(password);
  if (pwdErr) errors.password = pwdErr;
  if (password !== confirmPassword) {
    errors.confirmPassword = 'Passwords do not match.';
  }
  return errors;
}
