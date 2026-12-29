import { Router, type Request, type Response, type NextFunction } from 'express';
import type { ServerEnvConfig } from '../config/env.ts';
import { createRequireAuth, type AuthenticatedRequest } from '../middleware/auth.ts';
import { createRateLimiter } from '../middleware/rateLimit.ts';
import { HttpError } from '../middleware/errorHandler.ts';
import type { GeminiService } from '../services/geminiService.ts';
import {
  createSupabaseCareerService,
  type CareerRecommendationService,
} from '../services/careerRecommendationService.ts';
import {
  generateCareerRecommendationsSchema,
  isValidUuid,
  updateCareerPreferencesSchema,
} from '../utils/careerSchema.ts';
import { formatZodErrors } from '../utils/validation.ts';

export interface CareersRouterOptions {
  requireAuth?: (req: Request, res: Response, next: NextFunction) => void | Promise<void>;
  service?: CareerRecommendationService;
}

function parseRunIdParam(req: Request): string {
  const raw = req.params.runId;
  const runId = Array.isArray(raw) ? raw[0] : raw;
  if (!runId || !isValidUuid(runId)) {
    throw new HttpError(400, 'INVALID_RUN_ID', 'Invalid recommendation run ID.');
  }
  return runId;
}

export function createCareersRouter(
  env: ServerEnvConfig,
  geminiService?: GeminiService,
  options?: CareersRouterOptions,
): Router {
  const router = Router();
  const requireAuth = options?.requireAuth ?? createRequireAuth(env);
  const service = options?.service ?? createSupabaseCareerService(env, geminiService);

  const preferencesWriteLimiter = createRateLimiter({
    windowMs: 60_000,
    maxRequests: 15,
    keyPrefix: 'careers-preferences-write',
  });

  const generateLimiter = createRateLimiter({
    windowMs: 5 * 60_000,
    maxRequests: 5,
    keyPrefix: 'careers-generate',
  });

  router.use(requireAuth);
  router.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  /**
   * GET /api/careers/roles
   * Lists active career roles from the catalog.
   */
  router.get('/roles', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const roles = await service.listRoles(authReq.accessToken);
      res.json({ roles });
    } catch (err) {
      next(err);
    }
  });

  /**
   * GET /api/careers/profile
   * Returns the authenticated student's career profile, structured preferences,
   * and strictly completed-only evidence snapshot (resume + assessments).
   */
  router.get('/profile', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const data = await service.getProfile(authReq.accessToken, authReq.authUser.id);
      res.json(data);
    } catch (err) {
      next(err);
    }
  });

  /**
   * PUT /api/careers/preferences
   * Validates and saves the authenticated student's career interests, preferred
   * domains, and target role IDs under Supabase RLS.
   */
  router.put(
    '/preferences',
    (req, res, next) => preferencesWriteLimiter.middleware(req, res, next),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const parsed = updateCareerPreferencesSchema.safeParse(req.body);
        if (!parsed.success) {
          next(
            new HttpError(
              400,
              'VALIDATION_ERROR',
              'Please review your career preferences and try again.',
              formatZodErrors(parsed.error),
            ),
          );
          return;
        }

        const authReq = req as AuthenticatedRequest;
        const preferences = await service.updatePreferences(
          authReq.accessToken,
          authReq.authUser.id,
          parsed.data,
        );
        res.json({ preferences });
      } catch (err) {
        next(err);
      }
    },
  );

  /**
   * POST /api/careers/recommendations/generate
   * Generates a new personalized recommendation run using deterministic backend
   * scoring plus qualitative-only Gemini explanations.
   */
  router.post(
    '/recommendations/generate',
    (req, res, next) => generateLimiter.middleware(req, res, next),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const parsed = generateCareerRecommendationsSchema.safeParse(req.body ?? {});
        if (!parsed.success) {
          next(
            new HttpError(
              400,
              'VALIDATION_ERROR',
              'Invalid recommendation generation request.',
              formatZodErrors(parsed.error),
            ),
          );
          return;
        }

        const authReq = req as AuthenticatedRequest;
        const run = await service.generateRecommendations(
          authReq.accessToken,
          authReq.authUser.id,
          parsed.data,
        );
        res.status(201).json({ run });
      } catch (err) {
        next(err);
      }
    },
  );

  /**
   * GET /api/careers/recommendations
   * Lists the authenticated student's recommendation run history (newest first).
   */
  router.get('/recommendations', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const runs = await service.listRuns(authReq.accessToken, authReq.authUser.id);
      res.json({ runs });
    } catch (err) {
      next(err);
    }
  });

  /**
   * GET /api/careers/recommendations/:runId
   * Fetches one owned recommendation run with full role recommendations.
   */
  router.get('/recommendations/:runId', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const runId = parseRunIdParam(req);
      const authReq = req as AuthenticatedRequest;
      const run = await service.getRunDetail(authReq.accessToken, authReq.authUser.id, runId);
      res.json({ run });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
