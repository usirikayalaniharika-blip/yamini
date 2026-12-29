import { useEffect, useState } from 'react';
import { CheckCircle2, AlertCircle, Plus, X, Save, FileText, ClipboardCheck } from 'lucide-react';
import {
  CAREER_DOMAINS,
  type CareerEvidenceSnapshot,
  type CareerRoleRecord,
  type StudentCareerPreferences,
  type StudentProfile,
  type UpdateCareerPreferencesRequest,
} from '../../../shared/types.ts';
import { Link } from '../../lib/router.tsx';
import { formatCareerDateTime } from '../../lib/careerPresentation.ts';

interface CareerPreferencesPanelProps {
  profile: StudentProfile | null;
  preferences: StudentCareerPreferences;
  evidence: CareerEvidenceSnapshot;
  roles: CareerRoleRecord[];
  saving: boolean;
  saveError: string | null;
  saveSuccess: string | null;
  onSave: (input: UpdateCareerPreferencesRequest) => Promise<void>;
}

export function CareerPreferencesPanel({
  profile,
  preferences,
  evidence,
  roles,
  saving,
  saveError,
  saveSuccess,
  onSave,
}: CareerPreferencesPanelProps) {
  const [interests, setInterests] = useState<string[]>(preferences.career_interests);
  const [interestInput, setInterestInput] = useState('');
  const [selectedDomains, setSelectedDomains] = useState<string[]>(preferences.preferred_domains);
  const [selectedRoleIds, setSelectedRoleIds] = useState<string[]>(preferences.target_role_ids);
  const [localError, setLocalError] = useState<string | null>(null);

  useEffect(() => {
    setInterests(preferences.career_interests);
    setSelectedDomains(preferences.preferred_domains);
    setSelectedRoleIds(preferences.target_role_ids);
  }, [
    preferences.updated_at,
    preferences.career_interests,
    preferences.preferred_domains,
    preferences.target_role_ids,
  ]);

  const addInterest = () => {
    const trimmed = interestInput.trim().replace(/\s+/g, ' ');
    if (!trimmed) return;
    if (trimmed.length < 2 || trimmed.length > 60) {
      setLocalError('Each career interest must be between 2 and 60 characters.');
      return;
    }
    if (interests.some((item) => item.toLowerCase() === trimmed.toLowerCase())) {
      setInterestInput('');
      return;
    }
    if (interests.length >= 8) {
      setLocalError('You can add up to 8 career interests.');
      return;
    }
    setLocalError(null);
    setInterests((prev) => [...prev, trimmed]);
    setInterestInput('');
  };

  const removeInterest = (target: string) => {
    setInterests((prev) => prev.filter((item) => item !== target));
  };

  const toggleDomain = (domain: string) => {
    setLocalError(null);
    setSelectedDomains((prev) => {
      if (prev.includes(domain)) return prev.filter((d) => d !== domain);
      if (prev.length >= 6) {
        setLocalError('You can select up to 6 preferred domains.');
        return prev;
      }
      return [...prev, domain];
    });
  };

  const toggleRole = (roleId: string) => {
    setLocalError(null);
    setSelectedRoleIds((prev) => {
      if (prev.includes(roleId)) return prev.filter((id) => id !== roleId);
      if (prev.length >= 5) {
        setLocalError('You can select up to 5 target roles.');
        return prev;
      }
      return [...prev, roleId];
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    await onSave({
      career_interests: interests,
      preferred_domains: selectedDomains,
      target_role_ids: selectedRoleIds,
    });
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      {/* Left: Evidence Readiness Summary */}
      <section className="lg:col-span-5 space-y-4">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 space-y-4">
          <div>
            <h2 className="font-display text-base font-semibold text-[#172554] dark:text-white">
              Evidence Connected to Your Profile
            </h2>
            <p className="text-xs text-[#475569] dark:text-slate-400 mt-1">
              Only completed resume analyses and completed internal skill assessments are used. Missing records are never invented.
            </p>
          </div>

          <div className="space-y-3">
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 p-3.5">
              <div className="flex items-start justify-between gap-2">
                <span className="text-xs font-semibold text-[#172554] dark:text-white">
                  Academic Profile
                </span>
                {profile ? (
                  <CheckCircle2 className="w-4 h-4 text-[#14B8A6] shrink-0" aria-hidden="true" />
                ) : (
                  <AlertCircle className="w-4 h-4 text-[#F59E0B] shrink-0" aria-hidden="true" />
                )}
              </div>
              {profile ? (
                <dl className="mt-2 space-y-1 text-xs text-[#334155] dark:text-slate-300">
                  <div className="flex justify-between gap-2">
                    <dt className="text-slate-500 dark:text-slate-400">Branch</dt>
                    <dd className="font-medium text-right">{profile.branch || '—'}</dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-slate-500 dark:text-slate-400">Academic Year</dt>
                    <dd className="font-medium text-right">{profile.academic_year || '—'}</dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-slate-500 dark:text-slate-400">Primary Interest</dt>
                    <dd className="font-medium text-right">{profile.career_interest || 'Not set'}</dd>
                  </div>
                </dl>
              ) : (
                <p className="mt-1.5 text-xs text-[#475569] dark:text-slate-400">
                  Complete your profile on{' '}
                  <Link to="/profile" className="text-[#6D5AE6] font-medium underline">
                    Profile Settings
                  </Link>{' '}
                  before generating recommendations.
                </p>
              )}
            </div>

            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 p-3.5">
              <div className="flex items-start justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#172554] dark:text-white">
                  <FileText className="w-3.5 h-3.5 text-[#6D5AE6]" aria-hidden="true" />
                  Completed Resume Analysis
                </span>
                {evidence.resume_analysis ? (
                  <CheckCircle2 className="w-4 h-4 text-[#14B8A6] shrink-0" aria-hidden="true" />
                ) : (
                  <AlertCircle className="w-4 h-4 text-[#F59E0B] shrink-0" aria-hidden="true" />
                )}
              </div>
              {evidence.resume_analysis ? (
                <div className="mt-2 space-y-1 text-xs text-[#334155] dark:text-slate-300">
                  <p>
                    Target role: <strong className="font-medium">{evidence.resume_analysis.career_role}</strong>
                  </p>
                  <p>
                    {evidence.resume_analysis.demonstrated_skills.length} demonstrated ·{' '}
                    {evidence.resume_analysis.claimed_skills.length} claimed only ·{' '}
                    {evidence.resume_analysis.project_count} projects
                  </p>
                  <p className="text-slate-500 dark:text-slate-400">
                    Completed {formatCareerDateTime(evidence.resume_analysis.completed_at)}
                  </p>
                </div>
              ) : (
                <p className="mt-1.5 text-xs text-[#475569] dark:text-slate-400">
                  No completed resume analysis yet.{' '}
                  <Link to="/resumes" className="text-[#6D5AE6] font-medium underline">
                    Upload &amp; analyze a resume
                  </Link>{' '}
                  to strengthen evidence confidence.
                </p>
              )}
            </div>

            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 p-3.5">
              <div className="flex items-start justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#172554] dark:text-white">
                  <ClipboardCheck className="w-3.5 h-3.5 text-[#14B8A6]" aria-hidden="true" />
                  Completed Skill Assessments
                </span>
                {evidence.completed_assessments.length > 0 ? (
                  <span className="text-xs font-semibold text-[#0F766E] dark:text-[#5EEAD4]">
                    {evidence.completed_assessments.length} completed
                  </span>
                ) : (
                  <AlertCircle className="w-4 h-4 text-[#F59E0B] shrink-0" aria-hidden="true" />
                )}
              </div>
              {evidence.completed_assessments.length > 0 ? (
                <ul className="mt-2 space-y-1.5 text-xs text-[#334155] dark:text-slate-300">
                  {evidence.completed_assessments.map((item) => (
                    <li key={item.assessment_id} className="flex items-center justify-between gap-2">
                      <span className="truncate">{item.skill_name}</span>
                      <span className="font-semibold tabular-nums shrink-0">
                        {item.total_score}/100 ({item.proficiency_band})
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-1.5 text-xs text-[#475569] dark:text-slate-400">
                  No completed diagnostic assessments yet.{' '}
                  <Link to="/assessments" className="text-[#6D5AE6] font-medium underline">
                    Take a Skill Assessment
                  </Link>{' '}
                  for stronger evidence scores.
                </p>
              )}
            </div>
          </div>

          {evidence.missing_evidence.length > 0 && (
            <div className="rounded-lg border border-[#F59E0B]/40 bg-[#F59E0B]/10 p-3 text-xs text-[#92400E] dark:text-[#FCD34D]">
              <p className="font-semibold">Evidence gaps currently noted:</p>
              <ul className="mt-1 list-disc list-inside space-y-0.5">
                {evidence.missing_evidence.map((gap) => (
                  <li key={gap}>{gap}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </section>

      {/* Right: Editable Structured Career Preferences */}
      <section className="lg:col-span-7">
        <form
          onSubmit={handleSubmit}
          className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 sm:p-6 space-y-6"
        >
          <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2">
            <div>
              <h2 className="font-display text-base font-semibold text-[#172554] dark:text-white">
                Career Interests &amp; Preferred Domains
              </h2>
              <p className="text-xs text-[#475569] dark:text-slate-400 mt-1">
                Used strictly for the Interest Alignment score (35% weight). Skill Evidence carries 65%.
              </p>
            </div>
            {preferences.updated_at && (
              <span className="text-[11px] text-slate-500 dark:text-slate-400 shrink-0">
                Saved {formatCareerDateTime(preferences.updated_at)}
              </span>
            )}
          </div>

          {/* Interests list */}
          <div className="space-y-2.5">
            <label
              htmlFor="career-interest-input"
              className="block text-xs font-semibold text-[#172554] dark:text-slate-200"
            >
              Specific Career Interests ({interests.length}/8)
            </label>
            <div className="flex gap-2">
              <input
                id="career-interest-input"
                type="text"
                value={interestInput}
                onChange={(e) => setInterestInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    addInterest();
                  }
                }}
                maxLength={60}
                placeholder="e.g., Backend APIs, Machine Learning, SQL analytics"
                className="flex-1 min-h-[44px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 text-sm text-[#172554] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#6D5AE6]"
              />
              <button
                type="button"
                onClick={addInterest}
                className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-4 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-[#172554] dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
              >
                <Plus className="w-4 h-4" aria-hidden="true" />
                Add
              </button>
            </div>
            {interests.length > 0 && (
              <div className="flex flex-wrap gap-2 pt-1">
                {interests.map((item) => (
                  <span
                    key={item}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs text-[#172554] dark:text-slate-200"
                  >
                    {item}
                    <button
                      type="button"
                      onClick={() => removeInterest(item)}
                      aria-label={`Remove interest ${item}`}
                      className="text-slate-500 hover:text-rose-600 dark:hover:text-rose-400 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* Preferred domains */}
          <div className="space-y-2.5">
            <p className="text-xs font-semibold text-[#172554] dark:text-slate-200">
              Preferred Domains ({selectedDomains.length}/6)
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {CAREER_DOMAINS.map((domain) => {
                const checked = selectedDomains.includes(domain);
                return (
                  <label
                    key={domain}
                    className={`flex items-center gap-2.5 min-h-[44px] px-3.5 py-2 rounded-lg border text-xs font-medium cursor-pointer transition-colors ${
                      checked
                        ? 'border-[#6D5AE6] bg-[#6D5AE6]/10 text-[#172554] dark:text-white'
                        : 'border-slate-200 dark:border-slate-700 text-[#334155] dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/60'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleDomain(domain)}
                      className="w-4 h-4 accent-[#6D5AE6] rounded"
                    />
                    <span>{domain}</span>
                  </label>
                );
              })}
            </div>
          </div>

          {/* Target roles */}
          <div className="space-y-2.5">
            <p className="text-xs font-semibold text-[#172554] dark:text-slate-200">
              Target Roles You Want Prioritized ({selectedRoleIds.length}/5)
            </p>
            {roles.length === 0 ? (
              <p className="text-xs text-[#475569] dark:text-slate-400">
                No career roles are currently loaded from the database catalog.
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {roles.map((role) => {
                  const checked = selectedRoleIds.includes(role.id);
                  return (
                    <label
                      key={role.id}
                      className={`flex items-center gap-2.5 min-h-[44px] px-3.5 py-2 rounded-lg border text-xs font-medium cursor-pointer transition-colors ${
                        checked
                          ? 'border-[#14B8A6] bg-[#14B8A6]/10 text-[#172554] dark:text-white'
                          : 'border-slate-200 dark:border-slate-700 text-[#334155] dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/60'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleRole(role.id)}
                        className="w-4 h-4 accent-[#14B8A6] rounded"
                      />
                      <span className="truncate">{role.title}</span>
                    </label>
                  );
                })}
              </div>
            )}
          </div>

          {(localError || saveError) && (
            <div
              role="alert"
              className="rounded-lg border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 px-3.5 py-2.5 text-xs text-rose-800 dark:text-rose-200"
            >
              {localError || saveError}
            </div>
          )}

          {saveSuccess && (
            <div
              role="status"
              className="rounded-lg border border-[#14B8A6]/40 bg-[#14B8A6]/10 px-3.5 py-2.5 text-xs text-[#0F766E] dark:text-[#5EEAD4]"
            >
              {saveSuccess}
            </div>
          )}

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={saving || !profile}
              className="inline-flex items-center justify-center gap-2 min-h-[44px] px-5 rounded-lg bg-[#6D5AE6] hover:bg-[#5B48D6] disabled:opacity-50 text-white text-sm font-semibold transition-colors cursor-pointer"
            >
              <Save className="w-4 h-4" aria-hidden="true" />
              {saving ? 'Saving Preferences...' : 'Save Career Preferences'}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
