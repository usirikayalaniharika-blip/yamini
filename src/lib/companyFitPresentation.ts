import type {
  CompanyDataSource,
  CompanyExperienceLevel,
  CompanyFitBand,
  CompanyFitContextResponse,
  CompanyFitRunStatus,
  CompanyWorkMode,
} from '../../shared/types.ts';
import { ApiClientError } from './api.ts';

export const DEFAULT_COMPANY_FIT_DISCLAIMER =
  'Deterministic benchmark fit scores compare your completed resume analyses, completed internal skill assessments, and career goals against structured role criteria. Scores are NOT hiring probabilities, job offers, eligibility determinations, or live vacancy recommendations.';

export const DEFAULT_DATA_SOURCE_NOTICE =
  'Curated sample profiles shown below are strictly illustrative benchmarks — NOT real employer vacancies, active job postings, or application links. No external job provider is connected yet.';

export function formatExperienceLevel(level: CompanyExperienceLevel): string {
  switch (level) {
    case 'internship':
      return 'Internship';
    case 'entry':
      return 'Entry level';
    case 'junior':
      return 'Junior';
    case 'associate':
      return 'Associate';
    default:
      return level;
  }
}

export function formatWorkMode(mode: CompanyWorkMode): string {
  switch (mode) {
    case 'onsite':
      return 'On-site';
    case 'hybrid':
      return 'Hybrid';
    case 'remote':
      return 'Remote';
    case 'unspecified':
    default:
      return 'Unspecified';
  }
}

export function formatDataSourceLabel(source: CompanyDataSource): string {
  return source === 'verified_external_provider'
    ? 'Verified external provider'
    : 'Curated sample data';
}

export function formatFitBandTextClass(band: CompanyFitBand): string {
  switch (band) {
    case 'Strong Fit':
      return 'text-[#0F766E] dark:text-[#5EEAD4]';
    case 'Moderate Fit':
      return 'text-[#5240CC] dark:text-[#C4BAFF]';
    case 'Developing Fit':
      return 'text-[#B45309] dark:text-[#FBBF24]';
    case 'Limited Evidence':
    default:
      return 'text-[#475569] dark:text-slate-400';
  }
}

export function formatCompanyFitRunStatus(status: CompanyFitRunStatus): {
  label: string;
  textClass: string;
} {
  switch (status) {
    case 'completed':
      return { label: 'Completed', textClass: 'text-[#0F766E] dark:text-[#5EEAD4]' };
    case 'processing':
      return { label: 'Matching', textClass: 'text-[#5240CC] dark:text-[#C4BAFF]' };
    case 'pending':
      return { label: 'Pending', textClass: 'text-[#475569] dark:text-slate-400' };
    case 'failed':
    default:
      return { label: 'Failed', textClass: 'text-rose-700 dark:text-rose-300' };
  }
}

export function formatCompanyFitFailureCode(code: string | null | undefined): string {
  switch (code) {
    case 'GEMINI_RATE_LIMITED':
      return 'AI quota or rate limit was reached. No match narrative was fabricated. Please try again later.';
    case 'GEMINI_TIMEOUT':
      return 'The match explanation request timed out before finishing. Please retry.';
    case 'GEMINI_NOT_CONFIGURED':
      return 'Gemini is not configured on the server yet.';
    case 'INVALID_GEMINI_URL_REJECTED':
      return 'The AI explanation included an unverified external link and was rejected safely.';
    case 'CLAIMED_SKILL_PROMOTED':
      return 'The AI explanation tried to describe a claimed-only skill as verified and was rejected safely.';
    case 'INVALID_GEMINI_OUTPUT':
      return 'The AI explanation failed schema or policy validation. No matches were saved.';
    case 'INCOMPLETE_MATCH_PERSISTENCE':
      return 'Not all match records could be saved safely, so this run was marked failed.';
    case 'STALE_RUN_RECOVERED':
      return 'An earlier incomplete run was closed automatically so you can run a fresh match.';
    default:
      return 'This Company Fit matching run could not be completed. No fabricated matches were saved.';
  }
}

export function formatCompanyFitErrorMessage(
  err: unknown,
  fallback = 'Something went wrong. Please try again.',
): string {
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

export function formatCompanyFitDateTime(iso: string | null | undefined): string {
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

export function formatCompanyFitTrackerSummary(
  summary: CompanyFitContextResponse['latest_completed_summary'] | null | undefined,
  latestRunStatus?: CompanyFitRunStatus | null,
): string {
  if (summary && summary.top_fit_score !== null) {
    return `Run #${summary.run_number} · ${summary.top_fit_score}/100 (${summary.top_fit_band ?? 'Evaluated'})`;
  }
  if (latestRunStatus === 'pending' || latestRunStatus === 'processing') {
    return 'Matching in progress';
  }
  if (latestRunStatus === 'failed') {
    return 'Last run failed';
  }
  return 'Not evaluated yet';
}

export function isSafeExternalSourceUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}
