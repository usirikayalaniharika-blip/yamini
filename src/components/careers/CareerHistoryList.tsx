import { History, Eye, AlertCircle } from 'lucide-react';
import type { CareerRecommendationRunSummary } from '../../../shared/types.ts';
import {
  formatCareerDateTime,
  formatCareerFailureCode,
  formatRunStatusLabel,
} from '../../lib/careerPresentation.ts';

interface CareerHistoryListProps {
  runs: CareerRecommendationRunSummary[];
  selectedRunId: string | null;
  onSelectRun: (runId: string) => void;
}

export function CareerHistoryList({
  runs,
  selectedRunId,
  onSelectRun,
}: CareerHistoryListProps) {
  if (runs.length === 0) {
    return (
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-8 text-center">
        <History className="w-8 h-8 mx-auto text-slate-400" aria-hidden="true" />
        <h3 className="mt-3 font-display text-base font-semibold text-[#172554] dark:text-white">
          No Recommendation History Yet
        </h3>
        <p className="mt-1 text-sm text-[#475569] dark:text-slate-400 max-w-md mx-auto">
          Every recommendation run you generate is preserved here with its exact scoring version and evidence snapshot.
        </p>
      </div>
    );
  }

  return (
    <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] overflow-hidden">
      <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
        <h2 className="font-display text-base font-semibold text-[#172554] dark:text-white">
          Recommendation Run History
        </h2>
        <p className="text-xs text-[#475569] dark:text-slate-400 mt-0.5">
          Immutable log of all completed and failed recommendation runs.
        </p>
      </div>

      <ul className="divide-y divide-slate-200 dark:divide-slate-800">
        {runs.map((run) => {
          const statusMeta = formatRunStatusLabel(run.status);
          const isSelected = run.id === selectedRunId;
          return (
            <li
              key={run.id}
              className={`px-5 py-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 ${
                isSelected ? 'bg-[#6D5AE6]/5 dark:bg-[#6D5AE6]/10' : ''
              }`}
            >
              <div className="space-y-1 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-semibold text-[#172554] dark:text-white">
                    Run #{run.run_number}
                  </span>
                  <span className={`px-2 py-0.5 rounded text-[11px] font-semibold ${statusMeta.toneClass}`}>
                    {statusMeta.label}
                  </span>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    Scoring {run.scoring_version}
                  </span>
                </div>
                <p className="text-xs text-[#475569] dark:text-slate-400">
                  Started {formatCareerDateTime(run.created_at)}
                  {run.completed_at ? ` · Finished ${formatCareerDateTime(run.completed_at)}` : ''}
                  {run.status === 'completed' && run.expected_recommendations_count
                    ? ` · ${run.expected_recommendations_count} roles`
                    : ''}
                </p>
                {run.status === 'failed' && (
                  <p className="inline-flex items-start gap-1.5 text-xs text-rose-700 dark:text-rose-300 pt-0.5">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                    <span>{formatCareerFailureCode(run.error_code)}</span>
                  </p>
                )}
              </div>

              <button
                type="button"
                onClick={() => onSelectRun(run.id)}
                className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-4 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-[#172554] dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
              >
                <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                {run.status === 'completed' ? 'View Results' : 'Inspect Run'}
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
