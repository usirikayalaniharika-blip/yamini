import type { SupabaseClient } from '@supabase/supabase-js';
import type { ServerEnvConfig } from '../config/env.ts';
import type {
  AssessmentAnswerPublic,
  AssessmentCompletedReviewItem,
  AssessmentCriterionScore,
  AssessmentDifficulty,
  AssessmentDifficultyBreakdown,
  AssessmentMcqOption,
  AssessmentQuestionPublic,
  AssessmentQuestionType,
  AssessmentResultSummary,
  AssessmentSkillId,
  AssessmentSkillRecord,
  AssessmentStatus,
  ProficiencyBand,
  SkillAssessmentDetail,
  SkillAssessmentSummary,
  SubmitAssessmentAnswerInput,
} from '../../shared/types.ts';
import { HttpError } from '../middleware/errorHandler.ts';
import {
  QUESTION_BANK_VERSION,
  isApprovedAssessmentSkillId,
  sampleAssessmentQuestions,
  type RubricCriterionDefinition,
  type SampledAssessmentQuestion,
} from '../data/assessmentQuestionBank.ts';
import { GeminiService, GeminiServiceError } from './geminiService.ts';
import {
  createScopedSupabaseClient,
  getSupabaseAdminClient,
} from './supabaseService.ts';
import {
  GEMINI_ASSESSMENT_EVAL_JSON_SCHEMA,
  INTERNAL_DIAGNOSTIC_DISCLAIMER,
  InvalidEvaluationOutputError,
  buildDescriptiveEvaluationPromptParts,
  computeProficiencyBand,
  parseAndValidateDescriptiveEvaluation,
  type DescriptiveEvalTarget,
} from '../utils/assessmentSchema.ts';
import { hasPotentialPromptInjection } from '../utils/promptGuard.ts';

export interface SkillRow {
  id: string;
  name: string;
  category: string;
  description: string;
  is_active: boolean;
  display_order: number;
}

export interface AssessmentRow {
  id: string;
  student_id: string;
  skill_id: string;
  attempt_number: number;
  question_bank_version: string;
  assessment_type: 'internal_diagnostic';
  status: AssessmentStatus;
  total_questions: number;
  max_score: number;
  mcq_score: number | null;
  descriptive_score: number | null;
  total_score: number | null;
  proficiency_band: ProficiencyBand | null;
  result_summary: AssessmentResultSummary;
  error_code: string | null;
  retry_count: number;
  created_at: string;
  submitted_at: string | null;
  last_failed_at: string | null;
  completed_at: string | null;
}

export interface QuestionRow {
  id: string;
  assessment_id: string;
  question_number: number;
  difficulty: AssessmentDifficulty;
  question_type: AssessmentQuestionType;
  prompt: string;
  options: AssessmentMcqOption[] | null;
  max_marks: number;
}

export interface AnswerKeyRow {
  question_id: string;
  question_type: AssessmentQuestionType;
  correct_option_id: string | null;
  rubric_criteria: RubricCriterionDefinition[] | null;
  reference_answer: string | null;
}

export interface AnswerRow {
  id: string;
  assessment_id: string;
  question_id: string;
  selected_option_id: string | null;
  response_text: string | null;
  marks_awarded: number | null;
  evaluation_source: 'deterministic_mcq' | 'gemini_rubric' | null;
  criterion_scores: AssessmentCriterionScore[];
  feedback: string | null;
  submitted_at: string;
  evaluated_at: string | null;
}

export interface AssessmentDbAdapter {
  listActiveSkills(): Promise<SkillRow[]>;
  getActiveSkillById(skillId: string): Promise<SkillRow | null>;
  listStudentAssessments(studentId: string, skillId?: string): Promise<AssessmentRow[]>;
  getStudentAssessmentById(assessmentId: string, studentId: string): Promise<AssessmentRow | null>;
  getMaxAttemptNumber(studentId: string, skillId: string): Promise<number>;
  getQuestionsByAssessmentId(assessmentId: string): Promise<QuestionRow[]>;
  getAnswersByAssessmentId(assessmentId: string): Promise<AnswerRow[]>;
  hasAdminClient(): boolean;
  insertAssessmentInProgress(input: {
    student_id: string;
    skill_id: string;
    attempt_number: number;
    question_bank_version: string;
  }): Promise<AssessmentRow>;
  insertQuestionSnapshots(
    assessmentId: string,
    questions: readonly SampledAssessmentQuestion[],
  ): Promise<QuestionRow[]>;
  insertAnswerKeys(
    keys: ReadonlyArray<{
      question_id: string;
      question_type: AssessmentQuestionType;
      correct_option_id: string | null;
      rubric_criteria: RubricCriterionDefinition[] | null;
      reference_answer: string | null;
    }>,
  ): Promise<void>;
  getAnswerKeysByQuestionIds(questionIds: readonly string[]): Promise<AnswerKeyRow[]>;
  insertUngradedAnswers(
    rows: ReadonlyArray<{
      assessment_id: string;
      question_id: string;
      selected_option_id: string | null;
      response_text: string | null;
      submitted_at: string;
    }>,
  ): Promise<AnswerRow[]>;
  transitionInProgressToEvaluating(
    assessmentId: string,
    submittedAt: string,
  ): Promise<AssessmentRow | null>;
  transitionFailedToEvaluating(
    assessmentId: string,
    expectedRetryCount: number,
    nextRetryCount: number,
  ): Promise<AssessmentRow | null>;
  updateAnswerGrading(
    assessmentId: string,
    answerId: string,
    grading: {
      marks_awarded: number;
      evaluation_source: 'deterministic_mcq' | 'gemini_rubric';
      criterion_scores: AssessmentCriterionScore[];
      feedback: string;
      evaluated_at: string;
    },
  ): Promise<AnswerRow>;
  transitionEvaluatingToCompleted(
    assessmentId: string,
    payload: {
      mcq_score: number;
      descriptive_score: number;
      total_score: number;
      proficiency_band: ProficiencyBand;
      result_summary: AssessmentResultSummary;
      completed_at: string;
    },
  ): Promise<AssessmentRow>;
  transitionEvaluatingToFailed(
    assessmentId: string,
    payload: {
      error_code: string;
      last_failed_at: string;
    },
  ): Promise<AssessmentRow>;
}

export interface DescriptiveGeminiInvokerResult {
  text: string;
  model: string;
  injectionFlagged: boolean;
}

export type DescriptiveGeminiInvoker = (params: {
  taskInstruction: string;
  userInput: string;
  responseSchema: Record<string, unknown>;
}) => Promise<DescriptiveGeminiInvokerResult>;

const ASSESSMENT_COLUMNS =
  'id, student_id, skill_id, attempt_number, question_bank_version, assessment_type, status, total_questions, max_score, mcq_score, descriptive_score, total_score, proficiency_band, result_summary, error_code, retry_count, created_at, submitted_at, last_failed_at, completed_at';

