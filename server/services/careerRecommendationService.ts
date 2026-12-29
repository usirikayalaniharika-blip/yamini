import type { ServerEnvConfig } from '../config/env.ts';
import { HttpError } from '../middleware/errorHandler.ts';
import {
  CAREER_ROLE_CATALOG,
  stripRoleToPublicRecord,
  type CareerRoleCatalogEntry,
} from '../data/careerRoleCatalog.ts';
import {
  GeminiService,
  GeminiServiceError,
} from './geminiService.ts';
import {
  createScopedSupabaseClient,
  getSupabaseAdminClient,
} from './supabaseService.ts';
import {
  buildCareerEvidenceSnapshot,
  CAREER_DISCLAIMER,
  DEFAULT_MAX_RECOMMENDATIONS,
  scoreRolesDeterministically,
  SCORING_VERSION,
} from '../utils/careerScoring.ts';
import {
  buildCareerRecommendationPromptParts,
  GEMINI_CAREER_JSON_SCHEMA,
  parseAndValidateCareerGeminiOutput,
} from '../utils/careerSchema.ts';
import type {
  CareerEvidenceSnapshot,
  CareerProfileResponse,
  CareerRecommendationItem,
  CareerRecommendationRunDetail,
  CareerRecommendationRunSummary,
  CareerRoleRecord,
  ResumeAnalysisRecord,
  SkillAssessmentSummary,
  StudentCareerPreferences,
  StudentProfile,
  UpdateCareerPreferencesRequest,
} from '../../shared/types.ts';

const MAX_RUN_NUMBER_RETRIES = 4;
const STALE_PROCESSING_MS = 2 * 60_000;

export interface CareerRecommendationInsertRow {
  run_id: string;
  role_id: string;
  rank_order: number;
  suitability_score: number;
  evidence_score: number;
  interest_alignment_score: number;
  confidence_level: 'low' | 'medium' | 'high';
  rationale: string;
  matching_skills: CareerRecommendationItem['matching_skills'];
  missing_skills: CareerRecommendationItem['missing_skills'];
  not_yet_assessed_skills: CareerRecommendationItem['not_yet_assessed_skills'];
  development_priorities: CareerRecommendationItem['development_priorities'];
  recommended_next_steps: CareerRecommendationItem['recommended_next_steps'];
  roadmap_entry_key: string;
}

export interface CareerDbError {
  code?: string;
  message?: string;
}

export interface CareerDbAdapter {
  hasAdminClient(): boolean;
  listActiveRoles(accessToken: string): Promise<CareerRoleCatalogEntry[]>;
  getStudentProfile(accessToken: string, studentId: string): Promise<StudentProfile | null>;
  getPreferences(accessToken: string, studentId: string): Promise<StudentCareerPreferences | null>;
  upsertPreferences(
    accessToken: string,
    studentId: string,
    input: UpdateCareerPreferencesRequest,
  ): Promise<StudentCareerPreferences>;
  listCompletedResumeAnalyses(
    accessToken: string,
    studentId: string,
  ): Promise<ResumeAnalysisRecord[]>;
  listCompletedSkillAssessments(
    accessToken: string,
    studentId: string,
  ): Promise<SkillAssessmentSummary[]>;
  listAssessmentSkillNames(accessToken: string): Promise<Map<string, string>>;
  listRuns(accessToken: string, studentId: string): Promise<CareerRecommendationRunSummary[]>;
  getRunDetail(
    accessToken: string,
    studentId: string,
    runId: string,
  ): Promise<CareerRecommendationRunDetail | null>;
  getMaxRunNumberAdmin(studentId: string): Promise<number>;
  recoverStaleActiveRunsAdmin(studentId: string, staleBeforeIso: string): Promise<number>;
  hasRecentProcessingRunAdmin(studentId: string, sinceIso: string): Promise<boolean>;
  createPendingRunAdmin(params: {
    studentId: string;
    runNumber: number;
    evidenceSnapshot: CareerEvidenceSnapshot;
    scoringVersion: string;
    disclaimer: string;
  }): Promise<CareerRecommendationRunSummary>;
  markRunProcessingAdmin(params: {
    runId: string;
    studentId: string;
    expectedRecommendationsCount: number;
    promptInjectionFlagged: boolean;
  }): Promise<void>;
  insertRecommendationsAdmin(rows: CareerRecommendationInsertRow[]): Promise<number>;
  markRunCompletedAdmin(params: {
    runId: string;
    studentId: string;
    modelName: string;
    promptInjectionFlagged: boolean;
  }): Promise<void>;
  markRunFailedAdmin(params: {
    runId: string;
    studentId: string;
    errorCode: string;
    modelName?: string | null;
    promptInjectionFlagged?: boolean;
  }): Promise<boolean>;
}

