import type { SupabaseClient } from '@supabase/supabase-js';
import type { ServerEnvConfig } from '../config/env.ts';
import type {
  ResumeAnalysisRecord,
  ResumeAnalysisStatus,
  ResumeExtractedData,
  ResumeMimeType,
  ResumeSuggestionItem,
} from '../../shared/types.ts';
import { HttpError } from '../middleware/errorHandler.ts';
import {
  createScopedSupabaseClient,
  getSupabaseAdminClient,
} from './supabaseService.ts';
import { GeminiService, GeminiServiceError } from './geminiService.ts';
import {
  DocumentExtractionError,
  extractResumeText,
  type ExtractedResumeText,
} from './resumeTextExtractor.ts';
import {
  GEMINI_RESUME_ANALYSIS_JSON_SCHEMA,
  InvalidGeminiOutputError,
  RESUME_ANALYSIS_SYSTEM_INSTRUCTION,
  parseAndValidateGeminiAnalysis,
} from '../utils/resumeAnalysisSchema.ts';
import {
  MAX_RESUME_FILE_BYTES,
  RESUMES_BUCKET,
  isValidStoragePathForResume,
} from '../utils/fileValidation.ts';
import type { DbErrorLike, RawResumeRow, RawResumeVersionRow } from './resumeService.ts';

const MAX_ANALYSIS_ALLOC_ATTEMPTS = 4;
const STALE_PROCESSING_WINDOW_MS = 2 * 60 * 1000;
const ANALYSIS_GEMINI_TIMEOUT_MS = 55_000;

export interface RawResumeAnalysisRow {
  id: string;
  resume_version_id: string;
  analysis_number: number;
  career_role: string;
  status: ResumeAnalysisStatus;
  quality_score: number | null;
  alignment_score: number | null;
  extracted_data: ResumeExtractedData;
  suggestions: ResumeSuggestionItem[];
  error_code: string | null;
  created_at: string;
  completed_at: string | null;
}

export interface ResumeAnalysisAdapter {
  hasAdminClient(): boolean;
  getOwnedResume(
    userId: string,
    resumeId: string,
  ): Promise<{ data: RawResumeRow | null; error: DbErrorLike | null }>;
  listVersionsForResume(
    resumeId: string,
  ): Promise<{ data: RawResumeVersionRow[] | null; error: DbErrorLike | null }>;
  downloadStorageObject(
    storagePath: string,
  ): Promise<{ data: Buffer | null; error: DbErrorLike | null }>;

  listAnalysesForVersions(
    versionIds: string[],
  ): Promise<{ data: RawResumeAnalysisRow[] | null; error: DbErrorLike | null }>;
  findActiveAnalysisForVersion(
    versionId: string,
    sinceIso: string,
  ): Promise<{ data: { id: string; status: ResumeAnalysisStatus } | null; error: DbErrorLike | null }>;
  getLatestAnalysisNumber(
    versionId: string,
  ): Promise<{ data: number | null; error: DbErrorLike | null }>;
  insertPendingAnalysis(payload: {
    resume_version_id: string;
    analysis_number: number;
    career_role: string;
  }): Promise<{ data: RawResumeAnalysisRow | null; error: DbErrorLike | null }>;

  updateAnalysisStatusAdmin(
    analysisId: string,
    patch: {
      status: 'processing' | 'completed' | 'failed';
      quality_score: number | null;
      alignment_score: number | null;
      extracted_data?: ResumeExtractedData;
      suggestions?: ResumeSuggestionItem[];
      error_code: string | null;
      completed_at: string | null;
    },
  ): Promise<{ data: RawResumeAnalysisRow | null; error: DbErrorLike | null }>;
}

const ANALYSIS_SELECT =
  'id, resume_version_id, analysis_number, career_role, status, quality_score, alignment_score, extracted_data, suggestions, error_code, created_at, completed_at';

function computeCompletedAtIso(createdAtIso: string): string {
  const createdMs = new Date(createdAtIso).getTime();
  const nowMs = Date.now();
  const safeMs = Number.isFinite(createdMs) ? Math.max(nowMs, createdMs) : nowMs;
  return new Date(safeMs).toISOString();
}

