import test from 'node:test';
import assert from 'node:assert/strict';
import type {
  AssessmentQuestionPublic,
  SkillAssessmentSummary,
} from '../shared/types.ts';
import {
  DESCRIPTIVE_MAX_CHARS,
  buildSubmissionPayload,
  canExposeGradingDetails,
  formatApiErrorMessage,
  formatFailureCodeMessage,
  formatRetryCountLabel,
  getBestCompletedSummaryForSkill,
  getLatestSummaryForSkill,
  validateAllDraftAnswers,
  validateDraftAnswer,
} from '../src/lib/assessmentPresentation.ts';

const SAMPLE_MCQ: AssessmentQuestionPublic = {
  id: '00000000-0000-4000-8000-000000000001',
  question_number: 1,
  difficulty: 'easy',
  question_type: 'mcq',
  prompt: 'Which clause filters grouped rows?',
  options: [
    { id: 'a', text: 'WHERE' },
    { id: 'b', text: 'HAVING' },
  ],
  max_marks: 10,
};

const SAMPLE_DESC: AssessmentQuestionPublic = {
  id: '00000000-0000-4000-8000-000000000002',
  question_number: 2,
  difficulty: 'medium',
  question_type: 'descriptive',
  prompt: 'Explain indexing trade-offs.',
  options: null,
  max_marks: 10,
};

function makeSummary(overrides: Partial<SkillAssessmentSummary>): SkillAssessmentSummary {
  return {
    id: 'a-1',
    student_id: 's-1',
    skill_id: 'sql-databases',
    attempt_number: 1,
    question_bank_version: 'v1.0.0',
    assessment_type: 'internal_diagnostic',
    status: 'completed',
    total_questions: 10,
    max_score: 100,
    mcq_score: 50,
    descriptive_score: 20,
    total_score: 70,
    proficiency_band: 'Intermediate',
    result_summary: {},
    error_code: null,
    retry_count: 0,
    created_at: '2026-12-20T10:00:00.000Z',
    submitted_at: '2026-12-20T10:15:00.000Z',
    last_failed_at: null,
    completed_at: '2026-12-20T10:16:00.000Z',
    ...overrides,
  };
}

test('validateDraftAnswer enforces required MCQ option membership and descriptive 2500-char limit', () => {
  assert.ok(validateDraftAnswer(SAMPLE_MCQ, undefined));
  assert.ok(validateDraftAnswer(SAMPLE_MCQ, { selected_option_id: 'z', response_text: '' }));
  assert.equal(validateDraftAnswer(SAMPLE_MCQ, { selected_option_id: 'b', response_text: '' }), null);

  assert.ok(validateDraftAnswer(SAMPLE_DESC, undefined));
  assert.ok(validateDraftAnswer(SAMPLE_DESC, { selected_option_id: null, response_text: '   ' }));
  assert.equal(
    validateDraftAnswer(SAMPLE_DESC, {
      selected_option_id: null,
      response_text: 'a'.repeat(DESCRIPTIVE_MAX_CHARS),
    }),
    null,
  );
  assert.ok(
    validateDraftAnswer(SAMPLE_DESC, {
      selected_option_id: null,
      response_text: 'a'.repeat(DESCRIPTIVE_MAX_CHARS + 1),
    }),
  );
});

test('validateAllDraftAnswers and buildSubmissionPayload produce exact backend contract', () => {
  const drafts = {
    [SAMPLE_MCQ.id]: { selected_option_id: 'b', response_text: 'ignored stray text' },
    [SAMPLE_DESC.id]: { selected_option_id: 'a', response_text: 'Clear explanation.' },
  };
  assert.deepEqual(validateAllDraftAnswers([SAMPLE_DESC, SAMPLE_MCQ], drafts), {});

  const payload = buildSubmissionPayload([SAMPLE_DESC, SAMPLE_MCQ], drafts);
  assert.deepEqual(payload, [
    { question_id: SAMPLE_MCQ.id, selected_option_id: 'b', response_text: null },
    { question_id: SAMPLE_DESC.id, selected_option_id: null, response_text: 'Clear explanation.' },
  ]);
});

test('canExposeGradingDetails strictly allows completed status only', () => {
  assert.equal(canExposeGradingDetails('in_progress'), false);
  assert.equal(canExposeGradingDetails('evaluating'), false);
  assert.equal(canExposeGradingDetails('failed'), false);
  assert.equal(canExposeGradingDetails('completed'), true);
});

test('skill dashboard helpers select backend-reported proficiency and latest attempt accurately', () => {
  const history: SkillAssessmentSummary[] = [
    makeSummary({
      id: 'attempt-1',
      attempt_number: 1,
      status: 'completed',
      total_score: 62,
      proficiency_band: 'Intermediate',
      created_at: '2026-12-10T10:00:00.000Z',
    }),
    makeSummary({
      id: 'attempt-2',
      attempt_number: 2,
      status: 'completed',
      total_score: 84,
      proficiency_band: 'Strong',
      created_at: '2026-12-15T10:00:00.000Z',
    }),
    makeSummary({
      id: 'attempt-3',
      attempt_number: 3,
      status: 'failed',
      total_score: null,
      proficiency_band: null,
      created_at: '2026-12-20T10:00:00.000Z',
    }),
    makeSummary({
      id: 'other-skill',
      skill_id: 'rest-apis-backend',
      attempt_number: 1,
      status: 'completed',
      total_score: 95,
      proficiency_band: 'Strong',
      created_at: '2026-12-21T10:00:00.000Z',
    }),
  ];

  const bestSql = getBestCompletedSummaryForSkill(history, 'sql-databases');
  assert.equal(bestSql?.id, 'attempt-2');
  assert.equal(bestSql?.proficiency_band, 'Strong');

  const latestSql = getLatestSummaryForSkill(history, 'sql-databases');
  assert.equal(latestSql?.id, 'attempt-3');
  assert.equal(latestSql?.status, 'failed');

  assert.equal(getBestCompletedSummaryForSkill(history, 'git-software-engineering'), null);
  assert.equal(getLatestSummaryForSkill(history, 'git-software-engineering'), null);
});

test('error formatting converts network failures (including Safari) and backend codes into calm guidance', () => {
  assert.match(formatApiErrorMessage(new TypeError('Failed to fetch'), 'fallback'), /network error/i);
  assert.match(formatApiErrorMessage(new TypeError('Load failed'), 'fallback'), /network error/i);
  assert.match(formatFailureCodeMessage('GEMINI_RATE_LIMITED'), /rate-limited/i);
  assert.match(formatFailureCodeMessage('GEMINI_TIMEOUT'), /timed out/i);
  assert.match(formatFailureCodeMessage('INVALID_GEMINI_OUTPUT'), /validation/i);
  assert.match(formatFailureCodeMessage('UNKNOWN'), /preserved safely/i);
  assert.equal(formatRetryCountLabel(1), '1 retry');
  assert.equal(formatRetryCountLabel(2), '2 retries');
});
