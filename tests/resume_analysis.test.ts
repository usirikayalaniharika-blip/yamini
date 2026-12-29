import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import {
  createResumeAnalysisService,
  type GeminiAnalysisInvoker,
  type RawResumeAnalysisRow,
  type ResumeAnalysisAdapter,
} from '../server/services/resumeAnalysisService.ts';
import type { RawResumeRow, RawResumeVersionRow } from '../server/services/resumeService.ts';
import { GeminiServiceError } from '../server/services/geminiService.ts';
import { extractResumeText } from '../server/services/resumeTextExtractor.ts';
import {
  InvalidGeminiOutputError,
  parseAndValidateGeminiAnalysis,
} from '../server/utils/resumeAnalysisSchema.ts';
import { DOCX_MIME, PDF_MIME } from '../server/utils/fileValidation.ts';
import { createResumesRouter } from '../server/routes/resumes.ts';
import { errorHandler, HttpError } from '../server/middleware/errorHandler.ts';
import type { ServerEnvConfig } from '../server/config/env.ts';
import { makeMinimalDocxBuffer, makeMinimalPdfBuffer } from './fixtures/resumeBuffers.ts';

const STUDENT_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const STUDENT_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const RESUME_A = '11111111-1111-4111-8111-111111111111';
const VER_1 = '22222222-2222-4222-8222-222222222222';
const VER_2 = '33333333-3333-4333-8333-333333333333';

function makeValidGeminiPayload(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({
    summary: 'Computer science undergraduate with backend API project experience using TypeScript and SQL.',
    quality_score: 78,
    quality_explanation: 'Strong project and education sections; missing quantified impact metrics and certifications.',
    quality_criteria: [
      {
        criterion: 'Education',
        status: 'strong',
        explanation: 'Includes degree, university, and graduation timeframe.',
        evidence_snippet: 'B.Tech Computer Science, NIT (2022-2026)',
      },
      {
        criterion: 'Projects',
        status: 'partial',
        explanation: 'Lists technologies but omits measurable results.',
        evidence_snippet: 'Built REST API using Node.js and PostgreSQL',
      },
    ],
    alignment_score: 72,
    alignment_explanation: 'Solid backend fundamentals aligned with target role; lacks automated testing and cloud deployment evidence.',
    alignment_criteria: [
      {
        criterion: 'Backend APIs',
        status: 'strong',
        explanation: 'Demonstrated through REST API project.',
        evidence_snippet: 'Built REST API using Node.js and PostgreSQL',
      },
    ],
    education: [
      {
        institution: 'NIT',
        degree: 'B.Tech',
        field_of_study: 'Computer Science',
        timeframe: '2022-2026',
        details: 'CGPA 8.4/10',
      },
    ],
    technical_skills: [
      {
        skill: 'PostgreSQL',
        classification: 'verified', // Intentionally test server-side downgrade rule!
        evidence_snippet: 'Built REST API using Node.js and PostgreSQL',
        note: 'Used in backend project.',
      },
      {
        skill: 'Docker',
        classification: 'claimed',
        evidence_snippet: null,
        note: 'Listed in skills section without project proof.',
      },
    ],
    soft_skills: [
      {
        skill: 'Team Collaboration',
        classification: 'claimed',
        evidence_snippet: null,
        note: 'Mentioned generally.',
      },
    ],
    projects: [
      {
        title: 'Task Manager API',
        description: 'Built REST API using Node.js and PostgreSQL.',
        technologies: ['Node.js', 'PostgreSQL'],
        evidence_snippet: 'Built REST API using Node.js and PostgreSQL',
      },
    ],
    experience: [],
    internships: [],
    certifications: [],
    achievements: ['Finalist at Campus Hackathon 2025'],
    relevant_activities: ['Coding Club Member'],
    strengths: ['Relevant backend project stack'],
    missing_sections: ['Certifications', 'Internships'],
    missing_role_skills: ['CI/CD', 'Automated Testing'],
    suggestions: [
      {
        category: 'projects',
        priority: 'high',
        title: 'Add measurable project outcomes',
        action: 'Include request latency, user count, or test coverage metrics for your Task Manager API.',
        evidence_gap: 'No quantitative impact metrics found.',
      },
    ],
    ...overrides,
  });
}

