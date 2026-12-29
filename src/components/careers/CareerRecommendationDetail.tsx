import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ClipboardCheck,
  Compass,
  HelpCircle,
  Info,
  Map,
} from 'lucide-react';
import type { CareerRecommendationItem } from '../../../shared/types.ts';
import { Link } from '../../lib/router.tsx';
import {
  DEFAULT_CAREER_DISCLAIMER,
  formatAssessmentSkillLabel,
  formatConfidenceLevel,
  formatEvidenceStatus,
} from '../../lib/careerPresentation.ts';

interface CareerRecommendationDetailProps {
  recommendation: CareerRecommendationItem;
  disclaimer?: string;
}

function ScoreMeter({
  label,
  value,
  hint,
  barClass,
}: {
  label: string;
  value: number;
  hint: string;
  barClass: string;
}) {
  const safeVal = Math.max(0, Math.min(100, Math.round(value)));
  return (
    <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 p-3.5 space-y-2">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-xs font-semibold text-[#172554] dark:text-slate-200">{label}</span>
        <span className="font-display text-lg font-bold tabular-nums text-[#172554] dark:text-white">
          {safeVal}
          <span className="text-xs font-normal text-slate-500 dark:text-slate-400">/100</span>
        </span>
      </div>
      <div className="h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
        <div className={`h-full rounded-full transition-all ${barClass}`} style={{ width: `${safeVal}%` }} />
      </div>
      <p className="text-[11px] text-[#475569] dark:text-slate-400">{hint}</p>
    </div>
  );
}