function toRecord(
  row: RawResumeAnalysisRow,
  versionMeta?: { version_number: number; original_filename: string },
): ResumeAnalysisRecord {
  return {
    id: row.id,
    resume_version_id: row.resume_version_id,
    version_number: versionMeta?.version_number ?? null,
    original_filename: versionMeta?.original_filename ?? null,
    analysis_number: row.analysis_number,
    career_role: row.career_role,
    status: row.status,
    quality_score: row.quality_score,
    alignment_score: row.alignment_score,
    extracted_data: row.extracted_data ?? {},
    suggestions: Array.isArray(row.suggestions) ? row.suggestions : [],
    error_code: row.error_code,
    created_at: row.created_at,
    completed_at: row.completed_at,
  };
}

function createSupabaseAnalysisAdapter(
  scoped: SupabaseClient,
  admin: SupabaseClient | null,
): ResumeAnalysisAdapter {
  return {
    hasAdminClient: () => Boolean(admin),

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
        .select(
          'id, resume_id, version_number, storage_path, original_filename, file_type, file_size, file_hash, created_at',
        )
        .eq('resume_id', resumeId)
        .order('version_number', { ascending: false });
      return { data: (data as RawResumeVersionRow[] | null) ?? null, error };
    },

    async downloadStorageObject(storagePath) {
      const { data, error } = await scoped.storage.from(RESUMES_BUCKET).download(storagePath);
      if (error || !data) {
        return {
          data: null,
          error: error ? { code: 'STORAGE_DOWNLOAD_FAILED', message: error.message } : { code: 'EMPTY_OBJECT' },
        };
      }
      const arrayBuf = await data.arrayBuffer();
      return { data: Buffer.from(arrayBuf), error: null };
    },

    async listAnalysesForVersions(versionIds) {
      if (versionIds.length === 0) return { data: [], error: null };
      const { data, error } = await scoped
        .from('resume_analyses')
        .select(ANALYSIS_SELECT)
        .in('resume_version_id', versionIds)
        .order('created_at', { ascending: false })
        .order('analysis_number', { ascending: false });
      return { data: (data as RawResumeAnalysisRow[] | null) ?? null, error };
    },

    async findActiveAnalysisForVersion(versionId, sinceIso) {
      const { data, error } = await scoped
        .from('resume_analyses')
        .select('id, status')
        .eq('resume_version_id', versionId)
        .in('status', ['pending', 'processing'])
        .gte('created_at', sinceIso)
        .limit(1)
        .maybeSingle();
      return {
        data: (data as { id: string; status: ResumeAnalysisStatus } | null) ?? null,
        error,
      };
    },

    async getLatestAnalysisNumber(versionId) {
      const { data, error } = await scoped
        .from('resume_analyses')
        .select('analysis_number')
        .eq('resume_version_id', versionId)
        .order('analysis_number', { ascending: false })
        .limit(1)
        .maybeSingle();
      if (error) return { data: null, error };
      const num = (data as { analysis_number?: number } | null)?.analysis_number ?? 0;
      return { data: num, error: null };
    },

    async insertPendingAnalysis(payload) {
      const { data, error } = await scoped
        .from('resume_analyses')
        .insert(payload)
        .select(ANALYSIS_SELECT)
        .single();
      return { data: (data as RawResumeAnalysisRow | null) ?? null, error };
    },

    async updateAnalysisStatusAdmin(analysisId, patch) {
      if (!admin) {
        return { data: null, error: { code: 'ADMIN_CLIENT_NOT_CONFIGURED' } };
      }
      const { data, error } = await admin
        .from('resume_analyses')
        .update(patch)
        .eq('id', analysisId)
        .select(ANALYSIS_SELECT)
        .single();
      return { data: (data as RawResumeAnalysisRow | null) ?? null, error };
    },
  };
}

function mapAnalysisDbError(error: DbErrorLike, context: string): HttpError {
  const code = error.code ?? 'DB_ERROR';
  if (code === 'PGRST205' || code === '42P01') {
    return new HttpError(
      503,
      'SCHEMA_NOT_READY',
      'Resume analysis tables are missing from the schema cache. Verify migration 002_resume_intelligence.sql.',
    );
  }
  if (code === '42501') {
    return new HttpError(403, 'ACCESS_DENIED', 'Access denied by database security policy.');
  }
  if (code === '23505') {
    return new HttpError(
      409,
      'ANALYSIS_CONFLICT',
      `A conflict occurred while ${context}. Please retry.`,
    );
  }
  console.error(`[VidyaGuide AI] Resume analysis DB error during ${context}: ${code}`);
  return new HttpError(500, 'DATABASE_ERROR', `Unable to ${context}.`);
}

