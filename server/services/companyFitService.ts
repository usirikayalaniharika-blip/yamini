import type { ServerEnvConfig } from '../config/env.ts';
import { HttpError } from '../middleware/errorHandler.ts';
import {
  buildCompanyRolePublicRecord,
  COMPANY_DATA_SOURCE_NOTICE,
  COMPANY_PROVIDERS,
  stripCompanyToPublicRecord,
  type CompanyCatalogEntry,
  type CompanyRoleCatalogEntry,
} from '../data/companyCatalog.ts';
import { GeminiService, GeminiServiceError } from './geminiService.ts';
import {
  createScopedSupabaseClient,
  getSupabaseAdminClient,
} from './supabaseService.ts';
import {
  buildCompanyFitEvidenceSnapshot,
  COMPANY_FIT_DISCLAIMER,
  COMPANY_FIT_SCORING_VERSION,
  DEFAULT_MAX_COMPANY_MATCHES,
  scoreCompanyRolesDeterministically,
  summarizeDataSources,
} from '../utils/companyFitScoring.ts';
import {
  buildCompanyFitPromptParts,
  GEMINI_COMPANY_FIT_JSON_SCHEMA,
  parseAndValidateCompanyFitGeminiOutput,
} from '../utils/companyFitSchema.ts';
import {
  CAREER_DOMAINS,
  COMPANY_EXPERIENCE_LEVELS,
  type CompanyCatalogFiltersResponse,
  type CompanyDataSource,
  type CompanyExperienceLevel,
  type CompanyFitContextResponse,
  type CompanyFitEvidenceSnapshot,
  type CompanyFitMatchItem,
  type CompanyFitRunDetail,
  type CompanyFitRunSummary,
  type CompanyProfileRecord,
  type CompanyRoleListingRecord,
  type GenerateCompanyFitRequest,
  type ResumeAnalysisRecord,
  type SkillAssessmentSummary,
  type StudentCareerPreferences,
  type StudentProfile,
} from '../../shared/types.ts';

const MAX_RUN_NUMBER_RETRIES = 4;
const STALE_PROCESSING_MS = 2 * 60_000;

export interface CompanyCatalogFilterParams {
  domain?: string;
  company_id?: string;
  role_id?: string;
  skill?: string;
  experience_level?: CompanyExperienceLevel;
  data_source?: CompanyDataSource;
  search?: string;
}

export interface CompanyFitMatchInsertRow {
  run_id: string;
  student_id: string;
  company_role_id: string;
  linked_career_role_id: string | null;
  rank_order: number;
  fit_score: number;
  skill_evidence_score: number;
  experience_fit_score: number;
  goal_alignment_score: number;
  fit_band: CompanyFitMatchItem['fit_band'];
  confidence_level: CompanyFitMatchItem['confidence_level'];
  matching_skills: CompanyFitMatchItem['matching_skills'];
  claimed_skills: CompanyFitMatchItem['claimed_skills'];
  missing_skills: CompanyFitMatchItem['missing_skills'];
  experience_evidence: CompanyFitMatchItem['experience_evidence'];
  qualitative_explanation: string;
  improvement_areas: CompanyFitMatchItem['improvement_areas'];
  suggested_next_steps: CompanyFitMatchItem['suggested_next_steps'];
}

export interface CompanyFitDbError {
  code?: string;
  message?: string;
}

