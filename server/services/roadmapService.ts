import type { ServerEnvConfig } from '../config/env.ts';
import { HttpError } from '../middleware/errorHandler.ts';
import {
  stripRoleToPublicRecord,
  type CareerRoleCatalogEntry,
} from '../data/careerRoleCatalog.ts';
import { GeminiService, GeminiServiceError } from './geminiService.ts';
import {
  createScopedSupabaseClient,
  getSupabaseAdminClient,
} from './supabaseService.ts';
import {
  buildRoadmapEvidenceAndPlan,
  ROADMAP_DISCLAIMER,
  ROADMAP_PLANNING_VERSION,
} from '../utils/roadmapPlanner.ts';
import {
  buildRoadmapPromptParts,
  GEMINI_ROADMAP_JSON_SCHEMA,
  isAllowedAssessmentSkillId,
  parseAndValidateRoadmapGeminiOutput,
} from '../utils/roadmapSchema.ts';
import {
  WEEKLY_HOURS_OPTIONS,
  type CareerRecommendationRunDetail,
  type GenerateRoadmapRequest,
  type LearningRoadmapRunDetail,
  type LearningRoadmapRunSummary,
  type ResumeAnalysisRecord,
  type RoadmapCheckpoint,
  type RoadmapContextResponse,
  type RoadmapEvidenceSnapshot,
  type RoadmapMilestone,
  type RoadmapPracticalProject,
  type RoadmapProgressStats,
  type RoadmapTask,
  type RoadmapTaskProgressRecord,
  type SkillAssessmentSummary,
  type StudentCareerPreferences,
  type StudentProfile,
  type UpdateRoadmapTaskProgressRequest,
} from '../../shared/types.ts';

const MAX_ROADMAP_NUMBER_RETRIES = 4;
const STALE_PROCESSING_MS = 2 * 60_000;

export interface RoadmapMilestoneInsertRow {
  roadmap_id: string;
  milestone_number: number;
  title: string;
  objective: string;
  week_start: number;
  week_end: number;
  focus_skills: string[];
  practical_project: RoadmapPracticalProject;
  checkpoint: RoadmapCheckpoint;
  completion_criteria: string[];
  linked_assessment_skill_id: string | null;
}

export interface RoadmapTaskInsertRow {
  roadmap_id: string;
  milestone_id: string;
  task_key: string;
  week_number: number;
  sequence_order: number;
  title: string;
  description: string;
  task_type: RoadmapTask['task_type'];
  estimated_hours: number;
  measurable_criteria: string;
  resource_search_terms: string[];
  linked_assessment_skill_id: string | null;
}

export interface RoadmapDbError {
  code?: string;
  message?: string;
}

export interface RoadmapDbAdapter {
  hasAdminClient(): boolean;
  listActiveRoles(accessToken: string): Promise<CareerRoleCatalogEntry[]>;
  getStudentProfile(accessToken: string, studentId: string): Promise<StudentProfile | null>;
  getPreferences(accessToken: string, studentId: string): Promise<StudentCareerPreferences | null>;
  listCompletedResumeAnalyses(
    accessToken: string,
    studentId: string,
  ): Promise<ResumeAnalysisRecord[]>;
  listCompletedSkillAssessments(
    accessToken: string,
    studentId: string,
  ): Promise<SkillAssessmentSummary[]>;
  listAssessmentSkillNames(accessToken: string): Promise<Map<string, string>>;
  getCompletedRecommendationRun(
    accessToken: string,
    studentId: string,
    runId?: string | null,
  ): Promise<CareerRecommendationRunDetail | null>;
  listRoadmaps(accessToken: string, studentId: string): Promise<LearningRoadmapRunSummary[]>;
  getRoadmapDetail(
    accessToken: string,
    studentId: string,
    roadmapId: string,
  ): Promise<LearningRoadmapRunDetail | null>;
  upsertTaskProgress(params: {
    accessToken: string;
    studentId: string;
    roadmapId: string;
    taskId: string;
    status: UpdateRoadmapTaskProgressRequest['status'];
    evidenceNote: string | null;
  }): Promise<RoadmapTaskProgressRecord>;
  getMaxRoadmapNumberAdmin(studentId: string): Promise<number>;
  recoverStaleActiveRoadmapsAdmin(studentId: string, staleBeforeIso: string): Promise<number>;
  hasRecentProcessingRoadmapAdmin(studentId: string, sinceIso: string): Promise<boolean>;
  createPendingRoadmapAdmin(params: {
    studentId: string;
    roadmapNumber: number;
    targetRoleId: string;
    sourceRecommendationRunId: string | null;
    weeklyHours: number;
    durationWeeks: number;
    evidenceSnapshot: RoadmapEvidenceSnapshot;
    planningVersion: string;
    disclaimer: string;
  }): Promise<LearningRoadmapRunSummary>;
  markRoadmapProcessingAdmin(params: {
    roadmapId: string;
    studentId: string;
    expectedMilestonesCount: number;
    expectedTasksCount: number;
    promptInjectionFlagged: boolean;
  }): Promise<void>;
  insertMilestonesAdmin(
    rows: RoadmapMilestoneInsertRow[],
  ): Promise<Array<{ id: string; milestone_number: number }>>;
  insertTasksAdmin(rows: RoadmapTaskInsertRow[]): Promise<number>;
  markRoadmapCompletedAdmin(params: {
    roadmapId: string;
    studentId: string;
    modelName: string;
    promptInjectionFlagged: boolean;
  }): Promise<void>;
  markRoadmapFailedAdmin(params: {
    roadmapId: string;
    studentId: string;
    errorCode: string;
    modelName?: string | null;
    promptInjectionFlagged?: boolean;
  }): Promise<boolean>;
}

export interface RoadmapGeminiGenerator {
  generateRoadmapContent(params: {
    taskInstruction: string;
    userInput: string;
  }): Promise<{ text: string; model: string; injectionFlagged: boolean }>;
}

export interface RoadmapService {
  getContext(accessToken: string, studentId: string): Promise<RoadmapContextResponse>;
  listRoadmaps(accessToken: string, studentId: string): Promise<LearningRoadmapRunSummary[]>;
  getRoadmapDetail(
    accessToken: string,
    studentId: string,
    roadmapId: string,
  ): Promise<LearningRoadmapRunDetail>;
  generateRoadmap(
    accessToken: string,
    studentId: string,
    input: GenerateRoadmapRequest,
  ): Promise<LearningRoadmapRunDetail>;
  updateTaskProgress(
    accessToken: string,
    studentId: string,
    roadmapId: string,
    taskId: string,
    input: UpdateRoadmapTaskProgressRequest,
  ): Promise<{
    task_progress: RoadmapTaskProgressRecord;
    progress: RoadmapProgressStats;
  }>;
}

export function emptyProgressStats(
  totalTasks = 0,
  totalMilestones = 0,
): RoadmapProgressStats {
  return {
    total_tasks: totalTasks,
    completed_tasks: 0,
    in_progress_tasks: 0,
    pending_tasks: totalTasks,
    completion_percent: 0,
    completed_milestones: 0,
    total_milestones: totalMilestones,
  };
}

