import type {
  CareerAssessmentEvidenceSummary,
  CareerRecommendationItem,
  CareerRecommendationRunDetail,
  ProficiencyBand,
  ResumeAnalysisRecord,
  RoadmapEvidenceSnapshot,
  RoadmapSkillStatusItem,
  SkillAssessmentSummary,
  StudentCareerPreferences,
  StudentProfile,
} from '../../shared/types.ts';
import {
  MAX_ROADMAP_DURATION_WEEKS,
  MIN_ROADMAP_DURATION_WEEKS,
} from '../../shared/types.ts';
import type { CareerRoleCatalogEntry } from '../data/careerRoleCatalog.ts';
import { termMatchesText } from './careerScoring.ts';

export const ROADMAP_PLANNING_VERSION = 'v1.0.0';

export const ROADMAP_DISCLAIMER =
  'Personalized study guidance generated strictly from your completed resume analyses, completed skill assessments, completed career recommendations, and selected role goal. It contains no external resource URLs, accredited certifications, or job placement guarantees.';

export interface PlannedMilestoneSkeleton {
  milestone_number: number;
  week_start: number;
  week_end: number;
  focus_skills: string[];
  linked_assessment_skill_id: string | null;
  phase_goal: string;
  task_slots: PlannedTaskSlot[];
}

export interface PlannedTaskSlot {
  task_key: string;
  week_number: number;
  sequence_order: number;
  task_type: 'study' | 'practice' | 'project' | 'assessment' | 'review';
  estimated_hours: number;
  focus_skill: string;
  linked_assessment_skill_id: string | null;
}

export interface RoadmapPlanSkeleton {
  duration_weeks: number;
  weekly_hours: number;
  milestones: PlannedMilestoneSkeleton[];
  expected_milestones_count: number;
  expected_tasks_count: number;
}

export interface BuildRoadmapEvidenceInputs {
  targetRole: CareerRoleCatalogEntry;
  weeklyHours: number;
  profile: StudentProfile | null;
  preferences: StudentCareerPreferences | null;
  completedResumeAnalyses: ResumeAnalysisRecord[];
  completedAssessments: SkillAssessmentSummary[];
  skillNamesById?: Map<string, string>;
  sourceRecommendationRun?: CareerRecommendationRunDetail | null;
}

function normalizeKey(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function uniqueStrings(items: string[], maxCount = 40): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of items) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(trimmed);
    if (out.length >= maxCount) break;
  }
  return out;
}

function deriveProficiencyBand(score: number): ProficiencyBand {
  if (score >= 80) return 'Strong';
  if (score >= 60) return 'Intermediate';
  if (score >= 40) return 'Developing';
  return 'Beginner';
}

function clampPercent(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, Math.round(value)));
}

function roundHalfHour(hours: number): number {
  return Math.max(0.5, Math.min(20, Math.round(hours * 2) / 2));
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
  return uniqueStrings(techs, 40);
}

function matchesAnySkillTerm(
  skillName: string,
  aliases: string[] | undefined,
  candidates: string[],
): boolean {
  const terms = [skillName, ...(aliases ?? [])];
  for (const candidate of candidates) {
    for (const term of terms) {
      if (termMatchesText(term, candidate)) {
        return true;
      }
    }
  }
  return false;
}

