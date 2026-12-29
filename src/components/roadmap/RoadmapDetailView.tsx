import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Circle,
  ClipboardCheck,
  Clock,
  Info,
  Loader2,
  Search,
  ShieldCheck,
  Target,
  Wrench,
} from 'lucide-react';
import type {
  LearningRoadmapRunDetail,
  RoadmapProgressStatus,
  RoadmapTask,
  RoadmapTaskProgressRecord,
} from '../../../shared/types.ts';
import { Link } from '../../lib/router.tsx';
import { formatAssessmentSkillLabel } from '../../lib/careerPresentation.ts';
import {
  calculateMilestoneCompletion,
  DEFAULT_ROADMAP_DISCLAIMER,
  filterSafeSearchTerms,
  formatRoadmapDateTime,
  formatRoadmapFailureCode,
  formatRoadmapRunStatus,
  formatTaskProgressStatus,
  formatTaskTypeLabel,
  groupTasksByWeek,
} from '../../lib/roadmapPresentation.ts';

interface RoadmapDetailViewProps {
  roadmap: LearningRoadmapRunDetail;
  savingTaskId: string | null;
  progressError: string | null;
  onUpdateTaskProgress: (
    taskId: string,
    status: RoadmapProgressStatus,
    evidenceNote: string | null,
  ) => Promise<void>;
  onRetryGenerate?: () => void;
}