const QUESTION_COLUMNS =
  'id, assessment_id, question_number, difficulty, question_type, prompt, options, max_marks';

const ANSWER_COLUMNS =
  'id, assessment_id, question_id, selected_option_id, response_text, marks_awarded, evaluation_source, criterion_scores, feedback, submitted_at, evaluated_at';

const ANSWER_KEY_COLUMNS =
  'question_id, question_type, correct_option_id, rubric_criteria, reference_answer';

const SKILL_COLUMNS = 'id, name, category, description, is_active, display_order';

const DIFFICULTY_ORDER: readonly AssessmentDifficulty[] = ['easy', 'medium', 'hard', 'advanced'];

function isMissingTableError(code: string | undefined): boolean {
  return code === 'PGRST205' || code === '42P01';
}

function throwDbError(error: { code?: string; message?: string }, action: string): never {
  const code = error.code ?? 'DB_ERROR';
  if (isMissingTableError(code)) {
    throw new HttpError(
      503,
      'ASSESSMENT_SCHEMA_NOT_READY',
      'Skill Assessment tables are missing from Supabase. Execute supabase/migrations/003_skill_assessments.sql first.',
    );
  }
  if (code === '42501') {
    throw new HttpError(403, 'ACCESS_DENIED', `Database policy denied permission to ${action}.`);
  }
  if (code === '23505') {
    const err = new HttpError(409, 'CONFLICT', `A conflicting record already exists while trying to ${action}.`);
    (err as HttpError & { dbCode?: string }).dbCode = '23505';
    throw err;
  }
  if (code === '23514' || code === '22023') {
    throw new HttpError(400, 'INVALID_ASSESSMENT_STATE', `Database validation rejected request to ${action}.`);
  }
  console.error(`[VidyaGuide AI] Assessment DB failure (${action}): ${code}`);
  throw new HttpError(500, 'DATABASE_ERROR', `Unable to ${action}.`);
}

function isUniqueConflict(err: unknown): boolean {
  return (
    err instanceof HttpError &&
    err.status === 409 &&
    (err as HttpError & { dbCode?: string }).dbCode === '23505'
  );
}

function clampIsoAfter(baseMs: number, ...isoCandidates: Array<string | null | undefined>): string {
  let maxMs = baseMs;
  for (const iso of isoCandidates) {
    if (!iso) continue;
    const parsed = Date.parse(iso);
    if (!Number.isNaN(parsed) && parsed > maxMs) {
      maxMs = parsed;
    }
  }
  return new Date(maxMs).toISOString();
}

function toSafeErrorCode(raw: string): string {
  const cleaned = raw.trim().toUpperCase().replace(/[^A-Z0-9_]/g, '_').slice(0, 80);
  return cleaned || 'EVALUATION_FAILED';
}

function sanitizeQuestionPublic(q: QuestionRow): AssessmentQuestionPublic {
  return {
    id: q.id,
    question_number: q.question_number,
    difficulty: q.difficulty,
    question_type: q.question_type,
    prompt: q.prompt,
    options: Array.isArray(q.options)
      ? q.options.map((opt) => ({ id: opt.id, text: opt.text }))
      : null,
    max_marks: q.max_marks,
  };
}

function sanitizeAnswerPublic(a: AnswerRow, includeGrading: boolean): AssessmentAnswerPublic {
  return {
    id: a.id,
    question_id: a.question_id,
    selected_option_id: a.selected_option_id,
    response_text: a.response_text,
    marks_awarded: includeGrading ? a.marks_awarded : null,
    evaluation_source: includeGrading ? a.evaluation_source : null,
    criterion_scores: includeGrading && Array.isArray(a.criterion_scores) ? a.criterion_scores : [],
    feedback: includeGrading ? a.feedback : null,
    submitted_at: a.submitted_at,
    evaluated_at: includeGrading ? a.evaluated_at : null,
  };
}

function toSummary(row: AssessmentRow, skillName?: string): SkillAssessmentSummary {
  return {
    id: row.id,
    student_id: row.student_id,
    skill_id: row.skill_id,
    ...(skillName ? { skill_name: skillName } : {}),
    attempt_number: row.attempt_number,
    question_bank_version: row.question_bank_version,
    assessment_type: 'internal_diagnostic',
    status: row.status,
    total_questions: row.total_questions,
    max_score: row.max_score,
    mcq_score: row.mcq_score,
    descriptive_score: row.descriptive_score,
    total_score: row.total_score,
    proficiency_band: row.proficiency_band,
    result_summary: row.result_summary ?? {},
    error_code: row.error_code,
    retry_count: row.retry_count,
    created_at: row.created_at,
    submitted_at: row.submitted_at,
    last_failed_at: row.last_failed_at,
    completed_at: row.completed_at,
  };
}

