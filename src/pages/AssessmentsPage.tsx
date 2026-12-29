import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  ClipboardCheck,
  Loader2,
  Play,
  RefreshCw,
  ShieldCheck,
  X,
} from 'lucide-react';
import type {
  AssessmentSkillId,
  AssessmentSkillRecord,
  SkillAssessmentDetail,
  SkillAssessmentSummary,
} from '../../shared/types.ts';
import { useAuth } from '../context/AuthContext.tsx';
import { DashboardShell } from '../components/DashboardShell.tsx';
import { AssessmentInstructionsModal } from '../components/assessment/AssessmentInstructionsModal.tsx';
import { AssessmentRunnerView } from '../components/assessment/AssessmentRunnerView.tsx';
import { AssessmentResultsView } from '../components/assessment/AssessmentResultsView.tsx';
import { AssessmentHistoryTable } from '../components/assessment/AssessmentHistoryTable.tsx';
import {
  createAssessment,
  getAssessmentDetail,
  listAssessmentSkills,
  listAssessments,
  retryAssessmentEvaluation,
  submitAssessment,
} from '../lib/assessmentsApi.ts';
import {
  INTERNAL_DIAGNOSTIC_LABEL,
  buildSubmissionPayload,
  clearDraftFromSession,
  createDraftMapFromAnswers,
  formatApiErrorMessage,
  formatAssessmentDate,
  getBestCompletedSummaryForSkill,
  getLatestSummaryForSkill,
  getProficiencyDisplay,
  getStatusDisplay,
  loadDraftFromSession,
  saveDraftToSession,
  validateAllDraftAnswers,
  type DraftAnswerMap,
} from '../lib/assessmentPresentation.ts';

type PageMode = 'dashboard' | 'attempt' | 'result';

const POLL_INITIAL_DELAY_MS = 4000;
const POLL_MAX_DELAY_MS = 30_000;
const POLL_MAX_ATTEMPTS = 12;
const POLL_MAX_DURATION_MS = 5 * 60 * 1000;

function getQuestionIdSet(assessment: SkillAssessmentDetail): Set<string> {
  return new Set(assessment.questions.map((q) => q.id));
}

function isAbortError(err: unknown): boolean {
  return err instanceof DOMException
    ? err.name === 'AbortError'
    : err instanceof Error && err.name === 'AbortError';
}