function createInMemoryAnalysisStore(options: {
  geminiInvoker: GeminiAnalysisInvoker;
  failCompleteUpdate?: boolean;
  failDownload?: boolean;
  textExtractor?: (buf: Buffer, mime: typeof PDF_MIME | typeof DOCX_MIME) => Promise<{
    text: string;
    sourceType: 'pdf' | 'docx';
    extractedChars: number;
    truncated: boolean;
  }>;
}) {
  const resumes = new Map<string, RawResumeRow>([
    [
      RESUME_A,
      {
        id: RESUME_A,
        student_id: STUDENT_A,
        title: 'Backend Engineer Resume',
        is_active: true,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      },
    ],
  ]);

  const versions = new Map<string, RawResumeVersionRow>([
    [
      VER_1,
      {
        id: VER_1,
        resume_id: RESUME_A,
        version_number: 1,
        storage_path: `${STUDENT_A}/${RESUME_A}/v1.docx`,
        original_filename: 'resume_v1.docx',
        file_type: DOCX_MIME,
        file_size: 2048,
        file_hash: 'a'.repeat(64),
        created_at: '2026-12-01T10:00:00.000Z',
      },
    ],
    [
      VER_2,
      {
        id: VER_2,
        resume_id: RESUME_A,
        version_number: 2,
        storage_path: `${STUDENT_A}/${RESUME_A}/v2.pdf`,
        original_filename: 'resume_v2.pdf',
        file_type: PDF_MIME,
        file_size: 3072,
        file_hash: 'b'.repeat(64),
        created_at: '2026-12-02T10:00:00.000Z',
      },
    ],
  ]);

  const analyses = new Map<string, RawResumeAnalysisRow>();
  const storageFiles = new Map<string, Buffer>([
    [`${STUDENT_A}/${RESUME_A}/v1.docx`, Buffer.from('docx-placeholder')],
    [`${STUDENT_A}/${RESUME_A}/v2.pdf`, makeMinimalPdfBuffer('Resume V2 Text')],
  ]);

  const adapterFor = (callerId: string): ResumeAnalysisAdapter => ({
    hasAdminClient: () => true,

    async getOwnedResume(userId, resumeId) {
      const r = resumes.get(resumeId);
      if (!r || r.student_id !== userId || r.student_id !== callerId) {
        return { data: null, error: null };
      }
      return { data: r, error: null };
    },

    async listVersionsForResume(resumeId) {
      const r = resumes.get(resumeId);
      if (!r || r.student_id !== callerId) return { data: [], error: null };
      const list = Array.from(versions.values())
        .filter((v) => v.resume_id === resumeId)
        .sort((a, b) => b.version_number - a.version_number);
      return { data: list, error: null };
    },

    async downloadStorageObject(storagePath) {
      if (options.failDownload) {
        return { data: null, error: { code: 'STORAGE_DOWNLOAD_FAILED', message: 'Network error' } };
      }
      const buf = storageFiles.get(storagePath);
      return buf ? { data: buf, error: null } : { data: null, error: { code: 'NOT_FOUND' } };
    },

    async listAnalysesForVersions(versionIds) {
      const allowed = new Set(versionIds);
      const list = Array.from(analyses.values())
        .filter((a) => allowed.has(a.resume_version_id))
        .sort((a, b) => b.created_at.localeCompare(a.created_at) || b.analysis_number - a.analysis_number);
      return { data: list, error: null };
    },

    async findActiveAnalysisForVersion(versionId, sinceIso) {
      const found = Array.from(analyses.values()).find(
        (a) =>
          a.resume_version_id === versionId &&
          (a.status === 'pending' || a.status === 'processing') &&
          a.created_at >= sinceIso,
      );
      return { data: found ? { id: found.id, status: found.status } : null, error: null };
    },

    async getLatestAnalysisNumber(versionId) {
      const nums = Array.from(analyses.values())
        .filter((a) => a.resume_version_id === versionId)
        .map((a) => a.analysis_number);
      return { data: nums.length > 0 ? Math.max(...nums) : 0, error: null };
    },

    async insertPendingAnalysis(payload) {
      const row: RawResumeAnalysisRow = {
        id: crypto.randomUUID(),
        resume_version_id: payload.resume_version_id,
        analysis_number: payload.analysis_number,
        career_role: payload.career_role,
        status: 'pending',
        quality_score: null,
        alignment_score: null,
        extracted_data: {},
        suggestions: [],
        error_code: null,
        created_at: new Date().toISOString(),
        completed_at: null,
      };
      analyses.set(row.id, row);
      return { data: { ...row }, error: null };
    },

    async updateAnalysisStatusAdmin(analysisId, patch) {
      const existing = analyses.get(analysisId);
      if (!existing) return { data: null, error: { code: 'NOT_FOUND' } };
      if (existing.status === 'completed' || existing.status === 'failed') {
        return { data: null, error: { code: '42501', message: 'Immutable terminal record' } };
      }
      if (options.failCompleteUpdate && patch.status === 'completed') {
        return { data: null, error: { code: 'XX000', message: 'Simulated save error' } };
      }

      const updated: RawResumeAnalysisRow = {
        ...existing,
        status: patch.status,
        quality_score: patch.quality_score,
        alignment_score: patch.alignment_score,
        extracted_data: patch.extracted_data ?? existing.extracted_data,
        suggestions: patch.suggestions ?? existing.suggestions,
        error_code: patch.error_code,
        completed_at: patch.completed_at,
      };
      analyses.set(analysisId, updated);
      return { data: { ...updated }, error: null };
    },
  });

  const service = createResumeAnalysisService({
    adapterFactory: (token) => adapterFor(token),
    geminiInvoker: options.geminiInvoker,
    textExtractor:
      options.textExtractor ??
      (async (_buf, mime) => ({
        text: 'B.Tech Computer Science, NIT (2022-2026). Built REST API using Node.js and PostgreSQL. Docker. Coding Club Member.',
        sourceType: mime === PDF_MIME ? 'pdf' : 'docx',
        extractedChars: 118,
        truncated: false,
      })),
  });

  return { analyses, storageFiles, service };
}

