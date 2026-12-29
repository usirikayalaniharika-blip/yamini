import type {
  CareerAssessmentEvidenceSummary,
  CareerConfidenceLevel,
  CareerResumeEvidenceSummary,
  CompanyDataSource,
  CompanyDataSourceSummary,
  CompanyExperienceLevel,
  CompanyFitBand,
  CompanyFitEvidenceSnapshot,
  CompanyFitExperienceEvidence,
  CompanyFitMissingSkillItem,
  CompanyFitSkillEvidenceItem,
  CompanyRoleSkillRequirement,
  ProficiencyBand,
  ResumeAnalysisRecord,
  SkillAssessmentSummary,
  StudentCareerPreferences,
  StudentProfile,
} from '../../shared/types.ts';
import type { CompanyCatalogEntry, CompanyRoleCatalogEntry } from '../data/companyCatalog.ts';
import { termMatchesText } from './careerScoring.ts';

export const COMPANY_FIT_SCORING_VERSION = 'company-fit-v1.0.0';
export const DEFAULT_MAX_COMPANY_MATCHES = 6;

export const COMPANY_FIT_DISCLAIMER =
  'Deterministic benchmark fit scores compare your completed resume analyses, completed internal skill assessments, and career goals against structured role criteria. Scores are NOT hiring probabilities, job offers, eligibility determinations, or live vacancy recommendations.';

const SKILL_WEIGHT_SHARE = 0.60;
const EXPERIENCE_WEIGHT_SHARE = 0.20;
const GOAL_WEIGHT_SHARE = 0.20;

const RESUME_DEMO_CREDIT = 0.75;
const RESUME_CLAIMED_CREDIT = 0.25;

export interface DeterministicCompanyFitScore {
  role: CompanyRoleCatalogEntry;
  company: CompanyCatalogEntry | undefined;
  rank_order: number;
  fit_score: number;
  skill_evidence_score: number;
  experience_fit_score: number;
  goal_alignment_score: number;
  fit_band: CompanyFitBand;
  confidence_level: CareerConfidenceLevel;
  matching_skills: CompanyFitSkillEvidenceItem[];
  claimed_skills: CompanyFitSkillEvidenceItem[];
  missing_skills: CompanyFitMissingSkillItem[];
  experience_evidence: CompanyFitExperienceEvidence;
  relevant_completed_assessments_count: number;
}

export interface CompanyFitEvidenceInputs {
  studentId: string;
  profile: StudentProfile | null;
  preferences: StudentCareerPreferences;
  completedResumeAnalyses: ResumeAnalysisRecord[];
  completedAssessments: SkillAssessmentSummary[];
  skillNamesById?: Map<string, string>;
  filters: {
    domain: string | null;
    experience_level: CompanyExperienceLevel | null;
    company_id: string | null;
    data_source: CompanyDataSource | null;
  };
}

function normalizeToken(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9+#./\s-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function clampPercent(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, Math.round(value)));
}

function uniqueStrings(items: string[], maxCount = 50): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of items) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const key = normalizeToken(trimmed);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(trimmed);
    if (out.length >= maxCount) break;
  }
  return out;
}

function matchesSkillRequirement(
  req: CompanyRoleSkillRequirement,
  candidateText: string,
): boolean {
  if (termMatchesText(req.name, candidateText)) return true;
  if (req.aliases) {
    for (const alias of req.aliases) {
      if (termMatchesText(alias, candidateText)) return true;
    }
  }
  return false;
}

function deriveProficiencyBand(score: number): ProficiencyBand {
  if (score >= 80) return 'Strong';
  if (score >= 60) return 'Intermediate';
  if (score >= 40) return 'Developing';
  return 'Beginner';
}

