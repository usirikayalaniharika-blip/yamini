import type {
  CareerRecommendationItem,
  CareerRecommendationRunDetail,
  LearningRoadmapRunDetail,
  MentorContextResponse,
  MentorContextSnapshot,
  MentorEvidenceFact,
  MentorFocusTopic,
  MentorMessageRecord,
  MentorReferencedTask,
  MentorSessionDetail,
  MentorSessionStatus,
  MentorSessionSummary,
  MentorSuggestionItem,
  ResumeAnalysisRecord,
  RoadmapMilestone,
  RoadmapTask,
  RoadmapTaskProgressRecord,
  SendMentorMessageResponse,
  SkillAssessmentSummary,
  StudentCareerPreferences,
  StudentProfile,
  CreateMentorSessionRequest,
  UpdateMentorSessionRequest,
} from '../../shared/types.ts';
import {
  MENTOR_FOCUS_TOPICS,
  MENTOR_MAX_MESSAGES_PER_SESSION,
} from '../../shared/types.ts';
import type { ServerEnvConfig } from '../config/env.ts';
import { CAREER_ROLE_CATALOG, type CareerRoleCatalogEntry } from '../data/careerRoleCatalog.ts';
import { HttpError } from '../middleware/errorHandler.ts';
import { GeminiService, GeminiServiceError } from './geminiService.ts';
import {
  createScopedSupabaseClient,
  getSupabaseAdminClient,
} from './supabaseService.ts';
import {
  buildMentorContextSnapshot,
  deriveMentorSessionTitle,
  MENTOR_DISCLAIMER,
} from '../utils/mentorContext.ts';
import {
  buildMentorPromptParts,
  GEMINI_MENTOR_JSON_SCHEMA,
  parseAndValidateMentorGeminiOutput,
} from '../utils/mentorSchema.ts';

const STALE_RESPONDING_MS = 120_000;

const DEFAULT_SESSION_TITLES = new Set([
  'New Mentor Session',
  'Career Goal Discussion',
  'Technical Concept Study',
  'Programming Help',
  'Interview Preparation',
  'Project Guidance',
  'Roadmap Planning',
]);

const VALIDATION_ERROR_MESSAGES = new Set([
  'GEMINI_OUTPUT_TOO_LARGE',
  'INVALID_GEMINI_JSON',
  'INVALID_GEMINI_SCHEMA',
  'PROHIBITED_RESOURCE_URL',
  'PROHIBITED_FABRICATED_CLAIM',
  'CLAIMED_SKILL_PROMOTED_TO_VERIFIED',
]);

function isMissingTableError(code: string | undefined): boolean {
  return code === 'PGRST205' || code === '42P01';
}

function mapDbError(error: { code?: string; message?: string }, label: string): HttpError {
  const code = error.code ?? 'DB_ERROR';
  if (isMissingTableError(code)) {
    return new HttpError(
      503,
      'SCHEMA_NOT_READY',
      `Database tables for ${label} are not set up yet. Apply supabase/migrations/006_ai_mentor.sql in Supabase SQL Editor, then retry.`,
    );
  }
  if (code === '42501') {
    return new HttpError(403, 'ACCESS_DENIED', `Permission denied while accessing ${label}.`);
  }
  if (code === '23505') {
    return new HttpError(409, 'CONFLICT', `Concurrent update conflict on ${label}. Please retry.`);
  }
  if (code === '23514' || code === '22P02') {
    return new HttpError(400, 'INVALID_DATA', `Invalid data rejected for ${label}.`);
  }
  console.error(`[VidyaGuide AI] Mentor DB error on ${label}: ${code}`);
  return new HttpError(500, 'DATABASE_ERROR', `Unable to process ${label}.`);
}

function requireAdmin(env: ServerEnvConfig) {
  const admin = getSupabaseAdminClient(env);
  if (!admin) {
    throw new HttpError(
      503,
      'SERVICE_ROLE_NOT_CONFIGURED',
      'SUPABASE_SERVICE_ROLE_KEY is required on the server to persist AI Mentor messages.',
    );
  }
  return admin;
}

function normalizeSessionSummary(
  row: Record<string, unknown>,
  roleById: Map<string, CareerRoleCatalogEntry>,
): MentorSessionSummary {
  const targetRoleId =
    typeof row.target_role_id === 'string' ? row.target_role_id : null;
  return {
    id: String(row.id ?? ''),
    student_id: String(row.student_id ?? ''),
    title: String(row.title ?? 'Mentor Session'),
    focus_topic: (row.focus_topic ?? 'general') as MentorFocusTopic,
    target_role_id: targetRoleId,
    target_role_title: targetRoleId ? roleById.get(targetRoleId)?.title ?? null : null,
    linked_roadmap_id:
      typeof row.linked_roadmap_id === 'string' ? row.linked_roadmap_id : null,
    linked_recommendation_run_id:
      typeof row.linked_recommendation_run_id === 'string'
        ? row.linked_recommendation_run_id
        : null,
    status: (row.status ?? 'active') as MentorSessionStatus,
    is_responding: Boolean(row.is_responding),
    message_count: typeof row.message_count === 'number' ? row.message_count : 0,
    prompt_injection_flagged: Boolean(row.prompt_injection_flagged),
    last_message_at:
      typeof row.last_message_at === 'string' ? row.last_message_at : null,
    created_at: String(row.created_at ?? ''),
    updated_at: String(row.updated_at ?? ''),
  };
}