test('successful structured analysis saves exact version, downgrades verified skills, and preserves history', async () => {
  const store = createInMemoryAnalysisStore({
    geminiInvoker: {
      isConfigured: () => true,
      async analyze() {
        return {
          text: makeValidGeminiPayload(),
          model: 'gemini-helium',
          injectionFlagged: false,
        };
      },
    },
  });

  // Explicit older version (VER_1) with custom career role
  const first = await store.service.analyzeResume(STUDENT_A, STUDENT_A, RESUME_A, {
    career_role: 'Distributed Systems Engineer',
    version_id: VER_1,
  });

  assert.equal(first.status, 'completed');
  assert.equal(first.resume_version_id, VER_1);
  assert.equal(first.version_number, 1);
  assert.equal(first.analysis_number, 1);
  assert.equal(first.career_role, 'Distributed Systems Engineer');
  assert.equal(first.quality_score, 78);
  assert.equal(first.alignment_score, 72);
  assert.ok(first.completed_at && first.completed_at >= first.created_at);

  // Critical rule: model returning "verified" MUST be downgraded deterministically
  const pgSkill = first.extracted_data.technical_skills?.find((s) => s.skill === 'PostgreSQL');
  assert.equal(pgSkill?.classification, 'demonstrated');

  // Re-analysis on same version creates analysis #2 without overwriting #1
  const second = await store.service.analyzeResume(STUDENT_A, STUDENT_A, RESUME_A, {
    career_role: 'Platform Engineer',
    version_id: VER_1,
  });
  assert.equal(second.analysis_number, 2);
  assert.notEqual(second.id, first.id);

  // Default (omitted version_id) analyzes latest uploaded file version (VER_2)
  const third = await store.service.analyzeResume(STUDENT_A, STUDENT_A, RESUME_A, {
    career_role: 'Backend Engineer',
  });
  assert.equal(third.resume_version_id, VER_2);
  assert.equal(third.version_number, 2);
  assert.equal(third.analysis_number, 1);

  const history = await store.service.listAnalysesForResume(STUDENT_A, STUDENT_A, RESUME_A);
  assert.equal(history.length, 3);
});

