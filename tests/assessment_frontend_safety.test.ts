import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type {
  AssessmentQuestionPublic,
  AssessmentSkillRecord,
  AssessmentStatus,
  SkillAssessmentDetail,
  SkillAssessmentSummary,
} from '../shared/types.ts';
import {
  DESCRIPTIVE_MAX_CHARS,
  DRAFT_MAX_OPTION_ID_LENGTH,
  DRAFT_MAX_STORAGE_BYTES,
  DRAFT_STORAGE_PREFIX,
  buildDraftStorageKey,
  clearAllAssessmentDrafts,
  clearDraftFromSession,
  loadDraftFromSession,
  saveDraftToSession,
} from '../src/lib/assessmentPresentation.ts';
import {
  createAssessment,
  getAssessmentDetail,
  listAssessmentSkills,
  listAssessments,
  retryAssessmentEvaluation,
  submitAssessment,
} from '../src/lib/assessmentsApi.ts';
import { ApiClientError } from '../src/lib/api.ts';
import { AssessmentResultsView } from '../src/components/assessment/AssessmentResultsView.tsx';
import { AssessmentRunnerView } from '../src/components/assessment/AssessmentRunnerView.tsx';
import { AssessmentHistoryTable } from '../src/components/assessment/AssessmentHistoryTable.tsx';

class MockStorage implements Storage {
  private store = new Map<string, string>();
  public throwOnSet = false;
  public throwOnGet = false;

  get length(): number {
    return this.store.size;
  }

  clear(): void {
    this.store.clear();
  }

  getItem(key: string): string | null {
    if (this.throwOnGet) throw new Error('Storage unavailable');
    return this.store.get(key) ?? null;
  }

  key(index: number): string | null {
    return Array.from(this.store.keys())[index] ?? null;
  }

  removeItem(key: string): void {
    this.store.delete(key);
  }

  setItem(key: string, value: string): void {
    if (this.throwOnSet) throw new Error('QuotaExceededError');
    this.store.set(key, value);
  }
}

function withMockSessionStorage(fn: (storage: MockStorage) => void): void {
  const prevWindow = (globalThis as { window?: unknown }).window;
  const storage = new MockStorage();
  (globalThis as { window?: unknown }).window = { sessionStorage: storage };
  try {
    fn(storage);
  } finally {
    if (prevWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = prevWindow;
    }
  }
}

function buildTenQuestions(): AssessmentQuestionPublic[] {
  const items: AssessmentQuestionPublic[] = [];
  for (let i = 1; i <= 7; i += 1) {
    items.push({
      id: `q-mcq-${i}`,
      question_number: i,
      difficulty: i <= 2 ? 'easy' : i <= 4 ? 'medium' : i <= 6 ? 'hard' : 'advanced',
      question_type: 'mcq',
      prompt: `MCQ prompt ${i}`,
      options: [
        { id: 'a', text: 'Option A' },
        { id: 'b', text: 'Option B' },
      ],
      max_marks: 10,
    });
  }
  for (let i = 8; i <= 10; i += 1) {
    items.push({
      id: `q-desc-${i}`,
      question_number: i,
      difficulty: i === 8 ? 'medium' : i === 9 ? 'hard' : 'advanced',
      question_type: 'descriptive',
      prompt: `Descriptive prompt ${i}`,
      options: null,
      max_marks: 10,
    });
  }
  return items;
}

function buildDetailFixture(overrides: Partial<SkillAssessmentDetail> = {}): SkillAssessmentDetail {
  const questions = buildTenQuestions();
  return {
    id: '00000000-0000-4000-8000-000000000101',
    student_id: 'student-a',
    skill_id: 'sql-databases',
    skill_name: 'SQL & Databases',
    attempt_number: 1,
    question_bank_version: 'v1.0.0',
    assessment_type: 'internal_diagnostic',
    status: 'completed',
    total_questions: 10,
    max_score: 100,
    mcq_score: 60,
    descriptive_score: 24,
    total_score: 84,
    proficiency_band: 'Strong',
    result_summary: {
      mcq_correct_count: 6,
      mcq_total_count: 7,
      descriptive_total_count: 3,
      strengths: ['Strong relational modeling'],
      areas_for_improvement: ['Explain vacuuming trade-offs'],
      difficulty_breakdown: [
        { difficulty: 'easy', questions: 2, score: 20, max_score: 20 },
      ],
      disclaimer: 'Internal diagnostic disclaimer text.',
    },
    error_code: null,
    retry_count: 0,
    created_at: '2026-12-20T10:00:00.000Z',
    submitted_at: '2026-12-20T10:15:00.000Z',
    last_failed_at: null,
    completed_at: '2026-12-20T10:16:00.000Z',
    questions,
    answers: questions.map((q) => ({
      id: `ans-${q.id}`,
      question_id: q.id,
      selected_option_id: q.question_type === 'mcq' ? 'b' : null,
      response_text: q.question_type === 'descriptive' ? 'Student answer text' : null,
      marks_awarded: q.question_type === 'mcq' ? 10 : 8,
      evaluation_source: q.question_type === 'mcq' ? 'deterministic_mcq' : 'gemini_rubric',
      criterion_scores: [],
      feedback: q.question_type === 'mcq' ? 'SECRET_MCQ_FEEDBACK' : 'SECRET_DESC_FEEDBACK',
      submitted_at: '2026-12-20T10:15:00.000Z',
      evaluated_at: '2026-12-20T10:16:00.000Z',
    })),
    review: questions.map((q) => ({
      question_id: q.id,
      correct_option_id: q.question_type === 'mcq' ? 'b' : null,
      reference_answer: `SECRET_REFERENCE_${q.question_number}`,
    })),
    ...overrides,
  };
}