export function CareerRecommendationDetail({
  recommendation,
  disclaimer = DEFAULT_CAREER_DISCLAIMER,
}: CareerRecommendationDetailProps) {
  const confidence = formatConfidenceLevel(recommendation.confidence_level);
  const demonstratedSkills = recommendation.matching_skills.filter(
    (item) => item.evidence_status === 'demonstrated',
  );
  const claimedSkills = recommendation.matching_skills.filter(
    (item) => item.evidence_status === 'claimed',
  );

  return (
    <article className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] overflow-hidden">
      {/* Header */}
      <div className="p-5 sm:p-6 border-b border-slate-200 dark:border-slate-800 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="font-semibold text-[#6D5AE6] dark:text-[#C4BAFF]">
                Rank #{recommendation.rank_order}
              </span>
              <span className="text-slate-400">·</span>
              <span className="text-[#475569] dark:text-slate-400">
                {recommendation.role_domain ?? 'Career Path'}
              </span>
            </div>
            <h3 className="font-display text-xl font-bold text-[#172554] dark:text-white mt-1">
              {recommendation.role_title ?? recommendation.role_id}
            </h3>
            {recommendation.role_overview && (
              <p className="text-sm text-[#334155] dark:text-slate-300 mt-1.5 max-w-2xl leading-relaxed">
                {recommendation.role_overview}
              </p>
            )}
          </div>
          <span
            className={`inline-flex items-center px-2.5 py-1 rounded-md text-xs font-semibold shrink-0 ${confidence.toneClass}`}
          >
            {confidence.label}
          </span>
        </div>

        {/* Separate deterministic scores */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <ScoreMeter
            label="Overall Suitability"
            value={recommendation.suitability_score}
            hint="Weighted: 65% Evidence + 35% Interest Alignment"
            barClass="bg-[#6D5AE6]"
          />
          <ScoreMeter
            label="Skill Evidence Score"
            value={recommendation.evidence_score}
            hint="Completed assessments & resume evidence only"
            barClass="bg-[#14B8A6]"
          />
          <ScoreMeter
            label="Interest Alignment"
            value={recommendation.interest_alignment_score}
            hint="Based on target roles, domains & stated interests"
            barClass="bg-[#172554] dark:bg-indigo-400"
          />
        </div>

        <p className="inline-flex items-start gap-2 text-xs text-[#475569] dark:text-slate-400 bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2">
          <Info className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[#6D5AE6]" aria-hidden="true" />
          <span>{disclaimer}</span>
        </p>
      </div>

      {/* Body */}
      <div className="p-5 sm:p-6 space-y-6">
        {/* Rationale */}
        <section className="space-y-1.5">
          <h4 className="font-display text-sm font-semibold text-[#172554] dark:text-white flex items-center gap-2">
            <Compass className="w-4 h-4 text-[#6D5AE6]" aria-hidden="true" />
            Why This Role Matches Your Current Profile
          </h4>
          <p className="text-sm text-[#334155] dark:text-slate-300 leading-relaxed">
            {recommendation.rationale}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">{confidence.description}</p>
        </section>

        {/* Evidence Breakdown: Demonstrated vs Claimed vs Missing / Not Yet Assessed */}
        <section className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-4 space-y-3">
            <h4 className="text-xs font-semibold uppercase tracking-wide text-[#172554] dark:text-slate-200">
              Matched Skills (Demonstrated vs Claimed)
            </h4>
            {demonstratedSkills.length === 0 && claimedSkills.length === 0 ? (
              <p className="text-xs text-[#475569] dark:text-slate-400">
                No matching skills found yet in completed resume analyses or assessments.
              </p>
            ) : (
              <ul className="space-y-2.5">
                {[...demonstratedSkills, ...claimedSkills].map((item) => {
                  const statusMeta = formatEvidenceStatus(item.evidence_status);
                  return (
                    <li
                      key={`${item.skill}-${item.source}`}
                      className="rounded-md bg-slate-50 dark:bg-slate-900/60 p-2.5 space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-[#172554] dark:text-white inline-flex items-center gap-1.5">
                          {item.evidence_status === 'demonstrated' ? (
                            <CheckCircle2 className="w-3.5 h-3.5 text-[#14B8A6] shrink-0" aria-hidden="true" />
                          ) : (
                            <AlertTriangle className="w-3.5 h-3.5 text-[#F59E0B] shrink-0" aria-hidden="true" />
                          )}
                          {item.skill}
                        </span>
                        <span className={`px-2 py-0.5 rounded text-[11px] font-semibold shrink-0 ${statusMeta.toneClass}`}>
                          {statusMeta.label}
                        </span>
                      </div>
                      <p className="text-[11px] text-[#475569] dark:text-slate-400">
                        {item.evidence_note}
                      </p>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-4 space-y-4">
            <div className="space-y-2.5">
              <h4 className="text-xs font-semibold uppercase tracking-wide text-[#172554] dark:text-slate-200">
                Missing Skills
              </h4>
              {recommendation.missing_skills.length === 0 ? (
                <p className="text-xs text-[#0F766E] dark:text-[#5EEAD4]">
                  No missing required skills identified from current role criteria.
                </p>
              ) : (
                <ul className="space-y-2">
                  {recommendation.missing_skills.map((gap) => (
                    <li
                      key={gap.skill}
                      className="flex flex-wrap items-center justify-between gap-2 text-xs rounded-md bg-slate-50 dark:bg-slate-900/60 px-3 py-2"
                    >
                      <span className="font-medium text-[#172554] dark:text-slate-200">
                        {gap.skill}{' '}
                        <span className="text-[11px] font-normal text-slate-500 dark:text-slate-400">
                          ({gap.importance})
                        </span>
                      </span>
                      {gap.assessment_available && (
                        <Link
                          to="/assessments"
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#6D5AE6] dark:text-[#C4BAFF] hover:underline"
                        >
                          <ClipboardCheck className="w-3.5 h-3.5" aria-hidden="true" />
                          Assess
                        </Link>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {recommendation.not_yet_assessed_skills.length > 0 && (
              <div className="space-y-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                <h5 className="text-xs font-semibold uppercase tracking-wide text-[#475569] dark:text-slate-300 inline-flex items-center gap-1.5">
                  <HelpCircle className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                  Not Yet Assessed
                </h5>
                <ul className="space-y-1.5">
                  {recommendation.not_yet_assessed_skills.map((item) => (
                    <li key={item.skill} className="text-xs text-[#475569] dark:text-slate-400">
                      <strong className="font-medium text-[#172554] dark:text-slate-200">
                        {item.skill}:
                      </strong>{' '}
                      {item.reason}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </section>

        {/* Development Priorities & Next Steps */}
        <section className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="space-y-2.5">
            <h4 className="font-display text-sm font-semibold text-[#172554] dark:text-white">
              Development Priorities
            </h4>
            <ul className="space-y-2.5">
              {recommendation.development_priorities.map((priority, idx) => (
                <li
                  key={`${priority.title}-${idx}`}
                  className="rounded-lg border border-slate-200 dark:border-slate-800 p-3.5 space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#172554] dark:text-white">
                      {priority.title}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-semibold uppercase shrink-0 ${
                        priority.priority === 'high'
                          ? 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300'
                          : priority.priority === 'medium'
                          ? 'bg-[#F59E0B]/15 text-[#B45309] dark:bg-[#F59E0B]/20 dark:text-[#FCD34D]'
                          : 'bg-slate-200/80 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                      }`}
                    >
                      {priority.priority}
                    </span>
                  </div>
                  <p className="text-xs text-[#334155] dark:text-slate-300 leading-relaxed">
                    {priority.action}
                  </p>
                  {priority.linked_skill_id && (
                    <Link
                      to="/assessments"
                      className="inline-flex items-center gap-1 text-xs font-semibold text-[#6D5AE6] dark:text-[#C4BAFF] hover:underline"
                    >
                      Practice: {formatAssessmentSkillLabel(priority.linked_skill_id)}
                      <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                    </Link>
                  )}
                </li>
              ))}
            </ul>
          </div>

          <div className="space-y-4">
            <div className="space-y-2.5">
              <h4 className="font-display text-sm font-semibold text-[#172554] dark:text-white">
                Recommended Next Steps
              </h4>
              <ol className="space-y-2 list-decimal list-inside text-sm text-[#334155] dark:text-slate-300">
                {recommendation.recommended_next_steps.map((step, idx) => (
                  <li key={`${idx}-${step.slice(0, 16)}`} className="leading-relaxed">
                    {step}
                  </li>
                ))}
              </ol>
            </div>

            {/* Learning Roadmap Integration Handoff */}
            <div className="rounded-lg border border-[#6D5AE6]/40 bg-[#6D5AE6]/5 dark:bg-[#6D5AE6]/10 p-4 flex items-start gap-3">
              <Map className="w-5 h-5 text-[#6D5AE6] shrink-0 mt-0.5" aria-hidden="true" />
              <div className="space-y-2">
                <p className="text-xs font-semibold text-[#172554] dark:text-white">
                  Learning Roadmap Generator · Phase 5
                </p>
                <p className="text-xs text-[#475569] dark:text-slate-300">
                  Build a personalized week-by-week roadmap for{' '}
                  <span className="font-medium">{recommendation.role_title ?? recommendation.role_id}</span>{' '}
                  (key: <code className="text-[11px]">{recommendation.roadmap_entry_key}</code>) grounded in your completed evidence and weekly availability.
                </p>
                <Link
                  to={`/roadmap?role=${encodeURIComponent(recommendation.role_id)}`}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#6D5AE6] dark:text-[#C4BAFF] hover:underline"
                >
                  Open Learning Roadmap
                  <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                </Link>
              </div>
            </div>
          </div>
        </section>
      </div>
    </article>
  );
}