function normalizeMessageRow(row: Record<string, unknown>): MentorMessageRecord {
  return {
    id: String(row.id ?? ''),
    session_id: String(row.session_id ?? ''),
    student_id: String(row.student_id ?? ''),
    sequence_number: Number(row.sequence_number ?? 1),
    role: (row.role ?? 'user') as MentorMessageRecord['role'],
    content: String(row.content ?? ''),
    status: (row.status ?? 'completed') as MentorMessageRecord['status'],
    evidence_facts: Array.isArray(row.evidence_facts)
      ? (row.evidence_facts as MentorEvidenceFact[])
      : [],
    suggestions: Array.isArray(row.suggestions)
      ? (row.suggestions as MentorSuggestionItem[])
      : [],
    referenced_tasks: Array.isArray(row.referenced_tasks)
      ? (row.referenced_tasks as MentorReferencedTask[])
      : [],
    follow_up_prompts: Array.isArray(row.follow_up_prompts)
      ? (row.follow_up_prompts as string[])
      : [],
    model_name: typeof row.model_name === 'string' ? row.model_name : null,
    disclaimer: typeof row.disclaimer === 'string' ? row.disclaimer : null,
    prompt_injection_flagged: Boolean(row.prompt_injection_flagged),
    error_code: typeof row.error_code === 'string' ? row.error_code : null,
    created_at: String(row.created_at ?? ''),
  };
}

export interface MentorMessageInsertRow {
  session_id: string;
  student_id: string;
  sequence_number: number;
  role: 'user' | 'assistant';
  content: string;
  status: 'completed' | 'failed';
  evidence_facts: MentorEvidenceFact[];
  suggestions: MentorSuggestionItem[];
  referenced_tasks: MentorReferencedTask[];
  follow_up_prompts: string[];
  model_name: string | null;
  disclaimer: string | null;
  prompt_injection_flagged: boolean;
  error_code: string | null;
}

export interface MentorDbAdapter {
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
    runId: string | null,
  ): Promise<CareerRecommendationRunDetail | null>;
  getCompletedRoadmap(
    accessToken: string,
    studentId: string,
    roadmapId: string | null,
  ): Promise<LearningRoadmapRunDetail | null>;
  listSessions(
    accessToken: string,
    studentId: string,
    statusFilter?: MentorSessionStatus | 'all',
  ): Promise<MentorSessionSummary[]>;
  getSessionRow(
    accessToken: string,
    studentId: string,
    sessionId: string,
  ): Promise<(MentorSessionSummary & { context_snapshot: MentorContextSnapshot }) | null>;
  createSession(params: {
    accessToken: string;
    studentId: string;
    title: string;
    focusTopic: MentorFocusTopic;
    targetRoleId: string | null;
    linkedRoadmapId: string | null;
    linkedRecommendationRunId: string | null;
    contextSnapshot: MentorContextSnapshot;
  }): Promise<MentorSessionSummary & { context_snapshot: MentorContextSnapshot }>;
  updateSession(params: {
    accessToken: string;
    studentId: string;
    sessionId: string;
    patch: UpdateMentorSessionRequest;
  }): Promise<MentorSessionSummary | null>;
  deleteSession(accessToken: string, studentId: string, sessionId: string): Promise<boolean>;
  listSessionMessages(
    accessToken: string,
    studentId: string,
    sessionId: string,
  ): Promise<MentorMessageRecord[]>;
  acquireSessionTurnLockAdmin(params: {
    sessionId: string;
    studentId: string;
    staleBeforeIso: string;
    nowIso: string;
  }): Promise<boolean>;
  releaseSessionTurnLockAdmin(params: {
    sessionId: string;
    studentId: string;
    lockStartedAt: string;
    nextMessageCount?: number;
    lastMessageAt?: string;
    promptInjectionFlagged?: boolean;
  }): Promise<void>;
  insertMessageAdmin(row: MentorMessageInsertRow): Promise<MentorMessageRecord>;
}

export interface MentorGeminiGenerator {
  generateMentorReply(params: {
    taskInstruction: string;
    userInput: string;
  }): Promise<{ text: string; model: string; injectionFlagged: boolean }>;
}

export interface MentorService {
  getContext(accessToken: string, studentId: string): Promise<MentorContextResponse>;
  listSessions(
    accessToken: string,
    studentId: string,
    statusFilter?: MentorSessionStatus | 'all',
  ): Promise<MentorSessionSummary[]>;
  createSession(
    accessToken: string,
    studentId: string,
    input: CreateMentorSessionRequest,
  ): Promise<MentorSessionDetail>;
  getSessionDetail(
    accessToken: string,
    studentId: string,
    sessionId: string,
  ): Promise<MentorSessionDetail>;
  updateSession(
    accessToken: string,
    studentId: string,
    sessionId: string,
    patch: UpdateMentorSessionRequest,
  ): Promise<MentorSessionSummary>;
  deleteSession(accessToken: string, studentId: string, sessionId: string): Promise<void>;
  sendMessage(
    accessToken: string,
    studentId: string,
    sessionId: string,
    message: string,
  ): Promise<SendMentorMessageResponse>;
}