export function computeRoadmapProgressStats(
  milestones: Array<{ id: string }>,
  tasks: Array<{ id: string; milestone_id: string }>,
  progressRecords: Array<{ task_id: string; status: RoadmapTaskProgressRecord['status'] }>,
): RoadmapProgressStats {
  const statusByTaskId = new Map<string, RoadmapTaskProgressRecord['status']>();
  for (const rec of progressRecords) {
    statusByTaskId.set(rec.task_id, rec.status);
  }

  let completedTasks = 0;
  let inProgressTasks = 0;
  let pendingTasks = 0;

  const tasksByMilestone = new Map<string, string[]>();
  for (const task of tasks) {
    const status = statusByTaskId.get(task.id) ?? 'pending';
    if (status === 'completed') completedTasks += 1;
    else if (status === 'in_progress') inProgressTasks += 1;
    else pendingTasks += 1;

    const existing = tasksByMilestone.get(task.milestone_id) ?? [];
    existing.push(task.id);
    tasksByMilestone.set(task.milestone_id, existing);
  }

  let completedMilestones = 0;
  for (const milestone of milestones) {
    const milestoneTaskIds = tasksByMilestone.get(milestone.id) ?? [];
    if (
      milestoneTaskIds.length > 0 &&
      milestoneTaskIds.every((id) => statusByTaskId.get(id) === 'completed')
    ) {
      completedMilestones += 1;
    }
  }

  const totalTasks = tasks.length;
  const completionPercent =
    totalTasks > 0 ? Math.round((completedTasks / totalTasks) * 100) : 0;

  return {
    total_tasks: totalTasks,
    completed_tasks: completedTasks,
    in_progress_tasks: inProgressTasks,
    pending_tasks: pendingTasks,
    completion_percent: completionPercent,
    completed_milestones: completedMilestones,
    total_milestones: milestones.length,
  };
}

function isMissingTableError(code: string | undefined): boolean {
  return code === 'PGRST205' || code === '42P01';
}

function mapDbError(error: RoadmapDbError, context: string): HttpError {
  const code = error.code ?? 'DB_ERROR';

  if (isMissingTableError(code)) {
    return new HttpError(
      503,
      'SCHEMA_NOT_READY',
      'Learning Roadmap tables are not yet present in Supabase. Review and apply supabase/migrations/005_learning_roadmap.sql first.',
    );
  }
  if (code === '42501') {
    return new HttpError(403, 'ACCESS_DENIED', 'Access denied by database policy.');
  }
  if (code === '23505') {
    return new HttpError(
      409,
      'ROADMAP_CONFLICT',
      'A concurrent roadmap request conflicted. Please retry.',
    );
  }
  if (code === '23514' || code === '22023' || code === '23503') {
    return new HttpError(400, 'INVALID_ROADMAP_DATA', `Invalid data for ${context}.`);
  }

  return new HttpError(500, 'DATABASE_ERROR', `Unable to complete ${context}.`);
}

function requireAdmin(env: ServerEnvConfig) {
  const admin = getSupabaseAdminClient(env);
  if (!admin) {
    throw new HttpError(
      503,
      'SERVICE_ROLE_NOT_CONFIGURED',
      'SUPABASE_SERVICE_ROLE_KEY is required on the server to persist learning roadmaps.',
    );
  }
  return admin;
}

export function isActiveRoadmapUniqueConflict(message: string): boolean {
  return message.includes('uq_learning_roadmaps_one_active_per_student');
}

function normalizeRoleRow(row: Record<string, unknown>): CareerRoleCatalogEntry {
  return {
    id: String(row.id ?? ''),
    title: String(row.title ?? ''),
    domain: String(row.domain ?? ''),
    overview: String(row.overview ?? ''),
    required_skills: Array.isArray(row.required_skills)
      ? (row.required_skills as CareerRoleCatalogEntry['required_skills'])
      : [],
    typical_responsibilities: Array.isArray(row.typical_responsibilities)
      ? (row.typical_responsibilities as string[])
      : [],
    related_assessment_skill_ids: Array.isArray(row.related_assessment_skill_ids)
      ? (row.related_assessment_skill_ids as string[])
      : [],
    keywords: Array.isArray(row.keywords) ? (row.keywords as string[]) : [],
    roadmap_slug: String(row.roadmap_slug ?? ''),
    is_active: Boolean(row.is_active),
    display_order: Number(row.display_order ?? 999),
  };
}

function normalizeRoadmapSummary(
  row: Record<string, unknown>,
  roleById: Map<string, CareerRoleCatalogEntry>,
  progress: RoadmapProgressStats,
): LearningRoadmapRunSummary {
  const targetRoleId = String(row.target_role_id ?? '');
  const role = roleById.get(targetRoleId);
  return {
    id: String(row.id ?? ''),
    student_id: String(row.student_id ?? ''),
    roadmap_number: Number(row.roadmap_number ?? 1),
    target_role_id: targetRoleId,
    target_role_title: role?.title,
    target_role_domain: role?.domain,
    source_recommendation_run_id:
      typeof row.source_recommendation_run_id === 'string'
        ? row.source_recommendation_run_id
        : null,
    weekly_hours: Number(row.weekly_hours ?? 6),
    duration_weeks: Number(row.duration_weeks ?? 4),
    status: row.status as LearningRoadmapRunSummary['status'],
    expected_milestones_count:
      typeof row.expected_milestones_count === 'number'
        ? row.expected_milestones_count
        : null,
    expected_tasks_count:
      typeof row.expected_tasks_count === 'number' ? row.expected_tasks_count : null,
    planning_version: String(row.planning_version ?? ROADMAP_PLANNING_VERSION),
    model_name: typeof row.model_name === 'string' ? row.model_name : null,
    disclaimer: String(row.disclaimer ?? ROADMAP_DISCLAIMER),
    prompt_injection_flagged: Boolean(row.prompt_injection_flagged),
    error_code: typeof row.error_code === 'string' ? row.error_code : null,
    created_at: String(row.created_at ?? ''),
    completed_at: typeof row.completed_at === 'string' ? row.completed_at : null,
    progress,
  };
}

function normalizeMilestoneRow(row: Record<string, unknown>): RoadmapMilestone {
  const projectRaw = (row.practical_project ?? {}) as Record<string, unknown>;
  const checkpointRaw = (row.checkpoint ?? {}) as Record<string, unknown>;
  return {
    id: String(row.id ?? ''),
    roadmap_id: String(row.roadmap_id ?? ''),
    milestone_number: Number(row.milestone_number ?? 1),
    title: String(row.title ?? ''),
    objective: String(row.objective ?? ''),
    week_start: Number(row.week_start ?? 1),
    week_end: Number(row.week_end ?? 1),
    focus_skills: Array.isArray(row.focus_skills) ? (row.focus_skills as string[]) : [],
    practical_project: {
      title: String(projectRaw.title ?? ''),
      summary: String(projectRaw.summary ?? ''),
      deliverable: String(projectRaw.deliverable ?? ''),
      verification_method: String(projectRaw.verification_method ?? ''),
    },
    checkpoint: {
      title: String(checkpointRaw.title ?? ''),
      verification_prompt: String(checkpointRaw.verification_prompt ?? ''),
      pass_criteria: String(checkpointRaw.pass_criteria ?? ''),
      linked_assessment_skill_id:
        typeof checkpointRaw.linked_assessment_skill_id === 'string'
          ? checkpointRaw.linked_assessment_skill_id
          : null,
    },
    completion_criteria: Array.isArray(row.completion_criteria)
      ? (row.completion_criteria as string[])
      : [],
    linked_assessment_skill_id:
      typeof row.linked_assessment_skill_id === 'string'
        ? row.linked_assessment_skill_id
        : null,
    created_at: String(row.created_at ?? ''),
  };
}