function createSupabaseAdapter(
  scopedClient: SupabaseClient,
  adminClient: SupabaseClient | null,
): AssessmentDbAdapter {
  const requireAdmin = (): SupabaseClient => {
    if (!adminClient) {
      throw new HttpError(
        503,
        'SERVICE_ROLE_NOT_CONFIGURED',
        'Assessment write operations require SUPABASE_SERVICE_ROLE_KEY on the server.',
      );
    }
    return adminClient;
  };

  return {
    hasAdminClient(): boolean {
      return adminClient !== null;
    },

    async listActiveSkills(): Promise<SkillRow[]> {
      const { data, error } = await scopedClient
        .from('assessment_skills')
        .select(SKILL_COLUMNS)
        .eq('is_active', true)
        .order('display_order', { ascending: true });
      if (error) throwDbError(error, 'load assessment skills');
      return (data ?? []) as SkillRow[];
    },

    async getActiveSkillById(skillId: string): Promise<SkillRow | null> {
      const { data, error } = await scopedClient
        .from('assessment_skills')
        .select(SKILL_COLUMNS)
        .eq('id', skillId)
        .eq('is_active', true)
        .maybeSingle();
      if (error) throwDbError(error, 'fetch assessment skill');
      return (data as SkillRow | null) ?? null;
    },

    async listStudentAssessments(studentId: string, skillId?: string): Promise<AssessmentRow[]> {
      let query = scopedClient
        .from('skill_assessments')
        .select(ASSESSMENT_COLUMNS)
        .eq('student_id', studentId)
        .order('created_at', { ascending: false });
      if (skillId) {
        query = query.eq('skill_id', skillId);
      }
      const { data, error } = await query;
      if (error) throwDbError(error, 'list skill assessments');
      return (data ?? []) as AssessmentRow[];
    },

    async getStudentAssessmentById(assessmentId: string, studentId: string): Promise<AssessmentRow | null> {
      const { data, error } = await scopedClient
        .from('skill_assessments')
        .select(ASSESSMENT_COLUMNS)
        .eq('id', assessmentId)
        .eq('student_id', studentId)
        .maybeSingle();
      if (error) throwDbError(error, 'fetch skill assessment');
      return (data as AssessmentRow | null) ?? null;
    },

    async getMaxAttemptNumber(studentId: string, skillId: string): Promise<number> {
      const { data, error } = await scopedClient
        .from('skill_assessments')
        .select('attempt_number')
        .eq('student_id', studentId)
        .eq('skill_id', skillId)
        .order('attempt_number', { ascending: false })
        .limit(1)
        .maybeSingle();
      if (error) throwDbError(error, 'check attempt number');
      return data ? Number((data as { attempt_number: number }).attempt_number) : 0;
    },

    async getQuestionsByAssessmentId(assessmentId: string): Promise<QuestionRow[]> {
      const { data, error } = await scopedClient
        .from('assessment_questions')
        .select(QUESTION_COLUMNS)
        .eq('assessment_id', assessmentId)
        .order('question_number', { ascending: true });
      if (error) throwDbError(error, 'load assessment questions');
      return (data ?? []) as QuestionRow[];
    },

    async getAnswersByAssessmentId(assessmentId: string): Promise<AnswerRow[]> {
      const { data, error } = await scopedClient
        .from('assessment_answers')
        .select(ANSWER_COLUMNS)
        .eq('assessment_id', assessmentId);
      if (error) throwDbError(error, 'load assessment answers');
      return (data ?? []) as AnswerRow[];
    },

    async insertAssessmentInProgress(input): Promise<AssessmentRow> {
      const admin = requireAdmin();
      const { data, error } = await admin
        .from('skill_assessments')
        .insert({
          student_id: input.student_id,
          skill_id: input.skill_id,
          attempt_number: input.attempt_number,
          question_bank_version: input.question_bank_version,
          assessment_type: 'internal_diagnostic',
          status: 'in_progress',
          total_questions: 10,
          max_score: 100,
          mcq_score: null,
          descriptive_score: null,
          total_score: null,
          proficiency_band: null,
          result_summary: {},
          error_code: null,
          retry_count: 0,
          submitted_at: null,
          last_failed_at: null,
          completed_at: null,
        })
        .select(ASSESSMENT_COLUMNS)
        .single();
      if (error) throwDbError(error, 'create skill assessment');
      return data as AssessmentRow;
    },

    async insertQuestionSnapshots(assessmentId, questions): Promise<QuestionRow[]> {
      const admin = requireAdmin();
      const rows = questions.map((q) => ({
        assessment_id: assessmentId,
        question_number: q.question_number,
        difficulty: q.difficulty,
        question_type: q.question_type,
        prompt: q.prompt,
        options: q.question_type === 'mcq' ? q.options : null,
        max_marks: 10,
      }));
      const { data, error } = await admin
        .from('assessment_questions')
        .insert(rows)
        .select(QUESTION_COLUMNS)
        .order('question_number', { ascending: true });
      if (error) throwDbError(error, 'save assessment questions');
      return (data ?? []) as QuestionRow[];
    },

    async insertAnswerKeys(keys): Promise<void> {
      const admin = requireAdmin();
      const { error } = await admin.from('assessment_answer_keys').insert([...keys]);
      if (error) throwDbError(error, 'save assessment answer keys');
    },

    async getAnswerKeysByQuestionIds(questionIds): Promise<AnswerKeyRow[]> {
      const admin = requireAdmin();
      const { data, error } = await admin
        .from('assessment_answer_keys')
        .select(ANSWER_KEY_COLUMNS)
        .in('question_id', [...questionIds]);
      if (error) throwDbError(error, 'load assessment answer keys');
      return (data ?? []) as AnswerKeyRow[];
    },

    async insertUngradedAnswers(rows): Promise<AnswerRow[]> {
      const admin = requireAdmin();
      const payload = rows.map((r) => ({
        assessment_id: r.assessment_id,
        question_id: r.question_id,
        selected_option_id: r.selected_option_id,
        response_text: r.response_text,
        marks_awarded: null,
        evaluation_source: null,
        criterion_scores: [],
        feedback: null,
        submitted_at: r.submitted_at,
        evaluated_at: null,
      }));
      const { data, error } = await admin
        .from('assessment_answers')
        .insert(payload)
        .select(ANSWER_COLUMNS);
      if (error) throwDbError(error, 'save submitted answers');
      return (data ?? []) as AnswerRow[];
    },

    async transitionInProgressToEvaluating(assessmentId, submittedAt): Promise<AssessmentRow | null> {
      const admin = requireAdmin();
      const { data, error } = await admin
        .from('skill_assessments')
        .update({
          status: 'evaluating',
          submitted_at: submittedAt,
          error_code: null,
          mcq_score: null,
          descriptive_score: null,
          total_score: null,
          proficiency_band: null,
          completed_at: null,
        })
        .eq('id', assessmentId)
        .eq('status', 'in_progress')
        .select(ASSESSMENT_COLUMNS)
        .maybeSingle();
      if (error) throwDbError(error, 'start assessment evaluation');
      return (data as AssessmentRow | null) ?? null;
    },

    async transitionFailedToEvaluating(assessmentId, expectedRetryCount, nextRetryCount): Promise<AssessmentRow | null> {
      const admin = requireAdmin();
      const { data, error } = await admin
        .from('skill_assessments')
        .update({
          status: 'evaluating',
          retry_count: nextRetryCount,
          error_code: null,
          mcq_score: null,
          descriptive_score: null,
          total_score: null,
          proficiency_band: null,
          completed_at: null,
        })
        .eq('id', assessmentId)
        .eq('status', 'failed')
        .eq('retry_count', expectedRetryCount)
        .select(ASSESSMENT_COLUMNS)
        .maybeSingle();
      if (error) throwDbError(error, 'retry assessment evaluation');
      return (data as AssessmentRow | null) ?? null;
    },

    async updateAnswerGrading(assessmentId, answerId, grading): Promise<AnswerRow> {
      const admin = requireAdmin();
      const { data, error } = await admin
        .from('assessment_answers')
        .update({
          marks_awarded: grading.marks_awarded,
          evaluation_source: grading.evaluation_source,
          criterion_scores: grading.criterion_scores,
          feedback: grading.feedback,
          evaluated_at: grading.evaluated_at,
        })
        .eq('id', answerId)
        .eq('assessment_id', assessmentId)
        .select(ANSWER_COLUMNS)
        .single();
      if (error) throwDbError(error, 'save answer evaluation');
      return data as AnswerRow;
    },

    async transitionEvaluatingToCompleted(assessmentId, payload): Promise<AssessmentRow> {
      const admin = requireAdmin();
      const { data, error } = await admin
        .from('skill_assessments')
        .update({
          status: 'completed',
          mcq_score: payload.mcq_score,
          descriptive_score: payload.descriptive_score,
          total_score: payload.total_score,
          proficiency_band: payload.proficiency_band,
          result_summary: payload.result_summary,
          error_code: null,
          completed_at: payload.completed_at,
        })
        .eq('id', assessmentId)
        .eq('status', 'evaluating')
        .select(ASSESSMENT_COLUMNS)
        .single();
      if (error) throwDbError(error, 'complete skill assessment');
      return data as AssessmentRow;
    },

    async transitionEvaluatingToFailed(assessmentId, payload): Promise<AssessmentRow> {
      const admin = requireAdmin();
      const { data, error } = await admin
        .from('skill_assessments')
        .update({
          status: 'failed',
          error_code: toSafeErrorCode(payload.error_code),
          last_failed_at: payload.last_failed_at,
          mcq_score: null,
          descriptive_score: null,
          total_score: null,
          proficiency_band: null,
          completed_at: null,
        })
        .eq('id', assessmentId)
        .eq('status', 'evaluating')
        .select(ASSESSMENT_COLUMNS)
        .single();
      if (error) throwDbError(error, 'record failed assessment evaluation');
      return data as AssessmentRow;
    },
  };
}

