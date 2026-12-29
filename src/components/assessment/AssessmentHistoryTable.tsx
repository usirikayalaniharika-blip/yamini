import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Eye,
  Loader2,
  Play,
  RefreshCw,
} from 'lucide-react';
import type {
  AssessmentSkillRecord,
  SkillAssessmentSummary,
} from '../../../shared/types.ts';
import {
  formatAssessmentDateTime,
  formatRetryCountLabel,
  getProficiencyDisplay,
  getStatusDisplay,
} from '../../lib/assessmentPresentation.ts';

interface AssessmentHistoryTableProps {
  skills: AssessmentSkillRecord[];
  assessments: SkillAssessmentSummary[];
  selectedSkillFilter: string;
  onChangeSkillFilter: (skillId: string) => void;
  loading: boolean;
  retryingId: string | null;
  openingId: string | null;
  onOpenAttempt: (assessment: SkillAssessmentSummary) => void;
  onRetryAttempt: (assessmentId: string) => void;
}

function StatusCell({ status }: { status: SkillAssessmentSummary['status'] }) {
  const display = getStatusDisplay(status);
  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-semibold ${display.textClass} whitespace-nowrap`}>
      {status === 'completed' && <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />}
      {status === 'evaluating' && <Loader2 className="w-3.5 h-3.5 shrink-0 animate-spin" aria-hidden="true" />}
      {status === 'failed' && <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />}
      {status === 'in_progress' && <Clock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />}
      <span>{display.label}</span>
    </span>
  );
}

export function AssessmentHistoryTable({
  skills,
  assessments,
  selectedSkillFilter,
  onChangeSkillFilter,
  loading,
  retryingId,
  openingId,
  onOpenAttempt,
  onRetryAttempt,
}: AssessmentHistoryTableProps) {
  const filtered =
    selectedSkillFilter === 'all'
      ? assessments
      : assessments.filter((a) => a.skill_id === selectedSkillFilter);

  const skillNameById = new Map(skills.map((s) => [s.id, s.name]));

  return (
    <section className="p-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] space-y-5">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-0.5">
          <h3 className="font-display text-lg font-semibold text-[#172554] dark:text-white">
            Assessment History
          </h3>
          <p className="text-sm text-[#334155] dark:text-slate-400">
            All previous attempts are preserved. Failed evaluations can be retried on the same attempt.
          </p>
        </div>

        {/* Interactive Skill Filter Control */}
        <div className="flex items-center gap-2 shrink-0">
          <label htmlFor="history-skill-filter" className="text-xs font-medium text-[#334155] dark:text-slate-400 whitespace-nowrap">
            Filter by skill
          </label>
          <select
            id="history-skill-filter"
            value={selectedSkillFilter}
            onChange={(event) => onChangeSkillFilter(event.target.value)}
            className="min-h-[40px] px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs sm:text-sm text-[#172554] dark:text-slate-100 cursor-pointer"
          >
            <option value="all">All skills ({assessments.length})</option>
            {skills.map((skill) => {
              const count = assessments.filter((a) => a.skill_id === skill.id).length;
              return (
                <option key={skill.id} value={skill.id}>
                  {skill.name} ({count})
                </option>
              );
            })}
          </select>
        </div>
      </div>

      {loading ? (
        <div className="py-10 flex items-center justify-center gap-2 text-sm text-[#334155] dark:text-slate-400">
          <Loader2 className="w-4 h-4 animate-spin text-[#6D5AE6]" aria-hidden="true" />
          <span>Loading assessment history…</span>
        </div>
      ) : filtered.length === 0 ? (
        <div className="py-10 px-4 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 text-center space-y-1.5">
          <p className="text-sm font-medium text-[#172554] dark:text-white">
            {selectedSkillFilter === 'all'
              ? 'No assessments taken yet'
              : 'No attempts for this skill yet'}
          </p>
          <p className="text-xs text-[#334155] dark:text-slate-400">
            Choose a skill above to begin your first 10-question diagnostic assessment.
          </p>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-[#334155] dark:text-slate-400">
                <th className="py-3 pr-4">Skill</th>
                <th className="py-3 pr-4">Attempt</th>
                <th className="py-3 pr-4">Status</th>
                <th className="py-3 pr-4">Score</th>
                <th className="py-3 pr-4">Proficiency</th>
                <th className="py-3 pr-4">Date</th>
                <th className="py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {filtered.map((item) => {
                const isCompleted = item.status === 'completed';
                const proficiency = isCompleted
                  ? getProficiencyDisplay(item.proficiency_band)
                  : null;
                const isOpening = openingId === item.id;
                const isRetrying = retryingId === item.id;
                const dateIso =
                  item.completed_at ?? item.last_failed_at ?? item.submitted_at ?? item.created_at;

                return (
                  <tr
                    key={item.id}
                    className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
                  >
                    <td className="py-3.5 pr-4 font-medium text-[#172554] dark:text-white whitespace-nowrap">
                      {item.skill_name ?? skillNameById.get(item.skill_id) ?? item.skill_id}
                    </td>
                    <td className="py-3.5 pr-4 font-mono text-xs text-[#334155] dark:text-slate-300 tabular-nums whitespace-nowrap">
                      #{item.attempt_number}
                      {item.retry_count > 0 ? ` · ${formatRetryCountLabel(item.retry_count)}` : ''}
                    </td>
                    <td className="py-3.5 pr-4">
                      <StatusCell status={item.status} />
                    </td>
                    <td className="py-3.5 pr-4 font-mono text-xs font-semibold text-[#172554] dark:text-white tabular-nums whitespace-nowrap">
                      {isCompleted && typeof item.total_score === 'number'
                        ? `${item.total_score} / ${item.max_score}`
                        : '—'}
                    </td>
                    <td className="py-3.5 pr-4 text-xs whitespace-nowrap">
                      {proficiency ? (
                        <span className={`font-semibold ${proficiency.textClass}`}>
                          {proficiency.label}
                        </span>
                      ) : (
                        <span className="text-[#334155] dark:text-slate-400">—</span>
                      )}
                    </td>
                    <td className="py-3.5 pr-4 font-mono text-xs text-[#334155] dark:text-slate-400 whitespace-nowrap tabular-nums">
                      {formatAssessmentDateTime(dateIso)}
                    </td>
                    <td className="py-3.5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center justify-end gap-2">
                        {item.status === 'failed' && (
                          <button
                            type="button"
                            onClick={() => onRetryAttempt(item.id)}
                            disabled={Boolean(retryingId) || Boolean(openingId)}
                            className="inline-flex items-center gap-1.5 min-h-[44px] px-3.5 py-2 rounded-lg bg-[#6D5AE6] hover:bg-[#5B48D6] text-white text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
                          >
                            {isRetrying ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                            ) : (
                              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                            )}
                            <span>{isRetrying ? 'Retrying…' : 'Retry'}</span>
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => onOpenAttempt(item)}
                          disabled={Boolean(openingId) || Boolean(retryingId)}
                          className="inline-flex items-center gap-1.5 min-h-[44px] px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-[#172554] dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer disabled:opacity-50"
                        >
                          {isOpening ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                          ) : item.status === 'in_progress' ? (
                            <Play className="w-3.5 h-3.5" aria-hidden="true" />
                          ) : (
                            <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                          )}
                          <span>
                            {item.status === 'completed'
                              ? 'View Results'
                              : item.status === 'in_progress'
                                ? 'Continue'
                                : item.status === 'evaluating'
                                  ? 'Check Status'
                                  : 'Details'}
                          </span>
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
