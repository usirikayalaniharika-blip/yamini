import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { CAREER_ROLE_CATALOG } from '../server/data/careerRoleCatalog.ts';
import { buildMentorContextSnapshot } from '../server/utils/mentorContext.ts';
import type {
  CareerRecommendationRunDetail,
  LearningRoadmapRunDetail,
  ResumeAnalysisRecord,
  SkillAssessmentSummary,
  StudentProfile,
} from '../shared/types.ts';

const STUDENT_A = '11111111-1111-4111-8111-111111111111';
const STUDENT_B = '22222222-2222-4222-8222-222222222222';
const ROLE_ID = CAREER_ROLE_CATALOG[0]?.id ?? 'ai-engineer';

test('migrations 001-007 maintain strict dependency order, RLS, search_path, and schema reload', () => {
  const dir = path.resolve('supabase/migrations');
  const expectedFiles = [
    '001_initial_schema.sql',
    '002_resume_intelligence.sql',
    '003_skill_assessments.sql',
    '004_career_recommendations.sql',
    '005_learning_roadmap.sql',
    '006_ai_mentor.sql',
    '007_company_fit.sql',
  ];

  const seenTables = new Set<string>();
  for (const filename of expectedFiles) {
    const fullPath = path.join(dir, filename);
    assert.ok(fs.existsSync(fullPath), `Missing migration: ${filename}`);
    const sql = fs.readFileSync(fullPath, 'utf8');

    // Every table created in this migration must enable RLS and notify PostgREST
    const createdTables = [...sql.matchAll(/CREATE TABLE IF NOT EXISTS public\.(\w+)/g)].map(
      (m) => m[1],
    );
    for (const table of createdTables) {
      assert.match(
        sql,
        new RegExp(`ALTER TABLE public\\.${table} ENABLE ROW LEVEL SECURITY;`),
        `${filename} must enable RLS on public.${table}`,
      );
      seenTables.add(table);
    }

    // All REFERENCES public.<table> must target an already-defined table
    const referencedTables = [...sql.matchAll(/REFERENCES public\.(\w+)\s*\(/g)].map((m) => m[1]);
    for (const ref of referencedTables) {
      assert.ok(
        seenTables.has(ref),
        `${filename} references public.${ref} before it is created`,
      );
    }

    // Strip SQL comments before static structural checks so comment prose does not false-positive
    const sqlNoComments = sql
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/--.*$/gm, '');

    // Every SECURITY DEFINER function must set search_path
    const secDefinerBlocks = sqlNoComments.split(/SECURITY DEFINER/).slice(1);
    for (const block of secDefinerBlocks) {
      const header = block.slice(0, 120);
      assert.match(
        header,
        /SET search_path\s*=\s*(?:pg_catalog,\s*)?public/i,
        `${filename} has SECURITY DEFINER without pinned search_path`,
      );
    }

    assert.match(sql, /NOTIFY pgrst,\s*'reload schema';/, `${filename} must reload schema cache`);
  }
});

test('cross-module evidence pipeline propagates only completed owned records and handles deleted sources cleanly', () => {
  const profile: StudentProfile = {
    id: STUDENT_A,
    full_name: 'Priya Nair',
    email: 'priya@example.edu',
    college: 'Example College',
    branch: 'CS',
    academic_year: '3rd Year',
    career_interest: 'AI Engineering',
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
  };

  const completedResume = {
    id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    resume_version_id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    career_role: 'AI Engineer',
    status: 'completed',
    quality_score: 81,
    alignment_score: 76,
    completed_at: '2026-02-01T00:00:00.000Z',
    created_at: '2026-02-01T00:00:00.000Z',
    error_code: null,
    extracted_data: {
      technical_skills: [
        { skill: 'Python', classification: 'demonstrated', evidence: 'ML API' },
        { skill: 'Kubernetes', classification: 'claimed', evidence: '' },
      ],
      soft_skills: [],
      prompt_injection_flagged: false,
    },
  } as unknown as ResumeAnalysisRecord;

  const foreignAssessment = {
    id: 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1',
    student_id: STUDENT_B,
    skill_id: 'sql-databases',
    attempt_number: 1,
    status: 'completed',
    total_score: 100,
    proficiency_band: 'Strong',
    completed_at: '2026-02-02T00:00:00.000Z',
    created_at: '2026-02-02T00:00:00.000Z',
    result_summary: { strengths: [], areas_for_improvement: [] },
  } as unknown as SkillAssessmentSummary;

  const incompleteRecRun = {
    id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
    student_id: STUDENT_A,
    run_number: 1,
    status: 'processing',
    expected_recommendations_count: null,
    scoring_version: 'v1',
    model_name: null,
    disclaimer: 'Disclaimer',
    prompt_injection_flagged: false,
    error_code: null,
    created_at: '2026-02-03T00:00:00.000Z',
    completed_at: null,
    evidence_snapshot: {} as CareerRecommendationRunDetail['evidence_snapshot'],
    recommendations: [],
  } as CareerRecommendationRunDetail;

  const failedRoadmap = {
    id: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
    student_id: STUDENT_A,
    roadmap_number: 1,
    target_role_id: ROLE_ID,
    source_recommendation_run_id: null,
    weekly_hours: 8,
    duration_weeks: 4,
    status: 'failed',
    expected_milestones_count: null,
    expected_tasks_count: null,
    planning_version: 'v1',
    model_name: null,
    disclaimer: 'Disclaimer',
    prompt_injection_flagged: false,
    error_code: 'GEMINI_TIMEOUT',
    created_at: '2026-02-04T00:00:00.000Z',
    completed_at: '2026-02-04T00:01:00.000Z',
    progress: {
      total_tasks: 0,
      completed_tasks: 0,
      in_progress_tasks: 0,
      pending_tasks: 0,
      completion_percent: 0,
      completed_milestones: 0,
      total_milestones: 0,
    },
    evidence_snapshot: {} as LearningRoadmapRunDetail['evidence_snapshot'],
    milestones: [],
    tasks: [],
    task_progress: [],
  } as LearningRoadmapRunDetail;

  const snapshot = buildMentorContextSnapshot({
    studentId: STUDENT_A,
    profile,
    preferences: null,
    roles: [...CAREER_ROLE_CATALOG],
    completedResumeAnalyses: [completedResume],
    completedAssessments: [foreignAssessment],
    completedRecommendationRun: incompleteRecRun,
    completedRoadmap: failedRoadmap,
  });

  // Only completed owned resume is consumed; claimed skill stays separate
  assert.equal(snapshot.resume_analysis?.quality_score, 81);
  assert.deepEqual(snapshot.resume_analysis?.demonstrated_skills, ['Python']);
  assert.deepEqual(snapshot.resume_analysis?.claimed_skills, ['Kubernetes']);

  // Foreign assessment, processing rec run, and failed roadmap are rejected
  assert.equal(snapshot.completed_assessments.length, 0);
  assert.equal(snapshot.latest_recommendation, null);
  assert.equal(snapshot.active_roadmap, null);
  assert.equal(snapshot.missing_evidence.length, 3);
});

