import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertCircle, Loader2, RefreshCw } from 'lucide-react';
import {
  CAREER_DOMAINS,
  COMPANY_EXPERIENCE_LEVELS,
  type CompanyDataSource,
  type CompanyExperienceLevel,
  type CompanyFitContextResponse,
  type CompanyFitRunDetail,
  type CompanyFitRunSummary,
  type CompanyProfileRecord,
  type CompanyRoleListingRecord,
} from '../../shared/types.ts';
import { DashboardShell } from '../components/DashboardShell.tsx';
import { useAuth } from '../context/AuthContext.tsx';
import {
  fetchCompanyFitContext,
  fetchCompanyFitRunDetail,
  fetchCompanyRoleCatalog,
  generateCompanyFitMatches,
  listCompanyFitRuns,
} from '../lib/companyFitApi.ts';
import {
  DEFAULT_COMPANY_FIT_DISCLAIMER,
  DEFAULT_DATA_SOURCE_NOTICE,
  formatCompanyFitErrorMessage,
  formatCompanyFitFailureCode,
  formatDataSourceLabel,
  formatExperienceLevel,
  formatFitBandTextClass,
} from '../lib/companyFitPresentation.ts';
import { CompanyFitDetailPanel } from '../components/companyFit/CompanyFitDetailPanel.tsx';
import { CompanyRoleCatalogPanel } from '../components/companyFit/CompanyRoleCatalogPanel.tsx';
import { CompanyFitHistoryPanel } from '../components/companyFit/CompanyFitHistoryPanel.tsx';

type CompanyFitTab = 'matches' | 'catalog' | 'history';

