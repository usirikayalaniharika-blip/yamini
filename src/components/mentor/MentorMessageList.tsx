import {
  AlertTriangle,
  ArrowRight,
  Bot,
  Lightbulb,
  Loader2,
  Map as MapIcon,
  RotateCcw,
  ShieldCheck,
  User,
} from 'lucide-react';
import type { MentorMessageRecord } from '../../../shared/types.ts';
import { Link } from '../../lib/router.tsx';
import {
  filterSafeMentorPrompts,
  formatCertaintyBadge,
  formatMentorFailureCode,
  formatMentorTimestamp,
  formatSuggestionCategoryLabel,
  MENTOR_STARTER_PROMPTS,
} from '../../lib/mentorPresentation.ts';

interface MentorMessageListProps {
  messages: MentorMessageRecord[];
  sending: boolean;
  onSelectPrompt: (prompt: string) => void;
  onRetryFailedTurn: (failedMessageIndex: number) => void;
}

export function MentorMessageList({
  messages,
  sending,
  onSelectPrompt,
  onRetryFailedTurn,
}: MentorMessageListProps) {
  if (messages.length === 0 && !sending) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-6 sm:p-10 text-center space-y-6">
        <div className="w-12 h-12 rounded-xl bg-[#6D5AE6]/10 dark:bg-[#6D5AE6]/20 flex items-center justify-center">
          <Bot className="w-6 h-6 text-[#6D5AE6]" aria-hidden="true" />
        </div>
        <div className="space-y-1.5 max-w-md">
          <h3 className="font-display text-lg font-semibold text-[#172554] dark:text-white">
            Ask your evidence-grounded AI Mentor
          </h3>
          <p className="text-sm text-[#475569] dark:text-slate-400 leading-relaxed">
            Get help with career goals, technical doubts, interview preparation, projects, or your next roadmap milestone—with clear separation between verified facts and suggestions.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-w-xl w-full text-left">
          {MENTOR_STARTER_PROMPTS.map((starter) => (
            <button
              key={starter.label}
              type="button"
              onClick={() => onSelectPrompt(starter.prompt)}
              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-900/60 hover:border-[#6D5AE6] p-3 transition-colors cursor-pointer space-y-1"
            >
              <p className="text-xs font-semibold text-[#172554] dark:text-white">
                {starter.label}
              </p>
              <p className="text-[11px] text-[#475569] dark:text-slate-400 line-clamp-2">
                {starter.prompt}
              </p>
            </button>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-5">
      {messages.map((msg, index) => {
        const isUser = msg.role === 'user';
        const safeFollowUps = filterSafeMentorPrompts(msg.follow_up_prompts);

        if (isUser) {
          return (
            <div key={msg.id} className="flex justify-end gap-2.5">
              <div className="max-w-[85%] sm:max-w-[75%] rounded-2xl rounded-tr-sm bg-[#172554] dark:bg-[#6D5AE6] text-white px-4 py-3 space-y-1">
                <p className="text-sm whitespace-pre-wrap break-words leading-relaxed">
                  {msg.content}
                </p>
                <p className="text-[10px] text-white/70 text-right">
                  {formatMentorTimestamp(msg.created_at)}
                </p>
              </div>
              <div
                aria-hidden="true"
                className="w-8 h-8 rounded-lg bg-slate-200 dark:bg-slate-800 text-[#172554] dark:text-slate-200 flex items-center justify-center shrink-0 mt-0.5"
              >
                <User className="w-4 h-4" />
              </div>
            </div>
          );
        }

        if (msg.status === 'failed') {
          return (
            <div key={msg.id} className="flex justify-start gap-2.5">
              <div
                aria-hidden="true"
                className="w-8 h-8 rounded-lg bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-400 flex items-center justify-center shrink-0 mt-0.5"
              >
                <AlertTriangle className="w-4 h-4" />
              </div>
              <div className="max-w-[88%] sm:max-w-[80%] rounded-2xl rounded-tl-sm border border-rose-200 dark:border-rose-900/60 bg-rose-50/70 dark:bg-rose-950/20 px-4 py-3 space-y-2">
                <p className="text-xs font-semibold text-rose-900 dark:text-rose-200">
                  Reply could not be generated safely
                </p>
                <p className="text-xs text-rose-800 dark:text-rose-300 leading-relaxed">
                  {formatMentorFailureCode(msg.error_code)}
                </p>
                <div className="flex items-center justify-between gap-3 pt-1">
                  <button
                    type="button"
                    disabled={sending}
                    onClick={() => onRetryFailedTurn(index)}
                    className="inline-flex items-center gap-1.5 min-h-[30px] px-2.5 rounded-md bg-rose-700 hover:bg-rose-800 text-white text-[11px] font-semibold cursor-pointer disabled:opacity-50"
                  >
                    <RotateCcw className="w-3 h-3" aria-hidden="true" />
                    Retry question
                  </button>
                  <span className="text-[10px] text-rose-700/80 dark:text-rose-400">
                    {formatMentorTimestamp(msg.created_at)}
                  </span>
                </div>
              </div>
            </div>
          );
        }

        return (
          <div key={msg.id} className="flex justify-start gap-2.5">
            <div
              aria-hidden="true"
              className="w-8 h-8 rounded-lg bg-[#6D5AE6]/15 dark:bg-[#6D5AE6]/25 text-[#6D5AE6] dark:text-[#C4BAFF] flex items-center justify-center shrink-0 mt-0.5"
            >
              <Bot className="w-4 h-4" />
            </div>

            <div className="max-w-[90%] sm:max-w-[82%] rounded-2xl rounded-tl-sm border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 p-4 space-y-4">
              <p className="text-sm text-[#172554] dark:text-slate-100 whitespace-pre-wrap break-words leading-relaxed">
                {msg.content}
              </p>

              {/* Verified Evidence vs Claimed Only vs Missing Evidence */}
              {msg.evidence_facts.length > 0 && (
                <div className="space-y-2 pt-2 border-t border-slate-200/80 dark:border-slate-800">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-[#475569] dark:text-slate-400 flex items-center gap-1.5">
                    <ShieldCheck className="w-3.5 h-3.5 text-[#14B8A6]" aria-hidden="true" />
                    Grounded Evidence Facts
                  </p>
                  <ul className="space-y-1.5">
                    {msg.evidence_facts.map((fact, idx) => {
                      const badge = formatCertaintyBadge(fact.certainty);
                      return (
                        <li
                          key={`${msg.id}-fact-${idx}`}
                          className="rounded-lg bg-white dark:bg-[#0F172A] border border-slate-200/80 dark:border-slate-800 px-3 py-2 text-xs space-y-1"
                        >
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${badge.toneClass}`}
                            >
                              {badge.label}
                            </span>
                            <span className="text-[10px] text-[#64748B] dark:text-slate-400">
                              Source: {fact.source_type.replace(/_/g, ' ')}
                            </span>
                          </div>
                          <p className="text-[#334155] dark:text-slate-200 leading-relaxed">
                            {fact.statement}
                          </p>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}

              {/* Actionable Suggestions with Rationale */}
              {msg.suggestions.length > 0 && (
                <div className="space-y-2 pt-2 border-t border-slate-200/80 dark:border-slate-800">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-[#475569] dark:text-slate-400 flex items-center gap-1.5">
                    <Lightbulb className="w-3.5 h-3.5 text-[#6D5AE6]" aria-hidden="true" />
                    Mentor Suggestions
                  </p>
                  <ul className="space-y-2">
                    {msg.suggestions.map((item, idx) => (
                      <li
                        key={`${msg.id}-sug-${idx}`}
                        className="rounded-lg bg-white dark:bg-[#0F172A] border border-slate-200/80 dark:border-slate-800 px-3 py-2.5 text-xs space-y-1"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-semibold text-[#172554] dark:text-white">
                            {item.title}
                          </span>
                          <span className="text-[10px] font-semibold text-[#6D5AE6] dark:text-[#C4BAFF]">
                            {formatSuggestionCategoryLabel(item.category)}
                          </span>
                        </div>
                        <p className="text-[#334155] dark:text-slate-200 leading-relaxed">
                          {item.recommendation}
                        </p>
                        <p className="text-[11px] text-[#475569] dark:text-slate-400">
                          <strong className="text-[#172554] dark:text-slate-300">
                            Why it matters:
                          </strong>{' '}
                          {item.rationale}
                        </p>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Verified Referenced Roadmap Tasks */}
              {msg.referenced_tasks.length > 0 && (
                <div className="space-y-2 pt-2 border-t border-slate-200/80 dark:border-slate-800">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-[#475569] dark:text-slate-400 flex items-center gap-1.5">
                    <MapIcon className="w-3.5 h-3.5 text-[#6D5AE6]" aria-hidden="true" />
                    Referenced Roadmap Tasks
                  </p>
                  <div className="space-y-1.5">
                    {msg.referenced_tasks.map((task) => (
                      <Link
                        key={task.task_id}
                        to="/roadmap"
                        className="block rounded-lg bg-white dark:bg-[#0F172A] border border-[#6D5AE6]/30 hover:border-[#6D5AE6] px-3 py-2 transition-colors space-y-0.5"
                      >
                        <div className="flex items-center justify-between gap-2 text-xs font-semibold text-[#172554] dark:text-white">
                          <span>
                            Week {task.week_number}: {task.title}
                          </span>
                          <ArrowRight className="w-3.5 h-3.5 text-[#6D5AE6] shrink-0" aria-hidden="true" />
                        </div>
                        <p className="text-[11px] text-[#475569] dark:text-slate-400">
                          {task.reason}
                        </p>
                      </Link>
                    ))}
                  </div>
                </div>
              )}

              {/* Safe Follow-up Prompts */}
              {safeFollowUps.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {safeFollowUps.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      disabled={sending}
                      onClick={() => onSelectPrompt(prompt)}
                      className="text-left rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-[#6D5AE6] px-2.5 py-1.5 text-[11px] font-medium text-[#172554] dark:text-slate-200 transition-colors cursor-pointer disabled:opacity-50"
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-[#64748B] dark:text-slate-500 pt-1">
                <span>AI Mentor suggestion · verify evidence tags above</span>
                <span>{formatMentorTimestamp(msg.created_at)}</span>
              </div>
            </div>
          </div>
        );
      })}

      {sending && (
        <div className="flex justify-start gap-2.5" aria-live="polite">
          <div className="w-8 h-8 rounded-lg bg-[#6D5AE6]/15 text-[#6D5AE6] flex items-center justify-center shrink-0">
            <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
          </div>
          <div className="rounded-2xl rounded-tl-sm border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 px-4 py-3 text-xs text-[#475569] dark:text-slate-300">
            Reviewing your completed evidence and drafting a grounded reply...
          </div>
        </div>
      )}
    </div>
  );
}
