import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import {
  COMPANY_CATALOG,
  COMPANY_ROLE_CATALOG,
} from '../server/data/companyCatalog.ts';
import {
  buildCompanyFitEvidenceSnapshot,
  COMPANY_FIT_SCORING_VERSION,
  scoreCompanyRolesDeterministically,
} from '../server/utils/companyFitScoring.ts';
import {
  parseAndValidateCompanyFitGeminiOutput,
} from '../server/utils/companyFitSchema.ts';
import {
  createCompanyFitService,
  type CompanyFitDbAdapter,
  type CompanyFitMatchInsertRow,
} from '../server/services/companyFitService.ts';
import { createCompanyFitRouter } from '../server/routes/companyFit.ts';
import { errorHandler } from '../server/middleware/errorHandler.ts';
import type { ServerEnvConfig } from '../server/config/env.ts';
import type {
  CompanyFitRunDetail,
  CompanyFitRunSummary,
  ResumeAnalysisRecord,
  SkillAssessmentSummary,
  StudentProfile,
} from '../shared/types.ts';
import {
  formatCompanyFitTrackerSummary,
  isSafeExternalSourceUrl,
} from '../src/lib/companyFitPresentation.ts';

const STUDENT_A = '11111111-1111-4111-8111-111111111111';
const STUDENT_B = '22222222-2222-4222-8222-222222222222';
const RUN_ID_1 = '33333333-3333-4333-8333-333333333333';

const DUMMY_ENV: ServerEnvConfig = {
  port: 3000,
  nodeEnv: 'test',
  appUrl: 'http://127.0.0.1:3000',
  allowedOrigins: ['http://127.0.0.1:3000'],
  geminiApiKey: null,
  geminiModel: 'gemini-helium',
  geminiTimeoutMs: 45_000,
  supabaseUrl: null,
  supabaseAnonKey: null,
  supabaseServiceRoleKey: null,
  rlsTestRouteEnabled: false,
  rlsTestAdminEmail: null,
  rlsTestCredentials: {
    emailA: '',
    passwordA: '',
    emailB: '',
    passwordB: '',
    confirmIsolatedTest: false,
  },
};

function makeProfile(id = STUDENT_A): StudentProfile {
  return {
    id,
    full_name: 'Ananya Rao',
    email: 'ananya@example.edu',
    college: 'Sample Institute',
    branch: 'Computer Science',
    academic_year: '4th Year',
    career_interest: 'Backend APIs and SQL engineering',
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
  };
}

function makeResume(overrides: Partial<ResumeAnalysisRecord> = {}): ResumeAnalysisRecord {
  return {
    id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    resume_version_id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    version_number: 1,
    original_filename: 'resume.pdf',
    analysis_number: 1,
    career_role: 'Backend Developer',
    status: 'completed',
    quality_score: 82,
    alignment_score: 79,
    extracted_data: {
      technical_skills: [
        { skill: 'PostgreSQL', classification: 'demonstrated', evidence_snippet: 'Indexed joins', note: '' },
        { skill: 'Authentication', classification: 'claimed', evidence_snippet: null, note: '' },
      ],
      soft_skills: [],
      projects: [
        { title: 'API Service', description: 'Built REST API', technologies: ['TypeScript', 'Node.js'], evidence_snippet: null },
      ],
      internships: [
        { role: 'Intern', organization: 'Lab', timeframe: 'Summer', highlights: ['APIs'], kind: 'internship' },
      ],
      experience: [],
      prompt_injection_flagged: false,
    },
    suggestions: [],
    error_code: null,
    created_at: '2026-02-01T00:00:00.000Z',
    completed_at: '2026-02-01T00:00:00.000Z',
    ...overrides,
  };
}

