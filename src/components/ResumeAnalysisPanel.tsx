import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Award,
  Briefcase,
  CheckCircle2,
  Clock,
  FolderGit2,
  GraduationCap,
  History,
  Lightbulb,
  Loader2,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Target,
} from 'lucide-react';
import type {
  EvidenceClassification,
  ResumeAnalysisRecord,
  ResumeDetail,
  SkillEvidenceItem,
} from '../../shared/types.ts';
import { analyzeResume, listResumeAnalyses } from '../lib/resumesApi.ts';
import { TextField } from './FormField.tsx';

interface ResumeAnalysisPanelProps {
  accessToken: string;
  resume: ResumeDetail;
  defaultCareerRole: string;
}

const ROLE_SUGGESTIONS = [
  'Software Engineer',
  'Backend Software Engineer',
  'Frontend Developer',
  'Full-Stack Engineer',
  'Data Analyst',
  'Data Scientist',
  'Machine Learning Engineer',
  'Cloud / DevOps Engineer',
  'Cybersecurity Analyst',
  'Product Manager',
];

function formatDateTime(iso: string | null): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function classificationStyle(classification: EvidenceClassification): string {
  if (classification === 'verified') {
    return 'bg-[#14B8A6]/15 text-[#0F766E] dark:text-[#2DD4BF]';
  }
  if (classification === 'demonstrated') {
    return 'bg-[#6D5AE6]/15 text-[#5B48D6] dark:text-[#C4BAFF]';
  }
  return 'bg-slate-100 text-[#334155] dark:bg-slate-800 dark:text-slate-300';
}

function classificationLabel(classification: EvidenceClassification): string {
  if (classification === 'verified') return 'Verified';
  if (classification === 'demonstrated') return 'Demonstrated';
  return 'Claimed';
}

function scoreBarColor(score: number): string {
  if (score >= 75) return 'bg-[#14B8A6]';
  if (score >= 50) return 'bg-[#6D5AE6]';
  return 'bg-[#F59E0B]';
}

function criterionStatusStyle(status: 'strong' | 'partial' | 'missing'): string {
  if (status === 'strong') return 'text-[#0F766E] dark:text-[#2DD4BF]';
  if (status === 'partial') return 'text-[#B45309] dark:text-[#FBBF24]';
  return 'text-red-600 dark:text-red-400';
}

function priorityStyle(priority: 'high' | 'medium' | 'low'): string {
  if (priority === 'high') return 'bg-red-100 text-red-700 dark:bg-red-950/50 dark:text-red-300';
  if (priority === 'medium') return 'bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300';
  return 'bg-slate-100 text-[#334155] dark:bg-slate-800 dark:text-slate-300';
}