export function RoadmapDetailView({
  roadmap,
  savingTaskId,
  progressError,
  onUpdateTaskProgress,
  onRetryGenerate,
}: RoadmapDetailViewProps) {
  const [viewMode, setViewMode] = useState<'milestones' | 'weeks'>('milestones');
  const [expandedNoteTaskId, setExpandedNoteTaskId] = useState<string | null>(null);
  const [draftNote, setDraftNote] = useState<string>('');

  const statusMeta = formatRoadmapRunStatus(roadmap.status);

  const progressByTaskId = useMemo(() => {
    const map = new Map<string, RoadmapTaskProgressRecord>();
    for (const rec of roadmap.task_progress) {
      map.set(rec.task_id, rec);
    }
    return map;
  }, [roadmap.task_progress]);

  const weeklyGroups = useMemo(() => groupTasksByWeek(roadmap.tasks), [roadmap.tasks]);

  const openNoteEditor = (task: RoadmapTask) => {
    const current = progressByTaskId.get(task.id);
    if (expandedNoteTaskId === task.id) {
      setExpandedNoteTaskId(null);
      return;
    }
    setDraftNote(current?.evidence_note ?? '');
    setExpandedNoteTaskId(task.id);
  };

  const handleSaveNote = async (task: RoadmapTask) => {
    const currentStatus = progressByTaskId.get(task.id)?.status ?? 'in_progress';
    await onUpdateTaskProgress(task.id, currentStatus, draftNote.trim() || null);
    setExpandedNoteTaskId(null);
  };

  const renderTaskCard = (task: RoadmapTask) => {
    const record = progressByTaskId.get(task.id);
    const taskStatus: RoadmapProgressStatus = record?.status ?? 'pending';
    const taskStatusMeta = formatTaskProgressStatus(taskStatus);
    const safeTerms = filterSafeSearchTerms(task.resource_search_terms);
    const isSaving = savingTaskId === task.id;
    const isNoteOpen = expandedNoteTaskId === task.id;

    return (
      <li
        key={task.id}
        className={`rounded-lg border p-4 space-y-3 transition-colors ${
          taskStatus === 'completed'
            ? 'border-[#14B8A6]/40 bg-[#14B8A6]/5 dark:bg-[#14B8A6]/10'
            : taskStatus === 'in_progress'
            ? 'border-[#6D5AE6]/40 bg-[#6D5AE6]/5 dark:bg-[#6D5AE6]/10'
            : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A]'
        }`}
      >
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
          <div className="space-y-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-[11px] font-medium text-[#475569] dark:text-slate-400">
              <span className="font-mono text-[#172554] dark:text-slate-200">
                Week {task.week_number}
              </span>
              <span>·</span>
              <span>{formatTaskTypeLabel(task.task_type)}</span>
              <span>·</span>
              <span className="inline-flex items-center gap-1 tabular-nums">
                <Clock className="w-3 h-3" aria-hidden="true" />
                {task.estimated_hours}h
              </span>
              <span className={`px-2 py-0.5 rounded text-[11px] font-semibold ${taskStatusMeta.toneClass}`}>
                {taskStatusMeta.label}
              </span>
            </div>
            <h5 className="text-sm font-semibold text-[#172554] dark:text-white">
              {task.title}
            </h5>
            <p className="text-xs text-[#334155] dark:text-slate-300 leading-relaxed">
              {task.description}
            </p>
          </div>

          {/* Progress Status Controls */}
          <div className="flex items-center gap-1.5 shrink-0" role="group" aria-label={`Status for ${task.title}`}>
            {(['pending', 'in_progress', 'completed'] as const).map((nextStatus) => {
              const active = taskStatus === nextStatus;
              const label =
                nextStatus === 'pending'
                  ? 'Pending'
                  : nextStatus === 'in_progress'
                  ? 'In Progress'
                  : 'Done';
              return (
                <button
                  key={nextStatus}
                  type="button"
                  disabled={isSaving}
                  onClick={() =>
                    void onUpdateTaskProgress(
                      task.id,
                      nextStatus,
                      record?.evidence_note ?? null,
                    )
                  }
                  className={`min-h-[32px] px-2.5 rounded-md border text-[11px] font-semibold transition-colors cursor-pointer disabled:opacity-60 ${
                    active
                      ? nextStatus === 'completed'
                        ? 'border-[#14B8A6] bg-[#14B8A6] text-white'
                        : nextStatus === 'in_progress'
                        ? 'border-[#6D5AE6] bg-[#6D5AE6] text-white'
                        : 'border-slate-500 bg-slate-600 text-white'
                      : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-[#334155] dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  {isSaving && active ? (
                    <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
                  ) : (
                    label
                  )}
                </button>
              );
            })}
          </div>
        </div>

        <div className="rounded-md bg-slate-50 dark:bg-slate-900/60 px-3 py-2 text-xs text-[#334155] dark:text-slate-300">
          <span className="font-semibold text-[#172554] dark:text-slate-200">
            Completion criteria:{' '}
          </span>
          {task.measurable_criteria}
        </div>

        {/* Verified search terms only (no invented URLs) */}
        {safeTerms.length > 0 && (
          <div className="space-y-1">
            <p className="text-[11px] font-semibold text-[#475569] dark:text-slate-400 flex items-center gap-1">
              <Search className="w-3 h-3" aria-hidden="true" />
              Resource search terms (no external links generated):
            </p>
            <ul className="flex flex-wrap gap-1.5">
              {safeTerms.map((term) => (
                <li
                  key={term}
                  className="text-[11px] text-[#172554] dark:text-slate-200 bg-slate-100 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded px-2 py-0.5"
                >
                  {term}
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => openNoteEditor(task)}
              className="text-xs font-medium text-[#6D5AE6] dark:text-[#C4BAFF] hover:underline cursor-pointer"
            >
              {record?.evidence_note ? 'Edit evidence note' : 'Add evidence note'}
            </button>
            {task.linked_assessment_skill_id && (
              <Link
                to="/assessments"
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#0F766E] dark:text-[#5EEAD4] hover:underline"
              >
                <ClipboardCheck className="w-3.5 h-3.5" aria-hidden="true" />
                Practice {formatAssessmentSkillLabel(task.linked_assessment_skill_id)}
              </Link>
            )}
          </div>
          {record?.completed_at && (
            <span className="text-[11px] text-[#475569] dark:text-slate-400">
              Completed {formatRoadmapDateTime(record.completed_at)}
            </span>
          )}
        </div>

        {record?.evidence_note && !isNoteOpen && (
          <p className="text-xs text-[#334155] dark:text-slate-300 border-l-2 border-[#6D5AE6]/50 pl-2.5">
            Note: {record.evidence_note}
          </p>
        )}

        {isNoteOpen && (
          <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800">
            <label
              htmlFor={`note-${task.id}`}
              className="block text-[11px] font-semibold text-[#172554] dark:text-slate-200"
            >
              Evidence note (optional, max 500 chars)
            </label>
            <textarea
              id={`note-${task.id}`}
              value={draftNote}
              maxLength={500}
              rows={2}
              onChange={(e) => setDraftNote(e.target.value)}
              placeholder="Briefly describe what you built, practiced, or verified..."
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-[#172554] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#6D5AE6]"
            />
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setExpandedNoteTaskId(null)}
                className="min-h-[32px] px-3 rounded-md border border-slate-300 dark:border-slate-700 text-xs font-medium text-[#334155] dark:text-slate-300 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isSaving}
                onClick={() => void handleSaveNote(task)}
                className="min-h-[32px] px-3 rounded-md bg-[#172554] dark:bg-[#6D5AE6] text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
              >
                {isSaving ? 'Saving...' : 'Save Note'}
              </button>
            </div>
          </div>
        )}
      </li>
    );
  };

  if (roadmap.status === 'failed') {
    return (
      <section className="rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50/70 dark:bg-rose-950/20 p-6 space-y-4">
        <div className="flex items-start gap-3">
          <AlertTriangle className="w-5 h-5 text-rose-700 dark:text-rose-400 shrink-0 mt-0.5" aria-hidden="true" />
          <div className="space-y-1">
            <h3 className="font-display text-base font-semibold text-rose-900 dark:text-rose-200">
              Roadmap #{roadmap.roadmap_number} failed to generate
            </h3>
            <p className="text-sm text-rose-800 dark:text-rose-300">
              {formatRoadmapFailureCode(roadmap.error_code)}
            </p>
            <p className="text-xs text-rose-700/80 dark:text-rose-400">
              Target: {roadmap.target_role_title ?? roadmap.target_role_id} · Recorded{' '}
              {formatRoadmapDateTime(roadmap.completed_at ?? roadmap.created_at)}
            </p>
          </div>
        </div>
        {onRetryGenerate && (
          <button
            type="button"
            onClick={onRetryGenerate}
            className="min-h-[40px] px-4 rounded-lg bg-[#172554] dark:bg-[#6D5AE6] text-white text-xs font-semibold cursor-pointer"
          >
            Try Generating Again
          </button>
        )}
      </section>
    );
  }

  if (roadmap.status === 'pending' || roadmap.status === 'processing') {
    return (
      <section className="rounded-xl border border-[#6D5AE6]/30 bg-[#6D5AE6]/5 dark:bg-[#6D5AE6]/10 p-8 text-center space-y-3">
        <Loader2 className="w-6 h-6 text-[#6D5AE6] animate-spin mx-auto" aria-hidden="true" />
        <h3 className="font-display text-base font-semibold text-[#172554] dark:text-white">
          Generating Roadmap #{roadmap.roadmap_number}...
        </h3>
        <p className="text-sm text-[#334155] dark:text-slate-300 max-w-md mx-auto">
          Building your structured {roadmap.duration_weeks}-week plan for{' '}
          {roadmap.target_role_title ?? roadmap.target_role_id} at {roadmap.weekly_hours}{' '}
          hours/week.
        </p>
      </section>
    );
  }

  const snapshot = roadmap.evidence_snapshot;

  return (
    <article className="space-y-6">
      {/* Header & Progress Summary */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 sm:p-6 space-y-5">
        <div className="flex flex-col md:flex-row md:items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="font-mono font-semibold text-[#6D5AE6] dark:text-[#C4BAFF]">
                Roadmap #{roadmap.roadmap_number}
              </span>
              <span className="text-slate-400">·</span>
              <span className="text-[#475569] dark:text-slate-400">
                {roadmap.target_role_domain ?? 'Career Path'}
              </span>
              <span className={`px-2 py-0.5 rounded text-[11px] font-semibold ${statusMeta.toneClass}`}>
                {statusMeta.label}
              </span>
            </div>
            <h3 className="font-display text-xl sm:text-2xl font-bold text-[#172554] dark:text-white">
              {roadmap.target_role_title ?? roadmap.target_role_id}
            </h3>
            <p className="text-xs text-[#475569] dark:text-slate-400">
              {roadmap.duration_weeks} weeks · {roadmap.weekly_hours} hours/week · Generated{' '}
              {formatRoadmapDateTime(roadmap.completed_at ?? roadmap.created_at)}
            </p>
          </div>

          <div className="text-left md:text-right shrink-0">
            <p className="font-display text-2xl font-bold tabular-nums text-[#172554] dark:text-white">
              {roadmap.progress.completion_percent}%
            </p>
            <p className="text-xs text-[#475569] dark:text-slate-400 tabular-nums">
              {roadmap.progress.completed_tasks}/{roadmap.progress.total_tasks} tasks ·{' '}
              {roadmap.progress.completed_milestones}/{roadmap.progress.total_milestones}{' '}
              milestones
            </p>
          </div>
        </div>

        {/* Progress Bar */}
        <div className="space-y-1.5">
          <div className="h-2.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
            <div
              className="h-full rounded-full bg-[#14B8A6] transition-all duration-300"
              style={{ width: `${Math.max(0, Math.min(100, roadmap.progress.completion_percent))}%` }}
            />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#475569] dark:text-slate-400 tabular-nums">
            <span>{roadmap.progress.completed_tasks} completed</span>
            <span>{roadmap.progress.in_progress_tasks} in progress</span>
            <span>{roadmap.progress.pending_tasks} pending</span>
          </div>
        </div>

        {/* Grounded Skills Breakdown */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
          <div className="rounded-lg bg-slate-50 dark:bg-slate-900/60 p-3 space-y-1">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-[#0F766E] dark:text-[#5EEAD4]">
              Demonstrated Skills ({snapshot?.demonstrated_skills?.length ?? 0})
            </p>
            <p className="text-xs text-[#334155] dark:text-slate-300 leading-relaxed">
              {snapshot?.demonstrated_skills?.length
                ? snapshot.demonstrated_skills.map((s) => s.skill).join(', ')
                : 'None verified yet from completed assessments or resume projects.'}
            </p>
          </div>
          <div className="rounded-lg bg-slate-50 dark:bg-slate-900/60 p-3 space-y-1">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-[#B45309] dark:text-[#FCD34D]">
              Claimed Only ({snapshot?.claimed_skills?.length ?? 0})
            </p>
            <p className="text-xs text-[#334155] dark:text-slate-300 leading-relaxed">
              {snapshot?.claimed_skills?.length
                ? snapshot.claimed_skills.map((s) => s.skill).join(', ')
                : 'No unverified resume-only claims flagged for this role.'}
            </p>
          </div>
          <div className="rounded-lg bg-slate-50 dark:bg-slate-900/60 p-3 space-y-1">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-[#6D5AE6] dark:text-[#C4BAFF]">
              Priority Skill Gaps ({snapshot?.missing_skills?.length ?? 0})
            </p>
            <p className="text-xs text-[#334155] dark:text-slate-300 leading-relaxed">
              {snapshot?.missing_skills?.length
                ? snapshot.missing_skills.map((s) => s.skill).join(', ')
                : 'All required skills currently have supporting evidence.'}
            </p>
          </div>
        </div>

        <p className="inline-flex items-start gap-2 text-xs text-[#475569] dark:text-slate-400 bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2">
          <Info className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[#6D5AE6]" aria-hidden="true" />
          <span>{roadmap.disclaimer || DEFAULT_ROADMAP_DISCLAIMER}</span>
        </p>

        {progressError && (
          <div
            role="alert"
            className="rounded-lg border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/30 px-3.5 py-2.5 text-xs text-rose-800 dark:text-rose-200"
          >
            {progressError}
          </div>
        )}
      </section>

      {/* View Mode Switch */}
      <div className="flex items-center gap-2 border-b border-slate-200 dark:border-slate-800 pb-2">
        <button
          type="button"
          onClick={() => setViewMode('milestones')}
          className={`min-h-[38px] px-4 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
            viewMode === 'milestones'
              ? 'bg-[#172554] dark:bg-[#6D5AE6] text-white'
              : 'text-[#334155] dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
          }`}
        >
          By Milestone ({roadmap.milestones.length})
        </button>
        <button
          type="button"
          onClick={() => setViewMode('weeks')}
          className={`min-h-[38px] px-4 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
            viewMode === 'weeks'
              ? 'bg-[#172554] dark:bg-[#6D5AE6] text-white'
              : 'text-[#334155] dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
          }`}
        >
          By Week ({weeklyGroups.length})
        </button>
      </div>

      {/* Milestones View */}
      {viewMode === 'milestones' ? (
        <div className="space-y-6">
          {roadmap.milestones.map((milestone) => {
            const milestoneTasks = roadmap.tasks
              .filter((t) => t.milestone_id === milestone.id)
              .sort((a, b) => a.sequence_order - b.sequence_order);
            const completion = calculateMilestoneCompletion(
              milestone.id,
              roadmap.tasks,
              progressByTaskId,
            );

            return (
              <section
                key={milestone.id}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] overflow-hidden"
              >
                <div className="p-5 border-b border-slate-200 dark:border-slate-800 space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2 text-xs font-semibold">
                        <span className="text-[#6D5AE6] dark:text-[#C4BAFF]">
                          Milestone {milestone.milestone_number}
                        </span>
                        <span className="text-slate-400">·</span>
                        <span className="font-mono text-[#475569] dark:text-slate-400">
                          Weeks {milestone.week_start}–{milestone.week_end}
                        </span>
                      </div>
                      <h4 className="font-display text-lg font-bold text-[#172554] dark:text-white">
                        {milestone.title}
                      </h4>
                      <p className="text-sm text-[#334155] dark:text-slate-300 leading-relaxed">
                        {milestone.objective}
                      </p>
                    </div>
                    <span
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold shrink-0 tabular-nums ${
                        completion.isComplete
                          ? 'bg-[#14B8A6]/15 text-[#0F766E] dark:bg-[#14B8A6]/20 dark:text-[#5EEAD4]'
                          : 'bg-slate-100 dark:bg-slate-800 text-[#334155] dark:text-slate-300'
                      }`}
                    >
                      {completion.isComplete ? (
                        <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                      ) : (
                        <Circle className="w-3.5 h-3.5" aria-hidden="true" />
                      )}
                      {completion.completed}/{completion.total} tasks
                    </span>
                  </div>

                  <p className="text-xs text-[#475569] dark:text-slate-400">
                    <strong className="text-[#172554] dark:text-slate-200">Focus skills:</strong>{' '}
                    {milestone.focus_skills.join(', ')}
                  </p>
                </div>

                <div className="p-5 space-y-5">
                  {/* Tasks */}
                  <div className="space-y-2.5">
                    <h5 className="text-xs font-semibold uppercase tracking-wide text-[#172554] dark:text-slate-200">
                      Weekly Tasks
                    </h5>
                    <ul className="space-y-3">{milestoneTasks.map(renderTaskCard)}</ul>
                  </div>

                  {/* Practical Project + Checkpoint */}
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                    <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 p-4 space-y-2">
                      <h5 className="text-xs font-semibold uppercase tracking-wide text-[#172554] dark:text-slate-200 flex items-center gap-1.5">
                        <Wrench className="w-3.5 h-3.5 text-[#6D5AE6]" aria-hidden="true" />
                        Practical Project
                      </h5>
                      <p className="text-sm font-semibold text-[#172554] dark:text-white">
                        {milestone.practical_project.title}
                      </p>
                      <p className="text-xs text-[#334155] dark:text-slate-300 leading-relaxed">
                        {milestone.practical_project.summary}
                      </p>
                      <p className="text-xs text-[#334155] dark:text-slate-300">
                        <strong className="text-[#172554] dark:text-slate-200">Deliverable:</strong>{' '}
                        {milestone.practical_project.deliverable}
                      </p>
                      <p className="text-xs text-[#334155] dark:text-slate-300">
                        <strong className="text-[#172554] dark:text-slate-200">Verify via:</strong>{' '}
                        {milestone.practical_project.verification_method}
                      </p>
                    </div>

                    <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 p-4 space-y-2">
                      <h5 className="text-xs font-semibold uppercase tracking-wide text-[#172554] dark:text-slate-200 flex items-center gap-1.5">
                        <ShieldCheck className="w-3.5 h-3.5 text-[#14B8A6]" aria-hidden="true" />
                        Milestone Checkpoint
                      </h5>
                      <p className="text-sm font-semibold text-[#172554] dark:text-white">
                        {milestone.checkpoint.title}
                      </p>
                      <p className="text-xs text-[#334155] dark:text-slate-300 leading-relaxed">
                        {milestone.checkpoint.verification_prompt}
                      </p>
                      <p className="text-xs text-[#334155] dark:text-slate-300">
                        <strong className="text-[#172554] dark:text-slate-200">Pass criteria:</strong>{' '}
                        {milestone.checkpoint.pass_criteria}
                      </p>
                      {milestone.checkpoint.linked_assessment_skill_id && (
                        <Link
                          to="/assessments"
                          className="inline-flex items-center gap-1 text-xs font-semibold text-[#6D5AE6] dark:text-[#C4BAFF] hover:underline pt-1"
                        >
                          Take {formatAssessmentSkillLabel(milestone.checkpoint.linked_assessment_skill_id)} Assessment
                          <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                        </Link>
                      )}
                    </div>
                  </div>

                  {/* Completion Criteria */}
                  <div className="space-y-1.5">
                    <h5 className="text-xs font-semibold uppercase tracking-wide text-[#172554] dark:text-slate-200 flex items-center gap-1.5">
                      <Target className="w-3.5 h-3.5 text-[#6D5AE6]" aria-hidden="true" />
                      Measurable Completion Criteria
                    </h5>
                    <ul className="list-disc list-inside space-y-1 text-xs text-[#334155] dark:text-slate-300">
                      {milestone.completion_criteria.map((criterion, idx) => (
                        <li key={`${milestone.id}-crit-${idx}`}>{criterion}</li>
                      ))}
                    </ul>
                  </div>
                </div>
              </section>
            );
          })}
        </div>
      ) : (
        <div className="space-y-5">
          {weeklyGroups.map((group) => (
            <section
              key={group.weekNumber}
              className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 space-y-3"
            >
              <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
                <h4 className="font-display text-base font-bold text-[#172554] dark:text-white">
                  Week {group.weekNumber}
                </h4>
                <span className="text-xs font-mono text-[#475569] dark:text-slate-400 tabular-nums">
                  {group.totalHours}h planned
                </span>
              </div>
              <ul className="space-y-3">{group.tasks.map(renderTaskCard)}</ul>
            </section>
          ))}
        </div>
      )}
    </article>
  );
}