export interface CareerGeminiGenerator {
  generateQualitativeNarrative(params: {
    taskInstruction: string;
    userInput: string;
  }): Promise<{ text: string; model: string; injectionFlagged: boolean }>;
}

export interface CareerRecommendationService {
  listRoles(accessToken: string): Promise<CareerRoleRecord[]>;
  getProfile(accessToken: string, studentId: string): Promise<CareerProfileResponse>;
  updatePreferences(
    accessToken: string,
    studentId: string,
    input: UpdateCareerPreferencesRequest,
  ): Promise<StudentCareerPreferences>;
  listRuns(accessToken: string, studentId: string): Promise<CareerRecommendationRunSummary[]>;
  getRunDetail(
    accessToken: string,
    studentId: string,
    runId: string,
  ): Promise<CareerRecommendationRunDetail>;
  generateRecommendations(
    accessToken: string,
    studentId: string,
    options?: { max_recommendations?: number },
  ): Promise<CareerRecommendationRunDetail>;
}

function emptyPreferences(studentId: string): StudentCareerPreferences {
  return {
    student_id: studentId,
    career_interests: [],
    preferred_domains: [],
    target_role_ids: [],
    updated_at: null,
  };
}

function isMissingTableError(code: string | undefined): boolean {
  return code === 'PGRST205' || code === '42P01';
}

function mapDbError(error: CareerDbError, context: string): HttpError {
  const code = error.code ?? 'DB_ERROR';

  if (isMissingTableError(code)) {
    return new HttpError(
      503,
      'SCHEMA_NOT_READY',
      'Career Recommendation tables are not yet present in Supabase. Review and apply supabase/migrations/004_career_recommendations.sql first.',
    );
  }
  if (code === '42501') {
    return new HttpError(403, 'ACCESS_DENIED', 'Access denied by database policy.');
  }
  if (code === '23505') {
    return new HttpError(
      409,
      'RECOMMENDATION_CONFLICT',
      'A concurrent recommendation request conflicted. Please retry.',
    );
  }
  if (code === '23514' || code === '22023') {
    return new HttpError(400, 'INVALID_CAREER_DATA', `Invalid data for ${context}.`);
  }

  return new HttpError(500, 'DATABASE_ERROR', `Unable to complete ${context}.`);
}

