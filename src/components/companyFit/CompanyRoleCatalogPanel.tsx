import { Search } from 'lucide-react';
import {
  CAREER_DOMAINS,
  COMPANY_DATA_SOURCES,
  COMPANY_EXPERIENCE_LEVELS,
  type CompanyDataSource,
  type CompanyExperienceLevel,
  type CompanyProfileRecord,
  type CompanyRoleListingRecord,
} from '../../../shared/types.ts';
import {
  formatDataSourceLabel,
  formatExperienceLevel,
  formatWorkMode,
} from '../../lib/companyFitPresentation.ts';

interface CompanyRoleCatalogPanelProps {
  companies: CompanyProfileRecord[];
  roles: CompanyRoleListingRecord[];
  loading: boolean;
  error: string | null;
  domain: string;
  companyId: string;
  experienceLevel: CompanyExperienceLevel | '';
  dataSource: CompanyDataSource | '';
  skillQuery: string;
  searchQuery: string;
  onDomainChange: (value: string) => void;
  onCompanyIdChange: (value: string) => void;
  onExperienceLevelChange: (value: CompanyExperienceLevel | '') => void;
  onDataSourceChange: (value: CompanyDataSource | '') => void;
  onSkillQueryChange: (value: string) => void;
  onSearchQueryChange: (value: string) => void;
  onResetFilters: () => void;
  onMatchFiltered: () => void;
  generating: boolean;
}

