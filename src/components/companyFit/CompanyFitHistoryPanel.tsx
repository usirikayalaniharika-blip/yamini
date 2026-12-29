import type { CompanyFitRunSummary } from '../../../shared/types.ts';
import {
  formatCompanyFitDateTime,
  formatCompanyFitFailureCode,
  formatCompanyFitRunStatus,
} from '../../lib/companyFitPresentation.ts';

interface CompanyFitHistoryPanelProps {
  runs: CompanyFitRunSummary[];
  selectedRunId: string | null;
  onSelectRun: (runId: string) => void;
}

export function CompanyFitHistoryPanel({
  runs,
  selectedRunId,
  onSelectRun,
}: CompanyFitHistoryPanelProps) {
  if (runs.length === 0) {
    return (
      <div className="p-10 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] text-center space-y-2">
        <p className="font-display text-base font-semibold text-[#172554] dark:text-white">
          No matching history yet
        </p>
        <p className="text-sm text-[#475569] dark:text-slate-400">
          Generate your first Company Fit evaluation to compare your completed evidence against structured role criteria.
        </p>
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] overflow-x-auto">
      <table className="w-full text-left border-collapse text-sm">
        <thead>
          <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-[#334155] dark:text-slate-400">
            <th className="py-3 px-4">Run</th>
            <th className="py-3 px-4">Status</th>
            <th className="py-3 px-4">Filters</th>
            <th className="py-3 px-4">Data Source</th>
            <th className="py-3 px-4">Created</th>
            <th className="py-3 px-4 text-right">Action</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
          {runs.map((run) => {
            const status = formatCompanyFitRunStatus(run.status);
            const selected = run.id === selectedRunId;
            return (
              <tr
                key={run.id}
                className={`${
                  selected ? 'bg-[#6D5AE6]/5 dark:bg-[#6D5AE6]/10' : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                } transition-colors`}
              >
                <td className="py-3 px-4 font-mono text-xs font-semibold text-[#172554] dark:text-white tabular-nums whitespace-nowrap">
                  #{run.run_number}
                </td>
                <td className="py-3 px-4 whitespace-nowrap">
                  <span className={`text-xs font-semibold ${status.textClass}`}>{status.label}</span>
                  {run.status === 'failed' && (
                    <p className="text-[11px] text-[#475569] dark:text-slate-400 max-w-xs truncate">
                      {formatCompanyFitFailureCode(run.error_code)}
                    </p>
                  )}
                </td>
                <td className="py-3 px-4 text-xs text-[#334155] dark:text-slate-300 whitespace-nowrap">
                  {run.filter_domain ?? 'All domains'}
                  {run.filter_experience_level ? ` · ${run.filter_experience_level}` : ''}
                </td>
                <td className="py-3 px-4 text-xs text-[#475569] dark:text-slate-400 whitespace-nowrap">
                  {run.data_source_summary === 'curated_sample_only'
                    ? 'Curated sample'
                    : run.data_source_summary === 'verified_external_only'
                      ? 'Verified provider'
                      : 'Mixed'}
                </td>
                <td className="py-3 px-4 font-mono text-xs text-[#475569] dark:text-slate-400 tabular-nums whitespace-nowrap">
                  {formatCompanyFitDateTime(run.created_at)}
                </td>
                <td className="py-3 px-4 text-right whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => onSelectRun(run.id)}
                    className="min-h-[34px] px-3 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-[#172554] dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                  >
                    {run.status === 'completed' ? 'View matches' : 'View details'}
                  </button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