function makeAssessment(overrides: Partial<SkillAssessmentSummary> = {}): SkillAssessmentSummary {
  return {
    id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
    student_id: STUDENT_A,
    skill_id: 'rest-apis-backend',
    skill_name: 'REST APIs & Backend Design',
    attempt_number: 1,
    question_bank_version: 'v1',
    assessment_type: 'internal_diagnostic',
    status: 'completed',
    total_questions: 10,
    max_score: 100,
    mcq_score: 40,
    descriptive_score: 45,
    total_score: 85,
    proficiency_band: 'Strong',
    result_summary: { strengths: ['Validation'], areas_for_improvement: ['Rate limiting'] },
    error_code: null,
    retry_count: 0,
    created_at: '2026-02-02T00:00:00.000Z',
    submitted_at: '2026-02-02T00:10:00.000Z',
    last_failed_at: null,
    completed_at: '2026-02-02T00:11:00.000Z',
    ...overrides,
  };
}

test('draft migration 007 enforces PG17 transaction safety, RLS, sample provenance, trigger guards, and catalog sync', () => {
  const sql = fs.readFileSync(path.resolve('supabase/migrations/007_company_fit.sql'), 'utf8');
  assert.match(sql, /^[\s\S]*\bBEGIN;/);
  assert.match(sql, /COMMIT;\s*$/);
  assert.match(sql, /NOTIFY pgrst,\s*'reload schema';/);

  for (const table of ['company_profiles', 'company_roles', 'company_fit_runs', 'company_fit_matches']) {
    assert.match(sql, new RegExp(`ALTER TABLE public\\.${table} ENABLE ROW LEVEL SECURITY;`));
    assert.match(sql, new RegExp(`REVOKE ALL ON TABLE public\\.${table} FROM PUBLIC, anon, authenticated, service_role;`));
  }

  // Matches visible ONLY for completed owning runs
  assert.match(sql, /company_fit_matches_select_own_completed/);
  assert.match(sql, /r\.status = 'completed'/);
  // Active-run partial unique index & composite FK
  assert.match(sql, /uq_company_fit_runs_one_active_per_student/);
  assert.match(sql, /FOREIGN KEY \(run_id, student_id\)/);
  // Cascade-safe delete guard with pg_trigger_depth()
  assert.match(sql, /pg_catalog\.pg_trigger_depth\(\) > 1/);
  // Sample provenance checks: no source_url or verified hiring status on sample rows
  assert.match(sql, /hiring_status = 'not_verified'/);
  assert.match(sql, /source_url IS NULL/);
  // Idempotent catalog seeding preserves customized rows
  assert.match(sql, /ON CONFLICT \(id\) DO NOTHING;/);

  // Catalog ID sync between TS and draft SQL
  for (const company of COMPANY_CATALOG) {
    assert.ok(sql.includes(`'${company.id}'`), `SQL missing company ${company.id}`);
    assert.equal(company.data_source, 'curated_sample');
    assert.equal(company.is_sample_data, true);
  }
  for (const role of COMPANY_ROLE_CATALOG) {
    assert.ok(sql.includes(`'${role.id}'`), `SQL missing role ${role.id}`);
    assert.equal(role.source_url, null);
    assert.equal(role.hiring_status, 'not_verified');
  }

  // All trigger functions pin search_path = pg_catalog, public and revoke execution
  const sqlNoComments = sql.replace(/\/\*[\s\S]*?\*\//g, '').replace(/--.*$/gm, '');
  for (const block of sqlNoComments.split(/SECURITY DEFINER/).slice(1)) {
    assert.match(block.slice(0, 120), /SET search_path\s*=\s*pg_catalog,\s*public/i);
  }
  assert.equal(
    (sql.match(/REVOKE ALL ON FUNCTION public\.\w+\(\) FROM PUBLIC, anon, authenticated, service_role;/g) ?? []).length,
    4,
  );
});

test('deterministic scoring separates claimed vs demonstrated, rejects foreign/incomplete assessments, and honors weights', () => {
  const companiesById = new Map(COMPANY_CATALOG.map((c) => [c.id, c]));
  const backendRole = COMPANY_ROLE_CATALOG.find((r) => r.id === 'sample-deccan-backend-entry')!;

  const { snapshot, resumeProjectTechs } = buildCompanyFitEvidenceSnapshot({
    studentId: STUDENT_A,
    profile: makeProfile(),
    preferences: {
      student_id: STUDENT_A,
      career_interests: ['Backend APIs'],
      preferred_domains: ['Software Engineering'],
      target_role_ids: ['backend-developer'],
      updated_at: null,
    },
    completedResumeAnalyses: [
      makeResume(),
      makeResume({ id: 'incomplete-id', status: 'processing', completed_at: null, quality_score: 100 }),
    ],
    completedAssessments: [
      makeAssessment(),
      makeAssessment({ id: 'foreign-id', student_id: STUDENT_B, skill_id: 'data-structures-algorithms', total_score: 100 }),
      makeAssessment({ id: 'failed-id', status: 'failed', skill_id: 'git-software-engineering', total_score: 100 }),
    ],
    filters: { domain: 'Software Engineering', experience_level: null, company_id: null, data_source: null },
  });

  // Only Student A completed assessment accepted
  assert.equal(snapshot.completed_assessments.length, 1);
  assert.equal(snapshot.completed_assessments[0]?.skill_id, 'rest-apis-backend');

  const [scored] = scoreCompanyRolesDeterministically(
    [backendRole],
    companiesById,
    snapshot,
    resumeProjectTechs,
    1,
  );

  // Claimed skill stays strictly in claimed_skills, NOT matching_skills
  assert.ok(scored.claimed_skills.some((s) => s.skill === 'Authentication & Security'));
  assert.ok(!scored.matching_skills.some((s) => s.skill === 'Authentication & Security'));
  // Verified assessment + resume demonstrated + project tech populate matching_skills
  assert.ok(scored.matching_skills.some((s) => s.source === 'skill_assessment' && s.skill === 'REST APIs & Backend Design'));
  assert.ok(scored.matching_skills.some((s) => s.skill === 'SQL & Databases'));
  assert.ok(scored.matching_skills.some((s) => s.skill === 'JavaScript & TypeScript'));
  // Missing skills remain explicit
  assert.ok(scored.missing_skills.some((s) => s.skill === 'Data Structures & Algorithms'));

  // Exact formula check: round(skill*0.60 + exp*0.20 + goal*0.20)
  const expectedOverall = Math.round(
    scored.skill_evidence_score * 0.6 +
      scored.experience_fit_score * 0.2 +
      scored.goal_alignment_score * 0.2,
  );
  assert.equal(scored.fit_score, expectedOverall);
  assert.equal(scored.goal_alignment_score, 95); // target(50) + domain(25) + 2 keywords('backend','sql')(20)
  assert.equal(scored.confidence_level, 'medium');

  // With zero completed resume & zero assessments, band MUST be Limited Evidence
  const emptySnap = buildCompanyFitEvidenceSnapshot({
    studentId: STUDENT_A,
    profile: makeProfile(),
    preferences: { student_id: STUDENT_A, career_interests: [], preferred_domains: [], target_role_ids: [], updated_at: null },
    completedResumeAnalyses: [],
    completedAssessments: [],
    filters: { domain: null, experience_level: null, company_id: null, data_source: null },
  });
  const [emptyScored] = scoreCompanyRolesDeterministically([backendRole], companiesById, emptySnap.snapshot, [], 1);
  assert.equal(emptyScored.confidence_level, 'low');
  assert.equal(emptyScored.fit_band, 'Limited Evidence');
  assert.equal(emptyScored.experience_fit_score, 0);
});

test('Gemini output validator blocks fabricated hiring claims, URLs, numeric score smuggling, and claimed-skill promotion', () => {
  const validPayload = JSON.stringify({
    matches: [
      {
        company_role_id: 'sample-deccan-backend-entry',
        qualitative_explanation:
          'Your completed assessment shows strong backend API evidence, while authentication remains claimed-only without project proof.',
        improvement_areas: [
          {
            priority: 'high',
            area: 'Data Structures & Algorithms',
            suggestion: 'Complete the internal DSA diagnostic to add verified evidence.',
            linked_assessment_skill_id: 'data-structures-algorithms',
          },
        ],
        suggested_next_steps: ['Practice medium array and graph problems before retrying diagnostics.'],
      },
    ],
  });

  const claimedMap = new Map([['sample-deccan-backend-entry', ['Authentication & Security']]]);
  const parsed = parseAndValidateCompanyFitGeminiOutput(validPayload, ['sample-deccan-backend-entry'], claimedMap);
  assert.equal(parsed.size, 1);

  // Reject extra numeric score smuggling
  const smuggled = JSON.stringify({
    matches: [
      {
        ...JSON.parse(validPayload).matches[0],
        fit_score: 99,
      },
    ],
  });
  assert.throws(
    () => parseAndValidateCompanyFitGeminiOutput(smuggled, ['sample-deccan-backend-entry']),
    /INVALID_GEMINI_SCHEMA/,
  );

  // Reject external links / fabricated application URLs
  const withUrl = validPayload.replace(
    'before retrying diagnostics.',
    'and apply at https://fake-careers.example.com/job',
  );
  assert.throws(
    () => parseAndValidateCompanyFitGeminiOutput(withUrl, ['sample-deccan-backend-entry']),
    /UNSAFE_EXTERNAL_URL_REJECTED/,
  );

  // Reject fabricated hiring claim
  const withHiring = validPayload.replace(
    'strong backend API evidence',
    'that this company is actively hiring now',
  );
  assert.throws(
    () => parseAndValidateCompanyFitGeminiOutput(withHiring, ['sample-deccan-backend-entry']),
    /PROHIBITED_FABRICATION_CLAIM/,
  );

  // Reject claimed-skill promotion
  const promoted = validPayload.replace(
    'authentication remains claimed-only without project proof',
    'verified proficiency in Authentication & Security is established',
  );
  assert.throws(
    () => parseAndValidateCompanyFitGeminiOutput(promoted, ['sample-deccan-backend-entry'], claimedMap),
    /CLAIMED_SKILL_PROMOTED/,
  );
});

test('CompanyFitService handles JWT ownership, concurrency conflict, partial failure marking, and HTTP routes', async () => {
  let activeRun = false;
  let markedFailedCode: string | null = null;
  let insertedRows: CompanyFitMatchInsertRow[] = [];
  let storedDetail: CompanyFitRunDetail | null = null;

  const mockDb: CompanyFitDbAdapter = {
    hasAdminClient: () => true,
    listActiveCompanies: async () => [...COMPANY_CATALOG],
    listActiveRoles: async () => [...COMPANY_ROLE_CATALOG],
    getStudentProfile: async (_t, id) => (id === STUDENT_A ? makeProfile(STUDENT_A) : null),
    getPreferences: async () => null,
    listCompletedResumeAnalyses: async () => [makeResume()],
    listCompletedSkillAssessments: async () => [makeAssessment()],
    listAssessmentSkillNames: async () => new Map([['rest-apis-backend', 'REST APIs & Backend Design']]),
    listRuns: async (_t, id) => (id === STUDENT_A && storedDetail ? [storedDetail] : []),
    getRunDetail: async (_t, id, runId) => (id === STUDENT_A && storedDetail?.id === runId ? storedDetail : null),
    getMaxRunNumberAdmin: async () => 0,
    recoverStaleActiveRunsAdmin: async () => 0,
    hasRecentProcessingRunAdmin: async () => activeRun,
    createPendingRunAdmin: async (params) => {
      const summary: CompanyFitRunSummary = {
        id: RUN_ID_1,
        student_id: params.studentId,
        run_number: params.runNumber,
        status: 'pending',
        filter_domain: params.filterDomain,
        filter_experience_level: params.filterExperienceLevel,
        filter_company_id: params.filterCompanyId,
        expected_matches_count: null,
        scoring_version: params.scoringVersion,
        data_source_summary: params.dataSourceSummary,
        model_name: null,
        disclaimer: params.disclaimer,
        prompt_injection_flagged: false,
        error_code: null,
        created_at: new Date().toISOString(),
        completed_at: null,
      };
      storedDetail = { ...summary, evidence_snapshot: params.evidenceSnapshot, matches: [] };
      return summary;
    },
    markRunProcessingAdmin: async (params) => {
      if (storedDetail) {
        storedDetail.status = 'processing';
        storedDetail.expected_matches_count = params.expectedMatchesCount;
      }
    },
    insertMatchesAdmin: async (rows) => {
      insertedRows = rows;
      return rows.length;
    },
    markRunCompletedAdmin: async (params) => {
      if (storedDetail) {
        storedDetail.status = 'completed';
        storedDetail.model_name = params.modelName;
        storedDetail.completed_at = new Date().toISOString();
        storedDetail.matches = insertedRows.map((r, i) => ({
          id: `match-${i}`,
          run_id: r.run_id,
          company_role_id: r.company_role_id,
          linked_career_role_id: r.linked_career_role_id,
          rank_order: r.rank_order,
          fit_score: r.fit_score,
          skill_evidence_score: r.skill_evidence_score,
          experience_fit_score: r.experience_fit_score,
          goal_alignment_score: r.goal_alignment_score,
          fit_band: r.fit_band,
          confidence_level: r.confidence_level,
          matching_skills: r.matching_skills,
          claimed_skills: r.claimed_skills,
          missing_skills: r.missing_skills,
          experience_evidence: r.experience_evidence,
          qualitative_explanation: r.qualitative_explanation,
          improvement_areas: r.improvement_areas,
          suggested_next_steps: r.suggested_next_steps,
          company_role: null,
          created_at: new Date().toISOString(),
        }));
      }
    },
    markRunFailedAdmin: async (params) => {
      markedFailedCode = params.errorCode;
      if (storedDetail) {
        storedDetail.status = 'failed';
        storedDetail.error_code = params.errorCode;
        storedDetail.completed_at = new Date().toISOString();
      }
      return true;
    },
  };

  // Active run concurrency block
  activeRun = true;
  const serviceConflict = createCompanyFitService(mockDb, {
    generateQualitativeNarrative: async () => ({ text: '{}', model: 'gemini-helium', injectionFlagged: false }),
  });
  await assert.rejects(
    () => serviceConflict.generateMatches('tok', STUDENT_A, { max_matches: 1 }),
    /already in progress/i,
  );
  activeRun = false;

  // Partial/invalid Gemini output marks run failed cleanly
  const serviceBadAi = createCompanyFitService(mockDb, {
    generateQualitativeNarrative: async () => ({ text: 'not json', model: 'gemini-helium', injectionFlagged: false }),
  });
  await assert.rejects(
    () => serviceBadAi.generateMatches('tok', STUDENT_A, { company_id: 'sample-deccan-fintech', max_matches: 1 }),
    /invalid or policy-rejected/i,
  );
  assert.equal(markedFailedCode, 'INVALID_GEMINI_OUTPUT');

  // Happy path generates deterministic score + qualitative narrative
  const serviceOk = createCompanyFitService(mockDb, {
    generateQualitativeNarrative: async () => ({
      text: JSON.stringify({
        matches: [
          {
            company_role_id: 'sample-deccan-backend-entry',
            qualitative_explanation:
              'Backend API evidence is verified via diagnostic assessment, while authentication requires practical proof.',
            improvement_areas: [
              {
                priority: 'high',
                area: 'Algorithms',
                suggestion: 'Complete the DSA diagnostic next.',
                linked_assessment_skill_id: 'data-structures-algorithms',
              },
            ],
            suggested_next_steps: ['Build a small auth-protected API project.'],
          },
        ],
      }),
      model: 'gemini-helium',
      injectionFlagged: false,
    }),
  });
  const okRun = await serviceOk.generateMatches('tok', STUDENT_A, {
    domain: 'Software Engineering',
    company_id: 'sample-deccan-fintech',
    max_matches: 1,
  });
  assert.equal(okRun.status, 'completed');
  assert.equal(okRun.scoring_version, COMPANY_FIT_SCORING_VERSION);
  assert.equal(okRun.matches.length, 1);

  // HTTP router tests: auth, validation, cross-student 404, no-store
  const app = express();
  app.use(express.json());
  app.use(
    '/api/company-fit',
    createCompanyFitRouter(DUMMY_ENV, undefined, {
      service: serviceOk,
      requireAuth: (req, res, next) => {
        const hdr = req.header('authorization');
        if (!hdr) {
          res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Missing auth' } });
          return;
        }
        const uid = hdr.includes('student-b') ? STUDENT_B : STUDENT_A;
        (req as express.Request & { accessToken: string; authUser: { id: string } }).accessToken = hdr;
        (req as express.Request & { accessToken: string; authUser: { id: string } }).authUser = { id: uid };
        next();
      },
    }),
  );
  app.use(errorHandler);

  const server = app.listen(0);
  const { port } = server.address() as { port: number };
  const base = `http://127.0.0.1:${port}/api/company-fit`;

  try {
    const unauth = await fetch(`${base}/roles`);
    assert.equal(unauth.status, 401);

    const rolesRes = await fetch(`${base}/roles?domain=Security&skill=OWASP`, {
      headers: { Authorization: 'Bearer student-a' },
    });
    assert.equal(rolesRes.status, 200);
    assert.equal(rolesRes.headers.get('cache-control'), 'no-store');
    const rolesBody = (await rolesRes.json()) as { roles: Array<{ domain: string }> };
    assert.ok(rolesBody.roles.length >= 1);
    assert.ok(rolesBody.roles.every((r) => r.domain === 'Security'));

    const badRunId = await fetch(`${base}/matches/not-a-uuid`, {
      headers: { Authorization: 'Bearer student-a' },
    });
    assert.equal(badRunId.status, 400);

    const crossStudent = await fetch(`${base}/matches/${RUN_ID_1}`, {
      headers: { Authorization: 'Bearer student-b' },
    });
    assert.equal(crossStudent.status, 404);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('Company Fit frontend helpers and components enforce safe URLs, zero popups, and honest tracker formatting', () => {
  assert.equal(isSafeExternalSourceUrl('https://jobs.example.org/listing'), true);
  assert.equal(isSafeExternalSourceUrl('http://insecure.example.org'), false);
  assert.equal(isSafeExternalSourceUrl('javascript:alert(1)'), false);
  assert.equal(isSafeExternalSourceUrl(null), false);

  assert.equal(formatCompanyFitTrackerSummary(null, null), 'Not evaluated yet');
  assert.equal(formatCompanyFitTrackerSummary(null, 'processing'), 'Matching in progress');
  assert.equal(
    formatCompanyFitTrackerSummary(
      {
        run_id: RUN_ID_1,
        run_number: 2,
        completed_at: '2026-02-01T00:00:00.000Z',
        scoring_version: COMPANY_FIT_SCORING_VERSION,
        top_match_title: 'Backend Software Engineer I (Sample)',
        top_company_name: 'Deccan FinTech Systems (Sample)',
        top_fit_score: 78,
        top_fit_band: 'Strong Fit',
        data_source_summary: 'curated_sample_only',
        matches_count: 4,
      },
      'completed',
    ),
    'Run #2 · 78/100 (Strong Fit)',
  );

  for (const file of [
    'src/pages/CompanyFitPage.tsx',
    'src/components/companyFit/CompanyFitDetailPanel.tsx',
    'src/components/companyFit/CompanyRoleCatalogPanel.tsx',
    'src/components/companyFit/CompanyFitHistoryPanel.tsx',
  ]) {
    const content = fs.readFileSync(path.resolve(file), 'utf8');
    assert.doesNotMatch(content, /dangerouslySetInnerHTML|innerHTML|window\.alert|window\.confirm|window\.open/);
  }
});
