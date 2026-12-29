import { useRef, useState } from 'react';
import { AlertCircle, ArrowRight, Loader2, ShieldCheck, X } from 'lucide-react';
import type { AssessmentSkillRecord } from '../../../shared/types.ts';
import {
  DEFAULT_INTERNAL_DIAGNOSTIC_DISCLAIMER,
  DESCRIPTIVE_MAX_CHARS,
  INTERNAL_DIAGNOSTIC_LABEL,
} from '../../lib/assessmentPresentation.ts';
import { useModalFocusTrap } from './useModalFocusTrap.ts';

interface AssessmentInstructionsModalProps {
  skill: AssessmentSkillRecord;
  starting: boolean;
  error: string | null;
  onCancel: () => void;
  onConfirmStart: () => void;
}

const BLUEPRINT_ROWS = [
  { level: 'Easy', mcq: '2 MCQs', descriptive: '—', marks: '20 marks' },
  { level: 'Medium', mcq: '2 MCQs', descriptive: '1 Descriptive', marks: '30 marks' },
  { level: 'Hard', mcq: '2 MCQs', descriptive: '1 Descriptive', marks: '30 marks' },
  { level: 'Advanced', mcq: '1 MCQ', descriptive: '1 Descriptive', marks: '20 marks' },
];

export function AssessmentInstructionsModal({
  skill,
  starting,
  error,
  onCancel,
  onConfirmStart,
}: AssessmentInstructionsModalProps) {
  const [confirmed, setConfirmed] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);

  useModalFocusTrap({
    containerRef: dialogRef,
    onEscape: onCancel,
    disableEscape: starting,
  });

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="assessment-instructions-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#172554]/60 backdrop-blur-xs overflow-y-auto"
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        className="w-full max-w-2xl my-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] shadow-xl overflow-hidden outline-none"
      >
        {/* Header */}
        <div className="px-6 py-5 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-4">
          <div className="space-y-1">
            <p className="text-xs font-medium text-[#6D5AE6] dark:text-[#C4BAFF]">
              {INTERNAL_DIAGNOSTIC_LABEL} · {skill.category}
            </p>
            <h2
              id="assessment-instructions-title"
              className="font-display text-xl sm:text-2xl font-bold tracking-tight text-[#172554] dark:text-white"
            >
              {skill.name}
            </h2>
          </div>
          <button
            type="button"
            onClick={onCancel}
            disabled={starting}
            aria-label="Close instructions"
            className="inline-flex items-center justify-center w-11 h-11 rounded-lg text-[#334155] dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer disabled:opacity-50 shrink-0"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 space-y-6">
          <p className="text-sm text-[#334155] dark:text-slate-300 leading-relaxed">
            {skill.description}
          </p>

          {/* Summary Strip */}
          <div className="grid grid-cols-3 gap-4 py-4 px-4 rounded-xl bg-[#F8FAFC] dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800">
            <div className="space-y-0.5">
              <p className="text-xs text-[#334155] dark:text-slate-400">Questions</p>
              <p className="font-mono text-lg font-semibold text-[#172554] dark:text-white tabular-nums">
                10 total
              </p>
            </div>
            <div className="space-y-0.5">
              <p className="text-xs text-[#334155] dark:text-slate-400">Format</p>
              <p className="font-mono text-lg font-semibold text-[#172554] dark:text-white tabular-nums">
                7 MCQ · 3 Desc
              </p>
            </div>
            <div className="space-y-0.5">
              <p className="text-xs text-[#334155] dark:text-slate-400">Total Marks</p>
              <p className="font-mono text-lg font-semibold text-[#172554] dark:text-white tabular-nums">
                100 marks
              </p>
            </div>
          </div>

          {/* Question Blueprint */}
          <div className="space-y-2.5">
            <h3 className="font-display text-sm font-semibold text-[#172554] dark:text-white">
              Assessment Blueprint (10 marks per question)
            </h3>
            <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-xl">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-[#F8FAFC] dark:bg-slate-900/50 text-xs font-medium text-[#334155] dark:text-slate-400">
                    <th className="py-2.5 px-4">Difficulty</th>
                    <th className="py-2.5 px-4">Multiple Choice</th>
                    <th className="py-2.5 px-4">Descriptive</th>
                    <th className="py-2.5 px-4 text-right">Marks</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs sm:text-sm">
                  {BLUEPRINT_ROWS.map((row) => (
                    <tr key={row.level}>
                      <td className="py-2.5 px-4 font-medium text-[#172554] dark:text-white">
                        {row.level}
                      </td>
                      <td className="py-2.5 px-4 text-[#334155] dark:text-slate-300 tabular-nums">
                        {row.mcq}
                      </td>
                      <td className="py-2.5 px-4 text-[#334155] dark:text-slate-300 tabular-nums">
                        {row.descriptive}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono text-[#172554] dark:text-slate-200 tabular-nums">
                        {row.marks}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Rules */}
          <ul className="space-y-2 text-xs sm:text-sm text-[#334155] dark:text-slate-300 leading-relaxed list-disc pl-5">
            <li>Answer one question at a time and navigate freely before submitting.</li>
            <li>
              Descriptive answers are required and limited to{' '}
              <span className="font-mono tabular-nums font-medium text-[#172554] dark:text-white">
                {DESCRIPTIVE_MAX_CHARS.toLocaleString()}
              </span>{' '}
              characters each.
            </li>
            <li>
              Submitted answers are locked permanently for scoring. Multiple-choice answers are
              evaluated deterministically on the server, and descriptive answers are graded against
              a fixed rubric.
            </li>
            <li>
              If evaluation fails after submission, your answers are preserved so you can retry on
              the same attempt without starting over.
            </li>
          </ul>

          {/* Internal Diagnostic Disclaimer */}
          <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-[#F8FAFC] dark:bg-slate-900/50 flex items-start gap-3">
            <ShieldCheck className="w-4 h-4 text-[#14B8A6] shrink-0 mt-0.5" aria-hidden="true" />
            <p className="text-xs leading-relaxed text-[#334155] dark:text-slate-300">
              <span className="font-semibold text-[#172554] dark:text-white">
                {INTERNAL_DIAGNOSTIC_LABEL}:
              </span>{' '}
              {DEFAULT_INTERNAL_DIAGNOSTIC_DISCLAIMER}
            </p>
          </div>

          {error && (
            <div
              role="alert"
              className="p-3.5 rounded-xl border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/30 flex items-start gap-2.5 text-xs sm:text-sm text-red-900 dark:text-red-200"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600 dark:text-red-400" aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}

          {/* Confirmation Checkbox */}
          <label className="flex items-start gap-3 p-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/40 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={confirmed}
              onChange={(event) => setConfirmed(event.target.checked)}
              disabled={starting}
              className="w-4 h-4 mt-0.5 rounded border-slate-300 accent-[#6D5AE6] shrink-0"
            />
            <span className="text-xs sm:text-sm text-[#172554] dark:text-slate-200 leading-relaxed">
              I understand this is an internal diagnostic assessment of 10 questions (100 marks) and
              that my answers cannot be edited after final submission.
            </span>
          </label>
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-slate-200 dark:border-slate-800 bg-[#F8FAFC] dark:bg-slate-900/40 flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-3">
          <button
            type="button"
            onClick={onCancel}
            disabled={starting}
            className="min-h-[44px] px-5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-semibold text-[#334155] dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirmStart}
            disabled={!confirmed || starting}
            className="inline-flex items-center justify-center gap-2 min-h-[44px] px-6 py-2 rounded-lg bg-[#6D5AE6] hover:bg-[#5B48D6] text-white text-sm font-semibold transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap"
          >
            {starting ? (
              <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
            ) : (
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            )}
            <span>{starting ? 'Preparing Assessment…' : 'Start Assessment'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
