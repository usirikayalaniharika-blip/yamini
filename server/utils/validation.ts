import { z } from 'zod';
import { ACADEMIC_YEARS } from '../../shared/types.ts';

/**
 * Strips ASCII control characters (except spaces) and trims whitespace
 * to defend against log injection and invisible character spoofing.
 */
export function sanitizePlainText(input: string): string {
  return input
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export const studentProfileSchema = z.object({
  full_name: z
    .string()
    .transform(sanitizePlainText)
    .pipe(
      z
        .string()
        .min(2, 'Full name must be at least 2 characters.')
        .max(120, 'Full name cannot exceed 120 characters.'),
    ),
  college: z
    .string()
    .transform(sanitizePlainText)
    .pipe(
      z
        .string()
        .min(2, 'College or university name must be at least 2 characters.')
        .max(180, 'College name cannot exceed 180 characters.'),
    ),
  branch: z
    .string()
    .transform(sanitizePlainText)
    .pipe(
      z
        .string()
        .min(2, 'Degree or branch must be at least 2 characters.')
        .max(160, 'Degree or branch cannot exceed 160 characters.'),
    ),
  academic_year: z.enum(ACADEMIC_YEARS, {
    message: 'Select a valid academic year.',
  }),
  career_interest: z
    .string()
    .transform(sanitizePlainText)
    .pipe(
      z
        .string()
        .min(2, 'Career interest must be at least 2 characters.')
        .max(160, 'Career interest cannot exceed 160 characters.'),
    ),
});

export const geminiTestRequestSchema = z.object({
  prompt: z
    .string()
    .optional()
    .transform((val) => (val ? sanitizePlainText(val) : 'Confirm readiness in one short sentence.'))
    .pipe(z.string().min(3, 'Prompt is too short.').max(240, 'Test prompt cannot exceed 240 characters.')),
});

export function formatZodErrors(error: z.ZodError): Record<string, string> {
  const details: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.join('.') || 'body';
    if (!details[key]) {
      details[key] = issue.message;
    }
  }
  return details;
}
