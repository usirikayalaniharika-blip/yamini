import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type {
  CareerEvidenceSnapshot,
  CareerRecommendationItem,
  CareerRecommendationRunSummary,
  CareerRoleRecord,
} from '../shared/types.ts';
import {
  generateCareerRecommendations,
  getCareerProfile,
  getCareerRecommendationRunDetail,
  listCareerRecommendationRuns,
  listCareerRoles,
  updateCareerPreferences,
} from '../src/lib/careersApi.ts';
import { ApiClientError } from '../src/lib/api.ts';
import {
  DEFAULT_CAREER_DISCLAIMER,
  formatCareerErrorMessage,
  formatCareerFailureCode,
  formatConfidenceLevel,
  formatEvidenceStatus,
} from '../src/lib/careerPresentation.ts';
import { CareerRecommendationDetail } from '../src/components/careers/CareerRecommendationDetail.tsx';
import { CareerRoleExplorer } from '../src/components/careers/CareerRoleExplorer.tsx';
import { CareerHistoryList } from '../src/components/careers/CareerHistoryList.tsx';
import { CareerPreferencesPanel } from '../src/components/careers/CareerPreferencesPanel.tsx';
import { RouterProvider } from '../src/lib/router.tsx';

function withMockFetch(
  impl: typeof fetch,
  fn: () => Promise<void>,
): Promise<void> {
  const prev = globalThis.fetch;
  globalThis.fetch = impl;
  return fn().finally(() => {
    globalThis.fetch = prev;
  });
}

function makeSampleRole(): CareerRoleRecord {
  return {
    id: 'backend-developer',
    title: 'Backend Developer',
    domain: 'Software Engineering',
    overview: 'Architects secure server-side APIs, relational data models, and backend services.',
    required_skills: [
      {
        name: 'SQL & Databases',
        category: 'Data',
        importance: 'core',
        mapped_assessment_skill_id: 'sql-databases',
      },
    ],
    typical_responsibilities: ['Design validated API endpoints'],
    related_assessment_skill_ids: ['sql-databases', 'rest-apis-backend'],
    roadmap_slug: 'roadmap-backend-developer',
    display_order: 7,
  };
}

function makeSampleRecommendation(): CareerRecommendationItem {
  return {
    id: 'rec-1',
    run_id: 'run-1',
    role_id: 'backend-developer',
    role_title: 'Backend Developer',
    role_domain: 'Software Engineering',
    role_overview: 'Builds dependable server-side APIs and relational schemas.',
    rank_order: 1,
    suitability_score: 72,
    evidence_score: 57,
    interest_alignment_score: 100,
    confidence_level: 'medium',
    rationale: 'Strong alignment with your stated target role and completed SQL diagnostic assessment.',
    matching_skills: [
      {
        skill: 'SQL & Databases',
        evidence_status: 'demonstrated',
        source: 'skill_assessment',
        evidence_note: 'Internal diagnostic score: 84/100 (Strong, Attempt #1).',
      },
      {
        skill: 'Authentication & Security',
        evidence_status: 'claimed',
        source: 'resume_analysis',
        evidence_note: 'Claimed in resume without project evidence.',
      },
    ],
    missing_skills: [
      {
        skill: 'Data Structures & Algorithms',
        importance: 'core',
        assessment_available: true,
        mapped_assessment_skill_id: 'data-structures-algorithms',
      },
    ],
    not_yet_assessed_skills: [
      {
        skill: 'Data Structures & Algorithms',
        reason: 'No resume evidence found and no completed internal diagnostic assessment yet.',
        mapped_assessment_skill_id: 'data-structures-algorithms',
      },
    ],
    development_priorities: [
      {
        priority: 'high',
        title: 'Verify DSA fundamentals',
        action: 'Take the Data Structures & Algorithms internal diagnostic assessment.',
        linked_skill_id: 'data-structures-algorithms',
      },
    ],
    recommended_next_steps: [
      'Complete the DSA diagnostic assessment.',
      'Build an authenticated REST API project.',
    ],
    roadmap_entry_key: 'roadmap-backend-developer',
    created_at: '2026-01-05T00:00:00.000Z',
  };
}