function normalizeTaskRow(row: Record<string, unknown>): RoadmapTask {
  return {
    id: String(row.id ?? ''),
    roadmap_id: String(row.roadmap_id ?? ''),
    milestone_id: String(row.milestone_id ?? ''),
    task_key: String(row.task_key ?? ''),
    week_number: Number(row.week_number ?? 1),
    sequence_order: Number(row.sequence_order ?? 1),
    title: String(row.title ?? ''),
    description: String(row.description ?? ''),
    task_type: row.task_type as RoadmapTask['task_type'],
    estimated_hours: Number(row.estimated_hours ?? 1),
    measurable_criteria: String(row.measurable_criteria ?? ''),
    resource_search_terms: Array.isArray(row.resource_search_terms)
      ? (row.resource_search_terms as string[])
      : [],
    linked_assessment_skill_id:
      typeof row.linked_assessment_skill_id === 'string'
        ? row.linked_assessment_skill_id
        : null,
    created_at: String(row.created_at ?? ''),
  };
}

function normalizeProgressRow(row: Record<string, unknown>): RoadmapTaskProgressRecord {
  return {
    id: String(row.id ?? ''),
    student_id: String(row.student_id ?? ''),
    roadmap_id: String(row.roadmap_id ?? ''),
    task_id: String(row.task_id ?? ''),
    status: row.status as RoadmapTaskProgressRecord['status'],
    evidence_note: typeof row.evidence_note === 'string' ? row.evidence_note : null,
    started_at: typeof row.started_at === 'string' ? row.started_at : null,
    completed_at: typeof row.completed_at === 'string' ? row.completed_at : null,
    updated_at: String(row.updated_at ?? ''),
  };
}

