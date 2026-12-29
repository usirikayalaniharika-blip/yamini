import { useMemo, useState } from 'react';
import { Briefcase, CheckCircle2, ClipboardCheck } from 'lucide-react';
import type { CareerRoleRecord } from '../../../shared/types.ts';
import { formatAssessmentSkillLabel } from '../../lib/careerPresentation.ts';

interface CareerRoleExplorerProps {
  roles: CareerRoleRecord[];
  targetRoleIds: string[];
}

export function CareerRoleExplorer({ roles, targetRoleIds }: CareerRoleExplorerProps) {
  const [selectedDomain, setSelectedDomain] = useState<string>('ALL');

  const domains = useMemo(() => {
    const unique = new Set<string>();
    for (const role of roles) {
      if (role.domain) unique.add(role.domain);
    }
    return ['ALL', ...Array.from(unique)];
  }, [roles]);

  const filteredRoles = useMemo(() => {
    if (selectedDomain === 'ALL') return roles;
    return roles.filter((role) => role.domain === selectedDomain);
  }, [roles, selectedDomain]);

  if (roles.length === 0) {
    return (
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-8 text-center">
        <Briefcase className="w-8 h-8 mx-auto text-slate-400" aria-hidden="true" />
        <h3 className="mt-3 font-display text-base font-semibold text-[#172554] dark:text-white">
          No Career Roles Available Yet
        </h3>
        <p className="mt-1 text-sm text-[#475569] dark:text-slate-400 max-w-md mx-auto">
          The career role catalog has not been populated in the database yet. Once migration 004 is applied, supported roles will appear here.
        </p>
      </div>
    );
  }

  return (
    <section className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-base font-semibold text-[#172554] dark:text-white">
            Explore Supported Career Paths
          </h2>
          <p className="text-xs text-[#475569] dark:text-slate-400 mt-0.5">
            Reference catalog of {roles.length} active engineering, data, cloud, and security roles.
          </p>
        </div>
        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          {domains.map((domain) => {
            const active = selectedDomain === domain;
            return (
              <button
                key={domain}
                type="button"
                onClick={() => setSelectedDomain(domain)}
                className={`min-h-[44px] px-3.5 rounded-lg border text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                  active
                    ? 'border-[#6D5AE6] bg-[#6D5AE6] text-white'
                    : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0F172A] text-[#334155] dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                {domain === 'ALL' ? 'All Domains' : domain}
              </button>
            );
          })}
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {filteredRoles.map((role) => {
          const isTarget = targetRoleIds.includes(role.id);
          const coreSkills = role.required_skills.filter((s) => s.importance === 'core');
          const supportingSkills = role.required_skills.filter((s) => s.importance === 'supporting');
          return (
            <article
              key={role.id}
              className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 flex flex-col gap-4"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-[#6D5AE6] dark:text-[#C4BAFF]">
                    {role.domain}
                  </p>
                  <h3 className="font-display text-base font-semibold text-[#172554] dark:text-white mt-0.5">
                    {role.title}
                  </h3>
                </div>
                {isTarget && (
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#14B8A6]/15 text-[#0F766E] dark:text-[#5EEAD4] text-[11px] font-semibold shrink-0">
                    <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                    Target
                  </span>
                )}
              </div>

              <p className="text-sm text-[#334155] dark:text-slate-300 leading-relaxed">
                {role.overview}
              </p>

              <div className="space-y-2">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  Core Skills
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {coreSkills.map((skill) => (
                    <span
                      key={skill.name}
                      className="px-2 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs text-[#172554] dark:text-slate-200"
                    >
                      {skill.name}
                    </span>
                  ))}
                  {supportingSkills.slice(0, 3).map((skill) => (
                    <span
                      key={skill.name}
                      className="px-2 py-1 rounded-md border border-dashed border-slate-300 dark:border-slate-700 text-xs text-[#475569] dark:text-slate-400"
                    >
                      {skill.name}
                    </span>
                  ))}
                </div>
              </div>

              {role.related_assessment_skill_ids.length > 0 && (
                <div className="pt-3 mt-auto border-t border-slate-100 dark:border-slate-800">
                  <p className="inline-flex items-center gap-1.5 text-xs text-[#475569] dark:text-slate-400">
                    <ClipboardCheck className="w-3.5 h-3.5 text-[#14B8A6] shrink-0" aria-hidden="true" />
                    <span>
                      Linked assessments:{' '}
                      {role.related_assessment_skill_ids
                        .map(formatAssessmentSkillLabel)
                        .join(', ')}
                    </span>
                  </p>
                </div>
              )}
            </article>
          );
        })}
      </div>
    </section>
  );
}