test('draft storage isolates students, validates question IDs, enforces limits, and clears on logout', () => {
  withMockSessionStorage((storage) => {
    const allowed = new Set(['q-1', 'q-2']);
    assert.equal(buildDraftStorageKey('', 'a-1'), null);
    assert.equal(buildDraftStorageKey('student-a', ''), null);

    const saved = saveDraftToSession(
      'student-a',
      'a-1',
      {
        'q-1': { selected_option_id: 'b', response_text: '' },
        'q-2': { selected_option_id: null, response_text: 'x'.repeat(DESCRIPTIVE_MAX_CHARS + 500) },
        'unknown-q': { selected_option_id: 'a', response_text: 'should be dropped' },
      },
      allowed,
    );
    assert.equal(saved, true);

    // Student B cannot read Student A's draft for the same assessment ID
    assert.equal(loadDraftFromSession('student-b', 'a-1', allowed), null);

    // Student A reads sanitized draft: unknown key removed, descriptive clamped to 2500
    const loadedA = loadDraftFromSession('student-a', 'a-1', allowed);
    assert.ok(loadedA);
    assert.deepEqual(Object.keys(loadedA), ['q-1', 'q-2']);
    assert.equal(loadedA['q-1'].selected_option_id, 'b');
    assert.equal(loadedA['q-2'].response_text.length, DESCRIPTIVE_MAX_CHARS);

    // Unrelated key survives logout cleanup while all assessment drafts are purged
    storage.setItem('unrelated-pref', 'dark');
    saveDraftToSession('student-b', 'a-2', { 'q-1': { selected_option_id: 'a', response_text: '' } });
    const removedCount = clearAllAssessmentDrafts();
    assert.equal(removedCount, 2);
    assert.equal(storage.getItem('unrelated-pref'), 'dark');
    assert.equal(loadDraftFromSession('student-a', 'a-1'), null);
    assert.equal(loadDraftFromSession('student-b', 'a-2'), null);

    // Oversized option ID is sanitized to null
    const optKey = buildDraftStorageKey('student-a', 'a-opt')!;
    storage.setItem(
      optKey,
      JSON.stringify({
        'q-1': {
          selected_option_id: 'z'.repeat(DRAFT_MAX_OPTION_ID_LENGTH + 10),
          response_text: 123,
        },
      }),
    );
    const sanitizedOpt = loadDraftFromSession('student-a', 'a-opt', allowed);
    assert.deepEqual(sanitizedOpt, { 'q-1': { selected_option_id: null, response_text: '' } });

    // Oversized raw payload is rejected and removed
    const bigKey = buildDraftStorageKey('student-a', 'a-big')!;
    storage.setItem(bigKey, 'x'.repeat(DRAFT_MAX_STORAGE_BYTES + 10));
    assert.equal(loadDraftFromSession('student-a', 'a-big'), null);
    assert.equal(storage.getItem(bigKey), null);

    // Malformed JSON / arrays / throwing storage fail gracefully
    storage.setItem(bigKey, '{not json');
    assert.equal(loadDraftFromSession('student-a', 'a-big'), null);
    storage.setItem(bigKey, JSON.stringify([{ selected_option_id: 'a' }]));
    assert.equal(loadDraftFromSession('student-a', 'a-big'), null);
    assert.equal(storage.getItem(bigKey), null);

    storage.setItem(`${DRAFT_STORAGE_PREFIX}student-a:a-3`, '{}');
    clearDraftFromSession('student-a', 'a-3');
    assert.equal(storage.getItem(`${DRAFT_STORAGE_PREFIX}student-a:a-3`), null);

    storage.throwOnSet = true;
    assert.equal(
      saveDraftToSession('student-a', 'a-quota', { 'q-1': { selected_option_id: 'a', response_text: '' } }),
      false,
    );
    storage.throwOnGet = true;
    assert.equal(loadDraftFromSession('student-a', 'a-quota'), null);
  });
});

