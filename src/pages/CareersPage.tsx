import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Compass,
  History,
  Info,
  Loader2,
  RefreshCw,
  SlidersHorizontal,
  Sparkles,
  Briefcase,
} from 'lucide-react';
import type {
  CareerProfileResponse,
  CareerRecommendationRunDetail,
  CareerRecommendationRunSummary,
  CareerRoleRecord,
  UpdateCareerPreferencesRequest,
} from '../../shared/types.ts';
import { DashboardShell } from '../components/DashboardShell.tsx';
import { useAuth } from '../context/AuthContext.tsx';
import {
  generateCareerRecommendations,
  getCareerProfile,
  getCareerRecommendationRunDetail,
  listCareerRecommendationRuns,
  listCareerRoles,
  updateCareerPreferences,
} from '../lib/careersApi.ts';
import {
  DEFAULT_CAREER_DISCLAIMER,
  formatCareerDateTime,
  formatCareerErrorMessage,
  formatCareerFailureCode,
  formatConfidenceLevel,
} from '../lib/careerPresentation.ts';
import { CareerPreferencesPanel } from '../components/careers/CareerPreferencesPanel.tsx';
import { CareerRoleExplorer } from '../components/careers/CareerRoleExplorer.tsx';
import { CareerRecommendationDetail } from '../components/careers/CareerRecommendationDetail.tsx';
import { CareerHistoryList } from '../components/careers/CareerHistoryList.tsx';

type CareersTab = 'recommendations' | 'preferences' | 'explore' | 'history';

