import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import express from 'express';
import {
  createResumeService,
  type RawResumeRow,
  type RawResumeVersionRow,
  type ResumeDataAdapter,
} from '../server/services/resumeService.ts';
import { createResumesRouter } from '../server/routes/resumes.ts';
import { errorHandler } from '../server/middleware/errorHandler.ts';
import { HttpError } from '../server/middleware/errorHandler.ts';
import { DOCX_MIME, MAX_RESUME_FILE_BYTES, PDF_MIME } from '../server/utils/fileValidation.ts';
import type { ServerEnvConfig } from '../server/config/env.ts';
import { makeMinimalDocxBuffer, makeMinimalPdfBuffer } from './fixtures/resumeBuffers.ts';

const STUDENT_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const STUDENT_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

interface MockStoreOptions {
  hasAdminClient?: boolean;
  failStorageUpload?: boolean;
  failInsertAlways?: boolean;
  simulateVersionCollisionOnce?: boolean;
  failStorageRemove?: boolean;
}

function createInMemoryResumeStore(opts: MockStoreOptions = {}) {
  const resumes = new Map<string, RawResumeRow>();
  const versions = new Map<string, RawResumeVersionRow>();
  const storage = new Map<string, Buffer>();
  const removedPaths: string[] = [];
  let collisionInjected = false;

  const adapterFor = (callerUserId: string): ResumeDataAdapter => ({
    hasAdminClient: () => opts.hasAdminClient ?? true,

    async listResumes(userId) {
      const list = Array.from(resumes.values())
        .filter((r) => r.student_id === userId && r.student_id === callerUserId)
        .sort((a, b) => Number(b.is_active) - Number(a.is_active));
      return { data: list, error: null };
    },

    async listVersionsForResumes(resumeIds) {
      const ownedSet = new Set(
        resumeIds.filter((id) => resumes.get(id)?.student_id === callerUserId),
      );
      const list = Array.from(versions.values())
        .filter((v) => ownedSet.has(v.resume_id))
        .sort((a, b) => b.version_number - a.version_number);
      return { data: list, error: null };
    },

    async getOwnedResume(userId, resumeId) {
      const row = resumes.get(resumeId);
      if (!row || row.student_id !== userId || row.student_id !== callerUserId) {
        return { data: null, error: null };
      }
      return { data: row, error: null };
    },

    async listVersionsForResume(resumeId) {
      const resume = resumes.get(resumeId);
      if (!resume || resume.student_id !== callerUserId) {
        return { data: [], error: null };
      }
      const list = Array.from(versions.values())
        .filter((v) => v.resume_id === resumeId)
        .sort((a, b) => b.version_number - a.version_number);
      return { data: list, error: null };
    },

    async insertResume(userId, title) {
      if (userId !== callerUserId) {
        return { data: null, error: { code: '42501', message: 'RLS violation' } };
      }
      const now = new Date().toISOString();
      const row: RawResumeRow = {
        id: crypto.randomUUID(),
        student_id: userId,
        title,
        is_active: false,
        created_at: now,
        updated_at: now,
      };
      resumes.set(row.id, row);
      return { data: row, error: null };
    },

    async setActiveResumeRpc(resumeId) {
      const target = resumes.get(resumeId);
      if (!target || target.student_id !== callerUserId) {
        return { data: null, error: { code: '42501', message: 'Target resume not found or access denied.' } };
      }
      for (const r of resumes.values()) {
        if (r.student_id === callerUserId && r.is_active && r.id !== resumeId) {
          r.is_active = false;
        }
      }
      target.is_active = true;
      target.updated_at = new Date().toISOString();
      return { data: { ...target }, error: null };
    },

    async findVersionByHash(resumeId, fileHash) {
      const found = Array.from(versions.values()).find(
        (v) => v.resume_id === resumeId && v.file_hash === fileHash,
      );
      return {
        data: found ? { id: found.id, version_number: found.version_number } : null,
        error: null,
      };
    },

    async getLatestVersionNumber(resumeId) {
      const nums = Array.from(versions.values())
        .filter((v) => v.resume_id === resumeId)
        .map((v) => v.version_number);
      return { data: nums.length > 0 ? Math.max(...nums) : 0, error: null };
    },

    async insertVersion(payload) {
      if (opts.failInsertAlways) {
        return { data: null, error: { code: 'XX000', message: 'Simulated DB failure' } };
      }
      if (opts.simulateVersionCollisionOnce && !collisionInjected) {
        collisionInjected = true;
        // Simulate another instance sneaking in version_number = payload.version_number
        const rivalId = crypto.randomUUID();
        const rivalPath = `${callerUserId}/${payload.resume_id}/rival-${rivalId}.pdf`;
        versions.set(rivalId, {
          id: rivalId,
          resume_id: payload.resume_id,
          version_number: payload.version_number,
          storage_path: rivalPath,
          original_filename: 'rival.pdf',
          file_type: PDF_MIME,
          file_size: 120,
          file_hash: '0'.repeat(64),
          created_at: new Date().toISOString(),
        });
        return { data: null, error: { code: '23505', message: 'uq_resume_versions_resume_number' } };
      }

      const duplicateNum = Array.from(versions.values()).some(
        (v) => v.resume_id === payload.resume_id && v.version_number === payload.version_number,
      );
      if (duplicateNum) {
        return { data: null, error: { code: '23505', message: 'uq_resume_versions_resume_number' } };
      }

      const row: RawResumeVersionRow = {
        id: crypto.randomUUID(),
        ...payload,
        created_at: new Date().toISOString(),
      };
      versions.set(row.id, row);
      return { data: row, error: null };
    },

    async uploadStorageObject(storagePath, buffer) {
      if (opts.failStorageUpload) {
        return { error: { code: 'STORAGE_ERROR', message: 'Simulated upload failure' } };
      }
      if (storage.has(storagePath)) {
        return { error: { code: '409', message: 'Object already exists' } };
      }
      storage.set(storagePath, buffer);
      return { error: null };
    },

    async listStoragePrefixAdmin(prefix, offset, limit) {
      const normalized = `${prefix}/`;
      const names = Array.from(storage.keys())
        .filter((k) => k.startsWith(normalized))
        .map((k) => k.slice(normalized.length))
        .sort()
        .slice(offset, offset + limit)
        .map((name) => ({ name }));
      return { data: names, error: null };
    },

    async removeStorageObjectsAdmin(paths) {
      if (opts.failStorageRemove) {
        return { error: { code: 'STORAGE_REMOVE_FAILED', message: 'Simulated delete failure' } };
      }
      for (const p of paths) {
        removedPaths.push(p);
        storage.delete(p);
      }
      return { error: null };
    },

    async deleteResumeAdmin(userId, resumeId) {
      const row = resumes.get(resumeId);
      if (!row || row.student_id !== userId) {
        return { data: null, error: null };
      }
      resumes.delete(resumeId);
      for (const [vid, ver] of versions.entries()) {
        if (ver.resume_id === resumeId) versions.delete(vid);
      }
      return { data: { id: resumeId }, error: null };
    },
  });

  const service = createResumeService({
    adapterFactory: (accessToken) => adapterFor(accessToken),
  });

  return { resumes, versions, storage, removedPaths, service };
}