function buildResumeSummary(completedResumeAnalyses: ResumeAnalysisRecord[]): {
  summary: CareerResumeEvidenceSummary | null;
  projectTechs: string[];
} {
  const completed = completedResumeAnalyses
    .filter((item) => item.status === 'completed' && typeof item.completed_at === 'string')
    .sort((a, b) => Date.parse(b.completed_at!) - Date.parse(a.completed_at!));

  const latest = completed[0];
  if (!latest) return { summary: null, projectTechs: [] };

  const extracted = latest.extracted_data ?? {};
  const allSkills = [
    ...(Array.isArray(extracted.technical_skills) ? extracted.technical_skills : []),
    ...(Array.isArray(extracted.soft_skills) ? extracted.soft_skills : []),
  ];

  const demonstrated: string[] = [];
  const claimed: string[] = [];

  for (const item of allSkills) {
    if (!item || typeof item.skill !== 'string') continue;
    if (item.classification === 'demonstrated' || item.classification === 'verified') {
      demonstrated.push(item.skill);
    } else if (item.classification === 'claimed') {
      claimed.push(item.skill);
    }
  }

  const projects = Array.isArray(extracted.projects) ? extracted.projects : [];
  const techs: string[] = [];
  for (const project of projects) {
    if (Array.isArray(project.technologies)) {
      for (const tech of project.technologies) {
        if (typeof tech === 'string' && tech.trim()) {
          techs.push(tech.trim());
        }
      }
    }
  }

  return {
    summary: {
      analysis_id: latest.id,
      resume_version_id: latest.resume_version_id,
      career_role: latest.career_role,
      quality_score: clampPercent(latest.quality_score ?? 0),
      alignment_score: clampPercent(latest.alignment_score ?? 0),
      completed_at: latest.completed_at!,
      demonstrated_skills: uniqueStrings(demonstrated, 40),
      claimed_skills: uniqueStrings(claimed, 40),
      project_count: projects.length,
      internship_count: Array.isArray(extracted.internships) ? extracted.internships.length : 0,
      experience_count: Array.isArray(extracted.experience) ? extracted.experience.length : 0,
      prompt_injection_flagged: Boolean(extracted.prompt_injection_flagged),
    },
    projectTechs: uniqueStrings(techs, 40),
  };
}

function buildAssessmentSummaries(
  studentId: string,
  completedAssessments: SkillAssessmentSummary[],
  skillNamesById?: Map<string, string>,
): CareerAssessmentEvidenceSummary[] {
  const bestBySkill = new Map<string, SkillAssessmentSummary>();

  for (const attempt of completedAssessments) {
    // Defense-in-depth: never accept assessments belonging to another student or incomplete runs
    if (
      attempt.student_id !== studentId ||
      attempt.status !== 'completed' ||
      typeof attempt.total_score !== 'number' ||
      typeof attempt.completed_at !== 'string'
    ) {
      continue;
    }

    const existing = bestBySkill.get(attempt.skill_id);
    if (
      !existing ||
      attempt.total_score > (existing.total_score ?? -1) ||
      (attempt.total_score === (existing.total_score ?? -1) &&
        Date.parse(attempt.completed_at) > Date.parse(existing.completed_at ?? ''))
    ) {
      bestBySkill.set(attempt.skill_id, attempt);
    }
  }

  return Array.from(bestBySkill.values())
    .sort((a, b) => a.skill_id.localeCompare(b.skill_id))
    .map((attempt) => {
      const score = clampPercent(attempt.total_score ?? 0);
      return {
        assessment_id: attempt.id,
        skill_id: attempt.skill_id,
        skill_name: skillNamesById?.get(attempt.skill_id) ?? attempt.skill_name ?? attempt.skill_id,
        attempt_number: attempt.attempt_number,
        total_score: score,
        proficiency_band: attempt.proficiency_band ?? deriveProficiencyBand(score),
        assessment_type: 'internal_diagnostic',
        completed_at: attempt.completed_at!,
        strengths: Array.isArray(attempt.result_summary?.strengths)
          ? attempt.result_summary.strengths.slice(0, 4)
          : [],
        areas_for_improvement: Array.isArray(attempt.result_summary?.areas_for_improvement)
          ? attempt.result_summary.areas_for_improvement.slice(0, 4)
          : [],
      };
    });
}

