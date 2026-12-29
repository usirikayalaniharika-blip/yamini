import type {
  CareerAssessmentEvidenceSummary,
  CareerConfidenceLevel,
  CareerEvidenceSnapshot,
  CareerMatchedSkillItem,
  CareerMissingSkillItem,
  CareerNotAssessedSkillItem,
  CareerResumeEvidenceSummary,
  CareerRoleRequiredSkill,
  ProficiencyBand,
  ResumeAnalysisRecord,
  SkillAssessmentSummary,
  StudentCareerPreferences,
  StudentProfile,
} from '../../shared/types.ts';
import type { CareerRoleCatalogEntry } from '../data/careerRoleCatalog.ts';

export const SCORING_VERSION = 'v1.0.0';
export const DEFAULT_MAX_RECOMMENDATIONS = 5;

export const CAREER_DISCLAIMER =
  'Internal diagnostic alignment guidance based strictly on your completed resume analyses, completed skill assessments, and stated preferences. Scores are NOT job-selection probabilities, hiring predictions, or employment guarantees.';

export interface DeterministicRoleScore {
  role: CareerRoleCatalogEntry;
  rank_order: number;
  suitability_score: number;
  evidence_score: number;
  interest_alignment_score: number;
  confidence_level: CareerConfidenceLevel;
  matching_skills: CareerMatchedSkillItem[];
  missing_skills: CareerMissingSkillItem[];
  not_yet_assessed_skills: CareerNotAssessedSkillItem[];
  relevant_completed_assessments_count: number;
  roadmap_entry_key: string;
}

export interface CareerEvidenceInputs {
  profile: StudentProfile | null;
  preferences: StudentCareerPreferences;
  completedResumeAnalyses: ResumeAnalysisRecord[];
  completedAssessments: SkillAssessmentSummary[];
  skillNamesById?: Map<string, string>;
}

const RESUME_DEMONSTRATED_WEIGHT = 0.75;
const RESUME_CLAIMED_WEIGHT = 0.30;
const EVIDENCE_SHARE = 0.65;
const INTEREST_SHARE = 0.35;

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

function uniqueStrings(items: string[], maxCount = 60): string[] {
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

/**
 * Matches a normalized skill/keyword term strictly on token boundaries so
 * ambiguous or short terms (e.g., "java", "rest", "node", "ml", "ai") do not
 * falsely match substrings inside unrelated terms ("javascript", "interesting",
 * "inode", "html").
 */
export function termMatchesText(term: string, candidate: string): boolean {
  const normTerm = normalizeToken(term);
  const normCandidate = normalizeToken(candidate);
  if (!normTerm || !normCandidate) return false;
  if (normTerm === normCandidate) return true;

  const escaped = normTerm.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const regex = new RegExp(`(?:^|[^a-z0-9])${escaped}(?:$|[^a-z0-9])`, 'i');
  return regex.test(normCandidate);
}

function matchesRequiredSkill(skill: CareerRoleRequiredSkill, candidateText: string): boolean {
  if (termMatchesText(skill.name, candidateText)) return true;
  if (skill.aliases) {
    for (const alias of skill.aliases) {
      if (termMatchesText(alias, candidateText)) return true;
    }
  }
  return false;
}

function extractProjectTechs(analysis: ResumeAnalysisRecord): string[] {
  const projects = analysis.extracted_data?.projects ?? [];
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
  return techs;
}

function deriveProficiencyBand(score: number): ProficiencyBand {
  if (score >= 80) return 'Strong';
  if (score >= 60) return 'Intermediate';
  if (score >= 40) return 'Developing';
  return 'Beginner';
}

function buildResumeEvidenceSummary(
  completedResumeAnalyses: ResumeAnalysisRecord[],
): {
  summary: CareerResumeEvidenceSummary | null;
  projectTechs: string[];
} {
  const strictlyCompleted = completedResumeAnalyses
    .filter((item) => item.status === 'completed' && typeof item.completed_at === 'string')
    .sort((a, b) => Date.parse(b.completed_at!) - Date.parse(a.completed_at!));

  const latest = strictlyCompleted[0];
  if (!latest) {
    return { summary: null, projectTechs: [] };
  }

  const extracted = latest.extracted_data ?? {};
  const allSkills = [
    ...(Array.isArray(extracted.technical_skills) ? extracted.technical_skills : []),
    ...(Array.isArray(extracted.soft_skills) ? extracted.soft_skills : []),
  ];

  const demonstrated: string[] = [];
  const claimed: string[] = [];

  for (const item of allSkills) {
    if (!item || typeof item.skill !== 'string') continue;
    // Both 'verified' and 'demonstrated' from completed resume analysis count as resume-demonstrated
    // (still distinct from skill-assessment-verified evidence during matching).
    if (item.classification === 'demonstrated' || item.classification === 'verified') {
      demonstrated.push(item.skill);
    } else if (item.classification === 'claimed') {
      claimed.push(item.skill);
    }
  }

  const projectTechs = uniqueStrings(extractProjectTechs(latest), 40);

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
      project_count: Array.isArray(extracted.projects) ? extracted.projects.length : 0,
      internship_count: Array.isArray(extracted.internships) ? extracted.internships.length : 0,
      experience_count: Array.isArray(extracted.experience) ? extracted.experience.length : 0,
      prompt_injection_flagged: Boolean(extracted.prompt_injection_flagged),
    },
    projectTechs,
  };
}

