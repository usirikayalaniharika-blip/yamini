import type {
  AssessmentAnswerPublic,
  AssessmentDifficulty,
  AssessmentQuestionPublic,
  AssessmentStatus,
  ProficiencyBand,
  SkillAssessmentSummary,
  SubmitAssessmentAnswerInput,
} from '../../shared/types.ts';

export const DESCRIPTIVE_MAX_CHARS = 2500;
export const INTERNAL_DIAGNOSTIC_LABEL = 'Internal Diagnostic Assessment';
export const DEFAULT_INTERNAL_DIAGNOSTIC_DISCLAIMER =
  'This is an internal diagnostic assessment powered by a curated question bank and rubric-grounded review. It is not an externally accredited certification or proctored exam.';

export interface DraftAnswerValue {
  selected_option_id: string | null;
  response_text: string;
}

export type DraftAnswerMap = Record<string, DraftAnswerValue>;

export function formatAssessmentDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

export function formatAssessmentDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatDifficultyLabel(difficulty: AssessmentDifficulty): string {
  if (difficulty === 'easy') return 'Easy';
  if (difficulty === 'medium') return 'Medium';
  if (difficulty === 'hard') return 'Hard';
  return 'Advanced';
}

export function getStatusDisplay(status: AssessmentStatus): {
  label: string;
  textClass: string;
  surfaceClass: string;
} {
  switch (status) {
    case 'completed':
      return {
        label: 'Completed',
        textClass: 'text-[#0F766E] dark:text-[#2DD4BF]',
        surfaceClass: 'bg-[#14B8A6]/12 border-[#14B8A6]/30',
      };
    case 'evaluating':
      return {
        label: 'Evaluating',
        textClass: 'text-[#5B48D6] dark:text-[#C4BAFF]',
        surfaceClass: 'bg-[#6D5AE6]/12 border-[#6D5AE6]/30',
      };
    case 'failed':
      return {
        label: 'Evaluation Failed',
        textClass: 'text-[#B45309] dark:text-[#FBBF24]',
        surfaceClass: 'bg-[#F59E0B]/12 border-[#F59E0B]/35',
      };
    case 'in_progress':
    default:
      return {
        label: 'In Progress',
        textClass: 'text-[#172554] dark:text-slate-200',
        surfaceClass: 'bg-slate-100 border-slate-300 dark:bg-slate-800/80 dark:border-slate-700',
      };
  }
}

export function getProficiencyDisplay(band: ProficiencyBand | null | undefined): {
  label: string;
  textClass: string;
  barClass: string;
} {
  switch (band) {
    case 'Strong':
      return {
        label: 'Strong',
        textClass: 'text-[#0F766E] dark:text-[#2DD4BF]',
        barClass: 'bg-[#14B8A6]',
      };
    case 'Intermediate':
      return {
        label: 'Intermediate',
        textClass: 'text-[#5B48D6] dark:text-[#C4BAFF]',
        barClass: 'bg-[#6D5AE6]',
      };
    case 'Developing':
      return {
        label: 'Developing',
        textClass: 'text-[#B45309] dark:text-[#FBBF24]',
        barClass: 'bg-[#F59E0B]',
      };
    case 'Beginner':
      return {
        label: 'Beginner',
        textClass: 'text-[#334155] dark:text-slate-300',
        barClass: 'bg-slate-500 dark:bg-slate-400',
      };
    default:
      return {
        label: 'Not assessed yet',
        textClass: 'text-[#334155] dark:text-slate-400',
        barClass: 'bg-slate-300 dark:bg-slate-700',
      };
  }
}

/**
 * Finds the backend-reported proficiency band for the highest-scoring completed
 * attempt of a skill. Strictly uses backend fields — never calculates bands locally.
 */
export function getBestCompletedSummaryForSkill(
  assessments: readonly SkillAssessmentSummary[],
  skillId: string,
): SkillAssessmentSummary | null {
  const completed = assessments.filter(
    (a) =>
      a.skill_id === skillId &&
      a.status === 'completed' &&
      typeof a.total_score === 'number',
  );
  if (completed.length === 0) return null;
  return completed.reduce((best, current) =>
    (current.total_score ?? -1) > (best.total_score ?? -1) ? current : best,
  );
}

/**
 * Finds the most recent attempt summary for a skill from backend history.
 */
export function getLatestSummaryForSkill(
  assessments: readonly SkillAssessmentSummary[],
  skillId: string,
): SkillAssessmentSummary | null {
  const matching = assessments.filter((a) => a.skill_id === skillId);
  if (matching.length === 0) return null;
  return [...matching].sort((a, b) => {
    const timeDiff = Date.parse(b.created_at) - Date.parse(a.created_at);
    if (!Number.isNaN(timeDiff) && timeDiff !== 0) return timeDiff;
    return b.attempt_number - a.attempt_number;
  })[0];
}