export function CompanyRoleCatalogPanel({
  companies,
  roles,
  loading,
  error,
  domain,
  companyId,
  experienceLevel,
  dataSource,
  skillQuery,
  searchQuery,
  onDomainChange,
  onCompanyIdChange,
  onExperienceLevelChange,
  onDataSourceChange,
  onSkillQueryChange,
  onSearchQueryChange,
  onResetFilters,
  onMatchFiltered,
  generating,
}: CompanyRoleCatalogPanelProps) {
  return (
    <div className="space-y-6">
      {/* Filter Toolbar */}
      <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
          <label className="space-y-1 text-xs font-medium text-[#334155] dark:text-slate-300">
            <span>Career domain</span>
            <select
              value={domain}
              onChange={(e) => onDomainChange(e.target.value)}
              className="w-full min-h-[40px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm text-[#172554] dark:text-white"
            >
              <option value="">All domains</option>
              {CAREER_DOMAINS.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
          </label>

          <label className="space-y-1 text-xs font-medium text-[#334155] dark:text-slate-300">
            <span>Company profile</span>
            <select
              value={companyId}
              onChange={(e) => onCompanyIdChange(e.target.value)}
              className="w-full min-h-[40px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm text-[#172554] dark:text-white"
            >
              <option value="">All organizations</option>
              {companies.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>

          <label className="space-y-1 text-xs font-medium text-[#334155] dark:text-slate-300">
            <span>Experience level</span>
            <select
              value={experienceLevel}
              onChange={(e) => onExperienceLevelChange(e.target.value as CompanyExperienceLevel | '')}
              className="w-full min-h-[40px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm text-[#172554] dark:text-white"
            >
              <option value="">All levels</option>
              {COMPANY_EXPERIENCE_LEVELS.map((lvl) => (
                <option key={lvl} value={lvl}>
                  {formatExperienceLevel(lvl)}
                </option>
              ))}
            </select>
          </label>

          <label className="space-y-1 text-xs font-medium text-[#334155] dark:text-slate-300">
            <span>Data source</span>
            <select
              value={dataSource}
              onChange={(e) => onDataSourceChange(e.target.value as CompanyDataSource | '')}
              className="w-full min-h-[40px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm text-[#172554] dark:text-white"
            >
              <option value="">All sources</option>
              {COMPANY_DATA_SOURCES.map((src) => (
                <option key={src} value={src}>
                  {formatDataSourceLabel(src)}
                </option>
              ))}
            </select>
          </label>

          <label className="space-y-1 text-xs font-medium text-[#334155] dark:text-slate-300">
            <span>Skill filter</span>
            <input
              type="text"
              value={skillQuery}
              onChange={(e) => onSkillQueryChange(e.target.value)}
              placeholder="e.g. SQL, Python, React"
              className="w-full min-h-[40px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm text-[#172554] dark:text-white placeholder:text-slate-400"
            />
          </label>

          <label className="space-y-1 text-xs font-medium text-[#334155] dark:text-slate-300">
            <span>Search role or company</span>
            <div className="relative">
              <Search
                className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => onSearchQueryChange(e.target.value)}
                placeholder="Search benchmarks..."
                className="w-full min-h-[40px] pl-9 pr-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm text-[#172554] dark:text-white placeholder:text-slate-400"
              />
            </div>
          </label>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
          <p className="text-xs font-mono text-[#475569] dark:text-slate-400 tabular-nums">
            {roles.length} benchmark role{roles.length === 1 ? '' : 's'} shown
          </p>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onResetFilters}
              className="min-h-[38px] px-3.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-[#334155] dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              Reset filters
            </button>
            <button
              type="button"
              onClick={onMatchFiltered}
              disabled={generating || roles.length === 0}
              className="min-h-[38px] px-4 py-1.5 rounded-lg bg-[#172554] dark:bg-[#6D5AE6] hover:bg-[#1E3A8A] dark:hover:bg-[#5B48D6] disabled:opacity-50 text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              {generating ? 'Running match...' : 'Match filtered roles'}
            </button>
          </div>
        </div>
      </div>

      {/* Results */}
      {error && (
        <div
          role="alert"
          className="p-4 rounded-xl border border-amber-300 dark:border-amber-700/70 bg-amber-50 dark:bg-amber-950/30 text-sm text-amber-950 dark:text-amber-200"
        >
          {error}
        </div>
      )}

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 animate-pulse">
          {[1, 2, 3, 4].map((i) => (
            <div
              key={i}
              className="h-44 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 space-y-3"
            >
              <div className="h-3 bg-slate-200 dark:bg-slate-800 rounded w-1/3" />
              <div className="h-5 bg-slate-200 dark:bg-slate-800 rounded w-2/3" />
              <div className="h-3 bg-slate-200 dark:bg-slate-800 rounded w-full" />
              <div className="h-3 bg-slate-200 dark:bg-slate-800 rounded w-4/5" />
            </div>
          ))}
        </div>
      ) : roles.length === 0 ? (
        <div className="p-10 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] text-center space-y-2">
          <p className="font-display text-base font-semibold text-[#172554] dark:text-white">
            No matching role benchmarks found
          </p>
          <p className="text-sm text-[#475569] dark:text-slate-400">
            Try clearing one or more filters. Verified external job feeds are not connected yet, so only curated sample benchmarks are listed.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {roles.map((role) => (
            <article
              key={role.id}
              className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] flex flex-col justify-between gap-4"
            >
              <div className="space-y-2">
                <p className="text-xs text-[#475569] dark:text-slate-400">
                  {role.domain} · {formatExperienceLevel(role.experience_level)} · {formatWorkMode(role.work_mode)}
                </p>
                <h3 className="font-display text-base font-semibold text-[#172554] dark:text-white">
                  {role.title}
                </h3>
                <p className="text-xs font-medium text-[#334155] dark:text-slate-300">
                  {role.company_name} · {role.location_label}
                </p>
                <p className="text-xs leading-relaxed text-[#475569] dark:text-slate-400">
                  {role.overview}
                </p>
              </div>

              <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2 text-xs">
                <p className="text-[#334155] dark:text-slate-300">
                  <span className="font-semibold text-[#172554] dark:text-white">Core skills:</span>{' '}
                  {role.required_skills
                    .filter((s) => s.importance === 'core')
                    .map((s) => s.name)
                    .join(', ') || 'None specified'}
                </p>
                <div className="flex flex-wrap items-center justify-between gap-2 text-[#475569] dark:text-slate-400">
                  <span>{formatDataSourceLabel(role.data_source)}</span>
                  <span className="font-mono tabular-nums">
                    {role.hiring_status === 'not_verified'
                      ? 'Hiring status unverified'
                      : role.hiring_status}
                  </span>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
