import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Compass,
  FileText,
  ClipboardCheck,
  Loader2,
  Map as MapIcon,
  Sparkles,
} from 'lucide-react';
import type { RoadmapContextResponse } from '../../../shared/types.ts';
import { Link } from '../../lib/router.tsx';
import { formatAssessmentSkillLabel } from '../../lib/careerPresentation.ts';

interface RoadmapGeneratorFormProps {
  context: RoadmapContextResponse;
  selectedRoleId: string;
  weeklyHours: number;
  generating: boolean;
  onSelectRole: (roleId: string) => void;
  onSelectHours: (hours: number) => void;
  onGenerate: () => void;
}

export function RoadmapGeneratorForm({
  context,
  selectedRoleId,
  weeklyHours,
  generating,
  onSelectRole,
  onSelectHours,
  onGenerate,
}: RoadmapGeneratorFormProps) {
  const selectedRole = context.roles.find((r) => r.id === selectedRoleId) ?? null;
  const recommendedRankByRoleId = new Map(
    (context.latest_completed_recommendation_summary?.top_roles ?? []).map((r) => [
      r.role_id,
      r.rank_order,
    ]),
  );

  const evidence = context.completed_evidence_summary;

  return (
    <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 sm:p-6 space-y-6">
      <div className="space-y-1.5">
        <h2 className="font-display text-lg font-semibold text-[#172554] dark:text-white flex items-center gap-2">
          <MapIcon className="w-5 h-5 text-[#6D5AE6]" aria-hidden="true" />
          Generate Personalized Learning Roadmap
        </h2>
        <p className="text-sm text-[#334155] dark:text-slate-400">
          Select a target career role and your realistic weekly study availability. Your roadmap is grounded strictly in completed evidence only.
        </p>
      </div>

      {/* Completed-Only Evidence Readiness Strip */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 p-3.5 space-y-1">
          <div className="flex items-center gap-2 text-xs font-semibold text-[#172554] dark:text-slate-200">
            <FileText className="w-4 h-4 text-[#6D5AE6]" aria-hidden="true" />
            <span>Resume Analysis</span>
          </div>
          {evidence.has_completed_resume_analysis ? (
            <p className="text-xs text-[#0F766E] dark:text-[#5EEAD4] flex items-center gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>Completed ({evidence.completed_resume_career_role || 'Role set'})</span>
            </p>
          ) : (
            <p className="text-xs text-[#B45309] dark:text-[#FCD34D]">
              None completed ·{' '}
              <Link to="/resumes" className="underline font-medium">
                Analyze resume
              </Link>
            </p>
          )}
        </div>

        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 p-3.5 space-y-1">
          <div className="flex items-center gap-2 text-xs font-semibold text-[#172554] dark:text-slate-200">
            <ClipboardCheck className="w-4 h-4 text-[#14B8A6]" aria-hidden="true" />
            <span>Skill Assessments</span>
          </div>
          {evidence.completed_assessments_count > 0 ? (
            <p className="text-xs text-[#0F766E] dark:text-[#5EEAD4] flex items-center gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>
                {evidence.completed_assessments_count} completed (
                {evidence.assessed_skill_ids.length} skill
                {evidence.assessed_skill_ids.length === 1 ? '' : 's'})
              </span>
            </p>
          ) : (
            <p className="text-xs text-[#B45309] dark:text-[#FCD34D]">
              None completed ·{' '}
              <Link to="/assessments" className="underline font-medium">
                Take diagnostic
              </Link>
            </p>
          )}
        </div>

        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 p-3.5 space-y-1">
          <div className="flex items-center gap-2 text-xs font-semibold text-[#172554] dark:text-slate-200">
            <Compass className="w-4 h-4 text-[#6D5AE6]" aria-hidden="true" />
            <span>Career Recommendations</span>
          </div>
          {context.latest_completed_recommendation_summary ? (
            <p className="text-xs text-[#0F766E] dark:text-[#5EEAD4] flex items-center gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>
                Run #{context.latest_completed_recommendation_summary.run_number} linked
              </span>
            </p>
          ) : (
            <p className="text-xs text-[#B45309] dark:text-[#FCD34D]">
              None completed ·{' '}
              <Link to="/careers" className="underline font-medium">
                View Career Paths
              </Link>
            </p>
          )}
        </div>
      </div>

      {!evidence.profile_available && (
        <div
          role="alert"
          className="rounded-lg border border-amber-300 dark:border-amber-700/70 bg-amber-50 dark:bg-amber-950/30 p-3.5 flex items-start gap-2.5 text-xs text-amber-950 dark:text-amber-200"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-[#B45309]" aria-hidden="true" />
          <p>
            Complete your student profile before generating a roadmap.{' '}
            <Link to="/profile" className="underline font-semibold">
              Go to Profile Settings
            </Link>
          </p>
        </div>
      )}

      {/* Role & Hours Controls */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-7 space-y-2">
          <label
            htmlFor="roadmap-target-role"
            className="block text-xs font-semibold uppercase tracking-wide text-[#172554] dark:text-slate-200"
          >
            Target Career Role
          </label>
          <select
            id="roadmap-target-role"
            value={selectedRoleId}
            onChange={(e) => onSelectRole(e.target.value)}
            disabled={generating || context.roles.length === 0}
            className="w-full min-h-[44px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 text-sm text-[#172554] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#6D5AE6]"
          >
            {context.roles.map((role) => {
              const rank = recommendedRankByRoleId.get(role.id);
              return (
                <option key={role.id} value={role.id}>
                  {role.title} — {role.domain}
                  {rank ? ` (Recommended #${rank})` : ''}
                </option>
              );
            })}
          </select>

          {selectedRole && (
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3.5 space-y-2">
              <p className="text-xs text-[#334155] dark:text-slate-300 leading-relaxed">
                {selectedRole.overview}
              </p>
              <div className="flex flex-wrap gap-1.5 text-[11px] text-[#475569] dark:text-slate-400">
                <span className="font-semibold text-[#172554] dark:text-slate-200">
                  Required skills:
                </span>
                {selectedRole.required_skills.map((skill, idx) => (
                  <span key={skill.name}>
                    {skill.name}
                    {skill.importance === 'core' ? '*' : ''}
                    {idx < selectedRole.required_skills.length - 1 ? ',' : ''}
                  </span>
                ))}
              </div>
              {evidence.assessed_skill_ids.length > 0 && (
                <p className="text-[11px] text-[#0F766E] dark:text-[#5EEAD4]">
                  Assessed diagnostics included:{' '}
                  {evidence.assessed_skill_ids.map(formatAssessmentSkillLabel).join(', ')}
                </p>
              )}
            </div>
          )}
        </div>

        <div className="lg:col-span-5 space-y-2.5">
          <span className="block text-xs font-semibold uppercase tracking-wide text-[#172554] dark:text-slate-200 flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5 text-[#6D5AE6]" aria-hidden="true" />
            Weekly Learning Availability
          </span>
          <div className="grid grid-cols-4 sm:grid-cols-7 lg:grid-cols-4 gap-2">
            {context.weekly_hours_options.map((hours) => {
              const active = weeklyHours === hours;
              return (
                <button
                  key={hours}
                  type="button"
                  onClick={() => onSelectHours(hours)}
                  disabled={generating}
                  className={`min-h-[42px] px-2 rounded-lg border text-xs font-semibold transition-colors cursor-pointer tabular-nums ${
                    active
                      ? 'border-[#6D5AE6] bg-[#6D5AE6] text-white'
                      : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-[#172554] dark:text-slate-200 hover:border-[#6D5AE6]'
                  }`}
                >
                  {hours}h/wk
                </button>
              );
            })}
          </div>
          <p className="text-xs text-[#475569] dark:text-slate-400">
            Timeline length adapts automatically to your identified skill gaps and weekly availability (2–24 weeks).
          </p>

          <button
            type="button"
            onClick={onGenerate}
            disabled={generating || !selectedRoleId || !evidence.profile_available}
            className="w-full min-h-[44px] mt-2 inline-flex items-center justify-center gap-2 rounded-lg bg-[#6D5AE6] hover:bg-[#5B48D6] disabled:opacity-60 disabled:cursor-not-allowed text-white text-sm font-semibold transition-colors cursor-pointer"
          >
            {generating ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                Generating Roadmap...
              </>
            ) : (
              <>
                <Sparkles className="w-4 h-4" aria-hidden="true" />
                Generate Learning Roadmap
              </>
            )}
          </button>
        </div>
      </div>

      <p className="text-[11px] text-[#475569] dark:text-slate-400 border-t border-slate-100 dark:border-slate-800 pt-3">
        {context.disclaimer}
      </p>
    </section>
  );
}