test('assessmentsApi sends exact URLs, methods, auth headers, no-store, AbortSignal, and parses API errors', async () => {
  const originalFetch = globalThis.fetch;
  const calls: Array<{ url: string; init: RequestInit | undefined }> = [];

  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    calls.push({ url, init });

    if (url.endsWith('/api/assessments/skills')) {
      return new Response(JSON.stringify({ skills: [] }), { status: 200 });
    }
    if (url.includes('/api/assessments?skill_id=')) {
      return new Response(JSON.stringify({ assessments: [] }), { status: 200 });
    }
    if (url === '/api/assessments' && init?.method === 'POST') {
      return new Response(JSON.stringify({ assessment: buildDetailFixture() }), { status: 201 });
    }
    if (url.endsWith('/submit')) {
      return new Response(
        JSON.stringify({
          error: { code: 'CONFLICT', message: 'Already submitted.' },
        }),
        { status: 409 },
      );
    }
    if (url.endsWith('/retry')) {
      return new Response(JSON.stringify({ assessment: buildDetailFixture({ retry_count: 1 }) }), {
        status: 200,
      });
    }
    return new Response(JSON.stringify({ assessment: buildDetailFixture({ status: 'evaluating' }) }), {
      status: 200,
    });
  }) as typeof fetch;

  try {
    const controller = new AbortController();
    await listAssessmentSkills('tok-1');
    await listAssessments('tok-1', 'sql-databases');
    await createAssessment('tok-1', 'sql-databases');
    await getAssessmentDetail('tok-1', 'id/with space', { signal: controller.signal });
    await retryAssessmentEvaluation('tok-1', 'a-1');

    await assert.rejects(
      () => submitAssessment('tok-1', 'a-1', []),
      (err: unknown) =>
        err instanceof ApiClientError &&
        err.status === 409 &&
        err.code === 'CONFLICT' &&
        err.message === 'Already submitted.',
    );

    assert.equal(calls.length, 6);
    assert.equal(calls[0].url, '/api/assessments/skills');
    assert.equal(calls[0].init?.method, 'GET');
    assert.equal(calls[1].url, '/api/assessments?skill_id=sql-databases');
    assert.equal(calls[2].url, '/api/assessments');
    assert.equal(calls[2].init?.method, 'POST');
    assert.deepEqual(JSON.parse(String(calls[2].init?.body)), { skill_id: 'sql-databases' });
    assert.equal(calls[3].url, '/api/assessments/id%2Fwith%20space');
    assert.equal(calls[3].init?.signal, controller.signal);
    assert.equal(calls[4].url, '/api/assessments/a-1/retry');
    assert.equal(calls[4].init?.method, 'POST');
    assert.equal(calls[5].url, '/api/assessments/a-1/submit');
    assert.equal(calls[5].init?.method, 'POST');

    for (const call of calls) {
      assert.equal(call.init?.cache, 'no-store');
      const headers = call.init?.headers as Record<string, string>;
      assert.equal(headers.Authorization, 'Bearer tok-1');
    }
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('AssessmentResultsView hides all grading details for non-completed statuses and renders fallback for unexpected status', () => {
  const baseProps = {
    retrying: false,
    refreshing: false,
    error: null,
    onBackToDashboard: () => {},
    onRetryEvaluation: () => {},
    onRefreshStatus: () => {},
    onStartNewAttempt: () => {},
  };

  for (const hiddenStatus of [
    'failed',
    'evaluating',
    'in_progress',
    'unexpected_status' as AssessmentStatus,
  ] as AssessmentStatus[]) {
    const html = renderToStaticMarkup(
      createElement(AssessmentResultsView, {
        ...baseProps,
        assessment: buildDetailFixture({ status: hiddenStatus }),
      }),
    );

    assert.doesNotMatch(html, /84 \/ 100/);
    assert.doesNotMatch(html, /Strong relational modeling/);
    assert.doesNotMatch(html, /Explain vacuuming trade-offs/);
    assert.doesNotMatch(html, /SECRET_MCQ_FEEDBACK/);
    assert.doesNotMatch(html, /SECRET_DESC_FEEDBACK/);
    assert.doesNotMatch(html, /SECRET_REFERENCE_/);
    assert.doesNotMatch(html, /Correct Answer/);
    assert.doesNotMatch(html, /Difficulty Breakdown/);

    if (hiddenStatus === 'failed') {
      assert.match(html, /Retry Evaluation/);
    } else if (hiddenStatus === 'evaluating') {
      assert.match(html, /Evaluation in Progress/);
    } else {
      assert.match(html, /Results Unavailable/);
    }
  }

  const completedHtml = renderToStaticMarkup(
    createElement(AssessmentResultsView, {
      ...baseProps,
      assessment: buildDetailFixture({ status: 'completed' }),
    }),
  );
  assert.match(completedHtml, /84 \/ 100/);
  assert.match(completedHtml, /Strong relational modeling/);
  assert.match(completedHtml, /SECRET_DESC_FEEDBACK/);
  assert.match(completedHtml, /SECRET_REFERENCE_1/);
  assert.match(completedHtml, /Correct Answer/);
});

test('AssessmentRunnerView renders locked 10-answer recovery and partial integrity safeguard without editable inputs', () => {
  const fullSaved = buildDetailFixture({ status: 'in_progress' });
  const recoveryHtml = renderToStaticMarkup(
    createElement(AssessmentRunnerView, {
      assessment: fullSaved,
      drafts: {},
      onChangeDraft: () => {},
      submitting: false,
      retrying: false,
      refreshing: false,
      error: null,
      onDismissError: () => {},
      onBackToDashboard: () => {},
      onSubmitConfirmed: () => {},
      onResumeSavedSubmission: () => {},
      onRefreshStatus: () => {},
    }),
  );
  assert.match(recoveryHtml, /Your 10 Answers Are Already Saved/);
  assert.match(recoveryHtml, /Resume Evaluation/);
  assert.doesNotMatch(recoveryHtml, /<textarea/);
  assert.doesNotMatch(recoveryHtml, /type="radio"/);

  const partialSaved = buildDetailFixture({
    status: 'in_progress',
    answers: fullSaved.answers.slice(0, 3),
  });
  const partialHtml = renderToStaticMarkup(
    createElement(AssessmentRunnerView, {
      assessment: partialSaved,
      drafts: {},
      onChangeDraft: () => {},
      submitting: false,
      retrying: false,
      refreshing: false,
      error: null,
      onDismissError: () => {},
      onBackToDashboard: () => {},
      onSubmitConfirmed: () => {},
      onResumeSavedSubmission: () => {},
      onRefreshStatus: () => {},
    }),
  );
  assert.match(partialHtml, /Incomplete Saved Submission Detected/);
  assert.match(partialHtml, /Only 3 of 10 answers/);
  assert.doesNotMatch(partialHtml, /Resume Evaluation/);
});

test('AssessmentHistoryTable pluralizes retry/retries accurately and uses 44px mobile targets', () => {
  const skills: AssessmentSkillRecord[] = [
    {
      id: 'sql-databases',
      name: 'SQL & Databases',
      description: 'Relational databases',
      category: 'Backend',
      display_order: 1,
      attempts_count: 2,
      completed_count: 1,
      best_score: 70,
      latest_attempt_status: 'failed',
      latest_attempt_id: 'a-1',
    },
  ];
  const baseSummary: SkillAssessmentSummary = {
    id: 'a-1',
    student_id: 'student-a',
    skill_id: 'sql-databases',
    attempt_number: 1,
    question_bank_version: 'v1.0.0',
    assessment_type: 'internal_diagnostic',
    status: 'failed',
    total_questions: 10,
    max_score: 100,
    mcq_score: null,
    descriptive_score: null,
    total_score: null,
    proficiency_band: null,
    result_summary: {},
    error_code: 'GEMINI_TIMEOUT',
    retry_count: 1,
    created_at: '2026-12-20T10:00:00.000Z',
    submitted_at: '2026-12-20T10:15:00.000Z',
    last_failed_at: '2026-12-20T10:16:00.000Z',
    completed_at: null,
  };

  const html = renderToStaticMarkup(
    createElement(AssessmentHistoryTable, {
      skills,
      assessments: [
        baseSummary,
        { ...baseSummary, id: 'a-2', attempt_number: 2, retry_count: 3 },
      ],
      selectedSkillFilter: 'all',
      onChangeSkillFilter: () => {},
      loading: false,
      retryingId: null,
      openingId: null,
      onOpenAttempt: () => {},
      onRetryAttempt: () => {},
    }),
  );

  assert.match(html, /1 retry/);
  assert.match(html, /3 retries/);
  assert.match(html, /min-h-\[44px\]/);
});