export function AssessmentsPage() {
  const { session } = useAuth();
  const accessToken = session?.access_token ?? null;
  const studentId = session?.user?.id ?? null;

  const [mode, setMode] = useState<PageMode>('dashboard');
  const [skills, setSkills] = useState<AssessmentSkillRecord[]>([]);
  const [assessments, setAssessments] = useState<SkillAssessmentSummary[]>([]);
  const [loadingDashboard, setLoadingDashboard] = useState(true);
  const [dashboardError, setDashboardError] = useState<string | null>(null);
  const [historyFilter, setHistoryFilter] = useState<string>('all');

  // Instructions / start confirmation
  const [instructionSkill, setInstructionSkill] = useState<AssessmentSkillRecord | null>(null);
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState<string | null>(null);

  // Active assessment detail + draft answers
  const [activeAssessment, setActiveAssessment] = useState<SkillAssessmentDetail | null>(null);
  const [drafts, setDrafts] = useState<DraftAnswerMap>({});
  const [openingId, setOpeningId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [retryingId, setRetryingId] = useState<string | null>(null);
  const [refreshingDetail, setRefreshingDetail] = useState(false);

  // Feedback banners
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);

  // Synchronous locks, generation counters, and live refs to prevent races & stale closures
  const startInFlightRef = useRef(false);
  const submitInFlightRef = useRef(false);
  const retryInFlightRef = useRef(false);
  const pollInFlightRef = useRef(false);
  const refreshInFlightRef = useRef(false);
  const pollAbortRef = useRef<AbortController | null>(null);
  const refreshAbortRef = useRef<AbortController | null>(null);
  const selectionGenRef = useRef(0);
  const dashboardGenRef = useRef(0);
  const modeRef = useRef<PageMode>('dashboard');
  const draftsRef = useRef<DraftAnswerMap>({});
  const activeAssessmentRef = useRef<SkillAssessmentDetail | null>(null);
  const prevStudentIdRef = useRef<string | null>(studentId);
  const mountedRef = useRef(true);

  modeRef.current = mode;
  activeAssessmentRef.current = activeAssessment;

  const abortDetailRequests = useCallback(() => {
    pollAbortRef.current?.abort();
    pollAbortRef.current = null;
    refreshAbortRef.current?.abort();
    refreshAbortRef.current = null;
    pollInFlightRef.current = false;
    refreshInFlightRef.current = false;
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      abortDetailRequests();
    };
  }, [abortDetailRequests]);

  // Reset in-memory view state immediately if authenticated student changes
  useEffect(() => {
    if (prevStudentIdRef.current !== studentId) {
      prevStudentIdRef.current = studentId;
      selectionGenRef.current += 1;
      dashboardGenRef.current += 1;
      abortDetailRequests();
      modeRef.current = 'dashboard';
      draftsRef.current = {};
      activeAssessmentRef.current = null;
      setMode('dashboard');
      setActiveAssessment(null);
      setDrafts({});
      setInstructionSkill(null);
      setSkills([]);
      setAssessments([]);
      setActionError(null);
      setActionNotice(null);
      setStartError(null);
      setRefreshingDetail(false);
      setOpeningId(null);
      setRetryingId(null);
    }
  }, [studentId, abortDetailRequests]);

  const loadDashboardData = useCallback(
    async (options?: { silent?: boolean }) => {
      if (!accessToken) return;
      const reqGen = ++dashboardGenRef.current;
      if (!options?.silent) {
        setLoadingDashboard(true);
      }
      setDashboardError(null);
      try {
        const [loadedSkills, loadedAssessments] = await Promise.all([
          listAssessmentSkills(accessToken),
          listAssessments(accessToken),
        ]);
        if (!mountedRef.current || reqGen !== dashboardGenRef.current) return;
        setSkills(loadedSkills);
        setAssessments(loadedAssessments);
      } catch (err) {
        if (!mountedRef.current || reqGen !== dashboardGenRef.current) return;
        setDashboardError(
          formatApiErrorMessage(err, 'Unable to load skill assessments right now.'),
        );
      } finally {
        if (mountedRef.current && reqGen === dashboardGenRef.current && !options?.silent) {
          setLoadingDashboard(false);
        }
      }
    },
    [accessToken],
  );

  useEffect(() => {
    void loadDashboardData();
  }, [loadDashboardData]);

  // Helper to hydrate an assessment detail into the right view mode
  const applyAssessmentDetail = useCallback(
    (detail: SkillAssessmentDetail) => {
      activeAssessmentRef.current = detail;
      setActiveAssessment(detail);

      if (detail.status === 'completed' || detail.status === 'failed') {
        if (studentId) {
          clearDraftFromSession(studentId, detail.id);
        }
        draftsRef.current = {};
        setDrafts({});
        modeRef.current = 'result';
        setMode('result');
        return;
      }

      if (detail.status === 'evaluating') {
        if (studentId) {
          clearDraftFromSession(studentId, detail.id);
        }
        draftsRef.current = {};
        setDrafts({});
        const nextMode: PageMode = modeRef.current === 'result' ? 'result' : 'attempt';
        modeRef.current = nextMode;
        setMode(nextMode);
        return;
      }

      // in_progress
      if (detail.answers.length > 0) {
        const seeded = createDraftMapFromAnswers(detail.answers);
        draftsRef.current = seeded;
        setDrafts(seeded);
      } else if (studentId) {
        const saved = loadDraftFromSession(studentId, detail.id, getQuestionIdSet(detail));
        draftsRef.current = saved ?? {};
        setDrafts(draftsRef.current);
      } else {
        draftsRef.current = {};
        setDrafts({});
      }
      modeRef.current = 'attempt';
      setMode('attempt');
    },
    [studentId],
  );

  // Bounded, AbortController-backed polling while active assessment is evaluating
  const activeAssessmentId = activeAssessment?.id ?? null;
  const activeAssessmentStatus = activeAssessment?.status ?? null;

  useEffect(() => {
    if (!accessToken || !activeAssessmentId || activeAssessmentStatus !== 'evaluating') {
      return;
    }
    if (mode === 'dashboard') return;

    const pollGen = selectionGenRef.current;
    const startedAt = Date.now();
    let attempts = 0;
    let consecutiveErrors = 0;
    let timeoutId: number | null = null;
    let cancelled = false;

    const clearScheduledPoll = () => {
      if (timeoutId !== null) {
        window.clearTimeout(timeoutId);
        timeoutId = null;
      }
    };

    const scheduleNextPoll = (delayMs: number) => {
      clearScheduledPoll();
      if (cancelled || document.hidden) return;
      if (attempts >= POLL_MAX_ATTEMPTS || Date.now() - startedAt >= POLL_MAX_DURATION_MS) {
        setActionNotice(
          'Automatic status checks paused after several attempts. Use Refresh Status whenever you are ready.',
        );
        return;
      }
      timeoutId = window.setTimeout(() => {
        timeoutId = null;
        void runPollTick();
      }, delayMs);
    };

    const isStalePoll = (): boolean =>
      cancelled ||
      !mountedRef.current ||
      pollGen !== selectionGenRef.current ||
      modeRef.current === 'dashboard';

    const runPollTick = async () => {
      if (isStalePoll() || document.hidden) return;

      if (
        pollInFlightRef.current ||
        refreshInFlightRef.current ||
        submitInFlightRef.current ||
        retryInFlightRef.current
      ) {
        scheduleNextPoll(POLL_INITIAL_DELAY_MS);
        return;
      }

      if (attempts >= POLL_MAX_ATTEMPTS || Date.now() - startedAt >= POLL_MAX_DURATION_MS) {
        setActionNotice(
          'Automatic status checks paused after several attempts. Use Refresh Status whenever you are ready.',
        );
        return;
      }

      attempts += 1;
      pollInFlightRef.current = true;
      const controller = new AbortController();
      pollAbortRef.current = controller;

      try {
        const latest = await getAssessmentDetail(accessToken, activeAssessmentId, {
          signal: controller.signal,
        });
        consecutiveErrors = 0;
        if (isStalePoll()) {
          return;
        }
        if (latest.status !== 'evaluating') {
          applyAssessmentDetail(latest);
          void loadDashboardData({ silent: true });
          return;
        }
        activeAssessmentRef.current = latest;
        setActiveAssessment(latest);
        scheduleNextPoll(POLL_INITIAL_DELAY_MS);
      } catch (err) {
        if (isAbortError(err) || isStalePoll()) return;
        consecutiveErrors += 1;
        const backoffDelay = Math.min(
          POLL_MAX_DELAY_MS,
          POLL_INITIAL_DELAY_MS * Math.pow(2, consecutiveErrors),
        );
        scheduleNextPoll(backoffDelay);
      } finally {
        if (pollAbortRef.current === controller) {
          pollAbortRef.current = null;
        }
        pollInFlightRef.current = false;
      }
    };

    const handleVisibilityChange = () => {
      if (document.hidden) {
        clearScheduledPoll();
        pollAbortRef.current?.abort();
        pollAbortRef.current = null;
        pollInFlightRef.current = false;
      } else {
        scheduleNextPoll(POLL_INITIAL_DELAY_MS);
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    scheduleNextPoll(POLL_INITIAL_DELAY_MS);

    return () => {
      cancelled = true;
      clearScheduledPoll();
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      pollAbortRef.current?.abort();
      pollAbortRef.current = null;
      pollInFlightRef.current = false;
    };
  }, [accessToken, activeAssessmentId, activeAssessmentStatus, mode, applyAssessmentDetail, loadDashboardData]);

  const handleOpenInstructions = (skill: AssessmentSkillRecord) => {
    setStartError(null);
    setActionError(null);
    setActionNotice(null);
    setInstructionSkill(skill);
  };

  const handleStartNewAttemptBySkillId = (skillId: string) => {
    const matched = skills.find((s) => s.id === skillId);
    if (matched) {
      handleOpenInstructions(matched);
    } else {
      handleBackToDashboard();
    }
  };

  const handleConfirmStart = async () => {
    if (!accessToken || !instructionSkill || startInFlightRef.current) return;
    startInFlightRef.current = true;
    abortDetailRequests();
    const reqGen = ++selectionGenRef.current;
    setStarting(true);
    setStartError(null);
    setActionError(null);
    setActionNotice(null);

    try {
      const created = await createAssessment(
        accessToken,
        instructionSkill.id as AssessmentSkillId,
      );
      if (!mountedRef.current || reqGen !== selectionGenRef.current) return;
      setInstructionSkill(null);
      if (studentId) {
        clearDraftFromSession(studentId, created.id);
      }
      draftsRef.current = {};
      setDrafts({});
      applyAssessmentDetail(created);
      void loadDashboardData({ silent: true });
    } catch (err) {
      if (!mountedRef.current || reqGen !== selectionGenRef.current) return;
      setStartError(
        formatApiErrorMessage(err, 'Could not start the assessment. Please try again.'),
      );
    } finally {
      startInFlightRef.current = false;
      if (mountedRef.current) {
        setStarting(false);
      }
    }
  };

  const handleOpenAttemptById = async (assessmentId: string) => {
    if (!accessToken || openingId) return;
    abortDetailRequests();
    const reqGen = ++selectionGenRef.current;
    setOpeningId(assessmentId);
    setActionError(null);
    setActionNotice(null);

    try {
      const detail = await getAssessmentDetail(accessToken, assessmentId);
      if (!mountedRef.current || reqGen !== selectionGenRef.current) return;
      applyAssessmentDetail(detail);
    } catch (err) {
      if (!mountedRef.current || reqGen !== selectionGenRef.current) return;
      setActionError(
        formatApiErrorMessage(err, 'Unable to load the selected assessment attempt.'),
      );
    } finally {
      if (mountedRef.current) {
        setOpeningId(null);
      }
    }
  };

  const handleChangeDraft = useCallback(
    (
      questionId: string,
      next: { selected_option_id?: string | null; response_text?: string },
    ) => {
      const prev = draftsRef.current;
      const current = prev[questionId] ?? { selected_option_id: null, response_text: '' };
      const updated: DraftAnswerMap = {
        ...prev,
        [questionId]: {
          selected_option_id:
            next.selected_option_id !== undefined
              ? next.selected_option_id
              : current.selected_option_id,
          response_text:
            next.response_text !== undefined ? next.response_text : current.response_text,
        },
      };
      draftsRef.current = updated;
      setDrafts(updated);

      const currentAssessment = activeAssessmentRef.current;
      if (studentId && currentAssessment && currentAssessment.status === 'in_progress') {
        saveDraftToSession(
          studentId,
          currentAssessment.id,
          updated,
          getQuestionIdSet(currentAssessment),
        );
      }
    },
    [studentId],
  );

  const handleRefreshActiveDetail = async () => {
    const currentAssessment = activeAssessmentRef.current;
    if (!accessToken || !currentAssessment || refreshInFlightRef.current) return;

    // Cancel any in-flight automatic poll so manual refresh cannot race with it
    pollAbortRef.current?.abort();
    pollAbortRef.current = null;
    pollInFlightRef.current = false;

    const reqGen = selectionGenRef.current;
    const controller = new AbortController();
    refreshAbortRef.current = controller;
    refreshInFlightRef.current = true;
    setRefreshingDetail(true);
    setActionError(null);

    try {
      const latest = await getAssessmentDetail(accessToken, currentAssessment.id, {
        signal: controller.signal,
      });
      if (!mountedRef.current || reqGen !== selectionGenRef.current || modeRef.current === 'dashboard') {
        return;
      }
      applyAssessmentDetail(latest);
      if (latest.status !== 'evaluating') {
        void loadDashboardData({ silent: true });
      }
    } catch (err) {
      if (
        isAbortError(err) ||
        !mountedRef.current ||
        reqGen !== selectionGenRef.current ||
        modeRef.current === 'dashboard'
      ) {
        return;
      }
      setActionError(
        formatApiErrorMessage(err, 'Unable to refresh assessment status right now.'),
      );
    } finally {
      if (refreshAbortRef.current === controller) {
        refreshAbortRef.current = null;
      }
      refreshInFlightRef.current = false;
      if (mountedRef.current) {
        setRefreshingDetail(false);
      }
    }
  };

  const handleSubmitConfirmed = async () => {
    const currentAssessment = activeAssessmentRef.current;
    if (!accessToken || !currentAssessment || submitInFlightRef.current) return;

    const currentDrafts = draftsRef.current;
    const validationErrors = validateAllDraftAnswers(currentAssessment.questions, currentDrafts);
    if (Object.keys(validationErrors).length > 0) {
      setActionError('Please complete all 10 questions within the character limit before submitting.');
      return;
    }

    abortDetailRequests();
    const reqGen = selectionGenRef.current;
    submitInFlightRef.current = true;
    setSubmitting(true);
    setActionError(null);
    setActionNotice(null);

    const payload = buildSubmissionPayload(currentAssessment.questions, currentDrafts);

    try {
      const completed = await submitAssessment(accessToken, currentAssessment.id, payload);
      if (!mountedRef.current) return;
      if (studentId) {
        clearDraftFromSession(studentId, currentAssessment.id);
      }
      void loadDashboardData({ silent: true });
      if (reqGen !== selectionGenRef.current || modeRef.current === 'dashboard') return;
      applyAssessmentDetail(completed);
      if (completed.status === 'completed') {
        setActionNotice('Assessment evaluated successfully. Review your results below.');
      }
    } catch (err) {
      if (!mountedRef.current) return;
      const message = formatApiErrorMessage(
        err,
        'Submission could not be completed. Please try again.',
      );

      // Re-sync with authoritative server state so failed/evaluating/completed attempts show accurately
      try {
        const synced = await getAssessmentDetail(accessToken, currentAssessment.id);
        if (!mountedRef.current) return;
        void loadDashboardData({ silent: true });
        if (reqGen === selectionGenRef.current && modeRef.current !== 'dashboard') {
          if (synced.status !== 'in_progress' || synced.answers.length === 10) {
            applyAssessmentDetail(synced);
          }
        }
      } catch {
        // Keep current view and preserve draft if server cannot be reached
      }

      if (reqGen === selectionGenRef.current) {
        setActionError(message);
      }
    } finally {
      submitInFlightRef.current = false;
      if (mountedRef.current) {
        setSubmitting(false);
      }
    }
  };

  const handleRetryEvaluation = async (assessmentId: string) => {
    if (!accessToken || retryInFlightRef.current) return;
    abortDetailRequests();
    const reqGen = selectionGenRef.current;
    retryInFlightRef.current = true;
    setRetryingId(assessmentId);
    setActionError(null);
    setActionNotice(null);

    try {
      const updated = await retryAssessmentEvaluation(accessToken, assessmentId);
      if (!mountedRef.current) return;
      if (studentId) {
        clearDraftFromSession(studentId, assessmentId);
      }
      void loadDashboardData({ silent: true });
      if (reqGen !== selectionGenRef.current) return;
      applyAssessmentDetail(updated);
      if (updated.status === 'completed') {
        setActionNotice('Evaluation completed using your preserved submitted answers.');
      }
    } catch (err) {
      if (!mountedRef.current) return;
      const message = formatApiErrorMessage(
        err,
        'Unable to retry evaluation right now. Your submitted answers remain preserved.',
      );
      try {
        const synced = await getAssessmentDetail(accessToken, assessmentId);
        if (!mountedRef.current) return;
        void loadDashboardData({ silent: true });
        if (
          reqGen === selectionGenRef.current &&
          (modeRef.current !== 'dashboard' || synced.status !== 'failed')
        ) {
          applyAssessmentDetail(synced);
        }
      } catch {
        // Preserve current screen and error message on network failure
      }
      if (reqGen === selectionGenRef.current) {
        setActionError(message);
      }
    } finally {
      retryInFlightRef.current = false;
      if (mountedRef.current) {
        setRetryingId(null);
      }
    }
  };

  const handleBackToDashboard = () => {
    selectionGenRef.current += 1;
    abortDetailRequests();
    modeRef.current = 'dashboard';
    activeAssessmentRef.current = null;
    draftsRef.current = {};
    setRefreshingDetail(false);
    setActionError(null);
    setActionNotice(null);
    setMode('dashboard');
    setActiveAssessment(null);
    setDrafts({});
    void loadDashboardData({ silent: true });
  };

  // Summary metrics derived strictly from backend records (zero score fabrication)
  const completedCount = assessments.filter((a) => a.status === 'completed').length;
  const failedCount = assessments.filter((a) => a.status === 'failed').length;
  const skillsAssessedCount = skills.filter((s) => s.completed_count > 0).length;

  const breadcrumbLabel =
    mode === 'attempt'
      ? 'Skill Assessments / Attempt'
      : mode === 'result'
        ? 'Skill Assessments / Results'
        : 'Skill Assessments';

  return (
    <DashboardShell title="Skill Assessments" breadcrumb={breadcrumbLabel}>
      <div className="space-y-8">
        {/* Global Status Banners */}
        {actionError && mode === 'dashboard' && (
          <div
            role="alert"
            className="p-4 rounded-xl border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/30 flex items-start justify-between gap-3"
          >
            <div className="flex items-start gap-2.5 text-sm text-red-900 dark:text-red-200">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600 dark:text-red-400" aria-hidden="true" />
              <p>{actionError}</p>
            </div>
            <button
              type="button"
              onClick={() => setActionError(null)}
              aria-label="Dismiss error"
              className="inline-flex items-center justify-center min-w-[44px] min-h-[44px] -m-2 text-red-700 dark:text-red-300 hover:text-red-900 cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {actionNotice && (
          <div
            role="status"
            className="p-4 rounded-xl border border-[#14B8A6]/40 bg-[#14B8A6]/10 flex items-start justify-between gap-3"
          >
            <div className="flex items-start gap-2.5 text-sm text-[#172554] dark:text-teal-100">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-[#14B8A6]" aria-hidden="true" />
              <p>{actionNotice}</p>
            </div>
            <button
              type="button"
              onClick={() => setActionNotice(null)}
              aria-label="Dismiss notice"
              className="inline-flex items-center justify-center min-w-[44px] min-h-[44px] -m-2 text-[#334155] dark:text-slate-300 hover:text-[#172554] cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Instructions Modal (shown before creating an attempt) */}
        {instructionSkill && (
          <AssessmentInstructionsModal
            skill={instructionSkill}
            starting={starting}
            error={startError}
            onCancel={() => {
              if (!starting) {
                setInstructionSkill(null);
                setStartError(null);
              }
            }}
            onConfirmStart={() => void handleConfirmStart()}
          />
        )}

        {/* View 1: Active Assessment Runner */}
        {mode === 'attempt' && activeAssessment && (
          <AssessmentRunnerView
            assessment={activeAssessment}
            drafts={drafts}
            onChangeDraft={handleChangeDraft}
            submitting={submitting}
            retrying={retryingId === activeAssessment.id}
            refreshing={refreshingDetail}
            error={actionError}
            onDismissError={() => setActionError(null)}
            onBackToDashboard={handleBackToDashboard}
            onSubmitConfirmed={() => void handleSubmitConfirmed()}
            onResumeSavedSubmission={() => void handleRetryEvaluation(activeAssessment.id)}
            onRefreshStatus={() => void handleRefreshActiveDetail()}
          />
        )}

        {/* View 2: Results / Failed Retry / Evaluating View */}
        {mode === 'result' && activeAssessment && (
          <AssessmentResultsView
            assessment={activeAssessment}
            retrying={retryingId === activeAssessment.id}
            refreshing={refreshingDetail}
            error={actionError}
            onBackToDashboard={handleBackToDashboard}
            onRetryEvaluation={(id) => void handleRetryEvaluation(id)}
            onRefreshStatus={() => void handleRefreshActiveDetail()}
            onStartNewAttempt={handleStartNewAttemptBySkillId}
          />
        )}

        {/* View 3: Skill Assessment Dashboard */}
        {mode === 'dashboard' && (
          <>
            {/* Page Header */}
            <section className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-slate-200 dark:border-slate-800">
              <div className="space-y-1.5">
                <p className="text-xs font-medium text-[#6D5AE6] dark:text-[#C4BAFF]">
                  {INTERNAL_DIAGNOSTIC_LABEL}
                </p>
                <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#172554] dark:text-white">
                  Technical Skill Diagnostics
                </h2>
                <p className="text-sm text-[#334155] dark:text-slate-400 max-w-2xl leading-relaxed">
                  Measure core engineering fundamentals across five curated 10-question assessments
                  (7 MCQs + 3 descriptive responses, 100 marks total). Scores are calculated strictly
                  on the server.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void loadDashboardData()}
                disabled={loadingDashboard}
                className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-[#172554] dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer disabled:opacity-60 shrink-0 whitespace-nowrap"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${loadingDashboard ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
                <span>Refresh</span>
              </button>
            </section>

            {/* Load Error */}
            {dashboardError && (
              <div
                role="alert"
                className="p-4 rounded-xl border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="flex items-start gap-2.5 text-sm text-red-900 dark:text-red-200">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600 dark:text-red-400" aria-hidden="true" />
                  <p>{dashboardError}</p>
                </div>
                <button
                  type="button"
                  onClick={() => void loadDashboardData()}
                  className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-4 rounded-lg border border-red-400 dark:border-red-700 text-xs font-semibold text-red-900 dark:text-red-200 cursor-pointer shrink-0"
                >
                  <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Try Again</span>
                </button>
              </div>
            )}

            {/* Summary Strip (strictly from backend counts) */}
            <section
              aria-label="Assessment overview"
              className="grid grid-cols-1 sm:grid-cols-3 gap-5"
            >
              <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] space-y-1.5">
                <p className="text-xs font-medium text-[#334155] dark:text-slate-400">
                  Skills Assessed
                </p>
                <p className="font-mono text-2xl font-semibold text-[#172554] dark:text-white tabular-nums">
                  {loadingDashboard || skills.length === 0
                    ? '—'
                    : `${skillsAssessedCount} / ${skills.length}`}
                </p>
                <p className="text-xs text-[#334155] dark:text-slate-400">
                  {skills.length === 0 && !loadingDashboard
                    ? 'No active skills returned'
                    : 'With at least one completed attempt'}
                </p>
              </div>

              <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] space-y-1.5">
                <p className="text-xs font-medium text-[#334155] dark:text-slate-400">
                  Completed Attempts
                </p>
                <p className="font-mono text-2xl font-semibold text-[#172554] dark:text-white tabular-nums">
                  {loadingDashboard ? '—' : completedCount}
                </p>
                <p className="text-xs text-[#334155] dark:text-slate-400">
                  {assessments.length} total recorded attempts
                </p>
              </div>

              <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] space-y-1.5">
                <p className="text-xs font-medium text-[#334155] dark:text-slate-400">
                  Needs Attention
                </p>
                <p className="font-mono text-2xl font-semibold text-[#172554] dark:text-white tabular-nums">
                  {loadingDashboard ? '—' : failedCount}
                </p>
                <p className="text-xs text-[#334155] dark:text-slate-400">
                  {failedCount > 0
                    ? 'Failed evaluations ready to retry'
                    : 'No failed evaluations'}
                </p>
              </div>
            </section>

            {/* Five Approved Skills Grid */}
            <section className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-display text-lg font-semibold text-[#172554] dark:text-white">
                  Available Assessments ({loadingDashboard ? '…' : skills.length})
                </h3>
                <span className="inline-flex items-center gap-1.5 text-xs text-[#334155] dark:text-slate-400">
                  <ShieldCheck className="w-3.5 h-3.5 text-[#14B8A6]" aria-hidden="true" />
                  <span>10 questions · 100 marks · Server-scored</span>
                </span>
              </div>

              {loadingDashboard ? (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                  {[1, 2, 3, 4, 5].map((idx) => (
                    <div
                      key={idx}
                      className="p-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] animate-pulse space-y-4"
                    >
                      <div className="h-3 bg-slate-200 dark:bg-slate-800 rounded w-1/3" />
                      <div className="h-5 bg-slate-200 dark:bg-slate-800 rounded w-3/4" />
                      <div className="h-12 bg-slate-200 dark:bg-slate-800 rounded w-full" />
                      <div className="h-10 bg-slate-200 dark:bg-slate-800 rounded w-full" />
                    </div>
                  ))}
                </div>
              ) : skills.length === 0 ? (
                <div className="p-10 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] text-center space-y-2">
                  <ClipboardCheck
                    className="w-8 h-8 mx-auto text-slate-400 dark:text-slate-500"
                    aria-hidden="true"
                  />
                  <p className="text-sm font-medium text-[#172554] dark:text-white">
                    No active assessment skills available
                  </p>
                  <p className="text-xs text-[#334155] dark:text-slate-400">
                    Refresh the page or verify your Supabase connection in Connectivity Test.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                  {skills.map((skill) => {
                    const bestSummary = getBestCompletedSummaryForSkill(assessments, skill.id);
                    const latestSummary = getLatestSummaryForSkill(assessments, skill.id);
                    const proficiency = getProficiencyDisplay(bestSummary?.proficiency_band);
                    const latestStatus = latestSummary
                      ? getStatusDisplay(latestSummary.status)
                      : null;
                    const bestScoreRatio =
                      typeof skill.best_score === 'number'
                        ? Math.min(1, Math.max(0, skill.best_score / 100))
                        : 0;
                    const isOpeningLatest =
                      latestSummary !== null && openingId === latestSummary.id;
                    const isRetryingLatest =
                      latestSummary !== null && retryingId === latestSummary.id;

                    return (
                      <article
                        key={skill.id}
                        className="p-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] flex flex-col justify-between gap-5"
                      >
                        <div className="space-y-3">
                          <div className="text-xs text-[#334155] dark:text-slate-400 flex flex-wrap items-center gap-1.5">
                            <span>{skill.category}</span>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums">100 marks</span>
                          </div>
                          <h4 className="font-display text-lg font-semibold text-[#172554] dark:text-white">
                            {skill.name}
                          </h4>
                          <p className="text-xs sm:text-sm text-[#334155] dark:text-slate-400 leading-relaxed">
                            {skill.description}
                          </p>
                        </div>

                        <div className="space-y-4">
                          {/* Previous Attempt & Proficiency Summary */}
                          <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
                            <div className="flex items-center justify-between text-xs">
                              <span className="text-[#334155] dark:text-slate-400">
                                Best proficiency
                              </span>
                              <span className={`font-semibold ${proficiency.textClass}`}>
                                {proficiency.label}
                              </span>
                            </div>

                            {typeof skill.best_score === 'number' && (
                              <div className="space-y-1.5">
                                <div className="h-1.5 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                                  <div
                                    className={`h-full ${proficiency.barClass} origin-left`}
                                    style={{ transform: `scaleX(${bestScoreRatio})` }}
                                  />
                                </div>
                                <div className="flex items-center justify-between text-xs text-[#334155] dark:text-slate-400 tabular-nums">
                                  <span>Best score</span>
                                  <span className="font-mono font-semibold text-[#172554] dark:text-white">
                                    {skill.best_score} / 100
                                  </span>
                                </div>
                              </div>
                            )}

                            <div className="text-xs text-[#334155] dark:text-slate-400 flex flex-wrap items-center justify-between gap-2 tabular-nums">
                              <span>
                                {skill.attempts_count === 0
                                  ? 'No previous attempts'
                                  : `${skill.attempts_count} attempt${
                                      skill.attempts_count === 1 ? '' : 's'
                                    } · ${skill.completed_count} completed`}
                              </span>
                              {latestSummary && latestStatus && (
                                <span className={`font-medium ${latestStatus.textClass}`}>
                                  {latestStatus.label} · {formatAssessmentDate(latestSummary.created_at)}
                                </span>
                              )}
                            </div>
                          </div>

                          {/* Actions */}
                          <div className="flex flex-col gap-2">
                            <button
                              type="button"
                              onClick={() => handleOpenInstructions(skill)}
                              disabled={starting || Boolean(openingId) || Boolean(retryingId)}
                              className="w-full inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2 rounded-lg bg-[#6D5AE6] hover:bg-[#5B48D6] text-white text-sm font-semibold transition-colors cursor-pointer disabled:opacity-50"
                            >
                              <span>
                                {skill.attempts_count > 0 ? 'Start New Assessment' : 'Start Assessment'}
                              </span>
                              <ArrowRight className="w-4 h-4" aria-hidden="true" />
                            </button>

                            {latestSummary && latestSummary.status === 'in_progress' && (
                              <button
                                type="button"
                                onClick={() => void handleOpenAttemptById(latestSummary.id)}
                                disabled={Boolean(openingId) || Boolean(retryingId)}
                                className="w-full inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-[#172554] dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer disabled:opacity-50"
                              >
                                {isOpeningLatest ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                                ) : (
                                  <Play className="w-3.5 h-3.5" aria-hidden="true" />
                                )}
                                <span>Continue Attempt #{latestSummary.attempt_number}</span>
                              </button>
                            )}

                            {latestSummary && latestSummary.status === 'evaluating' && (
                              <button
                                type="button"
                                onClick={() => void handleOpenAttemptById(latestSummary.id)}
                                disabled={Boolean(openingId) || Boolean(retryingId)}
                                className="w-full inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2 rounded-lg border border-[#6D5AE6]/40 bg-[#6D5AE6]/8 text-xs font-semibold text-[#5B48D6] dark:text-[#C4BAFF] cursor-pointer disabled:opacity-50"
                              >
                                {isOpeningLatest ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                                ) : (
                                  <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                                )}
                                <span>Check Evaluating Status</span>
                              </button>
                            )}

                            {latestSummary && latestSummary.status === 'failed' && (
                              <button
                                type="button"
                                onClick={() => void handleRetryEvaluation(latestSummary.id)}
                                disabled={Boolean(openingId) || Boolean(retryingId)}
                                className="w-full inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2 rounded-lg border border-[#F59E0B]/50 bg-[#F59E0B]/10 text-xs font-semibold text-[#B45309] dark:text-[#FBBF24] hover:bg-[#F59E0B]/20 transition-colors cursor-pointer disabled:opacity-50"
                              >
                                {isRetryingLatest ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                                ) : (
                                  <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                                )}
                                <span>
                                  {isRetryingLatest
                                    ? 'Retrying Evaluation…'
                                    : `Retry Failed Attempt #${latestSummary.attempt_number}`}
                                </span>
                              </button>
                            )}
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Assessment History */}
            <AssessmentHistoryTable
              skills={skills}
              assessments={assessments}
              selectedSkillFilter={historyFilter}
              onChangeSkillFilter={setHistoryFilter}
              loading={loadingDashboard}
              retryingId={retryingId}
              openingId={openingId}
              onOpenAttempt={(summary) => void handleOpenAttemptById(summary.id)}
              onRetryAttempt={(id) => void handleRetryEvaluation(id)}
            />
          </>
        )}
      </div>
    </DashboardShell>
  );
}