export function createSupabaseRoadmapDbAdapter(env: ServerEnvConfig): RoadmapDbAdapter {
  return {
    hasAdminClient() {
      return Boolean(env.supabaseUrl && env.supabaseServiceRoleKey);
    },

    async listActiveRoles(accessToken) {
      const supabase = createScopedSupabaseClient(env, accessToken);
      const { data, error } = await supabase
        .from('career_roles')
        .select(
          'id, title, domain, overview, required_skills, typical_responsibilities, related_assessment_skill_ids, keywords, roadmap_slug, is_active, display_order',
        )
        .eq('is_active', true)
        .order('display_order', { ascending: true });

      if (error) {
        throw mapDbError(error, 'career roles');
      }
      return (data ?? []).map((row) => normalizeRoleRow(row as Record<string, unknown>));
    },

    async getStudentProfile(accessToken, studentId) {
      const supabase = createScopedSupabaseClient(env, accessToken);
      const { data, error } = await supabase
        .from('students')
        .select(
          'id, full_name, email, college, branch, academic_year, career_interest, created_at, updated_at',
        )
        .eq('id', studentId)
        .maybeSingle();

      if (error) {
        throw mapDbError(error, 'student profile');
      }
      return (data as StudentProfile | null) ?? null;
    },

    async getPreferences(accessToken, studentId) {
      const supabase = createScopedSupabaseClient(env, accessToken);
      const { data, error } = await supabase
        .from('student_career_preferences')
        .select('student_id, career_interests, preferred_domains, target_role_ids, updated_at')
        .eq('student_id', studentId)
        .maybeSingle();

      if (error) {
        if (isMissingTableError(error.code)) return null;
        throw mapDbError(error, 'career preferences');
      }
      if (!data) return null;

      return {
        student_id: String(data.student_id),
        career_interests: Array.isArray(data.career_interests) ? data.career_interests : [],
        preferred_domains: Array.isArray(data.preferred_domains) ? data.preferred_domains : [],
        target_role_ids: Array.isArray(data.target_role_ids) ? data.target_role_ids : [],
        updated_at: typeof data.updated_at === 'string' ? data.updated_at : null,
      };
    },

    async listCompletedResumeAnalyses(accessToken, _studentId) {
      const supabase = createScopedSupabaseClient(env, accessToken);
      const { data, error } = await supabase
        .from('resume_analyses')
        .select(
          'id, resume_version_id, analysis_number, career_role, status, quality_score, alignment_score, extracted_data, suggestions, error_code, created_at, completed_at',
        )
        .eq('status', 'completed')
        .order('completed_at', { ascending: false })
        .limit(5);

      if (error) {
        if (isMissingTableError(error.code)) return [];
        throw mapDbError(error, 'completed resume analyses');
      }

      return (data ?? []).map((row) => ({
        id: String(row.id),
        resume_version_id: String(row.resume_version_id),
        version_number: null,
        original_filename: null,
        analysis_number: Number(row.analysis_number ?? 1),
        career_role: String(row.career_role ?? ''),
        status: row.status as ResumeAnalysisRecord['status'],
        quality_score: typeof row.quality_score === 'number' ? row.quality_score : null,
        alignment_score: typeof row.alignment_score === 'number' ? row.alignment_score : null,
        extracted_data:
          row.extracted_data && typeof row.extracted_data === 'object'
            ? (row.extracted_data as ResumeAnalysisRecord['extracted_data'])
            : {},
        suggestions: Array.isArray(row.suggestions) ? row.suggestions : [],
        error_code: typeof row.error_code === 'string' ? row.error_code : null,
        created_at: String(row.created_at ?? ''),
        completed_at: typeof row.completed_at === 'string' ? row.completed_at : null,
      }));
    },

    async listCompletedSkillAssessments(accessToken, studentId) {
      const supabase = createScopedSupabaseClient(env, accessToken);
      const { data, error } = await supabase
        .from('skill_assessments')
        .select(
          'id, student_id, skill_id, attempt_number, question_bank_version, assessment_type, status, total_questions, max_score, mcq_score, descriptive_score, total_score, proficiency_band, result_summary, error_code, retry_count, created_at, submitted_at, last_failed_at, completed_at',
        )
        .eq('student_id', studentId)
        .eq('status', 'completed')
        .order('completed_at', { ascending: false })
        .limit(50);

      if (error) {
        if (isMissingTableError(error.code)) return [];
        throw mapDbError(error, 'completed skill assessments');
      }
      return (data ?? []) as SkillAssessmentSummary[];
    },

    async listAssessmentSkillNames(accessToken) {
      const supabase = createScopedSupabaseClient(env, accessToken);
      const { data, error } = await supabase
        .from('assessment_skills')
        .select('id, name');

      const map = new Map<string, string>();
      if (error || !data) return map;
      for (const row of data) {
        if (typeof row.id === 'string' && typeof row.name === 'string') {
          map.set(row.id, row.name);
        }
      }
      return map;
    },

    async getCompletedRecommendationRun(accessToken, studentId, runId) {
      const supabase = createScopedSupabaseClient(env, accessToken);
      let query = supabase
        .from('career_recommendation_runs')
        .select(
          'id, student_id, run_number, status, expected_recommendations_count, evidence_snapshot, scoring_version, model_name, disclaimer, prompt_injection_flagged, error_code, created_at, completed_at',
        )
        .eq('student_id', studentId)
        .eq('status', 'completed');

      if (runId) {
        query = query.eq('id', runId);
      } else {
        query = query.order('completed_at', { ascending: false }).limit(1);
      }

      const { data: runRow, error: runErr } = await query.maybeSingle();
      if (runErr) {
        if (isMissingTableError(runErr.code)) return null;
        throw mapDbError(runErr, 'completed career recommendation run');
      }
      if (!runRow) return null;

      const { data: recRows, error: recErr } = await supabase
        .from('career_recommendations')
        .select(
          'id, run_id, role_id, rank_order, suitability_score, evidence_score, interest_alignment_score, confidence_level, rationale, matching_skills, missing_skills, not_yet_assessed_skills, development_priorities, recommended_next_steps, roadmap_entry_key, created_at',
        )
        .eq('run_id', String(runRow.id))
        .order('rank_order', { ascending: true });

      if (recErr) {
        if (isMissingTableError(recErr.code)) return null;
        throw mapDbError(recErr, 'career recommendation items');
      }

      return {
        id: String(runRow.id),
        student_id: String(runRow.student_id),
        run_number: Number(runRow.run_number ?? 1),
        status: 'completed',
        expected_recommendations_count:
          typeof runRow.expected_recommendations_count === 'number'
            ? runRow.expected_recommendations_count
            : null,
        scoring_version: String(runRow.scoring_version ?? 'v1.0.0'),
        model_name: typeof runRow.model_name === 'string' ? runRow.model_name : null,
        disclaimer: String(runRow.disclaimer ?? ''),
        prompt_injection_flagged: Boolean(runRow.prompt_injection_flagged),
        error_code: null,
        created_at: String(runRow.created_at ?? ''),
        completed_at: typeof runRow.completed_at === 'string' ? runRow.completed_at : null,
        evidence_snapshot: (runRow.evidence_snapshot ?? {
          profile_available: false,
          branch: null,
          academic_year: null,
          primary_career_interest: null,
          preferences: { career_interests: [], preferred_domains: [], target_role_ids: [] },
          resume_analysis: null,
          completed_assessments: [],
          missing_evidence: [],
          generated_from_completed_only: true,
        }) as CareerRecommendationRunDetail['evidence_snapshot'],
        recommendations: (recRows ?? []) as CareerRecommendationRunDetail['recommendations'],
      };
    },

    async listRoadmaps(accessToken, studentId) {
      const supabase = createScopedSupabaseClient(env, accessToken);
      const [roadmapsResult, roles] = await Promise.all([
        supabase
          .from('learning_roadmaps')
          .select(
            'id, student_id, roadmap_number, target_role_id, source_recommendation_run_id, weekly_hours, duration_weeks, status, expected_milestones_count, expected_tasks_count, planning_version, model_name, disclaimer, prompt_injection_flagged, error_code, created_at, completed_at',
          )
          .eq('student_id', studentId)
          .order('roadmap_number', { ascending: false })
          .limit(25),
        this.listActiveRoles(accessToken).catch(() => []),
      ]);

      if (roadmapsResult.error) {
        throw mapDbError(roadmapsResult.error, 'learning roadmap history');
      }

      const rows = (roadmapsResult.data ?? []) as Array<Record<string, unknown>>;
      const roleById = new Map(roles.map((r) => [r.id, r]));

      const completedIds = rows
        .filter((r) => r.status === 'completed')
        .map((r) => String(r.id));

      const statsByRoadmapId = new Map<string, RoadmapProgressStats>();
      if (completedIds.length > 0) {
        const [milestonesRes, tasksRes, progressRes] = await Promise.all([
          supabase
            .from('roadmap_milestones')
            .select('id, roadmap_id')
            .in('roadmap_id', completedIds),
          supabase
            .from('roadmap_tasks')
            .select('id, roadmap_id, milestone_id')
            .in('roadmap_id', completedIds),
          supabase
            .from('roadmap_task_progress')
            .select('roadmap_id, task_id, status')
            .eq('student_id', studentId)
            .in('roadmap_id', completedIds),
        ]);

        if (milestonesRes.error) {
          throw mapDbError(milestonesRes.error, 'roadmap milestones');
        }
        if (tasksRes.error) {
          throw mapDbError(tasksRes.error, 'roadmap tasks');
        }
        if (progressRes.error) {
          throw mapDbError(progressRes.error, 'roadmap task progress');
        }

        const msRows = (milestonesRes.data ?? []) as Array<{ id: string; roadmap_id: string }>;
        const taskRows = (tasksRes.data ?? []) as Array<{
          id: string;
          roadmap_id: string;
          milestone_id: string;
        }>;
        const progRows = (progressRes.data ?? []) as Array<{
          roadmap_id: string;
          task_id: string;
          status: RoadmapTaskProgressRecord['status'];
        }>;

        for (const roadmapId of completedIds) {
          const ms = msRows.filter((m) => m.roadmap_id === roadmapId);
          const tk = taskRows.filter((t) => t.roadmap_id === roadmapId);
          const pr = progRows.filter((p) => p.roadmap_id === roadmapId);
          statsByRoadmapId.set(roadmapId, computeRoadmapProgressStats(ms, tk, pr));
        }
      }

      return rows.map((row) => {
        const id = String(row.id ?? '');
        const expectedTasks =
          typeof row.expected_tasks_count === 'number' ? row.expected_tasks_count : 0;
        const expectedMilestones =
          typeof row.expected_milestones_count === 'number'
            ? row.expected_milestones_count
            : 0;
        const progress =
          statsByRoadmapId.get(id) ?? emptyProgressStats(expectedTasks, expectedMilestones);
        return normalizeRoadmapSummary(row, roleById, progress);
      });
    },

    async getRoadmapDetail(accessToken, studentId, roadmapId) {
      const supabase = createScopedSupabaseClient(env, accessToken);
      const { data: runRow, error: runErr } = await supabase
        .from('learning_roadmaps')
        .select(
          'id, student_id, roadmap_number, target_role_id, source_recommendation_run_id, weekly_hours, duration_weeks, status, expected_milestones_count, expected_tasks_count, evidence_snapshot, planning_version, model_name, disclaimer, prompt_injection_flagged, error_code, created_at, completed_at',
        )
        .eq('id', roadmapId)
        .eq('student_id', studentId)
        .maybeSingle();

      if (runErr) {
        throw mapDbError(runErr, 'learning roadmap');
      }
      if (!runRow) return null;

      const roles = await this.listActiveRoles(accessToken).catch(() => []);
      const roleById = new Map(roles.map((r) => [r.id, r]));

      let milestones: RoadmapMilestone[] = [];
      let tasks: RoadmapTask[] = [];
      let taskProgress: RoadmapTaskProgressRecord[] = [];

      // Strictly expose child rows only when parent roadmap is completed
      if (runRow.status === 'completed') {
        const [msRes, taskRes, progRes] = await Promise.all([
          supabase
            .from('roadmap_milestones')
            .select(
              'id, roadmap_id, milestone_number, title, objective, week_start, week_end, focus_skills, practical_project, checkpoint, completion_criteria, linked_assessment_skill_id, created_at',
            )
            .eq('roadmap_id', roadmapId)
            .order('milestone_number', { ascending: true }),
          supabase
            .from('roadmap_tasks')
            .select(
              'id, roadmap_id, milestone_id, task_key, week_number, sequence_order, title, description, task_type, estimated_hours, measurable_criteria, resource_search_terms, linked_assessment_skill_id, created_at',
            )
            .eq('roadmap_id', roadmapId)
            .order('week_number', { ascending: true })
            .order('sequence_order', { ascending: true }),
          supabase
            .from('roadmap_task_progress')
            .select(
              'id, student_id, roadmap_id, task_id, status, evidence_note, started_at, completed_at, updated_at',
            )
            .eq('student_id', studentId)
            .eq('roadmap_id', roadmapId),
        ]);

        if (msRes.error) throw mapDbError(msRes.error, 'roadmap milestones');
        if (taskRes.error) throw mapDbError(taskRes.error, 'roadmap tasks');
        if (progRes.error) throw mapDbError(progRes.error, 'roadmap task progress');

        milestones = (msRes.data ?? []).map((r) =>
          normalizeMilestoneRow(r as Record<string, unknown>),
        );
        tasks = (taskRes.data ?? []).map((r) =>
          normalizeTaskRow(r as Record<string, unknown>),
        );
        taskProgress = (progRes.data ?? []).map((r) =>
          normalizeProgressRow(r as Record<string, unknown>),
        );
      }

      const progress = computeRoadmapProgressStats(milestones, tasks, taskProgress);
      const summary = normalizeRoadmapSummary(
        runRow as Record<string, unknown>,
        roleById,
        progress,
      );

      return {
        ...summary,
        evidence_snapshot: (runRow.evidence_snapshot ?? {}) as RoadmapEvidenceSnapshot,
        milestones,
        tasks,
        task_progress: taskProgress,
      };
    },

    async upsertTaskProgress({ accessToken, studentId, roadmapId, taskId, status, evidenceNote }) {
      const supabase = createScopedSupabaseClient(env, accessToken);
      const selectCols =
        'id, student_id, roadmap_id, task_id, status, evidence_note, started_at, completed_at, updated_at';

      const { data: existing, error: lookupError } = await supabase
        .from('roadmap_task_progress')
        .select('id')
        .eq('student_id', studentId)
        .eq('roadmap_id', roadmapId)
        .eq('task_id', taskId)
        .maybeSingle();

      if (lookupError) {
        throw mapDbError(lookupError, 'task progress lookup');
      }

      const performUpdate = async (): Promise<RoadmapTaskProgressRecord> => {
        // Respect column-level UPDATE grant: only status and evidence_note
        const { data, error } = await supabase
          .from('roadmap_task_progress')
          .update({
            status,
            evidence_note: evidenceNote,
          })
          .eq('student_id', studentId)
          .eq('roadmap_id', roadmapId)
          .eq('task_id', taskId)
          .select(selectCols)
          .maybeSingle();

        if (error) {
          throw mapDbError(error, 'task progress update');
        }
        if (!data) {
          throw new HttpError(
            409,
            'PROGRESS_CONFLICT',
            'Progress record changed concurrently. Please retry.',
          );
        }
        return normalizeProgressRow(data as Record<string, unknown>);
      };

      if (existing) {
        return performUpdate();
      }

      const { data: inserted, error: insertError } = await supabase
        .from('roadmap_task_progress')
        .insert({
          student_id: studentId,
          roadmap_id: roadmapId,
          task_id: taskId,
          status,
          evidence_note: evidenceNote,
        })
        .select(selectCols)
        .single();

      if (insertError) {
        if (insertError.code === '23505') {
          return performUpdate();
        }
        throw mapDbError(insertError, 'task progress save');
      }

      return normalizeProgressRow(inserted as Record<string, unknown>);
    },

    async getMaxRoadmapNumberAdmin(studentId) {
      const admin = requireAdmin(env);
      const { data, error } = await admin
        .from('learning_roadmaps')
        .select('roadmap_number')
        .eq('student_id', studentId)
        .order('roadmap_number', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (error) {
        throw mapDbError(error, 'roadmap number allocation');
      }
      return typeof data?.roadmap_number === 'number' ? data.roadmap_number : 0;
    },

    async recoverStaleActiveRoadmapsAdmin(studentId, staleBeforeIso) {
      const admin = requireAdmin(env);
      const { data, error } = await admin
        .from('learning_roadmaps')
        .update({
          status: 'failed',
          error_code: 'STALE_RUN_RECOVERED',
          completed_at: new Date().toISOString(),
        })
        .eq('student_id', studentId)
        .in('status', ['pending', 'processing'])
        .lt('created_at', staleBeforeIso)
        .select('id');

      if (error) {
        throw mapDbError(error, 'stale roadmap recovery');
      }
      return Array.isArray(data) ? data.length : 0;
    },

    async hasRecentProcessingRoadmapAdmin(studentId, sinceIso) {
      const admin = requireAdmin(env);
      const { data, error } = await admin
        .from('learning_roadmaps')
        .select('id')
        .eq('student_id', studentId)
        .in('status', ['pending', 'processing'])
        .gte('created_at', sinceIso)
        .limit(1);

      if (error) {
        throw mapDbError(error, 'active roadmap check');
      }
      return Boolean(data && data.length > 0);
    },

    async createPendingRoadmapAdmin(params) {
      const admin = requireAdmin(env);
      const { data, error } = await admin
        .from('learning_roadmaps')
        .insert({
          student_id: params.studentId,
          roadmap_number: params.roadmapNumber,
          target_role_id: params.targetRoleId,
          source_recommendation_run_id: params.sourceRecommendationRunId,
          weekly_hours: params.weeklyHours,
          duration_weeks: params.durationWeeks,
          status: 'pending',
          evidence_snapshot: params.evidenceSnapshot,
          planning_version: params.planningVersion,
          disclaimer: params.disclaimer,
        })
        .select(
          'id, student_id, roadmap_number, target_role_id, source_recommendation_run_id, weekly_hours, duration_weeks, status, expected_milestones_count, expected_tasks_count, planning_version, model_name, disclaimer, prompt_injection_flagged, error_code, created_at, completed_at',
        )
        .single();

      if (error) {
        const err = new Error(error.message ?? 'Insert pending roadmap failed') as Error & {
          code?: string;
        };
        err.code = error.code;
        throw err;
      }

      return normalizeRoadmapSummary(
        data as Record<string, unknown>,
        new Map(),
        emptyProgressStats(0, 0),
      );
    },

    async markRoadmapProcessingAdmin(params) {
      const admin = requireAdmin(env);
      const { data, error } = await admin
        .from('learning_roadmaps')
        .update({
          status: 'processing',
          expected_milestones_count: params.expectedMilestonesCount,
          expected_tasks_count: params.expectedTasksCount,
          prompt_injection_flagged: params.promptInjectionFlagged,
        })
        .eq('id', params.roadmapId)
        .eq('student_id', params.studentId)
        .eq('status', 'pending')
        .select('id')
        .maybeSingle();

      if (error) {
        throw mapDbError(error, 'roadmap processing transition');
      }
      if (!data) {
        throw new HttpError(
          409,
          'INVALID_ROADMAP_TRANSITION',
          'Unable to transition roadmap into processing state.',
        );
      }
    },

    async insertMilestonesAdmin(rows) {
      const admin = requireAdmin(env);
      const { data, error } = await admin
        .from('roadmap_milestones')
        .insert(rows)
        .select('id, milestone_number');

      if (error) {
        throw mapDbError(error, 'roadmap milestone persistence');
      }
      return (data ?? []).map((r) => ({
        id: String(r.id),
        milestone_number: Number(r.milestone_number),
      }));
    },

    async insertTasksAdmin(rows) {
      const admin = requireAdmin(env);
      const { data, error } = await admin
        .from('roadmap_tasks')
        .insert(rows)
        .select('id');

      if (error) {
        throw mapDbError(error, 'roadmap task persistence');
      }
      return Array.isArray(data) ? data.length : 0;
    },

    async markRoadmapCompletedAdmin(params) {
      const admin = requireAdmin(env);
      const { data, error } = await admin
        .from('learning_roadmaps')
        .update({
          status: 'completed',
          model_name: params.modelName,
          prompt_injection_flagged: params.promptInjectionFlagged,
          completed_at: new Date().toISOString(),
        })
        .eq('id', params.roadmapId)
        .eq('student_id', params.studentId)
        .eq('status', 'processing')
        .select('id')
        .maybeSingle();

      if (error) {
        throw mapDbError(error, 'roadmap completion');
      }
      if (!data) {
        throw new HttpError(
          409,
          'INVALID_ROADMAP_TRANSITION',
          'Unable to finalize roadmap completion.',
        );
      }
    },

    async markRoadmapFailedAdmin(params) {
      const admin = requireAdmin(env);
      const { data, error } = await admin
        .from('learning_roadmaps')
        .update({
          status: 'failed',
          error_code: params.errorCode.slice(0, 80),
          model_name: params.modelName ?? null,
          prompt_injection_flagged: Boolean(params.promptInjectionFlagged),
          completed_at: new Date().toISOString(),
        })
        .eq('id', params.roadmapId)
        .eq('student_id', params.studentId)
        .in('status', ['pending', 'processing'])
        .select('id')
        .maybeSingle();

      if (error) {
        throw mapDbError(error, 'recording failed roadmap status');
      }
      return Boolean(data);
    },
  };
}

const VALIDATION_ERROR_MESSAGES = new Set([
  'INVALID_GEMINI_JSON',
  'INVALID_GEMINI_SCHEMA',
  'UNEXPECTED_MILESTONE_NUMBER',
  'DUPLICATE_MILESTONE_NUMBER',
  'UNEXPECTED_TASK_KEY',
  'DUPLICATE_TASK_KEY',
  'MISSING_ROADMAP_TASKS',
  'MISSING_ROADMAP_MILESTONES',
  'PROHIBITED_RESOURCE_URL',
  'PROHIBITED_FABRICATED_CLAIM',
  'GEMINI_OUTPUT_TOO_LARGE',
]);

export function createRoadmapService(
  db: RoadmapDbAdapter,
  generator: RoadmapGeminiGenerator,
): RoadmapService {
  return {
    async getContext(accessToken, studentId) {
      const [roles, profile, preferences, resumes, assessments, latestRec, roadmaps] =
        await Promise.all([
          db.listActiveRoles(accessToken),
          db.getStudentProfile(accessToken, studentId),
          db.getPreferences(accessToken, studentId),
          db.listCompletedResumeAnalyses(accessToken, studentId),
          db.listCompletedSkillAssessments(accessToken, studentId),
          db.getCompletedRecommendationRun(accessToken, studentId, null),
          db.listRoadmaps(accessToken, studentId).catch((err) => {
            // Preserve workspace context honesty if migration 005 isn't applied yet
            if (err instanceof HttpError && err.code === 'SCHEMA_NOT_READY') {
              return [] as LearningRoadmapRunSummary[];
            }
            throw err;
          }),
        ]);

      const roleById = new Map(roles.map((r) => [r.id, r]));
      const strictlyCompletedResumes = resumes
        .filter(
          (r) =>
            r.status === 'completed' &&
            typeof r.completed_at === 'string' &&
            !Number.isNaN(Date.parse(r.completed_at)),
        )
        .sort((a, b) => Date.parse(b.completed_at!) - Date.parse(a.completed_at!));
      const latestResume = strictlyCompletedResumes[0] ?? null;

      const strictlyCompletedAssessments = assessments.filter(
        (a) =>
          a.student_id === studentId &&
          a.status === 'completed' &&
          typeof a.total_score === 'number' &&
          Number.isFinite(a.total_score) &&
          a.total_score >= 0 &&
          a.total_score <= 100 &&
          typeof a.completed_at === 'string' &&
          !Number.isNaN(Date.parse(a.completed_at)),
      );
      const assessedSkillIds = Array.from(
        new Set(strictlyCompletedAssessments.map((a) => a.skill_id)),
      ).sort();

      const missingEvidence: string[] = [];
      if (!profile) {
        missingEvidence.push('Complete your student profile (branch, academic year, goal).');
      }
      if (!latestResume) {
        missingEvidence.push('No completed resume analysis yet.');
      }
      if (assessedSkillIds.length === 0) {
        missingEvidence.push('No completed skill assessments yet.');
      }
      if (!latestRec) {
        missingEvidence.push('No completed career recommendation run yet.');
      }

      const recommendedRoleIds =
        latestRec?.recommendations
          .slice(0, 5)
          .map((item) => item.role_id)
          .filter((id) => roleById.has(id)) ?? [];

      const defaultTargetRoleId =
        recommendedRoleIds[0] ??
        preferences?.target_role_ids.find((id) => roleById.has(id)) ??
        roles[0]?.id ??
        null;

      const latestRoadmap =
        roadmaps.find((r) => r.status === 'completed') ?? roadmaps[0] ?? null;

      return {
        roles: roles.map(stripRoleToPublicRecord),
        recommended_role_ids: recommendedRoleIds,
        latest_completed_recommendation_run_id: latestRec?.id ?? null,
        latest_completed_recommendation_summary: latestRec
          ? {
              run_id: latestRec.id,
              run_number: latestRec.run_number,
              completed_at: latestRec.completed_at ?? latestRec.created_at,
              top_roles: latestRec.recommendations.slice(0, 5).map((rec) => ({
                role_id: rec.role_id,
                role_title: roleById.get(rec.role_id)?.title ?? rec.role_id,
                rank_order: rec.rank_order,
                suitability_score: rec.suitability_score,
              })),
            }
          : null,
        completed_evidence_summary: {
          profile_available: Boolean(profile),
          has_completed_resume_analysis: Boolean(latestResume),
          completed_resume_career_role: latestResume?.career_role ?? null,
          completed_assessments_count: strictlyCompletedAssessments.length,
          assessed_skill_ids: assessedSkillIds,
          missing_evidence: missingEvidence,
          generated_from_completed_only: true,
        },
        default_target_role_id: defaultTargetRoleId,
        weekly_hours_options: [...WEEKLY_HOURS_OPTIONS],
        planning_version: ROADMAP_PLANNING_VERSION,
        disclaimer: ROADMAP_DISCLAIMER,
        latest_roadmap: latestRoadmap,
      };
    },

    async listRoadmaps(accessToken, studentId) {
      return db.listRoadmaps(accessToken, studentId);
    },

    async getRoadmapDetail(accessToken, studentId, roadmapId) {
      const detail = await db.getRoadmapDetail(accessToken, studentId, roadmapId);
      if (!detail) {
        throw new HttpError(404, 'ROADMAP_NOT_FOUND', 'Learning roadmap not found.');
      }
      return detail;
    },

    async generateRoadmap(accessToken, studentId, input) {
      if (!db.hasAdminClient()) {
        throw new HttpError(
          503,
          'SERVICE_ROLE_NOT_CONFIGURED',
          'SUPABASE_SERVICE_ROLE_KEY is required on the server to generate and store learning roadmaps.',
        );
      }

      // Independent ownership/profile check via caller's RLS-scoped JWT first
      const profile = await db.getStudentProfile(accessToken, studentId);
      if (!profile) {
        throw new HttpError(
          404,
          'PROFILE_NOT_FOUND',
          'Complete your student profile before generating a learning roadmap.',
        );
      }

      const [roles, preferences, completedResumes, completedAssessments, skillNames] =
        await Promise.all([
          db.listActiveRoles(accessToken),
          db.getPreferences(accessToken, studentId),
          db.listCompletedResumeAnalyses(accessToken, studentId),
          db.listCompletedSkillAssessments(accessToken, studentId),
          db.listAssessmentSkillNames(accessToken),
        ]);

      const targetRole = roles.find((r) => r.id === input.target_role_id && r.is_active);
      if (!targetRole) {
        throw new HttpError(
          400,
          'INVALID_TARGET_ROLE',
          'The selected target career role is not available.',
        );
      }

      let sourceRec: CareerRecommendationRunDetail | null = null;
      if (input.source_recommendation_run_id) {
        sourceRec = await db.getCompletedRecommendationRun(
          accessToken,
          studentId,
          input.source_recommendation_run_id,
        );
        if (!sourceRec) {
          throw new HttpError(
            404,
            'SOURCE_RECOMMENDATION_NOT_FOUND',
            'The selected completed career recommendation run was not found.',
          );
        }
      } else {
        sourceRec = await db.getCompletedRecommendationRun(accessToken, studentId, null);
      }

      const staleCutoff = new Date(Date.now() - STALE_PROCESSING_MS).toISOString();
      await db.recoverStaleActiveRoadmapsAdmin(studentId, staleCutoff);

      const hasActive = await db.hasRecentProcessingRoadmapAdmin(studentId, staleCutoff);
      if (hasActive) {
        throw new HttpError(
          409,
          'ROADMAP_IN_PROGRESS',
          'A learning roadmap is already being generated. Please wait for it to finish.',
        );
      }

      const { snapshot, plan, resumeProjectTechs } = buildRoadmapEvidenceAndPlan({
        targetRole,
        weeklyHours: input.weekly_hours,
        profile,
        preferences,
        completedResumeAnalyses: completedResumes,
        completedAssessments,
        skillNamesById: skillNames,
        sourceRecommendationRun: sourceRec,
      });

      let pendingRoadmap: LearningRoadmapRunSummary | null = null;
      for (let attempt = 1; attempt <= MAX_ROADMAP_NUMBER_RETRIES; attempt += 1) {
        const currentMax = await db.getMaxRoadmapNumberAdmin(studentId);
        try {
          pendingRoadmap = await db.createPendingRoadmapAdmin({
            studentId,
            roadmapNumber: currentMax + 1,
            targetRoleId: targetRole.id,
            sourceRecommendationRunId: sourceRec?.id ?? null,
            weeklyHours: plan.weekly_hours,
            durationWeeks: plan.duration_weeks,
            evidenceSnapshot: snapshot,
            planningVersion: ROADMAP_PLANNING_VERSION,
            disclaimer: ROADMAP_DISCLAIMER,
          });
          break;
        } catch (err) {
          const code =
            err && typeof err === 'object' && 'code' in err
              ? String((err as { code?: unknown }).code ?? '')
              : '';
          const message = err instanceof Error ? err.message : '';

          if (code === '23505') {
            if (isActiveRoadmapUniqueConflict(message)) {
              throw new HttpError(
                409,
                'ROADMAP_IN_PROGRESS',
                'A learning roadmap is already being generated. Please wait for it to finish.',
              );
            }
            const nowActive = await db.hasRecentProcessingRoadmapAdmin(studentId, staleCutoff);
            if (nowActive) {
              throw new HttpError(
                409,
                'ROADMAP_IN_PROGRESS',
                'A learning roadmap is already being generated. Please wait for it to finish.',
              );
            }
            if (attempt < MAX_ROADMAP_NUMBER_RETRIES) {
              continue;
            }
            throw new HttpError(
              409,
              'ROADMAP_CONFLICT',
              'Multiple roadmap requests ran simultaneously. Please retry.',
            );
          }

          throw err instanceof HttpError ? err : mapDbError({ code }, 'creating learning roadmap');
        }
      }

      if (!pendingRoadmap) {
        throw new HttpError(
          409,
          'ROADMAP_CONFLICT',
          'Unable to allocate a roadmap number. Please retry.',
        );
      }

      const roadmapId = pendingRoadmap.id;
      let modelName: string | null = null;
      let injectionFlagged = Boolean(snapshot.resume_analysis?.prompt_injection_flagged);

      try {
        await db.markRoadmapProcessingAdmin({
          roadmapId,
          studentId,
          expectedMilestonesCount: plan.expected_milestones_count,
          expectedTasksCount: plan.expected_tasks_count,
          promptInjectionFlagged: injectionFlagged,
        });

        const promptParts = buildRoadmapPromptParts({
          targetRole,
          snapshot,
          plan,
          resumeProjectTechs,
        });
        injectionFlagged = injectionFlagged || Boolean(promptParts.injectionDetected);
        const aiResult = await generator.generateRoadmapContent(promptParts);
        modelName = aiResult.model;
        injectionFlagged = injectionFlagged || aiResult.injectionFlagged;

        const validatedByMilestone = parseAndValidateRoadmapGeminiOutput(aiResult.text, plan);

        const milestoneRows: RoadmapMilestoneInsertRow[] = plan.milestones.map((m) => {
          const generated = validatedByMilestone.get(m.milestone_number)!;
          const allowedSkillId = isAllowedAssessmentSkillId(m.linked_assessment_skill_id);
          return {
            roadmap_id: roadmapId,
            milestone_number: m.milestone_number,
            title: generated.title,
            objective: generated.objective,
            week_start: m.week_start,
            week_end: m.week_end,
            focus_skills: m.focus_skills,
            practical_project: generated.practical_project,
            checkpoint: {
              ...generated.checkpoint,
              linked_assessment_skill_id: allowedSkillId,
            },
            completion_criteria: generated.completion_criteria,
            linked_assessment_skill_id: allowedSkillId,
          };
        });

        const insertedMilestones = await db.insertMilestonesAdmin(milestoneRows);
        if (insertedMilestones.length !== plan.expected_milestones_count) {
          throw new HttpError(
            500,
            'INCOMPLETE_ROADMAP_PERSISTENCE',
            'Unable to persist all generated roadmap milestones safely.',
          );
        }

        const milestoneIdByNumber = new Map(
          insertedMilestones.map((row) => [row.milestone_number, row.id]),
        );

        const taskRows: RoadmapTaskInsertRow[] = [];
        for (const m of plan.milestones) {
          const milestoneId = milestoneIdByNumber.get(m.milestone_number);
          const generated = validatedByMilestone.get(m.milestone_number)!;
          if (!milestoneId) {
            throw new HttpError(
              500,
              'INCOMPLETE_ROADMAP_PERSISTENCE',
              'Missing milestone reference while persisting roadmap tasks.',
            );
          }

          const taskByKey = new Map(generated.tasks.map((t) => [t.task_key, t]));
          for (const slot of m.task_slots) {
            const genTask = taskByKey.get(slot.task_key);
            if (!genTask) {
              throw new HttpError(
                502,
                'INVALID_GEMINI_OUTPUT',
                'Generated task did not match the planned roadmap structure.',
              );
            }
            taskRows.push({
              roadmap_id: roadmapId,
              milestone_id: milestoneId,
              task_key: slot.task_key,
              week_number: slot.week_number,
              sequence_order: slot.sequence_order,
              title: genTask.title,
              description: genTask.description,
              task_type: slot.task_type,
              estimated_hours: slot.estimated_hours,
              measurable_criteria: genTask.measurable_criteria,
              resource_search_terms: genTask.resource_search_terms,
              linked_assessment_skill_id: isAllowedAssessmentSkillId(
                slot.linked_assessment_skill_id,
              ),
            });
          }
        }

        const insertedTasksCount = await db.insertTasksAdmin(taskRows);
        if (insertedTasksCount !== plan.expected_tasks_count) {
          throw new HttpError(
            500,
            'INCOMPLETE_ROADMAP_PERSISTENCE',
            'Unable to persist all generated roadmap tasks safely.',
          );
        }

        await db.markRoadmapCompletedAdmin({
          roadmapId,
          studentId,
          modelName: aiResult.model,
          promptInjectionFlagged: injectionFlagged,
        });

        const detail = await db.getRoadmapDetail(accessToken, studentId, roadmapId);
        if (!detail) {
          throw new HttpError(
            500,
            'ROADMAP_LOAD_FAILED',
            'Completed learning roadmap could not be loaded.',
          );
        }
        return detail;
      } catch (err) {
        let errorCode = 'ROADMAP_GENERATION_FAILED';
        let httpError: HttpError;

        if (err instanceof GeminiServiceError) {
          errorCode = err.code;
          httpError = new HttpError(err.httpStatus, err.code, err.message);
        } else if (err instanceof HttpError) {
          errorCode = err.code;
          httpError = err;
        } else if (err instanceof Error && VALIDATION_ERROR_MESSAGES.has(err.message)) {
          errorCode =
            err.message === 'PROHIBITED_RESOURCE_URL'
              ? 'INVALID_GEMINI_URL_REJECTED'
              : 'INVALID_GEMINI_OUTPUT';
          httpError = new HttpError(
            502,
            errorCode,
            err.message === 'PROHIBITED_RESOURCE_URL'
              ? 'The AI response included an unverified external link and was rejected safely. No roadmap was saved.'
              : 'Gemini returned an invalid or policy-rejected roadmap response. No roadmap was saved.',
          );
        } else {
          httpError = new HttpError(
            502,
            'ROADMAP_GENERATION_FAILED',
            'Unable to generate your learning roadmap right now. Please try again later.',
          );
        }

        try {
          const marked = await db.markRoadmapFailedAdmin({
            roadmapId,
            studentId,
            errorCode,
            modelName,
            promptInjectionFlagged: injectionFlagged,
          });
          if (!marked) {
            console.error(
              `[VidyaGuide AI] Roadmap failure transition updated 0 rows (errorCode=${errorCode})`,
            );
          }
        } catch (markErr) {
          const markCode =
            markErr && typeof markErr === 'object' && 'code' in markErr
              ? String((markErr as { code?: unknown }).code ?? 'DB_ERROR')
              : 'DB_ERROR';
          console.error(`[VidyaGuide AI] Error recording roadmap failure (code=${markCode})`);
        }

        throw httpError;
      }
    },

    async updateTaskProgress(accessToken, studentId, roadmapId, taskId, input) {
      const detail = await db.getRoadmapDetail(accessToken, studentId, roadmapId);
      if (!detail) {
        throw new HttpError(404, 'ROADMAP_NOT_FOUND', 'Learning roadmap not found.');
      }
      if (detail.status !== 'completed') {
        throw new HttpError(
          409,
          'ROADMAP_NOT_COMPLETED',
          'Progress can only be updated on completed learning roadmaps.',
        );
      }

      const taskExists = detail.tasks.some((t) => t.id === taskId);
      if (!taskExists) {
        throw new HttpError(
          404,
          'ROADMAP_TASK_NOT_FOUND',
          'Task not found in this learning roadmap.',
        );
      }

      const cleanedNote =
        typeof input.evidence_note === 'string' && input.evidence_note.trim().length > 0
          ? input.evidence_note.trim().slice(0, 500)
          : null;

      const updatedRecord = await db.upsertTaskProgress({
        accessToken,
        studentId,
        roadmapId,
        taskId,
        status: input.status,
        evidenceNote: cleanedNote,
      });

      const refreshedDetail = await db.getRoadmapDetail(accessToken, studentId, roadmapId);
      const progress = refreshedDetail
        ? computeRoadmapProgressStats(
            refreshedDetail.milestones,
            refreshedDetail.tasks,
            refreshedDetail.task_progress,
          )
        : computeRoadmapProgressStats(detail.milestones, detail.tasks, [
            ...detail.task_progress.filter((p) => p.task_id !== taskId),
            updatedRecord,
          ]);

      return {
        task_progress: updatedRecord,
        progress,
      };
    },
  };
}

export function createSupabaseRoadmapService(
  env: ServerEnvConfig,
  geminiService?: GeminiService,
): RoadmapService {
  const ai = geminiService ?? new GeminiService(env);
  const db = createSupabaseRoadmapDbAdapter(env);
  return createRoadmapService(db, {
    async generateRoadmapContent({ taskInstruction, userInput }) {
      const output = await ai.generateStructured({
        taskInstruction,
        userInput,
        inputLabel: 'roadmap_student_evidence',
        responseSchema: GEMINI_ROADMAP_JSON_SCHEMA,
        thinkingLevel: 'low',
        maxAttempts: 2,
        timeoutMs: 45_000,
      });
      return {
        text: output.text,
        model: output.model,
        injectionFlagged: output.injectionFlagged,
      };
    },
  });
}