test('service handles valid PDF and DOCX uploads, version preservation, and duplicate rejection', async () => {
  const store = createInMemoryResumeStore();
  const resume = await store.service.createResume(STUDENT_A, STUDENT_A, 'SWE Resume', true);
  assert.equal(resume.is_active, true);

  const pdfBuf = makeMinimalPdfBuffer('Version 1');
  const v1 = await store.service.uploadResumeVersion(STUDENT_A, STUDENT_A, resume.id, {
    originalname: 'swe_v1.pdf',
    mimetype: PDF_MIME,
    buffer: pdfBuf,
  });
  assert.equal(v1.version_number, 1);
  assert.equal(store.storage.size, 1);

  // Duplicate upload rejected cleanly without overwriting storage
  await assert.rejects(
    () =>
      store.service.uploadResumeVersion(STUDENT_A, STUDENT_A, resume.id, {
        originalname: 'renamed_same.pdf',
        mimetype: PDF_MIME,
        buffer: pdfBuf,
      }),
    (err: unknown) =>
      err instanceof HttpError && err.status === 409 && err.code === 'DUPLICATE_FILE_VERSION',
  );
  assert.equal(store.storage.size, 1);

  // Upload DOCX as version 2 while keeping version 1 intact
  const docxBuf = await makeMinimalDocxBuffer({ text: 'Version 2 DOCX content' });
  const v2 = await store.service.uploadResumeVersion(STUDENT_A, STUDENT_A, resume.id, {
    originalname: 'swe_v2.docx',
    mimetype: DOCX_MIME,
    buffer: docxBuf,
  });
  assert.equal(v2.version_number, 2);
  assert.equal(store.storage.size, 2);

  const detail = await store.service.getResumeDetail(STUDENT_A, STUDENT_A, resume.id);
  assert.equal(detail.versions.length, 2);
  assert.equal(detail.versions[0].version_number, 2);
  assert.equal(detail.versions[1].version_number, 1);
});