export function buildCompanyFitEvidenceSnapshot(inputs: CompanyFitEvidenceInputs): {
  snapshot: CompanyFitEvidenceSnapshot;
  resumeProjectTechs: string[];
} {
  const { summary: resumeSummary, projectTechs } = buildResumeSummary(
    inputs.completedResumeAnalyses,
  );
  const completedAssessments = buildAssessmentSummaries(
    inputs.studentId,
    inputs.completedAssessments,
    inputs.skillNamesById,
  );

  const missingEvidence: string[] = [];
  if (!inputs.profile) {
    missingEvidence.push('Student profile is incomplete.');
  }
  if (!resumeSummary) {
    missingEvidence.push('No completed resume analysis is available yet.');
  }
  if (completedAssessments.length === 0) {
    missingEvidence.push('No completed internal skill assessments are available yet.');
  }
  if (
    !inputs.profile?.career_interest?.trim() &&
    inputs.preferences.career_interests.length === 0 &&
    inputs.preferences.preferred_domains.length === 0 &&
    inputs.preferences.target_role_ids.length === 0
  ) {
    missingEvidence.push('No career interests, preferred domains, or target roles are saved.');
  }

  return {
    snapshot: {
      profile_available: Boolean(inputs.profile),
      branch: inputs.profile?.branch?.trim() || null,
      academic_year: inputs.profile?.academic_year || null,
      primary_career_interest: inputs.profile?.career_interest?.trim() || null,
      preferences: {
        career_interests: inputs.preferences.career_interests,
        preferred_domains: inputs.preferences.preferred_domains,
        target_role_ids: inputs.preferences.target_role_ids,
      },
      resume_analysis: resumeSummary,
      completed_assessments: completedAssessments,
      missing_evidence: missingEvidence,
      filters_applied: inputs.filters,
      generated_from_completed_only: true,
    },
    resumeProjectTechs: projectTechs,
  };
}

function computeExperienceFitScore(
  role: CompanyRoleCatalogEntry,
  resume: CareerResumeEvidenceSummary | null,
): { score: number; evidence: CompanyFitExperienceEvidence } {
  if (!resume) {
    return {
      score: 0,
      evidence: {
        experience_level_required: role.experience_level,
        min_years_experience: role.min_years_experience,
        resume_available: false,
        project_count: 0,
        internship_count: 0,
        experience_count: 0,
        summary:
          'No completed resume analysis available to verify project, internship, or work experience artifacts.',
      },
    };
  }

  const projects = Math.max(0, resume.project_count);
  const internships = Math.max(0, resume.internship_count);
  const experience = Math.max(0, resume.experience_count);

  let score = 0;
  if (role.experience_level === 'internship') {
    score = Math.min(100, projects * 30 + internships * 35 + experience * 40);
  } else if (role.experience_level === 'entry') {
    score = Math.min(100, projects * 25 + internships * 40 + experience * 45);
  } else if (role.experience_level === 'junior') {
    score = Math.min(100, projects * 18 + internships * 35 + experience * 50);
  } else {
    // associate
    score = Math.min(100, projects * 12 + internships * 25 + experience * 55);
  }

  const parts = [
    `${projects} project${projects === 1 ? '' : 's'}`,
    `${internships} internship${internships === 1 ? '' : 's'}`,
    `${experience} work role${experience === 1 ? '' : 's'}`,
  ];

  const note =
    role.min_years_experience > 0
      ? `Observed resume artifacts: ${parts.join(', ')}. Role benchmark lists ~${role.min_years_experience}+ yrs; duration is not inferred automatically.`
      : `Observed resume artifacts: ${parts.join(', ')}. Benchmarked against ${role.experience_level}-level expectations.`;

  return {
    score: clampPercent(score),
    evidence: {
      experience_level_required: role.experience_level,
      min_years_experience: role.min_years_experience,
      resume_available: true,
      project_count: projects,
      internship_count: internships,
      experience_count: experience,
      summary: note,
    },
  };
}

function computeGoalAlignmentScore(
  role: CompanyRoleCatalogEntry,
  snapshot: CompanyFitEvidenceSnapshot,
): number {
  let score = 0;

  if (role.career_role_id && snapshot.preferences.target_role_ids.includes(role.career_role_id)) {
    score += 50;
  }

  const normDomains = snapshot.preferences.preferred_domains.map(normalizeToken);
  if (normDomains.includes(normalizeToken(role.domain))) {
    score += 25;
  }

  const interestText = [
    snapshot.primary_career_interest ?? '',
    ...snapshot.preferences.career_interests,
  ]
    .filter((t) => t.trim().length > 0)
    .join(' , ');

  if (interestText) {
    if (termMatchesText(role.title.replace(/\(Sample\)/gi, ''), interestText)) {
      score += 25;
    } else {
      let hits = 0;
      for (const kw of role.keywords) {
        if (termMatchesText(kw, interestText)) hits += 1;
      }
      if (hits >= 2) score += 20;
      else if (hits === 1) score += 12;
    }
  }

  return clampPercent(score);
}

