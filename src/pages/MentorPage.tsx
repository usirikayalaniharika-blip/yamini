import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArchiveRestore,
  Bot,
  Loader2,
  MessageSquare,
  MessageSquarePlus,
  RefreshCw,
  Send,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import {
  MENTOR_FOCUS_TOPICS,
  MENTOR_MAX_MESSAGE_CHARS,
  MENTOR_MAX_MESSAGES_PER_SESSION,
  type MentorContextResponse,
  type MentorFocusTopic,
  type MentorSessionDetail,
  type MentorSessionStatus,
  type MentorSessionSummary,
} from '../../shared/types.ts';
import { DashboardShell } from '../components/DashboardShell.tsx';
import { MentorContextPanel } from '../components/mentor/MentorContextPanel.tsx';
import { MentorMessageList } from '../components/mentor/MentorMessageList.tsx';
import { MentorSessionSidebar } from '../components/mentor/MentorSessionSidebar.tsx';
import { useAuth } from '../context/AuthContext.tsx';
import {
  createMentorSession,
  deleteMentorSession,
  fetchMentorContext,
  fetchMentorSessionDetail,
  fetchMentorSessions,
  sendMentorMessage,
  updateMentorSession,
} from '../lib/mentorApi.ts';
import {
  DEFAULT_MENTOR_DISCLAIMER,
  formatMentorErrorMessage,
  formatMentorFocusLabel,
} from '../lib/mentorPresentation.ts';

type MobileTab = 'sessions' | 'chat' | 'context';

function toSessionSummary(detail: MentorSessionDetail): MentorSessionSummary {
  return {
    id: detail.id,
    student_id: detail.student_id,
    title: detail.title,
    focus_topic: detail.focus_topic,
    target_role_id: detail.target_role_id,
    target_role_title: detail.target_role_title,
    linked_roadmap_id: detail.linked_roadmap_id,
    linked_recommendation_run_id: detail.linked_recommendation_run_id,
    status: detail.status,
    is_responding: detail.is_responding,
    message_count: detail.message_count,
    prompt_injection_flagged: detail.prompt_injection_flagged,
    last_message_at: detail.last_message_at,
    created_at: detail.created_at,
    updated_at: detail.updated_at,
  };
}