test('careersApi covers all 6 endpoints with no-store, auth bearer token, AbortSignal, and ApiClientError', async () => {
  const calls: { url: string; method: string; auth: string | null; cache?: string; hasSignal: boolean }[] = [];

  await withMockFetch(
    async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      const headers = new Headers(init?.headers);
      calls.push({
        url,
        method: init?.method ?? 'GET',
        auth: headers.get('Authorization'),
        cache: init?.cache,
        hasSignal: Boolean(init?.signal),
      });

      if (url.endsWith('/api/careers/roles')) {
        return new Response(JSON.stringify({ roles: [makeSampleRole()] }), { status: 200 });
      }
      if (url.endsWith('/api/careers/profile')) {
        return new Response(JSON.stringify({ profile: null, preferences: {}, evidence: {} }), {
          status: 200,
        });
      }
      if (url.endsWith('/api/careers/preferences')) {
        return new Response(JSON.stringify({ preferences: { student_id: 's1' } }), { status: 200 });
      }
      if (url.endsWith('/api/careers/recommendations/generate')) {
        return new Response(JSON.stringify({ run: { id: 'run-1' } }), { status: 201 });
      }
      if (url.endsWith('/api/careers/recommendations')) {
        return new Response(JSON.stringify({ runs: [] }), { status: 200 });
      }
      if (url.includes('/api/careers/recommendations/run-1')) {
        return new Response(
          JSON.stringify({
            error: { code: 'RECOMMENDATION_RUN_NOT_FOUND', message: 'Not found.' },
          }),
          { status: 404 },
        );
      }
      return new Response('{}', { status: 500 });
    },
    async () => {
      const controller = new AbortController();
      const roles = await listCareerRoles('tok', { signal: controller.signal });
      assert.equal(roles.length, 1);

      await getCareerProfile('tok', { signal: controller.signal });
      await updateCareerPreferences('tok', {
        career_interests: ['APIs'],
        preferred_domains: ['Software Engineering'],
        target_role_ids: ['backend-developer'],
      });
      await generateCareerRecommendations('tok', { max_recommendations: 5 });
      await listCareerRecommendationRuns('tok', { signal: controller.signal });

      await assert.rejects(
        () => getCareerRecommendationRunDetail('tok', 'run-1', { signal: controller.signal }),
        (err: unknown) =>
          err instanceof ApiClientError &&
          err.status === 404 &&
          err.code === 'RECOMMENDATION_RUN_NOT_FOUND',
      );
    },
  );

  assert.equal(calls.length, 6);
  for (const call of calls) {
    assert.equal(call.auth, 'Bearer tok');
    assert.equal(call.cache, 'no-store');
  }
  assert.equal(calls[0].hasSignal, true);
  assert.equal(calls[5].hasSignal, true);
});

test('careerPresentation helpers distinguish evidence statuses and handle Safari Load failed errors', () => {
  assert.equal(formatEvidenceStatus('demonstrated').label, 'Demonstrated');
  assert.equal(formatEvidenceStatus('claimed').label, 'Claimed only');
  assert.equal(formatEvidenceStatus('not_yet_assessed').label, 'Not yet assessed');

  assert.equal(formatConfidenceLevel('low').label, 'Low evidence confidence');
  assert.match(formatCareerFailureCode('GEMINI_RATE_LIMITED'), /quota|rate limit/i);
  assert.match(formatCareerErrorMessage(new TypeError('Load failed')), /reach the server/i);
});

