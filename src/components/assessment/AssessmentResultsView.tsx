import { useMemo } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  Award,
  CheckCircle2,
  Loader2,
  RefreshCw,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import type {
  AssessmentAnswerPublic,
  AssessmentCompletedReviewItem,
  SkillAssessmentDetail,
} from '../../../shared/types.ts';
import {
  DEFAULT_INTERNAL_DIAGNOSTIC_DISCLAIMER,
  INTERNAL_DIAGNOSTIC_LABEL,
  canExposeGradingDetails,
  formatAssessmentDateTime,
  formatDifficultyLabel,
  formatFailureCodeMessage,
  getProficiencyDisplay,
} from '../../lib/assessmentPresentation.ts';

interface AssessmentResultsViewProps {
  assessment: SkillAssessmentDetail;
  retrying: boolean;
  refreshing: boolean;
  error: string | null;
  onBackToDashboard: () => void;
  onRetryEvaluation: (assessmentId: string) => void;
  onRefreshStatus: () => void;
  onStartNewAttempt: (skillId: string) => void;
}

export function AssessmentResultsView({
  assessment,
  retrying,
  refreshing,
  error,
  onBackToDashboard,
  onRetryEvaluation,
  onRefreshStatus,
  onStartNewAttempt,
}: AssessmentResultsViewProps) {
  const isCompleted = canExposeGradingDetails(assessment.status);

  const questions = useMemo(
    () => [...assessment.questions].sort((a, b) => a.question_number - b.question_number),
    [assessment.questions],
  );

  const answerByQuestionId = useMemo(() => {
    const map = new Map<string, AssessmentAnswerPublic>();
    for (const ans of assessment.answers) {
      map.set(ans.question_id, ans);
    }
    return map;
  }, [assessment.answers]);

  // Defensively ignore review data unless status === 'completed'
  const reviewByQuestionId = useMemo(() => {
    const map = new Map<string, AssessmentCompletedReviewItem>();
    if (!isCompleted || !assessment.review) return map;
    for (const item of assessment.review) {
      map.set(item.question_id, item);
    }
    return map;
  }, [assessment.review, isCompleted]);

  // Non-completed: Failed state (never exposes partial scores, feedback, or correct options)
  if (assessment.status === 'failed') {
    return (
      <div className="max-w-3xl mx-auto space-y-6">
        <button
          type="button"
          onClick={onBackToDashboard}
          disabled={retrying}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#6D5AE6] dark:text-[#C4BAFF] hover:underline cursor-pointer disabled:opacity-50"
        >
          <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Back to Assessments</span>
        </button>

        <section className="p-6 sm:p-8 rounded-xl border border-[#F59E0B]/40 bg-white dark:bg-[#0F172A] space-y-6">
          <div className="flex items-start gap-3.5">
            <div className="w-10 h-10 rounded-lg bg-[#F59E0B]/15 flex items-center justify-center shrink-0">
              <AlertTriangle className="w-5 h-5 text-[#B45309] dark:text-[#FBBF24]" aria-hidden="true" />
            </div>
            <div className="space-y-1.5">
              <p className="text-xs font-medium text-[#B45309] dark:text-[#FBBF24]">
                {INTERNAL_DIAGNOSTIC_LABEL} · Evaluation Failed
              </p>
              <h2 className="font-display text-2xl font-bold text-[#172554] dark:text-white">
                {assessment.skill_name ?? assessment.skill_id} — Attempt {assessment.attempt_number}
              </h2>
              <p className="text-sm text-[#334155] dark:text-slate-300 leading-relaxed">
                {formatFailureCodeMessage(assessment.error_code)}
              </p>
            </div>
          </div>

          <dl className="grid grid-cols-1 sm:grid-cols-3 gap-4 p-4 rounded-xl bg-[#F8FAFC] dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 text-xs">
            <div className="space-y-0.5">
              <dt className="text-[#334155] dark:text-slate-400">Submitted</dt>
              <dd className="font-mono font-medium text-[#172554] dark:text-white">
                {formatAssessmentDateTime(assessment.submitted_at)}
              </dd>
            </div>
            <div className="space-y-0.5">
              <dt className="text-[#334155] dark:text-slate-400">Last Failed</dt>
              <dd className="font-mono font-medium text-[#172554] dark:text-white">
                {formatAssessmentDateTime(assessment.last_failed_at)}
              </dd>
            </div>
            <div className="space-y-0.5">
              <dt className="text-[#334155] dark:text-slate-400">Retries Used</dt>
              <dd className="font-mono font-medium text-[#172554] dark:text-white tabular-nums">
                {assessment.retry_count}
              </dd>
            </div>
          </dl>

          {error && (
            <div
              role="alert"
              className="p-3.5 rounded-xl border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/30 flex items-start gap-2.5 text-sm text-red-900 dark:text-red-200"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600 dark:text-red-400" aria-hidden="true" />
              <p>{error}</p>
            </div>
          )}

          <p className="text-xs text-[#334155] dark:text-slate-400 leading-relaxed">
            No partial scores, feedback, or correct answers are displayed while evaluation is
            incomplete. Retrying runs on this same attempt using your preserved submitted answers.
          </p>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => onRetryEvaluation(assessment.id)}
              disabled={retrying}
              className="inline-flex items-center justify-center gap-2 min-h-[44px] px-5 py-2 rounded-lg bg-[#6D5AE6] hover:bg-[#5B48D6] text-white text-sm font-semibold transition-colors cursor-pointer disabled:opacity-60"
            >
              {retrying ? (
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
              ) : (
                <RefreshCw className="w-4 h-4" aria-hidden="true" />
              )}
              <span>{retrying ? 'Retrying Evaluation…' : 'Retry Evaluation'}</span>
            </button>
            <button
              type="button"
              onClick={onBackToDashboard}
              disabled={retrying}
              className="inline-flex items-center justify-center gap-2 min-h-[44px] px-5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-semibold text-[#172554] dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer disabled:opacity-60"
            >
              <span>Return to History</span>
            </button>
          </div>
        </section>
      </div>
    );
  }

  // Non-completed: Evaluating state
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
              Evaluation in Progress
            </h2>
            <p className="text-sm text-[#334155] dark:text-slate-300 max-w-md mx-auto leading-relaxed">
              Your submitted answers are saved safely. Results and feedback will appear automatically
              once server-side evaluation finishes.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={onRefreshStatus}
              disabled={refreshing}
              className="inline-flex items-center gap-2 min-h-[44px] px-5 py-2 rounded-lg bg-[#172554] dark:bg-[#6D5AE6] text-white text-sm font-semibold cursor-pointer disabled:opacity-60"
            >
              <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
              <span>{refreshing ? 'Checking…' : 'Refresh Status'}</span>
            </button>
            <button
              type="button"
              onClick={onBackToDashboard}
              disabled={refreshing}
              className="inline-flex items-center gap-2 min-h-[44px] px-5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-sm font-semibold text-[#172554] dark:text-slate-200 cursor-pointer disabled:opacity-60"
            >
              <ArrowLeft className="w-4 h-4" aria-hidden="true" />
              <span>Back to Assessments</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Strict privacy guard: never display scores, summaries, correct options, or feedback unless completed
  if (!isCompleted) {
    return (
      <div className="max-w-2xl mx-auto py-8 space-y-6">
        <div className="p-8 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] text-center space-y-5">
          <div className="w-12 h-12 mx-auto rounded-xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center">
            <AlertCircle className="w-6 h-6 text-[#334155] dark:text-slate-300" aria-hidden="true" />
          </div>
          <div className="space-y-2">
            <p className="text-xs font-medium text-[#334155] dark:text-slate-400">
              {INTERNAL_DIAGNOSTIC_LABEL} · Attempt {assessment.attempt_number}
            </p>
            <h2 className="font-display text-2xl font-bold text-[#172554] dark:text-white">
              Results Unavailable
            </h2>
            <p className="text-sm text-[#334155] dark:text-slate-300 max-w-md mx-auto leading-relaxed">
              This assessment has not reached a completed state yet. Scores, summaries, feedback,
              and answer explanations are withheld until evaluation finishes.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={onRefreshStatus}
              disabled={refreshing}
              className="inline-flex items-center gap-2 min-h-[44px] px-5 py-2 rounded-lg bg-[#172554] dark:bg-[#6D5AE6] text-white text-sm font-semibold cursor-pointer disabled:opacity-60"
            >
              <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
              <span>{refreshing ? 'Checking…' : 'Refresh Status'}</span>
            </button>
            <button
              type="button"
              onClick={onBackToDashboard}
              disabled={refreshing}
              className="inline-flex items-center gap-2 min-h-[44px] px-5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-sm font-semibold text-[#172554] dark:text-slate-200 cursor-pointer disabled:opacity-60"
            >
              <ArrowLeft className="w-4 h-4" aria-hidden="true" />
              <span>Back to Assessments</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Completed State — strictly renders backend-provided scores, band, feedback, and review
  const proficiency = getProficiencyDisplay(assessment.proficiency_band);
  const summary = assessment.result_summary;
  const difficultyBreakdown = summary?.difficulty_breakdown ?? [];
  const strengths = summary?.strengths ?? [];
  const areasForImprovement = summary?.areas_for_improvement ?? [];
  const disclaimer = summary?.disclaimer ?? DEFAULT_INTERNAL_DIAGNOSTIC_DISCLAIMER;

  return (
    <div className="space-y-8">
      {/* Header */}
      <section className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-slate-200 dark:border-slate-800">
        <div className="space-y-1.5">
          <button
            type="button"
            onClick={onBackToDashboard}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#6D5AE6] dark:text-[#C4BAFF] hover:underline cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Back to Assessments</span>
          </button>
          <p className="text-xs font-medium text-[#0F766E] dark:text-[#2DD4BF]">
            {INTERNAL_DIAGNOSTIC_LABEL} · Completed
          </p>
          <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#172554] dark:text-white">
            {assessment.skill_name ?? assessment.skill_id}
          </h2>
          <p className="text-xs sm:text-sm text-[#334155] dark:text-slate-400 tabular-nums">
            Attempt {assessment.attempt_number} · Completed{' '}
            {formatAssessmentDateTime(assessment.completed_at)}
            {assessment.retry_count > 0 ? ` · Retried ${assessment.retry_count}×` : ''}
          </p>
        </div>

        <button
          type="button"
          onClick={() => onStartNewAttempt(assessment.skill_id)}
          className="inline-flex items-center justify-center gap-2 min-h-[44px] px-5 py-2 rounded-lg bg-[#172554] dark:bg-[#6D5AE6] hover:bg-[#1E3A8A] dark:hover:bg-[#5B48D6] text-white text-sm font-semibold transition-colors cursor-pointer shrink-0 whitespace-nowrap"
        >
          <Award className="w-4 h-4" aria-hidden="true" />
          <span>Take New Attempt</span>
        </button>
      </section>

      {/* Score Summary Strip */}
      <section aria-label="Assessment scores" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
        <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] space-y-2">
          <p className="text-xs font-medium text-[#334155] dark:text-slate-400">Total Score</p>
          <p className="font-mono text-2xl font-semibold text-[#172554] dark:text-white tabular-nums">
            {assessment.total_score ?? '—'} / {assessment.max_score}
          </p>
          <div className="h-1.5 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
            <div
              className={`h-full ${proficiency.barClass} origin-left`}
              style={{
                transform: `scaleX(${
                  typeof assessment.total_score === 'number' && assessment.max_score > 0
                    ? Math.min(1, Math.max(0, assessment.total_score / assessment.max_score))
                    : 0
                })`,
              }}
            />
          </div>
        </div>

        <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] space-y-2">
          <p className="text-xs font-medium text-[#334155] dark:text-slate-400">Proficiency Band</p>
          <p className={`font-display text-2xl font-bold ${proficiency.textClass}`}>
            {proficiency.label}
          </p>
          <p className="text-xs text-[#334155] dark:text-slate-400">
            Assigned by backend scoring
          </p>
        </div>

        <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] space-y-2">
          <p className="text-xs font-medium text-[#334155] dark:text-slate-400">
            Multiple-Choice Score
          </p>
          <p className="font-mono text-2xl font-semibold text-[#172554] dark:text-white tabular-nums">
            {assessment.mcq_score ?? '—'} / 70
          </p>
          <p className="text-xs text-[#334155] dark:text-slate-400 tabular-nums">
            {typeof summary?.mcq_correct_count === 'number' &&
            typeof summary?.mcq_total_count === 'number'
              ? `${summary.mcq_correct_count} of ${summary.mcq_total_count} correct`
              : 'Deterministic server grading'}
          </p>
        </div>

        <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] space-y-2">
          <p className="text-xs font-medium text-[#334155] dark:text-slate-400">
            Descriptive Score
          </p>
          <p className="font-mono text-2xl font-semibold text-[#172554] dark:text-white tabular-nums">
            {assessment.descriptive_score ?? '—'} / 30
          </p>
          <p className="text-xs text-[#334155] dark:text-slate-400 tabular-nums">
            {typeof summary?.descriptive_total_count === 'number'
              ? `${summary.descriptive_total_count} evaluated responses`
              : 'Reviewed against fixed criteria'}
          </p>
        </div>
      </section>

      {/* Difficulty Breakdown + Strengths & Areas for Improvement */}
      {(difficultyBreakdown.length > 0 || strengths.length > 0 || areasForImprovement.length > 0) && (
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {difficultyBreakdown.length > 0 && (
            <div className="lg:col-span-5 p-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] space-y-4">
              <h3 className="font-display text-lg font-semibold text-[#172554] dark:text-white">
                Difficulty Breakdown
              </h3>
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {difficultyBreakdown.map((item) => {
                  const ratio = item.max_score > 0 ? Math.min(1, Math.max(0, item.score / item.max_score)) : 0;
                  return (
                    <div key={item.difficulty} className="py-3 space-y-2">
                      <div className="flex items-center justify-between text-sm">
                        <span className="font-medium text-[#172554] dark:text-white">
                          {formatDifficultyLabel(item.difficulty)}
                          <span className="ml-2 text-xs font-normal text-[#334155] dark:text-slate-400 tabular-nums">
                            ({item.questions} {item.questions === 1 ? 'question' : 'questions'})
                          </span>
                        </span>
                        <span className="font-mono text-xs font-semibold text-[#172554] dark:text-slate-200 tabular-nums">
                          {item.score} / {item.max_score}
                        </span>
                      </div>
                      <div className="h-1.5 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                        <div
                          className="h-full bg-[#6D5AE6] origin-left"
                          style={{ transform: `scaleX(${ratio})` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {(strengths.length > 0 || areasForImprovement.length > 0) && (
            <div
              className={`${
                difficultyBreakdown.length > 0 ? 'lg:col-span-7' : 'lg:col-span-12'
              } p-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] grid grid-cols-1 sm:grid-cols-2 gap-6`}
            >
              <div className="space-y-3">
                <h3 className="font-display text-base font-semibold text-[#0F766E] dark:text-[#2DD4BF]">
                  Strengths
                </h3>
                {strengths.length === 0 ? (
                  <p className="text-xs text-[#334155] dark:text-slate-400">
                    No strengths summary provided for this attempt.
                  </p>
                ) : (
                  <ul className="space-y-2 text-sm text-[#334155] dark:text-slate-300 leading-relaxed list-disc pl-5">
                    {strengths.map((item, idx) => (
                      <li key={idx}>{item}</li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="space-y-3">
                <h3 className="font-display text-base font-semibold text-[#B45309] dark:text-[#FBBF24]">
                  Areas for Improvement
                </h3>
                {areasForImprovement.length === 0 ? (
                  <p className="text-xs text-[#334155] dark:text-slate-400">
                    No improvement items provided for this attempt.
                  </p>
                ) : (
                  <ul className="space-y-2 text-sm text-[#334155] dark:text-slate-300 leading-relaxed list-disc pl-5">
                    {areasForImprovement.map((item, idx) => (
                      <li key={idx}>{item}</li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          )}
        </section>
      )}

      {/* Disclaimer */}
      <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] flex items-start gap-3">
        <ShieldCheck className="w-4 h-4 text-[#14B8A6] shrink-0 mt-0.5" aria-hidden="true" />
        <p className="text-xs sm:text-sm text-[#334155] dark:text-slate-300 leading-relaxed">
          <span className="font-semibold text-[#172554] dark:text-white">
            {INTERNAL_DIAGNOSTIC_LABEL}:
          </span>{' '}
          {disclaimer}
        </p>
      </div>

      {/* Question-by-Question Review (strictly post-completion; zero rubrics) */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h3 className="font-display text-xl font-semibold text-[#172554] dark:text-white">
              Question Review &amp; Feedback
            </h3>
            <p className="text-sm text-[#334155] dark:text-slate-400">
              Your submitted answers, individual feedback, correct options, and reference explanations.
            </p>
          </div>
          <span className="font-mono text-xs text-[#334155] dark:text-slate-400 tabular-nums">
            {questions.length} questions
          </span>
        </div>

        <div className="space-y-4">
          {questions.map((question) => {
            const answer = answerByQuestionId.get(question.id);
            const reviewItem = reviewByQuestionId.get(question.id);
            const isMcq = question.question_type === 'mcq';
            const marks = isCompleted ? answer?.marks_awarded ?? null : null;
            const correctOptionId = isCompleted ? reviewItem?.correct_option_id ?? null : null;
            const isCorrectMcq =
              isMcq && correctOptionId !== null && answer?.selected_option_id === correctOptionId;

            const selectedOptionObj = isMcq
              ? (question.options ?? []).find((o) => o.id === answer?.selected_option_id) ?? null
              : null;
            const correctOptionObj = isMcq && correctOptionId
              ? (question.options ?? []).find((o) => o.id === correctOptionId) ?? null
              : null;

            return (
              <article
                key={question.id}
                className="p-5 sm:p-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] space-y-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-[#334155] dark:text-slate-400">
                    <span className="font-mono font-semibold text-[#172554] dark:text-white tabular-nums">
                      Question {question.question_number}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{formatDifficultyLabel(question.difficulty)}</span>
                    <span aria-hidden="true">·</span>
                    <span>{isMcq ? 'Multiple Choice' : 'Descriptive'}</span>
                  </div>

                  <div className="flex items-center gap-2">
                    {isMcq && correctOptionId && (
                      <span
                        className={`inline-flex items-center gap-1 text-xs font-semibold ${
                          isCorrectMcq
                            ? 'text-[#0F766E] dark:text-[#2DD4BF]'
                            : 'text-[#B45309] dark:text-[#FBBF24]'
                        }`}
                      >
                        {isCorrectMcq ? (
                          <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                        ) : (
                          <XCircle className="w-3.5 h-3.5" aria-hidden="true" />
                        )}
                        <span>{isCorrectMcq ? 'Correct' : 'Incorrect'}</span>
                      </span>
                    )}
                    <span className="font-mono text-sm font-semibold text-[#172554] dark:text-white tabular-nums">
                      {marks !== null ? `${marks} / ${question.max_marks}` : `— / ${question.max_marks}`}
                    </span>
                  </div>
                </div>

                <p className="text-sm sm:text-base font-medium text-[#172554] dark:text-white leading-relaxed">
                  {question.prompt}
                </p>

                {/* Student Answer */}
                <div className="p-4 rounded-xl bg-[#F8FAFC] dark:bg-slate-900/50 border border-slate-200 dark:border-slate-800 space-y-1.5">
                  <p className="text-xs font-medium text-[#334155] dark:text-slate-400">
                    Your Answer
                  </p>
                  {isMcq ? (
                    <p className="text-sm text-[#172554] dark:text-slate-100 leading-relaxed">
                      {answer?.selected_option_id ? (
                        <>
                          <span className="font-mono font-semibold uppercase mr-1.5">
                            {answer.selected_option_id}.
                          </span>
                          {selectedOptionObj?.text ?? answer.selected_option_id}
                        </>
                      ) : (
                        '—'
                      )}
                    </p>
                  ) : (
                    <p className="text-sm text-[#172554] dark:text-slate-100 leading-relaxed whitespace-pre-wrap break-words">
                      {answer?.response_text ?? '—'}
                    </p>
                  )}
                </div>

                {/* Correct MCQ Answer (strictly post-completion) */}
                {isCompleted && isMcq && correctOptionId && (
                  <div className="p-4 rounded-xl bg-[#14B8A6]/8 dark:bg-[#14B8A6]/12 border border-[#14B8A6]/30 space-y-1">
                    <p className="text-xs font-semibold text-[#0F766E] dark:text-[#2DD4BF]">
                      Correct Answer
                    </p>
                    <p className="text-sm text-[#172554] dark:text-slate-100 leading-relaxed">
                      <span className="font-mono font-semibold uppercase mr-1.5">
                        {correctOptionId}.
                      </span>
                      {correctOptionObj?.text ?? correctOptionId}
                    </p>
                  </div>
                )}

                {/* Feedback (strictly post-completion; no rubric exposure) */}
                {isCompleted && answer?.feedback && (
                  <div className="space-y-1">
                    <p className="text-xs font-semibold text-[#172554] dark:text-slate-200">
                      Feedback
                    </p>
                    <p className="text-sm text-[#334155] dark:text-slate-300 leading-relaxed">
                      {answer.feedback}
                    </p>
                  </div>
                )}

                {/* Reference Answer (strictly post-completion) */}
                {isCompleted && reviewItem?.reference_answer && (
                  <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-1">
                    <p className="text-xs font-semibold text-[#6D5AE6] dark:text-[#C4BAFF]">
                      Reference Explanation
                    </p>
                    <p className="text-sm text-[#334155] dark:text-slate-300 leading-relaxed">
                      {reviewItem.reference_answer}
                    </p>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      </section>
    </div>
  );
}