function requireAdmin(env: ServerEnvConfig) {
  const admin = getSupabaseAdminClient(env);
  if (!admin) {
    throw new HttpError(
      503,
      'SERVICE_ROLE_NOT_CONFIGURED',
      'SUPABASE_SERVICE_ROLE_KEY is required on the server to persist career recommendation runs.',
    );
  }
  return admin;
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

function normalizeRunSummary(row: Record<string, unknown>): CareerRecommendationRunSummary {
  return {
    id: String(row.id ?? ''),
    student_id: String(row.student_id ?? ''),
    run_number: Number(row.run_number ?? 1),
    status: row.status as CareerRecommendationRunSummary['status'],
    expected_recommendations_count:
      typeof row.expected_recommendations_count === 'number'
        ? row.expected_recommendations_count
        : null,
    scoring_version: String(row.scoring_version ?? SCORING_VERSION),
    model_name: typeof row.model_name === 'string' ? row.model_name : null,
    disclaimer: String(row.disclaimer ?? CAREER_DISCLAIMER),
    prompt_injection_flagged: Boolean(row.prompt_injection_flagged),
    error_code: typeof row.error_code === 'string' ? row.error_code : null,
    created_at: String(row.created_at ?? ''),
    completed_at: typeof row.completed_at === 'string' ? row.completed_at : null,
  };
}

function normalizeRecommendationRow(
  row: Record<string, unknown>,
  roleById: Map<string, CareerRoleCatalogEntry>,
): CareerRecommendationItem {
  const roleId = String(row.role_id ?? '');
  const role = roleById.get(roleId);
  return {
    id: String(row.id ?? ''),
    run_id: String(row.run_id ?? ''),
    role_id: roleId,
    role_title: role?.title,
    role_domain: role?.domain,
    role_overview: role?.overview,
    required_skills: role?.required_skills,
    rank_order: Number(row.rank_order ?? 1),
    suitability_score: Number(row.suitability_score ?? 0),
    evidence_score: Number(row.evidence_score ?? 0),
    interest_alignment_score: Number(row.interest_alignment_score ?? 0),
    confidence_level: row.confidence_level as CareerRecommendationItem['confidence_level'],
    rationale: String(row.rationale ?? ''),
    matching_skills: Array.isArray(row.matching_skills)
      ? (row.matching_skills as CareerRecommendationItem['matching_skills'])
      : [],
    missing_skills: Array.isArray(row.missing_skills)
      ? (row.missing_skills as CareerRecommendationItem['missing_skills'])
      : [],
    not_yet_assessed_skills: Array.isArray(row.not_yet_assessed_skills)
      ? (row.not_yet_assessed_skills as CareerRecommendationItem['not_yet_assessed_skills'])
      : [],
    development_priorities: Array.isArray(row.development_priorities)
      ? (row.development_priorities as CareerRecommendationItem['development_priorities'])
      : [],
    recommended_next_steps: Array.isArray(row.recommended_next_steps)
      ? (row.recommended_next_steps as string[])
      : [],
    roadmap_entry_key: String(row.roadmap_entry_key ?? role?.roadmap_slug ?? roleId),
    created_at: String(row.created_at ?? ''),
  };
}

export interface MinimalQueryBuilder {
  select(columns: string): MinimalQueryBuilder;
  insert(values: Record<string, unknown>): MinimalQueryBuilder;
  update(values: Record<string, unknown>): MinimalQueryBuilder;
  eq(column: string, value: unknown): MinimalQueryBuilder;
  in(column: string, values: unknown[]): MinimalQueryBuilder;
  maybeSingle(): Promise<{ data: Record<string, unknown> | null; error: CareerDbError | null }>;
  single(): Promise<{ data: Record<string, unknown> | null; error: CareerDbError | null }>;
}

export interface MinimalSupabaseClient {
  from(table: string): MinimalQueryBuilder;
}

export function isActiveRunUniqueConflict(message: string): boolean {
  return message.includes('uq_career_runs_one_active_per_student');
}

function normalizePreferencesRow(row: Record<string, unknown>): StudentCareerPreferences {
  return {
    student_id: String(row.student_id),
    career_interests: Array.isArray(row.career_interests) ? (row.career_interests as string[]) : [],
    preferred_domains: Array.isArray(row.preferred_domains) ? (row.preferred_domains as string[]) : [],
    target_role_ids: Array.isArray(row.target_role_ids) ? (row.target_role_ids as string[]) : [],
    updated_at: typeof row.updated_at === 'string' ? row.updated_at : null,
  };
}

/**
 * Column-grant-safe save for student_career_preferences.
 * Never includes student_id in UPDATE payloads so PostgreSQL's column-level
 * UPDATE grant (career_interests, preferred_domains, target_role_ids) succeeds.
 * Safely retries as UPDATE if two first-time INSERTs collide (23505).
 */
export async function savePreferencesWithClient(
  client: MinimalSupabaseClient,
  studentId: string,
  input: UpdateCareerPreferencesRequest,
): Promise<StudentCareerPreferences> {
  const selectCols = 'student_id, career_interests, preferred_domains, target_role_ids, updated_at';
  const updatePayload = {
    career_interests: input.career_interests,
    preferred_domains: input.preferred_domains,
    target_role_ids: input.target_role_ids,
  };

  const performUpdate = async (): Promise<StudentCareerPreferences> => {
    const { data, error } = await client
      .from('student_career_preferences')
      .update(updatePayload)
      .eq('student_id', studentId)
      .select(selectCols)
      .maybeSingle();

    if (error) {
      throw mapDbError(error, 'career preferences update');
    }
    if (!data) {
      throw new HttpError(
        409,
        'PREFERENCES_CONFLICT',
        'Your career preferences changed concurrently. Please try saving again.',
      );
    }
    return normalizePreferencesRow(data);
  };

  const { data: existing, error: lookupError } = await client
    .from('student_career_preferences')
    .select('student_id')
    .eq('student_id', studentId)
    .maybeSingle();

  if (lookupError) {
    throw mapDbError(lookupError, 'career preferences lookup');
  }

  if (existing) {
    return performUpdate();
  }

  const { data: inserted, error: insertError } = await client
    .from('student_career_preferences')
    .insert({
      student_id: studentId,
      ...updatePayload,
    })
    .select(selectCols)
    .single();

  if (insertError) {
    if (insertError.code === '23505') {
      // Concurrent first-time insert won the race — update existing row WITHOUT student_id
      return performUpdate();
    }
    throw mapDbError(insertError, 'career preferences insert');
  }

  if (!inserted) {
    throw new HttpError(500, 'DATABASE_ERROR', 'Unable to save your career preferences.');
  }
  return normalizePreferencesRow(inserted);
}

/**
 * Transitions a run from pending -> processing and verifies exactly 1 row updated.
 */
export async function markRunProcessingWithClient(
  client: MinimalSupabaseClient,
  params: {
    runId: string;
    studentId: string;
    expectedRecommendationsCount: number;
    promptInjectionFlagged: boolean;
  },
): Promise<void> {
  const { data, error } = await client
    .from('career_recommendation_runs')
    .update({
      status: 'processing',
      expected_recommendations_count: params.expectedRecommendationsCount,
      prompt_injection_flagged: params.promptInjectionFlagged,
    })
    .eq('id', params.runId)
    .eq('student_id', params.studentId)
    .eq('status', 'pending')
    .select('id')
    .maybeSingle();

  if (error) {
    throw mapDbError(error, 'run processing transition');
  }
  if (!data) {
    throw new HttpError(
      409,
      'INVALID_RUN_TRANSITION',
      'Unable to transition recommendation run into processing state.',
    );
  }
}

/**
 * Transitions a run from processing -> completed and verifies exactly 1 row updated.
 */
export async function markRunCompletedWithClient(
  client: MinimalSupabaseClient,
  params: {
    runId: string;
    studentId: string;
    modelName: string;
    promptInjectionFlagged: boolean;
  },
): Promise<void> {
  const { data, error } = await client
    .from('career_recommendation_runs')
    .update({
      status: 'completed',
      model_name: params.modelName,
      prompt_injection_flagged: params.promptInjectionFlagged,
      completed_at: new Date().toISOString(),
    })
    .eq('id', params.runId)
    .eq('student_id', params.studentId)
    .eq('status', 'processing')
    .select('id')
    .maybeSingle();

  if (error) {
    throw mapDbError(error, 'run completion');
  }
  if (!data) {
    throw new HttpError(
      409,
      'INVALID_RUN_TRANSITION',
      'Unable to finalize recommendation run completion.',
    );
  }
}

/**
 * Marks a pending/processing run as failed, inspecting both { error } and updated row.
 * Logs safe error codes only (no secrets or student PII).
 */
export async function markRunFailedWithClient(
  client: MinimalSupabaseClient,
  params: {
    runId: string;
    studentId: string;
    errorCode: string;
    modelName?: string | null;
    promptInjectionFlagged?: boolean;
  },
): Promise<boolean> {
  const { data, error } = await client
    .from('career_recommendation_runs')
    .update({
      status: 'failed',
      error_code: params.errorCode.slice(0, 80),
      model_name: params.modelName ?? null,
      prompt_injection_flagged: Boolean(params.promptInjectionFlagged),
      completed_at: new Date().toISOString(),
    })
    .eq('id', params.runId)
    .eq('student_id', params.studentId)
    .in('status', ['pending', 'processing'])
    .select('id')
    .maybeSingle();

  if (error) {
    console.error(
      `[VidyaGuide AI] Failed to record career run failure status (db_code=${error.code ?? 'DB_ERROR'})`,
    );
    throw mapDbError(error, 'recording failed run status');
  }

  return Boolean(data);
}

export function createSupabaseCareerDbAdapter(env: ServerEnvConfig): CareerDbAdapter {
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
        if (isMissingTableError(error.code)) {
          throw mapDbError(error, 'career roles');
        }
        throw mapDbError(error, 'career roles');
      }

      if (!data || data.length === 0) {
        return [];
      }

      return data.map((row) => normalizeRoleRow(row as Record<string, unknown>));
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

    async upsertPreferences(accessToken, studentId, input) {
      const supabase = createScopedSupabaseClient(env, accessToken);
      return savePreferencesWithClient(
        supabase as unknown as MinimalSupabaseClient,
        studentId,
        input,
      );
    },

    async listCompletedResumeAnalyses(accessToken, _studentId) {
      const supabase = createScopedSupabaseClient(env, accessToken);
      // RLS scopes resume_analyses strictly to auth.uid()'s own resumes.
      const { data, error } = await supabase
        .from('resume_analyses')
        .select(
          'id, resume_version_id, analysis_number, career_role, status, quality_score, alignment_score, extracted_data, suggestions, error_code, created_at, completed_at',
        )
        .eq('status', 'completed')
        .order('completed_at', { ascending: false })
        .limit(5);

      if (error) {
        if (isMissingTableError(error.code)) {
          return [];
        }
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
        if (isMissingTableError(error.code)) {
          return [];
        }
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

    async listRuns(accessToken, studentId) {
      const supabase = createScopedSupabaseClient(env, accessToken);
      const { data, error } = await supabase
        .from('career_recommendation_runs')
        .select(
          'id, student_id, run_number, status, expected_recommendations_count, scoring_version, model_name, disclaimer, prompt_injection_flagged, error_code, created_at, completed_at',
        )
        .eq('student_id', studentId)
        .order('run_number', { ascending: false })
        .limit(25);

      if (error) {
        throw mapDbError(error, 'career recommendation history');
      }

      return (data ?? []).map((row) => normalizeRunSummary(row as Record<string, unknown>));
    },

    async getRunDetail(accessToken, studentId, runId) {
      const supabase = createScopedSupabaseClient(env, accessToken);
      const { data: runRow, error: runErr } = await supabase
        .from('career_recommendation_runs')
        .select(
          'id, student_id, run_number, status, expected_recommendations_count, evidence_snapshot, scoring_version, model_name, disclaimer, prompt_injection_flagged, error_code, created_at, completed_at',
        )
        .eq('id', runId)
        .eq('student_id', studentId)
        .maybeSingle();

      if (runErr) {
        throw mapDbError(runErr, 'career recommendation run');
      }
      if (!runRow) return null;

      const summary = normalizeRunSummary(runRow as Record<string, unknown>);
      const roles = await this.listActiveRoles(accessToken);
      const roleById = new Map(roles.map((r) => [r.id, r]));

      let recommendations: CareerRecommendationItem[] = [];
      // Privacy/integrity: only expose child recommendations for completed runs
      if (summary.status === 'completed') {
        const { data: recRows, error: recErr } = await supabase
          .from('career_recommendations')
          .select(
            'id, run_id, role_id, rank_order, suitability_score, evidence_score, interest_alignment_score, confidence_level, rationale, matching_skills, missing_skills, not_yet_assessed_skills, development_priorities, recommended_next_steps, roadmap_entry_key, created_at',
          )
          .eq('run_id', runId)
          .order('rank_order', { ascending: true });

        if (recErr) {
          throw mapDbError(recErr, 'career recommendation items');
        }
        recommendations = (recRows ?? []).map((row) =>
          normalizeRecommendationRow(row as Record<string, unknown>, roleById),
        );
      }

      return {
        ...summary,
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
        }) as CareerEvidenceSnapshot,
        recommendations,
      };
    },

    async getMaxRunNumberAdmin(studentId) {
      const admin = requireAdmin(env);
      const { data, error } = await admin
        .from('career_recommendation_runs')
        .select('run_number')
        .eq('student_id', studentId)
        .order('run_number', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (error) {
        throw mapDbError(error, 'run number allocation');
      }
      return typeof data?.run_number === 'number' ? data.run_number : 0;
    },

    async recoverStaleActiveRunsAdmin(studentId, staleBeforeIso) {
      const admin = requireAdmin(env);
      const { data, error } = await admin
        .from('career_recommendation_runs')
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
        console.error(
          `[VidyaGuide AI] Failed to recover stale career runs: ${error.code ?? 'DB_ERROR'}`,
        );
        throw mapDbError(error, 'stale run recovery');
      }
      return Array.isArray(data) ? data.length : 0;
    },

    async hasRecentProcessingRunAdmin(studentId, sinceIso) {
      const admin = requireAdmin(env);
      const { data, error } = await admin
        .from('career_recommendation_runs')
        .select('id')
        .eq('student_id', studentId)
        .in('status', ['pending', 'processing'])
        .gte('created_at', sinceIso)
        .limit(1);

      if (error) {
        throw mapDbError(error, 'active run check');
      }
      return Boolean(data && data.length > 0);
    },

    async createPendingRunAdmin(params) {
      const admin = requireAdmin(env);
      const { data, error } = await admin
        .from('career_recommendation_runs')
        .insert({
          student_id: params.studentId,
          run_number: params.runNumber,
          status: 'pending',
          evidence_snapshot: params.evidenceSnapshot,
          scoring_version: params.scoringVersion,
          disclaimer: params.disclaimer,
        })
        .select(
          'id, student_id, run_number, status, expected_recommendations_count, scoring_version, model_name, disclaimer, prompt_injection_flagged, error_code, created_at, completed_at',
        )
        .single();

      if (error) {
        const err = new Error(error.message ?? 'Insert pending run failed') as Error & {
          code?: string;
        };
        err.code = error.code;
        throw err;
      }

      return normalizeRunSummary(data as Record<string, unknown>);
    },

    async markRunProcessingAdmin(params) {
      const admin = requireAdmin(env);
      await markRunProcessingWithClient(admin as unknown as MinimalSupabaseClient, params);
    },

    async insertRecommendationsAdmin(rows) {
      const admin = requireAdmin(env);
      const { data, error } = await admin
        .from('career_recommendations')
        .insert(rows)
        .select('id');

      if (error) {
        throw mapDbError(error, 'recommendation persistence');
      }
      return Array.isArray(data) ? data.length : 0;
    },

    async markRunCompletedAdmin(params) {
      const admin = requireAdmin(env);
      await markRunCompletedWithClient(admin as unknown as MinimalSupabaseClient, params);
    },

    async markRunFailedAdmin(params) {
      const admin = requireAdmin(env);
      return markRunFailedWithClient(admin as unknown as MinimalSupabaseClient, params);
    },
  };
}

