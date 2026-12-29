import { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Loader2,
  RefreshCw,
  Send,
  ShieldCheck,
} from 'lucide-react';
import type { SkillAssessmentDetail } from '../../../shared/types.ts';
import {
  DESCRIPTIVE_MAX_CHARS,
  INTERNAL_DIAGNOSTIC_LABEL,
  formatDifficultyLabel,
  validateAllDraftAnswers,
  validateDraftAnswer,
  type DraftAnswerMap,
} from '../../lib/assessmentPresentation.ts';
import { useModalFocusTrap } from './useModalFocusTrap.ts';

interface SubmitConfirmDialogProps {
  answeredCount: number;
  totalCount: number;
  mcqAnsweredCount: number;
  mcqTotalCount: number;
  descAnsweredCount: number;
  descTotalCount: number;
  submitting: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

function SubmitConfirmDialog({
  answeredCount,
  totalCount,
  mcqAnsweredCount,
  mcqTotalCount,
  descAnsweredCount,
  descTotalCount,
  submitting,
  onCancel,
  onConfirm,
}: SubmitConfirmDialogProps) {
  const dialogRef = useRef<HTMLDivElement>(null);

  useModalFocusTrap({
    containerRef: dialogRef,
    onEscape: onCancel,
    disableEscape: submitting,
  });

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="submit-confirm-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#172554]/60 backdrop-blur-xs"
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        className="w-full max-w-md p-6 rounded-xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 shadow-xl space-y-5 outline-none"
      >
        <div className="space-y-2">
          <p className="text-xs font-medium text-[#6D5AE6] dark:text-[#C4BAFF]">
            {INTERNAL_DIAGNOSTIC_LABEL}
          </p>
          <h3
            id="submit-confirm-title"
            className="font-display text-xl font-bold text-[#172554] dark:text-white"
          >
            Submit Assessment for Evaluation?
          </h3>
          <p className="text-sm text-[#334155] dark:text-slate-300 leading-relaxed">
            Once submitted, your answers are locked permanently and cannot be edited. Multiple-choice
            items are scored immediately on the server and descriptive responses are evaluated
            against fixed criteria.
          </p>
        </div>

        <div className="grid grid-cols-3 gap-3 p-3.5 rounded-xl bg-[#F8FAFC] dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 text-center">
          <div>
            <p className="text-xs text-[#334155] dark:text-slate-400">Answered</p>
            <p className="font-mono text-base font-semibold text-[#172554] dark:text-white tabular-nums">
              {answeredCount}/{totalCount}
            </p>
          </div>
          <div>
            <p className="text-xs text-[#334155] dark:text-slate-400">MCQs</p>
            <p className="font-mono text-base font-semibold text-[#172554] dark:text-white tabular-nums">
              {mcqAnsweredCount}/{mcqTotalCount}
            </p>
          </div>
          <div>
            <p className="text-xs text-[#334155] dark:text-slate-400">Descriptive</p>
            <p className="font-mono text-base font-semibold text-[#172554] dark:text-white tabular-nums">
              {descAnsweredCount}/{descTotalCount}
            </p>
          </div>
        </div>

        <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-3">
          <button
            type="button"
            onClick={onCancel}
            disabled={submitting}
            className="min-h-[44px] px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-sm font-semibold text-[#334155] dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-50"
          >
            Review Answers
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={submitting}
            className="inline-flex items-center justify-center gap-2 min-h-[44px] px-5 py-2 rounded-lg bg-[#6D5AE6] hover:bg-[#5B48D6] text-white text-sm font-semibold transition-colors cursor-pointer disabled:opacity-50"
          >
            {submitting ? (
              <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
            ) : (
              <Send className="w-4 h-4" aria-hidden="true" />
            )}
            <span>Confirm &amp; Submit</span>
          </button>
        </div>
      </div>
    </div>
  );
}

interface AssessmentRunnerViewProps {
  assessment: SkillAssessmentDetail;
  drafts: DraftAnswerMap;
  onChangeDraft: (
    questionId: string,
    next: { selected_option_id?: string | null; response_text?: string },
  ) => void;
  submitting: boolean;
  retrying: boolean;
  refreshing: boolean;
  error: string | null;
  onDismissError: () => void;
  onBackToDashboard: () => void;
  onSubmitConfirmed: () => void;
  onResumeSavedSubmission: () => void;
  onRefreshStatus: () => void;
}

