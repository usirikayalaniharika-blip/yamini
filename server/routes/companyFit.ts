import { Router, type Request, type Response, type NextFunction } from 'express';
import type { ServerEnvConfig } from '../config/env.ts';
import { createRequireAuth, type AuthenticatedRequest } from '../middleware/auth.ts';
import { createRateLimiter } from '../middleware/rateLimit.ts';
import { HttpError } from '../middleware/errorHandler.ts';
import type { GeminiService } from '../services/geminiService.ts';
import {
  createSupabaseCompanyFitService,
  type CompanyFitService,
} from '../services/companyFitService.ts';
import { isValidUuid } from '../utils/careerSchema.ts';
import {
  companyCatalogQuerySchema,
  generateCompanyFitSchema,
} from '../utils/companyFitSchema.ts';
import { formatZodErrors } from '../utils/validation.ts';

export interface CompanyFitRouterOptions {
  requireAuth?: (req: Request, res: Response, next: NextFunction) => void | Promise<void>;
  service?: CompanyFitService;
}

function parseRunIdParam(req: Request): string {
  const raw = req.params.runId;
  const runId = Array.isArray(raw) ? raw[0] : raw;
  if (!runId || !isValidUuid(runId)) {
    throw new HttpError(400, 'INVALID_RUN_ID', 'Invalid Company Fit run ID.');
  }
  return runId;
}

function extractQueryParams(query: Request['query']) {
  const out: Record<string, string> = {};
  for (const key of [
    'domain',
    'company_id',
    'role_id',
    'skill',
    'experience_level',
    'data_source',
    'search',
  ]) {
    const raw = query[key];
    if (typeof raw === 'string' && raw.trim()) {
      out[key] = raw.trim();
    }
  }
  return out;
}

export function createCompanyFitRouter(
  env: ServerEnvConfig,
  geminiService?: GeminiService,
  options?: CompanyFitRouterOptions,
): Router {
  const router = Router();
  const requireAuth = options?.requireAuth ?? createRequireAuth(env);
  const service = options?.service ?? createSupabaseCompanyFitService(env, geminiService);

  const generateLimiter = createRateLimiter({
    windowMs: 5 * 60_000,
    maxRequests: 5,
    keyPrefix: 'company-fit-generate',
  });

  router.use(requireAuth);
  router.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  router.get('/companies', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = companyCatalogQuerySchema.safeParse(extractQueryParams(req.query));
      if (!parsed.success) {
        next(
          new HttpError(
            400,
            'VALIDATION_ERROR',
            'Invalid company catalog filter parameters.',
            formatZodErrors(parsed.error),
          ),
        );
        return;
      }
      const authReq = req as AuthenticatedRequest;
      const data = await service.listCompanies(authReq.accessToken, parsed.data);
      res.json(data);
    } catch (err) {
      next(err);
    }
  });

  router.get('/roles', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = companyCatalogQuerySchema.safeParse(extractQueryParams(req.query));
      if (!parsed.success) {
        next(
          new HttpError(
            400,
            'VALIDATION_ERROR',
            'Invalid role catalog filter parameters.',
            formatZodErrors(parsed.error),
          ),
        );
        return;
      }
      const authReq = req as AuthenticatedRequest;
      const data = await service.listRoles(authReq.accessToken, parsed.data);
      res.json(data);
    } catch (err) {
      next(err);
    }
  });

  router.get('/context', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const context = await service.getContext(authReq.accessToken, authReq.authUser.id);
      res.json(context);
    } catch (err) {
      next(err);
    }
  });

  router.post(
    '/matches/generate',
    (req, res, next) => generateLimiter.middleware(req, res, next),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const parsed = generateCompanyFitSchema.safeParse(req.body ?? {});
        if (!parsed.success) {
          next(
            new HttpError(
              400,
              'VALIDATION_ERROR',
              'Invalid Company Fit match request.',
              formatZodErrors(parsed.error),
            ),
          );
          return;
        }
        const authReq = req as AuthenticatedRequest;
        const run = await service.generateMatches(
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

  router.get('/matches', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const runs = await service.listRuns(authReq.accessToken, authReq.authUser.id);
      res.json({ runs });
    } catch (err) {
      next(err);
    }
  });

  router.get('/matches/:runId', async (req: Request, res: Response, next: NextFunction) => {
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
