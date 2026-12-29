import { Clock, History } from 'lucide-react';
import type { LearningRoadmapRunSummary } from '../../../shared/types.ts';
import {
  formatRoadmapDateTime,
  formatRoadmapRunStatus,
} from '../../lib/roadmapPresentation.ts';

interface RoadmapHistoryListProps {
  roadmaps: LearningRoadmapRunSummary[];
  selectedRoadmapId: string | null;
  onSelect: (roadmapId: string) => void;
}

export function RoadmapHistoryList({
  roadmaps,
  selectedRoadmapId,
  onSelect,
}: RoadmapHistoryListProps) {
  if (roadmaps.length === 0) {
    return (
      <section className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] p-8 text-center space-y-2">
        <History className="w-6 h-6 text-slate-400 mx-auto" aria-hidden="true" />
        <h3 className="font-display text-base font-semibold text-[#172554] dark:text-white">
          No roadmap generations yet
        </h3>
        <p className="text-xs text-[#475569] dark:text-slate-400">
          Generate your first roadmap above to keep an immutable history of plans and track progress separately.
        </p>
      </section>
    );
  }

  return (
    <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] overflow-hidden">
      <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
        <h3 className="font-display text-base font-semibold text-[#172554] dark:text-white flex items-center gap-2">
          <History className="w-4 h-4 text-[#6D5AE6]" aria-hidden="true" />
          Roadmap Generation History
        </h3>
        <span className="text-xs font-mono text-[#475569] dark:text-slate-400 tabular-nums">
          {roadmaps.length} saved
        </span>
      </div>

      <ul className="divide-y divide-slate-100 dark:divide-slate-800">
        {roadmaps.map((item) => {
          const statusMeta = formatRoadmapRunStatus(item.status);
          const selected = selectedRoadmapId === item.id;
          return (
            <li key={item.id}>
              <button
                type="button"
                onClick={() => onSelect(item.id)}
                className={`w-full text-left px-5 py-4 transition-colors cursor-pointer flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                  selected
                    ? 'bg-[#6D5AE6]/8 dark:bg-[#6D5AE6]/15'
                    : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                }`}
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-mono font-semibold text-[#172554] dark:text-white">
                      #{item.roadmap_number}
                    </span>
                    <span className={`px-2 py-0.5 rounded text-[11px] font-semibold ${statusMeta.toneClass}`}>
                      {statusMeta.label}
                    </span>
                    <span className="text-[#475569] dark:text-slate-400 inline-flex items-center gap-1 tabular-nums">
                      <Clock className="w-3 h-3" aria-hidden="true" />
                      {item.duration_weeks}w · {item.weekly_hours}h/wk
                    </span>
                  </div>
                  <p className="text-sm font-semibold text-[#172554] dark:text-white truncate">
                    {item.target_role_title ?? item.target_role_id}
                  </p>
                  <p className="text-xs text-[#475569] dark:text-slate-400">
                    {formatRoadmapDateTime(item.completed_at ?? item.created_at)}
                  </p>
                </div>

                {item.status === 'completed' && (
                  <div className="text-left sm:text-right shrink-0 tabular-nums">
                    <p className="text-sm font-bold text-[#0F766E] dark:text-[#5EEAD4]">
                      {item.progress.completion_percent}%
                    </p>
                    <p className="text-[11px] text-[#475569] dark:text-slate-400">
                      {item.progress.completed_tasks}/{item.progress.total_tasks} tasks
                    </p>
                  </div>
                )}
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
