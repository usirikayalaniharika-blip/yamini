import type { SupabaseClient } from '@supabase/supabase-js';
import type { ServerEnvConfig } from '../config/env.ts';
import type {
  DeleteResumeResult,
  ResumeDetail,
  ResumeMimeType,
  ResumeSummary,
  ResumeVersion,
} from '../../shared/types.ts';
import { HttpError } from '../middleware/errorHandler.ts';
import {
  createScopedSupabaseClient,
  getSupabaseAdminClient,
} from './supabaseService.ts';
import {
  FileValidationError,
  RESUMES_BUCKET,
  buildResumeStoragePath,
  isValidStoragePathForResume,
  validateResumeUpload,
  type ValidatedResumeFile,
} from '../utils/fileValidation.ts';

const MAX_VERSION_ALLOC_ATTEMPTS = 4;
const STORAGE_LIST_PAGE_SIZE = 1000;
const STORAGE_REMOVE_BATCH_SIZE = 100;

export interface RawResumeRow {
  id: string;
  student_id: string;
  title: string;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface RawResumeVersionRow extends ResumeVersion {
  storage_path: string;
}

export interface UploadedFileInput {
  originalname: string;
  mimetype: string;
  buffer: Buffer;
}

export interface DbErrorLike {
  code?: string;
  message?: string;
}

export interface ResumeDataAdapter {
  hasAdminClient(): boolean;

  listResumes(userId: string): Promise<{ data: RawResumeRow[] | null; error: DbErrorLike | null }>;
  listVersionsForResumes(
    resumeIds: string[],
  ): Promise<{ data: RawResumeVersionRow[] | null; error: DbErrorLike | null }>;

  getOwnedResume(
    userId: string,
    resumeId: string,
  ): Promise<{ data: RawResumeRow | null; error: DbErrorLike | null }>;
  listVersionsForResume(
    resumeId: string,
  ): Promise<{ data: RawResumeVersionRow[] | null; error: DbErrorLike | null }>;

  insertResume(
    userId: string,
    title: string,
  ): Promise<{ data: RawResumeRow | null; error: DbErrorLike | null }>;
  setActiveResumeRpc(
    resumeId: string,
  ): Promise<{ data: RawResumeRow | null; error: DbErrorLike | null }>;

  findVersionByHash(
    resumeId: string,
    fileHash: string,
  ): Promise<{ data: { id: string; version_number: number } | null; error: DbErrorLike | null }>;
  getLatestVersionNumber(
    resumeId: string,
  ): Promise<{ data: number | null; error: DbErrorLike | null }>;
  insertVersion(payload: {
    resume_id: string;
    version_number: number;
    storage_path: string;
    original_filename: string;
    file_type: ResumeMimeType;
    file_size: number;
    file_hash: string;
  }): Promise<{ data: RawResumeVersionRow | null; error: DbErrorLike | null }>;

  uploadStorageObject(
    storagePath: string,
    buffer: Buffer,
    contentType: ResumeMimeType,
  ): Promise<{ error: DbErrorLike | null }>;