test('invalid Gemini JSON and out-of-range scores fail safely without fabricating scores', async () => {
  assert.throws(
    () =>
      parseAndValidateGeminiAnalysis('not json at all', 'Backend Engineer', {
        model: 'gemini-helium',
        injectionFlagged: false,
        sourceType: 'pdf',
        extractedChars: 100,
        truncated: false,
      }),
    (err: unknown) => err instanceof InvalidGeminiOutputError,
  );

  assert.throws(
    () =>
      parseAndValidateGeminiAnalysis(
        makeValidGeminiPayload({ quality_score: 145 }),
        'Backend Engineer',
        {
          model: 'gemini-helium',
          injectionFlagged: false,
          sourceType: 'pdf',
          extractedChars: 100,
          truncated: false,
        },
      ),
    (err: unknown) => err instanceof InvalidGeminiOutputError,
  );

  const store = createInMemoryAnalysisStore({
    geminiInvoker: {
      isConfigured: () => true,
      async analyze() {
        return { text: '{"broken": true}', model: 'gemini-helium', injectionFlagged: false };
      },
    },
  });

  await assert.rejects(
    () =>
      store.service.analyzeResume(STUDENT_A, STUDENT_A, RESUME_A, {
        career_role: 'Backend Engineer',
      }),
    (err: unknown) =>
      err instanceof HttpError && err.status === 502 && err.code === 'INVALID_GEMINI_OUTPUT',
  );

  const saved = Array.from(store.analyses.values())[0];
  assert.equal(saved.status, 'failed');
  assert.equal(saved.quality_score, null);
  assert.equal(saved.alignment_score, null);
  assert.equal(saved.error_code, 'INVALID_GEMINI_OUTPUT');
  assert.equal(store.storageFiles.size, 2); // Uploaded files preserved
});

test('empty/scanned document extraction fails cleanly and preserves stored file', async () => {
  const scannedPdf = makeMinimalPdfBuffer(' ');
  await assert.rejects(
    () => extractResumeText(scannedPdf, PDF_MIME),
    (err: unknown) => err instanceof Error && 'code' in err && (err as { code: string }).code === 'SCANNED_PDF_NO_TEXT',
  );

  const validDocx = await makeMinimalDocxBuffer({
    text: 'Ananya Rao - B.Tech Computer Science graduate with TypeScript, PostgreSQL, REST API, and Docker project experience.',
  });
  const docxExtracted = await extractResumeText(validDocx, DOCX_MIME);
  assert.equal(docxExtracted.sourceType, 'docx');
  assert.ok(docxExtracted.text.includes('PostgreSQL'));
});

test('Gemini quota (429) and timeout (504) errors record failed attempts and preserve prior success', async () => {
  let mode: 'ok' | 'quota' | 'timeout' = 'ok';
  const store = createInMemoryAnalysisStore({
    geminiInvoker: {
      isConfigured: () => true,
      async analyze() {
        if (mode === 'quota') {
          throw new GeminiServiceError('GEMINI_RATE_LIMITED', 429, 'Quota exhausted', true);
        }
        if (mode === 'timeout') {
          throw new GeminiServiceError('GEMINI_TIMEOUT', 504, 'Timed out', true);
        }
        return { text: makeValidGeminiPayload(), model: 'gemini-helium', injectionFlagged: false };
      },
    },
  });

  const ok = await store.service.analyzeResume(STUDENT_A, STUDENT_A, RESUME_A, {
    career_role: 'Backend Engineer',
  });
  assert.equal(ok.status, 'completed');

  mode = 'quota';
  await assert.rejects(
    () =>
      store.service.analyzeResume(STUDENT_A, STUDENT_A, RESUME_A, {
        career_role: 'Backend Engineer',
      }),
    (err: unknown) =>
      err instanceof HttpError && err.status === 429 && err.code === 'GEMINI_RATE_LIMITED',
  );

  mode = 'timeout';
  await assert.rejects(
    () =>
      store.service.analyzeResume(STUDENT_A, STUDENT_A, RESUME_A, {
        career_role: 'Backend Engineer',
      }),
    (err: unknown) =>
      err instanceof HttpError && err.status === 504 && err.code === 'GEMINI_TIMEOUT',
  );

  const history = await store.service.listAnalysesForResume(STUDENT_A, STUDENT_A, RESUME_A);
  assert.equal(history.length, 3);
  assert.equal(history.find((h) => h.id === ok.id)?.status, 'completed');
  assert.equal(history.filter((h) => h.status === 'failed').length, 2);
  assert.equal(store.storageFiles.size, 2);
});