export function summarizeDataSources(
  roles: readonly { data_source: CompanyDataSource }[],
): CompanyDataSourceSummary {
  const hasSample = roles.some((r) => r.data_source === 'curated_sample');
  const hasVerified = roles.some((r) => r.data_source === 'verified_external_provider');
  if (hasSample && hasVerified) return 'mixed';
  if (hasVerified) return 'verified_external_only';
  return 'curated_sample_only';
}

/**
 * Computes deterministic, explainable Company Fit scores from strictly completed
 * student records. Gemini NEVER computes or overrides any score or rank.
 *
 * Formula (company-fit-v1.0.0):
 * - Required skill weights: core = 2, supporting = 1
 *   - Completed skill assessment mapped to skill: (bestScore / 100) * weight  (demonstrated)
 *   - Completed resume demonstrated skill or project tech: 0.75 * weight      (demonstrated)
 *   - Completed resume claimed-only skill: 0.25 * weight                      (claimed, kept separate!)
 *   - Missing: 0
 * - skill_evidence_score   = round((earnedWeight / totalWeight) * 100)        [60% share]
 * - experience_fit_score   = artifact-count benchmark vs experience_level     [20% share]
 * - goal_alignment_score   = targetRole(50) + domain(25) + keyword(up to 25)  [20% share]
 * - fit_score              = round(skill*0.60 + experience*0.20 + goal*0.20)
 */
