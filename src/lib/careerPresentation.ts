import type {
  CareerConfidenceLevel,
  CareerRecommendationRunStatus,
  CareerSkillEvidenceStatus,
} from '../../shared/types.ts';
import { ApiClientError } from './api.ts';

export const DEFAULT_CAREER_DISCLAIMER =
  'Internal diagnostic alignment guidance based strictly on your completed resume analyses, completed skill assessments, and stated preferences. Scores are NOT job-selection probabilities, hiring predictions, or employment guarantees.';

export function formatEvidenceStatus(status: CareerSkillEvidenceStatus): {
  label: string;
  toneClass: string;
} {
  switch (status) {
    case 'demonstrated':
      return {
        label: 'Demonstrated',
        toneClass:
          'bg-[#14B8A6]/15 text-[#0F766E] dark:bg-[#14B8A6]/20 dark:text-[#5EEAD4]',
      };
    case 'claimed':
      return {
        label: 'Claimed only',
        toneClass:
          'bg-[#F59E0B]/15 text-[#B45309] dark:bg-[#F59E0B]/20 dark:text-[#FCD34D]',
      };
    case 'not_yet_assessed':
    default:
      return {
        label: 'Not yet assessed',
        toneClass:
          'bg-slate-200/80 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
      };
  }
}

export function formatConfidenceLevel(level: CareerConfidenceLevel): {
  label: string;
  description: string;
  toneClass: string;
} {
  switch (level) {
    case 'high':
      return {
        label: 'High evidence confidence',
        description: 'Grounded in completed resume analysis and multiple relevant assessments.',
        toneClass:
          'bg-[#14B8A6]/15 text-[#0F766E] dark:bg-[#14B8A6]/20 dark:text-[#5EEAD4]',
      };
    case 'medium':
      return {
        label: 'Medium evidence confidence',
        description: 'Grounded in either completed resume analysis or at least one relevant assessment.',
        toneClass:
          'bg-[#6D5AE6]/15 text-[#5240CC] dark:bg-[#6D5AE6]/25 dark:text-[#C4BAFF]',
      };
    case 'low':
    default:
      return {
        label: 'Low evidence confidence',
        description: 'Limited completed evidence available; complete a resume analysis and skill assessments to sharpen this match.',
        toneClass:
          'bg-[#F59E0B]/15 text-[#B45309] dark:bg-[#F59E0B]/20 dark:text-[#FCD34D]',
      };
  }
}

export function formatRunStatusLabel(status: CareerRecommendationRunStatus): {
  label: string;
  toneClass: string;
} {
  switch (status) {
    case 'completed':
      return {
        label: 'Completed',
        toneClass:
          'bg-[#14B8A6]/15 text-[#0F766E] dark:bg-[#14B8A6]/20 dark:text-[#5EEAD4]',
      };
    case 'processing':
      return {
        label: 'Processing',
        toneClass:
          'bg-[#6D5AE6]/15 text-[#5240CC] dark:bg-[#6D5AE6]/25 dark:text-[#C4BAFF]',
      };
    case 'pending':
      return {
        label: 'Pending',
        toneClass:
          'bg-slate-200/80 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
      };
    case 'failed':
    default:
      return {
        label: 'Failed',
        toneClass:
          'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300',
      };
  }
}

export function formatCareerFailureCode(code: string | null | undefined): string {
  switch (code) {
    case 'GEMINI_RATE_LIMITED':
      return 'AI quota or rate limit was reached. No recommendations were fabricated. Please try again later.';
    case 'GEMINI_TIMEOUT':
      return 'The AI explanation request timed out before finishing. Please retry.';
    case 'GEMINI_INVALID_KEY':
      return 'The server Gemini API key was rejected. Check server configuration.';
    case 'GEMINI_NOT_CONFIGURED':
      return 'Gemini is not configured on the server yet.';
    case 'INVALID_GEMINI_OUTPUT':
      return 'The AI response did not pass safety and schema validation. No recommendations were saved.';
    case 'INCOMPLETE_RECOMMENDATION_PERSISTENCE':
      return 'Not all recommendations could be saved, so this run was marked failed instead of incomplete.';
    case 'RECOMMENDATION_FAILED':
    default:
      return 'This recommendation run could not be completed. No fabricated results were saved.';
  }
}

export function formatCareerErrorMessage(err: unknown, fallback = 'Something went wrong. Please try again.'): string {
  if (err instanceof ApiClientError) {
    return err.message || fallback;
  }
  if (err instanceof Error) {
    const msg = err.message.trim();
    if (/failed to fetch|networkerror|load failed/i.test(msg)) {
      return 'Unable to reach the server. Check your connection and try again.';
    }
    if (msg) return msg;
  }
  return fallback;
}

export function formatCareerDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const parsed = Date.parse(iso);
  if (Number.isNaN(parsed)) return '—';
  return new Date(parsed).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function formatAssessmentSkillLabel(skillId: string): string {
  switch (skillId) {
    case 'sql-databases':
      return 'SQL & Databases';
    case 'data-structures-algorithms':
      return 'Data Structures & Algorithms';
    case 'rest-apis-backend':
      return 'REST APIs & Backend Design';
    case 'javascript-typescript':
      return 'JavaScript & TypeScript';
    case 'git-software-engineering':
      return 'Git & Software Engineering';
    default:
      return skillId;
  }
}