export function MentorPage() {
  const { session } = useAuth();
  const accessToken = session?.access_token ?? null;

  const loadEpochRef = useRef(0);
  const detailRequestIdRef = useRef(0);
  const activeAbortRef = useRef<AbortController | null>(null);
  const detailAbortRef = useRef<AbortController | null>(null);
  const chatScrollEndRef = useRef<HTMLDivElement | null>(null);

  const [contextData, setContextData] = useState<MentorContextResponse | null>(null);
  const [sessions, setSessions] = useState<MentorSessionSummary[]>([]);
  const [statusFilter, setStatusFilter] = useState<MentorSessionStatus | 'all'>('active');
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(null);
  const [selectedDetail, setSelectedDetail] = useState<MentorSessionDetail | null>(null);

  const [loadingWorkspace, setLoadingWorkspace] = useState(true);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [creating, setCreating] = useState(false);
  const [sending, setSending] = useState(false);
  const [busySessionId, setBusySessionId] = useState<string | null>(null);

  const [error, setError] = useState<string | null>(null);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [sendError, setSendError] = useState<string | null>(null);

  const [draftMessage, setDraftMessage] = useState('');
  const [mobileTab, setMobileTab] = useState<MobileTab>('chat');

  const [showNewSessionForm, setShowNewSessionForm] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newFocusTopic, setNewFocusTopic] = useState<MentorFocusTopic>('general');
  const [newTargetRoleId, setNewTargetRoleId] = useState<string>('');
  const [linkLatestRoadmap, setLinkLatestRoadmap] = useState(true);
  const [linkLatestRec, setLinkLatestRec] = useState(true);

  // Reset all user-scoped state immediately when the authenticated account/token changes.
  useEffect(() => {
    loadEpochRef.current += 1;
    detailRequestIdRef.current += 1;
    activeAbortRef.current?.abort();
    activeAbortRef.current = null;
    detailAbortRef.current?.abort();
    detailAbortRef.current = null;

    setContextData(null);
    setSessions([]);
    setSelectedSessionId(null);
    setSelectedDetail(null);
    setDraftMessage('');
    setError(null);
    setDetailError(null);
    setSendError(null);
    setSending(false);
    setCreating(false);
    setBusySessionId(null);
    setLoadingDetail(false);
    setShowNewSessionForm(false);
    setNewTitle('');
    setNewFocusTopic('general');
    setNewTargetRoleId('');
    setLinkLatestRoadmap(true);
    setLinkLatestRec(true);
    setMobileTab('chat');

    return () => {
      loadEpochRef.current += 1;
      detailRequestIdRef.current += 1;
      activeAbortRef.current?.abort();
      activeAbortRef.current = null;
      detailAbortRef.current?.abort();
      detailAbortRef.current = null;
    };
  }, [accessToken]);

  const loadSessionDetail = useCallback(
    async (sessionId: string, epoch: number) => {
      if (!accessToken) return;
      detailAbortRef.current?.abort();
      const controller = new AbortController();
      detailAbortRef.current = controller;
      const requestId = (detailRequestIdRef.current += 1);

      setLoadingDetail(true);
      setDetailError(null);
      setSendError(null);
      try {
        const res = await fetchMentorSessionDetail(accessToken, sessionId, controller.signal);
        if (
          loadEpochRef.current !== epoch ||
          detailRequestIdRef.current !== requestId ||
          controller.signal.aborted
        ) {
          return;
        }
        setSelectedDetail(res.session);
        setSessions((prev) => {
          const exists = prev.some((s) => s.id === res.session.id);
          if (!exists) return prev;
          return prev.map((s) => (s.id === res.session.id ? toSessionSummary(res.session) : s));
        });
      } catch (err) {
        if (
          loadEpochRef.current !== epoch ||
          detailRequestIdRef.current !== requestId ||
          controller.signal.aborted
        ) {
          return;
        }
        setSelectedDetail(null);
        setDetailError(
          formatMentorErrorMessage(err, 'Unable to load this conversation right now.'),
        );
      } finally {
        if (
          loadEpochRef.current === epoch &&
          detailRequestIdRef.current === requestId &&
          !controller.signal.aborted
        ) {
          setLoadingDetail(false);
        }
      }
    },
    [accessToken],
  );

  const loadWorkspace = useCallback(
    async (filter: MentorSessionStatus | 'all', preferredSessionId?: string | null) => {
      if (!accessToken) {
        setLoadingWorkspace(false);
        return;
      }

      activeAbortRef.current?.abort();
      const controller = new AbortController();
      activeAbortRef.current = controller;
      const epoch = loadEpochRef.current;

      setLoadingWorkspace(true);
      setError(null);
      setDetailError(null);

      try {
        const [ctxRes, sessRes] = await Promise.all([
          fetchMentorContext(accessToken, controller.signal),
          fetchMentorSessions(accessToken, filter, controller.signal),
        ]);

        if (loadEpochRef.current !== epoch || controller.signal.aborted) return;

        setContextData(ctxRes);
        setSessions(sessRes.sessions);
        setNewTargetRoleId((current) => current || ctxRes.context.target_role_id || '');

        const candidateId =
          preferredSessionId && sessRes.sessions.some((s) => s.id === preferredSessionId)
            ? preferredSessionId
            : sessRes.sessions[0]?.id ?? null;

        setSelectedSessionId(candidateId);
        if (candidateId) {
          await loadSessionDetail(candidateId, epoch);
        } else {
          setSelectedDetail(null);
        }
      } catch (err) {
        if (loadEpochRef.current !== epoch || controller.signal.aborted) return;
        setError(
          formatMentorErrorMessage(err, 'Unable to load AI Mentor workspace right now.'),
        );
      } finally {
        if (loadEpochRef.current === epoch && !controller.signal.aborted) {
          setLoadingWorkspace(false);
        }
      }
    },
    [accessToken, loadSessionDetail],
  );

  useEffect(() => {
    void loadWorkspace(statusFilter);
  }, [loadWorkspace, statusFilter]);

  useEffect(() => {
    chatScrollEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [selectedDetail?.messages.length, sending]);

  const handleSelectSession = useCallback(
    (sessionId: string) => {
      if (!accessToken) return;
      const epoch = loadEpochRef.current;
      setSelectedSessionId(sessionId);
      setMobileTab('chat');
      setShowNewSessionForm(false);
      void loadSessionDetail(sessionId, epoch);
    },
    [accessToken, loadSessionDetail],
  );

  const handleChangeFilter = useCallback((nextFilter: MentorSessionStatus | 'all') => {
    setStatusFilter(nextFilter);
  }, []);

  const handleCreateSession = useCallback(async () => {
    if (!accessToken || creating) return;
    const epoch = loadEpochRef.current;
    setCreating(true);
    setError(null);
    setSendError(null);
    try {
      const payload = {
        ...(newTitle.trim().length >= 2 ? { title: newTitle.trim() } : {}),
        focus_topic: newFocusTopic,
        target_role_id: newTargetRoleId || null,
        linked_roadmap_id:
          linkLatestRoadmap && contextData?.active_roadmap_id
            ? contextData.active_roadmap_id
            : null,
        linked_recommendation_run_id:
          linkLatestRec && contextData?.latest_recommendation_run_id
            ? contextData.latest_recommendation_run_id
            : null,
      };

      const res = await createMentorSession(accessToken, payload);
      if (loadEpochRef.current !== epoch) return;

      const summary = toSessionSummary(res.session);
      setShowNewSessionForm(false);
      setNewTitle('');
      setSelectedSessionId(summary.id);
      setSelectedDetail(res.session);
      setMobileTab('chat');

      if (statusFilter === 'archived') {
        setStatusFilter('active');
      } else {
        setSessions((prev) => [summary, ...prev.filter((s) => s.id !== summary.id)]);
      }
    } catch (err) {
      if (loadEpochRef.current !== epoch) return;
      setError(formatMentorErrorMessage(err, 'Unable to start a new conversation.'));
    } finally {
      if (loadEpochRef.current === epoch) {
        setCreating(false);
      }
    }
  }, [
    accessToken,
    contextData?.active_roadmap_id,
    contextData?.latest_recommendation_run_id,
    creating,
    linkLatestRec,
    linkLatestRoadmap,
    newFocusTopic,
    newTargetRoleId,
    newTitle,
    statusFilter,
  ]);

  const handleRenameSession = useCallback(
    async (sessionId: string, title: string) => {
      if (!accessToken) return;
      const epoch = loadEpochRef.current;
      setBusySessionId(sessionId);
      setError(null);
      try {
        const res = await updateMentorSession(accessToken, sessionId, { title });
        if (loadEpochRef.current !== epoch) return;
        setSessions((prev) => prev.map((s) => (s.id === sessionId ? res.session : s)));
        setSelectedDetail((prev) =>
          prev && prev.id === sessionId
            ? { ...prev, title: res.session.title, updated_at: res.session.updated_at }
            : prev,
        );
      } catch (err) {
        if (loadEpochRef.current !== epoch) return;
        setError(formatMentorErrorMessage(err, 'Unable to rename this conversation.'));
      } finally {
        if (loadEpochRef.current === epoch) {
          setBusySessionId(null);
        }
      }
    },
    [accessToken],
  );

  const handleToggleArchive = useCallback(
    async (target: MentorSessionSummary) => {
      if (!accessToken) return;
      const epoch = loadEpochRef.current;
      const nextStatus: MentorSessionStatus =
        target.status === 'archived' ? 'active' : 'archived';
      setBusySessionId(target.id);
      setError(null);
      setSendError(null);
      try {
        const res = await updateMentorSession(accessToken, target.id, { status: nextStatus });
        if (loadEpochRef.current !== epoch) return;

        setSessions((prev) => {
          const updated = prev.map((s) => (s.id === target.id ? res.session : s));
          if (statusFilter === 'all') return updated;
          return updated.filter((s) => s.status === statusFilter);
        });

        setSelectedDetail((prev) =>
          prev && prev.id === target.id
            ? { ...prev, status: res.session.status, updated_at: res.session.updated_at }
            : prev,
        );

        if (statusFilter !== 'all' && selectedSessionId === target.id) {
          await loadWorkspace(statusFilter);
        }
      } catch (err) {
        if (loadEpochRef.current !== epoch) return;
        setError(formatMentorErrorMessage(err, 'Unable to update conversation status.'));
      } finally {
        if (loadEpochRef.current === epoch) {
          setBusySessionId(null);
        }
      }
    },
    [accessToken, loadWorkspace, selectedSessionId, statusFilter],
  );

  const handleDeleteSession = useCallback(
    async (sessionId: string) => {
      if (!accessToken) return;
      const epoch = loadEpochRef.current;
      setBusySessionId(sessionId);
      setError(null);
      setSendError(null);
      try {
        await deleteMentorSession(accessToken, sessionId);
        if (loadEpochRef.current !== epoch) return;

        const remaining = sessions.filter((s) => s.id !== sessionId);
        setSessions(remaining);

        if (selectedSessionId === sessionId) {
          const nextId = remaining[0]?.id ?? null;
          setSelectedSessionId(nextId);
          if (nextId) {
            await loadSessionDetail(nextId, epoch);
          } else {
            setSelectedDetail(null);
          }
        }
      } catch (err) {
        if (loadEpochRef.current !== epoch) return;
        setError(formatMentorErrorMessage(err, 'Unable to delete this conversation.'));
      } finally {
        if (loadEpochRef.current === epoch) {
          setBusySessionId(null);
        }
      }
    },
    [accessToken, loadSessionDetail, selectedSessionId, sessions],
  );

  const handleSendText = useCallback(
    async (rawText: string) => {
      const trimmed = rawText.trim();
      if (!accessToken || !trimmed || sending) return;
      if (trimmed.length > MENTOR_MAX_MESSAGE_CHARS) {
        setSendError(
          `Please keep your message under ${MENTOR_MAX_MESSAGE_CHARS} characters.`,
        );
        return;
      }

      const epoch = loadEpochRef.current;
      setSending(true);
      setSendError(null);
      setError(null);
      setMobileTab('chat');

      try {
        let targetSessionId = selectedSessionId;

        if (!targetSessionId) {
          const created = await createMentorSession(accessToken, {
            focus_topic: 'general',
            target_role_id: contextData?.context.target_role_id ?? null,
            linked_roadmap_id: contextData?.active_roadmap_id ?? null,
            linked_recommendation_run_id: contextData?.latest_recommendation_run_id ?? null,
          });
          if (loadEpochRef.current !== epoch) return;

          const createdSummary = toSessionSummary(created.session);
          targetSessionId = createdSummary.id;
          setSelectedSessionId(createdSummary.id);
          setSelectedDetail(created.session);
          if (statusFilter === 'archived') {
            setStatusFilter('active');
          } else {
            setSessions((prev) => [
              createdSummary,
              ...prev.filter((s) => s.id !== createdSummary.id),
            ]);
          }
        }

        const res = await sendMentorMessage(accessToken, targetSessionId, trimmed);
        if (loadEpochRef.current !== epoch) return;

        setDraftMessage('');
        setSelectedSessionId(res.session.id);
        if (statusFilter !== 'archived') {
          setSessions((prev) => [res.session, ...prev.filter((s) => s.id !== res.session.id)]);
        }
        setSelectedDetail((prev) => {
          if (!prev || prev.id !== res.session.id) {
            return {
              ...res.session,
              context_snapshot: res.live_context,
              live_context: res.live_context,
              messages: [res.user_message, res.assistant_message],
            };
          }
          return {
            ...prev,
            ...res.session,
            live_context: res.live_context,
            messages: [...prev.messages, res.user_message, res.assistant_message],
          };
        });
        setContextData((prev) =>
          prev
            ? {
                ...prev,
                context: res.live_context,
              }
            : prev,
        );
      } catch (err) {
        if (loadEpochRef.current !== epoch) return;
        setSendError(
          formatMentorErrorMessage(
            err,
            'Could not send your message right now. Please try again.',
          ),
        );
        if (selectedSessionId) {
          void loadSessionDetail(selectedSessionId, epoch);
        }
      } finally {
        if (loadEpochRef.current === epoch) {
          setSending(false);
        }
      }
    },
    [
      accessToken,
      contextData?.active_roadmap_id,
      contextData?.context.target_role_id,
      contextData?.latest_recommendation_run_id,
      loadSessionDetail,
      selectedSessionId,
      sending,
      statusFilter,
    ],
  );

  const handleRetryFailedTurn = useCallback(
    (failedIndex: number) => {
      if (!selectedDetail || sending) return;
      for (let i = failedIndex - 1; i >= 0; i -= 1) {
        const candidate = selectedDetail.messages[i];
        if (candidate?.role === 'user') {
          void handleSendText(candidate.content);
          return;
        }
      }
    },
    [handleSendText, selectedDetail, sending],
  );

  const handleSelectPrompt = useCallback(
    (prompt: string) => {
      if (selectedDetail?.status === 'archived') {
        setDraftMessage(prompt);
        setMobileTab('chat');
        return;
      }
      void handleSendText(prompt);
    },
    [handleSendText, selectedDetail?.status],
  );

  const liveContext = selectedDetail?.live_context ?? contextData?.context ?? null;
  const isArchived = selectedDetail?.status === 'archived';
  const isSessionFull =
    (selectedDetail?.message_count ?? 0) >= MENTOR_MAX_MESSAGES_PER_SESSION;
  const composerDisabled = sending || Boolean(isArchived) || isSessionFull || !accessToken;
  const charsLeft = MENTOR_MAX_MESSAGE_CHARS - draftMessage.length;
  const activeSummary =
    selectedDetail ?? sessions.find((s) => s.id === selectedSessionId) ?? null;

  return (
    <DashboardShell title="AI Mentor" breadcrumb="AI Mentor">
      <div className="space-y-4">
        {/* Top banner */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] px-4 py-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-[#6D5AE6]/10 dark:bg-[#6D5AE6]/20 text-[#6D5AE6] flex items-center justify-center shrink-0">
              <Sparkles className="w-4 h-4" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2 className="font-display text-sm sm:text-base font-semibold text-[#172554] dark:text-white truncate">
                Evidence-Grounded Career &amp; Learning Mentor
              </h2>
              <p className="text-xs text-[#475569] dark:text-slate-400 truncate">
                Uses completed resume analyses, diagnostics, recommendations, and roadmap progress only.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void loadWorkspace(statusFilter, selectedSessionId)}
              disabled={loadingWorkspace || sending}
              className="inline-flex items-center gap-1.5 min-h-[36px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-[#334155] dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${loadingWorkspace ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              Refresh
            </button>
            <button
              type="button"
              onClick={() => {
                setShowNewSessionForm((v) => !v);
                setMobileTab('chat');
              }}
              className="inline-flex items-center gap-1.5 min-h-[36px] px-3 rounded-lg bg-[#6D5AE6] hover:bg-[#5B48D6] text-white text-xs font-semibold cursor-pointer"
            >
              <MessageSquarePlus className="w-3.5 h-3.5" aria-hidden="true" />
              New Chat
            </button>
          </div>
        </div>

        {/* Inline Error Alert */}
        {error && (
          <div
            role="alert"
            className="flex items-start gap-2.5 rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/30 px-4 py-3 text-xs text-rose-800 dark:text-rose-200"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <p className="flex-1 leading-relaxed">{error}</p>
            <button
              type="button"
              onClick={() => setError(null)}
              aria-label="Dismiss error"
              className="text-rose-700 dark:text-rose-300 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* New Conversation Panel */}
        {showNewSessionForm && (
          <div className="rounded-xl border border-[#6D5AE6]/30 bg-white dark:bg-[#0F172A] p-4 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="font-display text-sm font-semibold text-[#172554] dark:text-white">
                  Start a New Mentor Conversation
                </h3>
                <p className="text-xs text-[#475569] dark:text-slate-400">
                  Optionally set a topic and target role. Leave the title blank to auto-title from your first message.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowNewSessionForm(false)}
                aria-label="Close new conversation form"
                className="p-1.5 rounded-lg text-[#475569] dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="space-y-1">
                <label
                  htmlFor="mentor-new-title"
                  className="text-xs font-medium text-[#334155] dark:text-slate-300"
                >
                  Title (optional)
                </label>
                <input
                  id="mentor-new-title"
                  type="text"
                  maxLength={120}
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="e.g., Backend SQL prep"
                  className="w-full min-h-[38px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-xs text-[#172554] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#6D5AE6]"
                />
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="mentor-new-focus"
                  className="text-xs font-medium text-[#334155] dark:text-slate-300"
                >
                  Focus topic
                </label>
                <select
                  id="mentor-new-focus"
                  value={newFocusTopic}
                  onChange={(e) => setNewFocusTopic(e.target.value as MentorFocusTopic)}
                  className="w-full min-h-[38px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-xs text-[#172554] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#6D5AE6]"
                >
                  {MENTOR_FOCUS_TOPICS.map((topic) => (
                    <option key={topic} value={topic}>
                      {formatMentorFocusLabel(topic)}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="mentor-new-role"
                  className="text-xs font-medium text-[#334155] dark:text-slate-300"
                >
                  Target career role
                </label>
                <select
                  id="mentor-new-role"
                  value={newTargetRoleId}
                  onChange={(e) => setNewTargetRoleId(e.target.value)}
                  className="w-full min-h-[38px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-xs text-[#172554] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#6D5AE6]"
                >
                  <option value="">Use default / latest evidence</option>
                  {(contextData?.roles ?? []).map((role) => (
                    <option key={role.id} value={role.id}>
                      {role.title}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex flex-wrap items-center gap-4 text-xs text-[#334155] dark:text-slate-300">
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={linkLatestRoadmap}
                    disabled={!contextData?.active_roadmap_id}
                    onChange={(e) => setLinkLatestRoadmap(e.target.checked)}
                    className="rounded border-slate-300 text-[#6D5AE6] focus:ring-[#6D5AE6]"
                  />
                  <span>
                    Link latest completed roadmap
                    {!contextData?.active_roadmap_id ? ' (none yet)' : ''}
                  </span>
                </label>
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={linkLatestRec}
                    disabled={!contextData?.latest_recommendation_run_id}
                    onChange={(e) => setLinkLatestRec(e.target.checked)}
                    className="rounded border-slate-300 text-[#6D5AE6] focus:ring-[#6D5AE6]"
                  />
                  <span>
                    Link latest recommendations
                    {!contextData?.latest_recommendation_run_id ? ' (none yet)' : ''}
                  </span>
                </label>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowNewSessionForm(false)}
                  className="min-h-[36px] px-3 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-[#334155] dark:text-slate-200 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={creating}
                  onClick={() => void handleCreateSession()}
                  className="inline-flex items-center gap-1.5 min-h-[36px] px-4 rounded-lg bg-[#172554] dark:bg-[#6D5AE6] text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
                >
                  {creating && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
                  Create session
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Mobile Tab Switcher */}
        <div
          role="tablist"
          aria-label="AI Mentor views"
          className="grid grid-cols-3 gap-1 p-1 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] lg:hidden"
        >
          {(
            [
              { id: 'sessions', label: `Sessions (${sessions.length})` },
              { id: 'chat', label: 'Chat' },
              { id: 'context', label: 'Context' },
            ] as const
          ).map((tab) => {
            const active = mobileTab === tab.id;
            return (
              <button
                key={tab.id}
                role="tab"
                type="button"
                aria-selected={active}
                onClick={() => setMobileTab(tab.id)}
                className={`min-h-[36px] rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#6D5AE6] text-white'
                    : 'text-[#475569] dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* Main 3-Pane Workspace */}
        {loadingWorkspace && !contextData ? (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-12 flex flex-col items-center justify-center gap-3 text-center">
            <Loader2 className="w-6 h-6 text-[#6D5AE6] animate-spin" aria-hidden="true" />
            <p className="text-sm font-medium text-[#172554] dark:text-white">
              Loading your grounded mentor workspace...
            </p>
            <p className="text-xs text-[#475569] dark:text-slate-400">
              Gathering completed resume, diagnostic, recommendation, and roadmap evidence.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-[250px_minmax(0,1fr)_270px] gap-4 min-h-[600px] lg:h-[calc(100vh-220px)]">
            {/* Sessions Sidebar */}
            <div
              className={`${
                mobileTab === 'sessions' ? 'flex' : 'hidden'
              } lg:flex flex-col min-h-[480px] lg:min-h-0`}
            >
              <MentorSessionSidebar
                sessions={sessions}
                statusFilter={statusFilter}
                selectedSessionId={selectedSessionId}
                busySessionId={busySessionId}
                creating={creating}
                onChangeFilter={handleChangeFilter}
                onSelectSession={handleSelectSession}
                onNewSession={() => {
                  setShowNewSessionForm(true);
                  setMobileTab('chat');
                }}
                onRenameSession={handleRenameSession}
                onToggleArchive={handleToggleArchive}
                onDeleteSession={handleDeleteSession}
              />
            </div>

            {/* Chat Panel */}
            <section
              aria-label="AI Mentor conversation"
              className={`${
                mobileTab === 'chat' ? 'flex' : 'hidden'
              } lg:flex flex-col min-h-[520px] lg:min-h-0 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] overflow-hidden`}
            >
              {/* Chat header */}
              <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <MessageSquare
                    className="w-4 h-4 text-[#6D5AE6] shrink-0"
                    aria-hidden="true"
                  />
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-[#172554] dark:text-white truncate">
                      {activeSummary?.title ?? 'New Mentor Conversation'}
                    </p>
                    <p className="text-[11px] text-[#475569] dark:text-slate-400 truncate">
                      {activeSummary
                        ? `${formatMentorFocusLabel(activeSummary.focus_topic)} · ${activeSummary.message_count}/${MENTOR_MAX_MESSAGES_PER_SESSION} messages`
                        : 'Send your first message to start and save a session automatically.'}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {activeSummary?.prompt_injection_flagged && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-semibold bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                      <ShieldCheck className="w-3 h-3" aria-hidden="true" />
                      Guarded input
                    </span>
                  )}
                  {isArchived && activeSummary && (
                    <button
                      type="button"
                      disabled={busySessionId === activeSummary.id}
                      onClick={() => void handleToggleArchive(activeSummary)}
                      className="inline-flex items-center gap-1 min-h-[30px] px-2.5 rounded-md border border-slate-300 dark:border-slate-700 text-[11px] font-semibold text-[#172554] dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-50"
                    >
                      <ArchiveRestore className="w-3 h-3" aria-hidden="true" />
                      Restore
                    </button>
                  )}
                </div>
              </div>

              {/* Message Feed */}
              {loadingDetail ? (
                <div className="flex-1 flex flex-col items-center justify-center p-8 gap-2 text-center">
                  <Loader2 className="w-5 h-5 text-[#6D5AE6] animate-spin" aria-hidden="true" />
                  <p className="text-xs text-[#475569] dark:text-slate-400">
                    Loading conversation history...
                  </p>
                </div>
              ) : detailError ? (
                <div className="flex-1 flex flex-col items-center justify-center p-8 gap-3 text-center">
                  <Bot className="w-8 h-8 text-rose-500" aria-hidden="true" />
                  <p className="text-sm font-semibold text-[#172554] dark:text-white">
                    Could not open conversation
                  </p>
                  <p className="text-xs text-[#475569] dark:text-slate-400 max-w-sm">
                    {detailError}
                  </p>
                  {selectedSessionId && (
                    <button
                      type="button"
                      onClick={() => void loadSessionDetail(selectedSessionId, loadEpochRef.current)}
                      className="min-h-[36px] px-4 rounded-lg bg-[#6D5AE6] text-white text-xs font-semibold cursor-pointer"
                    >
                      Retry
                    </button>
                  )}
                </div>
              ) : (
                <div className="flex-1 flex flex-col min-h-0 overflow-y-auto">
                  <MentorMessageList
                    messages={selectedDetail?.messages ?? []}
                    sending={sending}
                    onSelectPrompt={handleSelectPrompt}
                    onRetryFailedTurn={handleRetryFailedTurn}
                  />
                  <div ref={chatScrollEndRef} />
                </div>
              )}

              {/* Archived or Limit Banner */}
              {isArchived && (
                <div className="px-4 py-2 border-t border-amber-200 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/20 text-xs text-amber-900 dark:text-amber-200">
                  This conversation is archived and read-only. Restore it to keep chatting.
                </div>
              )}
              {isSessionFull && !isArchived && (
                <div className="px-4 py-2 border-t border-amber-200 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/20 text-xs text-amber-900 dark:text-amber-200">
                  This conversation has reached the {MENTOR_MAX_MESSAGES_PER_SESSION}-message limit. Start a new chat to continue.
                </div>
              )}

              {/* Send Error */}
              {sendError && (
                <div
                  role="alert"
                  className="mx-4 mt-2 flex items-center gap-2 rounded-lg border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/30 px-3 py-2 text-xs text-rose-800 dark:text-rose-200"
                >
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span className="flex-1">{sendError}</span>
                  <button
                    type="button"
                    onClick={() => setSendError(null)}
                    aria-label="Dismiss send error"
                    className="cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {/* Composer */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void handleSendText(draftMessage);
                }}
                className="p-3 sm:p-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/40 space-y-2"
              >
                <div className="flex items-end gap-2">
                  <textarea
                    rows={2}
                    value={draftMessage}
                    disabled={composerDisabled}
                    maxLength={MENTOR_MAX_MESSAGE_CHARS}
                    onChange={(e) => setDraftMessage(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        void handleSendText(draftMessage);
                      }
                    }}
                    placeholder={
                      isArchived
                        ? 'Restore this session to send messages...'
                        : 'Ask about career goals, programming doubts, interviews, or your next roadmap task...'
                    }
                    aria-label="Message your AI Mentor"
                    className="flex-1 resize-none rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-3 py-2.5 text-sm text-[#172554] dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#6D5AE6] disabled:opacity-60"
                  />
                  <button
                    type="submit"
                    disabled={composerDisabled || !draftMessage.trim()}
                    className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-4 rounded-lg bg-[#172554] hover:bg-[#1E3A8A] dark:bg-[#6D5AE6] dark:hover:bg-[#5B48D6] text-white text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50 shrink-0"
                  >
                    {sending ? (
                      <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                    ) : (
                      <Send className="w-4 h-4" aria-hidden="true" />
                    )}
                    <span className="hidden sm:inline">Send</span>
                  </button>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-[#64748B] dark:text-slate-400">
                  <span className="truncate max-w-[78%]">
                    {contextData?.disclaimer ?? DEFAULT_MENTOR_DISCLAIMER}
                  </span>
                  <span
                    className={`font-mono tabular-nums shrink-0 ${
                      charsLeft < 150 ? 'text-amber-700 dark:text-amber-400 font-semibold' : ''
                    }`}
                  >
                    {draftMessage.length}/{MENTOR_MAX_MESSAGE_CHARS}
                  </span>
                </div>
              </form>
            </section>

            {/* Context Panel */}
            <div
              className={`${
                mobileTab === 'context' ? 'flex' : 'hidden'
              } lg:flex flex-col min-h-[420px] lg:min-h-0`}
            >
              {liveContext ? (
                <MentorContextPanel
                  context={liveContext}
                  onAskAboutTask={handleSelectPrompt}
                  disabled={sending || Boolean(isArchived) || isSessionFull}
                />
              ) : (
                <aside className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-4 text-xs text-[#475569] dark:text-slate-400">
                  No grounded student context loaded yet.
                </aside>
              )}
            </div>
          </div>
        )}
      </div>
    </DashboardShell>
  );
}