export function createCareerRecommendationService(
  db: CareerDbAdapter,
  generator: CareerGeminiGenerator,
): CareerRecommendationService {
  return {
    async listRoles(accessToken) {
      const roles = await db.listActiveRoles(accessToken);
      return roles.map(stripRoleToPublicRecord);
    },

    async getProfile(accessToken, studentId) {
      const [profile, preferencesRow, completedResumes, completedAssessments, skillNames] =
        await Promise.all([
          db.getStudentProfile(accessToken, studentId),
          db.getPreferences(accessToken, studentId),
          db.listCompletedResumeAnalyses(accessToken, studentId),
          db.listCompletedSkillAssessments(accessToken, studentId),
          db.listAssessmentSkillNames(accessToken),
        ]);

      const preferences = preferencesRow ?? emptyPreferences(studentId);
      const { snapshot } = buildCareerEvidenceSnapshot({
        profile,
        preferences,
        completedResumeAnalyses: completedResumes,
        completedAssessments,
        skillNamesById: skillNames,
      });

      return {
        profile,
        preferences,
        evidence: snapshot,
        scoring_version: SCORING_VERSION,
        disclaimer: CAREER_DISCLAIMER,
      };
    },

    async updatePreferences(accessToken, studentId, input) {
      const profile = await db.getStudentProfile(accessToken, studentId);
      if (!profile) {
        throw new HttpError(
          404,
          'PROFILE_NOT_FOUND',
          'Complete your student profile before saving career preferences.',
        );
      }

      if (input.target_role_ids.length > 0) {
        const activeRoles = await db.listActiveRoles(accessToken);
        const validIds = new Set(activeRoles.map((r) => r.id));
        const unknown = input.target_role_ids.filter((id) => !validIds.has(id));
        if (unknown.length > 0) {
          throw new HttpError(
            400,
            'INVALID_TARGET_ROLE',
            'One or more selected target roles are not available.',
          );
        }
      }

      return db.upsertPreferences(accessToken, studentId, input);
    },

    async listRuns(accessToken, studentId) {
      return db.listRuns(accessToken, studentId);
    },

    async getRunDetail(accessToken, studentId, runId) {
      const detail = await db.getRunDetail(accessToken, studentId, runId);
      if (!detail) {
        throw new HttpError(
          404,
          'RECOMMENDATION_RUN_NOT_FOUND',
          'Career recommendation run not found.',
        );
      }
      return detail;
    },

    async generateRecommendations(accessToken, studentId, options) {
      if (!db.hasAdminClient()) {
        throw new HttpError(
          503,
          'SERVICE_ROLE_NOT_CONFIGURED',
          'SUPABASE_SERVICE_ROLE_KEY is required on the server to generate and store career recommendations.',
        );
      }

      // Independent ownership/account check via caller's RLS-scoped JWT before any service_role call
      const profile = await db.getStudentProfile(accessToken, studentId);
      if (!profile) {
        throw new HttpError(
          404,
          'PROFILE_NOT_FOUND',
          'Complete your student profile before generating career recommendations.',
        );
      }

      const [roles, preferencesRow, completedResumes, completedAssessments, skillNames] =
        await Promise.all([
          db.listActiveRoles(accessToken),
          db.getPreferences(accessToken, studentId),
          db.listCompletedResumeAnalyses(accessToken, studentId),
          db.listCompletedSkillAssessments(accessToken, studentId),
          db.listAssessmentSkillNames(accessToken),
        ]);

      const activeRoles = roles.filter((r) => r.is_active);
      if (activeRoles.length === 0) {
        throw new HttpError(
          503,
          'NO_ACTIVE_CAREER_ROLES',
          'No active career roles are currently available for recommendation.',
        );
      }

      const staleCutoff = new Date(Date.now() - STALE_PROCESSING_MS).toISOString();
      await db.recoverStaleActiveRunsAdmin(studentId, staleCutoff);

      const hasActiveRun = await db.hasRecentProcessingRunAdmin(studentId, staleCutoff);
      if (hasActiveRun) {
        throw new HttpError(
          409,
          'RECOMMENDATION_IN_PROGRESS',
          'A career recommendation run is already in progress. Please wait for it to finish.',
        );
      }

      const preferences = preferencesRow ?? emptyPreferences(studentId);
      const { snapshot, resumeProjectTechs } = buildCareerEvidenceSnapshot({
        profile,
        preferences,
        completedResumeAnalyses: completedResumes,
        completedAssessments,
        skillNamesById: skillNames,
      });

      const maxRecommendations = options?.max_recommendations ?? DEFAULT_MAX_RECOMMENDATIONS;
      const scoredRoles = scoreRolesDeterministically(
        activeRoles,
        snapshot,
        resumeProjectTechs,
        maxRecommendations,
      );

      // Concurrency-safe run allocation respecting both uq_career_runs_one_active_per_student
      // and uq_career_runs_student_run_number.
      let pendingRun: CareerRecommendationRunSummary | null = null;
      for (let attempt = 1; attempt <= MAX_RUN_NUMBER_RETRIES; attempt += 1) {
        const currentMax = await db.getMaxRunNumberAdmin(studentId);
        try {
          pendingRun = await db.createPendingRunAdmin({
            studentId,
            runNumber: currentMax + 1,
            evidenceSnapshot: snapshot,
            scoringVersion: SCORING_VERSION,
            disclaimer: CAREER_DISCLAIMER,
          });
          break;
        } catch (err) {
          const code =
            err && typeof err === 'object' && 'code' in err
              ? String((err as { code?: unknown }).code ?? '')
              : '';
          const message = err instanceof Error ? err.message : '';

          if (code === '23505') {
            if (isActiveRunUniqueConflict(message)) {
              throw new HttpError(
                409,
                'RECOMMENDATION_IN_PROGRESS',
                'A career recommendation run is already in progress. Please wait for it to finish.',
              );
            }

            const nowActive = await db.hasRecentProcessingRunAdmin(studentId, staleCutoff);
            if (nowActive) {
              throw new HttpError(
                409,
                'RECOMMENDATION_IN_PROGRESS',
                'A career recommendation run is already in progress. Please wait for it to finish.',
              );
            }

            if (attempt < MAX_RUN_NUMBER_RETRIES) {
              continue;
            }
            throw new HttpError(
              409,
              'RECOMMENDATION_CONFLICT',
              'Multiple recommendation requests ran simultaneously. Please retry.',
            );
          }

          throw err instanceof HttpError ? err : mapDbError({ code }, 'creating recommendation run');
        }
      }

      if (!pendingRun) {
        throw new HttpError(
          409,
          'RECOMMENDATION_CONFLICT',
          'Unable to allocate a recommendation run number. Please retry.',
        );
      }

      const runId = pendingRun.id;
      let modelName: string | null = null;
      let injectionFlagged = Boolean(snapshot.resume_analysis?.prompt_injection_flagged);

      try {
        await db.markRunProcessingAdmin({
          runId,
          studentId,
          expectedRecommendationsCount: scoredRoles.length,
          promptInjectionFlagged: injectionFlagged,
        });

        const promptParts = buildCareerRecommendationPromptParts(
          scoredRoles,
          snapshot,
          resumeProjectTechs,
        );
        const aiResult = await generator.generateQualitativeNarrative(promptParts);
        modelName = aiResult.model;
        injectionFlagged = injectionFlagged || aiResult.injectionFlagged;

        const expectedRoleIds = scoredRoles.map((entry) => entry.role.id);
        const narrativesByRoleId = parseAndValidateCareerGeminiOutput(
          aiResult.text,
          expectedRoleIds,
        );

        const rowsToInsert: CareerRecommendationInsertRow[] = scoredRoles.map((entry) => {
          const narrative = narrativesByRoleId.get(entry.role.id)!;
          return {
            run_id: runId,
            role_id: entry.role.id,
            rank_order: entry.rank_order,
            suitability_score: entry.suitability_score,
            evidence_score: entry.evidence_score,
            interest_alignment_score: entry.interest_alignment_score,
            confidence_level: entry.confidence_level,
            rationale: narrative.rationale,
            matching_skills: entry.matching_skills,
            missing_skills: entry.missing_skills,
            not_yet_assessed_skills: entry.not_yet_assessed_skills,
            development_priorities: narrative.development_priorities,
            recommended_next_steps: narrative.recommended_next_steps,
            roadmap_entry_key: entry.roadmap_entry_key,
          };
        });

        const insertedCount = await db.insertRecommendationsAdmin(rowsToInsert);
        if (insertedCount !== scoredRoles.length) {
          throw new HttpError(
            500,
            'INCOMPLETE_RECOMMENDATION_PERSISTENCE',
            'Unable to persist all generated recommendations safely.',
          );
        }

        await db.markRunCompletedAdmin({
          runId,
          studentId,
          modelName: aiResult.model,
          promptInjectionFlagged: injectionFlagged,
        });

        const detail = await db.getRunDetail(accessToken, studentId, runId);
        if (!detail) {
          throw new HttpError(
            500,
            'RECOMMENDATION_LOAD_FAILED',
            'Completed recommendations could not be loaded.',
          );
        }
        return detail;
      } catch (err) {
        let errorCode = 'RECOMMENDATION_FAILED';
        let httpError: HttpError;

        if (err instanceof GeminiServiceError) {
          errorCode = err.code;
          httpError = new HttpError(err.httpStatus, err.code, err.message);
        } else if (err instanceof HttpError) {
          errorCode = err.code;
          httpError = err;
        } else if (err instanceof Error && [
          'INVALID_GEMINI_JSON',
          'INVALID_GEMINI_SCHEMA',
          'UNEXPECTED_ROLE_ID',
          'DUPLICATE_ROLE_ID',
          'MISSING_ROLE_RECOMMENDATIONS',
          'PROHIBITED_PROBABILITY_CLAIM',
        ].includes(err.message)) {
          errorCode = 'INVALID_GEMINI_OUTPUT';
          httpError = new HttpError(
            502,
            'INVALID_GEMINI_OUTPUT',
            'Gemini returned an invalid or policy-rejected response. No recommendations were saved.',
          );
        } else {
          httpError = new HttpError(
            502,
            'RECOMMENDATION_FAILED',
            'Unable to generate career recommendations right now. Please try again later.',
          );
        }

        // Preserve run history with explicit 'failed' status — never mark partial runs completed
        try {
          const markedFailed = await db.markRunFailedAdmin({
            runId,
            studentId,
            errorCode,
            modelName,
            promptInjectionFlagged: injectionFlagged,
          });
          if (!markedFailed) {
            console.error(
              `[VidyaGuide AI] Failed to record failure status on run (0 rows updated, code=${errorCode})`,
            );
          }
        } catch (markErr) {
          const markCode =
            markErr && typeof markErr === 'object' && 'code' in markErr
              ? String((markErr as { code?: unknown }).code ?? 'DB_ERROR')
              : 'DB_ERROR';
          console.error(`[VidyaGuide AI] Error recording failure status on run (code=${markCode})`);
        }

        throw httpError;
      }
    },
  };
}

export function createSupabaseCareerService(
  env: ServerEnvConfig,
  geminiService?: GeminiService,
): CareerRecommendationService {
  const ai = geminiService ?? new GeminiService(env);
  const db = createSupabaseCareerDbAdapter(env);
  return createCareerRecommendationService(db, {
    async generateQualitativeNarrative({ taskInstruction, userInput }) {
      const output = await ai.generateStructured({
        taskInstruction,
        userInput,
        inputLabel: 'career_evidence',
        responseSchema: GEMINI_CAREER_JSON_SCHEMA,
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