function safeErrorCode(raw: string): string {
  const cleaned = raw.replace(/[^A-Z0-9_]/gi, '_').toUpperCase().slice(0, 80);
  return cleaned || 'ANALYSIS_FAILED';
}

export interface GeminiAnalysisInvoker {
  isConfigured(): boolean;
  analyze(params: {
    careerRole: string;
    resumeText: string;
    sourceType: 'pdf' | 'docx';
  }): Promise<{
    text: string;
    model: string;
    injectionFlagged: boolean;
  }>;
}

export interface ResumeAnalysisServiceOptions {
  adapterFactory: (accessToken: string) => ResumeAnalysisAdapter;
  geminiInvoker: GeminiAnalysisInvoker;
  textExtractor?: (buffer: Buffer, fileType: ResumeMimeType) => Promise<ExtractedResumeText>;
}

/**
 * Dependency-injected Resume Intelligence analysis service.
 * Enforces manual-only trigger, ownership checks, strict schema validation,
 * version-level concurrency protection, immutable history, and safe error recording.
 */
export function createResumeAnalysisService(options: ResumeAnalysisServiceOptions) {
  const extract = options.textExtractor ?? extractResumeText;
  const inFlightVersions = new Set<string>();

  async function recordFailureSafely(
    adapter: ResumeAnalysisAdapter,
    analysisId: string,
    createdAtIso: string,
    errorCode: string,
  ): Promise<void> {
    const { error } = await adapter.updateAnalysisStatusAdmin(analysisId, {
      status: 'failed',
      quality_score: null,
      alignment_score: null,
      error_code: safeErrorCode(errorCode),
      completed_at: computeCompletedAtIso(createdAtIso),
    });
    if (error) {
      console.error(`[VidyaGuide AI] Failed to record analysis failure state: ${error.code ?? 'DB_ERROR'}`);
    }
  }

  return {
    async listAnalysesForResume(
      userId: string,
      accessToken: string,
      resumeId: string,
    ): Promise<ResumeAnalysisRecord[]> {
      const adapter = options.adapterFactory(accessToken);

      const { data: resume, error: ownErr } = await adapter.getOwnedResume(userId, resumeId);
      if (ownErr) throw mapAnalysisDbError(ownErr, 'verifying resume ownership');
      if (!resume || resume.student_id !== userId) {
        throw new HttpError(404, 'RESUME_NOT_FOUND', 'Resume not found.');
      }

      const { data: versions, error: verErr } = await adapter.listVersionsForResume(resumeId);
      if (verErr) throw mapAnalysisDbError(verErr, 'loading resume versions');
      const versionRows = versions ?? [];
      if (versionRows.length === 0) return [];

      const versionMap = new Map(
        versionRows.map((v) => [
          v.id,
          { version_number: v.version_number, original_filename: v.original_filename },
        ]),
      );

      const { data: analyses, error: anErr } = await adapter.listAnalysesForVersions(
        versionRows.map((v) => v.id),
      );
      if (anErr) throw mapAnalysisDbError(anErr, 'loading resume analysis history');

      return (analyses ?? []).map((row) => toRecord(row, versionMap.get(row.resume_version_id)));
    },

    async analyzeResume(
      userId: string,
      accessToken: string,
      resumeId: string,
      input: { career_role: string; version_id?: string },
    ): Promise<ResumeAnalysisRecord> {
      const adapter = options.adapterFactory(accessToken);

      if (!adapter.hasAdminClient()) {
        throw new HttpError(
          503,
          'ADMIN_CLIENT_NOT_CONFIGURED',
          'Resume analysis is temporarily unavailable because server administration is not configured.',
        );
      }

      if (!options.geminiInvoker.isConfigured()) {
        throw new HttpError(
          503,
          'GEMINI_NOT_CONFIGURED',
          'GEMINI_API_KEY is not configured on the server. Add it in Settings > Secrets.',
        );
      }

      // 1. Independently verify resume ownership via RLS-scoped query
      const { data: resume, error: ownErr } = await adapter.getOwnedResume(userId, resumeId);
      if (ownErr) throw mapAnalysisDbError(ownErr, 'verifying resume ownership');
      if (!resume || resume.student_id !== userId) {
        throw new HttpError(404, 'RESUME_NOT_FOUND', 'Resume not found.');
      }

      // 2. Resolve target version belonging strictly to this owned resume
      const { data: versions, error: verErr } = await adapter.listVersionsForResume(resumeId);
      if (verErr) throw mapAnalysisDbError(verErr, 'loading resume versions');
      const versionRows = versions ?? [];
      if (versionRows.length === 0) {
        throw new HttpError(
          400,
          'NO_RESUME_VERSION',
          'Upload a PDF or DOCX version for this resume before running analysis.',
        );
      }

      const targetVersion = input.version_id
        ? versionRows.find((v) => v.id === input.version_id)
        : versionRows[0]; // ordered by version_number DESC

      if (!targetVersion) {
        throw new HttpError(
          404,
          'RESUME_VERSION_NOT_FOUND',
          'Selected resume file version was not found.',
        );
      }

      if (!isValidStoragePathForResume(targetVersion.storage_path, userId, resumeId)) {
        throw new HttpError(
          500,
          'INVALID_STORAGE_PATH',
          'Unable to retrieve this resume version due to an unexpected storage path.',
        );
      }

      // 3. Guard against duplicate concurrent analysis on the exact same version
      if (inFlightVersions.has(targetVersion.id)) {
        throw new HttpError(
          409,
          'ANALYSIS_IN_PROGRESS',
          'An analysis is already running for this resume version. Please wait for it to finish.',
        );
      }

      inFlightVersions.add(targetVersion.id);
      try {
        const staleCutoff = new Date(Date.now() - STALE_PROCESSING_WINDOW_MS).toISOString();
        const { data: activeRow, error: activeErr } = await adapter.findActiveAnalysisForVersion(
          targetVersion.id,
          staleCutoff,
        );
        if (activeErr) throw mapAnalysisDbError(activeErr, 'checking active analysis status');
        if (activeRow) {
          throw new HttpError(
            409,
            'ANALYSIS_IN_PROGRESS',
            'An analysis is already running for this resume version. Please wait a moment and refresh.',
          );
        }

        // 4. Insert a new pending analysis record via RLS-scoped client (bounded 23505 retry)
        let createdRow: RawResumeAnalysisRow | null = null;
        let lastAllocErr: DbErrorLike | null = null;
        for (let attempt = 1; attempt <= MAX_ANALYSIS_ALLOC_ATTEMPTS; attempt += 1) {
          const { data: latestNum, error: numErr } = await adapter.getLatestAnalysisNumber(
            targetVersion.id,
          );
          if (numErr) throw mapAnalysisDbError(numErr, 'allocating analysis number');

          const nextNumber = (latestNum ?? 0) + 1;
          const { data: inserted, error: insertErr } = await adapter.insertPendingAnalysis({
            resume_version_id: targetVersion.id,
            analysis_number: nextNumber,
            career_role: input.career_role,
          });

          if (!insertErr && inserted) {
            createdRow = inserted;
            break;
          }

          lastAllocErr = insertErr ?? { code: 'INSERT_FAILED' };
          if (lastAllocErr.code === '23505' && attempt < MAX_ANALYSIS_ALLOC_ATTEMPTS) {
            continue;
          }
          break;
        }

        if (!createdRow) {
          throw mapAnalysisDbError(lastAllocErr ?? { code: 'DB_ERROR' }, 'creating analysis record');
        }

        // 5. Transition pending -> processing using server-only service_role client
        const { data: processingRow, error: procErr } = await adapter.updateAnalysisStatusAdmin(
          createdRow.id,
          {
            status: 'processing',
            quality_score: null,
            alignment_score: null,
            error_code: null,
            completed_at: null,
          },
        );
        if (procErr || !processingRow) {
          throw mapAnalysisDbError(procErr ?? { code: 'DB_ERROR' }, 'starting analysis processing');
        }

        // 6. Execute download -> text extraction -> Gemini -> strict validation -> save
        try {
          const { data: fileBuffer, error: dlErr } = await adapter.downloadStorageObject(
            targetVersion.storage_path,
          );
          if (dlErr || !fileBuffer) {
            throw new HttpError(
              502,
              'STORAGE_DOWNLOAD_FAILED',
              'Unable to retrieve your stored resume file for analysis. Your file was not modified.',
            );
          }

          if (fileBuffer.length > MAX_RESUME_FILE_BYTES) {
            throw new HttpError(
              413,
              'FILE_TOO_LARGE',
              'Stored resume file exceeds the 10 MB processing limit.',
            );
          }

          const extracted = await extract(fileBuffer, targetVersion.file_type);

          const geminiResult = await options.geminiInvoker.analyze({
            careerRole: input.career_role,
            resumeText: extracted.text,
            sourceType: extracted.sourceType,
          });

          const validated = parseAndValidateGeminiAnalysis(
            geminiResult.text,
            input.career_role,
            {
              model: geminiResult.model,
              injectionFlagged: geminiResult.injectionFlagged,
              sourceType: extracted.sourceType,
              extractedChars: extracted.extractedChars,
              truncated: extracted.truncated,
              pageCount: extracted.pageCount,
            },
          );

          const { data: completedRow, error: completeErr } = await adapter.updateAnalysisStatusAdmin(
            processingRow.id,
            {
              status: 'completed',
              quality_score: validated.qualityScore,
              alignment_score: validated.alignmentScore,
              extracted_data: validated.extractedData,
              suggestions: validated.suggestions,
              error_code: null,
              completed_at: computeCompletedAtIso(processingRow.created_at),
            },
          );

          if (completeErr || !completedRow) {
            await recordFailureSafely(adapter, processingRow.id, processingRow.created_at, 'DB_SAVE_ERROR');
            throw new HttpError(
              500,
              'DATABASE_ERROR',
              'Analysis completed but could not be saved. Your uploaded file and previous analyses remain intact.',
            );
          }

          return toRecord(completedRow, {
            version_number: targetVersion.version_number,
            original_filename: targetVersion.original_filename,
          });
        } catch (err) {
          if (err instanceof HttpError && err.code === 'DATABASE_ERROR') {
            throw err;
          }

          if (err instanceof DocumentExtractionError) {
            await recordFailureSafely(adapter, processingRow.id, processingRow.created_at, err.code);
            throw new HttpError(err.status, err.code, err.message);
          }

          if (err instanceof GeminiServiceError) {
            await recordFailureSafely(adapter, processingRow.id, processingRow.created_at, err.code);
            throw new HttpError(err.httpStatus, err.code, err.message);
          }

          if (err instanceof InvalidGeminiOutputError) {
            await recordFailureSafely(adapter, processingRow.id, processingRow.created_at, err.code);
            throw new HttpError(
              502,
              err.code,
              'The AI service returned an invalid analysis format. No scores were saved; please retry.',
            );
          }

          if (err instanceof HttpError) {
            await recordFailureSafely(adapter, processingRow.id, processingRow.created_at, err.code);
            throw err;
          }

          await recordFailureSafely(adapter, processingRow.id, processingRow.created_at, 'ANALYSIS_FAILED');
          console.error(
            `[VidyaGuide AI] Unexpected resume analysis error: ${err instanceof Error ? err.name : 'UnknownError'}`,
          );
          throw new HttpError(
            500,
            'ANALYSIS_FAILED',
            'Unable to complete resume analysis. Your uploaded file and previous analyses remain intact.',
          );
        }
      } finally {
        inFlightVersions.delete(targetVersion.id);
      }
    },
  };
}

