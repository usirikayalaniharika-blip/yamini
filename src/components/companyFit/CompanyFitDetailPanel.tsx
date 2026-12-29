import { ArrowRight } from 'lucide-react';
import type { CompanyFitMatchItem } from '../../../shared/types.ts';
import { Link } from '../../lib/router.tsx';
import {
  formatDataSourceLabel,
  formatExperienceLevel,
  formatFitBandTextClass,
  formatWorkMode,
  isSafeExternalSourceUrl,
} from '../../lib/companyFitPresentation.ts';

interface CompanyFitDetailPanelProps {
  match: CompanyFitMatchItem;
}

function ScoreBar({
  label,
  weight,
  score,
}: {
  label: string;
  weight: string;
  score: number;
}) {
  const clamped = Math.max(0, Math.min(100, Math.round(score)));
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="font-medium text-[#172554] dark:text-slate-100">
          {label} <span className="text-[#64748B] dark:text-slate-400">({weight})</span>
        </span>
        <span className="font-mono font-semibold text-[#172554] dark:text-white tabular-nums">
          {clamped} / 100
        </span>
      </div>
      <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
        <div
          className="h-full rounded-full bg-[#6D5AE6] dark:bg-[#8B7BFF]"
          style={{ width: `${clamped}%` }}
        />
      </div>
    </div>
  );
}

