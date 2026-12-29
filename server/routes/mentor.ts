import { Router, type Request, type Response, type NextFunction } from 'express';
import type { MentorSessionStatus } from '../../shared/types.ts';
import type { ServerEnvConfig } from '../config/env.ts';
import { createRequireAuth, type AuthenticatedRequest } from '../middleware/auth.ts';
import { createRateLimiter } from '../middleware/rateLimit.ts';
import { HttpError } from '../middleware/errorHandler.ts';
import type { GeminiService } from '../services/geminiService.ts';
import {
  createSupabaseMentorService,
  type MentorService,
} from '../services/mentorService.ts';
import {
  createMentorSessionSchema,
  isValidUuid,
  sendMentorMessageSchema,
  updateMentorSessionSchema,
} from '../utils/mentorSchema.ts';
import { formatZodErrors } from '../utils/validation.ts';

export interface MentorRouterOptions {
  requireAuth?: (req: Request, res: Response, next: NextFunction) => void | Promise<void>;
  service?: MentorService;
  messageLimitMax?: number;
}

function parseSessionIdParam(rawParam: string | string[] | undefined): string {
  const value = Array.isArray(rawParam) ? rawParam[0] : rawParam;
  if (!value || !isValidUuid(value)) {
    throw new HttpError(400, 'INVALID_SESSION_ID', 'Invalid mentor session ID.');
  }
  return value;
}

function parseStatusFilter(raw: unknown): MentorSessionStatus | 'all' {
  if (raw === 'archived' || raw === 'all' || raw === 'active') return raw;
  return 'active';
}

export function createMentorRouter(
  env: ServerEnvConfig,
  geminiService?: GeminiService,
  options?: MentorRouterOptions,
): Router {
  const router = Router();
  const requireAuth = options?.requireAuth ?? createRequireAuth(env);
  const service = options?.service ?? createSupabaseMentorService(env, geminiService);

  const sessionWriteLimiter = createRateLimiter({
    windowMs: 60_000,
    maxRequests: 20,
    keyPrefix: 'mentor-session-write',
  });

  const messageSendLimiter = createRateLimiter({
    windowMs: 2 * 60_000,
    maxRequests: options?.messageLimitMax ?? 12,
    keyPrefix: 'mentor-message-send',
  });

  router.use(requireAuth);
  router.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  /**
   * GET /api/mentor/context
   * Returns completed-only student evidence summary, roles, roadmap links, and focus topics.
   */
  router.get('/context', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const result = await service.getContext(authReq.accessToken, authReq.authUser.id);
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  /**
   * GET /api/mentor/sessions?status=active|archived|all
   * Lists the authenticated student's AI Mentor chat sessions.
   */
  router.get('/sessions', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const statusFilter = parseStatusFilter(req.query.status);
      const sessions = await service.listSessions(
        authReq.accessToken,
        authReq.authUser.id,
        statusFilter,
      );
      res.json({ sessions });
    } catch (err) {
      next(err);
    }
  });

  /**
   * POST /api/mentor/sessions
   * Creates a new AI Mentor session anchored to optional completed roadmap/recommendations.
   */
  router.post(
    '/sessions',
    (req, res, next) => sessionWriteLimiter.middleware(req, res, next),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const parsed = createMentorSessionSchema.safeParse(req.body ?? {});
        if (!parsed.success) {
          next(
            new HttpError(
              400,
              'VALIDATION_ERROR',
              'Please provide valid session details.',
              formatZodErrors(parsed.error),
            ),
          );
          return;
        }
        const authReq = req as AuthenticatedRequest;
        const session = await service.createSession(
          authReq.accessToken,
          authReq.authUser.id,
          parsed.data,
        );
        res.status(201).json({ session });
      } catch (err) {
        next(err);
      }
    },
  );

  /**
   * GET /api/mentor/sessions/:sessionId
   * Fetches one owned session, its message history, and fresh completed-only context.
   */
  router.get(
    '/sessions/:sessionId',
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const sessionId = parseSessionIdParam(req.params.sessionId);
        const authReq = req as AuthenticatedRequest;
        const session = await service.getSessionDetail(
          authReq.accessToken,
          authReq.authUser.id,
          sessionId,
        );
        res.json({ session });
      } catch (err) {
        next(err);
      }
    },
  );

  /**
   * PATCH /api/mentor/sessions/:sessionId
   * Renames, retargets focus topic, or archives/restores an owned mentor session.
   */
  router.patch(
    '/sessions/:sessionId',
    (req, res, next) => sessionWriteLimiter.middleware(req, res, next),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const sessionId = parseSessionIdParam(req.params.sessionId);
        const parsed = updateMentorSessionSchema.safeParse(req.body ?? {});
        if (!parsed.success) {
          next(
            new HttpError(
              400,
              'VALIDATION_ERROR',
              'Please provide valid session update fields.',
              formatZodErrors(parsed.error),
            ),
          );
          return;
        }
        const authReq = req as AuthenticatedRequest;
        const session = await service.updateSession(
          authReq.accessToken,
          authReq.authUser.id,
          sessionId,
          parsed.data,
        );
        res.json({ session });
      } catch (err) {
        next(err);
      }
    },
  );

  /**
   * DELETE /api/mentor/sessions/:sessionId
   * Permanently deletes an owned mentor session and cascades to its messages.
   */
  router.delete(
    '/sessions/:sessionId',
    (req, res, next) => sessionWriteLimiter.middleware(req, res, next),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const sessionId = parseSessionIdParam(req.params.sessionId);
        const authReq = req as AuthenticatedRequest;
        await service.deleteSession(
          authReq.accessToken,
          authReq.authUser.id,
          sessionId,
        );
        res.json({ deleted: true, id: sessionId });
      } catch (err) {
        next(err);
      }
    },
  );

  /**
   * POST /api/mentor/sessions/:sessionId/messages
   * Sends a message to the AI Mentor and persists both user & assistant turns.
   */
  router.post(
    '/sessions/:sessionId/messages',
    (req, res, next) => messageSendLimiter.middleware(req, res, next),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const sessionId = parseSessionIdParam(req.params.sessionId);
        const parsed = sendMentorMessageSchema.safeParse(req.body ?? {});
        if (!parsed.success) {
          next(
            new HttpError(
              400,
              'VALIDATION_ERROR',
              'Please enter a message between 1 and 2000 characters.',
              formatZodErrors(parsed.error),
            ),
          );
          return;
        }
        const authReq = req as AuthenticatedRequest;
        const result = await service.sendMessage(
          authReq.accessToken,
          authReq.authUser.id,
          sessionId,
          parsed.data.message,
        );
        res.status(201).json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}
