import {
  ArrowRight,
  CheckCircle2,
  ClipboardCheck,
  Compass,
  FileText,
  Map as MapIcon,
  ShieldAlert,
} from 'lucide-react';
import type { MentorContextSnapshot } from '../../../shared/types.ts';
import { Link } from '../../lib/router.tsx';

interface MentorContextPanelProps {
  context: MentorContextSnapshot;
  onAskAboutTask: (prompt: string) => void;
  disabled?: boolean;
}

export function MentorContextPanel({
  context,
  onAskAboutTask,
  disabled = false,
}: MentorContextPanelProps) {
  return (
    <aside className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-4 space-y-4 overflow-y-auto">
      <div className="space-y-1 border-b border-slate-100 dark:border-slate-800 pb-3">
        <h3 className="font-display text-sm font-semibold text-[#172554] dark:text-white">
          Grounded Student Context
        </h3>
        <p className="text-[11px] text-[#475569] dark:text-slate-400">
          Completed evidence only. Claimed skills are never treated as demonstrated.
        </p>
      </div>

      {/* Target Role */}
      <div className="space-y-1">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-[#475569] dark:text-slate-400 flex items-center gap-1.5">
          <Compass className="w-3.5 h-3.5 text-[#6D5AE6]" aria-hidden="true" />
          Target Role
        </p>
        <p className="text-xs font-semibold text-[#172554] dark:text-white">
          {context.target_role_title ?? 'Not selected yet'}
        </p>
        {context.latest_recommendation && (
          <Link
            to="/careers"
            className="inline-flex items-center gap-1 text-[11px] font-medium text-[#6D5AE6] dark:text-[#C4BAFF] hover:underline"
          >
            Recommendation Run #{context.latest_recommendation.run_number}
            <ArrowRight className="w-3 h-3" aria-hidden="true" />
          </Link>
        )}
      </div>

      {/* Completed Resume Evidence */}
      <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 p-3 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-semibold text-[#172554] dark:text-slate-200 flex items-center gap-1.5">
            <FileText className="w-3.5 h-3.5 text-[#6D5AE6]" aria-hidden="true" />
            Resume Evidence
          </span>
          <Link
            to="/resumes"
            className="text-[11px] font-medium text-[#6D5AE6] dark:text-[#C4BAFF] hover:underline"
          >
            Open
          </Link>
        </div>

        {context.resume_analysis ? (
          <div className="space-y-1.5 text-[11px]">
            <p className="text-[#0F766E] dark:text-[#5EEAD4] font-medium flex items-center gap-1">
              <CheckCircle2 className="w-3 h-3 shrink-0" aria-hidden="true" />
              Demonstrated ({context.resume_analysis.demonstrated_skills.length})
            </p>
            <p className="text-[#334155] dark:text-slate-300 leading-relaxed">
              {context.resume_analysis.demonstrated_skills.slice(0, 6).join(', ') || 'None verified yet'}
            </p>
            {context.resume_analysis.claimed_skills.length > 0 && (
              <>
                <p className="text-[#B45309] dark:text-[#FCD34D] font-medium pt-1">
                  Claimed only ({context.resume_analysis.claimed_skills.length})
                </p>
                <p className="text-[#475569] dark:text-slate-400 leading-relaxed">
                  {context.resume_analysis.claimed_skills.slice(0, 6).join(', ')}
                </p>
              </>
            )}
          </div>
        ) : (
          <p className="text-[11px] text-[#475569] dark:text-slate-400">
            No completed resume analysis linked yet.
          </p>
        )}
      </div>

      {/* Completed Assessments */}
      <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 p-3 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-semibold text-[#172554] dark:text-slate-200 flex items-center gap-1.5">
            <ClipboardCheck className="w-3.5 h-3.5 text-[#14B8A6]" aria-hidden="true" />
            Diagnostics ({context.completed_assessments.length})
          </span>
          <Link
            to="/assessments"
            className="text-[11px] font-medium text-[#6D5AE6] dark:text-[#C4BAFF] hover:underline"
          >
            Open
          </Link>
        </div>

        {context.completed_assessments.length > 0 ? (
          <ul className="space-y-1.5 text-[11px]">
            {context.completed_assessments.slice(0, 5).map((item) => (
              <li
                key={item.assessment_id}
                className="flex items-center justify-between gap-2 text-[#334155] dark:text-slate-300"
              >
                <span className="truncate">{item.skill_name}</span>
                <span className="font-mono font-semibold tabular-nums text-[#0F766E] dark:text-[#5EEAD4] shrink-0">
                  {item.total_score}/100
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-[11px] text-[#475569] dark:text-slate-400">
            No completed diagnostics yet.
          </p>
        )}
      </div>

      {/* Active Completed Roadmap & Next Tasks */}
      <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 p-3 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-semibold text-[#172554] dark:text-slate-200 flex items-center gap-1.5">
            <MapIcon className="w-3.5 h-3.5 text-[#6D5AE6]" aria-hidden="true" />
            Learning Roadmap
          </span>
          <Link
            to="/roadmap"
            className="text-[11px] font-medium text-[#6D5AE6] dark:text-[#C4BAFF] hover:underline"
          >
            Open
          </Link>
        </div>

        {context.active_roadmap ? (
          <div className="space-y-2">
            <div className="flex items-center justify-between text-[11px] text-[#334155] dark:text-slate-300 tabular-nums">
              <span>Roadmap #{context.active_roadmap.roadmap_number}</span>
              <span className="font-semibold text-[#0F766E] dark:text-[#5EEAD4]">
                {context.active_roadmap.completion_percent}% ({context.active_roadmap.completed_tasks}/
                {context.active_roadmap.total_tasks})
              </span>
            </div>
            <div className="h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
              <div
                className="h-full rounded-full bg-[#14B8A6]"
                style={{
                  width: `${Math.max(0, Math.min(100, context.active_roadmap.completion_percent))}%`,
                }}
              />
            </div>

            {context.next_recommended_tasks.length > 0 && (
              <div className="space-y-1.5 pt-1">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-[#475569] dark:text-slate-400">
                  Next tasks (click to ask)
                </p>
                {context.next_recommended_tasks.slice(0, 3).map((task) => (
                  <button
                    key={task.task_id}
                    type="button"
                    disabled={disabled}
                    onClick={() =>
                      onAskAboutTask(
                        `Help me tackle my Week ${task.week_number} roadmap task "${task.title}" and explain why it matters for my ${context.active_roadmap?.target_role_title ?? 'target role'}.`,
                      )
                    }
                    className="w-full text-left rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 hover:border-[#6D5AE6] transition-colors cursor-pointer disabled:opacity-50"
                  >
                    <p className="text-[11px] font-medium text-[#172554] dark:text-slate-100 line-clamp-2">
                      W{task.week_number}: {task.title}
                    </p>
                    <p className="text-[10px] text-[#64748B] dark:text-slate-400 tabular-nums mt-0.5">
                      {task.estimated_hours}h · {task.status.replace('_', ' ')}
                    </p>
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : (
          <p className="text-[11px] text-[#475569] dark:text-slate-400">
            No completed roadmap yet.
          </p>
        )}
      </div>

      {/* Missing Evidence Notice */}
      {context.missing_evidence.length > 0 && (
        <div className="rounded-lg border border-amber-200 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/20 p-3 space-y-1">
          <p className="text-[11px] font-semibold text-[#B45309] dark:text-[#FCD34D] flex items-center gap-1.5">
            <ShieldAlert className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            Missing evidence
          </p>
          <ul className="list-disc list-inside space-y-0.5 text-[11px] text-amber-900/90 dark:text-amber-200/90">
            {context.missing_evidence.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </div>
      )}
    </aside>
  );
}
