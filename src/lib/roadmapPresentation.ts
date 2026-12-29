import type {
  RoadmapProgressStats,
  RoadmapProgressStatus,
  RoadmapRunStatus,
  RoadmapTask,
  RoadmapTaskProgressRecord,
  RoadmapTaskType,
} from '../../shared/types.ts';
import { ApiClientError } from './api.ts';

export const DEFAULT_ROADMAP_DISCLAIMER =
  'Personalized study guidance generated strictly from your completed resume analyses, completed skill assessments, completed career recommendations, and selected role goal. It contains no external resource URLs, accredited certifications, or job placement guarantees.';

const UNSAFE_URL_PATTERN = /\b(?:https?:\/\/|ftp:\/\/|www\.|javascript:|data:|mailto:)[^\s]+/i;
const BARE_DOMAIN_URL_PATTERN =
  /\b[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:com|org|net|io|dev|edu|gov|co|ai|sh|be|me|ly|app|gg)\/\S+/i;

export function formatRoadmapRunStatus(status: RoadmapRunStatus): {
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
        label: 'Generating',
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

export function formatTaskProgressStatus(status: RoadmapProgressStatus): {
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
    case 'in_progress':
      return {
        label: 'In Progress',
        toneClass:
          'bg-[#6D5AE6]/15 text-[#5240CC] dark:bg-[#6D5AE6]/25 dark:text-[#C4BAFF]',
      };
    case 'pending':
    default:
      return {
        label: 'Pending',
        toneClass:
          'bg-slate-200/80 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
      };
  }
}

export function formatTaskTypeLabel(type: RoadmapTaskType): string {
  switch (type) {
    case 'study':
      return 'Study';
    case 'practice':
      return 'Practice';
    case 'project':
      return 'Project';
    case 'assessment':
      return 'Diagnostic';
    case 'review':
      return 'Review';
    default:
      return type;
  }
}

export function formatRoadmapFailureCode(code: string | null | undefined): string {
  switch (code) {
    case 'GEMINI_RATE_LIMITED':
      return 'AI quota or rate limit was reached. No roadmap was fabricated. Please try again later.';
    case 'GEMINI_TIMEOUT':
      return 'The roadmap generation request timed out before completing. Please retry.';
    case 'GEMINI_INVALID_KEY':
      return 'The server Gemini API key was rejected. Check server configuration.';
    case 'GEMINI_NOT_CONFIGURED':
      return 'Gemini is not configured on the server yet.';
    case 'INVALID_GEMINI_URL_REJECTED':
      return 'The AI response contained an unverified external link and was rejected safely. No roadmap was saved.';
    case 'INVALID_GEMINI_OUTPUT':
      return 'The AI response did not pass strict schema and policy validation. No roadmap was saved.';
    case 'INCOMPLETE_ROADMAP_PERSISTENCE':
      return 'Not all milestones or tasks could be saved safely, so this run was marked failed.';
    case 'STALE_RUN_RECOVERED':
      return 'An earlier incomplete generation was closed automatically so you can generate a new roadmap.';
    case 'ROADMAP_GENERATION_FAILED':
    default:
      return 'This roadmap generation could not be completed. No fabricated plan was saved.';
  }
}

export function formatRoadmapErrorMessage(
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

export function formatRoadmapDateTime(iso: string | null | undefined): string {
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

/**
 * Sanitizes resource search terms defensively on the client so raw external
 * URLs are never displayed as clickable or fabricated links.
 */
export function filterSafeSearchTerms(terms: readonly string[]): string[] {
  return terms
    .map((term) => term.trim())
    .filter(
      (term) =>
        term.length >= 3 &&
        !UNSAFE_URL_PATTERN.test(term) &&
        !BARE_DOMAIN_URL_PATTERN.test(term),
    )
    .slice(0, 4);
}

/**
 * Computes task and milestone completion counts strictly from current records.
 */
export function calculateMilestoneCompletion(
  milestoneId: string,
  tasks: readonly RoadmapTask[],
  progressByTaskId: ReadonlyMap<string, RoadmapTaskProgressRecord>,
): { completed: number; total: number; isComplete: boolean } {
  const milestoneTasks = tasks.filter((t) => t.milestone_id === milestoneId);
  const completed = milestoneTasks.filter(
    (t) => progressByTaskId.get(t.id)?.status === 'completed',
  ).length;
  return {
    completed,
    total: milestoneTasks.length,
    isComplete: milestoneTasks.length > 0 && completed === milestoneTasks.length,
  };
}

export function formatRoadmapTrackerSummary(
  progress: RoadmapProgressStats | null | undefined,
  status?: RoadmapRunStatus | null,
): string {
  if (!progress || !status) return 'Not generated yet';
  if (status === 'pending' || status === 'processing') return 'Generating roadmap';
  if (status === 'failed') return 'Generation failed';
  if (progress.total_tasks === 0) return 'Generated · 0 tasks';
  return `${progress.completed_milestones}/${progress.total_milestones} milestones · ${progress.completed_tasks}/${progress.total_tasks} tasks`;
}

export function groupTasksByWeek(tasks: readonly RoadmapTask[]): Array<{
  weekNumber: number;
  tasks: RoadmapTask[];
  totalHours: number;
}> {
  const map = new Map<number, RoadmapTask[]>();
  for (const task of tasks) {
    const existing = map.get(task.week_number) ?? [];
    existing.push(task);
    map.set(task.week_number, existing);
  }
  return Array.from(map.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([weekNumber, weekTasks]) => {
      const sorted = [...weekTasks].sort((a, b) => a.sequence_order - b.sequence_order);
      const totalHours =
        Math.round(sorted.reduce((sum, t) => sum + t.estimated_hours, 0) * 10) / 10;
      return { weekNumber, tasks: sorted, totalHours };
    });
}