test('CareerRecommendationDetail renders separate scores, disclaimer, and demonstrated vs claimed vs unassessed skills', () => {
  const html = renderToStaticMarkup(
    createElement(
      RouterProvider,
      null,
      createElement(CareerRecommendationDetail, {
        recommendation: makeSampleRecommendation(),
        disclaimer: DEFAULT_CAREER_DISCLAIMER,
      }),
    ),
  );

  assert(html.includes('Overall Suitability'));
  assert(html.includes('Skill Evidence Score'));
  assert(html.includes('Interest Alignment'));
  assert(html.includes('72'));
  assert(html.includes('57'));
  assert(html.includes('100'));
  assert(html.includes('NOT job-selection probabilities'));
  assert(html.includes('Demonstrated'));
  assert(html.includes('Claimed only'));
  assert(html.includes('Not Yet Assessed'));
  assert(html.includes('roadmap-backend-developer'));
  assert(html.includes('Phase 5'));
});

test('CareerRoleExplorer renders strictly from props and handles empty catalog honestly', () => {
  const emptyHtml = renderToStaticMarkup(
    createElement(CareerRoleExplorer, { roles: [], targetRoleIds: [] }),
  );
  assert(emptyHtml.includes('No Career Roles Available Yet'));

  const populatedHtml = renderToStaticMarkup(
    createElement(CareerRoleExplorer, {
      roles: [makeSampleRole()],
      targetRoleIds: ['backend-developer'],
    }),
  );
  assert(populatedHtml.includes('Backend Developer'));
  assert(populatedHtml.includes('Target'));
});

test('CareerHistoryList shows empty state and failed run reason without fabricated scores', () => {
  const emptyHtml = renderToStaticMarkup(
    createElement(CareerHistoryList, {
      runs: [],
      selectedRunId: null,
      onSelectRun: () => {},
    }),
  );
  assert(emptyHtml.includes('No Recommendation History Yet'));

  const failedRun: CareerRecommendationRunSummary = {
    id: 'run-fail',
    student_id: 's1',
    run_number: 2,
    status: 'failed',
    expected_recommendations_count: 5,
    scoring_version: 'v1.0.0',
    model_name: null,
    disclaimer: DEFAULT_CAREER_DISCLAIMER,
    prompt_injection_flagged: false,
    error_code: 'INVALID_GEMINI_OUTPUT',
    created_at: '2026-01-05T00:00:00.000Z',
    completed_at: '2026-01-05T00:01:00.000Z',
  };

  const historyHtml = renderToStaticMarkup(
    createElement(CareerHistoryList, {
      runs: [failedRun],
      selectedRunId: null,
      onSelectRun: () => {},
    }),
  );
  assert(historyHtml.includes('Run #2'));
  assert(historyHtml.includes('Failed'));
  assert(historyHtml.includes('did not pass safety and schema validation'));
});

test('CareerPreferencesPanel honestly displays missing resume and assessment evidence', () => {
  const evidence: CareerEvidenceSnapshot = {
    profile_available: false,
    branch: null,
    academic_year: null,
    primary_career_interest: null,
    preferences: { career_interests: [], preferred_domains: [], target_role_ids: [] },
    resume_analysis: null,
    completed_assessments: [],
    missing_evidence: [
      'Student academic profile is incomplete.',
      'No completed resume analysis is available yet.',
    ],
    generated_from_completed_only: true,
  };

  const html = renderToStaticMarkup(
    createElement(
      RouterProvider,
      null,
      createElement(CareerPreferencesPanel, {
        profile: null,
        preferences: {
          student_id: 's1',
          career_interests: [],
          preferred_domains: [],
          target_role_ids: [],
          updated_at: null,
        },
        evidence,
        roles: [makeSampleRole()],
        saving: false,
        saveError: null,
        saveSuccess: null,
        onSave: async () => {},
      }),
    ),
  );

  assert(html.includes('No completed resume analysis yet.'));
  assert(html.includes('No completed diagnostic assessments yet.'));
  assert(html.includes('Missing records are never invented.'));
});