export interface AssessmentServiceDeps {
  adapterFactory: (accessToken: string) => AssessmentDbAdapter;
  geminiInvoker: DescriptiveGeminiInvoker;
  isGeminiReady?: () => boolean;
  questionSampler?: (skillId: AssessmentSkillId) => SampledAssessmentQuestion[];
  questionBankVersion?: string;
}

export interface AssessmentService {
  listSkills(accessToken: string, studentId: string): Promise<AssessmentSkillRecord[]>;
  listAssessments(
    accessToken: string,
    studentId: string,
    skillId?: string,
  ): Promise<SkillAssessmentSummary[]>;
  createAssessment(
    accessToken: string,
    studentId: string,
    skillId: AssessmentSkillId,
  ): Promise<SkillAssessmentDetail>;
  getAssessmentDetail(
    accessToken: string,
    studentId: string,
    assessmentId: string,
  ): Promise<SkillAssessmentDetail>;
  submitAssessment(
    accessToken: string,
    studentId: string,
    assessmentId: string,
    answers: readonly SubmitAssessmentAnswerInput[],
  ): Promise<SkillAssessmentDetail>;
  retryAssessmentEvaluation(
    accessToken: string,
    studentId: string,
    assessmentId: string,
  ): Promise<SkillAssessmentDetail>;
}