/**
 * Validates one draft answer strictly against question type, option membership,
 * and the 2,500-character descriptive limit.
 */
export function validateDraftAnswer(
  question: AssessmentQuestionPublic,
  draft: DraftAnswerValue | undefined,
): string | null {
  if (question.question_type === 'mcq') {
    const selected = draft?.selected_option_id?.trim() ?? '';
    if (!selected) {
      return 'Select one option to answer this question.';
    }
    const validIds = new Set((question.options ?? []).map((opt) => opt.id));
    if (!validIds.has(selected)) {
      return 'Selected option is not valid for this question.';
    }
    return null;
  }

  const text = draft?.response_text ?? '';
  if (text.trim().length === 0) {
    return 'Enter a response before submitting.';
  }
  if (text.length > DESCRIPTIVE_MAX_CHARS) {
    return `Response cannot exceed ${DESCRIPTIVE_MAX_CHARS.toLocaleString()} characters.`;
  }
  return null;
}

/**
 * Validates all assessment questions and returns a map of question_id -> error message.
 */
export function validateAllDraftAnswers(
  questions: readonly AssessmentQuestionPublic[],
  drafts: DraftAnswerMap,
): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const question of questions) {
    const error = validateDraftAnswer(question, drafts[question.id]);
    if (error) {
      errors[question.id] = error;
    }
  }
  return errors;
}

/**
 * Converts validated draft answers into the exact backend submission payload.
 */
export function buildSubmissionPayload(
  questions: readonly AssessmentQuestionPublic[],
  drafts: DraftAnswerMap,
): SubmitAssessmentAnswerInput[] {
  return [...questions]
    .sort((a, b) => a.question_number - b.question_number)
    .map((question) => {
      const draft = drafts[question.id];
      if (question.question_type === 'mcq') {
        return {
          question_id: question.id,
          selected_option_id: draft?.selected_option_id?.trim() ?? null,
          response_text: null,
        };
      }
      return {
        question_id: question.id,
        selected_option_id: null,
        response_text: draft?.response_text ?? '',
      };
    });
}

/**
 * Seeds draft answers from any existing persisted backend responses (e.g., for read-only display).
 */
export function createDraftMapFromAnswers(
  answers: readonly AssessmentAnswerPublic[],
): DraftAnswerMap {
  const map: DraftAnswerMap = {};
  for (const ans of answers) {
    map[ans.question_id] = {
      selected_option_id: ans.selected_option_id ?? null,
      response_text: ans.response_text ?? '',
    };
  }
  return map;
}

/**
 * Formats backend error codes safely for student-facing UI notices.
 */
export function formatFailureCodeMessage(errorCode: string | null | undefined): string {
  switch (errorCode) {
    case 'GEMINI_RATE_LIMITED':
      return 'The evaluation service is temporarily rate-limited. Your submitted answers are preserved safely—please retry in a moment.';
    case 'GEMINI_TIMEOUT':
      return 'The evaluation timed out before finishing. Your submitted answers are preserved safely—please retry evaluation.';
    case 'GEMINI_NOT_CONFIGURED':
      return 'Evaluation service is not configured yet. Your answers are preserved safely—please retry once it is available.';
    case 'INVALID_GEMINI_OUTPUT':
      return 'The evaluation response did not pass validation checks. No partial score was saved—please retry evaluation.';
    case 'SERVICE_ROLE_NOT_CONFIGURED':
      return 'Assessment grading is temporarily unavailable due to server configuration. Your answers are preserved safely.';
    default:
      return 'Descriptive answer evaluation could not be completed. Your submitted answers are preserved safely—retry evaluation to finish scoring this attempt.';
  }
}

export function formatRetryCountLabel(count: number): string {
  return `${count} ${count === 1 ? 'retry' : 'retries'}`;
}

export function formatApiErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof TypeError && /fetch|network|load failed/i.test(err.message)) {
    return 'Network error. Please check your connection and try again.';
  }
  if (err instanceof Error && err.message.trim()) {
    return err.message;
  }
  return fallback;
}

/**
 * Defensively ensures grading and feedback fields are only surfaced when the
 * backend has explicitly confirmed status === 'completed'.
 */
export function canExposeGradingDetails(status: AssessmentStatus): boolean {
  return status === 'completed';
}

export const DRAFT_STORAGE_PREFIX = 'vidyaguide-assessment-draft:';
export const DRAFT_MAX_KEYS = 20;
export const DRAFT_MAX_STORAGE_BYTES = 64 * 1024;
export const DRAFT_MAX_OPTION_ID_LENGTH = 64;