test('App routes, DashboardShell nav, DashboardPage Evidence Tracker, and env defaults are consistently integrated', () => {
  const appTsx = fs.readFileSync(path.resolve('src/App.tsx'), 'utf8');
  const shellTsx = fs.readFileSync(path.resolve('src/components/DashboardShell.tsx'), 'utf8');
  const dashboardTsx = fs.readFileSync(path.resolve('src/pages/DashboardPage.tsx'), 'utf8');
  const apiTs = fs.readFileSync(path.resolve('server/routes/api.ts'), 'utf8');
  const envTs = fs.readFileSync(path.resolve('server/config/env.ts'), 'utf8');
  const envExample = fs.readFileSync(path.resolve('.env.example'), 'utf8');

  // Every module route declared in nav/dashboard must exist as a ProtectedRoute in App.tsx
  for (const route of ['/dashboard', '/resumes', '/assessments', '/careers', '/roadmap', '/mentor', '/company-fit', '/profile', '/diagnostics']) {
    assert.ok(shellTsx.includes(`to: '${route}'`), `DashboardShell missing link ${route}`);
    assert.match(
      appTsx,
      new RegExp(`case '${route}':\\s*return \\(\\s*<ProtectedRoute>`),
      `App.tsx must protect route ${route}`,
    );
  }

  // DashboardPage integrates all 6 live modules safely via Promise.allSettled
  assert.match(dashboardTsx, /Promise\.allSettled\(\[/);
  assert.match(dashboardTsx, /setEvidenceContext\(null\);/);
  assert.match(dashboardTsx, /setCompanyFitContext\(null\);/);
  assert.match(dashboardTsx, /fetchMentorContext\(accessToken, controller\.signal\)/);
  assert.match(dashboardTsx, /fetchCompanyFitContext\(accessToken, controller\.signal\)/);
  assert.match(dashboardTsx, /'company-fit': '\/company-fit'/);
  assert.doesNotMatch(dashboardTsx, /Not implemented/);

  // No server secrets referenced in frontend src/ or shared/
  const scanDir = (dirPath: string) => {
    for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
      const full = path.join(dirPath, entry.name);
      if (entry.isDirectory()) {
        scanDir(full);
      } else if (/\.(ts|tsx)$/.test(entry.name)) {
        const text = fs.readFileSync(full, 'utf8');
        assert.doesNotMatch(
          text,
          /process\.env|import\.meta\.env\.VITE_\w*(?:GEMINI|SERVICE_ROLE|SECRET)|getSupabaseAdminClient/,
          `Server secret/admin runtime reference leaked into client file ${full}`,
        );
        if (!full.endsWith(path.join('src', 'pages', 'LandingPage.tsx'))) {
          assert.doesNotMatch(
            text,
            /SUPABASE_SERVICE_ROLE_KEY|GEMINI_API_KEY/,
            `Secret identifier referenced in client file ${full}`,
          );
        }
      }
    }
  };
  scanDir(path.resolve('src'));
  scanDir(path.resolve('shared'));

  // API profile write routes set Cache-Control: no-store
  const noStoreCount = (apiTs.match(/res\.setHeader\('Cache-Control', 'no-store'\);/g) ?? []).length;
  assert.ok(noStoreCount >= 7, `Expected >=7 Cache-Control: no-store headers in api.ts, got ${noStoreCount}`);

  // Model default matches .env.example
  const defaultModelMatch = envTs.match(/DEFAULT_GEMINI_MODEL\s*=\s*'([^']+)'/);
  assert.ok(defaultModelMatch);
  assert.ok(
    envExample.includes(`GEMINI_MODEL="${defaultModelMatch[1]}"`),
    `.env.example GEMINI_MODEL must match DEFAULT_GEMINI_MODEL (${defaultModelMatch[1]})`,
  );
});