export function createAssessmentService(deps: AssessmentServiceDeps): AssessmentService {
  const questionSampler = deps.questionSampler ?? sampleAssessmentQuestions;
  const questionBankVersion = deps.questionBankVersion ?? QUESTION_BANK_VERSION;
  const inFlightAssessments = new Set<string>();

  function assertGeminiReady(): void {
    if (deps.isGeminiReady && !deps.isGeminiReady()) {
      throw new HttpError(
        503,
        'GEMINI_NOT_CONFIGURED',
        'GEMINI_API_KEY is not configured on the server. Descriptive answer evaluation is currently unavailable.',
      );
    }
  }

  function buildReviewItems(
    status: AssessmentStatus,
    questions: readonly QuestionRow[],
    keys: readonly AnswerKeyRow[],
  ): AssessmentCompletedReviewItem[] | null {
    if (status !== 'completed') return null;
    const keyByQuestionId = new Map<string, AnswerKeyRow>();
    for (const k of keys) keyByQuestionId.set(k.question_id, k);
    return questions.map((q) => {
      const k = keyByQuestionId.get(q.id);
      return {
        question_id: q.id,
        correct_option_id: k?.question_type === 'mcq' ? (k.correct_option_id ?? null) : null,
        reference_answer: k?.reference_answer ?? null,
      };
    });
  }

  function validateSubmittedAnswersAgainstSnapshot(
    questions: readonly QuestionRow[],
    submitted: readonly SubmitAssessmentAnswerInput[],
  ): Array<{
    question_id: string;
    selected_option_id: string | null;
    response_text: string | null;
  }> {
    if (questions.length !== 10) {
      throw new HttpError(
        500,
        'INVALID_ASSESSMENT_SNAPSHOT',
        'Assessment question snapshot is incomplete and cannot be graded.',
      );
    }

    const questionById = new Map<string, QuestionRow>();
    for (const q of questions) questionById.set(q.id.toLowerCase(), q);

    const normalized: Array<{
      question_id: string;
      selected_option_id: string | null;
      response_text: string | null;
    }> = [];
    const seen = new Set<string>();

    for (const input of submitted) {
      const key = input.question_id.toLowerCase();
      const question = questionById.get(key);
      if (!question) {
        throw new HttpError(
          400,
          'INVALID_QUESTION_ID',
          'One or more submitted answers do not belong to this assessment.',
        );
      }
      if (seen.has(question.id)) {
        throw new HttpError(400, 'DUPLICATE_ANSWER', 'Duplicate answers submitted for the same question.');
      }
      seen.add(question.id);

      const hasOption =
        input.selected_option_id !== undefined && input.selected_option_id !== null;
      const hasText = input.response_text !== undefined && input.response_text !== null;

      if (question.question_type === 'mcq') {
        if (hasText) {
          throw new HttpError(
            400,
            'INVALID_MCQ_ANSWER',
            `Question ${question.question_number} is an MCQ and must not include response_text.`,
          );
        }
        if (!hasOption) {
          throw new HttpError(
            400,
            'MISSING_MCQ_OPTION',
            `Question ${question.question_number} requires a selected_option_id.`,
          );
        }
        const trimmedOptionId = input.selected_option_id!.trim();
        const validIds = new Set((question.options ?? []).map((o) => o.id));
        if (!validIds.has(trimmedOptionId)) {
          throw new HttpError(
            400,
            'INVALID_MCQ_OPTION',
            `Selected option for question ${question.question_number} is not valid.`,
          );
        }
        normalized.push({
          question_id: question.id,
          selected_option_id: trimmedOptionId,
          response_text: null,
        });
      } else {
        if (hasOption) {
          throw new HttpError(
            400,
            'INVALID_DESCRIPTIVE_ANSWER',
            `Question ${question.question_number} is descriptive and must not include selected_option_id.`,
          );
        }
        if (!hasText || input.response_text!.trim().length === 0) {
          throw new HttpError(
            400,
            'EMPTY_DESCRIPTIVE_ANSWER',
            `Question ${question.question_number} requires a non-empty descriptive answer.`,
          );
        }
        if (input.response_text!.length > 2500) {
          throw new HttpError(
            400,
            'DESCRIPTIVE_ANSWER_TOO_LONG',
            `Question ${question.question_number} exceeds the 2500 character limit.`,
          );
        }
        normalized.push({
          question_id: question.id,
          selected_option_id: null,
          response_text: input.response_text!,
        });
      }
    }

    if (normalized.length !== 10 || seen.size !== 10) {
      throw new HttpError(
        400,
        'INCOMPLETE_SUBMISSION',
        'All 10 questions must be answered before submitting.',
      );
    }

    return normalized;
  }

  function validateExistingSubmittedAnswers(
    assessment: AssessmentRow,
    questions: readonly QuestionRow[],
    existingAnswers: readonly AnswerRow[],
  ): string {
    if (existingAnswers.length !== 10) {
      throw new HttpError(
        409,
        'INCOMPLETE_EXISTING_SUBMISSION',
        'A partial answer set was detected for this assessment and cannot be evaluated automatically.',
      );
    }

    if (questions.length !== 10) {
      throw new HttpError(
        409,
        'INCONSISTENT_EXISTING_SUBMISSION',
        'Assessment question snapshot is incomplete and cannot be recovered safely.',
      );
    }

    const questionById = new Map<string, QuestionRow>();
    for (const q of questions) questionById.set(q.id, q);

    const seen = new Set<string>();
    let maxSubmittedMs = Date.parse(assessment.created_at);
    if (Number.isNaN(maxSubmittedMs)) {
      maxSubmittedMs = Date.now();
    }

    for (const ans of existingAnswers) {
      if (ans.assessment_id !== assessment.id) {
        throw new HttpError(
          409,
          'INCONSISTENT_EXISTING_SUBMISSION',
          'Existing submitted answers do not match this assessment.',
        );
      }
      const question = questionById.get(ans.question_id);
      if (!question || seen.has(question.id)) {
        throw new HttpError(
          409,
          'INCONSISTENT_EXISTING_SUBMISSION',
          'Existing submitted answers contain invalid or duplicate question references.',
        );
      }
      seen.add(question.id);

      const submittedMs = Date.parse(ans.submitted_at);
      if (Number.isNaN(submittedMs)) {
        throw new HttpError(
          409,
          'INCONSISTENT_EXISTING_SUBMISSION',
          'Existing submitted answers contain an invalid submission timestamp.',
        );
      }
      if (submittedMs > maxSubmittedMs) {
        maxSubmittedMs = submittedMs;
      }

      if (question.question_type === 'mcq') {
        const validIds = new Set((question.options ?? []).map((o) => o.id));
        if (
          ans.response_text !== null ||
          !ans.selected_option_id ||
          ans.selected_option_id !== ans.selected_option_id.trim() ||
          !validIds.has(ans.selected_option_id)
        ) {
          throw new HttpError(
            409,
            'INCONSISTENT_EXISTING_SUBMISSION',
            'Existing submitted MCQ answers failed integrity checks.',
          );
        }
      } else {
        if (
          ans.selected_option_id !== null ||
          ans.response_text === null ||
          ans.response_text.trim().length === 0 ||
          ans.response_text.length > 2500
        ) {
          throw new HttpError(
            409,
            'INCONSISTENT_EXISTING_SUBMISSION',
            'Existing submitted descriptive answers failed integrity checks.',
          );
        }
      }
    }

    if (seen.size !== 10) {
      throw new HttpError(
        409,
        'INCONSISTENT_EXISTING_SUBMISSION',
        'Existing submitted answers do not cover all 10 assessment questions.',
      );
    }

    return clampIsoAfter(maxSubmittedMs, assessment.created_at);
  }

  function submittedAnswersMatchExisting(
    existingAnswers: readonly AnswerRow[],
    incoming: ReadonlyArray<{
      question_id: string;
      selected_option_id: string | null;
      response_text: string | null;
    }>,
  ): boolean {
    const existingByQ = new Map<string, AnswerRow>();
    for (const a of existingAnswers) existingByQ.set(a.question_id, a);
    if (existingByQ.size !== incoming.length) return false;
    for (const item of incoming) {
      const prev = existingByQ.get(item.question_id);
      if (!prev) return false;
      if (prev.selected_option_id !== item.selected_option_id) return false;
      if (prev.response_text !== item.response_text) return false;
    }
    return true;
  }

  function buildDifficultyBreakdown(
    questions: readonly QuestionRow[],
    marksByQuestionId: Map<string, number>,
  ): AssessmentDifficultyBreakdown[] {
    return DIFFICULTY_ORDER.map((difficulty) => {
      const group = questions.filter((q) => q.difficulty === difficulty);
      const score = group.reduce((sum, q) => sum + (marksByQuestionId.get(q.id) ?? 0), 0);
      return {
        difficulty,
        questions: group.length,
        score,
        max_score: group.length * 10,
      };
    });
  }

  async function runEvaluationWorkflow(
    adapter: AssessmentDbAdapter,
    evaluatingAssessment: AssessmentRow,
    skillName: string,
    questions: readonly QuestionRow[],
    answers: readonly AnswerRow[],
  ): Promise<SkillAssessmentDetail> {
    const answerByQuestionId = new Map<string, AnswerRow>();
    for (const a of answers) answerByQuestionId.set(a.question_id, a);

    try {
      if (questions.length !== 10 || answers.length !== 10) {
        throw new InvalidEvaluationOutputError('Assessment must have exactly 10 questions and 10 answers.');
      }

      const answerKeys = await adapter.getAnswerKeysByQuestionIds(questions.map((q) => q.id));
      const keyByQuestionId = new Map<string, AnswerKeyRow>();
      for (const k of answerKeys) keyByQuestionId.set(k.question_id, k);

      if (keyByQuestionId.size !== 10) {
        throw new HttpError(500, 'MISSING_ANSWER_KEYS', 'Assessment answer keys are incomplete.');
      }

      // 1. Separate MCQs (deterministic backend grading) and descriptive (Gemini rubric grading)
      const mcqQuestions = questions.filter((q) => q.question_type === 'mcq');
      const descriptiveQuestions = questions.filter((q) => q.question_type === 'descriptive');

      if (mcqQuestions.length !== 7 || descriptiveQuestions.length !== 3) {
        throw new HttpError(
          500,
          'INVALID_QUESTION_BLUEPRINT',
          'Assessment snapshot does not match the 7 MCQ + 3 descriptive blueprint.',
        );
      }

      const descriptiveTargets: DescriptiveEvalTarget[] = descriptiveQuestions.map((q) => {
        const key = keyByQuestionId.get(q.id);
        const answer = answerByQuestionId.get(q.id);
        if (!key || !key.rubric_criteria || !answer || !answer.response_text) {
          throw new HttpError(
            500,
            'MISSING_DESCRIPTIVE_DATA',
            'Descriptive question rubric or submitted response is missing.',
          );
        }
        return {
          question_id: q.id,
          question_number: q.question_number,
          difficulty: q.difficulty as 'medium' | 'hard' | 'advanced',
          prompt: q.prompt,
          rubric_criteria: key.rubric_criteria,
          reference_answer: key.reference_answer,
          response_text: answer.response_text,
        };
      });

      const localInjectionDetected = descriptiveTargets.some((t) =>
        hasPotentialPromptInjection(t.response_text),
      );

      // 2. Evaluate the 3 descriptive answers with strict trust-boundary separation
      const promptParts = buildDescriptiveEvaluationPromptParts(skillName, descriptiveTargets);
      const geminiOutput = await deps.geminiInvoker({
        taskInstruction: promptParts.taskInstruction,
        userInput: promptParts.userInput,
        responseSchema: GEMINI_ASSESSMENT_EVAL_JSON_SCHEMA,
      });

      // Strictly parse & validate criterion points; totals are recomputed strictly on backend
      const validatedDescriptive = parseAndValidateDescriptiveEvaluation(
        geminiOutput.text,
        descriptiveTargets,
      );

      // 3. Persist deterministic MCQ grading + Gemini descriptive grading
      const updatedAnswers: AnswerRow[] = [];
      const marksByQuestionId = new Map<string, number>();
      let mcqScore = 0;
      let mcqCorrectCount = 0;
      let descriptiveScore = 0;

      for (const q of mcqQuestions) {
        const key = keyByQuestionId.get(q.id)!;
        const answer = answerByQuestionId.get(q.id)!;
        const isCorrect = answer.selected_option_id === key.correct_option_id;
        const marks = isCorrect ? 10 : 0;
        const correctOptText =
          (q.options ?? []).find((opt) => opt.id === key.correct_option_id)?.text ??
          key.correct_option_id ??
          '';
        const feedback = isCorrect
          ? 'Correct answer selected.'
          : `Incorrect. Correct option: ${key.correct_option_id}) ${correctOptText}`;
        const evaluatedAt = clampIsoAfter(Date.now(), answer.submitted_at);

        const updated = await adapter.updateAnswerGrading(evaluatingAssessment.id, answer.id, {
          marks_awarded: marks,
          evaluation_source: 'deterministic_mcq',
          criterion_scores: [],
          feedback: feedback.slice(0, 1500),
          evaluated_at: evaluatedAt,
        });
        updatedAnswers.push(updated);
        marksByQuestionId.set(q.id, marks);
        mcqScore += marks;
        if (isCorrect) mcqCorrectCount += 1;
      }

      for (const q of descriptiveQuestions) {
        const answer = answerByQuestionId.get(q.id)!;
        const descEval = validatedDescriptive.evaluations.get(q.id);
        if (!descEval) {
          throw new InvalidEvaluationOutputError(
            `Missing validated evaluation for question ${q.question_number}.`,
          );
        }
        const evaluatedAt = clampIsoAfter(Date.now(), answer.submitted_at);

        const updated = await adapter.updateAnswerGrading(evaluatingAssessment.id, answer.id, {
          marks_awarded: descEval.marks_awarded,
          evaluation_source: 'gemini_rubric',
          criterion_scores: descEval.criterion_scores,
          feedback: descEval.feedback,
          evaluated_at: evaluatedAt,
        });
        updatedAnswers.push(updated);
        marksByQuestionId.set(q.id, descEval.marks_awarded);
        descriptiveScore += descEval.marks_awarded;
      }

      // 4. Compute final totals & proficiency band strictly on the backend
      const totalScore = mcqScore + descriptiveScore;
      const proficiencyBand = computeProficiencyBand(totalScore);
      const difficultyBreakdown = buildDifficultyBreakdown(questions, marksByQuestionId);

      const resultSummary: AssessmentResultSummary = {
        assessment_type: 'internal_diagnostic',
        disclaimer: INTERNAL_DIAGNOSTIC_DISCLAIMER,
        mcq_correct_count: mcqCorrectCount,
        mcq_total_count: mcqQuestions.length,
        descriptive_total_count: descriptiveQuestions.length,
        difficulty_breakdown: difficultyBreakdown,
        strengths: validatedDescriptive.strengths,
        areas_for_improvement: validatedDescriptive.areas_for_improvement,
        model: geminiOutput.model,
        prompt_injection_flagged: localInjectionDetected || geminiOutput.injectionFlagged,
      };

      const completedAt = clampIsoAfter(
        Date.now(),
        evaluatingAssessment.submitted_at,
        evaluatingAssessment.last_failed_at,
      );

      const completedRow = await adapter.transitionEvaluatingToCompleted(evaluatingAssessment.id, {
        mcq_score: mcqScore,
        descriptive_score: descriptiveScore,
        total_score: totalScore,
        proficiency_band: proficiencyBand,
        result_summary: resultSummary,
        completed_at: completedAt,
      });

      const orderByQuestionId = new Map<string, number>();
      questions.forEach((q) => orderByQuestionId.set(q.id, q.question_number));
      updatedAnswers.sort(
        (a, b) =>
          (orderByQuestionId.get(a.question_id) ?? 0) -
          (orderByQuestionId.get(b.question_id) ?? 0),
      );

      return {
        ...toSummary(completedRow, skillName),
        questions: questions.map(sanitizeQuestionPublic),
        answers: updatedAnswers.map((a) => sanitizeAnswerPublic(a, true)),
        review: buildReviewItems('completed', questions, answerKeys),
      };
    } catch (err) {
      let safeCode = 'EVALUATION_FAILED';
      let httpStatus = 502;
      let userMessage =
        'Descriptive answer evaluation failed. Your submitted answers were preserved safely—please retry evaluation.';

      if (err instanceof GeminiServiceError) {
        safeCode = err.code;
        httpStatus = err.httpStatus;
        userMessage = `${err.message} Your submitted answers were preserved safely—you can retry evaluation.`;
      } else if (err instanceof InvalidEvaluationOutputError) {
        safeCode = err.code;
        httpStatus = 502;
        userMessage =
          'The evaluation response did not satisfy rubric validation. Your submitted answers were preserved safely—please retry evaluation.';
      } else if (err instanceof HttpError) {
        safeCode = err.code;
        httpStatus = err.status >= 400 ? err.status : 500;
        userMessage = `${err.message} Your submitted answers were preserved safely—please retry evaluation.`;
      }

      const lastFailedAt = clampIsoAfter(
        Date.now(),
        evaluatingAssessment.submitted_at,
        evaluatingAssessment.last_failed_at,
      );

      try {
        await adapter.transitionEvaluatingToFailed(evaluatingAssessment.id, {
          error_code: toSafeErrorCode(safeCode),
          last_failed_at: lastFailedAt,
        });
      } catch (recordErr) {
        console.error(
          '[VidyaGuide AI] Failed to persist assessment failed status:',
          recordErr instanceof Error ? recordErr.name : 'unknown',
        );
      }

      throw new HttpError(httpStatus, toSafeErrorCode(safeCode), userMessage);
    }
  }

  return {
    async listSkills(accessToken, studentId): Promise<AssessmentSkillRecord[]> {
      const adapter = deps.adapterFactory(accessToken);
      const [skills, attempts] = await Promise.all([
        adapter.listActiveSkills(),
        adapter.listStudentAssessments(studentId),
      ]);

      return skills.map((skill) => {
        const skillAttempts = attempts.filter((a) => a.skill_id === skill.id);
        const completed = skillAttempts.filter(
          (a) => a.status === 'completed' && a.total_score !== null,
        );
        const bestScore =
          completed.length > 0
            ? Math.max(...completed.map((a) => a.total_score as number))
            : null;
        const latest = skillAttempts[0] ?? null;

        return {
          id: skill.id,
          name: skill.name,
          category: skill.category,
          description: skill.description,
          display_order: skill.display_order,
          attempts_count: skillAttempts.length,
          completed_count: completed.length,
          best_score: bestScore,
          latest_attempt_status: latest?.status ?? null,
          latest_attempt_id: latest?.id ?? null,
        };
      });
    },

    async listAssessments(accessToken, studentId, skillId): Promise<SkillAssessmentSummary[]> {
      if (skillId && !isApprovedAssessmentSkillId(skillId)) {
        throw new HttpError(400, 'INVALID_SKILL_ID', 'Select a valid assessment skill.');
      }
      const adapter = deps.adapterFactory(accessToken);
      const [skills, rows] = await Promise.all([
        adapter.listActiveSkills(),
        adapter.listStudentAssessments(studentId, skillId),
      ]);
      const skillNames = new Map(skills.map((s) => [s.id, s.name]));
      return rows.map((row) => toSummary(row, skillNames.get(row.skill_id)));
    },

    async createAssessment(accessToken, studentId, skillId): Promise<SkillAssessmentDetail> {
      if (!isApprovedAssessmentSkillId(skillId)) {
        throw new HttpError(400, 'INVALID_SKILL_ID', 'Select one of the approved assessment skills.');
      }

      const adapter = deps.adapterFactory(accessToken);
      const skill = await adapter.getActiveSkillById(skillId);
      if (!skill) {
        throw new HttpError(404, 'SKILL_NOT_FOUND', 'The selected assessment skill is unavailable.');
      }

      if (!adapter.hasAdminClient()) {
        throw new HttpError(
          503,
          'SERVICE_ROLE_NOT_CONFIGURED',
          'Assessment creation requires SUPABASE_SERVICE_ROLE_KEY on the server.',
        );
      }

      // Sample and verify exact 10-question blueprint in memory before any DB write
      const sampled = questionSampler(skillId);
      if (sampled.length !== 10) {
        throw new HttpError(500, 'QUESTION_BANK_ERROR', 'Unable to prepare a 10-question assessment.');
      }

      let createdRow: AssessmentRow | null = null;
      for (let attempt = 1; attempt <= 3; attempt += 1) {
        const maxAttempt = await adapter.getMaxAttemptNumber(studentId, skillId);
        try {
          createdRow = await adapter.insertAssessmentInProgress({
            student_id: studentId,
            skill_id: skillId,
            attempt_number: maxAttempt + 1,
            question_bank_version: questionBankVersion,
          });
          break;
        } catch (err) {
          if (isUniqueConflict(err) && attempt < 3) {
            continue;
          }
          throw err;
        }
      }

      if (!createdRow) {
        throw new HttpError(409, 'ASSESSMENT_CREATION_CONFLICT', 'Could not allocate an attempt number. Please try again.');
      }

      const questionRows = await adapter.insertQuestionSnapshots(createdRow.id, sampled);
      const sampledByNumber = new Map<number, SampledAssessmentQuestion>();
      for (const s of sampled) sampledByNumber.set(s.question_number, s);

      const answerKeys = questionRows.map((q) => {
        const source = sampledByNumber.get(q.question_number);
        if (!source) {
          throw new HttpError(500, 'QUESTION_SNAPSHOT_MISMATCH', 'Snapshot mismatch while saving answer keys.');
        }
        return {
          question_id: q.id,
          question_type: q.question_type,
          correct_option_id: source.correct_option_id,
          rubric_criteria: source.rubric_criteria,
          reference_answer: source.reference_answer,
        };
      });

      await adapter.insertAnswerKeys(answerKeys);

      // NEVER return correct_option_id, rubric_criteria, or reference_answer on creation
      return {
        ...toSummary(createdRow, skill.name),
        questions: questionRows.map(sanitizeQuestionPublic),
        answers: [],
        review: null,
      };
    },

    async getAssessmentDetail(accessToken, studentId, assessmentId): Promise<SkillAssessmentDetail> {
      const adapter = deps.adapterFactory(accessToken);
      const assessment = await adapter.getStudentAssessmentById(assessmentId, studentId);
      if (!assessment) {
        throw new HttpError(404, 'ASSESSMENT_NOT_FOUND', 'Skill assessment not found.');
      }

      const [skill, questions, answers] = await Promise.all([
        adapter.getActiveSkillById(assessment.skill_id),
        adapter.getQuestionsByAssessmentId(assessment.id),
        adapter.getAnswersByAssessmentId(assessment.id),
      ]);

      const orderByQuestionId = new Map<string, number>();
      questions.forEach((q) => orderByQuestionId.set(q.id, q.question_number));
      const sortedAnswers = [...answers].sort(
        (a, b) =>
          (orderByQuestionId.get(a.question_id) ?? 0) -
          (orderByQuestionId.get(b.question_id) ?? 0),
      );

      // STRICTLY expose review data (correct option + reference answer, never rubrics)
      // ONLY after status reaches 'completed'.
      let review: AssessmentCompletedReviewItem[] | null = null;
      if (assessment.status === 'completed' && adapter.hasAdminClient() && questions.length > 0) {
        const keys = await adapter.getAnswerKeysByQuestionIds(questions.map((q) => q.id));
        review = buildReviewItems('completed', questions, keys);
      }

      const includeGrading = assessment.status === 'completed';

      return {
        ...toSummary(assessment, skill?.name),
        questions: questions.map(sanitizeQuestionPublic),
        answers: sortedAnswers.map((a) => sanitizeAnswerPublic(a, includeGrading)),
        review,
      };
    },

    async submitAssessment(accessToken, studentId, assessmentId, answers): Promise<SkillAssessmentDetail> {
      if (inFlightAssessments.has(assessmentId)) {
        throw new HttpError(
          409,
          'ASSESSMENT_SUBMIT_IN_PROGRESS',
          'This assessment is already being submitted or evaluated.',
        );
      }
      inFlightAssessments.add(assessmentId);

      try {
        const adapter = deps.adapterFactory(accessToken);
        const assessment = await adapter.getStudentAssessmentById(assessmentId, studentId);
        if (!assessment) {
          throw new HttpError(404, 'ASSESSMENT_NOT_FOUND', 'Skill assessment not found.');
        }

        if (assessment.status === 'completed') {
          throw new HttpError(
            409,
            'ASSESSMENT_ALREADY_COMPLETED',
            'This assessment is already completed and cannot be resubmitted.',
          );
        }
        if (assessment.status === 'evaluating') {
          throw new HttpError(
            409,
            'ASSESSMENT_EVALUATING',
            'This assessment is currently being evaluated.',
          );
        }
        if (assessment.status === 'failed') {
          throw new HttpError(
            409,
            'ASSESSMENT_NEEDS_RETRY',
            'Your answers were already submitted. Use the retry endpoint to re-run evaluation without resubmitting.',
          );
        }

        if (!adapter.hasAdminClient()) {
          throw new HttpError(
            503,
            'SERVICE_ROLE_NOT_CONFIGURED',
            'Assessment evaluation requires SUPABASE_SERVICE_ROLE_KEY on the server.',
          );
        }

        assertGeminiReady();

        const [skill, questions, existingAnswers] = await Promise.all([
          adapter.getActiveSkillById(assessment.skill_id),
          adapter.getQuestionsByAssessmentId(assessment.id),
          adapter.getAnswersByAssessmentId(assessment.id),
        ]);

        const normalizedAnswers = validateSubmittedAnswersAgainstSnapshot(questions, answers);

        let answersForEvaluation: AnswerRow[];
        let submittedAt: string;

        if (existingAnswers.length > 0) {
          // Safe recovery path when all 10 valid answers were inserted previously
          // while status remained 'in_progress' (e.g., transient transition failure).
          submittedAt = validateExistingSubmittedAnswers(assessment, questions, existingAnswers);
          if (!submittedAnswersMatchExisting(existingAnswers, normalizedAnswers)) {
            throw new HttpError(
              409,
              'DUPLICATE_SUBMISSION',
              'Answers were already submitted for this assessment and cannot be modified. Retry with the original responses or call the retry endpoint to resume evaluation.',
            );
          }
          answersForEvaluation = existingAnswers;
        } else {
          submittedAt = clampIsoAfter(Date.now(), assessment.created_at);

          // CRITICAL (003_skill_assessments.sql rule):
          // Insert all 10 ungraded answers WHILE parent status is STILL 'in_progress'.
          try {
            answersForEvaluation = await adapter.insertUngradedAnswers(
              normalizedAnswers.map((a) => ({
                assessment_id: assessment.id,
                question_id: a.question_id,
                selected_option_id: a.selected_option_id,
                response_text: a.response_text,
                submitted_at: submittedAt,
              })),
            );
          } catch (err) {
            if (isUniqueConflict(err)) {
              throw new HttpError(
                409,
                'DUPLICATE_SUBMISSION',
                'Answers have already been submitted for this assessment.',
              );
            }
            throw err;
          }
        }

        // Now transition in_progress -> evaluating (locks answer inserts permanently)
        const evaluatingRow = await adapter.transitionInProgressToEvaluating(
          assessment.id,
          submittedAt,
        );
        if (!evaluatingRow) {
          throw new HttpError(
            409,
            'ASSESSMENT_STATE_CONFLICT',
            'This assessment is no longer in progress and cannot be submitted.',
          );
        }

        return await runEvaluationWorkflow(
          adapter,
          evaluatingRow,
          skill?.name ?? assessment.skill_id,
          questions,
          answersForEvaluation,
        );
      } finally {
        inFlightAssessments.delete(assessmentId);
      }
    },

    async retryAssessmentEvaluation(accessToken, studentId, assessmentId): Promise<SkillAssessmentDetail> {
      if (inFlightAssessments.has(assessmentId)) {
        throw new HttpError(
          409,
          'ASSESSMENT_EVALUATING',
          'This assessment is already being evaluated.',
        );
      }
      inFlightAssessments.add(assessmentId);

      try {
        const adapter = deps.adapterFactory(accessToken);
        const assessment = await adapter.getStudentAssessmentById(assessmentId, studentId);
        if (!assessment) {
          throw new HttpError(404, 'ASSESSMENT_NOT_FOUND', 'Skill assessment not found.');
        }

        if (assessment.status === 'completed') {
          throw new HttpError(
            409,
            'ASSESSMENT_ALREADY_COMPLETED',
            'Completed assessments are immutable and cannot be retried.',
          );
        }
        if (assessment.status === 'evaluating') {
          throw new HttpError(
            409,
            'ASSESSMENT_EVALUATING',
            'This assessment is currently being evaluated.',
          );
        }

        if (!adapter.hasAdminClient()) {
          throw new HttpError(
            503,
            'SERVICE_ROLE_NOT_CONFIGURED',
            'Assessment evaluation requires SUPABASE_SERVICE_ROLE_KEY on the server.',
          );
        }

        assertGeminiReady();

        const [skill, questions, preservedAnswers] = await Promise.all([
          adapter.getActiveSkillById(assessment.skill_id),
          adapter.getQuestionsByAssessmentId(assessment.id),
          adapter.getAnswersByAssessmentId(assessment.id),
        ]);

        if (assessment.status === 'in_progress') {
          if (preservedAnswers.length === 0) {
            throw new HttpError(
              409,
              'ASSESSMENT_NOT_SUBMITTED',
              'Submit your assessment answers before retrying evaluation.',
            );
          }

          // Safe recovery path for in_progress with 10 valid preserved answers
          const recoverySubmittedAt = validateExistingSubmittedAnswers(
            assessment,
            questions,
            preservedAnswers,
          );
          const evaluatingRow = await adapter.transitionInProgressToEvaluating(
            assessment.id,
            recoverySubmittedAt,
          );
          if (!evaluatingRow) {
            throw new HttpError(
              409,
              'ASSESSMENT_STATE_CONFLICT',
              'This assessment is no longer in progress and cannot be recovered.',
            );
          }

          return await runEvaluationWorkflow(
            adapter,
            evaluatingRow,
            skill?.name ?? assessment.skill_id,
            questions,
            preservedAnswers,
          );
        }

        if (preservedAnswers.length !== 10) {
          throw new HttpError(
            409,
            'MISSING_SUBMITTED_ANSWERS',
            'Cannot retry evaluation because the 10 submitted answers could not be loaded.',
          );
        }

        // Transition failed -> evaluating (optimistically checked retry_count + 1, preserves answers/timestamps)
        const evaluatingRow = await adapter.transitionFailedToEvaluating(
          assessment.id,
          assessment.retry_count,
          assessment.retry_count + 1,
        );
        if (!evaluatingRow) {
          throw new HttpError(
            409,
            'ASSESSMENT_STATE_CONFLICT',
            'This assessment is no longer in a retryable failed state.',
          );
        }

        return await runEvaluationWorkflow(
          adapter,
          evaluatingRow,
          skill?.name ?? assessment.skill_id,
          questions,
          preservedAnswers,
        );
      } finally {
        inFlightAssessments.delete(assessmentId);
      }
    },
  };
}

export function createSupabaseAssessmentService(
  env: ServerEnvConfig,
  geminiService: GeminiService = new GeminiService(env),
): AssessmentService {
  const adminClient = getSupabaseAdminClient(env);

  return createAssessmentService({
    adapterFactory: (accessToken) =>
      createSupabaseAdapter(createScopedSupabaseClient(env, accessToken), adminClient),
    isGeminiReady: () => Boolean(env.geminiApiKey),
    geminiInvoker: async ({ taskInstruction, userInput, responseSchema }) => {
      const output = await geminiService.generateStructured({
        taskInstruction,
        userInput,
        inputLabel: 'assessment_descriptive_answers',
        responseSchema,
        thinkingLevel: 'medium',
        maxAttempts: 2,
      });
      return {
        text: output.text,
        model: output.model,
        injectionFlagged: output.injectionFlagged,
      };
    },
  });
}
