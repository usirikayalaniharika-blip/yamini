import { Router, type Request, type Response, type NextFunction } from 'express';
import multer from 'multer';
import type { ServerEnvConfig } from '../config/env.ts';
import { createRequireAuth, type AuthenticatedRequest } from '../middleware/auth.ts';
import { createRateLimiter } from '../middleware/rateLimit.ts';
import { HttpError } from '../middleware/errorHandler.ts';
import { formatZodErrors } from '../utils/validation.ts';
import { createResumeSchema, parseResumeIdParam } from '../utils/resumeValidation.ts';
import { analyzeResumeRequestSchema } from '../utils/resumeAnalysisSchema.ts';
import {
  MAX_RESUME_FILE_BYTES,
  extractAllowedExtension,
} from '../utils/fileValidation.ts';
import { createSupabaseResumeService } from '../services/resumeService.ts';
import { createSupabaseResumeAnalysisService } from '../services/resumeAnalysisService.ts';
import type { GeminiService } from '../services/geminiService.ts';

function buildUploadMiddleware() {
  return multer({
    storage: multer.memoryStorage(),
    limits: {
      fileSize: MAX_RESUME_FILE_BYTES,
      files: 1,
      fields: 2,
      parts: 4,
    },
    fileFilter(_req, file, cb) {
      const ext = extractAllowedExtension(file.originalname);
      if (!ext) {
        cb(
          new HttpError(
            400,
            'INVALID_FILE_TYPE',
            'Only PDF (.pdf) and Word (.docx) resume files are allowed.',
          ),
        );
        return;
      }
      cb(null, true);
    },
  });
}

function requireValidResumeId(req: Request, next: NextFunction): string | null {
  const id = parseResumeIdParam(req.params.id);
  if (!id) {
    next(new HttpError(400, 'INVALID_RESUME_ID', 'Invalid resume identifier.'));
    return null;
  }
  return id;
}