function buildBestCompletedAssessments(
  completedAssessments: SkillAssessmentSummary[],
  skillNamesById?: Map<string, string>,
  expectedStudentId?: string,
): CareerAssessmentEvidenceSummary[] {
  // Strictly completed rows owned by the student with finite in-range score and valid timestamp
  const valid = completedAssessments.filter(
    (a) =>
      (!expectedStudentId || a.student_id === expectedStudentId) &&
      a.status === 'completed' &&
      typeof a.total_score === 'number' &&
      Number.isFinite(a.total_score) &&
      a.total_score >= 0 &&
      a.total_score <= 100 &&
      typeof a.completed_at === 'string' &&
      !Number.isNaN(Date.parse(a.completed_at)),
  );

  const bestBySkill = new Map<string, SkillAssessmentSummary>();
  for (const row of valid) {
    const existing = bestBySkill.get(row.skill_id);
    if (!existing) {
      bestBySkill.set(row.skill_id, row);
      continue;
    }
    const existingScore = existing.total_score ?? -1;
    const currentScore = row.total_score ?? -1;
    if (
      currentScore > existingScore ||
      (currentScore === existingScore &&
        Date.parse(row.completed_at!) > Date.parse(existing.completed_at!))
    ) {
      bestBySkill.set(row.skill_id, row);
    }
  }

  return Array.from(bestBySkill.values())
    .sort((a, b) => a.skill_id.localeCompare(b.skill_id))
    .map((row) => {
      const score = clampPercent(row.total_score ?? 0);
      const summary = row.result_summary;
      return {
        assessment_id: row.id,
        skill_id: row.skill_id,
        skill_name: skillNamesById?.get(row.skill_id) ?? row.skill_id,
        attempt_number: row.attempt_number,
        total_score: score,
        proficiency_band: row.proficiency_band ?? deriveProficiencyBand(score),
        assessment_type: 'internal_diagnostic',
        completed_at: row.completed_at!,
        strengths: Array.isArray(summary?.strengths) ? summary.strengths.slice(0, 4) : [],
        areas_for_improvement: Array.isArray(summary?.areas_for_improvement)
          ? summary.areas_for_improvement.slice(0, 4)
          : [],
      };
    });
}

function resolveLatestResume(
  completedResumeAnalyses: ResumeAnalysisRecord[],
): RoadmapEvidenceSnapshot['resume_analysis'] & { projectTechs: string[] } | null {
  const strictlyCompleted = completedResumeAnalyses
    .filter(
      (item) =>
        item.status === 'completed' &&
        typeof item.completed_at === 'string' &&
        !Number.isNaN(Date.parse(item.completed_at)),
    )
    .sort((a, b) => Date.parse(b.completed_at!) - Date.parse(a.completed_at!));

  const latest = strictlyCompleted[0];
  if (!latest) return null;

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

  return {
    analysis_id: latest.id,
    career_role: latest.career_role,
    quality_score: clampPercent(latest.quality_score ?? 0),
    alignment_score: clampPercent(latest.alignment_score ?? 0),
    completed_at: latest.completed_at!,
    demonstrated_skills: uniqueStrings(demonstrated, 40),
    claimed_skills: uniqueStrings(claimed, 40),
    prompt_injection_flagged: Boolean(extracted.prompt_injection_flagged),
    projectTechs: extractProjectTechs(latest),
  };
}

function computeDurationWeeks(params: {
  weeklyHours: number;
  missingCount: number;
  claimedCount: number;
  notAssessedCount: number;
}): number {
  const estimatedTotalHours =
    Math.max(1, params.missingCount) * 14 +
    params.claimedCount * 6 +
    params.notAssessedCount * 4 +
    12; // capstone + review buffer

  const rawWeeks = Math.ceil(estimatedTotalHours / Math.max(2, params.weeklyHours));
  return Math.max(MIN_ROADMAP_DURATION_WEEKS, Math.min(MAX_ROADMAP_DURATION_WEEKS, rawWeeks));
}

/**
 * Builds a strictly completed-only evidence snapshot for the chosen target role
 * and computes deterministic demonstrated/claimed/missing/not-yet-assessed skill
 * lists plus a bounded roadmap plan skeleton.
 */
