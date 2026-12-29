import { useCallback, useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  FileText,
  History,
  Loader2,
  Plus,
  RefreshCw,
  ShieldCheck,
  Star,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  RESUME_ALLOWED_MIME_TYPES,
  RESUME_MAX_FILE_BYTES,
  type ResumeDetail,
  type ResumeSummary,
} from '../../shared/types.ts';
import { useAuth } from '../context/AuthContext.tsx';
import { DashboardShell } from '../components/DashboardShell.tsx';
import { TextField } from '../components/FormField.tsx';
import { ResumeAnalysisPanel } from '../components/ResumeAnalysisPanel.tsx';
import {
  createResume,
  deleteResume,
  getResumeDetail,
  listResumes,
  setActiveResume,
  uploadResumeVersion,
} from '../lib/resumesApi.ts';

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

function formatDateTime(iso: string): string {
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

function formatFileLabel(mimeType: string): string {
  if (mimeType === 'application/pdf') return 'PDF';
  return 'DOCX';
}

function validateSelectedFile(file: File | null): string | null {
  if (!file) return null;
  if (file.size === 0) return 'Selected file is empty.';
  if (file.size > RESUME_MAX_FILE_BYTES) return 'File exceeds the 10 MB maximum limit.';
  const lower = file.name.toLowerCase();
  const validExt = lower.endsWith('.pdf') || lower.endsWith('.docx');
  if (!validExt) return 'Only PDF (.pdf) and Word (.docx) files are allowed.';
  if (
    file.type &&
    !RESUME_ALLOWED_MIME_TYPES.includes(file.type as (typeof RESUME_ALLOWED_MIME_TYPES)[number])
  ) {
    return 'Selected file has an unsupported format.';
  }
  return null;
}

export function ResumesPage() {
  const { session, profile } = useAuth();
  const accessToken = session?.access_token ?? null;

  const [resumes, setResumes] = useState<ResumeSummary[]>([]);
  const [loadingList, setLoadingList] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedDetail, setSelectedDetail] = useState<ResumeDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);

  // Create resume form
  const [newTitle, setNewTitle] = useState('');
  const [newFile, setNewFile] = useState<File | null>(null);
  const [makeActive, setMakeActive] = useState(true);
  const [createError, setCreateError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const createFileInputRef = useRef<HTMLInputElement | null>(null);

  // Upload new version form (inside selected resume panel)
  const [versionFile, setVersionFile] = useState<File | null>(null);
  const [uploadingVersion, setUploadingVersion] = useState(false);
  const versionFileInputRef = useRef<HTMLInputElement | null>(null);

  // Action states
  const [activatingId, setActivatingId] = useState<string | null>(null);
  const [confirmDeleteResume, setConfirmDeleteResume] = useState<ResumeSummary | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  // Banners
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const loadList = useCallback(
    async (preserveSelection = true) => {
      if (!accessToken) return;
      setLoadingList(true);
      setErrorMessage(null);
      try {
        const items = await listResumes(accessToken);
        setResumes(items);
        setSelectedId((prev) => {
          if (preserveSelection && prev && items.some((r) => r.id === prev)) {
            return prev;
          }
          const active = items.find((r) => r.is_active);
          return active?.id ?? items[0]?.id ?? null;
        });
      } catch (err) {
        setErrorMessage(err instanceof Error ? err.message : 'Unable to load your resumes.');
      } finally {
        setLoadingList(false);
      }
    },
    [accessToken],
  );

  const loadDetail = useCallback(
    async (resumeId: string | null) => {
      if (!accessToken || !resumeId) {
        setSelectedDetail(null);
        return;
      }
      setLoadingDetail(true);
      try {
        const detail = await getResumeDetail(accessToken, resumeId);
        setSelectedDetail(detail);
      } catch (err) {
        setSelectedDetail(null);
        setErrorMessage(err instanceof Error ? err.message : 'Unable to load resume versions.');
      } finally {
        setLoadingDetail(false);
      }
    },
    [accessToken],
  );

  useEffect(() => {
    void loadList(false);
  }, [loadList]);

  useEffect(() => {
    void loadDetail(selectedId);
  }, [selectedId, loadDetail]);

  const handleCreateFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0] ?? null;
    setCreateError(null);
    const err = validateSelectedFile(file);
    if (err) {
      setNewFile(null);
      setCreateError(err);
      event.target.value = '';
      return;
    }
    setNewFile(file);
  };

  const handleVersionFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0] ?? null;
    setErrorMessage(null);
    setSuccessMessage(null);
    const err = validateSelectedFile(file);
    if (err) {
      setVersionFile(null);
      setErrorMessage(err);
      event.target.value = '';
      return;
    }
    setVersionFile(file);
  };

  const handleCreateSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!accessToken) return;

    setCreateError(null);
    setErrorMessage(null);
    setSuccessMessage(null);

    const trimmedTitle = newTitle.trim();
    if (trimmedTitle.length < 2) {
      setCreateError('Enter a resume title of at least 2 characters.');
      return;
    }
    if (trimmedTitle.length > 120) {
      setCreateError('Resume title cannot exceed 120 characters.');
      return;
    }

    const fileErr = validateSelectedFile(newFile);
    if (fileErr) {
      setCreateError(fileErr);
      return;
    }

    setCreating(true);
    try {
      const created = await createResume(accessToken, {
        title: trimmedTitle,
        set_active: makeActive,
      });

      let uploadWarning: string | null = null;
      if (newFile) {
        try {
          await uploadResumeVersion(accessToken, created.id, newFile);
        } catch (uploadErr) {
          uploadWarning =
            uploadErr instanceof Error
              ? `Resume "${created.title}" was created, but file upload failed: ${uploadErr.message}`
              : `Resume "${created.title}" was created, but file upload failed.`;
        }
      }

      setNewTitle('');
      setNewFile(null);
      if (createFileInputRef.current) createFileInputRef.current.value = '';
      setSelectedId(created.id);
      await loadList(true);
      await loadDetail(created.id);

      if (uploadWarning) {
        setErrorMessage(uploadWarning);
      } else {
        setSuccessMessage(
          newFile
            ? `Uploaded "${created.title}" with version 1.`
            : `Created resume "${created.title}". Upload a PDF or DOCX file to add version 1.`,
        );
      }
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : 'Unable to create resume.');
    } finally {
      setCreating(false);
    }
  };

  const handleUploadVersion = async (event: FormEvent) => {
    event.preventDefault();
    if (!accessToken || !selectedId) return;

    if (!versionFile) {
      setErrorMessage('Select a PDF or DOCX file to upload a new version.');
      return;
    }
    const err = validateSelectedFile(versionFile);
    if (err) {
      setErrorMessage(err);
      return;
    }

    setUploadingVersion(true);
    setErrorMessage(null);
    setSuccessMessage(null);
    try {
      const created = await uploadResumeVersion(accessToken, selectedId, versionFile);
      setVersionFile(null);
      if (versionFileInputRef.current) versionFileInputRef.current.value = '';
      await Promise.all([loadList(true), loadDetail(selectedId)]);
      setSuccessMessage(`Uploaded version ${created.version_number} (${created.original_filename}).`);
    } catch (uploadErr) {
      setErrorMessage(
        uploadErr instanceof Error ? uploadErr.message : 'Unable to upload resume version.',
      );
    } finally {
      setUploadingVersion(false);
    }
  };

  const handleSetActive = async (resume: ResumeSummary) => {
    if (!accessToken || resume.is_active) return;
    setActivatingId(resume.id);
    setErrorMessage(null);
    setSuccessMessage(null);
    try {
      await setActiveResume(accessToken, resume.id);
      await loadList(true);
      if (selectedId === resume.id) {
        await loadDetail(resume.id);
      }
      setSuccessMessage(`"${resume.title}" is now your active resume.`);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to update active resume.');
    } finally {
      setActivatingId(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!accessToken || !confirmDeleteResume) return;
    const target = confirmDeleteResume;
    setDeletingId(target.id);
    setErrorMessage(null);
    setSuccessMessage(null);
    try {
      const result = await deleteResume(accessToken, target.id);
      setConfirmDeleteResume(null);
      const nextSelected = selectedId === target.id ? null : selectedId;
      if (nextSelected === null) {
        setSelectedId(null);
        setSelectedDetail(null);
      }
      await loadList(nextSelected !== null);
      setSuccessMessage(
        `Deleted "${target.title}" and removed ${result.deleted_files} stored file${result.deleted_files === 1 ? '' : 's'}.`,
      );
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to delete resume.');
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <DashboardShell title="Resume Management" breadcrumb="Resumes">
      <div className="space-y-8">
        {/* Header */}
        <section className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-slate-200 dark:border-slate-800">
          <div className="space-y-1.5">
            <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#172554] dark:text-white">
              Your Resume Library
            </h2>
            <p className="text-sm text-[#334155] dark:text-slate-400 max-w-2xl">
              Upload PDF or DOCX resumes into private, versioned storage. Files are verified by signature and structure before saving, and previous versions are always preserved.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loadList(true)}
            disabled={loadingList}
            className="inline-flex items-center justify-center gap-2 min-h-[40px] px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-[#172554] dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer disabled:opacity-60 shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingList ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>Refresh</span>
          </button>
        </section>

        {/* Global Status Banners */}
        {errorMessage && (
          <div
            role="alert"
            className="p-4 rounded-xl border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/30 flex items-start justify-between gap-3"
          >
            <div className="flex items-start gap-2.5 text-sm text-red-900 dark:text-red-200">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600 dark:text-red-400" aria-hidden="true" />
              <p>{errorMessage}</p>
            </div>
            <button
              type="button"
              onClick={() => setErrorMessage(null)}
              aria-label="Dismiss error"
              className="text-red-700 dark:text-red-300 hover:text-red-900 cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {successMessage && (
          <div
            role="status"
            className="p-4 rounded-xl border border-[#14B8A6]/40 bg-[#14B8A6]/10 flex items-start justify-between gap-3"
          >
            <div className="flex items-start gap-2.5 text-sm text-[#172554] dark:text-teal-100">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-[#14B8A6]" aria-hidden="true" />
              <p>{successMessage}</p>
            </div>
            <button
              type="button"
              onClick={() => setSuccessMessage(null)}
              aria-label="Dismiss notice"
              className="text-[#334155] dark:text-slate-300 hover:text-[#172554] cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Inline Delete Confirmation Dialog */}
        {confirmDeleteResume && (
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="delete-resume-title"
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#172554]/60 backdrop-blur-xs"
          >
            <div className="w-full max-w-md p-6 rounded-xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 shadow-xl space-y-5">
              <div className="space-y-2">
                <h3
                  id="delete-resume-title"
                  className="font-display text-lg font-semibold text-[#172554] dark:text-white"
                >
                  Delete resume?
                </h3>
                <p className="text-sm text-[#334155] dark:text-slate-300 leading-relaxed">
                  This permanently removes <span className="font-semibold text-[#172554] dark:text-white">{confirmDeleteResume.title}</span> along with all uploaded file versions ({confirmDeleteResume.version_count}) and any stored files. This action cannot be undone.
                </p>
              </div>
              <div className="flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setConfirmDeleteResume(null)}
                  disabled={Boolean(deletingId)}
                  className="min-h-[40px] px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-[#334155] dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-60"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => void handleConfirmDelete()}
                  disabled={Boolean(deletingId)}
                  className="inline-flex items-center gap-2 min-h-[40px] px-4 py-2 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
                >
                  {deletingId ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                  <span>Delete permanently</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Create / Upload New Resume */}
        <section className="p-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-lg bg-[#6D5AE6]/10 text-[#6D5AE6] dark:bg-[#6D5AE6]/20 dark:text-[#C4BAFF] flex items-center justify-center shrink-0">
                <Plus className="w-4 h-4" aria-hidden="true" />
              </div>
              <div>
                <h3 className="font-display text-base sm:text-lg font-semibold text-[#172554] dark:text-white">
                  Add a New Resume
                </h3>
                <p className="text-xs text-[#334155] dark:text-slate-400">
                  PDF or DOCX up to 10 MB · Stored privately in your account
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1.5 text-xs font-medium text-[#14B8A6]">
              <ShieldCheck className="w-4 h-4" aria-hidden="true" />
              <span>Verified upload security</span>
            </div>
          </div>

          <form onSubmit={handleCreateSubmit} className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-end">
            <div className="lg:col-span-5">
              <TextField
                id="new-resume-title"
                label="Resume title"
                placeholder="e.g., Backend Software Engineer Resume"
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                maxLength={120}
                required
              />
            </div>

            <div className="lg:col-span-4 space-y-1.5">
              <label
                htmlFor="new-resume-file"
                className="block text-sm font-medium text-[#172554] dark:text-slate-200"
              >
                Resume file (optional for now)
              </label>
              <input
                ref={createFileInputRef}
                id="new-resume-file"
                type="file"
                accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                onChange={handleCreateFileChange}
                className="block w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-[#334155] dark:text-slate-300 file:mr-3 file:py-1.5 file:px-3 file:rounded-md file:border-0 file:text-xs file:font-semibold file:bg-[#172554] file:text-white dark:file:bg-[#6D5AE6] hover:file:opacity-90 cursor-pointer"
              />
              {newFile && (
                <p className="text-xs text-[#334155] dark:text-slate-400 truncate">
                  {newFile.name} · {formatBytes(newFile.size)}
                </p>
              )}
            </div>

            <div className="lg:col-span-3 flex flex-col gap-2">
              <label className="inline-flex items-center gap-2 text-xs text-[#334155] dark:text-slate-300 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={makeActive}
                  onChange={(e) => setMakeActive(e.target.checked)}
                  className="w-4 h-4 rounded border-slate-300 accent-[#6D5AE6]"
                />
                <span>Set as active resume</span>
              </label>
              <button
                type="submit"
                disabled={creating}
                className="w-full inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2 rounded-lg bg-[#6D5AE6] hover:bg-[#5B48D6] text-white text-sm font-semibold transition-colors cursor-pointer disabled:opacity-60"
              >
                {creating ? (
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Upload className="w-4 h-4" aria-hidden="true" />
                )}
                <span>{newFile ? 'Create & Upload' : 'Create Resume'}</span>
              </button>
            </div>
          </form>

          {createError && (
            <p role="alert" className="text-xs font-medium text-red-600 dark:text-red-400">
              {createError}
            </p>
          )}
        </section>

        {/* Main Split Grid: Resume List + Version History */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Resume List */}
          <div className="lg:col-span-5 space-y-3">
            <div className="flex items-center justify-between px-1">
              <h3 className="font-display text-base font-semibold text-[#172554] dark:text-white">
                Saved Resumes ({resumes.length})
              </h3>
            </div>

            {loadingList ? (
              <div className="space-y-3">
                {[1, 2].map((i) => (
                  <div
                    key={i}
                    className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] animate-pulse space-y-3"
                  >
                    <div className="h-4 bg-slate-200 dark:bg-slate-800 rounded w-2/3" />
                    <div className="h-3 bg-slate-200 dark:bg-slate-800 rounded w-1/2" />
                  </div>
                ))}
              </div>
            ) : resumes.length === 0 ? (
              <div className="p-8 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] text-center space-y-2">
                <FileText className="w-8 h-8 mx-auto text-slate-400 dark:text-slate-500" aria-hidden="true" />
                <p className="text-sm font-medium text-[#172554] dark:text-white">
                  No resumes uploaded yet
                </p>
                <p className="text-xs text-[#334155] dark:text-slate-400">
                  Add your first resume above to start tracking versions securely.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {resumes.map((resume) => {
                  const isSelected = selectedId === resume.id;
                  return (
                    <div
                      key={resume.id}
                      className={`p-5 rounded-xl border transition-colors bg-white dark:bg-[#0F172A] space-y-4 ${
                        isSelected
                          ? 'border-[#6D5AE6] ring-1 ring-[#6D5AE6]/30'
                          : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedId(resume.id);
                          setVersionFile(null);
                          if (versionFileInputRef.current) versionFileInputRef.current.value = '';
                        }}
                        className="w-full text-left space-y-2 cursor-pointer"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <h4 className="font-display text-sm sm:text-base font-semibold text-[#172554] dark:text-white break-words">
                            {resume.title}
                          </h4>
                          {resume.is_active && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#14B8A6]/15 text-[#0F766E] dark:text-[#2DD4BF] text-[11px] font-semibold shrink-0">
                              <Star className="w-3 h-3" aria-hidden="true" />
                              Active
                            </span>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#334155] dark:text-slate-400">
                          <span className="font-mono tabular-nums">
                            {resume.version_count} version{resume.version_count === 1 ? '' : 's'}
                          </span>
                          <span>Updated {formatDate(resume.updated_at)}</span>
                        </div>
                        {resume.latest_version && (
                          <p className="text-xs text-[#334155] dark:text-slate-400 truncate">
                            Latest: v{resume.latest_version.version_number} · {resume.latest_version.original_filename}
                          </p>
                        )}
                      </button>

                      <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                        {resume.is_active ? (
                          <span className="text-xs font-medium text-[#0F766E] dark:text-[#2DD4BF]">
                            Default for future analysis
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => void handleSetActive(resume)}
                            disabled={activatingId === resume.id}
                            className="inline-flex items-center gap-1.5 min-h-[34px] px-3 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-[#172554] dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-60"
                          >
                            {activatingId === resume.id ? (
                              <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
                            ) : (
                              <Star className="w-3 h-3" aria-hidden="true" />
                            )}
                            <span>Set active</span>
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => setConfirmDeleteResume(resume)}
                          aria-label={`Delete ${resume.title}`}
                          className="inline-flex items-center gap-1.5 min-h-[34px] px-3 rounded-lg text-xs font-semibold text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Delete</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Selected Resume Detail & Version History */}
          <div className="lg:col-span-7 p-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] space-y-6">
            {!selectedId ? (
              <div className="py-12 text-center space-y-2">
                <History className="w-8 h-8 mx-auto text-slate-400 dark:text-slate-500" aria-hidden="true" />
                <p className="text-sm font-medium text-[#172554] dark:text-white">
                  Select a resume to view version history
                </p>
                <p className="text-xs text-[#334155] dark:text-slate-400">
                  Every uploaded PDF or DOCX version is stored separately so you can compare revisions over time.
                </p>
              </div>
            ) : loadingDetail ? (
              <div className="py-10 flex items-center justify-center gap-2 text-sm text-[#334155] dark:text-slate-400">
                <Loader2 className="w-4 h-4 animate-spin text-[#6D5AE6]" aria-hidden="true" />
                <span>Loading version history...</span>
              </div>
            ) : selectedDetail ? (
              <>
                <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-slate-100 dark:border-slate-800">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-display text-lg font-semibold text-[#172554] dark:text-white break-words">
                        {selectedDetail.title}
                      </h3>
                      {selectedDetail.is_active && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#14B8A6]/15 text-[#0F766E] dark:text-[#2DD4BF] text-[11px] font-semibold">
                          Active
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-[#334155] dark:text-slate-400">
                      Created {formatDate(selectedDetail.created_at)} · Last updated {formatDate(selectedDetail.updated_at)}
                    </p>
                  </div>
                  <span className="text-xs font-medium text-[#14B8A6]">
                    Manual Gemini Analysis Ready
                  </span>
                </div>

                {/* Upload New Version */}
                <form
                  onSubmit={handleUploadVersion}
                  className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-[#F8FAFC] dark:bg-slate-900/50 space-y-3"
                >
                  <div className="flex items-center gap-2 text-xs font-semibold text-[#172554] dark:text-white">
                    <Upload className="w-3.5 h-3.5 text-[#6D5AE6]" aria-hidden="true" />
                    <span>Upload new file version</span>
                  </div>
                  <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center">
                    <input
                      ref={versionFileInputRef}
                      type="file"
                      accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                      onChange={handleVersionFileChange}
                      aria-label="Choose PDF or DOCX file for new version"
                      className="flex-1 min-h-[42px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-[#334155] dark:text-slate-300 file:mr-3 file:py-1 file:px-3 file:rounded-md file:border-0 file:text-xs file:font-semibold file:bg-[#172554] file:text-white dark:file:bg-[#6D5AE6] hover:file:opacity-90 cursor-pointer"
                    />
                    <button
                      type="submit"
                      disabled={uploadingVersion || !versionFile}
                      className="inline-flex items-center justify-center gap-2 min-h-[42px] px-4 py-2 rounded-lg bg-[#172554] dark:bg-[#6D5AE6] hover:bg-[#1E3A8A] dark:hover:bg-[#5B48D6] text-white text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50 shrink-0"
                    >
                      {uploadingVersion ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                      ) : (
                        <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                      )}
                      <span>Upload Version</span>
                    </button>
                  </div>
                  <p className="text-[11px] text-[#334155] dark:text-slate-400">
                    Duplicate files are rejected automatically. Existing versions are never overwritten.
                  </p>
                </form>

                {/* Version List */}
                <div className="space-y-3">
                  <h4 className="font-display text-sm font-semibold text-[#172554] dark:text-white">
                    Version History ({selectedDetail.versions.length})
                  </h4>

                  {selectedDetail.versions.length === 0 ? (
                    <div className="p-6 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 text-center text-xs text-[#334155] dark:text-slate-400">
                      No file versions uploaded yet. Upload a PDF or DOCX above to save version 1.
                    </div>
                  ) : (
                    <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                      {selectedDetail.versions.map((ver) => (
                        <div
                          key={ver.id}
                          className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white dark:bg-[#0F172A]"
                        >
                          <div className="flex items-start gap-3 min-w-0">
                            <div className="w-9 h-9 rounded-lg bg-[#172554]/5 dark:bg-slate-800 text-[#172554] dark:text-slate-200 flex items-center justify-center font-mono text-xs font-semibold shrink-0">
                              v{ver.version_number}
                            </div>
                            <div className="min-w-0 space-y-1">
                              <p className="text-sm font-medium text-[#172554] dark:text-white break-all">
                                {ver.original_filename}
                              </p>
                              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#334155] dark:text-slate-400">
                                <span className="font-semibold text-[#6D5AE6] dark:text-[#C4BAFF]">
                                  {formatFileLabel(ver.file_type)}
                                </span>
                                <span className="font-mono tabular-nums">{formatBytes(ver.file_size)}</span>
                                <span className="inline-flex items-center gap-1">
                                  <Clock className="w-3 h-3" aria-hidden="true" />
                                  {formatDateTime(ver.created_at)}
                                </span>
                              </div>
                              <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400 truncate">
                                SHA-256: {ver.file_hash.slice(0, 16)}…
                              </p>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

              </>
            ) : (
              <p className="text-sm text-[#334155] dark:text-slate-400">
                Unable to load the selected resume.
              </p>
            )}
          </div>
        </section>

        {/* Manual Gemini Resume Intelligence Analysis & History */}
        {accessToken && selectedDetail && (
          <ResumeAnalysisPanel
            accessToken={accessToken}
            resume={selectedDetail}
            defaultCareerRole={profile?.career_interest ?? ''}
          />
        )}
      </div>
    </DashboardShell>
  );
}
