import { z } from 'zod';
import { sanitizePlainText } from './validation.ts';
import { isLowercaseUuid } from './fileValidation.ts';

export const createResumeSchema = z.object({
  title: z
    .string({ message: 'Resume title is required.' })
    .transform(sanitizePlainText)
    .pipe(
      z
        .string()
        .min(2, 'Resume title must be at least 2 characters.')
        .max(120, 'Resume title cannot exceed 120 characters.'),
    ),
  set_active: z.boolean().optional().default(false),
});

export function parseResumeIdParam(raw: string | undefined): string | null {
  if (!raw) return null;
  const normalized = raw.trim().toLowerCase();
  return isLowercaseUuid(normalized) ? normalized : null;
}