export function buildDraftStorageKey(studentId: string, assessmentId: string): string | null {
  const safeStudent = studentId.trim();
  const safeAssessment = assessmentId.trim();
  if (!safeStudent || !safeAssessment) return null;
  return `${DRAFT_STORAGE_PREFIX}${encodeURIComponent(safeStudent)}:${encodeURIComponent(safeAssessment)}`;
}

function sanitizeDraftEntries(
  parsed: unknown,
  allowedQuestionIds?: ReadonlySet<string> | readonly string[],
): DraftAnswerMap | null {
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
  const entries = Object.entries(parsed);
  if (entries.length > DRAFT_MAX_KEYS) return null;

  const allowedSet =
    allowedQuestionIds instanceof Set
      ? allowedQuestionIds
      : Array.isArray(allowedQuestionIds)
        ? new Set(allowedQuestionIds)
        : null;

  const safe: DraftAnswerMap = {};
  for (const [key, val] of entries) {
    if (!key || key.length > 128) continue;
    if (allowedSet && !allowedSet.has(key)) continue;
    if (!val || typeof val !== 'object' || Array.isArray(val)) continue;

    const record = val as Record<string, unknown>;
    const rawOptionId = record.selected_option_id;
    const selectedOptionId =
      typeof rawOptionId === 'string' &&
      rawOptionId.length > 0 &&
      rawOptionId.length <= DRAFT_MAX_OPTION_ID_LENGTH
        ? rawOptionId
        : null;
    const rawResponse = record.response_text;
    const responseText =
      typeof rawResponse === 'string'
        ? rawResponse.slice(0, DESCRIPTIVE_MAX_CHARS)
        : '';

    safe[key] = {
      selected_option_id: selectedOptionId,
      response_text: responseText,
    };
  }

  return safe;
}

export function loadDraftFromSession(
  studentId: string,
  assessmentId: string,
  allowedQuestionIds?: ReadonlySet<string> | readonly string[],
): DraftAnswerMap | null {
  const storageKey = buildDraftStorageKey(studentId, assessmentId);
  if (!storageKey) return null;

  try {
    if (typeof window === 'undefined' || !window.sessionStorage) return null;
    const raw = window.sessionStorage.getItem(storageKey);
    if (!raw) return null;
    if (raw.length > DRAFT_MAX_STORAGE_BYTES) {
      window.sessionStorage.removeItem(storageKey);
      return null;
    }
    const parsed = JSON.parse(raw) as unknown;
    const sanitized = sanitizeDraftEntries(parsed, allowedQuestionIds);
    if (!sanitized) {
      window.sessionStorage.removeItem(storageKey);
      return null;
    }
    return sanitized;
  } catch {
    return null;
  }
}

export function saveDraftToSession(
  studentId: string,
  assessmentId: string,
  drafts: DraftAnswerMap,
  allowedQuestionIds?: ReadonlySet<string> | readonly string[],
): boolean {
  const storageKey = buildDraftStorageKey(studentId, assessmentId);
  if (!storageKey) return false;

  const sanitized = sanitizeDraftEntries(drafts, allowedQuestionIds);
  if (!sanitized) return false;

  try {
    if (typeof window === 'undefined' || !window.sessionStorage) return false;
    const serialized = JSON.stringify(sanitized);
    if (serialized.length > DRAFT_MAX_STORAGE_BYTES) return false;
    window.sessionStorage.setItem(storageKey, serialized);
    return true;
  } catch {
    // Ignore storage quota or private-mode errors gracefully
    return false;
  }
}

export function clearDraftFromSession(studentId: string, assessmentId: string): void {
  const storageKey = buildDraftStorageKey(studentId, assessmentId);
  if (!storageKey) return;

  try {
    if (typeof window === 'undefined' || !window.sessionStorage) return;
    window.sessionStorage.removeItem(storageKey);
  } catch {
    // Ignore storage errors gracefully
  }
}

export function clearAllAssessmentDrafts(): number {
  try {
    if (typeof window === 'undefined' || !window.sessionStorage) return 0;
    const keysToRemove: string[] = [];
    for (let i = 0; i < window.sessionStorage.length; i += 1) {
      const key = window.sessionStorage.key(i);
      if (key && key.startsWith(DRAFT_STORAGE_PREFIX)) {
        keysToRemove.push(key);
      }
    }
    for (const key of keysToRemove) {
      window.sessionStorage.removeItem(key);
    }
    return keysToRemove.length;
  } catch {
    return 0;
  }
}