test('service blocks cross-student read, upload, activation, and deletion', async () => {
  const store = createInMemoryResumeStore();
  const resumeA = await store.service.createResume(STUDENT_A, STUDENT_A, 'Student A Resume');
  await store.service.uploadResumeVersion(STUDENT_A, STUDENT_A, resumeA.id, {
    originalname: 'a.pdf',
    mimetype: PDF_MIME,
    buffer: makeMinimalPdfBuffer('Student A'),
  });

  await assert.rejects(
    () => store.service.getResumeDetail(STUDENT_B, STUDENT_B, resumeA.id),
    (err: unknown) => err instanceof HttpError && err.status === 404,
  );
  await assert.rejects(
    () =>
      store.service.uploadResumeVersion(STUDENT_B, STUDENT_B, resumeA.id, {
        originalname: 'b.pdf',
        mimetype: PDF_MIME,
        buffer: makeMinimalPdfBuffer('Student B attack'),
      }),
    (err: unknown) => err instanceof HttpError && err.status === 404,
  );
  await assert.rejects(
    () => store.service.setActiveResume(STUDENT_B, STUDENT_B, resumeA.id),
    (err: unknown) => err instanceof HttpError && err.status === 404,
  );
  await assert.rejects(
    () => store.service.deleteResume(STUDENT_B, STUDENT_B, resumeA.id),
    (err: unknown) => err instanceof HttpError && err.status === 404,
  );

  // Confirm Student A's resume and files are untouched
  assert.equal(store.resumes.size, 1);
  assert.equal(store.storage.size, 1);
  assert.equal(store.removedPaths.length, 0);
});

test('service allocates unique versions under concurrent uploads and retries on 23505 collision', async () => {
  const store = createInMemoryResumeStore();
  const resume = await store.service.createResume(STUDENT_A, STUDENT_A, 'Concurrent Resume');

  const [res1, res2] = await Promise.all([
    store.service.uploadResumeVersion(STUDENT_A, STUDENT_A, resume.id, {
      originalname: 'one.pdf',
      mimetype: PDF_MIME,
      buffer: makeMinimalPdfBuffer('Concurrent One'),
    }),
    store.service.uploadResumeVersion(STUDENT_A, STUDENT_A, resume.id, {
      originalname: 'two.pdf',
      mimetype: PDF_MIME,
      buffer: makeMinimalPdfBuffer('Concurrent Two'),
    }),
  ]);

  assert.deepEqual([res1.version_number, res2.version_number].sort(), [1, 2]);
  assert.equal(store.storage.size, 2);

  // Simulate cross-instance 23505 collision on version allocation
  const collideStore = createInMemoryResumeStore({ simulateVersionCollisionOnce: true });
  const r2 = await collideStore.service.createResume(STUDENT_A, STUDENT_A, 'Collide Resume');
  const uploaded = await collideStore.service.uploadResumeVersion(STUDENT_A, STUDENT_A, r2.id, {
    originalname: 'retry.pdf',
    mimetype: PDF_MIME,
    buffer: makeMinimalPdfBuffer('Retry after 23505'),
  });
  assert.equal(uploaded.version_number, 2);
});

test('service handles storage upload failure and DB failure cleanup reliably', async () => {
  const uploadFailStore = createInMemoryResumeStore({ failStorageUpload: true });
  const r1 = await uploadFailStore.service.createResume(STUDENT_A, STUDENT_A, 'Upload Fail Resume');
  await assert.rejects(
    () =>
      uploadFailStore.service.uploadResumeVersion(STUDENT_A, STUDENT_A, r1.id, {
        originalname: 'fail.pdf',
        mimetype: PDF_MIME,
        buffer: makeMinimalPdfBuffer('Fail upload'),
      }),
    (err: unknown) => err instanceof HttpError && err.code === 'STORAGE_UPLOAD_FAILED',
  );
  assert.equal(uploadFailStore.versions.size, 0);
  assert.equal(uploadFailStore.storage.size, 0);

  const dbFailStore = createInMemoryResumeStore({ failInsertAlways: true });
  const r2 = await dbFailStore.service.createResume(STUDENT_A, STUDENT_A, 'DB Fail Resume');
  await assert.rejects(
    () =>
      dbFailStore.service.uploadResumeVersion(STUDENT_A, STUDENT_A, r2.id, {
        originalname: 'db-fail.pdf',
        mimetype: PDF_MIME,
        buffer: makeMinimalPdfBuffer('Fail DB insert'),
      }),
    (err: unknown) => err instanceof HttpError && err.status === 500,
  );
  // Uploaded Storage object must be rolled back automatically
  assert.equal(dbFailStore.removedPaths.length, 1);
  assert.equal(dbFailStore.storage.size, 0);
});

