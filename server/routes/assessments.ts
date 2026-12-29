import { Router, type Request, type Response, type NextFunction } from 'express';
import type { ServerEnvConfig } from '../config/env.ts';
import { createRequireAuth, type AuthenticatedRequest } from '../middleware/auth.ts';
import { createRateLimiter } from '../middleware/rateLimit.ts';
import { HttpError } from '../middleware/errorHandler.ts';
import type { GeminiService } from '../services/geminiService.ts';
import {
  createSupabaseAssessmentService,
  type AssessmentService,
} from '../services/assessmentService.ts';
import {
  createAssessmentSchema,
  isValidUuid,
  submitAssessmentSchema,
} from '../utils/assessmentSchema.ts';
import { formatZodErrors } from '../utils/validation.ts';

export interface AssessmentsRouterOptions {
  requireAuth?: (req: Request, res: Response, next: NextFunction) => void | Promise<void>;
  service?: AssessmentService;
}

function parseAssessmentIdParam(req: Request): string {
  const raw = req.params.id;
  const id = Array.isArray(raw) ? raw[0] : raw;
  if (!id || !isValidUuid(id)) {
    throw new HttpError(400, 'INVALID_ASSESSMENT_ID', 'Invalid assessment ID.');
  }
  return id;
}

export function createAssessmentsRouter(
  env: ServerEnvConfig,
  geminiService?: GeminiService,
  options?: AssessmentsRouterOptions,
): Router {
  const router = Router();
  const requireAuth = options?.requireAuth ?? createRequireAuth(env);
  const service = options?.service ?? createSupabaseAssessmentService(env, geminiService);

  const startLimiter = createRateLimiter({
    windowMs: 60_000,
    maxRequests: 10,
    keyPrefix: 'assessment-start',
  });

  const submitLimiter = createRateLimiter({
    windowMs: 60_000,
    maxRequests: 6,
    keyPrefix: 'assessment-submit',
  });

  const retryLimiter = createRateLimiter({
    windowMs: 60_000,
    maxRequests: 5,
    keyPrefix: 'assessment-retry',
  });

  router.use(requireAuth);
  router.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  /**
   * GET /api/assessments/skills
   * Lists active diagnostic assessment skills and the caller's own attempt summary.
   */
  router.get('/skills', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const skills = await service.listSkills(authReq.accessToken, authReq.authUser.id);
      res.json({ skills });
    } catch (err) {
      next(err);
    }
  });

  /**
   * GET /api/assessments
   * Lists the authenticated student's own assessment attempts (optional ?skill_id= filter).
   */
  router.get('/', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const skillId =
        typeof req.query.skill_id === 'string' && req.query.skill_id.trim()
          ? req.query.skill_id.trim()
          : undefined;
      const assessments = await service.listAssessments(
        authReq.accessToken,
        authReq.authUser.id,
        skillId,
      );
      res.json({ assessments });
    } catch (err) {
      next(err);
    }
  });

  /**
   * POST /api/assessments
   * Starts a new 10-question assessment attempt (7 MCQs + 3 descriptive) in `in_progress`.
   * Never trusts client-supplied student_id, scores, or status.
   */
  router.post(
    '/',
    (req, res, next) => startLimiter.middleware(req, res, next),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const parsed = createAssessmentSchema.safeParse(req.body);
        if (!parsed.success) {
          next(
            new HttpError(
              400,
              'VALIDATION_ERROR',
              'Select a valid skill to start an assessment.',
              formatZodErrors(parsed.error),
            ),
          );
          return;
        }

        const authReq = req as AuthenticatedRequest;
        const assessment = await service.createAssessment(
          authReq.accessToken,
          authReq.authUser.id,
          parsed.data.skill_id,
        );
        res.status(201).json({ assessment });
      } catch (err) {
        next(err);
      }
    },
  );

  /**
   * GET /api/assessments/:id
   * Fetches one owned assessment attempt. Correct answers and reference answers are
   * NEVER returned until status is 'completed'; rubrics are never returned.
   */
  router.get('/:id', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const assessmentId = parseAssessmentIdParam(req);
      const authReq = req as AuthenticatedRequest;
      const assessment = await service.getAssessmentDetail(
        authReq.accessToken,
        authReq.authUser.id,
        assessmentId,
      );
      res.json({ assessment });
    } catch (err) {
      next(err);
    }
  });

  /**
   * POST /api/assessments/:id/submit
   * Submits all 10 answers while status is 'in_progress', transitions to 'evaluating',
   * grades MCQs deterministically + descriptive via Gemini rubric, and persists outcome.
   */
  router.post(
    '/:id/submit',
    (req, res, next) => submitLimiter.middleware(req, res, next),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const assessmentId = parseAssessmentIdParam(req);
        const parsed = submitAssessmentSchema.safeParse(req.body);
        if (!parsed.success) {
          next(
            new HttpError(
              400,
              'VALIDATION_ERROR',
              'Please provide valid answers for all 10 assessment questions.',
              formatZodErrors(parsed.error),
            ),
          );
          return;
        }

        const authReq = req as AuthenticatedRequest;
        const assessment = await service.submitAssessment(
          authReq.accessToken,
          authReq.authUser.id,
          assessmentId,
          parsed.data.answers,
        );
        res.json({ assessment });
      } catch (err) {
        next(err);
      }
    },
  );

  /**
   * POST /api/assessments/:id/retry
   * Retries grading on a 'failed' assessment using the SAME assessment ID, attempt number,
   * and preserved immutable submitted answers.
   */
  router.post(
    '/:id/retry',
    (req, res, next) => retryLimiter.middleware(req, res, next),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const assessmentId = parseAssessmentIdParam(req);
        const authReq = req as AuthenticatedRequest;
        const assessment = await service.retryAssessmentEvaluation(
          authReq.accessToken,
          authReq.authUser.id,
          assessmentId,
        );
        res.json({ assessment });
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}