export function CompanyFitPage() {
  const { session } = useAuth();
  const accessToken = session?.access_token ?? '';

  const [activeTab, setActiveTab] = useState<CompanyFitTab>('matches');
  const [context, setContext] = useState<CompanyFitContextResponse | null>(null);
  const [companies, setCompanies] = useState<CompanyProfileRecord[]>([]);
  const [roles, setRoles] = useState<CompanyRoleListingRecord[]>([]);
  const [runs, setRuns] = useState<CompanyFitRunSummary[]>([]);
  const [selectedRunDetail, setSelectedRunDetail] = useState<CompanyFitRunDetail | null>(null);
  const [selectedMatchId, setSelectedMatchId] = useState<string | null>(null);

  const [filterDomain, setFilterDomain] = useState<string>('');
  const [filterCompanyId, setFilterCompanyId] = useState<string>('');
  const [filterExperienceLevel, setFilterExperienceLevel] = useState<CompanyExperienceLevel | ''>('');
  const [filterDataSource, setFilterDataSource] = useState<CompanyDataSource | ''>('');
  const [filterSkill, setFilterSkill] = useState<string>('');
  const [filterSearch, setFilterSearch] = useState<string>('');

  const [loading, setLoading] = useState(true);
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [generating, setGenerating] = useState(false);

  const [loadError, setLoadError] = useState<string | null>(null);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [generateError, setGenerateError] = useState<string | null>(null);
  const [detailError, setDetailError] = useState<string | null>(null);

  const loadGenRef = useRef(0);
  const catalogGenRef = useRef(0);
  const detailGenRef = useRef(0);
  const detailAbortRef = useRef<AbortController | null>(null);
  const generatingRef = useRef(false);

  const loadRunDetail = useCallback(
    async (runId: string) => {
      if (!accessToken) return;
      detailAbortRef.current?.abort();
      const controller = new AbortController();
      detailAbortRef.current = controller;
      const gen = ++detailGenRef.current;

      setDetailLoading(true);
      setDetailError(null);
      try {
        const detail = await fetchCompanyFitRunDetail(accessToken, runId, controller.signal);
        if (controller.signal.aborted || gen !== detailGenRef.current) return;
        setSelectedRunDetail(detail);
        setSelectedMatchId(detail.matches[0]?.id ?? null);
      } catch (err) {
        if (controller.signal.aborted || gen !== detailGenRef.current) return;
        setDetailError(formatCompanyFitErrorMessage(err, 'Unable to load Company Fit run details.'));
      } finally {
        if (!controller.signal.aborted && gen === detailGenRef.current) {
          setDetailLoading(false);
        }
      }
    },
    [accessToken],
  );

  const loadWorkspace = useCallback(
    async (signal?: AbortSignal) => {
      if (!accessToken) {
        setLoading(false);
        return;
      }
      const gen = ++loadGenRef.current;
      setLoading(true);
      setLoadError(null);
      try {
        const [ctxData, catalogData, runsData] = await Promise.all([
          fetchCompanyFitContext(accessToken, signal),
          fetchCompanyRoleCatalog(accessToken, undefined, signal),
          listCompanyFitRuns(accessToken, signal),
        ]);
        if (signal?.aborted || gen !== loadGenRef.current) return;
        setContext(ctxData);
        setCompanies(catalogData.companies);
        setRoles(catalogData.roles);
        setRuns(runsData);

        const latestCompleted = runsData.find((r) => r.status === 'completed');
        if (latestCompleted) {
          void loadRunDetail(latestCompleted.id);
        } else {
          setSelectedRunDetail(null);
          setSelectedMatchId(null);
        }
      } catch (err) {
        if (signal?.aborted || gen !== loadGenRef.current) return;
        setLoadError(formatCompanyFitErrorMessage(err, 'Unable to load Company Fit workspace.'));
      } finally {
        if (!signal?.aborted && gen === loadGenRef.current) {
          setLoading(false);
        }
      }
    },
    [accessToken, loadRunDetail],
  );

  // Reset all state cleanly on account switch
  useEffect(() => {
    detailAbortRef.current?.abort();
    setContext(null);
    setCompanies([]);
    setRoles([]);
    setRuns([]);
    setSelectedRunDetail(null);
    setSelectedMatchId(null);
    setLoadError(null);
    setCatalogError(null);
    setGenerateError(null);
    setDetailError(null);

    if (!accessToken) {
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    void loadWorkspace(controller.signal);
    return () => {
      controller.abort();
      detailAbortRef.current?.abort();
    };
  }, [accessToken, loadWorkspace]);

  // Refetch filtered catalog roles when filters change
  useEffect(() => {
    if (!accessToken || loading) return;
    const controller = new AbortController();
    const gen = ++catalogGenRef.current;
    const timer = window.setTimeout(async () => {
      setCatalogLoading(true);
      setCatalogError(null);
      try {
        const data = await fetchCompanyRoleCatalog(
          accessToken,
          {
            domain: filterDomain || undefined,
            company_id: filterCompanyId || undefined,
            experience_level: filterExperienceLevel || undefined,
            data_source: filterDataSource || undefined,
            skill: filterSkill.trim() || undefined,
            search: filterSearch.trim() || undefined,
          },
          controller.signal,
        );
        if (controller.signal.aborted || gen !== catalogGenRef.current) return;
        setCompanies(data.companies);
        setRoles(data.roles);
      } catch (err) {
        if (controller.signal.aborted || gen !== catalogGenRef.current) return;
        setCatalogError(formatCompanyFitErrorMessage(err, 'Unable to filter role catalog.'));
      } finally {
        if (!controller.signal.aborted && gen === catalogGenRef.current) {
          setCatalogLoading(false);
        }
      }
    }, 200);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [
    accessToken,
    loading,
    filterDomain,
    filterCompanyId,
    filterExperienceLevel,
    filterDataSource,
    filterSkill,
    filterSearch,
  ]);

  const handleGenerate = async () => {
    if (!accessToken || generatingRef.current) return;
    generatingRef.current = true;
    setGenerating(true);
    setGenerateError(null);

    try {
      const detail = await generateCompanyFitMatches(accessToken, {
        domain: filterDomain || null,
        experience_level: filterExperienceLevel || null,
        company_id: filterCompanyId || null,
        data_source: filterDataSource || null,
        max_matches: 6,
      });
      setSelectedRunDetail(detail);
      setSelectedMatchId(detail.matches[0]?.id ?? null);
      setActiveTab('matches');
      const [ctxData, runsData] = await Promise.all([
        fetchCompanyFitContext(accessToken),
        listCompanyFitRuns(accessToken),
      ]);
      setContext(ctxData);
      setRuns(runsData);
    } catch (err) {
      setGenerateError(formatCompanyFitErrorMessage(err, 'Unable to generate Company Fit matches.'));
    } finally {
      generatingRef.current = false;
      setGenerating(false);
    }
  };

  const resetFilters = () => {
    setFilterDomain('');
    setFilterCompanyId('');
    setFilterExperienceLevel('');
    setFilterDataSource('');
    setFilterSkill('');
    setFilterSearch('');
  };

  const activeMatch =
    selectedRunDetail?.matches.find((m) => m.id === selectedMatchId) ??
    selectedRunDetail?.matches[0] ??
    null;

  const evidence = context?.evidence ?? null;

  return (
    <DashboardShell title="Company Fit & Candidate Matching" breadcrumb="Company Fit">
      <div className="space-y-8">
        {/* Intro & Controls */}
        <section className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pb-6 border-b border-slate-200 dark:border-slate-800">
          <div className="space-y-1.5 max-w-2xl">
            <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#172554] dark:text-white">
              Benchmark your readiness against role criteria
            </h2>
            <p className="text-sm text-[#334155] dark:text-slate-400 leading-relaxed">
              {context?.data_source_notice ?? DEFAULT_DATA_SOURCE_NOTICE}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => void loadWorkspace()}
              disabled={loading}
              className="inline-flex items-center gap-1.5 min-h-[40px] px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-[#172554] dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
              Refresh
            </button>
            <button
              type="button"
              onClick={() => void handleGenerate()}
              disabled={generating || loading}
              className="inline-flex items-center justify-center gap-2 min-h-[40px] px-5 py-2 rounded-lg bg-[#172554] dark:bg-[#6D5AE6] hover:bg-[#1E3A8A] dark:hover:bg-[#5B48D6] disabled:opacity-50 text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              {generating && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
              {generating ? 'Running match...' : 'Run Company Fit Match'}
            </button>
          </div>
        </section>

        {/* Honest Error Alerts */}
        {loadError && (
          <div
            role="alert"
            className="p-4 rounded-xl border border-amber-300 dark:border-amber-700/70 bg-amber-50 dark:bg-amber-950/30 flex items-start gap-2.5 text-sm text-amber-950 dark:text-amber-200"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{loadError}</span>
          </div>
        )}
        {generateError && (
          <div
            role="alert"
            className="p-4 rounded-xl border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/30 flex items-start gap-2.5 text-sm text-rose-900 dark:text-rose-200"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{generateError}</span>
          </div>
        )}

        {/* Evidence Readiness Strip */}
        <section
          aria-label="Matching evidence summary"
          className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4"
        >
          <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] space-y-1">
            <p className="text-xs text-[#475569] dark:text-slate-400">Resume Evidence</p>
            <p className="font-mono text-lg font-semibold text-[#172554] dark:text-white tabular-nums">
              {evidence?.resume_analysis ? `${evidence.resume_analysis.quality_score} / 100` : 'Missing'}
            </p>
            <p className="text-xs text-[#475569] dark:text-slate-400">
              {evidence?.resume_analysis
                ? `${evidence.resume_analysis.demonstrated_skills.length} demonstrated · ${evidence.resume_analysis.claimed_skills.length} claimed`
                : 'Completed analysis required'}
            </p>
          </div>
          <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] space-y-1">
            <p className="text-xs text-[#475569] dark:text-slate-400">Verified Diagnostics</p>
            <p className="font-mono text-lg font-semibold text-[#172554] dark:text-white tabular-nums">
              {evidence?.completed_assessments.length ?? 0} completed
            </p>
            <p className="text-xs text-[#475569] dark:text-slate-400">
              Completed assessments only
            </p>
          </div>
          <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] space-y-1">
            <p className="text-xs text-[#475569] dark:text-slate-400">Catalog Source</p>
            <p className="font-mono text-lg font-semibold text-[#172554] dark:text-white">
              Sample only
            </p>
            <p className="text-xs text-[#475569] dark:text-slate-400">
              External feed not connected
            </p>
          </div>
          <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] space-y-1">
            <p className="text-xs text-[#475569] dark:text-slate-400">Scoring Version</p>
            <p className="font-mono text-lg font-semibold text-[#172554] dark:text-white">
              {context?.scoring_version ?? 'company-fit-v1.0.0'}
            </p>
            <p className="text-xs text-[#475569] dark:text-slate-400">
              60% skills · 20% exp · 20% goals
            </p>
          </div>
        </section>

        {/* Segmented Tab Controls + Compact Match Filter Bar */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div
            role="tablist"
            aria-label="Company Fit views"
            className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800/80 self-start"
          >
            {(
              [
                { id: 'matches', label: 'Match Results' },
                { id: 'catalog', label: 'Role Catalog' },
                { id: 'history', label: `History (${runs.length})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={activeTab === tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`min-h-[36px] px-3.5 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  activeTab === tab.id
                    ? 'bg-white dark:bg-[#0F172A] text-[#172554] dark:text-white shadow-xs'
                    : 'text-[#475569] dark:text-slate-300 hover:text-[#172554] dark:hover:text-white'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {activeTab === 'matches' && (
            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Filter match domain"
                value={filterDomain}
                onChange={(e) => setFilterDomain(e.target.value)}
                className="min-h-[38px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-[#172554] dark:text-white"
              >
                <option value="">All domains</option>
                {CAREER_DOMAINS.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
              <select
                aria-label="Filter match experience level"
                value={filterExperienceLevel}
                onChange={(e) =>
                  setFilterExperienceLevel(e.target.value as CompanyExperienceLevel | '')
                }
                className="min-h-[38px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-[#172554] dark:text-white"
              >
                <option value="">All levels</option>
                {COMPANY_EXPERIENCE_LEVELS.map((lvl) => (
                  <option key={lvl} value={lvl}>
                    {formatExperienceLevel(lvl)}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        {/* Active Tab Content */}
        {activeTab === 'matches' && (
          <div className="space-y-6">
            {loading || detailLoading ? (
              <div className="p-8 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] animate-pulse space-y-4">
                <div className="h-5 bg-slate-200 dark:bg-slate-800 rounded w-1/3" />
                <div className="h-4 bg-slate-200 dark:bg-slate-800 rounded w-2/3" />
                <div className="h-28 bg-slate-100 dark:bg-slate-800/60 rounded" />
              </div>
            ) : detailError ? (
              <div
                role="alert"
                className="p-4 rounded-xl border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/30 text-sm text-rose-900 dark:text-rose-200"
              >
                {detailError}
              </div>
            ) : selectedRunDetail && selectedRunDetail.status === 'failed' ? (
              <div className="p-6 rounded-xl border border-rose-300 dark:border-rose-800 bg-white dark:bg-[#0F172A] space-y-2">
                <p className="font-display text-base font-semibold text-rose-700 dark:text-rose-300">
                  Run #{selectedRunDetail.run_number} did not complete
                </p>
                <p className="text-sm text-[#334155] dark:text-slate-300">
                  {formatCompanyFitFailureCode(selectedRunDetail.error_code)}
                </p>
              </div>
            ) : !selectedRunDetail || selectedRunDetail.matches.length === 0 ? (
              <div className="p-10 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] text-center space-y-3">
                <h3 className="font-display text-lg font-semibold text-[#172554] dark:text-white">
                  No Company Fit matches generated yet
                </h3>
                <p className="text-sm text-[#475569] dark:text-slate-400 max-w-xl mx-auto">
                  Run the matching engine to score your completed resume analysis, skill assessments, and career goals against our curated illustrative role benchmarks.
                </p>
                <button
                  type="button"
                  onClick={() => void handleGenerate()}
                  disabled={generating}
                  className="inline-flex items-center justify-center min-h-[40px] px-5 py-2 rounded-lg bg-[#172554] dark:bg-[#6D5AE6] text-white text-xs font-semibold cursor-pointer"
                >
                  Run Company Fit Match
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                <div className="lg:col-span-4 space-y-3">
                  <p className="text-xs font-mono text-[#475569] dark:text-slate-400 tabular-nums">
                    Run #{selectedRunDetail.run_number} · {selectedRunDetail.matches.length} roles ranked
                  </p>
                  <div className="space-y-2.5">
                    {selectedRunDetail.matches.map((item) => {
                      const isSelected = activeMatch?.id === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => setSelectedMatchId(item.id)}
                          className={`w-full text-left p-4 rounded-xl border transition-colors cursor-pointer space-y-1.5 ${
                            isSelected
                              ? 'border-[#6D5AE6] bg-[#6D5AE6]/5 dark:bg-[#6D5AE6]/10'
                              : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] hover:border-slate-300 dark:hover:border-slate-700'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="font-mono text-[#475569] dark:text-slate-400 tabular-nums">
                              #{item.rank_order} ·{' '}
                              {item.company_role
                                ? formatDataSourceLabel(item.company_role.data_source)
                                : 'Sample'}
                            </span>
                            <span className="font-mono font-bold text-[#172554] dark:text-white tabular-nums">
                              {item.fit_score}/100
                            </span>
                          </div>
                          <p className="font-display text-sm font-semibold text-[#172554] dark:text-white">
                            {item.company_role?.title ?? item.company_role_id}
                          </p>
                          <p className="text-xs text-[#475569] dark:text-slate-400">
                            {item.company_role?.company_name ?? 'Illustrative organization'}
                          </p>
                          <p
                            className={`text-[11px] font-semibold ${formatFitBandTextClass(item.fit_band)}`}
                          >
                            {item.fit_band} · {item.matching_skills.length} demonstrated ·{' '}
                            {item.claimed_skills.length} claimed · {item.missing_skills.length} missing
                          </p>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="lg:col-span-8">
                  {activeMatch && <CompanyFitDetailPanel match={activeMatch} />}
                </div>
              </div>
            )}
          </div>
        )}

        {activeTab === 'catalog' && (
          <CompanyRoleCatalogPanel
            companies={companies}
            roles={roles}
            loading={catalogLoading}
            error={catalogError}
            domain={filterDomain}
            companyId={filterCompanyId}
            experienceLevel={filterExperienceLevel}
            dataSource={filterDataSource}
            skillQuery={filterSkill}
            searchQuery={filterSearch}
            onDomainChange={setFilterDomain}
            onCompanyIdChange={setFilterCompanyId}
            onExperienceLevelChange={setFilterExperienceLevel}
            onDataSourceChange={setFilterDataSource}
            onSkillQueryChange={setFilterSkill}
            onSearchQueryChange={setFilterSearch}
            onResetFilters={resetFilters}
            onMatchFiltered={() => void handleGenerate()}
            generating={generating}
          />
        )}

        {activeTab === 'history' && (
          <CompanyFitHistoryPanel
            runs={runs}
            selectedRunId={selectedRunDetail?.id ?? null}
            onSelectRun={(runId) => {
              void loadRunDetail(runId);
              setActiveTab('matches');
            }}
          />
        )}

        {/* Quiet Disclaimer */}
        <footer className="pt-4 border-t border-slate-200 dark:border-slate-800 text-xs text-[#475569] dark:text-slate-400 leading-relaxed">
          {context?.disclaimer ?? DEFAULT_COMPANY_FIT_DISCLAIMER}
        </footer>
      </div>
    </DashboardShell>
  );
}
