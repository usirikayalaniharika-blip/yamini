import { useState } from 'react';
import {
  Archive,
  ArchiveRestore,
  Check,
  MessageSquarePlus,
  Pencil,
  Trash2,
  X,
} from 'lucide-react';
import type { MentorSessionStatus, MentorSessionSummary } from '../../../shared/types.ts';
import {
  formatMentorFocusLabel,
  formatMentorTimestamp,
} from '../../lib/mentorPresentation.ts';

interface MentorSessionSidebarProps {
  sessions: MentorSessionSummary[];
  statusFilter: MentorSessionStatus | 'all';
  selectedSessionId: string | null;
  busySessionId: string | null;
  creating: boolean;
  onChangeFilter: (status: MentorSessionStatus | 'all') => void;
  onSelectSession: (sessionId: string) => void;
  onNewSession: () => void;
  onRenameSession: (sessionId: string, title: string) => Promise<void>;
  onToggleArchive: (session: MentorSessionSummary) => Promise<void>;
  onDeleteSession: (sessionId: string) => Promise<void>;
}

export function MentorSessionSidebar({
  sessions,
  statusFilter,
  selectedSessionId,
  busySessionId,
  creating,
  onChangeFilter,
  onSelectSession,
  onNewSession,
  onRenameSession,
  onToggleArchive,
  onDeleteSession,
}: MentorSessionSidebarProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftTitle, setDraftTitle] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const startRename = (session: MentorSessionSummary) => {
    setConfirmDeleteId(null);
    setEditingId(session.id);
    setDraftTitle(session.title);
  };

  const commitRename = async (sessionId: string) => {
    const trimmed = draftTitle.trim();
    if (trimmed.length < 2) return;
    await onRenameSession(sessionId, trimmed);
    setEditingId(null);
    setDraftTitle('');
  };

  return (
    <div className="flex flex-col h-full rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] overflow-hidden">
      <div className="p-3.5 border-b border-slate-200 dark:border-slate-800 space-y-3">
        <button
          type="button"
          onClick={onNewSession}
          disabled={creating}
          className="w-full min-h-[40px] inline-flex items-center justify-center gap-2 rounded-lg bg-[#6D5AE6] hover:bg-[#5B48D6] disabled:opacity-60 text-white text-xs font-semibold transition-colors cursor-pointer"
        >
          <MessageSquarePlus className="w-4 h-4" aria-hidden="true" />
          <span>New Conversation</span>
        </button>

        <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-900">
          {(['active', 'archived', 'all'] as const).map((filterKey) => {
            const active = statusFilter === filterKey;
            return (
              <button
                key={filterKey}
                type="button"
                onClick={() => onChangeFilter(filterKey)}
                className={`min-h-[30px] rounded-md text-[11px] font-semibold capitalize transition-colors cursor-pointer ${
                  active
                    ? 'bg-white dark:bg-slate-800 text-[#172554] dark:text-white shadow-xs'
                    : 'text-[#475569] dark:text-slate-400 hover:text-[#172554] dark:hover:text-white'
                }`}
              >
                {filterKey}
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/80">
        {sessions.length === 0 ? (
          <div className="p-6 text-center space-y-1.5">
            <p className="text-xs font-semibold text-[#172554] dark:text-slate-200">
              No {statusFilter === 'all' ? '' : statusFilter} sessions yet
            </p>
            <p className="text-[11px] text-[#475569] dark:text-slate-400 leading-relaxed">
              Start a conversation to ask doubts, review skill gaps, or plan your next roadmap task.
            </p>
          </div>
        ) : (
          sessions.map((session) => {
            const isSelected = session.id === selectedSessionId;
            const isBusy = busySessionId === session.id;
            const isEditing = editingId === session.id;
            const isDeleting = confirmDeleteId === session.id;

            return (
              <div
                key={session.id}
                className={`p-3 transition-colors ${
                  isSelected
                    ? 'bg-[#6D5AE6]/8 dark:bg-[#6D5AE6]/15'
                    : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                }`}
              >
                {isEditing ? (
                  <div className="space-y-2">
                    <input
                      type="text"
                      value={draftTitle}
                      maxLength={120}
                      onChange={(e) => setDraftTitle(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          void commitRename(session.id);
                        } else if (e.key === 'Escape') {
                          setEditingId(null);
                        }
                      }}
                      aria-label="Rename conversation"
                      className="w-full min-h-[34px] rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 text-xs text-[#172554] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#6D5AE6]"
                    />
                    <div className="flex items-center justify-end gap-1.5">
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        aria-label="Cancel rename"
                        className="p-1.5 rounded-md border border-slate-300 dark:border-slate-700 text-[#475569] dark:text-slate-300 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={isBusy || draftTitle.trim().length < 2}
                        onClick={() => void commitRename(session.id)}
                        aria-label="Save title"
                        className="p-1.5 rounded-md bg-[#172554] dark:bg-[#6D5AE6] text-white cursor-pointer disabled:opacity-50"
                      >
                        <Check className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    <button
                      type="button"
                      onClick={() => onSelectSession(session.id)}
                      className="w-full text-left space-y-1 cursor-pointer"
                    >
                      <p className="text-xs font-semibold text-[#172554] dark:text-white truncate">
                        {session.title}
                      </p>
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[#475569] dark:text-slate-400">
                        <span>{formatMentorFocusLabel(session.focus_topic)}</span>
                        <span>·</span>
                        <span className="tabular-nums">{session.message_count} msgs</span>
                      </div>
                      <p className="text-[10px] text-[#64748B] dark:text-slate-500">
                        {formatMentorTimestamp(session.last_message_at ?? session.created_at)}
                      </p>
                    </button>

                    {isDeleting ? (
                      <div className="flex items-center justify-between gap-2 pt-1 border-t border-rose-200 dark:border-rose-900/50">
                        <span className="text-[11px] font-medium text-rose-700 dark:text-rose-300">
                          Delete permanently?
                        </span>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="px-2 py-1 rounded text-[11px] font-medium border border-slate-300 dark:border-slate-700 text-[#334155] dark:text-slate-300 cursor-pointer"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => {
                              setConfirmDeleteId(null);
                              void onDeleteSession(session.id);
                            }}
                            className="px-2 py-1 rounded text-[11px] font-semibold bg-rose-600 text-white cursor-pointer disabled:opacity-50"
                          >
                            Delete
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex items-center justify-end gap-1 pt-0.5">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => startRename(session)}
                          aria-label={`Rename ${session.title}`}
                          title="Rename"
                          className="p-1.5 rounded hover:bg-slate-200/70 dark:hover:bg-slate-700/70 text-[#475569] dark:text-slate-400 cursor-pointer disabled:opacity-40"
                        >
                          <Pencil className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void onToggleArchive(session)}
                          aria-label={
                            session.status === 'archived'
                              ? `Restore ${session.title}`
                              : `Archive ${session.title}`
                          }
                          title={session.status === 'archived' ? 'Restore' : 'Archive'}
                          className="p-1.5 rounded hover:bg-slate-200/70 dark:hover:bg-slate-700/70 text-[#475569] dark:text-slate-400 cursor-pointer disabled:opacity-40"
                        >
                          {session.status === 'archived' ? (
                            <ArchiveRestore className="w-3 h-3" />
                          ) : (
                            <Archive className="w-3 h-3" />
                          )}
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => setConfirmDeleteId(session.id)}
                          aria-label={`Delete ${session.title}`}
                          title="Delete"
                          className="p-1.5 rounded hover:bg-rose-100 dark:hover:bg-rose-950/60 text-rose-600 dark:text-rose-400 cursor-pointer disabled:opacity-40"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