export function createSupabaseMentorDbAdapter(env: ServerEnvConfig): MentorDbAdapter {
  const SESSION_COLS =
    'id, student_id, title, focus_topic, target_role_id, linked_roadmap_id, linked_recommendation_run_id, status, is_responding, message_count, context_snapshot, prompt_injection_flagged, last_message_at, created_at, updated_at';
  const MESSAGE_COLS =
    'id, session_id, student_id, sequence_number, role, content, status, evidence_facts, suggestions, referenced_tasks, follow_up_prompts, model_name, disclaimer, prompt_injection_flagged, error_code, created_at';

  return {
    hasAdminClient() {
      return Boolean(env.supabaseUrl && env.supabaseServiceRoleKey);
    },

    async listActiveRoles(accessToken) {
      const supabase = createScopedSupabaseClient(env, accessToken);
      const { data, error } = await supabase
        .from('career_roles')
        .select(
          'id, title, domain, overview, required_skills, typical_responsibilities, related_assessment_skill_ids, roadmap_slug, display_order, is_active',
        )
        .eq('is_active', true)
        .order('display_order', { ascending: true });

      if (error || !data || data.length === 0) {
        return CAREER_ROLE_CATALOG.filter((r) => r.is_active);
      }
      return data.map((row) => ({
        id: String(row.id),
        title: String(row.title),
        domain: String(row.domain),
        overview: String(row.overview),
        required_skills: Array.isArray(row.required_skills) ? row.required_skills : [],
        typical_responsibilities: Array.isArray(row.typical_responsibilities)
          ? row.typical_responsibilities
          : [],
        related_assessment_skill_ids: Array.isArray(row.related_assessment_skill_ids)
          ? row.related_assessment_skill_ids
          : [],
        roadmap_slug: String(row.roadmap_slug ?? row.id),
        display_order: Number(row.display_order ?? 1),
        is_active: Boolean(row.is_active),
      })) as CareerRoleCatalogEntry[];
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
        if (isMissingTableError(error.code)) return null;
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

    async listCompletedResumeAnalyses(accessToken) {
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
      const { data, error } = await supabase.from('assessment_skills').select('id, name');
      const map = new Map<string, string>();
      if (!error && Array.isArray(data)) {
        for (const row of data) {
          map.set(String(row.id), String(row.name));
        }
      }
      return map;
    },

    async getCompletedRecommendationRun(accessToken, studentId, runId) {
      const supabase = createScopedSupabaseClient(env, accessToken);
      let query = supabase
        .from('career_recommendation_runs')
        .select(
          'id, student_id, run_number, status, expected_recommendations_count, scoring_version, model_name, disclaimer, prompt_injection_flagged, error_code, evidence_snapshot, created_at, completed_at',
        )
        .eq('student_id', studentId)
        .eq('status', 'completed');

      query = runId
        ? query.eq('id', runId)
        : query.order('completed_at', { ascending: false }).limit(1);

      const { data, error } = await query.maybeSingle();
      if (error) {
        if (isMissingTableError(error.code)) return null;
        throw mapDbError(error, 'completed career recommendations');
      }
      if (!data) return null;

      const { data: items, error: itemsError } = await supabase
        .from('career_recommendations')
        .select(
          'id, run_id, role_id, rank_order, suitability_score, evidence_score, interest_alignment_score, confidence_level, rationale, matching_skills, missing_skills, not_yet_assessed_skills, development_priorities, recommended_next_steps, roadmap_entry_key, created_at',
        )
        .eq('run_id', String(data.id))
        .order('rank_order', { ascending: true });

      if (itemsError) {
        throw mapDbError(itemsError, 'career recommendation items');
      }

      return {
        id: String(data.id),
        student_id: String(data.student_id),
        run_number: Number(data.run_number ?? 1),
        status: 'completed',
        expected_recommendations_count:
          typeof data.expected_recommendations_count === 'number'
            ? data.expected_recommendations_count
            : null,
        scoring_version: String(data.scoring_version ?? ''),
        model_name: typeof data.model_name === 'string' ? data.model_name : null,
        disclaimer: String(data.disclaimer ?? ''),
        prompt_injection_flagged: Boolean(data.prompt_injection_flagged),
        error_code: null,
        evidence_snapshot: data.evidence_snapshot as CareerRecommendationRunDetail['evidence_snapshot'],
        created_at: String(data.created_at ?? ''),
        completed_at: typeof data.completed_at === 'string' ? data.completed_at : null,
        recommendations: (items ?? []) as CareerRecommendationItem[],
      };
    },

    async getCompletedRoadmap(accessToken, studentId, roadmapId) {
      const supabase = createScopedSupabaseClient(env, accessToken);
      let query = supabase
        .from('learning_roadmaps')
        .select(
          'id, student_id, roadmap_number, target_role_id, source_recommendation_run_id, weekly_hours, duration_weeks, status, expected_milestones_count, expected_tasks_count, evidence_snapshot, planning_version, model_name, disclaimer, prompt_injection_flagged, error_code, created_at, completed_at',
        )
        .eq('student_id', studentId)
        .eq('status', 'completed');

      query = roadmapId
        ? query.eq('id', roadmapId)
        : query.order('completed_at', { ascending: false }).limit(1);

      const { data: runRow, error: runErr } = await query.maybeSingle();
      if (runErr) {
        if (isMissingTableError(runErr.code)) return null;
        throw mapDbError(runErr, 'completed learning roadmap');
      }
      if (!runRow) return null;

      const resolvedId = String(runRow.id);
      const [msRes, taskRes, progRes] = await Promise.all([
        supabase
          .from('roadmap_milestones')
          .select(
            'id, roadmap_id, milestone_number, title, objective, week_start, week_end, focus_skills, practical_project, checkpoint, completion_criteria, linked_assessment_skill_id, created_at',
          )
          .eq('roadmap_id', resolvedId)
          .order('milestone_number', { ascending: true }),
        supabase
          .from('roadmap_tasks')
          .select(
            'id, roadmap_id, milestone_id, task_key, week_number, sequence_order, title, description, task_type, estimated_hours, measurable_criteria, resource_search_terms, linked_assessment_skill_id, created_at',
          )
          .eq('roadmap_id', resolvedId)
          .order('sequence_order', { ascending: true }),
        supabase
          .from('roadmap_task_progress')
          .select(
            'id, student_id, roadmap_id, task_id, status, evidence_note, started_at, completed_at, updated_at',
          )
          .eq('student_id', studentId)
          .eq('roadmap_id', resolvedId),
      ]);

      if (msRes.error) throw mapDbError(msRes.error, 'roadmap milestones');
      if (taskRes.error) throw mapDbError(taskRes.error, 'roadmap tasks');
      if (progRes.error) throw mapDbError(progRes.error, 'roadmap task progress');

      const tasks = (taskRes.data ?? []) as RoadmapTask[];
      const milestones = (msRes.data ?? []) as RoadmapMilestone[];
      const taskProgress = (progRes.data ?? []) as RoadmapTaskProgressRecord[];
      const doneCount = taskProgress.filter((p) => p.status === 'completed').length;
      const inProgCount = taskProgress.filter((p) => p.status === 'in_progress').length;

      return {
        id: resolvedId,
        student_id: String(runRow.student_id),
        roadmap_number: Number(runRow.roadmap_number ?? 1),
        target_role_id: String(runRow.target_role_id ?? ''),
        source_recommendation_run_id:
          typeof runRow.source_recommendation_run_id === 'string'
            ? runRow.source_recommendation_run_id
            : null,
        weekly_hours: Number(runRow.weekly_hours ?? 8),
        duration_weeks: Number(runRow.duration_weeks ?? 4),
        status: 'completed',
        expected_milestones_count:
          typeof runRow.expected_milestones_count === 'number'
            ? runRow.expected_milestones_count
            : null,
        expected_tasks_count:
          typeof runRow.expected_tasks_count === 'number'
            ? runRow.expected_tasks_count
            : null,
        planning_version: String(runRow.planning_version ?? ''),
        model_name: typeof runRow.model_name === 'string' ? runRow.model_name : null,
        disclaimer: String(runRow.disclaimer ?? ''),
        prompt_injection_flagged: Boolean(runRow.prompt_injection_flagged),
        error_code: null,
        created_at: String(runRow.created_at ?? ''),
        completed_at: typeof runRow.completed_at === 'string' ? runRow.completed_at : null,
        evidence_snapshot: runRow.evidence_snapshot as LearningRoadmapRunDetail['evidence_snapshot'],
        milestones,
        tasks,
        task_progress: taskProgress,
        progress: {
          total_tasks: tasks.length,
          completed_tasks: doneCount,
          in_progress_tasks: inProgCount,
          pending_tasks: Math.max(0, tasks.length - doneCount - inProgCount),
          completion_percent:
            tasks.length > 0 ? Math.round((doneCount / tasks.length) * 100) : 0,
          completed_milestones: 0,
          total_milestones: milestones.length,
        },
      };
    },

    async listSessions(accessToken, studentId, statusFilter = 'active') {
      const supabase = createScopedSupabaseClient(env, accessToken);
      const roles = await this.listActiveRoles(accessToken);
      const roleById = new Map(roles.map((r) => [r.id, r]));

      let query = supabase
        .from('mentor_sessions')
        .select(SESSION_COLS)
        .eq('student_id', studentId)
        .order('last_message_at', { ascending: false, nullsFirst: false })
        .order('created_at', { ascending: false })
        .limit(50);

      if (statusFilter === 'active' || statusFilter === 'archived') {
        query = query.eq('status', statusFilter);
      }

      const { data, error } = await query;
      if (error) {
        throw mapDbError(error, 'AI Mentor sessions');
      }
      return (data ?? []).map((row) =>
        normalizeSessionSummary(row as Record<string, unknown>, roleById),
      );
    },

    async getSessionRow(accessToken, studentId, sessionId) {
      const supabase = createScopedSupabaseClient(env, accessToken);
      const roles = await this.listActiveRoles(accessToken);
      const roleById = new Map(roles.map((r) => [r.id, r]));

      const { data, error } = await supabase
        .from('mentor_sessions')
        .select(SESSION_COLS)
        .eq('id', sessionId)
        .eq('student_id', studentId)
        .maybeSingle();

      if (error) {
        throw mapDbError(error, 'AI Mentor session');
      }
      if (!data) return null;

      const row = data as Record<string, unknown>;
      return {
        ...normalizeSessionSummary(row, roleById),
        context_snapshot: (row.context_snapshot ?? {}) as MentorContextSnapshot,
      };
    },

    async createSession(params) {
      const supabase = createScopedSupabaseClient(env, params.accessToken);
      const roles = await this.listActiveRoles(params.accessToken);
      const roleById = new Map(roles.map((r) => [r.id, r]));

      const { data, error } = await supabase
        .from('mentor_sessions')
        .insert({
          student_id: params.studentId,
          title: params.title,
          focus_topic: params.focusTopic,
          target_role_id: params.targetRoleId,
          linked_roadmap_id: params.linkedRoadmapId,
          linked_recommendation_run_id: params.linkedRecommendationRunId,
          context_snapshot: params.contextSnapshot,
        })
        .select(SESSION_COLS)
        .single();

      if (error) {
        throw mapDbError(error, 'creating AI Mentor session');
      }
      const row = data as Record<string, unknown>;
      return {
        ...normalizeSessionSummary(row, roleById),
        context_snapshot: (row.context_snapshot ?? {}) as MentorContextSnapshot,
      };
    },

    async updateSession(params) {
      const supabase = createScopedSupabaseClient(env, params.accessToken);
      const roles = await this.listActiveRoles(params.accessToken);
      const roleById = new Map(roles.map((r) => [r.id, r]));

      const updatePayload: Record<string, unknown> = {};
      if (params.patch.title !== undefined) updatePayload.title = params.patch.title;
      if (params.patch.focus_topic !== undefined)
        updatePayload.focus_topic = params.patch.focus_topic;
      if (params.patch.status !== undefined) updatePayload.status = params.patch.status;

      const { data, error } = await supabase
        .from('mentor_sessions')
        .update(updatePayload)
        .eq('id', params.sessionId)
        .eq('student_id', params.studentId)
        .select(SESSION_COLS)
        .maybeSingle();

      if (error) {
        throw mapDbError(error, 'updating AI Mentor session');
      }
      if (!data) return null;
      return normalizeSessionSummary(data as Record<string, unknown>, roleById);
    },

    async deleteSession(accessToken, studentId, sessionId) {
      const supabase = createScopedSupabaseClient(env, accessToken);
      const { data, error } = await supabase
        .from('mentor_sessions')
        .delete()
        .eq('id', sessionId)
        .eq('student_id', studentId)
        .select('id')
        .maybeSingle();

      if (error) {
        throw mapDbError(error, 'deleting AI Mentor session');
      }
      return Boolean(data);
    },

    async listSessionMessages(accessToken, studentId, sessionId) {
      const supabase = createScopedSupabaseClient(env, accessToken);
      const { data, error } = await supabase
        .from('mentor_messages')
        .select(MESSAGE_COLS)
        .eq('session_id', sessionId)
        .eq('student_id', studentId)
        .order('sequence_number', { ascending: true })
        .limit(MENTOR_MAX_MESSAGES_PER_SESSION);

      if (error) {
        throw mapDbError(error, 'AI Mentor messages');
      }
      return (data ?? []).map((row) => normalizeMessageRow(row as Record<string, unknown>));
    },

    async acquireSessionTurnLockAdmin(params) {
      const admin = requireAdmin(env);

      // Recover stale locks first if a previous reply crashed mid-flight
      const { error: recoverError } = await admin
        .from('mentor_sessions')
        .update({ is_responding: false, responding_started_at: null })
        .eq('id', params.sessionId)
        .eq('student_id', params.studentId)
        .eq('is_responding', true)
        .lt('responding_started_at', params.staleBeforeIso);

      if (recoverError) {
        throw mapDbError(recoverError, 'recovering AI Mentor session lock');
      }

      const { data, error } = await admin
        .from('mentor_sessions')
        .update({ is_responding: true, responding_started_at: params.nowIso })
        .eq('id', params.sessionId)
        .eq('student_id', params.studentId)
        .eq('status', 'active')
        .eq('is_responding', false)
        .lte('message_count', MENTOR_MAX_MESSAGES_PER_SESSION - 2)
        .select('id')
        .maybeSingle();

      if (error) {
        throw mapDbError(error, 'AI Mentor session lock');
      }
      return Boolean(data);
    },

    async releaseSessionTurnLockAdmin(params) {
      const admin = requireAdmin(env);
      const patch: Record<string, unknown> = {
        is_responding: false,
        responding_started_at: null,
      };
      if (typeof params.nextMessageCount === 'number') {
        patch.message_count = params.nextMessageCount;
      }
      if (params.lastMessageAt) {
        patch.last_message_at = params.lastMessageAt;
      }
      if (params.promptInjectionFlagged) {
        patch.prompt_injection_flagged = true;
      }

      // Only release/update the lock if this turn still owns responding_started_at
      const { error } = await admin
        .from('mentor_sessions')
        .update(patch)
        .eq('id', params.sessionId)
        .eq('student_id', params.studentId)
        .eq('is_responding', true)
        .eq('responding_started_at', params.lockStartedAt);

      if (error) {
        console.error(`[VidyaGuide AI] Failed to release mentor lock (${error.code ?? 'DB_ERROR'})`);
      }
    },

    async insertMessageAdmin(row) {
      const admin = requireAdmin(env);
      const { data, error } = await admin
        .from('mentor_messages')
        .insert(row)
        .select(MESSAGE_COLS)
        .single();

      if (error) {
        throw mapDbError(error, 'persisting AI Mentor message');
      }
      return normalizeMessageRow(data as Record<string, unknown>);
    },
  };
}

export function createMentorService(
  db: MentorDbAdapter,
  generator: MentorGeminiGenerator,
): MentorService {
  async function assembleLiveContext(
    accessToken: string,
    studentId: string,
    options?: {
      targetRoleId?: string | null;
      linkedRoadmapId?: string | null;
      linkedRecommendationRunId?: string | null;
    },
  ): Promise<{
    roles: CareerRoleCatalogEntry[];
    context: MentorContextSnapshot;
    completedRoadmap: LearningRoadmapRunDetail | null;
    completedRecRun: CareerRecommendationRunDetail | null;
  }> {
    const [
      roles,
      profile,
      preferences,
      resumes,
      assessments,
      skillNames,
      completedRecRun,
      completedRoadmap,
    ] = await Promise.all([
      db.listActiveRoles(accessToken),
      db.getStudentProfile(accessToken, studentId),
      db.getPreferences(accessToken, studentId),
      db.listCompletedResumeAnalyses(accessToken, studentId),
      db.listCompletedSkillAssessments(accessToken, studentId),
      db.listAssessmentSkillNames(accessToken),
      db.getCompletedRecommendationRun(
        accessToken,
        studentId,
        options?.linkedRecommendationRunId ?? null,
      ),
      db.getCompletedRoadmap(accessToken, studentId, options?.linkedRoadmapId ?? null),
    ]);

    const context = buildMentorContextSnapshot({
      studentId,
      profile,
      preferences,
      roles,
      preferredTargetRoleId: options?.targetRoleId ?? null,
      completedResumeAnalyses: resumes,
      completedAssessments: assessments,
      skillNamesById: skillNames,
      completedRecommendationRun: completedRecRun,
      completedRoadmap,
    });

    return { roles, context, completedRoadmap, completedRecRun };
  }

  return {
    async getContext(accessToken, studentId) {
      const [{ roles, context, completedRoadmap, completedRecRun }, sessions] =
        await Promise.all([
          assembleLiveContext(accessToken, studentId),
          db.listSessions(accessToken, studentId, 'all').catch((err) => {
            if (err instanceof HttpError && err.code === 'SCHEMA_NOT_READY') {
              return [] as MentorSessionSummary[];
            }
            throw err;
          }),
        ]);

      return {
        roles,
        focus_topics: [...MENTOR_FOCUS_TOPICS],
        context,
        session_count: sessions.length,
        active_roadmap_id: completedRoadmap?.id ?? null,
        latest_recommendation_run_id: completedRecRun?.id ?? null,
        disclaimer: MENTOR_DISCLAIMER,
      };
    },

    async listSessions(accessToken, studentId, statusFilter = 'active') {
      return db.listSessions(accessToken, studentId, statusFilter);
    },

    async createSession(accessToken, studentId, input) {
      const { roles, context, completedRoadmap, completedRecRun } =
        await assembleLiveContext(accessToken, studentId, {
          targetRoleId: input.target_role_id ?? null,
          linkedRoadmapId: input.linked_roadmap_id ?? null,
          linkedRecommendationRunId: input.linked_recommendation_run_id ?? null,
        });

      if (input.target_role_id && !roles.some((r) => r.id === input.target_role_id)) {
        throw new HttpError(400, 'INVALID_TARGET_ROLE', 'Selected career role is not available.');
      }
      if (input.linked_roadmap_id && !completedRoadmap) {
        throw new HttpError(
          404,
          'LINKED_ROADMAP_NOT_FOUND',
          'Linked completed learning roadmap was not found.',
        );
      }
      if (input.linked_recommendation_run_id && !completedRecRun) {
        throw new HttpError(
          404,
          'LINKED_RECOMMENDATION_NOT_FOUND',
          'Linked completed career recommendation run was not found.',
        );
      }

      const focusTopic = input.focus_topic ?? 'general';
      const title =
        input.title?.trim() || deriveMentorSessionTitle('', focusTopic);

      const session = await db.createSession({
        accessToken,
        studentId,
        title,
        focusTopic,
        targetRoleId: input.target_role_id ?? context.target_role_id ?? null,
        linkedRoadmapId: input.linked_roadmap_id ?? completedRoadmap?.id ?? null,
        linkedRecommendationRunId:
          input.linked_recommendation_run_id ?? completedRecRun?.id ?? null,
        contextSnapshot: context,
      });

      return {
        ...session,
        messages: [],
        live_context: context,
      };
    },

    async getSessionDetail(accessToken, studentId, sessionId) {
      const session = await db.getSessionRow(accessToken, studentId, sessionId);
      if (!session) {
        throw new HttpError(404, 'MENTOR_SESSION_NOT_FOUND', 'Mentor session not found.');
      }

      const [messages, live] = await Promise.all([
        db.listSessionMessages(accessToken, studentId, sessionId),
        assembleLiveContext(accessToken, studentId, {
          targetRoleId: session.target_role_id,
          linkedRoadmapId: session.linked_roadmap_id,
          linkedRecommendationRunId: session.linked_recommendation_run_id,
        }),
      ]);

      return {
        ...session,
        messages,
        live_context: live.context,
      };
    },

    async updateSession(accessToken, studentId, sessionId, patch) {
      const updated = await db.updateSession({
        accessToken,
        studentId,
        sessionId,
        patch,
      });
      if (!updated) {
        throw new HttpError(404, 'MENTOR_SESSION_NOT_FOUND', 'Mentor session not found.');
      }
      return updated;
    },

    async deleteSession(accessToken, studentId, sessionId) {
      const deleted = await db.deleteSession(accessToken, studentId, sessionId);
      if (!deleted) {
        throw new HttpError(404, 'MENTOR_SESSION_NOT_FOUND', 'Mentor session not found.');
      }
    },

    async sendMessage(accessToken, studentId, sessionId, message) {
      if (!db.hasAdminClient()) {
        throw new HttpError(
          503,
          'SERVICE_ROLE_NOT_CONFIGURED',
          'SUPABASE_SERVICE_ROLE_KEY is required on the server to process AI Mentor messages.',
        );
      }

      // Independent ownership check via caller's RLS-scoped JWT first
      const session = await db.getSessionRow(accessToken, studentId, sessionId);
      if (!session) {
        throw new HttpError(404, 'MENTOR_SESSION_NOT_FOUND', 'Mentor session not found.');
      }
      if (session.status === 'archived') {
        throw new HttpError(
          409,
          'SESSION_ARCHIVED',
          'This session is archived. Restore it before sending new messages.',
        );
      }
      if (session.message_count + 2 > MENTOR_MAX_MESSAGES_PER_SESSION) {
        throw new HttpError(
          409,
          'SESSION_LIMIT_REACHED',
          'This conversation reached the maximum message limit. Start a new mentor session to continue.',
        );
      }

      const nowMs = Date.now();
      const lockStartedAt = new Date(nowMs).toISOString();
      const acquired = await db.acquireSessionTurnLockAdmin({
        sessionId,
        studentId,
        staleBeforeIso: new Date(nowMs - STALE_RESPONDING_MS).toISOString(),
        nowIso: lockStartedAt,
      });
      if (!acquired) {
        throw new HttpError(
          409,
          'MENTOR_BUSY',
          'The mentor is already replying in this session, or this session is archived or full. Please refresh and try again.',
        );
      }

      let nextMessageCount = session.message_count;
      let lastMessageAt = session.last_message_at ?? undefined;
      let anyInjectionFlagged = session.prompt_injection_flagged;

      try {
        const [existingMessages, live] = await Promise.all([
          db.listSessionMessages(accessToken, studentId, sessionId),
          assembleLiveContext(accessToken, studentId, {
            targetRoleId: session.target_role_id,
            linkedRoadmapId: session.linked_roadmap_id,
            linkedRecommendationRunId: session.linked_recommendation_run_id,
          }),
        ]);

        const maxSeq = existingMessages.reduce(
          (max, m) => (m.sequence_number > max ? m.sequence_number : max),
          0,
        );
        const userSeq = maxSeq + 1;
        const assistantSeq = maxSeq + 2;

        if (assistantSeq > MENTOR_MAX_MESSAGES_PER_SESSION) {
          throw new HttpError(
            409,
            'SESSION_LIMIT_REACHED',
            'This conversation reached the maximum message limit. Start a new mentor session to continue.',
          );
        }

        const promptParts = buildMentorPromptParts({
          focusTopic: session.focus_topic,
          context: live.context,
          recentMessages: existingMessages,
          studentMessage: message,
        });
        const turnInjectionFlagged =
          Boolean(live.context.resume_analysis?.prompt_injection_flagged) ||
          promptParts.injectionDetected;
        anyInjectionFlagged = anyInjectionFlagged || turnInjectionFlagged;

        // Persist student's message first
        const userMessage = await db.insertMessageAdmin({
          session_id: sessionId,
          student_id: studentId,
          sequence_number: userSeq,
          role: 'user',
          content: message.trim(),
          status: 'completed',
          evidence_facts: [],
          suggestions: [],
          referenced_tasks: [],
          follow_up_prompts: [],
          model_name: null,
          disclaimer: null,
          prompt_injection_flagged: promptParts.injectionDetected,
          error_code: null,
        });
        nextMessageCount = userSeq;
        lastMessageAt = userMessage.created_at;

        // Call Gemini and strictly validate output
        let assistantMessage: MentorMessageRecord;
        try {
          const aiOutput = await generator.generateMentorReply({
            taskInstruction: promptParts.taskInstruction,
            userInput: promptParts.userInput,
          });
          anyInjectionFlagged = anyInjectionFlagged || aiOutput.injectionFlagged;

          const { parsed, verifiedTasks } = parseAndValidateMentorGeminiOutput(
            aiOutput.text,
            live.context,
          );

          assistantMessage = await db.insertMessageAdmin({
            session_id: sessionId,
            student_id: studentId,
            sequence_number: assistantSeq,
            role: 'assistant',
            content: parsed.reply,
            status: 'completed',
            evidence_facts: parsed.evidence_facts,
            suggestions: parsed.suggestions,
            referenced_tasks: verifiedTasks,
            follow_up_prompts: parsed.follow_up_prompts,
            model_name: aiOutput.model,
            disclaimer: MENTOR_DISCLAIMER,
            prompt_injection_flagged: turnInjectionFlagged || aiOutput.injectionFlagged,
            error_code: null,
          });
        } catch (err) {
          let errorCode = 'MENTOR_REPLY_FAILED';
          let safeContent =
            'I could not generate a verified reply right now. No fabricated guidance was saved—please try again.';
          let modelName: string | null = null;

          if (err instanceof GeminiServiceError) {
            errorCode = err.code;
            safeContent = err.message;
          } else if (err instanceof Error && VALIDATION_ERROR_MESSAGES.has(err.message)) {
            errorCode =
              err.message === 'PROHIBITED_RESOURCE_URL'
                ? 'INVALID_GEMINI_URL_REJECTED'
                : 'INVALID_GEMINI_OUTPUT';
            safeContent =
              err.message === 'PROHIBITED_RESOURCE_URL'
                ? 'The draft response contained an unverified external link and was blocked safely. Please retry.'
                : 'The draft response failed strict safety and schema checks. Please rephrase or retry.';
          }

          assistantMessage = await db.insertMessageAdmin({
            session_id: sessionId,
            student_id: studentId,
            sequence_number: assistantSeq,
            role: 'assistant',
            content: safeContent,
            status: 'failed',
            evidence_facts: [],
            suggestions: [],
            referenced_tasks: [],
            follow_up_prompts: [],
            model_name: modelName,
            disclaimer: MENTOR_DISCLAIMER,
            prompt_injection_flagged: turnInjectionFlagged,
            error_code: errorCode,
          });
        }

        nextMessageCount = assistantSeq;
        lastMessageAt = assistantMessage.created_at;

        // Auto-title brand new sessions that used an exact default placeholder
        let resolvedTitle = session.title;
        if (maxSeq === 0 && DEFAULT_SESSION_TITLES.has(session.title)) {
          const autoTitle = deriveMentorSessionTitle(message, session.focus_topic);
          await db
            .updateSession({
              accessToken,
              studentId,
              sessionId,
              patch: { title: autoTitle },
            })
            .then((updated) => {
              if (updated?.title) resolvedTitle = updated.title;
            })
            .catch(() => {});
        }

        const updatedSession: MentorSessionSummary = {
          id: session.id,
          student_id: session.student_id,
          title: resolvedTitle,
          focus_topic: session.focus_topic,
          target_role_id: session.target_role_id,
          target_role_title: session.target_role_title,
          linked_roadmap_id: session.linked_roadmap_id,
          linked_recommendation_run_id: session.linked_recommendation_run_id,
          status: session.status,
          is_responding: false,
          message_count: nextMessageCount,
          prompt_injection_flagged: anyInjectionFlagged,
          last_message_at: lastMessageAt ?? session.last_message_at,
          created_at: session.created_at,
          updated_at: new Date().toISOString(),
        };

        return {
          session: updatedSession,
          user_message: userMessage,
          assistant_message: assistantMessage,
          live_context: live.context,
        };
      } finally {
        await db.releaseSessionTurnLockAdmin({
          sessionId,
          studentId,
          lockStartedAt,
          nextMessageCount,
          lastMessageAt,
          promptInjectionFlagged: anyInjectionFlagged,
        });
      }
    },
  };
}

export function createSupabaseMentorService(
  env: ServerEnvConfig,
  geminiService?: GeminiService,
): MentorService {
  const ai = geminiService ?? new GeminiService(env);
  const db = createSupabaseMentorDbAdapter(env);
  return createMentorService(db, {
    async generateMentorReply({ taskInstruction, userInput }) {
      const output = await ai.generateStructured({
        taskInstruction,
        userInput,
        inputLabel: 'mentor_student_message',
        responseSchema: GEMINI_MENTOR_JSON_SCHEMA,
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