function buildAssessmentEvidenceSummaries(
  completedAssessments: SkillAssessmentSummary[],
  skillNamesById?: Map<string, string>,
): CareerAssessmentEvidenceSummary[] {
  const bestBySkill = new Map<string, SkillAssessmentSummary>();

  for (const attempt of completedAssessments) {
    if (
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

/**
 * Builds an immutable, strictly completed-only evidence snapshot for a student.
 * Never fabricates missing academic, resume, or skill assessment records.
 */
export function buildCareerEvidenceSnapshot(inputs: CareerEvidenceInputs): {
  snapshot: CareerEvidenceSnapshot;
  resumeProjectTechs: string[];
} {
  const { summary: resumeSummary, projectTechs } = buildResumeEvidenceSummary(
    inputs.completedResumeAnalyses,
  );
  const completedAssessments = buildAssessmentEvidenceSummaries(
    inputs.completedAssessments,
    inputs.skillNamesById,
  );

  const missingEvidence: string[] = [];
  if (!inputs.profile) {
    missingEvidence.push('Student academic profile is incomplete.');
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
    missingEvidence.push('No career interests, preferred domains, or target roles are set.');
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
      generated_from_completed_only: true,
    },
    resumeProjectTechs: projectTechs,
  };
}

function computeInterestAlignmentScore(
  role: CareerRoleCatalogEntry,
  snapshot: CareerEvidenceSnapshot,
): number {
  let score = 0;

  // 1. Explicit target role match (+50)
  if (snapshot.preferences.target_role_ids.includes(role.id)) {
    score += 50;
  }

  // 2. Preferred domain match (+25)
  const normalizedDomains = snapshot.preferences.preferred_domains.map(normalizeToken);
  if (normalizedDomains.includes(normalizeToken(role.domain))) {
    score += 25;
  }

  // 3. Free-text career interest & role keyword alignment (up to +25)
  const interestTexts = [
    snapshot.primary_career_interest ?? '',
    ...snapshot.preferences.career_interests,
  ].filter((text) => text.trim().length > 0);

  if (interestTexts.length > 0) {
    const combinedInterest = interestTexts.join(' , ');
    const exactTitleHit = termMatchesText(role.title, combinedInterest);
    if (exactTitleHit) {
      score += 25;
    } else {
      let keywordHits = 0;
      for (const keyword of role.keywords) {
        if (termMatchesText(keyword, combinedInterest)) {
          keywordHits += 1;
        }
      }
      if (keywordHits >= 2) {
        score += 20;
      } else if (keywordHits === 1) {
        score += 12;
      }
    }
  }

  return clampPercent(score);
}

/**
 * Computes documented, deterministic role suitability scores using strictly
 * completed evidence. Gemini never supplies or alters these numbers.
 *
 * Formula (v1.0.0):
 * - Skill importance weights: core = 2, supporting = 1
 * - Evidence credit per required skill:
 *   - Completed skill assessment mapped to skill: (bestTotalScore / 100) * weight  (status: demonstrated)
 *   - Completed resume demonstrated skill or project technology: 0.75 * weight     (status: demonstrated)
 *   - Completed resume claimed skill: 0.30 * weight                                (status: claimed)
 *   - No evidence: 0                                                               (missing + not_yet_assessed when assessable/unverified)
 * - evidence_score = round((earnedWeight / totalWeight) * 100)
 * - interest_alignment_score = targetRole(50) + domain(25) + title/keyword(up to 25), clamped 0..100
 * - suitability_score = round(evidence_score * 0.65 + interest_alignment_score * 0.35)
 * - confidence_level:
 *   - high: completed resume analysis AND >= 2 role-relevant completed skill assessments
 *   - medium: completed resume analysis OR >= 1 role-relevant completed skill assessment
 *   - low: otherwise
 */
export function scoreRolesDeterministically(
  roles: readonly CareerRoleCatalogEntry[],
  snapshot: CareerEvidenceSnapshot,
  resumeProjectTechs: readonly string[],
  maxRecommendations = DEFAULT_MAX_RECOMMENDATIONS,
): DeterministicRoleScore[] {
  const activeRoles = roles.filter((role) => role.is_active);
  const assessmentBySkillId = new Map<string, CareerAssessmentEvidenceSummary>();
  for (const assessment of snapshot.completed_assessments) {
    assessmentBySkillId.set(assessment.skill_id, assessment);
  }

  const resumeDemoSkills = snapshot.resume_analysis?.demonstrated_skills ?? [];
  const resumeClaimedSkills = snapshot.resume_analysis?.claimed_skills ?? [];
  const hasCompletedResume = Boolean(snapshot.resume_analysis);

  const scored: Omit<DeterministicRoleScore, 'rank_order'>[] = activeRoles.map((role) => {
    const matchingSkills: CareerMatchedSkillItem[] = [];
    const missingSkills: CareerMissingSkillItem[] = [];
    const notYetAssessedSkills: CareerNotAssessedSkillItem[] = [];

    let totalWeight = 0;
    let earnedWeight = 0;
    let relevantAssessmentsCount = 0;

    for (const reqSkill of role.required_skills) {
      const weight = reqSkill.importance === 'core' ? 2 : 1;
      totalWeight += weight;

      const assessmentMatch = reqSkill.mapped_assessment_skill_id
        ? assessmentBySkillId.get(reqSkill.mapped_assessment_skill_id)
        : undefined;

      if (assessmentMatch) {
        relevantAssessmentsCount += 1;
        earnedWeight += (assessmentMatch.total_score / 100) * weight;
        matchingSkills.push({
          skill: reqSkill.name,
          evidence_status: 'demonstrated',
          source: 'skill_assessment',
          evidence_note: `Internal diagnostic score: ${assessmentMatch.total_score}/100 (${assessmentMatch.proficiency_band}, Attempt #${assessmentMatch.attempt_number}).`,
        });
        continue;
      }

      const demoSkillHit = resumeDemoSkills.find((s) => matchesRequiredSkill(reqSkill, s));
      if (demoSkillHit) {
        earnedWeight += RESUME_DEMONSTRATED_WEIGHT * weight;
        matchingSkills.push({
          skill: reqSkill.name,
          evidence_status: 'demonstrated',
          source: 'resume_analysis',
          evidence_note: `Demonstrated in completed resume analysis as "${demoSkillHit}" (not yet verified by an internal diagnostic assessment).`,
        });
        if (reqSkill.mapped_assessment_skill_id) {
          notYetAssessedSkills.push({
            skill: reqSkill.name,
            reason: 'Shown in resume analysis, but no completed internal skill assessment exists yet.',
            mapped_assessment_skill_id: reqSkill.mapped_assessment_skill_id,
          });
        }
        continue;
      }

      const projectTechHit = resumeProjectTechs.find((t) => matchesRequiredSkill(reqSkill, t));
      if (projectTechHit) {
        earnedWeight += RESUME_DEMONSTRATED_WEIGHT * weight;
        matchingSkills.push({
          skill: reqSkill.name,
          evidence_status: 'demonstrated',
          source: 'resume_project',
          evidence_note: `Listed under project technologies in completed resume analysis ("${projectTechHit}"); not yet assessment-verified.`,
        });
        if (reqSkill.mapped_assessment_skill_id) {
          notYetAssessedSkills.push({
            skill: reqSkill.name,
            reason: 'Used in a resume project, but no completed internal skill assessment exists yet.',
            mapped_assessment_skill_id: reqSkill.mapped_assessment_skill_id,
          });
        }
        continue;
      }

      const claimedSkillHit = resumeClaimedSkills.find((s) => matchesRequiredSkill(reqSkill, s));
      if (claimedSkillHit) {
        earnedWeight += RESUME_CLAIMED_WEIGHT * weight;
        matchingSkills.push({
          skill: reqSkill.name,
          evidence_status: 'claimed',
          source: 'resume_analysis',
          evidence_note: `Claimed in resume ("${claimedSkillHit}") without supporting project evidence or completed skill assessment.`,
        });
        notYetAssessedSkills.push({
          skill: reqSkill.name,
          reason: reqSkill.mapped_assessment_skill_id
            ? 'Claimed on resume only; complete the linked diagnostic assessment to verify.'
            : 'Claimed on resume only; no internal diagnostic assessment exists for this skill yet.',
          mapped_assessment_skill_id: reqSkill.mapped_assessment_skill_id,
        });
        continue;
      }

      // No completed evidence found at all
      missingSkills.push({
        skill: reqSkill.name,
        importance: reqSkill.importance,
        assessment_available: Boolean(reqSkill.mapped_assessment_skill_id),
        mapped_assessment_skill_id: reqSkill.mapped_assessment_skill_id,
      });

      if (reqSkill.mapped_assessment_skill_id) {
        notYetAssessedSkills.push({
          skill: reqSkill.name,
          reason: 'No resume evidence found and no completed internal diagnostic assessment yet.',
          mapped_assessment_skill_id: reqSkill.mapped_assessment_skill_id,
        });
      }
    }

    const evidenceScore =
      totalWeight > 0 ? clampPercent((earnedWeight / totalWeight) * 100) : 0;
    const interestAlignmentScore = computeInterestAlignmentScore(role, snapshot);
    const suitabilityScore = clampPercent(
      evidenceScore * EVIDENCE_SHARE + interestAlignmentScore * INTEREST_SHARE,
    );

    let confidenceLevel: CareerConfidenceLevel = 'low';
    if (hasCompletedResume && relevantAssessmentsCount >= 2) {
      confidenceLevel = 'high';
    } else if (hasCompletedResume || relevantAssessmentsCount >= 1) {
      confidenceLevel = 'medium';
    }

    return {
      role,
      suitability_score: suitabilityScore,
      evidence_score: evidenceScore,
      interest_alignment_score: interestAlignmentScore,
      confidence_level: confidenceLevel,
      matching_skills: matchingSkills,
      missing_skills: missingSkills,
      not_yet_assessed_skills: notYetAssessedSkills,
      relevant_completed_assessments_count: relevantAssessmentsCount,
      roadmap_entry_key: role.roadmap_slug,
    };
  });

  scored.sort((a, b) => {
    if (b.suitability_score !== a.suitability_score) return b.suitability_score - a.suitability_score;
    if (b.evidence_score !== a.evidence_score) return b.evidence_score - a.evidence_score;
    if (b.interest_alignment_score !== a.interest_alignment_score) {
      return b.interest_alignment_score - a.interest_alignment_score;
    }
    return a.role.display_order - b.role.display_order;
  });

  const boundedLimit = Math.max(1, Math.min(10, Math.min(maxRecommendations, scored.length)));
  return scored.slice(0, boundedLimit).map((item, idx) => ({
    ...item,
    rank_order: idx + 1,
  }));
}