export function scoreCompanyRolesDeterministically(
  roles: readonly CompanyRoleCatalogEntry[],
  companiesById: ReadonlyMap<string, CompanyCatalogEntry>,
  snapshot: CompanyFitEvidenceSnapshot,
  resumeProjectTechs: readonly string[],
  maxMatches = DEFAULT_MAX_COMPANY_MATCHES,
): DeterministicCompanyFitScore[] {
  const activeRoles = roles.filter((r) => r.is_active);
  const assessmentBySkillId = new Map<string, CareerAssessmentEvidenceSummary>();
  for (const a of snapshot.completed_assessments) {
    assessmentBySkillId.set(a.skill_id, a);
  }

  const demoSkills = snapshot.resume_analysis?.demonstrated_skills ?? [];
  const claimedSkills = snapshot.resume_analysis?.claimed_skills ?? [];
  const hasResume = Boolean(snapshot.resume_analysis);

  const scored: Omit<DeterministicCompanyFitScore, 'rank_order'>[] = activeRoles.map((role) => {
    const matchingSkills: CompanyFitSkillEvidenceItem[] = [];
    const claimedList: CompanyFitSkillEvidenceItem[] = [];
    const missingSkills: CompanyFitMissingSkillItem[] = [];

    let totalWeight = 0;
    let earnedWeight = 0;
    let relevantAssessmentsCount = 0;

    for (const req of role.required_skills) {
      const weight = req.importance === 'core' ? 2 : 1;
      totalWeight += weight;

      const assessmentMatch = req.mapped_assessment_skill_id
        ? assessmentBySkillId.get(req.mapped_assessment_skill_id)
        : undefined;

      if (assessmentMatch) {
        relevantAssessmentsCount += 1;
        earnedWeight += (assessmentMatch.total_score / 100) * weight;
        matchingSkills.push({
          skill: req.name,
          importance: req.importance,
          evidence_status: 'demonstrated',
          source: 'skill_assessment',
          evidence_note: `Verified by internal diagnostic: ${assessmentMatch.total_score}/100 (${assessmentMatch.proficiency_band}, Attempt #${assessmentMatch.attempt_number}).`,
          mapped_assessment_skill_id: req.mapped_assessment_skill_id,
        });
        continue;
      }

      const demoHit = demoSkills.find((s) => matchesSkillRequirement(req, s));
      if (demoHit) {
        earnedWeight += RESUME_DEMO_CREDIT * weight;
        matchingSkills.push({
          skill: req.name,
          importance: req.importance,
          evidence_status: 'demonstrated',
          source: 'resume_analysis',
          evidence_note: `Demonstrated in completed resume analysis as "${demoHit}" (not yet assessment-verified).`,
          mapped_assessment_skill_id: req.mapped_assessment_skill_id,
        });
        continue;
      }

      const projectHit = resumeProjectTechs.find((t) => matchesSkillRequirement(req, t));
      if (projectHit) {
        earnedWeight += RESUME_DEMO_CREDIT * weight;
        matchingSkills.push({
          skill: req.name,
          importance: req.importance,
          evidence_status: 'demonstrated',
          source: 'resume_project',
          evidence_note: `Used in resume project technologies ("${projectHit}"); not yet assessment-verified.`,
          mapped_assessment_skill_id: req.mapped_assessment_skill_id,
        });
        continue;
      }

      const claimedHit = claimedSkills.find((s) => matchesSkillRequirement(req, s));
      if (claimedHit) {
        earnedWeight += RESUME_CLAIMED_CREDIT * weight;
        claimedList.push({
          skill: req.name,
          importance: req.importance,
          evidence_status: 'claimed',
          source: 'resume_analysis',
          evidence_note: `Listed as claimed on resume ("${claimedHit}") without project evidence or completed assessment.`,
          mapped_assessment_skill_id: req.mapped_assessment_skill_id,
        });
        continue;
      }

      missingSkills.push({
        skill: req.name,
        importance: req.importance,
        assessment_available: Boolean(req.mapped_assessment_skill_id),
        mapped_assessment_skill_id: req.mapped_assessment_skill_id,
      });
    }

    const skillScore = totalWeight > 0 ? clampPercent((earnedWeight / totalWeight) * 100) : 0;
    const { score: experienceScore, evidence: experienceEvidence } = computeExperienceFitScore(
      role,
      snapshot.resume_analysis,
    );
    const goalScore = computeGoalAlignmentScore(role, snapshot);
    const fitScore = clampPercent(
      skillScore * SKILL_WEIGHT_SHARE +
        experienceScore * EXPERIENCE_WEIGHT_SHARE +
        goalScore * GOAL_WEIGHT_SHARE,
    );

    let confidenceLevel: CareerConfidenceLevel = 'low';
    if (hasResume && relevantAssessmentsCount >= 2) {
      confidenceLevel = 'high';
    } else if (hasResume || relevantAssessmentsCount >= 1) {
      confidenceLevel = 'medium';
    }

    let fitBand: CompanyFitBand = 'Limited Evidence';
    if (confidenceLevel !== 'low') {
      if (fitScore >= 75) fitBand = 'Strong Fit';
      else if (fitScore >= 50) fitBand = 'Moderate Fit';
      else fitBand = 'Developing Fit';
    }

    return {
      role,
      company: companiesById.get(role.company_id),
      fit_score: fitScore,
      skill_evidence_score: skillScore,
      experience_fit_score: experienceScore,
      goal_alignment_score: goalScore,
      fit_band: fitBand,
      confidence_level: confidenceLevel,
      matching_skills: matchingSkills,
      claimed_skills: claimedList,
      missing_skills: missingSkills,
      experience_evidence: experienceEvidence,
      relevant_completed_assessments_count: relevantAssessmentsCount,
    };
  });

  scored.sort((a, b) => {
    if (b.fit_score !== a.fit_score) return b.fit_score - a.fit_score;
    if (b.skill_evidence_score !== a.skill_evidence_score) {
      return b.skill_evidence_score - a.skill_evidence_score;
    }
    if (b.goal_alignment_score !== a.goal_alignment_score) {
      return b.goal_alignment_score - a.goal_alignment_score;
    }
    return a.role.display_order - b.role.display_order;
  });

  const limit = Math.max(1, Math.min(20, Math.min(maxMatches, scored.length)));
  return scored.slice(0, limit).map((item, idx) => ({
    ...item,
    rank_order: idx + 1,
  }));
}