test('cross-student access, duplicate concurrent runs, and DB save failure are handled securely', async () => {
  let geminiCalls = 0;
  let releaseGemini!: () => void;
  const gate = new Promise<void>((resolve) => {
    releaseGemini = resolve;
  });

  const store = createInMemoryAnalysisStore({
    geminiInvoker: {
      isConfigured: () => true,
      async analyze() {
        geminiCalls += 1;
        await gate;
        return { text: makeValidGeminiPayload(), model: 'gemini-helium', injectionFlagged: false };
      },
    },
  });

  // Cross-student access blocked BEFORE calling Gemini
  await assert.rejects(
    () => store.service.listAnalysesForResume(STUDENT_B, STUDENT_B, RESUME_A),
    (err: unknown) => err instanceof HttpError && err.status === 404,
  );
  await assert.rejects(
    () =>
      store.service.analyzeResume(STUDENT_B, STUDENT_B, RESUME_A, {
        career_role: 'Backend Engineer',
      }),
    (err: unknown) => err instanceof HttpError && err.status === 404,
  );
  assert.equal(geminiCalls, 0);

  // Duplicate concurrent analysis on same version rejected with 409
  const firstRun = store.service.analyzeResume(STUDENT_A, STUDENT_A, RESUME_A, {
    career_role: 'Backend Engineer',
    version_id: VER_2,
  });
  await assert.rejects(
    () =>
      store.service.analyzeResume(STUDENT_A, STUDENT_A, RESUME_A, {
        career_role: 'Backend Engineer',
        version_id: VER_2,
      }),
    (err: unknown) =>
      err instanceof HttpError && err.status === 409 && err.code === 'ANALYSIS_IN_PROGRESS',
  );
  releaseGemini();
  const completed = await firstRun;
  assert.equal(completed.status, 'completed');

  // Database save failure transitions to failed and never returns false success
  const dbFailStore = createInMemoryAnalysisStore({
    failCompleteUpdate: true,
    geminiInvoker: {
      isConfigured: () => true,
      async analyze() {
        return { text: makeValidGeminiPayload(), model: 'gemini-helium', injectionFlagged: false };
      },
    },
  });
  await assert.rejects(
    () =>
      dbFailStore.service.analyzeResume(STUDENT_A, STUDENT_A, RESUME_A, {
        career_role: 'Backend Engineer',
      }),
    (err: unknown) =>
      err instanceof HttpError && err.status === 500 && err.code === 'DATABASE_ERROR',
  );
  assert.equal(Array.from(dbFailStore.analyses.values())[0].status, 'failed');
  assert.equal(Array.from(dbFailStore.analyses.values())[0].error_code, 'DB_SAVE_ERROR');
});

test('HTTP analysis routes reject unauthorized requests and frontend source exposes no secrets', async () => {
  const testEnv: ServerEnvConfig = {
    nodeEnv: 'test',
    port: 0,
    appUrl: 'http://127.0.0.1:3000',
    allowedOrigins: ['http://127.0.0.1:3000'],
    geminiApiKey: null,
    geminiModel: 'gemini-helium',
    geminiTimeoutMs: 5_000,
    supabaseUrl: 'https://example.supabase.co',
    supabaseAnonKey: 'sb_publishable_test_placeholder',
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

  const app = express();
  app.use(express.json({ limit: '100kb' }));
  app.use('/api/resumes', createResumesRouter(testEnv));
  app.use(errorHandler);

  const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });

  try {
    const addr = server.address();
    assert.ok(addr && typeof addr === 'object');
    const base = `http://127.0.0.1:${addr.port}`;

    const getRes = await fetch(`${base}/api/resumes/${RESUME_A}/analyses`);
    assert.equal(getRes.status, 401);

    const postRes = await fetch(`${base}/api/resumes/${RESUME_A}/analyze`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ career_role: 'Backend Engineer' }),
    });
    assert.equal(postRes.status, 401);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }

  // Static check: no secret key references or @google/genai imports in frontend src/
  const filesToScan = [
    'src/lib/resumesApi.ts',
    'src/pages/ResumesPage.tsx',
    'src/components/ResumeAnalysisPanel.tsx',
  ];
  for (const rel of filesToScan) {
    const content = fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8');
    assert.equal(content.includes('GEMINI_API_KEY'), false, `${rel} must not reference GEMINI_API_KEY`);
    assert.equal(
      content.includes('SUPABASE_SERVICE_ROLE_KEY'),
      false,
      `${rel} must not reference SUPABASE_SERVICE_ROLE_KEY`,
    );
    assert.equal(content.includes('@google/genai'), false, `${rel} must not import @google/genai`);
  }
});