function SkillList({ title, items }: { title: string; items: SkillEvidenceItem[] }) {
  if (items.length === 0) return null;
  return (
    <div className="space-y-2.5">
      <h5 className="text-xs font-semibold uppercase tracking-wide text-[#334155] dark:text-slate-400">
        {title} ({items.length})
      </h5>
      <div className="space-y-2">
        {items.map((item, idx) => (
          <div
            key={`${item.skill}-${idx}`}
            className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-[#F8FAFC] dark:bg-slate-900/40 space-y-1"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm font-medium text-[#172554] dark:text-white">{item.skill}</span>
              <span
                className={`px-2 py-0.5 rounded-md text-[11px] font-semibold ${classificationStyle(item.classification)}`}
              >
                {classificationLabel(item.classification)}
              </span>
            </div>
            {item.evidence_snippet && (
              <p className="text-xs italic text-[#334155] dark:text-slate-300">
                “{item.evidence_snippet}”
              </p>
            )}
            <p className="text-xs text-[#334155] dark:text-slate-400">{item.note}</p>
          </div>
        ))}
      </div>
    </div>
  );
}

export function ResumeAnalysisPanel({
  accessToken,
  resume,
  defaultCareerRole,
}: ResumeAnalysisPanelProps) {
  const [careerRole, setCareerRole] = useState(defaultCareerRole);
  const [selectedVersionId, setSelectedVersionId] = useState<string>(resume.versions[0]?.id ?? '');
  const [analyses, setAnalyses] = useState<ResumeAnalysisRecord[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(true);
  const [analyzing, setAnalyzing] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [activeAnalysisId, setActiveAnalysisId] = useState<string | null>(null);

  useEffect(() => {
    setSelectedVersionId(resume.versions[0]?.id ?? '');
  }, [resume.id, resume.versions]);

  useEffect(() => {
    if (!careerRole.trim() && defaultCareerRole) {
      setCareerRole(defaultCareerRole);
    }
  }, [defaultCareerRole, careerRole]);

  const loadHistory = useCallback(async () => {
    setLoadingHistory(true);
    setErrorMessage(null);
    try {
      const items = await listResumeAnalyses(accessToken, resume.id);
      setAnalyses(items);
      setActiveAnalysisId((prev) => {
        if (prev && items.some((a) => a.id === prev)) return prev;
        const firstCompleted = items.find((a) => a.status === 'completed');
        return firstCompleted?.id ?? items[0]?.id ?? null;
      });
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to load analysis history.');
    } finally {
      setLoadingHistory(false);
    }
  }, [accessToken, resume.id]);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  const runAnalysis = async (roleToUse: string, versionToUse: string) => {
    const trimmedRole = roleToUse.trim();
    if (trimmedRole.length < 2) {
      setErrorMessage('Enter a target career role (at least 2 characters) before analyzing.');
      return;
    }
    if (!versionToUse) {
      setErrorMessage('Upload a PDF or DOCX resume version before analyzing.');
      return;
    }

    setAnalyzing(true);
    setErrorMessage(null);
    try {
      const created = await analyzeResume(accessToken, resume.id, {
        career_role: trimmedRole,
        version_id: versionToUse,
      });
      await loadHistory();
      setActiveAnalysisId(created.id);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Resume analysis failed.');
      // Refresh history so the newly logged failed attempt is immediately visible
      await loadHistory().catch(() => undefined);
    } finally {
      setAnalyzing(false);
    }
  };

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    void runAnalysis(careerRole, selectedVersionId);
  };

  const inspected = analyses.find((a) => a.id === activeAnalysisId) ?? null;
  const extracted = inspected?.extracted_data ?? {};

  return (
    <section className="p-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-slate-100 dark:border-slate-800">
        <div className="flex items-start gap-3">
          <div className="w-9 h-9 rounded-lg bg-[#6D5AE6]/10 text-[#6D5AE6] dark:bg-[#6D5AE6]/20 dark:text-[#C4BAFF] flex items-center justify-center shrink-0">
            <Sparkles className="w-4 h-4" aria-hidden="true" />
          </div>
          <div>
            <h3 className="font-display text-lg font-semibold text-[#172554] dark:text-white">
              Resume Intelligence Analysis
            </h3>
            <p className="text-xs text-[#334155] dark:text-slate-400">
              Runs only when you click Analyze Resume. Every run is saved separately against its exact file version.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void loadHistory()}
          disabled={loadingHistory || analyzing}
          className="inline-flex items-center gap-1.5 min-h-[36px] px-3 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-[#172554] dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-60"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loadingHistory ? 'animate-spin' : ''}`} aria-hidden="true" />
          <span>Refresh History</span>
        </button>
      </div>

      {/* Manual Analysis Form */}
      <form
        onSubmit={handleSubmit}
        className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-[#F8FAFC] dark:bg-slate-900/50 grid grid-cols-1 md:grid-cols-12 gap-4 items-end"
      >
        <div className="md:col-span-5">
          <TextField
            id="analysis-career-role"
            label="Target career role (supports custom roles)"
            placeholder="e.g., Backend Engineer, Cloud Architect, BI Analyst"
            list="vidyaguide-role-suggestions"
            value={careerRole}
            onChange={(e) => setCareerRole(e.target.value)}
            maxLength={160}
            required
          />
          <datalist id="vidyaguide-role-suggestions">
            {ROLE_SUGGESTIONS.map((role) => (
              <option key={role} value={role} />
            ))}
          </datalist>
        </div>

        <div className="md:col-span-4 space-y-1.5">
          <label
            htmlFor="analysis-version-select"
            className="block text-sm font-medium text-[#172554] dark:text-slate-200"
          >
            Resume file version
          </label>
          <select
            id="analysis-version-select"
            value={selectedVersionId}
            onChange={(e) => setSelectedVersionId(e.target.value)}
            disabled={resume.versions.length === 0 || analyzing}
            className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm text-[#172554] dark:text-slate-100"
          >
            {resume.versions.length === 0 ? (
              <option value="">No versions uploaded</option>
            ) : (
              resume.versions.map((v) => (
                <option key={v.id} value={v.id}>
                  v{v.version_number} · {v.original_filename}
                </option>
              ))
            )}
          </select>
        </div>

        <div className="md:col-span-3">
          <button
            type="submit"
            disabled={analyzing || resume.versions.length === 0}
            className="w-full inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2 rounded-lg bg-[#6D5AE6] hover:bg-[#5B48D6] text-white text-sm font-semibold transition-colors cursor-pointer disabled:opacity-50"
          >
            {analyzing ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                <span>Analyzing...</span>
              </>
            ) : (
              <>
                <Sparkles className="w-4 h-4" aria-hidden="true" />
                <span>Analyze Resume</span>
              </>
            )}
          </button>
        </div>
      </form>

      {/* Processing notice */}
      {analyzing && (
        <div
          role="status"
          className="p-4 rounded-xl border border-[#6D5AE6]/40 bg-[#6D5AE6]/10 flex items-center gap-3 text-sm text-[#172554] dark:text-slate-100"
        >
          <Loader2 className="w-4 h-4 animate-spin text-[#6D5AE6] shrink-0" aria-hidden="true" />
          <p>
            Extracting document content and running structured evidence evaluation for <span className="font-semibold">{careerRole.trim()}</span>. Previous analyses and uploaded files are preserved.
          </p>
        </div>
      )}

      {/* Error Banner with safe Retry */}
      {errorMessage && (
        <div
          role="alert"
          className="p-4 rounded-xl border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <div className="flex items-start gap-2.5 text-sm text-red-900 dark:text-red-200">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600 dark:text-red-400" aria-hidden="true" />
            <p>{errorMessage}</p>
          </div>
          {resume.versions.length > 0 && !analyzing && (
            <button
              type="button"
              onClick={() => void runAnalysis(careerRole, selectedVersionId)}
              className="inline-flex items-center gap-1.5 min-h-[34px] px-3 rounded-lg border border-red-400 dark:border-red-700 text-xs font-semibold text-red-900 dark:text-red-200 hover:bg-red-100 dark:hover:bg-red-900/40 cursor-pointer shrink-0"
            >
              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Retry</span>
            </button>
          )}
        </div>
      )}

      {/* Inspected Analysis Result */}
      {inspected && inspected.status === 'completed' && (
        <div className="space-y-6 pt-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#334155] dark:text-slate-400">
            <span>
              Viewing <span className="font-semibold text-[#172554] dark:text-white">Analysis #{inspected.analysis_number}</span>
              {inspected.version_number ? ` · File v${inspected.version_number}` : ''}
              {inspected.original_filename ? ` (${inspected.original_filename})` : ''}
            </span>
            <span className="inline-flex items-center gap-1">
              <Clock className="w-3.5 h-3.5" aria-hidden="true" />
              {formatDateTime(inspected.completed_at)}
            </span>
          </div>

          {extracted.prompt_injection_flagged && (
            <div className="p-3 rounded-lg border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/30 flex items-start gap-2 text-xs text-amber-950 dark:text-amber-200">
              <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-[#B45309] dark:text-[#FBBF24]" aria-hidden="true" />
              <p>
                This document contained instruction-like phrasing that was isolated as untrusted resume content during evaluation.
              </p>
            </div>
          )}

          {/* Dual Score Cards */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Quality Score */}
            <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-[#F8FAFC] dark:bg-slate-900/40 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-[#334155] dark:text-slate-400">
                    Resume Quality Score
                  </p>
                  <p className="font-mono text-3xl font-bold text-[#172554] dark:text-white tabular-nums mt-1">
                    {inspected.quality_score ?? '—'}
                    <span className="text-sm font-normal text-[#334155] dark:text-slate-400"> / 100</span>
                  </p>
                </div>
                <CheckCircle2 className="w-5 h-5 text-[#14B8A6]" aria-hidden="true" />
              </div>
              <div className="h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                <div
                  className={`h-full rounded-full ${scoreBarColor(inspected.quality_score ?? 0)}`}
                  style={{ width: `${Math.min(100, Math.max(0, inspected.quality_score ?? 0))}%` }}
                />
              </div>
              {extracted.quality_assessment?.explanation && (
                <p className="text-xs leading-relaxed text-[#334155] dark:text-slate-300">
                  {extracted.quality_assessment.explanation}
                </p>
              )}
              {extracted.quality_assessment?.criteria && (
                <ul className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800 text-xs">
                  {extracted.quality_assessment.criteria.map((c, idx) => (
                    <li key={`${c.criterion}-${idx}`} className="space-y-0.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-[#172554] dark:text-white">{c.criterion}</span>
                        <span className={`font-semibold uppercase text-[10px] ${criterionStatusStyle(c.status)}`}>
                          {c.status}
                        </span>
                      </div>
                      <p className="text-[#334155] dark:text-slate-400">{c.explanation}</p>
                      {c.evidence_snippet && (
                        <p className="italic text-slate-500 dark:text-slate-400">“{c.evidence_snippet}”</p>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {/* Alignment Score */}
            <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-[#F8FAFC] dark:bg-slate-900/40 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-[#334155] dark:text-slate-400">
                    Career Alignment · {inspected.career_role}
                  </p>
                  <p className="font-mono text-3xl font-bold text-[#172554] dark:text-white tabular-nums mt-1">
                    {inspected.alignment_score ?? '—'}
                    <span className="text-sm font-normal text-[#334155] dark:text-slate-400"> / 100</span>
                  </p>
                </div>
                <Target className="w-5 h-5 text-[#6D5AE6]" aria-hidden="true" />
              </div>
              <div className="h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                <div
                  className={`h-full rounded-full ${scoreBarColor(inspected.alignment_score ?? 0)}`}
                  style={{ width: `${Math.min(100, Math.max(0, inspected.alignment_score ?? 0))}%` }}
                />
              </div>
              {extracted.alignment_assessment?.explanation && (
                <p className="text-xs leading-relaxed text-[#334155] dark:text-slate-300">
                  {extracted.alignment_assessment.explanation}
                </p>
              )}
              <p className="text-[11px] font-medium text-[#B45309] dark:text-[#FBBF24]">
                {extracted.alignment_assessment?.disclaimer ??
                  'Career alignment reflects resume evidence against the target role and is not a job selection probability.'}
              </p>
              {extracted.alignment_assessment?.criteria && (
                <ul className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800 text-xs">
                  {extracted.alignment_assessment.criteria.map((c, idx) => (
                    <li key={`${c.criterion}-${idx}`} className="space-y-0.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-[#172554] dark:text-white">{c.criterion}</span>
                        <span className={`font-semibold uppercase text-[10px] ${criterionStatusStyle(c.status)}`}>
                          {c.status}
                        </span>
                      </div>
                      <p className="text-[#334155] dark:text-slate-400">{c.explanation}</p>
                      {c.evidence_snippet && (
                        <p className="italic text-slate-500 dark:text-slate-400">“{c.evidence_snippet}”</p>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>

          {extracted.summary && (
            <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-1.5">
              <h4 className="font-display text-sm font-semibold text-[#172554] dark:text-white">
                Executive Summary
              </h4>
              <p className="text-sm text-[#334155] dark:text-slate-300 leading-relaxed">
                {extracted.summary}
              </p>
            </div>
          )}

          {/* Strengths & Gaps */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2">
              <h4 className="text-sm font-semibold text-[#0F766E] dark:text-[#2DD4BF]">
                Strengths ({extracted.strengths?.length ?? 0})
              </h4>
              <ul className="space-y-1.5 text-xs text-[#334155] dark:text-slate-300 list-disc pl-4">
                {(extracted.strengths ?? []).length === 0 ? (
                  <li className="list-none -ml-4 text-slate-400">None highlighted.</li>
                ) : (
                  extracted.strengths?.map((s, idx) => <li key={idx}>{s}</li>)
                )}
              </ul>
            </div>

            <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2">
              <h4 className="text-sm font-semibold text-[#B45309] dark:text-[#FBBF24]">
                Missing Sections ({extracted.missing_sections?.length ?? 0})
              </h4>
              <ul className="space-y-1.5 text-xs text-[#334155] dark:text-slate-300 list-disc pl-4">
                {(extracted.missing_sections ?? []).length === 0 ? (
                  <li className="list-none -ml-4 text-slate-400">No missing sections flagged.</li>
                ) : (
                  extracted.missing_sections?.map((s, idx) => <li key={idx}>{s}</li>)
                )}
              </ul>
            </div>

            <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2">
              <h4 className="text-sm font-semibold text-red-600 dark:text-red-400">
                Missing Role Skills ({extracted.missing_role_skills?.length ?? 0})
              </h4>
              <ul className="space-y-1.5 text-xs text-[#334155] dark:text-slate-300 list-disc pl-4">
                {(extracted.missing_role_skills ?? []).length === 0 ? (
                  <li className="list-none -ml-4 text-slate-400">No critical skill gaps flagged.</li>
                ) : (
                  extracted.missing_role_skills?.map((s, idx) => <li key={idx}>{s}</li>)
                )}
              </ul>
            </div>
          </div>

          {/* Improvement Suggestions */}
          {inspected.suggestions.length > 0 && (
            <div className="space-y-3">
              <h4 className="font-display text-sm font-semibold text-[#172554] dark:text-white flex items-center gap-2">
                <Lightbulb className="w-4 h-4 text-[#6D5AE6]" aria-hidden="true" />
                <span>Improvement Suggestions ({inspected.suggestions.length})</span>
              </h4>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {inspected.suggestions.map((sug, idx) => (
                  <div
                    key={`${sug.title}-${idx}`}
                    className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-[#F8FAFC] dark:bg-slate-900/40 space-y-1.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-[#172554] dark:text-white">
                        {sug.title}
                      </span>
                      <span className={`px-2 py-0.5 rounded text-[10px] font-semibold uppercase ${priorityStyle(sug.priority)}`}>
                        {sug.priority}
                      </span>
                    </div>
                    <p className="text-xs text-[#334155] dark:text-slate-300 leading-relaxed">
                      {sug.action}
                    </p>
                    {sug.evidence_gap && (
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        Gap: {sug.evidence_gap}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Evidence policy note + Skills */}
          <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <h4 className="font-display text-sm font-semibold text-[#172554] dark:text-white">
                Skills &amp; Evidence Classification
              </h4>
              <p className="text-[11px] text-[#334155] dark:text-slate-400 max-w-md">
                {extracted.evidence_policy_note ??
                  'Skills extracted from a resume are classified as Claimed or Demonstrated only. Verified requires independent trusted assessment.'}
              </p>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <SkillList title="Technical Skills" items={extracted.technical_skills ?? []} />
              <SkillList title="Soft Skills" items={extracted.soft_skills ?? []} />
            </div>
          </div>

          {/* Extracted Sections */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {(extracted.education ?? []).length > 0 && (
              <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2.5">
                <h4 className="text-sm font-semibold text-[#172554] dark:text-white flex items-center gap-2">
                  <GraduationCap className="w-4 h-4 text-[#6D5AE6]" aria-hidden="true" />
                  Education
                </h4>
                <div className="space-y-2 text-xs">
                  {extracted.education?.map((ed, idx) => (
                    <div key={idx} className="pb-2 border-b last:border-0 border-slate-100 dark:border-slate-800">
                      <p className="font-semibold text-[#172554] dark:text-white">{ed.degree}{ed.field_of_study ? ` · ${ed.field_of_study}` : ''}</p>
                      <p className="text-[#334155] dark:text-slate-300">{ed.institution}{ed.timeframe ? ` · ${ed.timeframe}` : ''}</p>
                      {ed.details && <p className="text-slate-500 dark:text-slate-400">{ed.details}</p>}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {(extracted.projects ?? []).length > 0 && (
              <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2.5">
                <h4 className="text-sm font-semibold text-[#172554] dark:text-white flex items-center gap-2">
                  <FolderGit2 className="w-4 h-4 text-[#6D5AE6]" aria-hidden="true" />
                  Projects
                </h4>
                <div className="space-y-2 text-xs">
                  {extracted.projects?.map((p, idx) => (
                    <div key={idx} className="pb-2 border-b last:border-0 border-slate-100 dark:border-slate-800 space-y-0.5">
                      <p className="font-semibold text-[#172554] dark:text-white">{p.title}</p>
                      <p className="text-[#334155] dark:text-slate-300">{p.description}</p>
                      {p.technologies.length > 0 && (
                        <p className="font-mono text-[11px] text-[#6D5AE6] dark:text-[#C4BAFF]">
                          {p.technologies.join(', ')}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {((extracted.experience ?? []).length > 0 || (extracted.internships ?? []).length > 0) && (
              <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2.5">
                <h4 className="text-sm font-semibold text-[#172554] dark:text-white flex items-center gap-2">
                  <Briefcase className="w-4 h-4 text-[#6D5AE6]" aria-hidden="true" />
                  Experience &amp; Internships
                </h4>
                <div className="space-y-2 text-xs">
                  {[...(extracted.experience ?? []), ...(extracted.internships ?? [])].map((ex, idx) => (
                    <div key={idx} className="pb-2 border-b last:border-0 border-slate-100 dark:border-slate-800 space-y-0.5">
                      <p className="font-semibold text-[#172554] dark:text-white">
                        {ex.role} · {ex.organization}
                        <span className="ml-2 text-[10px] font-medium uppercase text-[#0F766E] dark:text-[#2DD4BF]">
                          {ex.kind}
                        </span>
                      </p>
                      {ex.timeframe && <p className="text-slate-500 dark:text-slate-400">{ex.timeframe}</p>}
                      {ex.highlights.length > 0 && (
                        <ul className="list-disc pl-4 text-[#334155] dark:text-slate-300 space-y-0.5">
                          {ex.highlights.map((h, hIdx) => <li key={hIdx}>{h}</li>)}
                        </ul>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {((extracted.certifications ?? []).length > 0 ||
              (extracted.achievements ?? []).length > 0 ||
              (extracted.relevant_activities ?? []).length > 0) && (
              <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-3 text-xs">
                <h4 className="text-sm font-semibold text-[#172554] dark:text-white flex items-center gap-2">
                  <Award className="w-4 h-4 text-[#6D5AE6]" aria-hidden="true" />
                  Certifications, Achievements &amp; Activities
                </h4>
                {(extracted.certifications ?? []).length > 0 && (
                  <div>
                    <p className="font-semibold text-[#334155] dark:text-slate-400 mb-1">Certifications</p>
                    <ul className="list-disc pl-4 text-[#334155] dark:text-slate-300 space-y-0.5">
                      {extracted.certifications?.map((c, idx) => <li key={idx}>{c}</li>)}
                    </ul>
                  </div>
                )}
                {(extracted.achievements ?? []).length > 0 && (
                  <div>
                    <p className="font-semibold text-[#334155] dark:text-slate-400 mb-1">Achievements</p>
                    <ul className="list-disc pl-4 text-[#334155] dark:text-slate-300 space-y-0.5">
                      {extracted.achievements?.map((a, idx) => <li key={idx}>{a}</li>)}
                    </ul>
                  </div>
                )}
                {(extracted.relevant_activities ?? []).length > 0 && (
                  <div>
                    <p className="font-semibold text-[#334155] dark:text-slate-400 mb-1">Relevant Activities</p>
                    <ul className="list-disc pl-4 text-[#334155] dark:text-slate-300 space-y-0.5">
                      {extracted.relevant_activities?.map((act, idx) => <li key={idx}>{act}</li>)}
                    </ul>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Inspected Failed Attempt */}
      {inspected && inspected.status === 'failed' && (
        <div className="p-4 rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 flex items-start gap-2.5 text-xs text-amber-950 dark:text-amber-200">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-[#B45309] dark:text-[#FBBF24]" aria-hidden="true" />
          <div className="space-y-1">
            <p className="font-semibold">
              Analysis #{inspected.analysis_number} failed ({inspected.error_code ?? 'ANALYSIS_FAILED'})
            </p>
            <p>
              Your uploaded file and any previous successful analyses were preserved. Adjust your target role or file if needed and run Analyze Resume again.
            </p>
          </div>
        </div>
      )}

      {/* Preserved Analysis History */}
      <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-3">
        <h4 className="font-display text-sm font-semibold text-[#172554] dark:text-white flex items-center gap-2">
          <History className="w-4 h-4 text-[#6D5AE6]" aria-hidden="true" />
          <span>Analysis History ({analyses.length})</span>
        </h4>

        {loadingHistory ? (
          <p className="text-xs text-[#334155] dark:text-slate-400">Loading analysis history...</p>
        ) : analyses.length === 0 ? (
          <p className="text-xs text-[#334155] dark:text-slate-400">
            No analyses recorded yet for this resume. Enter a target career role and click Analyze Resume above.
          </p>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            {analyses.map((item) => {
              const isSelected = item.id === activeAnalysisId;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveAnalysisId(item.id)}
                  className={`w-full text-left p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-[#6D5AE6]/10 dark:bg-[#6D5AE6]/20'
                      : 'bg-white dark:bg-[#0F172A] hover:bg-slate-50 dark:hover:bg-slate-800/40'
                  }`}
                >
                  <div className="space-y-0.5 min-w-0">
                    <p className="text-xs font-semibold text-[#172554] dark:text-white truncate">
                      #{item.analysis_number} · {item.career_role}
                      {item.version_number ? ` (v${item.version_number})` : ''}
                    </p>
                    <p className="text-[11px] text-[#334155] dark:text-slate-400 truncate">
                      {formatDateTime(item.completed_at ?? item.created_at)}
                      {item.original_filename ? ` · ${item.original_filename}` : ''}
                    </p>
                  </div>

                  <div className="flex items-center gap-3 shrink-0 font-mono text-xs tabular-nums">
                    {item.status === 'completed' ? (
                      <>
                        <span className="text-[#0F766E] dark:text-[#2DD4BF]">
                          Q:{item.quality_score}
                        </span>
                        <span className="text-[#5B48D6] dark:text-[#C4BAFF]">
                          A:{item.alignment_score}
                        </span>
                      </>
                    ) : item.status === 'failed' ? (
                      <span className="text-red-600 dark:text-red-400 font-sans font-semibold text-[11px]">
                        Failed · {item.error_code ?? 'ERROR'}
                      </span>
                    ) : (
                      <span className="text-[#B45309] dark:text-[#FBBF24] font-sans font-semibold text-[11px] capitalize">
                        {item.status}
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
