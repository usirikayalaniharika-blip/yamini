import { Router, type Request, type Response, type NextFunction } from 'express';
import type { ServerEnvConfig } from '../config/env.ts';
import { createRequireAuth, type AuthenticatedRequest } from '../middleware/auth.ts';
import { createRateLimiter } from '../middleware/rateLimit.ts';
import { HttpError } from '../middleware/errorHandler.ts';
import type { GeminiService } from '../services/geminiService.ts';
import {
  createSupabaseRoadmapService,
  type RoadmapService,
} from '../services/roadmapService.ts';
import {
  generateRoadmapSchema,
  isValidUuid,
  updateRoadmapTaskProgressSchema,
} from '../utils/roadmapSchema.ts';
import { formatZodErrors } from '../utils/validation.ts';

export interface RoadmapsRouterOptions {
  requireAuth?: (req: Request, res: Response, next: NextFunction) => void | Promise<void>;
  service?: RoadmapService;
}

function parseUuidParam(rawParam: string | string[] | undefined, code: string, label: string): string {
  const value = Array.isArray(rawParam) ? rawParam[0] : rawParam;
  if (!value || !isValidUuid(value)) {
    throw new HttpError(400, code, `Invalid ${label}.`);
  }
  return value;
}

export function createRoadmapsRouter(
  env: ServerEnvConfig,
  geminiService?: GeminiService,
  options?: RoadmapsRouterOptions,
): Router {
  const router = Router();
  const requireAuth = options?.requireAuth ?? createRequireAuth(env);
  const service = options?.service ?? createSupabaseRoadmapService(env, geminiService);

  const generateLimiter = createRateLimiter({
    windowMs: 5 * 60_000,
    maxRequests: 5,
    keyPrefix: 'roadmaps-generate',
  });

  const progressLimiter = createRateLimiter({
    windowMs: 60_000,
    maxRequests: 30,
    keyPrefix: 'roadmaps-progress',
  });

  router.use(requireAuth);
  router.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  /**
   * GET /api/roadmaps/context
   * Returns active roles, completed-only evidence summary, latest completed
   * career recommendation summary, weekly hour options, and latest roadmap.
   */
  router.get('/context', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const context = await service.getContext(authReq.accessToken, authReq.authUser.id);
      res.json(context);
    } catch (err) {
      next(err);
    }
  });

  /**
   * GET /api/roadmaps
   * Lists the authenticated student's immutable roadmap generation history.
   */
  router.get('/', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const roadmaps = await service.listRoadmaps(authReq.accessToken, authReq.authUser.id);
      res.json({ roadmaps });
    } catch (err) {
      next(err);
    }
  });

  /**
   * POST /api/roadmaps/generate
   * Generates a new personalized learning roadmap grounded strictly in completed
   * evidence and qualitative-only Gemini planning.
   */
  router.post(
    '/generate',
    (req, res, next) => generateLimiter.middleware(req, res, next),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const parsed = generateRoadmapSchema.safeParse(req.body ?? {});
        if (!parsed.success) {
          next(
            new HttpError(
              400,
              'VALIDATION_ERROR',
              'Please select a valid target role and weekly learning hours.',
              formatZodErrors(parsed.error),
            ),
          );
          return;
        }

        const authReq = req as AuthenticatedRequest;
        const roadmap = await service.generateRoadmap(
          authReq.accessToken,
          authReq.authUser.id,
          parsed.data,
        );
        res.status(201).json({ roadmap });
      } catch (err) {
        next(err);
      }
    },
  );

  /**
   * GET /api/roadmaps/:roadmapId
   * Fetches one owned roadmap generation with completed-only milestones, tasks,
   * and task progress records.
   */
  router.get('/:roadmapId', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const roadmapId = parseUuidParam(
        req.params.roadmapId,
        'INVALID_ROADMAP_ID',
        'roadmap ID',
      );
      const authReq = req as AuthenticatedRequest;
      const roadmap = await service.getRoadmapDetail(
        authReq.accessToken,
        authReq.authUser.id,
        roadmapId,
      );
      res.json({ roadmap });
    } catch (err) {
      next(err);
    }
  });

  /**
   * PUT /api/roadmaps/:roadmapId/tasks/:taskId/progress
   * Updates mutable task progress separately from immutable roadmap records.
   */
  router.put(
    '/:roadmapId/tasks/:taskId/progress',
    (req, res, next) => progressLimiter.middleware(req, res, next),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const roadmapId = parseUuidParam(
          req.params.roadmapId,
          'INVALID_ROADMAP_ID',
          'roadmap ID',
        );
        const taskId = parseUuidParam(
          req.params.taskId,
          'INVALID_TASK_ID',
          'task ID',
        );

        const parsed = updateRoadmapTaskProgressSchema.safeParse(req.body ?? {});
        if (!parsed.success) {
          next(
            new HttpError(
              400,
              'VALIDATION_ERROR',
              'Please provide a valid task status and note.',
              formatZodErrors(parsed.error),
            ),
          );
          return;
        }

        const authReq = req as AuthenticatedRequest;
        const result = await service.updateTaskProgress(
          authReq.accessToken,
          authReq.authUser.id,
          roadmapId,
          taskId,
          parsed.data,
        );
        res.json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}