export function createSupabaseResumeAnalysisService(
  env: ServerEnvConfig,
  geminiService?: GeminiService,
) {
  const gemini = geminiService ?? new GeminiService(env);

  return createResumeAnalysisService({
    adapterFactory: (accessToken: string) => {
      const scoped = createScopedSupabaseClient(env, accessToken);
      const admin = getSupabaseAdminClient(env);
      return createSupabaseAnalysisAdapter(scoped, admin);
    },
    geminiInvoker: {
      isConfigured: () => Boolean(env.geminiApiKey),
      async analyze({ careerRole, resumeText, sourceType }) {
        const combinedInput =
          `Target career role: ${careerRole}\n` +
          `Source format: ${sourceType.toUpperCase()}\n\n` +
          `Resume text:\n${resumeText}`;

        const output = await gemini.generateStructured({
          taskInstruction: RESUME_ANALYSIS_SYSTEM_INSTRUCTION,
          userInput: combinedInput,
          inputLabel: 'resume_analysis',
          responseSchema: GEMINI_RESUME_ANALYSIS_JSON_SCHEMA,
          thinkingLevel: 'medium',
          timeoutMs: ANALYSIS_GEMINI_TIMEOUT_MS,
          maxAttempts: 2,
        });

        return {
          text: output.text,
          model: output.model,
          injectionFlagged: output.injectionFlagged,
        };
      },
    },
  });
}