export function buildRoadmapEvidenceAndPlan(inputs: BuildRoadmapEvidenceInputs): {
  snapshot: RoadmapEvidenceSnapshot;
  plan: RoadmapPlanSkeleton;
  resumeProjectTechs: string[];
  sourceRecommendationItem: CareerRecommendationItem | null;
} {
  const { targetRole, weeklyHours, profile, preferences, skillNamesById } = inputs;
  const resumeWithProjects = resolveLatestResume(inputs.completedResumeAnalyses);
  const completedAssessments = buildBestCompletedAssessments(
    inputs.completedAssessments,
    skillNamesById,
    profile?.id,
  );
  const assessmentBySkillId = new Map(completedAssessments.map((a) => [a.skill_id, a]));

  const sourceRun =
    inputs.sourceRecommendationRun?.status === 'completed'
      ? inputs.sourceRecommendationRun
      : null;
  const sourceRecItem = sourceRun
    ? sourceRun.recommendations.find((item) => item.role_id === targetRole.id) ?? null
    : null;

  const demonstratedSkills: RoadmapSkillStatusItem[] = [];
  const claimedSkills: RoadmapSkillStatusItem[] = [];
  const missingSkills: RoadmapSkillStatusItem[] = [];
  const notYetAssessedSkills: RoadmapSkillStatusItem[] = [];

  const resumeDemo = resumeWithProjects?.demonstrated_skills ?? [];
  const resumeClaimed = resumeWithProjects?.claimed_skills ?? [];
  const projectTechs = resumeWithProjects?.projectTechs ?? [];

  for (const reqSkill of targetRole.required_skills) {
    const mappedId = reqSkill.mapped_assessment_skill_id ?? null;
    const assessment = mappedId ? assessmentBySkillId.get(mappedId) ?? null : null;
    const inResumeDemo = matchesAnySkillTerm(reqSkill.name, reqSkill.aliases, resumeDemo);
    const inResumeProject = matchesAnySkillTerm(reqSkill.name, reqSkill.aliases, projectTechs);
    const inResumeClaimed = matchesAnySkillTerm(reqSkill.name, reqSkill.aliases, resumeClaimed);

    if (assessment) {
      if (assessment.total_score >= 60) {
        demonstratedSkills.push({
          skill: reqSkill.name,
          importance: reqSkill.importance,
          evidence_status: 'demonstrated',
          source: 'skill_assessment',
          mapped_assessment_skill_id: mappedId,
          detail: `Completed diagnostic (${assessment.proficiency_band}, ${assessment.total_score}/100).`,
        });
      } else {
        // Low completed assessment score -> prioritize as skill gap for learning
        missingSkills.push({
          skill: reqSkill.name,
          importance: reqSkill.importance,
          evidence_status: 'missing',
          source: 'skill_assessment',
          mapped_assessment_skill_id: mappedId,
          detail: `Completed diagnostic shows ${assessment.proficiency_band} readiness (${assessment.total_score}/100); reinforce fundamentals.`,
        });
      }
      continue;
    }

    if (inResumeDemo || inResumeProject) {
      demonstratedSkills.push({
        skill: reqSkill.name,
        importance: reqSkill.importance,
        evidence_status: 'demonstrated',
        source: inResumeDemo ? 'resume_analysis' : 'resume_project',
        mapped_assessment_skill_id: mappedId,
        detail: inResumeDemo
          ? 'Demonstrated in completed resume analysis.'
          : 'Used in a project listed on completed resume analysis.',
      });
      if (mappedId) {
        notYetAssessedSkills.push({
          skill: reqSkill.name,
          importance: reqSkill.importance,
          evidence_status: 'not_yet_assessed',
          source: 'role_requirement',
          mapped_assessment_skill_id: mappedId,
          detail: 'Verify with an internal diagnostic assessment.',
        });
      }
      continue;
    }

    if (inResumeClaimed) {
      claimedSkills.push({
        skill: reqSkill.name,
        importance: reqSkill.importance,
        evidence_status: 'claimed',
        source: 'resume_analysis',
        mapped_assessment_skill_id: mappedId,
        detail: 'Listed on resume without supporting project or assessment evidence yet.',
      });
      continue;
    }

    missingSkills.push({
      skill: reqSkill.name,
      importance: reqSkill.importance,
      evidence_status: 'missing',
      source: 'role_requirement',
      mapped_assessment_skill_id: mappedId,
      detail: 'No completed resume or skill assessment evidence recorded yet.',
    });
  }

  const missingEvidence: string[] = [];
  if (!profile) {
    missingEvidence.push('Complete your student profile (branch, academic year, career goal).');
  }
  if (!resumeWithProjects) {
    missingEvidence.push('No completed resume analysis yet.');
  }
  if (completedAssessments.length === 0) {
    missingEvidence.push('No completed skill assessments yet.');
  }
  if (!sourceRun) {
    missingEvidence.push('No completed career recommendation run linked.');
  }

  const durationWeeks = computeDurationWeeks({
    weeklyHours,
    missingCount: missingSkills.length,
    claimedCount: claimedSkills.length,
    notAssessedCount: notYetAssessedSkills.length,
  });

  // Prioritize core missing skills first, then supporting missing, then claimed, then verification
  const sortedPrioritySkills: RoadmapSkillStatusItem[] = [
    ...missingSkills.filter((s) => s.importance === 'core'),
    ...claimedSkills.filter((s) => s.importance === 'core'),
    ...missingSkills.filter((s) => s.importance === 'supporting'),
    ...claimedSkills.filter((s) => s.importance === 'supporting'),
    ...notYetAssessedSkills,
  ];

  // Fallback to role required skills if student has strong evidence everywhere
  const skillQueue: RoadmapSkillStatusItem[] =
    sortedPrioritySkills.length > 0
      ? sortedPrioritySkills
      : targetRole.required_skills.map((s) => ({
          skill: s.name,
          importance: s.importance,
          evidence_status: 'demonstrated',
          source: 'role_requirement',
          mapped_assessment_skill_id: s.mapped_assessment_skill_id ?? null,
          detail: 'Deepen mastery through applied project integration.',
        }));

  // 3 or 4 milestones bounded by durationWeeks
  const milestoneCount =
    durationWeeks <= 3 ? 2 : durationWeeks <= 7 ? 3 : 4;

  const milestones: PlannedMilestoneSkeleton[] = [];
  let seq = 1;

  const skillsPerMilestone = Math.max(1, Math.ceil(skillQueue.length / milestoneCount));
  const baseWeeksPerMilestone = Math.floor(durationWeeks / milestoneCount);
  let extraWeeks = durationWeeks % milestoneCount;
  let currentWeek = 1;

  for (let i = 0; i < milestoneCount; i += 1) {
    const milestoneNumber = i + 1;
    const span = Math.max(1, baseWeeksPerMilestone + (extraWeeks > 0 ? 1 : 0));
    if (extraWeeks > 0) extraWeeks -= 1;

    const weekStart = currentWeek;
    const weekEnd = Math.min(durationWeeks, weekStart + span - 1);
    currentWeek = weekEnd + 1;

    const sliceStart = (i * skillsPerMilestone) % skillQueue.length;
    let slice = skillQueue.slice(sliceStart, sliceStart + Math.min(3, skillsPerMilestone));
    if (slice.length === 0) {
      slice = [skillQueue[i % skillQueue.length]];
    }

    const focusSkills = uniqueStrings(slice.map((s) => s.skill), 3);
    const linkedSkillId =
      slice.find((s) => s.mapped_assessment_skill_id)?.mapped_assessment_skill_id ?? null;

    const phaseGoal =
      milestoneNumber === 1
        ? `Build core foundations in ${focusSkills.join(', ')}`
        : milestoneNumber === milestoneCount
        ? `Integrate ${focusSkills.join(', ')} into a portfolio-ready artifact and verification review`
        : `Apply ${focusSkills.join(', ')} through guided practice and structured milestones`;

    // Build deterministic task slots (3–4 tasks per milestone, max 16 tasks total to keep AI output crisp)
    const taskSlots: PlannedTaskSlot[] = [];
    const weeksInMilestone = Math.max(1, weekEnd - weekStart + 1);
    const tasksForMilestone = milestoneNumber === milestoneCount ? 4 : Math.min(4, Math.max(3, weeksInMilestone + 1));

    const taskTemplates: Array<PlannedTaskSlot['task_type']> =
      tasksForMilestone === 3
        ? ['study', 'practice', 'project']
        : ['study', 'practice', 'project', linkedSkillId ? 'assessment' : 'review'];

    const totalMilestoneHours = weeklyHours * weeksInMilestone;
    const weights = tasksForMilestone === 3 ? [0.3, 0.3, 0.4] : [0.25, 0.25, 0.35, 0.15];

    for (let t = 0; t < tasksForMilestone; t += 1) {
      const targetSkill = slice[t % slice.length];
      const weekOffset = Math.min(
        weeksInMilestone - 1,
        Math.floor((t / tasksForMilestone) * weeksInMilestone),
      );
      const taskWeek = weekStart + weekOffset;
      const taskType = taskTemplates[t];
      const estHours = roundHalfHour((totalMilestoneHours * weights[t]) / 1);
      const slugSkill = normalizeKey(targetSkill.skill).slice(0, 24) || 'skill';
      const taskKey = `m${milestoneNumber}-w${taskWeek}-${taskType}-${slugSkill}-${seq}`;

      taskSlots.push({
        task_key: taskKey.slice(0, 80).replace(/-+$/g, ''),
        week_number: taskWeek,
        sequence_order: seq,
        task_type: taskType,
        estimated_hours: estHours,
        focus_skill: targetSkill.skill,
        linked_assessment_skill_id:
          taskType === 'assessment' || taskType === 'practice'
            ? targetSkill.mapped_assessment_skill_id
            : null,
      });
      seq += 1;
    }

    milestones.push({
      milestone_number: milestoneNumber,
      week_start: weekStart,
      week_end: weekEnd,
      focus_skills: focusSkills,
      linked_assessment_skill_id: linkedSkillId,
      phase_goal: phaseGoal,
      task_slots: taskSlots,
    });
  }

  const expectedTasksCount = milestones.reduce((sum, m) => sum + m.task_slots.length, 0);

  const snapshot: RoadmapEvidenceSnapshot = {
    target_role_id: targetRole.id,
    target_role_title: targetRole.title,
    target_role_domain: targetRole.domain,
    weekly_hours: weeklyHours,
    duration_weeks: durationWeeks,
    profile_available: Boolean(profile),
    branch: profile?.branch ?? null,
    academic_year: profile?.academic_year ?? null,
    primary_career_interest:
      profile?.career_interest ?? preferences?.career_interests?.[0] ?? null,
    source_recommendation_run_id: sourceRun?.id ?? null,
    source_recommendation_rank: sourceRecItem?.rank_order ?? null,
    resume_analysis: resumeWithProjects
      ? {
          analysis_id: resumeWithProjects.analysis_id,
          career_role: resumeWithProjects.career_role,
          quality_score: resumeWithProjects.quality_score,
          alignment_score: resumeWithProjects.alignment_score,
          completed_at: resumeWithProjects.completed_at,
          demonstrated_skills: resumeWithProjects.demonstrated_skills,
          claimed_skills: resumeWithProjects.claimed_skills,
          prompt_injection_flagged: resumeWithProjects.prompt_injection_flagged,
        }
      : null,
    completed_assessments: completedAssessments,
    demonstrated_skills: demonstratedSkills,
    claimed_skills: claimedSkills,
    missing_skills: missingSkills,
    not_yet_assessed_skills: notYetAssessedSkills,
    role_required_skills: targetRole.required_skills.map((s) => s.name),
    missing_evidence: missingEvidence,
    generated_from_completed_only: true,
  };

  return {
    snapshot,
    plan: {
      duration_weeks: durationWeeks,
      weekly_hours: weeklyHours,
      milestones,
      expected_milestones_count: milestones.length,
      expected_tasks_count: expectedTasksCount,
    },
    resumeProjectTechs: projectTechs,
    sourceRecommendationItem: sourceRecItem,
  };
}