export interface CompanyFitDbAdapter {
  hasAdminClient(): boolean;
  listActiveCompanies(accessToken: string): Promise<CompanyCatalogEntry[]>;
  listActiveRoles(accessToken: string): Promise<CompanyRoleCatalogEntry[]>;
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
  listRuns(accessToken: string, studentId: string): Promise<CompanyFitRunSummary[]>;
  getRunDetail(
    accessToken: string,
    studentId: string,
    runId: string,
  ): Promise<CompanyFitRunDetail | null>;
  getMaxRunNumberAdmin(studentId: string): Promise<number>;
  recoverStaleActiveRunsAdmin(studentId: string, staleBeforeIso: string): Promise<number>;
  hasRecentProcessingRunAdmin(studentId: string, sinceIso: string): Promise<boolean>;
  createPendingRunAdmin(params: {
    studentId: string;
    runNumber: number;
    filterDomain: string | null;
    filterExperienceLevel: CompanyExperienceLevel | null;
    filterCompanyId: string | null;
    scoringVersion: string;
    dataSourceSummary: CompanyFitRunSummary['data_source_summary'];
    evidenceSnapshot: CompanyFitEvidenceSnapshot;
    disclaimer: string;
  }): Promise<CompanyFitRunSummary>;
  markRunProcessingAdmin(params: {
    runId: string;
    studentId: string;
    expectedMatchesCount: number;
    promptInjectionFlagged: boolean;
  }): Promise<void>;
  insertMatchesAdmin(rows: CompanyFitMatchInsertRow[]): Promise<number>;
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

export interface CompanyFitGeminiGenerator {
  generateQualitativeNarrative(params: {
    taskInstruction: string;
    userInput: string;
  }): Promise<{ text: string; model: string; injectionFlagged: boolean }>;
}

export interface CompanyFitService {
  listCompanies(
    accessToken: string,
    filters?: CompanyCatalogFilterParams,
  ): Promise<{
    companies: CompanyProfileRecord[];
    providers: typeof COMPANY_PROVIDERS;
    data_source_notice: string;
  }>;
  listRoles(
    accessToken: string,
    filters?: CompanyCatalogFilterParams,
  ): Promise<CompanyCatalogFiltersResponse>;
  getContext(accessToken: string, studentId: string): Promise<CompanyFitContextResponse>;
  listRuns(accessToken: string, studentId: string): Promise<CompanyFitRunSummary[]>;
  getRunDetail(
    accessToken: string,
    studentId: string,
    runId: string,
  ): Promise<CompanyFitRunDetail>;
  generateMatches(
    accessToken: string,
    studentId: string,
    input?: GenerateCompanyFitRequest,
  ): Promise<CompanyFitRunDetail>;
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

function mapDbError(error: CompanyFitDbError, context: string): HttpError {
  const code = error.code ?? 'DB_ERROR';
  if (isMissingTableError(code)) {
    return new HttpError(
      503,
      'SCHEMA_NOT_READY',
      'Company Fit tables are not yet present in Supabase. Review and apply draft supabase/migrations/007_company_fit.sql first.',
    );
  }
  if (code === '42501') {
    return new HttpError(403, 'ACCESS_DENIED', 'Access denied by database policy.');
  }
  if (code === '23505') {
    return new HttpError(
      409,
      'COMPANY_FIT_CONFLICT',
      'A concurrent Company Fit matching request conflicted. Please retry.',
    );
  }
  if (code === '23514' || code === '22023') {
    return new HttpError(400, 'INVALID_COMPANY_FIT_DATA', `Invalid data for ${context}.`);
  }
  return new HttpError(500, 'DATABASE_ERROR', `Unable to complete ${context}.`);
}

function requireAdmin(env: ServerEnvConfig) {
  const admin = getSupabaseAdminClient(env);
  if (!admin) {
    throw new HttpError(
      503,
      'SERVICE_ROLE_NOT_CONFIGURED',
      'SUPABASE_SERVICE_ROLE_KEY is required on the server to generate and store Company Fit matches.',
    );
  }
  return admin;
}

function normalizeCompanyRow(row: Record<string, unknown>): CompanyCatalogEntry {
  return {
    id: String(row.id ?? ''),
    name: String(row.name ?? ''),
    industry: String(row.industry ?? ''),
    company_type: row.company_type as CompanyCatalogEntry['company_type'],
    overview: String(row.overview ?? ''),
    headquarters_region: String(row.headquarters_region ?? ''),
    data_source: row.data_source as CompanyDataSource,
    is_sample_data: Boolean(row.is_sample_data),
    external_provider_name:
      typeof row.external_provider_name === 'string' ? row.external_provider_name : null,
    is_active: Boolean(row.is_active),
    display_order: Number(row.display_order ?? 100),
  };
}

function normalizeRoleRow(row: Record<string, unknown>): CompanyRoleCatalogEntry {
  const dataSource = row.data_source as CompanyDataSource;
  return {
    id: String(row.id ?? ''),
    company_id: String(row.company_id ?? ''),
    career_role_id: typeof row.career_role_id === 'string' ? row.career_role_id : null,
    title: String(row.title ?? ''),
    domain: String(row.domain ?? ''),
    experience_level: row.experience_level as CompanyExperienceLevel,
    min_years_experience: Number(row.min_years_experience ?? 0),
    work_mode: row.work_mode as CompanyRoleCatalogEntry['work_mode'],
    location_label: String(row.location_label ?? ''),
    overview: String(row.overview ?? ''),
    required_skills: Array.isArray(row.required_skills)
      ? (row.required_skills as CompanyRoleCatalogEntry['required_skills'])
      : [],
    preferred_skills: Array.isArray(row.preferred_skills)
      ? (row.preferred_skills as string[])
      : [],
    responsibilities: Array.isArray(row.responsibilities)
      ? (row.responsibilities as string[])
      : [],
    keywords: Array.isArray(row.keywords) ? (row.keywords as string[]) : [],
    data_source: dataSource,
    is_sample_data: Boolean(row.is_sample_data),
    hiring_status:
      dataSource === 'curated_sample'
        ? 'not_verified'
        : (row.hiring_status as CompanyRoleCatalogEntry['hiring_status']),
    external_provider_name:
      typeof row.external_provider_name === 'string' ? row.external_provider_name : null,
    source_url:
      dataSource === 'curated_sample'
        ? null
        : typeof row.source_url === 'string' && row.source_url.startsWith('https://')
          ? row.source_url
          : null,
    is_active: Boolean(row.is_active),
    display_order: Number(row.display_order ?? 100),
  };
}

function normalizeRunSummary(row: Record<string, unknown>): CompanyFitRunSummary {
  return {
    id: String(row.id ?? ''),
    student_id: String(row.student_id ?? ''),
    run_number: Number(row.run_number ?? 1),
    status: row.status as CompanyFitRunSummary['status'],
    filter_domain: typeof row.filter_domain === 'string' ? row.filter_domain : null,
    filter_experience_level:
      typeof row.filter_experience_level === 'string'
        ? (row.filter_experience_level as CompanyExperienceLevel)
        : null,
    filter_company_id: typeof row.filter_company_id === 'string' ? row.filter_company_id : null,
    expected_matches_count:
      typeof row.expected_matches_count === 'number' ? row.expected_matches_count : null,
    scoring_version: String(row.scoring_version ?? COMPANY_FIT_SCORING_VERSION),
    data_source_summary: row.data_source_summary as CompanyFitRunSummary['data_source_summary'],
    model_name: typeof row.model_name === 'string' ? row.model_name : null,
    disclaimer: String(row.disclaimer ?? COMPANY_FIT_DISCLAIMER),
    prompt_injection_flagged: Boolean(row.prompt_injection_flagged),
    error_code: typeof row.error_code === 'string' ? row.error_code : null,
    created_at: String(row.created_at ?? ''),
    completed_at: typeof row.completed_at === 'string' ? row.completed_at : null,
  };
}

function normalizeMatchRow(
  row: Record<string, unknown>,
  roleById: Map<string, CompanyRoleListingRecord>,
): CompanyFitMatchItem {
  const companyRoleId = String(row.company_role_id ?? '');
  return {
    id: String(row.id ?? ''),
    run_id: String(row.run_id ?? ''),
    company_role_id: companyRoleId,
    linked_career_role_id:
      typeof row.linked_career_role_id === 'string' ? row.linked_career_role_id : null,
    rank_order: Number(row.rank_order ?? 1),
    fit_score: Number(row.fit_score ?? 0),
    skill_evidence_score: Number(row.skill_evidence_score ?? 0),
    experience_fit_score: Number(row.experience_fit_score ?? 0),
    goal_alignment_score: Number(row.goal_alignment_score ?? 0),
    fit_band: row.fit_band as CompanyFitMatchItem['fit_band'],
    confidence_level: row.confidence_level as CompanyFitMatchItem['confidence_level'],
    matching_skills: Array.isArray(row.matching_skills)
      ? (row.matching_skills as CompanyFitMatchItem['matching_skills'])
      : [],
    claimed_skills: Array.isArray(row.claimed_skills)
      ? (row.claimed_skills as CompanyFitMatchItem['claimed_skills'])
      : [],
    missing_skills: Array.isArray(row.missing_skills)
      ? (row.missing_skills as CompanyFitMatchItem['missing_skills'])
      : [],
    experience_evidence: (row.experience_evidence && typeof row.experience_evidence === 'object'
      ? row.experience_evidence
      : {
          experience_level_required: 'entry',
          min_years_experience: 0,
          resume_available: false,
          project_count: 0,
          internship_count: 0,
          experience_count: 0,
          summary: 'No experience evidence recorded.',
        }) as CompanyFitMatchItem['experience_evidence'],
    qualitative_explanation: String(row.qualitative_explanation ?? ''),
    improvement_areas: Array.isArray(row.improvement_areas)
      ? (row.improvement_areas as CompanyFitMatchItem['improvement_areas'])
      : [],
    suggested_next_steps: Array.isArray(row.suggested_next_steps)
      ? (row.suggested_next_steps as string[])
      : [],
    company_role: roleById.get(companyRoleId) ?? null,
    created_at: String(row.created_at ?? ''),
  };
}

function applyRoleFilters(
  roles: readonly CompanyRoleCatalogEntry[],
  companiesById: ReadonlyMap<string, CompanyCatalogEntry>,
  filters?: CompanyCatalogFilterParams,
): CompanyRoleCatalogEntry[] {
  const skillQuery = filters?.skill?.trim().toLowerCase() ?? '';
  const searchQuery = filters?.search?.trim().toLowerCase() ?? '';

  return roles.filter((role) => {
    if (!role.is_active) return false;
    if (filters?.domain && role.domain !== filters.domain) return false;
    if (filters?.company_id && role.company_id !== filters.company_id) return false;
    if (filters?.role_id && role.id !== filters.role_id && role.career_role_id !== filters.role_id) {
      return false;
    }
    if (filters?.experience_level && role.experience_level !== filters.experience_level) return false;
    if (filters?.data_source && role.data_source !== filters.data_source) return false;

    if (skillQuery) {
      const skillHit =
        role.required_skills.some(
          (req) =>
            req.name.toLowerCase().includes(skillQuery) ||
            (req.aliases ?? []).some((a) => a.toLowerCase().includes(skillQuery)),
        ) || role.preferred_skills.some((p) => p.toLowerCase().includes(skillQuery));
      if (!skillHit) return false;
    }

    if (searchQuery) {
      const companyName = (companiesById.get(role.company_id)?.name ?? '').toLowerCase();
      const haystack = [
        role.title,
        role.domain,
        role.overview,
        role.location_label,
        companyName,
        ...role.keywords,
      ]
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(searchQuery)) return false;
    }

    return true;
  });
}

export function isCompanyFitActiveRunConflict(message: string): boolean {
  return message.includes('uq_company_fit_runs_one_active_per_student');
}

export function createSupabaseCompanyFitDbAdapter(env: ServerEnvConfig): CompanyFitDbAdapter {
  return {
    hasAdminClient() {
      return Boolean(env.supabaseUrl && env.supabaseServiceRoleKey);
    },

    async listActiveCompanies(accessToken) {
      const supabase = createScopedSupabaseClient(env, accessToken);
      const { data, error } = await supabase
        .from('company_profiles')
        .select(
          'id, name, industry, company_type, overview, headquarters_region, data_source, is_sample_data, external_provider_name, is_active, display_order',
        )
        .eq('is_active', true)
        .order('display_order', { ascending: true });

      if (error) throw mapDbError(error, 'company catalog');
      return (data ?? []).map((row) => normalizeCompanyRow(row as Record<string, unknown>));
    },

    async listActiveRoles(accessToken) {
      const supabase = createScopedSupabaseClient(env, accessToken);
      const { data, error } = await supabase
        .from('company_roles')
        .select(
          'id, company_id, career_role_id, title, domain, experience_level, min_years_experience, work_mode, location_label, overview, required_skills, preferred_skills, responsibilities, keywords, data_source, is_sample_data, hiring_status, external_provider_name, source_url, is_active, display_order',
        )
        .eq('is_active', true)
        .order('display_order', { ascending: true });

      if (error) throw mapDbError(error, 'company role catalog');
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

      if (error) throw mapDbError(error, 'student profile');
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
        .from('company_fit_runs')
        .select(
          'id, student_id, run_number, status, filter_domain, filter_experience_level, filter_company_id, expected_matches_count, scoring_version, data_source_summary, model_name, disclaimer, prompt_injection_flagged, error_code, created_at, completed_at',
        )
        .eq('student_id', studentId)
        .order('run_number', { ascending: false })
        .limit(25);

      if (error) throw mapDbError(error, 'company fit run history');
      return (data ?? []).map((row) => normalizeRunSummary(row as Record<string, unknown>));
    },

    async getRunDetail(accessToken, studentId, runId) {
      const supabase = createScopedSupabaseClient(env, accessToken);
      const { data: runRow, error: runErr } = await supabase
        .from('company_fit_runs')
        .select(
          'id, student_id, run_number, status, filter_domain, filter_experience_level, filter_company_id, expected_matches_count, scoring_version, data_source_summary, evidence_snapshot, model_name, disclaimer, prompt_injection_flagged, error_code, created_at, completed_at',
        )
        .eq('id', runId)
        .eq('student_id', studentId)
        .maybeSingle();

      if (runErr) throw mapDbError(runErr, 'company fit run');
      if (!runRow) return null;

      const summary = normalizeRunSummary(runRow as Record<string, unknown>);
      let matches: CompanyFitMatchItem[] = [];

      if (summary.status === 'completed') {
        const [companies, roles, matchResult] = await Promise.all([
          this.listActiveCompanies(accessToken),
          this.listActiveRoles(accessToken),
          supabase
            .from('company_fit_matches')
            .select(
              'id, run_id, company_role_id, linked_career_role_id, rank_order, fit_score, skill_evidence_score, experience_fit_score, goal_alignment_score, fit_band, confidence_level, matching_skills, claimed_skills, missing_skills, experience_evidence, qualitative_explanation, improvement_areas, suggested_next_steps, created_at',
            )
            .eq('run_id', runId)
            .eq('student_id', studentId)
            .order('rank_order', { ascending: true }),
        ]);

        if (matchResult.error) throw mapDbError(matchResult.error, 'company fit match records');

        const companiesById = new Map(companies.map((c) => [c.id, c]));
        const rolePublicById = new Map(
          roles.map((r) => [r.id, buildCompanyRolePublicRecord(r, companiesById.get(r.company_id))]),
        );
        matches = (matchResult.data ?? []).map((row) =>
          normalizeMatchRow(row as Record<string, unknown>, rolePublicById),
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
          filters_applied: { domain: null, experience_level: null, company_id: null, data_source: null },
          generated_from_completed_only: true,
        }) as CompanyFitEvidenceSnapshot,
        matches,
      };
    },

    async getMaxRunNumberAdmin(studentId) {
      const admin = requireAdmin(env);
      const { data, error } = await admin
        .from('company_fit_runs')
        .select('run_number')
        .eq('student_id', studentId)
        .order('run_number', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (error) throw mapDbError(error, 'company fit run number allocation');
      return typeof data?.run_number === 'number' ? data.run_number : 0;
    },

    async recoverStaleActiveRunsAdmin(studentId, staleBeforeIso) {
      const admin = requireAdmin(env);
      const { data, error } = await admin
        .from('company_fit_runs')
        .update({
          status: 'failed',
          error_code: 'STALE_RUN_RECOVERED',
          completed_at: new Date().toISOString(),
        })
        .eq('student_id', studentId)
        .in('status', ['pending', 'processing'])
        .lt('created_at', staleBeforeIso)
        .select('id');

      if (error) throw mapDbError(error, 'stale company fit run recovery');
      return Array.isArray(data) ? data.length : 0;
    },

    async hasRecentProcessingRunAdmin(studentId, sinceIso) {
      const admin = requireAdmin(env);
      const { data, error } = await admin
        .from('company_fit_runs')
        .select('id')
        .eq('student_id', studentId)
        .in('status', ['pending', 'processing'])
        .gte('created_at', sinceIso)
        .limit(1);

      if (error) throw mapDbError(error, 'active company fit run check');
      return Boolean(data && data.length > 0);
    },

    async createPendingRunAdmin(params) {
      const admin = requireAdmin(env);
      const { data, error } = await admin
        .from('company_fit_runs')
        .insert({
          student_id: params.studentId,
          run_number: params.runNumber,
          status: 'pending',
          filter_domain: params.filterDomain,
          filter_experience_level: params.filterExperienceLevel,
          filter_company_id: params.filterCompanyId,
          scoring_version: params.scoringVersion,
          data_source_summary: params.dataSourceSummary,
          evidence_snapshot: params.evidenceSnapshot,
          disclaimer: params.disclaimer,
        })
        .select(
          'id, student_id, run_number, status, filter_domain, filter_experience_level, filter_company_id, expected_matches_count, scoring_version, data_source_summary, model_name, disclaimer, prompt_injection_flagged, error_code, created_at, completed_at',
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
      const { data, error } = await admin
        .from('company_fit_runs')
        .update({
          status: 'processing',
          expected_matches_count: params.expectedMatchesCount,
          prompt_injection_flagged: params.promptInjectionFlagged,
        })
        .eq('id', params.runId)
        .eq('student_id', params.studentId)
        .eq('status', 'pending')
        .select('id')
        .maybeSingle();

      if (error) throw mapDbError(error, 'company fit processing transition');
      if (!data) {
        throw new HttpError(
          409,
          'INVALID_RUN_TRANSITION',
          'Unable to transition Company Fit run into processing state.',
        );
      }
    },

    async insertMatchesAdmin(rows) {
      const admin = requireAdmin(env);
      const { data, error } = await admin.from('company_fit_matches').insert(rows).select('id');
      if (error) throw mapDbError(error, 'company fit match persistence');
      return Array.isArray(data) ? data.length : 0;
    },

    async markRunCompletedAdmin(params) {
      const admin = requireAdmin(env);
      const { data, error } = await admin
        .from('company_fit_runs')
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

      if (error) throw mapDbError(error, 'company fit run completion');
      if (!data) {
        throw new HttpError(
          409,
          'INVALID_RUN_TRANSITION',
          'Unable to finalize Company Fit run completion.',
        );
      }
    },

    async markRunFailedAdmin(params) {
      const admin = requireAdmin(env);
      const { data, error } = await admin
        .from('company_fit_runs')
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

      if (error) throw mapDbError(error, 'recording failed company fit run');
      return Boolean(data);
    },
  };
}

export function createCompanyFitService(
  db: CompanyFitDbAdapter,
  generator: CompanyFitGeminiGenerator,
): CompanyFitService {
  return {
    async listCompanies(accessToken, filters) {
      const companies = await db.listActiveCompanies(accessToken);
      const search = filters?.search?.trim().toLowerCase() ?? '';
      const filtered = companies.filter((c) => {
        if (!c.is_active) return false;
        if (filters?.data_source && c.data_source !== filters.data_source) return false;
        if (filters?.company_id && c.id !== filters.company_id) return false;
        if (search) {
          const text = `${c.name} ${c.industry} ${c.headquarters_region} ${c.overview}`.toLowerCase();
          if (!text.includes(search)) return false;
        }
        return true;
      });
      return {
        companies: filtered.map(stripCompanyToPublicRecord),
        providers: COMPANY_PROVIDERS,
        data_source_notice: COMPANY_DATA_SOURCE_NOTICE,
      };
    },

    async listRoles(accessToken, filters) {
      const [companies, roles] = await Promise.all([
        db.listActiveCompanies(accessToken),
        db.listActiveRoles(accessToken),
      ]);
      const companiesById = new Map(companies.map((c) => [c.id, c]));
      const filteredRoles = applyRoleFilters(roles, companiesById, filters);

      return {
        companies: companies.filter((c) => c.is_active).map(stripCompanyToPublicRecord),
        roles: filteredRoles.map((r) => buildCompanyRolePublicRecord(r, companiesById.get(r.company_id))),
        providers: [...COMPANY_PROVIDERS],
        data_source_notice: COMPANY_DATA_SOURCE_NOTICE,
      };
    },

    async getContext(accessToken, studentId) {
      const [profile, preferencesRow, completedResumes, completedAssessments, skillNames, runs] =
        await Promise.all([
          db.getStudentProfile(accessToken, studentId),
          db.getPreferences(accessToken, studentId),
          db.listCompletedResumeAnalyses(accessToken, studentId),
          db.listCompletedSkillAssessments(accessToken, studentId),
          db.listAssessmentSkillNames(accessToken),
          db.listRuns(accessToken, studentId),
        ]);

      const preferences = preferencesRow ?? emptyPreferences(studentId);
      const { snapshot } = buildCompanyFitEvidenceSnapshot({
        studentId,
        profile,
        preferences,
        completedResumeAnalyses: completedResumes,
        completedAssessments,
        skillNamesById: skillNames,
        filters: { domain: null, experience_level: null, company_id: null, data_source: null },
      });

      const latestRun = runs[0] ?? null;
      const latestCompleted = runs.find((r) => r.status === 'completed') ?? null;

      let latestCompletedSummary: CompanyFitContextResponse['latest_completed_summary'] = null;
      if (latestCompleted) {
        const detail = await db.getRunDetail(accessToken, studentId, latestCompleted.id);
        const top = detail?.matches[0] ?? null;
        latestCompletedSummary = {
          run_id: latestCompleted.id,
          run_number: latestCompleted.run_number,
          completed_at: latestCompleted.completed_at ?? latestCompleted.created_at,
          scoring_version: latestCompleted.scoring_version,
          top_match_title: top?.company_role?.title ?? null,
          top_company_name: top?.company_role?.company_name ?? null,
          top_fit_score: top?.fit_score ?? null,
          top_fit_band: top?.fit_band ?? null,
          data_source_summary: latestCompleted.data_source_summary,
          matches_count: detail?.matches.length ?? 0,
        };
      }

      return {
        evidence: snapshot,
        scoring_version: COMPANY_FIT_SCORING_VERSION,
        disclaimer: COMPANY_FIT_DISCLAIMER,
        data_source_notice: COMPANY_DATA_SOURCE_NOTICE,
        providers: [...COMPANY_PROVIDERS],
        latest_run: latestRun,
        latest_completed_summary: latestCompletedSummary,
        available_domains: [...CAREER_DOMAINS],
        available_experience_levels: [...COMPANY_EXPERIENCE_LEVELS],
      };
    },

    async listRuns(accessToken, studentId) {
      return db.listRuns(accessToken, studentId);
    },

    async getRunDetail(accessToken, studentId, runId) {
      const detail = await db.getRunDetail(accessToken, studentId, runId);
      if (!detail) {
        throw new HttpError(404, 'COMPANY_FIT_RUN_NOT_FOUND', 'Company Fit run not found.');
      }
      return detail;
    },

    async generateMatches(accessToken, studentId, input) {
      if (!db.hasAdminClient()) {
        throw new HttpError(
          503,
          'SERVICE_ROLE_NOT_CONFIGURED',
          'SUPABASE_SERVICE_ROLE_KEY is required on the server to generate and store Company Fit matches.',
        );
      }

      // Independent JWT ownership check before any service_role access
      const profile = await db.getStudentProfile(accessToken, studentId);
      if (!profile) {
        throw new HttpError(
          404,
          'PROFILE_NOT_FOUND',
          'Complete your student profile before generating Company Fit matches.',
        );
      }

      const filters = {
        domain: input?.domain ?? null,
        experience_level: input?.experience_level ?? null,
        company_id: input?.company_id ?? null,
        data_source: input?.data_source ?? null,
      };

      const [companies, roles, preferencesRow, completedResumes, completedAssessments, skillNames] =
        await Promise.all([
          db.listActiveCompanies(accessToken),
          db.listActiveRoles(accessToken),
          db.getPreferences(accessToken, studentId),
          db.listCompletedResumeAnalyses(accessToken, studentId),
          db.listCompletedSkillAssessments(accessToken, studentId),
          db.listAssessmentSkillNames(accessToken),
        ]);

      const companiesById = new Map(companies.filter((c) => c.is_active).map((c) => [c.id, c]));
      const filteredRoles = applyRoleFilters(roles, companiesById, {
        domain: filters.domain ?? undefined,
        experience_level: filters.experience_level ?? undefined,
        company_id: filters.company_id ?? undefined,
        data_source: filters.data_source ?? undefined,
      });

      if (filteredRoles.length === 0) {
        throw new HttpError(
          400,
          'NO_MATCHING_ROLES',
          'No active company role benchmarks match your selected filters.',
        );
      }

      const staleCutoff = new Date(Date.now() - STALE_PROCESSING_MS).toISOString();
      await db.recoverStaleActiveRunsAdmin(studentId, staleCutoff);

      const hasActiveRun = await db.hasRecentProcessingRunAdmin(studentId, staleCutoff);
      if (hasActiveRun) {
        throw new HttpError(
          409,
          'COMPANY_FIT_IN_PROGRESS',
          'A Company Fit matching run is already in progress. Please wait for it to finish.',
        );
      }

      const preferences = preferencesRow ?? emptyPreferences(studentId);
      const { snapshot, resumeProjectTechs } = buildCompanyFitEvidenceSnapshot({
        studentId,
        profile,
        preferences,
        completedResumeAnalyses: completedResumes,
        completedAssessments,
        skillNamesById: skillNames,
        filters,
      });

      const maxMatches = input?.max_matches ?? DEFAULT_MAX_COMPANY_MATCHES;
      const scored = scoreCompanyRolesDeterministically(
        filteredRoles,
        companiesById,
        snapshot,
        resumeProjectTechs,
        maxMatches,
      );

      const dataSourceSummary = summarizeDataSources(scored.map((s) => s.role));

      let pendingRun: CompanyFitRunSummary | null = null;
      for (let attempt = 1; attempt <= MAX_RUN_NUMBER_RETRIES; attempt += 1) {
        const currentMax = await db.getMaxRunNumberAdmin(studentId);
        try {
          pendingRun = await db.createPendingRunAdmin({
            studentId,
            runNumber: currentMax + 1,
            filterDomain: filters.domain,
            filterExperienceLevel: filters.experience_level,
            filterCompanyId: filters.company_id,
            scoringVersion: COMPANY_FIT_SCORING_VERSION,
            dataSourceSummary,
            evidenceSnapshot: snapshot,
            disclaimer: COMPANY_FIT_DISCLAIMER,
          });
          break;
        } catch (err) {
          const code =
            err && typeof err === 'object' && 'code' in err
              ? String((err as { code?: unknown }).code ?? '')
              : '';
          const message = err instanceof Error ? err.message : '';
          if (code === '23505') {
            if (isCompanyFitActiveRunConflict(message)) {
              throw new HttpError(
                409,
                'COMPANY_FIT_IN_PROGRESS',
                'A Company Fit matching run is already in progress. Please wait for it to finish.',
              );
            }
            const active = await db.hasRecentProcessingRunAdmin(studentId, staleCutoff);
            if (active) {
              throw new HttpError(
                409,
                'COMPANY_FIT_IN_PROGRESS',
                'A Company Fit matching run is already in progress. Please wait for it to finish.',
              );
            }
            if (attempt < MAX_RUN_NUMBER_RETRIES) continue;
            throw new HttpError(
              409,
              'COMPANY_FIT_CONFLICT',
              'Multiple matching requests ran simultaneously. Please retry.',
            );
          }
          throw err instanceof HttpError ? err : mapDbError({ code }, 'creating company fit run');
        }
      }

      if (!pendingRun) {
        throw new HttpError(409, 'COMPANY_FIT_CONFLICT', 'Unable to allocate run number. Please retry.');
      }

      const runId = pendingRun.id;
      let modelName: string | null = null;
      let injectionFlagged = Boolean(snapshot.resume_analysis?.prompt_injection_flagged);

      try {
        await db.markRunProcessingAdmin({
          runId,
          studentId,
          expectedMatchesCount: scored.length,
          promptInjectionFlagged: injectionFlagged,
        });

        const promptParts = buildCompanyFitPromptParts(scored, snapshot);
        const aiResult = await generator.generateQualitativeNarrative(promptParts);
        modelName = aiResult.model;
        injectionFlagged = injectionFlagged || aiResult.injectionFlagged;

        const expectedRoleIds = scored.map((s) => s.role.id);
        const claimedSkillsByRoleId = new Map<string, readonly string[]>(
          scored.map((s) => [s.role.id, s.claimed_skills.map((c) => c.skill)]),
        );

        const narratives = parseAndValidateCompanyFitGeminiOutput(
          aiResult.text,
          expectedRoleIds,
          claimedSkillsByRoleId,
        );

        const rows: CompanyFitMatchInsertRow[] = scored.map((entry) => {
          const narrative = narratives.get(entry.role.id)!;
          return {
            run_id: runId,
            student_id: studentId,
            company_role_id: entry.role.id,
            linked_career_role_id: entry.role.career_role_id,
            rank_order: entry.rank_order,
            fit_score: entry.fit_score,
            skill_evidence_score: entry.skill_evidence_score,
            experience_fit_score: entry.experience_fit_score,
            goal_alignment_score: entry.goal_alignment_score,
            fit_band: entry.fit_band,
            confidence_level: entry.confidence_level,
            matching_skills: entry.matching_skills,
            claimed_skills: entry.claimed_skills,
            missing_skills: entry.missing_skills,
            experience_evidence: entry.experience_evidence,
            qualitative_explanation: narrative.qualitative_explanation,
            improvement_areas: narrative.improvement_areas,
            suggested_next_steps: narrative.suggested_next_steps,
          };
        });

        const inserted = await db.insertMatchesAdmin(rows);
        if (inserted !== scored.length) {
          throw new HttpError(
            500,
            'INCOMPLETE_MATCH_PERSISTENCE',
            'Unable to persist all generated Company Fit matches safely.',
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
            'COMPANY_FIT_LOAD_FAILED',
            'Completed Company Fit matches could not be loaded.',
          );
        }
        return detail;
      } catch (err) {
        let errorCode = 'COMPANY_FIT_FAILED';
        let httpError: HttpError;

        if (err instanceof GeminiServiceError) {
          errorCode = err.code;
          httpError = new HttpError(err.httpStatus, err.code, err.message);
        } else if (err instanceof HttpError) {
          errorCode = err.code;
          httpError = err;
        } else if (
          err instanceof Error &&
          [
            'INVALID_GEMINI_JSON',
            'INVALID_GEMINI_SCHEMA',
            'UNEXPECTED_COMPANY_ROLE_ID',
            'DUPLICATE_COMPANY_ROLE_ID',
            'MISSING_COMPANY_ROLE_MATCHES',
            'UNSAFE_EXTERNAL_URL_REJECTED',
            'PROHIBITED_FABRICATION_CLAIM',
            'CLAIMED_SKILL_PROMOTED',
          ].includes(err.message)
        ) {
          errorCode =
            err.message === 'UNSAFE_EXTERNAL_URL_REJECTED'
              ? 'INVALID_GEMINI_URL_REJECTED'
              : err.message === 'CLAIMED_SKILL_PROMOTED'
                ? 'CLAIMED_SKILL_PROMOTED'
                : 'INVALID_GEMINI_OUTPUT';
          httpError = new HttpError(
            502,
            errorCode,
            'Gemini returned an invalid or policy-rejected response. No matches were saved.',
          );
        } else {
          httpError = new HttpError(
            502,
            'COMPANY_FIT_FAILED',
            'Unable to generate Company Fit matches right now. Please try again later.',
          );
        }

        try {
          await db.markRunFailedAdmin({
            runId,
            studentId,
            errorCode,
            modelName,
            promptInjectionFlagged: injectionFlagged,
          });
        } catch (markErr) {
          const markCode =
            markErr && typeof markErr === 'object' && 'code' in markErr
              ? String((markErr as { code?: unknown }).code ?? 'DB_ERROR')
              : 'DB_ERROR';
          console.error(`[VidyaGuide AI] Failed recording Company Fit run failure (${markCode})`);
        }

        throw httpError;
      }
    },
  };
}

export function createSupabaseCompanyFitService(
  env: ServerEnvConfig,
  geminiService?: GeminiService,
): CompanyFitService {
  const ai = geminiService ?? new GeminiService(env);
  const db = createSupabaseCompanyFitDbAdapter(env);
  return createCompanyFitService(db, {
    async generateQualitativeNarrative({ taskInstruction, userInput }) {
      const output = await ai.generateStructured({
        taskInstruction,
        userInput,
        inputLabel: 'company_fit_evidence',
        responseSchema: GEMINI_COMPANY_FIT_JSON_SCHEMA,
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