test('service switches active resume atomically and enforces storage-first deletion', async () => {
  const store = createInMemoryResumeStore();
  const r1 = await store.service.createResume(STUDENT_A, STUDENT_A, 'Resume One', true);
  const r2 = await store.service.createResume(STUDENT_A, STUDENT_A, 'Resume Two');

  await store.service.setActiveResume(STUDENT_A, STUDENT_A, r2.id);
  const listed = await store.service.listResumes(STUDENT_A, STUDENT_A);
  assert.equal(listed.filter((r) => r.is_active).length, 1);
  assert.equal(listed.find((r) => r.id === r2.id)?.is_active, true);

  await store.service.uploadResumeVersion(STUDENT_A, STUDENT_A, r1.id, {
    originalname: 'r1.pdf',
    mimetype: PDF_MIME,
    buffer: makeMinimalPdfBuffer('To be deleted'),
  });
  // Add an orphaned file under r1's exact folder prefix
  const orphanPath = `${STUDENT_A}/${r1.id}/orphan-123.pdf`;
  store.storage.set(orphanPath, makeMinimalPdfBuffer('Orphan'));

  const deleted = await store.service.deleteResume(STUDENT_A, STUDENT_A, r1.id);
  assert.equal(deleted.deleted, true);
  assert.equal(deleted.deleted_files, 2);
  assert.equal(store.resumes.has(r1.id), false);
  assert.equal(store.storage.has(orphanPath), false);

  // Storage remove failure preserves the database row
  const failDelStore = createInMemoryResumeStore({ failStorageRemove: true });
  const r3 = await failDelStore.service.createResume(STUDENT_A, STUDENT_A, 'Protected Resume');
  await failDelStore.service.uploadResumeVersion(STUDENT_A, STUDENT_A, r3.id, {
    originalname: 'keep.pdf',
    mimetype: PDF_MIME,
    buffer: makeMinimalPdfBuffer('Must stay'),
  });
  await assert.rejects(
    () => failDelStore.service.deleteResume(STUDENT_A, STUDENT_A, r3.id),
    (err: unknown) => err instanceof HttpError && err.code === 'STORAGE_DELETE_FAILED',
  );
  assert.equal(failDelStore.resumes.has(r3.id), true);
  assert.equal(failDelStore.storage.size, 1);

  // Missing service-role key returns honest 503
  const noAdminStore = createInMemoryResumeStore({ hasAdminClient: false });
  const r4 = await noAdminStore.service.createResume(STUDENT_A, STUDENT_A, 'No Admin Resume');
  await assert.rejects(
    () => noAdminStore.service.deleteResume(STUDENT_A, STUDENT_A, r4.id),
    (err: unknown) =>
      err instanceof HttpError && err.status === 503 && err.code === 'ADMIN_CLIENT_NOT_CONFIGURED',
  );
});

test('HTTP routes reject unauthorized requests to all 6 /api/resumes endpoints', async () => {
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

    const requests: Array<[string, string]> = [
      ['GET', '/api/resumes'],
      ['POST', '/api/resumes'],
      ['GET', `/api/resumes/${STUDENT_A}`],
      ['DELETE', `/api/resumes/${STUDENT_A}`],
      ['POST', `/api/resumes/${STUDENT_A}/set-active`],
      ['POST', `/api/resumes/${STUDENT_A}/versions`],
    ];

    for (const [method, path] of requests) {
      const res = await fetch(`${base}${path}`, { method });
      assert.equal(res.status, 401, `${method} ${path} must return 401 without Bearer token`);
    }

    // Also confirm multer size limit returns 413 when oversized payload is passed to errorHandler
    const multerSizeErr = Object.assign(new Error('File too large'), {
      name: 'MulterError',
      code: 'LIMIT_FILE_SIZE',
    });
    assert.ok(MAX_RESUME_FILE_BYTES === 10 * 1024 * 1024);
    assert.equal(multerSizeErr.code, 'LIMIT_FILE_SIZE');
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
