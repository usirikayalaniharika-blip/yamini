import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertCircle, Map as MapIcon, RefreshCw } from 'lucide-react';
import type {
  LearningRoadmapRunDetail,
  LearningRoadmapRunSummary,
  RoadmapContextResponse,
  RoadmapProgressStatus,
} from '../../shared/types.ts';
import { useAuth } from '../context/AuthContext.tsx';
import { DashboardShell } from '../components/DashboardShell.tsx';
import { RoadmapGeneratorForm } from '../components/roadmap/RoadmapGeneratorForm.tsx';
import { RoadmapDetailView } from '../components/roadmap/RoadmapDetailView.tsx';
import { RoadmapHistoryList } from '../components/roadmap/RoadmapHistoryList.tsx';
import {
  fetchRoadmapContext,
  fetchRoadmapDetail,
  fetchRoadmapList,
  generateRoadmap,
  updateRoadmapTaskProgress,
} from '../lib/roadmapsApi.ts';
import { formatRoadmapErrorMessage } from '../lib/roadmapPresentation.ts';

type RoadmapTab = 'active' | 'generate' | 'history';

export function RoadmapPage() {
  const { session } = useAuth();
  const accessToken = session?.access_token ?? '';

  const [tab, setTab] = useState<RoadmapTab>('active');
  const [context, setContext] = useState<RoadmapContextResponse | null>(null);
  const [roadmaps, setRoadmaps] = useState<LearningRoadmapRunSummary[]>([]);
  const [selectedRoadmapId, setSelectedRoadmapId] = useState<string | null>(null);
  const [selectedDetail, setSelectedDetail] = useState<LearningRoadmapRunDetail | null>(null);

  const [selectedRoleId, setSelectedRoleId] = useState<string>('');
  const [weeklyHours, setWeeklyHours] = useState<number>(8);

  const [loading, setLoading] = useState(true);
  const [detailLoading, setDetailLoading] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [savingTaskId, setSavingTaskId] = useState<string | null>(null);

  const [error, setError] = useState<string | null>(null);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [progressError, setProgressError] = useState<string | null>(null);
  const [generationError, setGenerationError] = useState<string | null>(null);

  // Guards stale responses after account switches or unmounts
  const loadEpochRef = useRef(0);
  const appliedRoleParamRef = useRef(false);

  const loadWorkspace = useCallback(async () => {
    const epoch = loadEpochRef.current + 1;
    loadEpochRef.current = epoch;

    if (!accessToken) {
      setContext(null);
      setRoadmaps([]);
      setSelectedRoadmapId(null);
      setSelectedDetail(null);
      setSelectedRoleId('');
      setError(null);
      setDetailError(null);
      setProgressError(null);
      setGenerationError(null);
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);
    setDetailError(null);
    setProgressError(null);
    setGenerationError(null);

    try {
      const [ctx, listRes] = await Promise.all([
        fetchRoadmapContext(accessToken),
        fetchRoadmapList(accessToken),
      ]);

      if (loadEpochRef.current !== epoch) return;

      setContext(ctx);
      setRoadmaps(listRes.roadmaps);
      setSelectedRoleId((prev) =>
        prev && ctx.roles.some((r) => r.id === prev)
          ? prev
          : ctx.default_target_role_id ?? ctx.roles[0]?.id ?? '',
      );

      const initialRoadmapId =
        listRes.roadmaps.find((r) => r.status === 'completed')?.id ??
        listRes.roadmaps[0]?.id ??
        ctx.latest_roadmap?.id ??
        null;

      setSelectedRoadmapId(initialRoadmapId);
      if (!initialRoadmapId) {
        setSelectedDetail(null);
        setTab('generate');
      }
    } catch (err) {
      if (loadEpochRef.current !== epoch) return;
      setContext(null);
      setRoadmaps([]);
      setSelectedRoadmapId(null);
      setSelectedDetail(null);
      setError(formatRoadmapErrorMessage(err, 'Unable to load Learning Roadmap workspace.'));
    } finally {
      if (loadEpochRef.current === epoch) {
        setLoading(false);
      }
    }
  }, [accessToken]);

  useEffect(() => {
    // Clear previous session data immediately when auth token changes
    setContext(null);
    setRoadmaps([]);
    setSelectedRoadmapId(null);
    setSelectedDetail(null);
    setSelectedRoleId('');
    setDetailError(null);
    setProgressError(null);
    setGenerationError(null);
    appliedRoleParamRef.current = false;
    void loadWorkspace();
    return () => {
      loadEpochRef.current += 1;
    };
  }, [loadWorkspace]);

  // Honor ?role=... query param once when navigating from Career Paths recommendations
  useEffect(() => {
    if (!context || appliedRoleParamRef.current) return;
    appliedRoleParamRef.current = true;
    const params = new URLSearchParams(window.location.search);
    const requestedRole = params.get('role')?.trim();
    if (requestedRole && context.roles.some((r) => r.id === requestedRole)) {
      setSelectedRoleId(requestedRole);
      setTab('generate');
    }
  }, [context]);

  const loadDetail = useCallback(
    async (roadmapId: string) => {
      if (!accessToken) return;
      const epoch = loadEpochRef.current;
      setDetailLoading(true);
      setDetailError(null);
      setProgressError(null);

      try {
        const res = await fetchRoadmapDetail(accessToken, roadmapId);
        if (loadEpochRef.current !== epoch) return;
        setSelectedDetail(res.roadmap);
      } catch (err) {
        if (loadEpochRef.current !== epoch) return;
        setDetailError(formatRoadmapErrorMessage(err, 'Unable to load roadmap details.'));
      } finally {
        if (loadEpochRef.current === epoch) {
          setDetailLoading(false);
        }
      }
    },
    [accessToken],
  );

  useEffect(() => {
    if (selectedRoadmapId) {
      void loadDetail(selectedRoadmapId);
    }
  }, [selectedRoadmapId, loadDetail]);

  const handleGenerate = async () => {
    if (!accessToken || !selectedRoleId || generating) return;
    const epoch = loadEpochRef.current;
    setGenerating(true);
    setGenerationError(null);
    setProgressError(null);

    try {
      const res = await generateRoadmap(accessToken, {
        target_role_id: selectedRoleId,
        weekly_hours: weeklyHours,
        source_recommendation_run_id:
          context?.latest_completed_recommendation_run_id ?? null,
      });
      if (loadEpochRef.current !== epoch) return;
      setSelectedDetail(res.roadmap);
      setSelectedRoadmapId(res.roadmap.id);
      setRoadmaps((prev) => [
        {
          id: res.roadmap.id,
          student_id: res.roadmap.student_id,
          roadmap_number: res.roadmap.roadmap_number,
          target_role_id: res.roadmap.target_role_id,
          target_role_title: res.roadmap.target_role_title,
          target_role_domain: res.roadmap.target_role_domain,
          source_recommendation_run_id: res.roadmap.source_recommendation_run_id,
          weekly_hours: res.roadmap.weekly_hours,
          duration_weeks: res.roadmap.duration_weeks,
          status: res.roadmap.status,
          expected_milestones_count: res.roadmap.expected_milestones_count,
          expected_tasks_count: res.roadmap.expected_tasks_count,
          planning_version: res.roadmap.planning_version,
          model_name: res.roadmap.model_name,
          disclaimer: res.roadmap.disclaimer,
          prompt_injection_flagged: res.roadmap.prompt_injection_flagged,
          error_code: res.roadmap.error_code,
          created_at: res.roadmap.created_at,
          completed_at: res.roadmap.completed_at,
          progress: res.roadmap.progress,
        },
        ...prev.filter((item) => item.id !== res.roadmap.id),
      ]);
      setTab('active');
    } catch (err) {
      if (loadEpochRef.current !== epoch) return;
      setGenerationError(
        formatRoadmapErrorMessage(err, 'Unable to generate your learning roadmap.'),
      );
      // Refresh list so failed attempts remain honestly visible in history
      if (accessToken) {
        fetchRoadmapList(accessToken)
          .then((listRes) => {
            if (loadEpochRef.current === epoch) {
              setRoadmaps(listRes.roadmaps);
            }
          })
          .catch(() => {});
      }
    } finally {
      if (loadEpochRef.current === epoch) {
        setGenerating(false);
      }
    }
  };

  const handleUpdateTaskProgress = async (
    taskId: string,
    status: RoadmapProgressStatus,
    evidenceNote: string | null,
  ) => {
    if (!accessToken || !selectedDetail || savingTaskId) return;
    const epoch = loadEpochRef.current;
    const targetRoadmapId = selectedDetail.id;
    setSavingTaskId(taskId);
    setProgressError(null);

    try {
      const res = await updateRoadmapTaskProgress(
        accessToken,
        targetRoadmapId,
        taskId,
        {
          status,
          evidence_note: evidenceNote,
        },
      );
      if (loadEpochRef.current !== epoch) return;

      setSelectedDetail((prev) => {
        if (!prev || prev.id !== targetRoadmapId) return prev;
        const nextProgress = prev.task_progress.filter((p) => p.task_id !== taskId);
        nextProgress.push(res.task_progress);
        return {
          ...prev,
          task_progress: nextProgress,
          progress: res.progress,
        };
      });

      setRoadmaps((prev) =>
        prev.map((item) =>
          item.id === targetRoadmapId ? { ...item, progress: res.progress } : item,
        ),
      );
    } catch (err) {
      if (loadEpochRef.current !== epoch) return;
      setProgressError(
        formatRoadmapErrorMessage(err, 'Unable to save task progress. Please try again.'),
      );
    } finally {
      if (loadEpochRef.current === epoch) {
        setSavingTaskId(null);
      }
    }
  };

  const handleSelectHistory = (roadmapId: string) => {
    setSelectedRoadmapId(roadmapId);
    setTab('active');
  };

  return (
    <DashboardShell title="Learning Roadmap" breadcrumb="Learning Roadmap">
      <div className="space-y-6">
        {/* Header */}
        <section className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-slate-200 dark:border-slate-800">
          <div className="space-y-1">
            <h2 className="font-display text-2xl font-bold text-[#172554] dark:text-white flex items-center gap-2">
              <MapIcon className="w-6 h-6 text-[#6D5AE6]" aria-hidden="true" />
              Learning Roadmap Generator
            </h2>
            <p className="text-sm text-[#334155] dark:text-slate-400">
              Evidence-grounded milestones, weekly tasks, practical projects, and verifiable checkpoints.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void loadWorkspace()}
              disabled={loading}
              className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-[#172554] dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
              Refresh
            </button>
          </div>
        </section>

        {/* Loading State */}
        {loading && (
          <div className="space-y-4 animate-pulse" aria-busy="true">
            <div className="h-28 rounded-xl bg-slate-200 dark:bg-slate-800" />
            <div className="h-64 rounded-xl bg-slate-200 dark:bg-slate-800" />
          </div>
        )}

        {/* Workspace Error State */}
        {!loading && error && (
          <div
            role="alert"
            className="rounded-xl border border-amber-300 dark:border-amber-700/70 bg-amber-50 dark:bg-amber-950/30 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
          >
            <div className="flex items-start gap-2.5 text-sm text-amber-950 dark:text-amber-200">
              <AlertCircle className="w-5 h-5 shrink-0 mt-0.5 text-[#B45309]" aria-hidden="true" />
              <div className="space-y-1">
                <p className="font-semibold">Unable to load Learning Roadmap</p>
                <p className="text-xs sm:text-sm leading-relaxed">{error}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void loadWorkspace()}
              className="inline-flex items-center gap-1.5 min-h-[38px] px-4 rounded-lg bg-[#172554] text-white text-xs font-semibold cursor-pointer shrink-0"
            >
              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
              Retry
            </button>
          </div>
        )}

        {/* Main Workspace */}
        {!loading && !error && context && (
          <>
            {/* Navigation Tabs */}
            <nav
              aria-label="Learning Roadmap sections"
              className="flex flex-wrap items-center gap-2 border-b border-slate-200 dark:border-slate-800 pb-3"
            >
              <button
                type="button"
                onClick={() => setTab('active')}
                className={`min-h-[40px] px-4 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                  tab === 'active'
                    ? 'bg-[#6D5AE6] text-white'
                    : 'text-[#334155] dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                Active Roadmap
              </button>
              <button
                type="button"
                onClick={() => setTab('generate')}
                className={`min-h-[40px] px-4 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                  tab === 'generate'
                    ? 'bg-[#6D5AE6] text-white'
                    : 'text-[#334155] dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                Generate New
              </button>
              <button
                type="button"
                onClick={() => setTab('history')}
                className={`min-h-[40px] px-4 rounded-lg text-xs font-semibold transition-colors cursor-pointer tabular-nums ${
                  tab === 'history'
                    ? 'bg-[#6D5AE6] text-white'
                    : 'text-[#334155] dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                History ({roadmaps.length})
              </button>
            </nav>

            {generationError && (
              <div
                role="alert"
                className="rounded-xl border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/30 p-4 flex items-start gap-2.5 text-sm text-rose-900 dark:text-rose-200"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-700 dark:text-rose-400" aria-hidden="true" />
                <p>{generationError}</p>
              </div>
            )}

            {tab === 'generate' && (
              <RoadmapGeneratorForm
                context={context}
                selectedRoleId={selectedRoleId}
                weeklyHours={weeklyHours}
                generating={generating}
                onSelectRole={setSelectedRoleId}
                onSelectHours={setWeeklyHours}
                onGenerate={() => void handleGenerate()}
              />
            )}

            {tab === 'history' && (
              <RoadmapHistoryList
                roadmaps={roadmaps}
                selectedRoadmapId={selectedRoadmapId}
                onSelect={handleSelectHistory}
              />
            )}

            {tab === 'active' && (
              <>
                {detailLoading && (
                  <div className="h-64 rounded-xl bg-slate-200 dark:bg-slate-800 animate-pulse" />
                )}

                {!detailLoading && detailError && (
                  <div
                    role="alert"
                    className="rounded-xl border border-amber-300 dark:border-amber-700/70 bg-amber-50 dark:bg-amber-950/30 p-5 flex items-center justify-between gap-3 text-sm text-amber-950 dark:text-amber-200"
                  >
                    <span>{detailError}</span>
                    {selectedRoadmapId && (
                      <button
                        type="button"
                        onClick={() => void loadDetail(selectedRoadmapId)}
                        className="min-h-[36px] px-3 rounded-lg bg-[#172554] text-white text-xs font-semibold cursor-pointer"
                      >
                        Retry
                      </button>
                    )}
                  </div>
                )}

                {!detailLoading && !detailError && !selectedDetail && (
                  <section className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] p-10 text-center space-y-3">
                    <MapIcon className="w-8 h-8 text-[#6D5AE6] mx-auto" aria-hidden="true" />
                    <h3 className="font-display text-lg font-semibold text-[#172554] dark:text-white">
                      No learning roadmap yet
                    </h3>
                    <p className="text-sm text-[#475569] dark:text-slate-400 max-w-md mx-auto">
                      Pick a target career role and weekly study availability to generate your first personalized, evidence-grounded roadmap.
                    </p>
                    <button
                      type="button"
                      onClick={() => setTab('generate')}
                      className="min-h-[42px] px-5 rounded-lg bg-[#6D5AE6] hover:bg-[#5B48D6] text-white text-sm font-semibold cursor-pointer"
                    >
                      Generate Roadmap
                    </button>
                  </section>
                )}

                {!detailLoading && !detailError && selectedDetail && (
                  <RoadmapDetailView
                    roadmap={selectedDetail}
                    savingTaskId={savingTaskId}
                    progressError={progressError}
                    onUpdateTaskProgress={handleUpdateTaskProgress}
                    onRetryGenerate={() => setTab('generate')}
                  />
                )}
              </>
            )}
          </>
        )}
      </div>
    </DashboardShell>
  );
}