export function CareersPage() {
  const { session, user } = useAuth();
  const accessToken = session?.access_token ?? '';
  const studentId = user?.id ?? '';

  const [activeTab, setActiveTab] = useState<CareersTab>('recommendations');
  const [roles, setRoles] = useState<CareerRoleRecord[]>([]);
  const [careerProfile, setCareerProfile] = useState<CareerProfileResponse | null>(null);
  const [runs, setRuns] = useState<CareerRecommendationRunSummary[]>([]);
  const [selectedRunDetail, setSelectedRunDetail] = useState<CareerRecommendationRunDetail | null>(
    null,
  );
  const [selectedRoleId, setSelectedRoleId] = useState<string | null>(null);

  const [loading, setLoading] = useState(true);
  const [detailLoading, setDetailLoading] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [savingPreferences, setSavingPreferences] = useState(false);

  const [loadError, setLoadError] = useState<string | null>(null);
  const [generateError, setGenerateError] = useState<string | null>(null);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveSuccess, setSaveSuccess] = useState<string | null>(null);
  const [maxRecommendations, setMaxRecommendations] = useState<number>(5);

  const generatingRef = useRef(false);
  const loadGenRef = useRef(0);
  const detailGenRef = useRef(0);
  const generateGenRef = useRef(0);
  const currentStudentIdRef = useRef(studentId);
  const detailAbortRef = useRef<AbortController | null>(null);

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
        const detail = await getCareerRecommendationRunDetail(accessToken, runId, {
          signal: controller.signal,
        });
        if (gen !== detailGenRef.current || controller.signal.aborted) return;
        setSelectedRunDetail(detail);
        setSelectedRoleId(detail.recommendations[0]?.role_id ?? null);
      } catch (err) {
        if (controller.signal.aborted || gen !== detailGenRef.current) return;
        setDetailError(formatCareerErrorMessage(err, 'Unable to load recommendation run details.'));
      } finally {
        if (gen === detailGenRef.current && !controller.signal.aborted) {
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
        const [rolesData, profileData, runsData] = await Promise.all([
          listCareerRoles(accessToken, { signal }),
          getCareerProfile(accessToken, { signal }),
          listCareerRecommendationRuns(accessToken, { signal }),
        ]);

        if (signal?.aborted || gen !== loadGenRef.current) return;

        setRoles(rolesData);
        setCareerProfile(profileData);
        setRuns(runsData);

        const latestCompleted = runsData.find((run) => run.status === 'completed');
        const initialRun = latestCompleted ?? runsData[0] ?? null;
        if (initialRun) {
          await loadRunDetail(initialRun.id);
        } else {
          setSelectedRunDetail(null);
          setSelectedRoleId(null);
        }
      } catch (err) {
        if (signal?.aborted || gen !== loadGenRef.current) return;
        setLoadError(formatCareerErrorMessage(err, 'Unable to load your career workspace.'));
      } finally {
        if (gen === loadGenRef.current && !signal?.aborted) {
          setLoading(false);
        }
      }
    },
    [accessToken, loadRunDetail],
  );

  // Reset state when switching signed-in student accounts
  useEffect(() => {
    currentStudentIdRef.current = studentId;
    detailAbortRef.current?.abort();
    loadGenRef.current += 1;
    detailGenRef.current += 1;
    generateGenRef.current += 1;
    generatingRef.current = false;
    setGenerating(false);
    setSelectedRunDetail(null);
    setSelectedRoleId(null);
    setSaveError(null);
    setSaveSuccess(null);
    setGenerateError(null);
    setDetailError(null);
  }, [studentId]);

  useEffect(() => {
    const controller = new AbortController();
    void loadWorkspace(controller.signal);
    return () => {
      controller.abort();
      detailAbortRef.current?.abort();
    };
  }, [loadWorkspace]);

  const handleSavePreferences = async (input: UpdateCareerPreferencesRequest) => {
    if (!accessToken || savingPreferences) return;
    setSavingPreferences(true);
    setSaveError(null);
    setSaveSuccess(null);
    try {
      const updated = await updateCareerPreferences(accessToken, input);
      setSaveSuccess('Career preferences saved. Regenerate recommendations to reflect updates.');
      setCareerProfile((prev) =>
        prev
          ? {
              ...prev,
              preferences: updated,
              evidence: {
                ...prev.evidence,
                preferences: {
                  career_interests: updated.career_interests,
                  preferred_domains: updated.preferred_domains,
                  target_role_ids: updated.target_role_ids,
                },
              },
            }
          : prev,
      );
    } catch (err) {
      setSaveError(formatCareerErrorMessage(err, 'Unable to save your career preferences.'));
    } finally {
      setSavingPreferences(false);
    }
  };

  const handleGenerate = async () => {
    if (!accessToken || generatingRef.current) return;
    const gen = ++generateGenRef.current;
    const activeStudentId = studentId;
    const isStale = () =>
      gen !== generateGenRef.current || activeStudentId !== currentStudentIdRef.current;

    generatingRef.current = true;
    setGenerating(true);
    setGenerateError(null);
    setDetailError(null);

    try {
      const run = await generateCareerRecommendations(accessToken, {
        max_recommendations: maxRecommendations,
      });
      if (isStale()) return;

      setSelectedRunDetail(run);
      setSelectedRoleId(run.recommendations[0]?.role_id ?? null);
      setActiveTab('recommendations');

      const refreshedRuns = await listCareerRecommendationRuns(accessToken);
      if (isStale()) return;
      setRuns(refreshedRuns);
    } catch (err) {
      if (isStale()) return;
      setGenerateError(
        formatCareerErrorMessage(
          err,
          'Unable to generate recommendations right now. No fabricated results were saved.',
        ),
      );
      try {
        const refreshedRuns = await listCareerRecommendationRuns(accessToken);
        if (isStale()) return;
        setRuns(refreshedRuns);
      } catch {
        // Keep primary generation error visible
      }
    } finally {
      if (!isStale()) {
        generatingRef.current = false;
        setGenerating(false);
      }
    }
  };

  const handleSelectHistoryRun = async (runId: string) => {
    setActiveTab('recommendations');
    await loadRunDetail(runId);
  };

  const selectedRecommendation = useMemo(() => {
    if (!selectedRunDetail || selectedRunDetail.status !== 'completed') return null;
    return (
      selectedRunDetail.recommendations.find((item) => item.role_id === selectedRoleId) ??
      selectedRunDetail.recommendations[0] ??
      null
    );
  }, [selectedRunDetail, selectedRoleId]);

  const disclaimer = careerProfile?.disclaimer ?? DEFAULT_CAREER_DISCLAIMER;
  const hasProfile = Boolean(careerProfile?.profile);
  const completedAssessmentsCount = careerProfile?.evidence.completed_assessments.length ?? 0;
  const hasCompletedResume = Boolean(careerProfile?.evidence.resume_analysis);

  const tabs: { id: CareersTab; label: string; icon: typeof Compass; count?: number }[] = [
    {
      id: 'recommendations',
      label: 'Recommendations',
      icon: Compass,
      count:
        selectedRunDetail?.status === 'completed'
          ? selectedRunDetail.recommendations.length
          : undefined,
    },
    { id: 'preferences', label: 'Preferences & Evidence', icon: SlidersHorizontal },
    { id: 'explore', label: 'Explore Roles', icon: Briefcase, count: roles.length || undefined },
    { id: 'history', label: 'History', icon: History, count: runs.length || undefined },
  ];

  return (
    <DashboardShell title="Career Recommendations" breadcrumb="Career Paths">
      <div className="space-y-6">
        {/* Hero / Action Header */}
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 sm:p-6">
          <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-5">
            <div className="space-y-1.5 max-w-2xl">
              <h2 className="font-display text-xl sm:text-2xl font-bold text-[#172554] dark:text-white">
                Evidence-Grounded Career Guidance
              </h2>
              <p className="text-sm text-[#334155] dark:text-slate-300 leading-relaxed">
                Matches your actual academic profile, completed resume analysis, completed skill assessments, and stated preferences using deterministic scoring plus clear qualitative guidance.
              </p>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-1 text-xs text-[#475569] dark:text-slate-400">
                <span>
                  Resume analysis:{' '}
                  <strong className="font-semibold text-[#172554] dark:text-white">
                    {hasCompletedResume ? 'Completed' : 'None yet'}
                  </strong>
                </span>
                <span>
                  Completed assessments:{' '}
                  <strong className="font-semibold text-[#172554] dark:text-white">
                    {completedAssessmentsCount}
                  </strong>
                </span>
                <span>
                  Scoring version:{' '}
                  <strong className="font-semibold text-[#172554] dark:text-white">
                    {careerProfile?.scoring_version ?? 'v1.0.0'}
                  </strong>
                </span>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 shrink-0">
              <label className="sr-only" htmlFor="max-recommendations-select">
                Number of roles to recommend
              </label>
              <select
                id="max-recommendations-select"
                value={maxRecommendations}
                onChange={(e) => setMaxRecommendations(Number(e.target.value))}
                disabled={generating || loading}
                className="min-h-[44px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-xs font-semibold text-[#172554] dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#6D5AE6]"
              >
                <option value={3}>Top 3 roles</option>
                <option value={5}>Top 5 roles</option>
                <option value={7}>Top 7 roles</option>
                <option value={10}>Top 10 roles</option>
              </select>
              <button
                type="button"
                onClick={handleGenerate}
                disabled={generating || loading || !hasProfile || roles.length === 0}
                className="inline-flex items-center justify-center gap-2 min-h-[44px] px-5 rounded-lg bg-[#6D5AE6] hover:bg-[#5B48D6] disabled:opacity-50 text-white text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap"
              >
                {generating ? (
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Sparkles className="w-4 h-4" aria-hidden="true" />
                )}
                {generating ? 'Generating...' : 'Generate Recommendations'}
              </button>
            </div>
          </div>

          <p className="mt-4 inline-flex items-start gap-2 text-xs text-[#475569] dark:text-slate-400">
            <Info className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[#6D5AE6]" aria-hidden="true" />
            <span>{disclaimer}</span>
          </p>
        </section>

        {/* Generation or Load Errors */}
        {loadError && (
          <div
            role="alert"
            className="rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
          >
            <div className="flex items-start gap-2.5 text-sm text-rose-800 dark:text-rose-200">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{loadError}</span>
            </div>
            <button
              type="button"
              onClick={() => void loadWorkspace()}
              className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-4 rounded-lg border border-rose-300 dark:border-rose-800 bg-white dark:bg-slate-900 text-xs font-semibold text-rose-800 dark:text-rose-200 cursor-pointer shrink-0"
            >
              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
              Retry
            </button>
          </div>
        )}

        {generateError && (
          <div
            role="alert"
            className="rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 p-4 flex items-start gap-2.5 text-sm text-rose-800 dark:text-rose-200"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{generateError}</span>
          </div>
        )}

        {/* Section Tabs */}
        <div
          role="tablist"
          aria-label="Career recommendation workspace views"
          className="flex gap-2 overflow-x-auto border-b border-slate-200 dark:border-slate-800 pb-0"
        >
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                role="tab"
                type="button"
                aria-selected={active}
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex items-center gap-2 min-h-[44px] px-4 border-b-2 text-xs sm:text-sm font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                  active
                    ? 'border-[#6D5AE6] text-[#6D5AE6] dark:text-[#C4BAFF]'
                    : 'border-transparent text-[#475569] dark:text-slate-400 hover:text-[#172554] dark:hover:text-white'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{tab.label}</span>
                {typeof tab.count === 'number' && (
                  <span className="text-[11px] font-semibold opacity-75">({tab.count})</span>
                )}
              </button>
            );
          })}
        </div>

        {/* Loading State */}
        {loading ? (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-10 text-center space-y-3">
            <Loader2 className="w-6 h-6 animate-spin mx-auto text-[#6D5AE6]" aria-hidden="true" />
            <p className="text-sm text-[#475569] dark:text-slate-400">
              Loading your career profile, roles, and recommendation history...
            </p>
          </div>
        ) : activeTab === 'preferences' && careerProfile ? (
          <CareerPreferencesPanel
            profile={careerProfile.profile}
            preferences={careerProfile.preferences}
            evidence={careerProfile.evidence}
            roles={roles}
            saving={savingPreferences}
            saveError={saveError}
            saveSuccess={saveSuccess}
            onSave={handleSavePreferences}
          />
        ) : activeTab === 'explore' ? (
          <CareerRoleExplorer
            roles={roles}
            targetRoleIds={careerProfile?.preferences.target_role_ids ?? []}
          />
        ) : activeTab === 'history' ? (
          <CareerHistoryList
            runs={runs}
            selectedRunId={selectedRunDetail?.id ?? null}
            onSelectRun={handleSelectHistoryRun}
          />
        ) : (
          <div className="space-y-5">
            {detailLoading && (
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-8 text-center">
                <Loader2 className="w-5 h-5 animate-spin mx-auto text-[#6D5AE6]" aria-hidden="true" />
                <p className="mt-2 text-xs text-[#475569] dark:text-slate-400">
                  Loading recommendation run...
                </p>
              </div>
            )}

            {detailError && !detailLoading && (
              <div
                role="alert"
                className="rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 p-4 text-sm text-rose-800 dark:text-rose-200"
              >
                {detailError}
              </div>
            )}

            {!detailLoading && !selectedRunDetail && (
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-8 text-center space-y-3">
                <Compass className="w-8 h-8 mx-auto text-[#6D5AE6]" aria-hidden="true" />
                <h3 className="font-display text-lg font-semibold text-[#172554] dark:text-white">
                  No Career Recommendations Generated Yet
                </h3>
                <p className="text-sm text-[#475569] dark:text-slate-400 max-w-lg mx-auto">
                  Review your career interests and connected evidence, then generate your first personalized shortlist. Missing resume analyses or assessments will be flagged honestly rather than guessed.
                </p>
                <div className="flex flex-wrap justify-center gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => setActiveTab('preferences')}
                    className="inline-flex items-center justify-center min-h-[44px] px-4 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-[#172554] dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    Review Preferences &amp; Evidence
                  </button>
                  <button
                    type="button"
                    onClick={handleGenerate}
                    disabled={generating || !hasProfile || roles.length === 0}
                    className="inline-flex items-center justify-center gap-2 min-h-[44px] px-5 rounded-lg bg-[#6D5AE6] hover:bg-[#5B48D6] disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
                  >
                    <Sparkles className="w-4 h-4" aria-hidden="true" />
                    Generate First Run
                  </button>
                </div>
              </div>
            )}

            {!detailLoading && selectedRunDetail && selectedRunDetail.status !== 'completed' && (
              <div className="rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50/70 dark:bg-rose-950/30 p-6 space-y-2">
                <h3 className="font-display text-base font-semibold text-rose-900 dark:text-rose-200">
                  Run #{selectedRunDetail.run_number} did not complete ({selectedRunDetail.status})
                </h3>
                <p className="text-sm text-rose-800 dark:text-rose-300">
                  {selectedRunDetail.status === 'failed'
                    ? formatCareerFailureCode(selectedRunDetail.error_code)
                    : 'This run is still in progress. Refresh shortly to check status.'}
                </p>
                <p className="text-xs text-rose-700/80 dark:text-rose-300/80">
                  Started {formatCareerDateTime(selectedRunDetail.created_at)}. Partial or unverified scores are never displayed.
                </p>
              </div>
            )}

            {!detailLoading &&
              selectedRunDetail &&
              selectedRunDetail.status === 'completed' &&
              selectedRunDetail.recommendations.length > 0 && (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                  {/* Ranked shortlist */}
                  <aside className="lg:col-span-4 space-y-2.5">
                    <div className="flex items-center justify-between px-1">
                      <p className="text-xs font-semibold text-[#172554] dark:text-white">
                        Run #{selectedRunDetail.run_number} · Shortlist
                      </p>
                      <span className="text-[11px] text-slate-500 dark:text-slate-400">
                        {formatCareerDateTime(selectedRunDetail.completed_at)}
                      </span>
                    </div>
                    {selectedRunDetail.recommendations.map((rec) => {
                      const active = rec.role_id === selectedRecommendation?.role_id;
                      const confidence = formatConfidenceLevel(rec.confidence_level);
                      return (
                        <button
                          key={rec.id}
                          type="button"
                          onClick={() => setSelectedRoleId(rec.role_id)}
                          className={`w-full text-left rounded-xl border p-4 transition-colors cursor-pointer space-y-2 min-h-[44px] ${
                            active
                              ? 'border-[#6D5AE6] bg-[#6D5AE6]/5 dark:bg-[#6D5AE6]/15'
                              : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] hover:border-slate-300 dark:hover:border-slate-700'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="text-[11px] font-semibold text-[#6D5AE6] dark:text-[#C4BAFF]">
                                #{rec.rank_order} · {rec.role_domain ?? 'Career Path'}
                              </p>
                              <h3 className="font-display text-sm font-bold text-[#172554] dark:text-white truncate">
                                {rec.role_title ?? rec.role_id}
                              </h3>
                            </div>
                            <span className="font-display text-base font-bold tabular-nums text-[#172554] dark:text-white shrink-0">
                              {rec.suitability_score}
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-2 text-[11px] text-[#475569] dark:text-slate-400">
                            <span>
                              Evidence {rec.evidence_score} · Interest {rec.interest_alignment_score}
                            </span>
                            <span className={`px-1.5 py-0.5 rounded font-semibold ${confidence.toneClass}`}>
                              {rec.confidence_level}
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </aside>

                  {/* Selected role breakdown */}
                  <div className="lg:col-span-8">
                    {selectedRecommendation && (
                      <CareerRecommendationDetail
                        recommendation={selectedRecommendation}
                        disclaimer={selectedRunDetail.disclaimer}
                      />
                    )}
                  </div>
                </div>
              )}
          </div>
        )}
      </div>
    </DashboardShell>
  );
}