export function createResumesRouter(env: ServerEnvConfig, geminiService?: GeminiService): Router {
  const router = Router();
  const requireAuth = createRequireAuth(env);
  const resumeService = createSupabaseResumeService(env);
  const analysisService = createSupabaseResumeAnalysisService(env, geminiService);
  const upload = buildUploadMiddleware();

  const writeLimiter = createRateLimiter({
    windowMs: 60_000,
    maxRequests: 20,
    keyPrefix: 'resume-write',
  });

  const uploadLimiter = createRateLimiter({
    windowMs: 5 * 60_000,
    maxRequests: 10,
    keyPrefix: 'resume-upload',
  });

  const analyzeLimiter = createRateLimiter({
    windowMs: 5 * 60_000,
    maxRequests: 6,
    keyPrefix: 'resume-analyze',
  });

  /**
   * GET /api/resumes
   * Lists the authenticated student's own resumes with version counts.
   */
  router.get('/', requireAuth, async (req: Request, res: Response, next: NextFunction) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const resumes = await resumeService.listResumes(authReq.authUser.id, authReq.accessToken);
      res.setHeader('Cache-Control', 'no-store');
      res.json({ resumes });
    } catch (err) {
      next(err);
    }
  });

  /**
   * POST /api/resumes
   * Creates a new resume record owned by the authenticated student.
   */
  router.post(
    '/',
    requireAuth,
    (req, res, next) => writeLimiter.middleware(req, res, next),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const parsed = createResumeSchema.safeParse(req.body);
        if (!parsed.success) {
          next(
            new HttpError(
              400,
              'VALIDATION_ERROR',
              'Please provide a valid resume title.',
              formatZodErrors(parsed.error),
            ),
          );
          return;
        }

        const authReq = req as AuthenticatedRequest;
        const resume = await resumeService.createResume(
          authReq.authUser.id,
          authReq.accessToken,
          parsed.data.title,
          parsed.data.set_active,
        );

        res.setHeader('Cache-Control', 'no-store');
        res.status(201).json({ resume });
      } catch (err) {
        next(err);
      }
    },
  );

  /**
   * GET /api/resumes/:id
   * Fetches details and version history for a student's own resume.
   */
  router.get('/:id', requireAuth, async (req: Request, res: Response, next: NextFunction) => {
    try {
      const resumeId = requireValidResumeId(req, next);
      if (!resumeId) return;

      const authReq = req as AuthenticatedRequest;
      const resume = await resumeService.getResumeDetail(
        authReq.authUser.id,
        authReq.accessToken,
        resumeId,
      );

      res.setHeader('Cache-Control', 'no-store');
      res.json({ resume });
    } catch (err) {
      next(err);
    }
  });

  /**
   * DELETE /api/resumes/:id
   * Deletes Storage objects first (verified via server-side service role) and
   * then deletes the student's resume record (cascading versions & analyses).
   */
  router.delete(
    '/:id',
    requireAuth,
    (req, res, next) => writeLimiter.middleware(req, res, next),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const resumeId = requireValidResumeId(req, next);
        if (!resumeId) return;

        const authReq = req as AuthenticatedRequest;
        const result = await resumeService.deleteResume(
          authReq.authUser.id,
          authReq.accessToken,
          resumeId,
        );

        res.setHeader('Cache-Control', 'no-store');
        res.json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  /**
   * POST /api/resumes/:id/set-active
   * Marks the specified resume as the student's active/default resume via
   * public.set_active_resume(UUID).
   */
  router.post(
    '/:id/set-active',
    requireAuth,
    (req, res, next) => writeLimiter.middleware(req, res, next),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const resumeId = requireValidResumeId(req, next);
        if (!resumeId) return;

        const authReq = req as AuthenticatedRequest;
        const resume = await resumeService.setActiveResume(
          authReq.authUser.id,
          authReq.accessToken,
          resumeId,
        );

        res.setHeader('Cache-Control', 'no-store');
        res.json({ resume });
      } catch (err) {
        next(err);
      }
    },
  );

  /**
   * POST /api/resumes/:id/versions
   * Validates and uploads a new PDF/DOCX file version (max 10 MB) to private
   * Storage without overwriting previous versions.
   */
  router.post(
    '/:id/versions',
    requireAuth,
    (req, res, next) => uploadLimiter.middleware(req, res, next),
    (req: Request, res: Response, next: NextFunction) => {
      const resumeId = requireValidResumeId(req, next);
      if (!resumeId) return;
      upload.single('file')(req, res, (err: unknown) => {
        if (err) {
          next(err);
          return;
        }
        next();
      });
    },
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const resumeId = requireValidResumeId(req, next);
        if (!resumeId) return;

        if (!req.file) {
          next(new HttpError(400, 'MISSING_FILE', 'Please attach a PDF or DOCX resume file.'));
          return;
        }

        const authReq = req as AuthenticatedRequest;
        const version = await resumeService.uploadResumeVersion(
          authReq.authUser.id,
          authReq.accessToken,
          resumeId,
          {
            originalname: req.file.originalname,
            mimetype: req.file.mimetype,
            buffer: req.file.buffer,
          },
        );

        res.setHeader('Cache-Control', 'no-store');
        res.status(201).json({ version });
      } catch (err) {
        next(err);
      }
    },
  );

  /**
   * GET /api/resumes/:id/analyses
   * Lists preserved analysis history (completed, failed, processing) across all
   * versions of the authenticated student's own resume.
   */
  router.get('/:id/analyses', requireAuth, async (req: Request, res: Response, next: NextFunction) => {
    try {
      const resumeId = requireValidResumeId(req, next);
      if (!resumeId) return;

      const authReq = req as AuthenticatedRequest;
      const analyses = await analysisService.listAnalysesForResume(
        authReq.authUser.id,
        authReq.accessToken,
        resumeId,
      );

      res.setHeader('Cache-Control', 'no-store');
      res.json({ analyses });
    } catch (err) {
      next(err);
    }
  });

  /**
   * POST /api/resumes/:id/analyze
   * Manually triggers Gemini-powered resume analysis for the selected file
   * version (defaults to the latest uploaded version). Never runs on upload.
   */
  router.post(
    '/:id/analyze',
    requireAuth,
    (req, res, next) => analyzeLimiter.middleware(req, res, next),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const resumeId = requireValidResumeId(req, next);
        if (!resumeId) return;

        const parsed = analyzeResumeRequestSchema.safeParse(req.body ?? {});
        if (!parsed.success) {
          next(
            new HttpError(
              400,
              'VALIDATION_ERROR',
              'Please provide a valid target career role (and optional version ID).',
              formatZodErrors(parsed.error),
            ),
          );
          return;
        }

        const authReq = req as AuthenticatedRequest;
        const analysis = await analysisService.analyzeResume(
          authReq.authUser.id,
          authReq.accessToken,
          resumeId,
          parsed.data,
        );

        res.setHeader('Cache-Control', 'no-store');
        res.status(201).json({ analysis });
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}