export function CompanyFitDetailPanel({ match }: CompanyFitDetailPanelProps) {
  const role = match.company_role;
  const safeUrl =
    role && role.data_source === 'verified_external_provider' && isSafeExternalSourceUrl(role.source_url)
      ? role.source_url
      : null;

  return (
    <div className="p-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 pb-5 border-b border-slate-100 dark:border-slate-800">
        <div className="space-y-1.5 min-w-0">
          <div className="flex flex-wrap items-center gap-2 text-xs text-[#475569] dark:text-slate-400">
            <span className="font-mono tabular-nums">Rank #{match.rank_order}</span>
            <span aria-hidden="true">·</span>
            <span>{role ? formatDataSourceLabel(role.data_source) : 'Curated sample data'}</span>
            {role && (
              <>
                <span aria-hidden="true">·</span>
                <span>{formatExperienceLevel(role.experience_level)}</span>
                <span aria-hidden="true">·</span>
                <span>{formatWorkMode(role.work_mode)}</span>
              </>
            )}
          </div>
          <h3 className="font-display text-xl font-semibold text-[#172554] dark:text-white">
            {role?.title ?? match.company_role_id}
          </h3>
          <p className="text-sm text-[#334155] dark:text-slate-300">
            {role?.company_name ?? 'Illustrative organization'}
            {role?.location_label ? ` · ${role.location_label}` : ''}
          </p>
        </div>

        <div className="sm:text-right shrink-0 space-y-0.5">
          <p className="text-xs text-[#475569] dark:text-slate-400">Deterministic Fit Score</p>
          <p className="font-mono text-3xl font-bold text-[#172554] dark:text-white tabular-nums">
            {match.fit_score}
            <span className="text-base font-medium text-[#64748B] dark:text-slate-400"> / 100</span>
          </p>
          <p className={`text-xs font-semibold ${formatFitBandTextClass(match.fit_band)}`}>
            {match.fit_band} · {match.confidence_level} confidence
          </p>
        </div>
      </div>

      {/* Transparent Formula Breakdown */}
      <div className="space-y-3">
        <h4 className="font-display text-sm font-semibold text-[#172554] dark:text-white">
          Score Breakdown
        </h4>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <ScoreBar
            label="Skill Evidence"
            weight="60%"
            score={match.skill_evidence_score}
          />
          <ScoreBar
            label="Experience Artifacts"
            weight="20%"
            score={match.experience_fit_score}
          />
          <ScoreBar
            label="Career Goal Alignment"
            weight="20%"
            score={match.goal_alignment_score}
          />
        </div>
        <p className="text-xs text-[#475569] dark:text-slate-400 leading-relaxed">
          {match.experience_evidence.summary} Hiring status:{' '}
          <span className="font-medium text-[#172554] dark:text-slate-200">
            {role?.hiring_status === 'open'
              ? 'Open (verified provider)'
              : role?.hiring_status === 'closed'
                ? 'Closed'
                : 'Not verified (benchmark only)'}
          </span>
          .
        </p>
      </div>

      {/* Qualitative Explanation */}
      <div className="pt-5 border-t border-slate-100 dark:border-slate-800 space-y-2">
        <h4 className="font-display text-sm font-semibold text-[#172554] dark:text-white">
          Evidence-Linked Summary
        </h4>
        <p className="text-sm leading-relaxed text-[#334155] dark:text-slate-300">
          {match.qualitative_explanation}
        </p>
      </div>

      {/* Demonstrated vs Claimed vs Missing Skills */}
      <div className="pt-5 border-t border-slate-100 dark:border-slate-800 grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <h4 className="text-sm font-semibold text-[#0F766E] dark:text-[#5EEAD4]">
              Demonstrated Skills
            </h4>
            <span className="font-mono text-xs text-[#475569] dark:text-slate-400 tabular-nums">
              {match.matching_skills.length}
            </span>
          </div>
          {match.matching_skills.length === 0 ? (
            <p className="text-xs text-[#475569] dark:text-slate-400">
              No assessment-verified or project-demonstrated matches yet.
            </p>
          ) : (
            <ul className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              {match.matching_skills.map((item) => (
                <li key={item.skill} className="py-2 space-y-0.5">
                  <p className="font-medium text-[#172554] dark:text-white">
                    {item.skill} · {item.importance}
                  </p>
                  <p className="text-[#475569] dark:text-slate-400 leading-relaxed">
                    {item.evidence_note}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <h4 className="text-sm font-semibold text-[#B45309] dark:text-[#FBBF24]">
              Claimed Only (Unverified)
            </h4>
            <span className="font-mono text-xs text-[#475569] dark:text-slate-400 tabular-nums">
              {match.claimed_skills.length}
            </span>
          </div>
          {match.claimed_skills.length === 0 ? (
            <p className="text-xs text-[#475569] dark:text-slate-400">
              No claimed-only skills flagged for this role.
            </p>
          ) : (
            <ul className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              {match.claimed_skills.map((item) => (
                <li key={item.skill} className="py-2 space-y-0.5">
                  <p className="font-medium text-[#172554] dark:text-white">
                    {item.skill} · {item.importance}
                  </p>
                  <p className="text-[#475569] dark:text-slate-400 leading-relaxed">
                    {item.evidence_note}
                  </p>
                  {item.mapped_assessment_skill_id && (
                    <Link
                      to="/assessments"
                      className="inline-flex items-center gap-1 pt-0.5 font-semibold text-[#6D5AE6] dark:text-[#C4BAFF] hover:underline"
                    >
                      Verify in Skill Assessments
                      <ArrowRight className="w-3 h-3" aria-hidden="true" />
                    </Link>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <h4 className="text-sm font-semibold text-rose-700 dark:text-rose-300">
              Missing Skills
            </h4>
            <span className="font-mono text-xs text-[#475569] dark:text-slate-400 tabular-nums">
              {match.missing_skills.length}
            </span>
          </div>
          {match.missing_skills.length === 0 ? (
            <p className="text-xs text-[#475569] dark:text-slate-400">
              All listed required skills have at least partial completed evidence.
            </p>
          ) : (
            <ul className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              {match.missing_skills.map((item) => (
                <li key={item.skill} className="py-2 space-y-0.5">
                  <p className="font-medium text-[#172554] dark:text-white">
                    {item.skill} · {item.importance}
                  </p>
                  <p className="text-[#475569] dark:text-slate-400">
                    {item.assessment_available
                      ? 'Internal diagnostic available to build verified evidence.'
                      : 'Add project evidence or coursework to demonstrate this skill.'}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {/* Improvement Areas & Next Steps */}
      <div className="pt-5 border-t border-slate-100 dark:border-slate-800 grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="space-y-2.5">
          <h4 className="font-display text-sm font-semibold text-[#172554] dark:text-white">
            Priority Improvement Areas
          </h4>
          <ul className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
            {match.improvement_areas.map((area, idx) => (
              <li key={`${area.area}-${idx}`} className="py-2.5 space-y-1">
                <p className="font-semibold text-[#172554] dark:text-white">
                  {area.area}{' '}
                  <span className="font-normal text-[#475569] dark:text-slate-400">
                    · {area.priority} priority
                  </span>
                </p>
                <p className="text-[#334155] dark:text-slate-300 leading-relaxed">
                  {area.suggestion}
                </p>
              </li>
            ))}
          </ul>
        </div>

        <div className="space-y-3">
          <h4 className="font-display text-sm font-semibold text-[#172554] dark:text-white">
            Recommended Next Steps
          </h4>
          <ul className="space-y-2 text-xs text-[#334155] dark:text-slate-300 list-disc pl-4 leading-relaxed">
            {match.suggested_next_steps.map((step, idx) => (
              <li key={`${idx}-${step.slice(0, 16)}`}>{step}</li>
            ))}
          </ul>
          <div className="pt-2 flex flex-wrap gap-3 text-xs font-semibold">
            <Link
              to="/roadmap"
              className="inline-flex items-center gap-1 text-[#6D5AE6] dark:text-[#C4BAFF] hover:underline"
            >
              Build Learning Roadmap
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </Link>
            <Link
              to="/mentor"
              className="inline-flex items-center gap-1 text-[#6D5AE6] dark:text-[#C4BAFF] hover:underline"
            >
              Discuss with AI Mentor
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </Link>
            {safeUrl && (
              <a
                href={safeUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-[#0F766E] dark:text-[#5EEAD4] hover:underline"
              >
                View Verified Listing
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </a>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