  /** Admin-only storage operations (caller MUST verify ownership before invoking). */
  listStoragePrefixAdmin(
    prefix: string,
    offset: number,
    limit: number,
  ): Promise<{ data: Array<{ name: string }> | null; error: DbErrorLike | null }>;
  removeStorageObjectsAdmin(
    paths: string[],
  ): Promise<{ error: DbErrorLike | null }>;
  deleteResumeAdmin(
    userId: string,
    resumeId: string,
  ): Promise<{ data: { id: string } | null; error: DbErrorLike | null }>;
}

function stripStoragePath(row: RawResumeVersionRow): ResumeVersion {
  return {
    id: row.id,
    resume_id: row.resume_id,
    version_number: row.version_number,
    original_filename: row.original_filename,
    file_type: row.file_type,
    file_size: row.file_size,
    file_hash: row.file_hash,
    created_at: row.created_at,
  };
}

function createSupabaseResumeAdapter(
  scoped: SupabaseClient,
  admin: SupabaseClient | null,
): ResumeDataAdapter {
  const versionSelect =
    'id, resume_id, version_number, storage_path, original_filename, file_type, file_size, file_hash, created_at';

  return {
    hasAdminClient: () => Boolean(admin),

    async listResumes(userId) {
      const { data, error } = await scoped
        .from('resumes')
        .select('id, student_id, title, is_active, created_at, updated_at')
        .eq('student_id', userId)
        .order('is_active', { ascending: false })
        .order('updated_at', { ascending: false });
      return { data: (data as RawResumeRow[] | null) ?? null, error };
    },

    async listVersionsForResumes(resumeIds) {
      if (resumeIds.length === 0) return { data: [], error: null };
      const { data, error } = await scoped
        .from('resume_versions')
        .select(versionSelect)
        .in('resume_id', resumeIds)
        .order('version_number', { ascending: false });
      return { data: (data as RawResumeVersionRow[] | null) ?? null, error };
    },

    async getOwnedResume(userId, resumeId) {
      const { data, error } = await scoped
        .from('resumes')
        .select('id, student_id, title, is_active, created_at, updated_at')
        .eq('id', resumeId)
        .eq('student_id', userId)
        .maybeSingle();
      return { data: (data as RawResumeRow | null) ?? null, error };
    },

    async listVersionsForResume(resumeId) {
      const { data, error } = await scoped
        .from('resume_versions')
        .select(versionSelect)
        .eq('resume_id', resumeId)
        .order('version_number', { ascending: false });
      return { data: (data as RawResumeVersionRow[] | null) ?? null, error };
    },

    async insertResume(userId, title) {
      const { data, error } = await scoped
        .from('resumes')
        .insert({ student_id: userId, title, is_active: false })
        .select('id, student_id, title, is_active, created_at, updated_at')
        .single();
      return { data: (data as RawResumeRow | null) ?? null, error };
    },

    async setActiveResumeRpc(resumeId) {
      const { data, error } = await scoped.rpc('set_active_resume', {
        p_resume_id: resumeId,
      });
      return { data: (data as RawResumeRow | null) ?? null, error };
    },

    async findVersionByHash(resumeId, fileHash) {
      const { data, error } = await scoped
        .from('resume_versions')
        .select('id, version_number')
        .eq('resume_id', resumeId)
        .eq('file_hash', fileHash)
        .limit(1)
        .maybeSingle();
      return {
        data: (data as { id: string; version_number: number } | null) ?? null,
        error,
      };
    },

    async getLatestVersionNumber(resumeId) {
      const { data, error } = await scoped
        .from('resume_versions')
        .select('version_number')
        .eq('resume_id', resumeId)
        .order('version_number', { ascending: false })
        .limit(1)
        .maybeSingle();
      if (error) return { data: null, error };
      const num = (data as { version_number?: number } | null)?.version_number ?? 0;
      return { data: num, error: null };
    },

    async insertVersion(payload) {
      const { data, error } = await scoped
        .from('resume_versions')
        .insert(payload)
        .select(versionSelect)
        .single();
      return { data: (data as RawResumeVersionRow | null) ?? null, error };
    },

    async uploadStorageObject(storagePath, buffer, contentType) {
      const { error } = await scoped.storage
        .from(RESUMES_BUCKET)
        .upload(storagePath, buffer, {
          contentType,
          upsert: false,
        });
      return { error };
    },

    async listStoragePrefixAdmin(prefix, offset, limit) {
      if (!admin) {
        return { data: null, error: { code: 'ADMIN_CLIENT_NOT_CONFIGURED' } };
      }
      const { data, error } = await admin.storage
        .from(RESUMES_BUCKET)
        .list(prefix, { limit, offset, sortBy: { column: 'name', order: 'asc' } });
      return {
        data: (data as Array<{ name: string }> | null) ?? null,
        error,
      };
    },

    async removeStorageObjectsAdmin(paths) {
      if (!admin) {
        return { error: { code: 'ADMIN_CLIENT_NOT_CONFIGURED' } };
      }
      const { error } = await admin.storage.from(RESUMES_BUCKET).remove(paths);
      return { error };
    },

    async deleteResumeAdmin(userId, resumeId) {
      if (!admin) {
        return { data: null, error: { code: 'ADMIN_CLIENT_NOT_CONFIGURED' } };
      }
      const { data, error } = await admin
        .from('resumes')
        .delete()
        .eq('id', resumeId)
        .eq('student_id', userId)
        .select('id')
        .maybeSingle();
      return { data: (data as { id: string } | null) ?? null, error };
    },
  };
}

function mapDbError(error: DbErrorLike, context: string): HttpError {
  const code = error.code ?? 'DB_ERROR';

  if (code === 'PGRST205' || code === '42P01') {
    return new HttpError(
      503,
      'SCHEMA_NOT_READY',
      'Resume tables are missing from the Supabase schema cache. Verify migration 002_resume_intelligence.sql.',
    );
  }
  if (code === '42501') {
    return new HttpError(
      403,
      'ACCESS_DENIED',
      'Access denied by database security policy.',
    );
  }
  if (code === '23505') {
    return new HttpError(
      409,
      'RESUME_CONFLICT',
      `A conflict occurred while ${context}. Please retry.`,
    );
  }
  if (code === '23514' || code === '22P02') {
    return new HttpError(
      400,
      'INVALID_RESUME_DATA',
      `One or more fields failed validation while ${context}.`,
    );
  }
  if (code === '23503') {
    return new HttpError(
      404,
      'PROFILE_NOT_FOUND',
      'Complete your student profile before creating a resume.',
    );
  }

  console.error(`[VidyaGuide AI] Resume DB error during ${context}: ${code}`);
  return new HttpError(500, 'DATABASE_ERROR', `Unable to complete resume ${context}.`);
}

function isStoragePathConflict(error: DbErrorLike): boolean {
  const msg = (error.message ?? '').toLowerCase();
  return error.code === '23505' && msg.includes('storage_path');
}

export interface ResumeServiceOptions {
  adapterFactory: (accessToken: string) => ResumeDataAdapter;
  validateFile?: (input: UploadedFileInput) => Promise<ValidatedResumeFile>;
  storagePathBuilder?: (studentId: string, resumeId: string, ext: 'pdf' | 'docx') => string;
}

/**
 * Core Resume Management service.
 * Uses dependency injection so offline unit tests can cover concurrency,
 * ownership checks, cleanup paths, and error branches deterministically.
 */
export function createResumeService(options: ResumeServiceOptions) {
  const validateFile = options.validateFile ?? validateResumeUpload;
  const pathBuilder = options.storagePathBuilder ?? buildResumeStoragePath;

  // Per-resume async lock inside the current Node process to serialize
  // version allocation and duplicate-hash checks for concurrent uploads.
  const uploadQueues = new Map<string, Promise<unknown>>();

  async function withResumeUploadLock<T>(resumeId: string, task: () => Promise<T>): Promise<T> {
    const previous = uploadQueues.get(resumeId) ?? Promise.resolve();
    const current = previous.catch(() => undefined).then(task);
    uploadQueues.set(resumeId, current);
    try {
      return await current;
    } finally {
      if (uploadQueues.get(resumeId) === current) {
        uploadQueues.delete(resumeId);
      }
    }
  }

  async function cleanupStorageBestEffort(
    adapter: ResumeDataAdapter,
    userId: string,
    resumeId: string,
    storagePath: string,
  ): Promise<boolean> {
    if (!adapter.hasAdminClient()) {
      console.warn('[VidyaGuide AI] Orphaned storage cleanup skipped: SUPABASE_SERVICE_ROLE_KEY not configured.');
      return false;
    }
    if (!isValidStoragePathForResume(storagePath, userId, resumeId)) {
      console.error('[VidyaGuide AI] Refused unsafe storage cleanup path.');
      return false;
    }
    const { error } = await adapter.removeStorageObjectsAdmin([storagePath]);
    if (error) {
      console.error(`[VidyaGuide AI] Failed to clean up orphaned storage object: ${error.code ?? 'STORAGE_ERROR'}`);
      return false;
    }
    return true;
  }

  return {
    async listResumes(userId: string, accessToken: string): Promise<ResumeSummary[]> {
      const adapter = options.adapterFactory(accessToken);
      const { data: resumes, error } = await adapter.listResumes(userId);
      if (error) throw mapDbError(error, 'listing resumes');
      const rows = resumes ?? [];
      if (rows.length === 0) return [];

      const { data: versions, error: verErr } = await adapter.listVersionsForResumes(
        rows.map((r) => r.id),
      );
      if (verErr) throw mapDbError(verErr, 'loading resume versions');

      const grouped = new Map<string, ResumeVersion[]>();
      for (const v of versions ?? []) {
        const list = grouped.get(v.resume_id) ?? [];
        list.push(stripStoragePath(v));
        grouped.set(v.resume_id, list);
      }

      return rows.map((row) => {
        const list = grouped.get(row.id) ?? [];
        // list is ordered by version_number DESC
        return {
          id: row.id,
          student_id: row.student_id,
          title: row.title,
          is_active: row.is_active,
          created_at: row.created_at,
          updated_at: row.updated_at,
          version_count: list.length,
          latest_version: list[0] ?? null,
        };
      });
    },

    async getResumeDetail(
      userId: string,
      accessToken: string,
      resumeId: string,
    ): Promise<ResumeDetail> {
      const adapter = options.adapterFactory(accessToken);
      const { data: resume, error } = await adapter.getOwnedResume(userId, resumeId);
      if (error) throw mapDbError(error, 'fetching resume');
      if (!resume) {
        throw new HttpError(404, 'RESUME_NOT_FOUND', 'Resume not found.');
      }

      const { data: versions, error: verErr } = await adapter.listVersionsForResume(resume.id);
      if (verErr) throw mapDbError(verErr, 'loading resume versions');

      return {
        id: resume.id,
        student_id: resume.student_id,
        title: resume.title,
        is_active: resume.is_active,
        created_at: resume.created_at,
        updated_at: resume.updated_at,
        versions: (versions ?? []).map(stripStoragePath),
      };
    },

    async createResume(
      userId: string,
      accessToken: string,
      title: string,
      setActive = false,
    ): Promise<ResumeSummary> {
      const adapter = options.adapterFactory(accessToken);
      const { data: created, error } = await adapter.insertResume(userId, title);
      if (error) throw mapDbError(error, 'creating resume');
      if (!created) {
        throw new HttpError(500, 'DATABASE_ERROR', 'Unable to create resume.');
      }

      let finalRow = created;
      if (setActive) {
        const { data: activated, error: rpcErr } = await adapter.setActiveResumeRpc(created.id);
        if (rpcErr) {
          throw mapDbError(rpcErr, 'activating resume');
        }
        if (activated) finalRow = activated;
      }

      return {
        id: finalRow.id,
        student_id: finalRow.student_id,
        title: finalRow.title,
        is_active: finalRow.is_active,
        created_at: finalRow.created_at,
        updated_at: finalRow.updated_at,
        version_count: 0,
        latest_version: null,
      };
    },

    async setActiveResume(
      userId: string,
      accessToken: string,
      resumeId: string,
    ): Promise<RawResumeRow> {
      const adapter = options.adapterFactory(accessToken);
      // Confirm ownership via scoped SELECT so non-existent & cross-user IDs
      // both return a uniform 404 without exposing existence.
      const { data: existing, error: ownErr } = await adapter.getOwnedResume(userId, resumeId);
      if (ownErr) throw mapDbError(ownErr, 'verifying resume ownership');
      if (!existing) {
        throw new HttpError(404, 'RESUME_NOT_FOUND', 'Resume not found.');
      }

      const { data: updated, error } = await adapter.setActiveResumeRpc(resumeId);
      if (error) {
        if (error.code === '42501') {
          throw new HttpError(404, 'RESUME_NOT_FOUND', 'Resume not found.');
        }
        throw mapDbError(error, 'setting active resume');
      }
      if (!updated) {
        throw new HttpError(404, 'RESUME_NOT_FOUND', 'Resume not found.');
      }

      return updated;
    },

    async uploadResumeVersion(
      userId: string,
      accessToken: string,
      resumeId: string,
      file: UploadedFileInput,
    ): Promise<ResumeVersion> {
      const adapter = options.adapterFactory(accessToken);

      // 1. Validate ownership via RLS-scoped query before reading/storing file
      const { data: resume, error: ownErr } = await adapter.getOwnedResume(userId, resumeId);
      if (ownErr) throw mapDbError(ownErr, 'verifying resume ownership');
      if (!resume) {
        throw new HttpError(404, 'RESUME_NOT_FOUND', 'Resume not found.');
      }

      // 2. Strict file validation (size, extension, MIME, magic bytes, DOCX ZIP/content, SHA-256)
      let validated: ValidatedResumeFile;
      try {
        validated = await validateFile(file);
      } catch (err) {
        if (err instanceof FileValidationError) {
          throw new HttpError(err.status, err.code, err.message);
        }
        throw err;
      }

      // 3. Serialize upload finalization per resume to avoid version & duplicate races
      return await withResumeUploadLock(resumeId, async () => {
        const { data: dup, error: dupErr } = await adapter.findVersionByHash(
          resumeId,
          validated.fileHash,
        );
        if (dupErr) throw mapDbError(dupErr, 'checking duplicate resume files');
        if (dup) {
          throw new HttpError(
            409,
            'DUPLICATE_FILE_VERSION',
            `This exact file has already been uploaded as version ${dup.version_number}.`,
          );
        }

        // 4. Generate safe server-side path scoped to <student_uuid>/<resume_uuid>/
        const storagePath = pathBuilder(userId, resumeId, validated.ext);
        if (!isValidStoragePathForResume(storagePath, userId, resumeId)) {
          throw new HttpError(500, 'STORAGE_PATH_ERROR', 'Generated storage path failed safety check.');
        }

        // 5. Upload binary to private Supabase Storage bucket (upsert: false, never overwrites)
        const { error: uploadErr } = await adapter.uploadStorageObject(
          storagePath,
          file.buffer,
          validated.mimeType,
        );
        if (uploadErr) {
          console.error(`[VidyaGuide AI] Resume storage upload failed: ${uploadErr.code ?? 'STORAGE_ERROR'}`);
          throw new HttpError(
            502,
            'STORAGE_UPLOAD_FAILED',
            'Unable to upload your resume file to private storage. Please try again.',
          );
        }

        // 6. Insert DB record with bounded retry on concurrent version_number collision (23505)
        let lastError: DbErrorLike | null = null;
        for (let attempt = 1; attempt <= MAX_VERSION_ALLOC_ATTEMPTS; attempt += 1) {
          const { data: latestNum, error: maxErr } = await adapter.getLatestVersionNumber(resumeId);
          if (maxErr) {
            await cleanupStorageBestEffort(adapter, userId, resumeId, storagePath);
            throw mapDbError(maxErr, 'allocating resume version');
          }

          const nextVersion = (latestNum ?? 0) + 1;
          const { data: inserted, error: insertErr } = await adapter.insertVersion({
            resume_id: resumeId,
            version_number: nextVersion,
            storage_path: storagePath,
            original_filename: validated.sanitizedFilename,
            file_type: validated.mimeType,
            file_size: validated.fileSize,
            file_hash: validated.fileHash,
          });

          if (!insertErr && inserted) {
            return stripStoragePath(inserted);
          }

          lastError = insertErr ?? { code: 'INSERT_FAILED' };

          // Retry only when another concurrent request grabbed the same version_number
          if (lastError.code === '23505' && !isStoragePathConflict(lastError) && attempt < MAX_VERSION_ALLOC_ATTEMPTS) {
            // Re-check duplicate hash in case the colliding request uploaded the same file
            const { data: raceDup } = await adapter.findVersionByHash(resumeId, validated.fileHash);
            if (raceDup) {
              await cleanupStorageBestEffort(adapter, userId, resumeId, storagePath);
              throw new HttpError(
                409,
                'DUPLICATE_FILE_VERSION',
                `This exact file has already been uploaded as version ${raceDup.version_number}.`,
              );
            }
            continue;
          }

          break;
        }

        // Compensated cleanup: remove the uploaded Storage object when DB persistence fails
        const cleaned = await cleanupStorageBestEffort(adapter, userId, resumeId, storagePath);
        if (lastError?.code === '23505') {
          throw new HttpError(
            409,
            'VERSION_ALLOCATION_CONFLICT',
            'Another upload occurred simultaneously. Please retry uploading your resume.',
          );
        }
        const mapped = mapDbError(lastError ?? { code: 'DB_ERROR' }, 'saving resume version');
        if (!cleaned && mapped.status >= 500) {
          return Promise.reject(
            new HttpError(
              mapped.status,
              mapped.code,
              'Unable to save resume version metadata. Temporary storage cleanup may be pending.',
            ),
          );
        }
        throw mapped;
      });
    },

    async deleteResume(
      userId: string,
      accessToken: string,
      resumeId: string,
    ): Promise<DeleteResumeResult> {
      const adapter = options.adapterFactory(accessToken);

      if (!adapter.hasAdminClient()) {
        throw new HttpError(
          503,
          'ADMIN_CLIENT_NOT_CONFIGURED',
          'Resume deletion is temporarily unavailable because server storage administration is not configured.',
        );
      }

      // 1. Independently verify ownership via caller's RLS-scoped client
      const { data: resume, error: ownErr } = await adapter.getOwnedResume(userId, resumeId);
      if (ownErr) throw mapDbError(ownErr, 'verifying resume ownership');
      if (!resume || resume.student_id !== userId) {
        throw new HttpError(404, 'RESUME_NOT_FOUND', 'Resume not found.');
      }

      // 2. Collect ALL associated storage paths (DB records + bucket folder listing)
      const { data: versions, error: verErr } = await adapter.listVersionsForResume(resumeId);
      if (verErr) throw mapDbError(verErr, 'listing resume files for deletion');

      const pathSet = new Set<string>();
      for (const v of versions ?? []) {
        if (!isValidStoragePathForResume(v.storage_path, userId, resumeId)) {
          console.error('[VidyaGuide AI] Aborted delete due to unexpected storage path prefix.');
          throw new HttpError(
            500,
            'INVALID_STORAGE_PATH',
            'Unable to safely delete resume files due to an unexpected file path.',
          );
        }
        pathSet.add(v.storage_path);
      }

      // Paginate through Storage prefix to catch any orphaned files under this resume folder
      const prefix = `${userId}/${resumeId}`;
      let offset = 0;
      for (;;) {
        const { data: objects, error: listErr } = await adapter.listStoragePrefixAdmin(
          prefix,
          offset,
          STORAGE_LIST_PAGE_SIZE,
        );
        if (listErr) {
          console.error(`[VidyaGuide AI] Storage list failed during delete: ${listErr.code ?? 'STORAGE_ERROR'}`);
          throw new HttpError(
            502,
            'STORAGE_DELETE_FAILED',
            'Unable to verify stored resume files before deletion. No records were deleted.',
          );
        }

        const page = objects ?? [];
        for (const obj of page) {
          if (!obj.name || obj.name.includes('/') || obj.name.includes('\\') || obj.name.includes('..')) {
            continue;
          }
          const candidate = `${prefix}/${obj.name}`;
          if (isValidStoragePathForResume(candidate, userId, resumeId)) {
            pathSet.add(candidate);
          }
        }

        if (page.length < STORAGE_LIST_PAGE_SIZE) break;
        offset += STORAGE_LIST_PAGE_SIZE;
      }

      const pathsToRemove = Array.from(pathSet);

      // 3. Delete Storage objects FIRST so DB references are never lost on partial failure
      for (let i = 0; i < pathsToRemove.length; i += STORAGE_REMOVE_BATCH_SIZE) {
        const batch = pathsToRemove.slice(i, i + STORAGE_REMOVE_BATCH_SIZE);
        const { error: removeErr } = await adapter.removeStorageObjectsAdmin(batch);
        if (removeErr) {
          console.error(`[VidyaGuide AI] Storage remove failed during delete: ${removeErr.code ?? 'STORAGE_ERROR'}`);
          throw new HttpError(
            502,
            'STORAGE_DELETE_FAILED',
            'Unable to remove stored resume files. Your resume record was preserved; please retry.',
          );
        }
      }

      // 4. Delete parent resumes row (ON DELETE CASCADE removes versions and analyses)
      // Double-scoped by both id and student_id for defense in depth under service_role.
      const { data: deleted, error: delErr } = await adapter.deleteResumeAdmin(userId, resumeId);
      if (delErr) {
        throw mapDbError(delErr, 'deleting resume record');
      }
      if (!deleted) {
        throw new HttpError(404, 'RESUME_NOT_FOUND', 'Resume not found.');
      }

      return {
        deleted: true,
        id: resumeId,
        deleted_files: pathsToRemove.length,
      };
    },
  };
}

export function createSupabaseResumeService(env: ServerEnvConfig) {
  return createResumeService({
    adapterFactory: (accessToken: string) => {
      const scoped = createScopedSupabaseClient(env, accessToken);
      const admin = getSupabaseAdminClient(env);
      return createSupabaseResumeAdapter(scoped, admin);
    },
  });
}