export function AssessmentRunnerView({
  assessment,
  drafts,
  onChangeDraft,
  submitting,
  retrying,
  refreshing,
  error,
  onDismissError,
  onBackToDashboard,
  onSubmitConfirmed,
  onResumeSavedSubmission,
  onRefreshStatus,
}: AssessmentRunnerViewProps) {
  const questions = useMemo(
    () => [...assessment.questions].sort((a, b) => a.question_number - b.question_number),
    [assessment.questions],
  );

  const [currentIndex, setCurrentIndex] = useState(0);
  const [showConfirmModal, setShowConfirmModal] = useState(false);
  const [showValidationErrors, setShowValidationErrors] = useState(false);

  const safeIndex = Math.min(Math.max(0, currentIndex), Math.max(0, questions.length - 1));
  const activeQuestion = questions[safeIndex];

  const allErrors = useMemo(
    () => validateAllDraftAnswers(questions, drafts),
    [questions, drafts],
  );
  const answeredCount = questions.length - Object.keys(allErrors).length;
  const mcqQuestions = questions.filter((q) => q.question_type === 'mcq');
  const descQuestions = questions.filter((q) => q.question_type === 'descriptive');
  const mcqAnsweredCount = mcqQuestions.filter((q) => !allErrors[q.id]).length;
  const descAnsweredCount = descQuestions.filter((q) => !allErrors[q.id]).length;
  const allValid = questions.length === 10 && Object.keys(allErrors).length === 0;
  const progressPct = questions.length > 0 ? Math.round((answeredCount / questions.length) * 100) : 0;

  const hasSavedFullSubmission =
    assessment.status === 'in_progress' && assessment.answers.length === questions.length && questions.length === 10;
  const hasSavedPartialSubmission =
    assessment.status === 'in_progress' &&
    assessment.answers.length > 0 &&
    assessment.answers.length < questions.length;

  const handleOpenSubmitConfirm = () => {
    onDismissError();
    if (!allValid) {
      setShowValidationErrors(true);
      const firstInvalidIdx = questions.findIndex((q) => Boolean(allErrors[q.id]));
      if (firstInvalidIdx >= 0) {
        setCurrentIndex(firstInvalidIdx);
      }
      return;
    }
    setShowConfirmModal(true);
  };

  const handleConfirmSubmit = () => {
    setShowConfirmModal(false);
    onSubmitConfirmed();
  };

  // Dedicated Evaluating State
  if (assessment.status === 'evaluating') {
    return (
      <div className="max-w-2xl mx-auto py-8 space-y-6">
        <div className="p-8 rounded-xl border border-[#6D5AE6]/30 bg-white dark:bg-[#0F172A] text-center space-y-5">
          <div className="w-12 h-12 mx-auto rounded-xl bg-[#6D5AE6]/10 dark:bg-[#6D5AE6]/20 flex items-center justify-center">
            <Loader2 className="w-6 h-6 text-[#6D5AE6] dark:text-[#C4BAFF] animate-spin" aria-hidden="true" />
          </div>
          <div className="space-y-2">
            <p className="text-xs font-medium text-[#6D5AE6] dark:text-[#C4BAFF]">
              {INTERNAL_DIAGNOSTIC_LABEL} · Attempt {assessment.attempt_number}
            </p>
            <h2 className="font-display text-2xl font-bold text-[#172554] dark:text-white">
              Evaluating Your Responses
            </h2>
            <p className="text-sm text-[#334155] dark:text-slate-300 max-w-md mx-auto leading-relaxed">
              Your 10 submitted answers are locked safely. Multiple-choice items are checked
              deterministically and descriptive answers are being reviewed against fixed criteria.
              This screen updates automatically once evaluation completes.
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <button
              type="button"
              onClick={onRefreshStatus}
              disabled={refreshing}
              className="inline-flex items-center justify-center gap-2 min-h-[44px] px-5 py-2 rounded-lg bg-[#172554] dark:bg-[#6D5AE6] hover:bg-[#1E3A8A] dark:hover:bg-[#5B48D6] text-white text-sm font-semibold transition-colors cursor-pointer disabled:opacity-60"
            >
              <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
              <span>{refreshing ? 'Checking Status…' : 'Refresh Status'}</span>
            </button>
            <button
              type="button"
              onClick={onBackToDashboard}
              disabled={refreshing}
              className="inline-flex items-center justify-center gap-2 min-h-[44px] px-5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-semibold text-[#172554] dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer disabled:opacity-60"
            >
              <ArrowLeft className="w-4 h-4" aria-hidden="true" />
              <span>Back to Assessments</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Recovery State: All 10 answers already persisted while status remained in_progress
  if (hasSavedFullSubmission) {
    return (
      <div className="max-w-2xl mx-auto py-8 space-y-6">
        <div className="p-7 rounded-xl border border-[#F59E0B]/40 bg-white dark:bg-[#0F172A] space-y-5">
          <div className="space-y-2">
            <p className="text-xs font-medium text-[#B45309] dark:text-[#FBBF24]">
              {INTERNAL_DIAGNOSTIC_LABEL} · Saved Submission Ready
            </p>
            <h2 className="font-display text-xl sm:text-2xl font-bold text-[#172554] dark:text-white">
              Your 10 Answers Are Already Saved
            </h2>
            <p className="text-sm text-[#334155] dark:text-slate-300 leading-relaxed">
              We detected that all 10 responses for{' '}
              <span className="font-semibold text-[#172554] dark:text-white">
                {assessment.skill_name ?? assessment.skill_id}
              </span>{' '}
              (Attempt {assessment.attempt_number}) were saved earlier before evaluation began. Your
              answers cannot be modified, and you can resume evaluation now without creating a new
              attempt.
            </p>
          </div>

          {error && (
            <div
              role="alert"
              className="p-3.5 rounded-xl border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/30 flex items-start gap-2.5 text-sm text-red-900 dark:text-red-200"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600 dark:text-red-400" aria-hidden="true" />
              <p>{error}</p>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={onResumeSavedSubmission}
              disabled={retrying}
              className="inline-flex items-center justify-center gap-2 min-h-[44px] px-5 py-2 rounded-lg bg-[#6D5AE6] hover:bg-[#5B48D6] text-white text-sm font-semibold transition-colors cursor-pointer disabled:opacity-60"
            >
              {retrying ? (
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
              ) : (
                <RefreshCw className="w-4 h-4" aria-hidden="true" />
              )}
              <span>{retrying ? 'Resuming Evaluation…' : 'Resume Evaluation'}</span>
            </button>
            <button
              type="button"
              onClick={onBackToDashboard}
              disabled={retrying}
              className="inline-flex items-center justify-center gap-2 min-h-[44px] px-5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-semibold text-[#172554] dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer disabled:opacity-60"
            >
              <ArrowLeft className="w-4 h-4" aria-hidden="true" />
              <span>Back to Assessments</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Partial corrupted recovery safeguard
  if (hasSavedPartialSubmission) {
    return (
      <div className="max-w-2xl mx-auto py-8 space-y-5">
        <div className="p-7 rounded-xl border border-[#F59E0B]/40 bg-white dark:bg-[#0F172A] space-y-4">
          <div className="flex items-start gap-3">
            <AlertCircle className="w-5 h-5 text-[#B45309] dark:text-[#FBBF24] shrink-0 mt-0.5" aria-hidden="true" />
            <div className="space-y-2">
              <h2 className="font-display text-xl font-bold text-[#172554] dark:text-white">
                Incomplete Saved Submission Detected
              </h2>
              <p className="text-sm text-[#334155] dark:text-slate-300 leading-relaxed">
                Only {assessment.answers.length} of {questions.length} answers were recorded for
                this attempt. To protect assessment integrity, it cannot be submitted or evaluated
                automatically. Please start a new attempt from the dashboard.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onBackToDashboard}
            className="inline-flex items-center gap-2 min-h-[44px] px-4 py-2 rounded-lg bg-[#172554] dark:bg-[#6D5AE6] text-white text-sm font-semibold cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            <span>Back to Assessments</span>
          </button>
        </div>
      </div>
    );
  }

  if (!activeQuestion) {
    return (
      <div className="max-w-2xl mx-auto py-8">
        <div className="p-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] space-y-3 text-center">
          <p className="text-sm font-medium text-[#172554] dark:text-white">
            Assessment questions could not be loaded.
          </p>
          <button
            type="button"
            onClick={onBackToDashboard}
            className="inline-flex items-center gap-2 min-h-[44px] px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-[#172554] dark:text-slate-200 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Back to Assessments</span>
          </button>
        </div>
      </div>
    );
  }

  const activeDraft = drafts[activeQuestion.id] ?? { selected_option_id: null, response_text: '' };
  const activeValidationError = validateDraftAnswer(activeQuestion, activeDraft);
  const descLength = activeDraft.response_text.length;
  const descOverLimit = descLength > DESCRIPTIVE_MAX_CHARS;
  const descNearLimit = !descOverLimit && descLength >= DESCRIPTIVE_MAX_CHARS - 200;

  return (
    <div className="space-y-6">
      {/* Submission Confirmation Dialog */}
      {showConfirmModal && (
        <SubmitConfirmDialog
          answeredCount={answeredCount}
          totalCount={questions.length}
          mcqAnsweredCount={mcqAnsweredCount}
          mcqTotalCount={mcqQuestions.length}
          descAnsweredCount={descAnsweredCount}
          descTotalCount={descQuestions.length}
          submitting={submitting}
          onCancel={() => setShowConfirmModal(false)}
          onConfirm={handleConfirmSubmit}
        />
      )}

      {/* Top Assessment Header */}
      <section className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-slate-200 dark:border-slate-800">
        <div className="space-y-1.5">
          <button
            type="button"
            onClick={onBackToDashboard}
            disabled={submitting}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#6D5AE6] dark:text-[#C4BAFF] hover:underline cursor-pointer disabled:opacity-50"
          >
            <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Back to Assessments (draft preserved)</span>
          </button>
          <h2 className="font-display text-2xl font-bold tracking-tight text-[#172554] dark:text-white">
            {assessment.skill_name ?? assessment.skill_id}
          </h2>
          <p className="text-xs sm:text-sm text-[#334155] dark:text-slate-400 tabular-nums">
            {INTERNAL_DIAGNOSTIC_LABEL} · Attempt {assessment.attempt_number} · 100 marks total
          </p>
        </div>

        <div className="w-full sm:w-56 space-y-1.5 shrink-0">
          <div className="flex items-center justify-between text-xs text-[#334155] dark:text-slate-400 tabular-nums">
            <span>Progress</span>
            <span className="font-mono font-semibold text-[#172554] dark:text-white">
              {answeredCount}/{questions.length} answered ({progressPct}%)
            </span>
          </div>
          <div
            role="progressbar"
            aria-valuenow={progressPct}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label="Assessment completion progress"
            className="h-2 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden"
          >
            <div
              className="h-full bg-[#14B8A6] transition-transform duration-200 origin-left"
              style={{ transform: `scaleX(${progressPct / 100})` }}
            />
          </div>
        </div>
      </section>

      {/* Error Alert */}
      {error && (
        <div
          role="alert"
          className="p-4 rounded-xl border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/30 flex items-start gap-2.5 text-sm text-red-900 dark:text-red-200"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600 dark:text-red-400" aria-hidden="true" />
          <p>{error}</p>
        </div>
      )}

      {/* Main Split Stage: Question Card + Navigator Deck */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Active Question Stage */}
        <article className="lg:col-span-8 p-6 sm:p-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] space-y-6">
          {/* Question Header Metadata (unboxed typography) */}
          <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-slate-100 dark:border-slate-800 text-xs text-[#334155] dark:text-slate-400">
            <span className="font-mono font-semibold text-[#172554] dark:text-white tabular-nums">
              Question {activeQuestion.question_number} of {questions.length}
            </span>
            <span className="tabular-nums">
              {formatDifficultyLabel(activeQuestion.difficulty)} ·{' '}
              {activeQuestion.question_type === 'mcq' ? 'Multiple Choice' : 'Descriptive'} ·{' '}
              {activeQuestion.max_marks} marks
            </span>
          </div>

          {/* Prompt */}
          <p className="text-base sm:text-lg font-medium text-[#172554] dark:text-white leading-relaxed">
            {activeQuestion.prompt}
          </p>

          {/* Answer Input Area */}
          {activeQuestion.question_type === 'mcq' ? (
            <fieldset className="space-y-3" disabled={submitting}>
              <legend className="sr-only">
                Options for question {activeQuestion.question_number}
              </legend>
              {(activeQuestion.options ?? []).map((option) => {
                const selected = activeDraft.selected_option_id === option.id;
                const inputId = `q-${activeQuestion.id}-opt-${option.id}`;
                return (
                  <label
                    key={option.id}
                    htmlFor={inputId}
                    className={`flex items-start gap-3.5 min-h-[52px] p-4 rounded-xl border transition-colors cursor-pointer ${
                      selected
                        ? 'border-[#6D5AE6] bg-[#6D5AE6]/8 dark:bg-[#6D5AE6]/15'
                        : 'border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-900/40 hover:border-slate-300 dark:hover:border-slate-600'
                    }`}
                  >
                    <input
                      id={inputId}
                      type="radio"
                      name={`question-${activeQuestion.id}`}
                      value={option.id}
                      checked={selected}
                      onChange={() =>
                        onChangeDraft(activeQuestion.id, {
                          selected_option_id: option.id,
                          response_text: '',
                        })
                      }
                      className="w-4 h-4 mt-1 accent-[#6D5AE6] shrink-0"
                    />
                    <span className="flex items-start gap-2.5 text-sm sm:text-[15px] text-[#172554] dark:text-slate-100 leading-relaxed">
                      <span className="font-mono font-semibold text-[#6D5AE6] dark:text-[#C4BAFF] uppercase shrink-0">
                        {option.id}.
                      </span>
                      <span>{option.text}</span>
                    </span>
                  </label>
                );
              })}
            </fieldset>
          ) : (
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label
                  htmlFor={`desc-${activeQuestion.id}`}
                  className="text-sm font-medium text-[#172554] dark:text-slate-200"
                >
                  Your written explanation
                </label>
                <span
                  className={`font-mono text-xs tabular-nums ${
                    descOverLimit
                      ? 'text-red-600 dark:text-red-400 font-semibold'
                      : descNearLimit
                        ? 'text-[#B45309] dark:text-[#FBBF24] font-semibold'
                        : 'text-[#334155] dark:text-slate-400'
                  }`}
                >
                  {descLength.toLocaleString()} / {DESCRIPTIVE_MAX_CHARS.toLocaleString()} characters
                </span>
              </div>

              <textarea
                id={`desc-${activeQuestion.id}`}
                rows={8}
                value={activeDraft.response_text}
                disabled={submitting}
                onChange={(event) =>
                  onChangeDraft(activeQuestion.id, {
                    selected_option_id: null,
                    response_text: event.target.value,
                  })
                }
                placeholder="Explain your approach clearly, including core concepts, trade-offs, and relevant edge cases…"
                aria-invalid={descOverLimit || (showValidationErrors && Boolean(activeValidationError))}
                aria-describedby={`desc-help-${activeQuestion.id}`}
                className={`w-full rounded-xl border p-4 text-sm sm:text-[15px] leading-relaxed bg-white dark:bg-slate-900 text-[#172554] dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 transition-colors resize-y min-h-[190px] disabled:opacity-60 ${
                  descOverLimit || (showValidationErrors && activeValidationError)
                    ? 'border-red-400 dark:border-red-600'
                    : 'border-slate-300 dark:border-slate-700'
                }`}
              />
              <p
                id={`desc-help-${activeQuestion.id}`}
                className="text-xs text-[#334155] dark:text-slate-400"
              >
                Required. Maximum {DESCRIPTIVE_MAX_CHARS.toLocaleString()} characters. Answers are
                preserved while navigating between questions.
              </p>
            </div>
          )}

          {/* Inline validation hint */}
          {(descOverLimit || (showValidationErrors && activeValidationError)) && (
            <p
              role="alert"
              className="flex items-center gap-2 text-xs sm:text-sm font-medium text-red-700 dark:text-red-400"
            >
              <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{activeValidationError}</span>
            </p>
          )}

          {/* Navigation Footer */}
          <div className="pt-5 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => setCurrentIndex((prev) => Math.max(0, prev - 1))}
              disabled={safeIndex === 0 || submitting}
              className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-semibold text-[#172554] dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap"
            >
              <ArrowLeft className="w-4 h-4" aria-hidden="true" />
              <span>Previous</span>
            </button>

            <div className="flex items-center gap-3">
              {safeIndex < questions.length - 1 ? (
                <button
                  type="button"
                  onClick={() => setCurrentIndex((prev) => Math.min(questions.length - 1, prev + 1))}
                  disabled={submitting}
                  className="inline-flex items-center justify-center gap-2 min-h-[44px] px-5 py-2 rounded-lg bg-[#172554] dark:bg-[#6D5AE6] hover:bg-[#1E3A8A] dark:hover:bg-[#5B48D6] text-white text-sm font-semibold transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
                >
                  <span>Next Question</span>
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleOpenSubmitConfirm}
                  disabled={submitting}
                  className="inline-flex items-center justify-center gap-2 min-h-[44px] px-6 py-2 rounded-lg bg-[#6D5AE6] hover:bg-[#5B48D6] text-white text-sm font-semibold transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
                >
                  {submitting ? (
                    <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <Send className="w-4 h-4" aria-hidden="true" />
                  )}
                  <span>{submitting ? 'Submitting…' : 'Submit Assessment'}</span>
                </button>
              )}
            </div>
          </div>
        </article>

        {/* Right Deck: Question Navigator & Submit Panel */}
        <aside className="lg:col-span-4 p-5 sm:p-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] space-y-5">
          <div className="space-y-1">
            <h3 className="font-display text-base font-semibold text-[#172554] dark:text-white">
              Question Navigator
            </h3>
            <p className="text-xs text-[#334155] dark:text-slate-400">
              Select any number to jump directly. Drafts stay saved as you move.
            </p>
          </div>

          <div className="grid grid-cols-5 gap-2">
            {questions.map((question, idx) => {
              const isCurrent = idx === safeIndex;
              const hasError = Boolean(allErrors[question.id]);
              const isAnswered = !hasError;
              const hasDraftText =
                question.question_type === 'descriptive' &&
                (drafts[question.id]?.response_text.length ?? 0) > DESCRIPTIVE_MAX_CHARS;

              let buttonClass =
                'border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-900/50 text-[#334155] dark:text-slate-300 hover:border-slate-400';
              if (isCurrent) {
                buttonClass = 'border-[#6D5AE6] bg-[#6D5AE6] text-white';
              } else if (hasDraftText || (showValidationErrors && hasError)) {
                buttonClass =
                  'border-red-400 dark:border-red-600 bg-red-50 dark:bg-red-950/30 text-red-700 dark:text-red-300';
              } else if (isAnswered) {
                buttonClass =
                  'border-[#14B8A6]/50 bg-[#14B8A6]/12 text-[#0F766E] dark:text-[#2DD4BF]';
              }

              return (
                <button
                  key={question.id}
                  type="button"
                  onClick={() => setCurrentIndex(idx)}
                  disabled={submitting}
                  aria-current={isCurrent ? 'step' : undefined}
                  aria-label={`Question ${question.question_number}, ${
                    question.question_type === 'mcq' ? 'MCQ' : 'Descriptive'
                  }, ${isAnswered ? 'answered' : hasDraftText ? 'exceeds limit' : 'unanswered'}`}
                  className={`relative flex flex-col items-center justify-center min-h-[46px] rounded-lg border font-mono text-sm font-semibold tabular-nums transition-colors cursor-pointer disabled:opacity-50 ${buttonClass}`}
                >
                  <span>{question.question_number}</span>
                  {isAnswered && !isCurrent && (
                    <Check className="w-3 h-3 absolute top-1 right-1" aria-hidden="true" />
                  )}
                </button>
              );
            })}
          </div>

          <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-2 text-xs text-[#334155] dark:text-slate-400">
            <div className="flex items-center justify-between tabular-nums">
              <span>Multiple Choice</span>
              <span className="font-mono font-medium text-[#172554] dark:text-slate-200">
                {mcqAnsweredCount} / {mcqQuestions.length}
              </span>
            </div>
            <div className="flex items-center justify-between tabular-nums">
              <span>Descriptive</span>
              <span className="font-mono font-medium text-[#172554] dark:text-slate-200">
                {descAnsweredCount} / {descQuestions.length}
              </span>
            </div>
          </div>

          <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-3">
            {allValid ? (
              <p className="flex items-center gap-2 text-xs font-medium text-[#0F766E] dark:text-[#2DD4BF]">
                <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>All 10 questions are valid and ready to submit.</span>
              </p>
            ) : (
              <p className="text-xs text-[#334155] dark:text-slate-400 leading-relaxed">
                Complete all {questions.length - answeredCount} remaining question
                {questions.length - answeredCount === 1 ? '' : 's'} to submit for evaluation.
              </p>
            )}

            <button
              type="button"
              onClick={handleOpenSubmitConfirm}
              disabled={submitting}
              className="w-full inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2 rounded-lg bg-[#6D5AE6] hover:bg-[#5B48D6] text-white text-sm font-semibold transition-colors cursor-pointer disabled:opacity-50"
            >
              {submitting ? (
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
              ) : (
                <Send className="w-4 h-4" aria-hidden="true" />
              )}
              <span>{submitting ? 'Submitting…' : 'Review & Submit'}</span>
            </button>
          </div>

          <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-start gap-2 text-[11px] text-[#334155] dark:text-slate-400 leading-relaxed">
            <ShieldCheck className="w-3.5 h-3.5 text-[#14B8A6] shrink-0 mt-0.5" aria-hidden="true" />
            <span>
              Correct answers are withheld by the server until evaluation is completed.
            </span>
          </div>
        </aside>
      </div>
    </div>
  );
}
