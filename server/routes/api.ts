import { Router, type Request, type Response, type NextFunction } from 'express';
import type { ServerEnvConfig } from '../config/env.ts';
import type { HealthStatus, PublicRuntimeConfig } from '../../shared/types.ts';
import { createRequireAuth, type AuthenticatedRequest } from '../middleware/auth.ts';
import { createRateLimiter } from '../middleware/rateLimit.ts';
import { HttpError } from '../middleware/errorHandler.ts';
import { createScopedSupabaseClient } from '../services/supabaseService.ts';
import { GeminiService, GeminiServiceError } from '../services/geminiService.ts';
import { RlsRunnerError, runRlsIsolationChecks } from '../services/rlsIsolationRunner.ts';
import { createResumesRouter } from './resumes.ts';
import { createAssessmentsRouter } from './assessments.ts';
import { createCareersRouter } from './careers.ts';
import { createRoadmapsRouter } from './roadmaps.ts';
import { createMentorRouter } from './mentor.ts';
import { createCompanyFitRouter } from './companyFit.ts';
import {
  formatZodErrors,
  geminiTestRequestSchema,
  studentProfileSchema,
} from '../utils/validation.ts';

function isMissingTableError(code: string | undefined): boolean {
  return code === 'PGRST205' || code === '42P01';
}

function handleSupabaseDbError(
  error: { code?: string; message?: string },
  operation: 'fetch' | 'create' | 'update',
  next: NextFunction,
): void {
  const code = error.code ?? 'db_error';

  if (isMissingTableError(code)) {
    console.warn(
      `[VidyaGuide AI] Profile ${operation} paused: public.students table not found in schema cache (${code}). Run /supabase/migrations/001_initial_schema.sql in Supabase SQL Editor.`,
    );
    next(
      new HttpError(
        503,
        'SCHEMA_NOT_READY',
        'The public.students table is missing from your Supabase schema cache. Run supabase/migrations/001_initial_schema.sql in the Supabase SQL Editor (which also reloads the schema cache), then retry.',
      ),
    );
    return;
  }

  if (code === '42501') {
    next(
      new HttpError(
        403,
        'ACCESS_DENIED',
        'Database policy denied access to this student profile. Verify Row Level Security policies in Supabase.',
      ),
    );
    return;
  }

  if (code === '23505') {
    next(new HttpError(409, 'PROFILE_CONFLICT', 'A student profile with this email already exists.'));
    return;
  }

  if (code === '23514') {
    next(new HttpError(400, 'INVALID_PROFILE_DATA', 'One or more profile fields failed database validation.'));
    return;
  }

  console.error(`[VidyaGuide AI] Profile ${operation} failed: ${code}`);
  next(new HttpError(500, 'DATABASE_ERROR', `Unable to ${operation} your student profile.`));
}

export function createApiRouter(env: ServerEnvConfig): Router {
  const router = Router();
  const requireAuth = createRequireAuth(env);
  const geminiService = new GeminiService(env);

  const generalLimiter = createRateLimiter({
    windowMs: 60_000,
    maxRequests: 60,
    keyPrefix: 'api',
  });

  const geminiLimiter = createRateLimiter({
    windowMs: 60_000,
    maxRequests: 6,
    keyPrefix: 'gemini-test',
  });

  const profileWriteLimiter = createRateLimiter({
    windowMs: 60_000,
    maxRequests: 15,
    keyPrefix: 'profile-write',
  });

  const rlsTestLimiter = createRateLimiter({
    windowMs: 5 * 60_000,
    maxRequests: 1,
    keyPrefix: 'rls-isolation',
  });

  router.use((req, res, next) => generalLimiter.middleware(req, res, next));
  router.use('/resumes', createResumesRouter(env, geminiService));
  router.use('/assessments', createAssessmentsRouter(env, geminiService));
  router.use('/careers', createCareersRouter(env, geminiService));
  router.use('/roadmaps', createRoadmapsRouter(env, geminiService));
  router.use('/mentor', createMentorRouter(env, geminiService));
  router.use('/company-fit', createCompanyFitRouter(env, geminiService));

  /**
   * GET /api/health
   * Safe readiness endpoint returning boolean flags only (never secret values).
   */
  router.get('/health', (_req: Request, res: Response) => {
    const status: HealthStatus = {
      status: 'ok',
      timestamp: new Date().toISOString(),
      environment: env.nodeEnv,
      services: {
        geminiApiKeyConfigured: Boolean(env.geminiApiKey),
        geminiModel: env.geminiModel,
        supabaseUrlConfigured: Boolean(env.supabaseUrl),
        supabaseAnonKeyConfigured: Boolean(env.supabaseAnonKey),
        supabaseServiceRoleConfigured: Boolean(env.supabaseServiceRoleKey),
        appUrlConfigured: Boolean(env.appUrl),
      },
    };
    res.setHeader('Cache-Control', 'no-store');
    res.json(status);
  });

  /**
   * GET /api/config/public
   * Exposes ONLY browser-safe Supabase publishable/anon config & status booleans.
   * NEVER returns GEMINI_API_KEY or SUPABASE_SERVICE_ROLE_KEY.
   */
  router.get('/config/public', (_req: Request, res: Response) => {
    const config: PublicRuntimeConfig = {
      supabaseConfigured: Boolean(env.supabaseUrl && env.supabaseAnonKey),
      supabaseUrl: env.supabaseUrl,
      supabaseAnonKey: env.supabaseAnonKey,
      geminiConfigured: Boolean(env.geminiApiKey),
      geminiModel: env.geminiModel,
      appUrl: env.appUrl,
    };
    res.setHeader('Cache-Control', 'no-store');
    res.json(config);
  });

  /**
   * GET /api/student/profile
   * Fetches the authenticated student's own profile under Supabase RLS.
   */
  router.get('/student/profile', requireAuth, async (req: Request, res: Response, next: NextFunction) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const supabase = createScopedSupabaseClient(env, authReq.accessToken);

      const { data, error } = await supabase
        .from('students')
        .select('id, full_name, email, college, branch, academic_year, career_interest, created_at, updated_at')
        .eq('id', authReq.authUser.id)
        .maybeSingle();

      if (error) {
        handleSupabaseDbError(error, 'fetch', next);
        return;
      }

      if (!data) {
        next(new HttpError(404, 'PROFILE_NOT_FOUND', 'Student profile has not been initialized yet.'));
        return;
      }

      res.setHeader('Cache-Control', 'no-store');
      res.json({ profile: data });
    } catch (err) {
      next(err);
    }
  });

  /**
   * POST /api/student/profile
   * Creates the authenticated student's profile row using auth.uid() as primary key.
   */
  router.post(
    '/student/profile',
    requireAuth,
    (req, res, next) => profileWriteLimiter.middleware(req, res, next),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const parsed = studentProfileSchema.safeParse(req.body);
        if (!parsed.success) {
          next(
            new HttpError(
              400,
              'VALIDATION_ERROR',
              'Please correct the highlighted profile fields.',
              formatZodErrors(parsed.error),
            ),
          );
          return;
        }

        const authReq = req as AuthenticatedRequest;
        const email = authReq.authUser.email;
        if (!email) {
          next(new HttpError(400, 'MISSING_EMAIL', 'Authenticated account is missing an email address.'));
          return;
        }

        const supabase = createScopedSupabaseClient(env, authReq.accessToken);
        const { data, error } = await supabase
          .from('students')
          .upsert(
            {
              id: authReq.authUser.id,
              email,
              ...parsed.data,
            },
            { onConflict: 'id' },
          )
          .select('id, full_name, email, college, branch, academic_year, career_interest, created_at, updated_at')
          .single();

        if (error) {
          handleSupabaseDbError(error, 'create', next);
          return;
        }

        res.setHeader('Cache-Control', 'no-store');
        res.status(201).json({ profile: data });
      } catch (err) {
        next(err);
      }
    },
  );

  /**
   * PUT /api/student/profile
   * Updates the authenticated student's own profile (strictly scoped by RLS + auth.uid()).
   */
  router.put(
    '/student/profile',
    requireAuth,
    (req, res, next) => profileWriteLimiter.middleware(req, res, next),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const parsed = studentProfileSchema.safeParse(req.body);
        if (!parsed.success) {
          next(
            new HttpError(
              400,
              'VALIDATION_ERROR',
              'Please correct the highlighted profile fields.',
              formatZodErrors(parsed.error),
            ),
          );
          return;
        }

        const authReq = req as AuthenticatedRequest;
        const supabase = createScopedSupabaseClient(env, authReq.accessToken);

        const { data, error } = await supabase
          .from('students')
          .update(parsed.data)
          .eq('id', authReq.authUser.id)
          .select('id, full_name, email, college, branch, academic_year, career_interest, created_at, updated_at')
          .single();

        if (error) {
          handleSupabaseDbError(error, 'update', next);
          return;
        }

        res.setHeader('Cache-Control', 'no-store');
        res.json({ profile: data });
      } catch (err) {
        next(err);
      }
    },
  );

  /**
   * GET /api/diagnostics/status
   * Protected endpoint verifying live Supabase RLS query and Gemini readiness flags.
   */
  router.get('/diagnostics/status', requireAuth, async (req: Request, res: Response, next: NextFunction) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const supabase = createScopedSupabaseClient(env, authReq.accessToken);
      const started = Date.now();
      const { data, error } = await supabase
        .from('students')
        .select('id, updated_at')
        .eq('id', authReq.authUser.id)
        .maybeSingle();

      res.setHeader('Cache-Control', 'no-store');
      res.json({
        timestamp: new Date().toISOString(),
        supabase: {
          configured: true,
          reachable: !error,
          profileFound: Boolean(data),
          latencyMs: Date.now() - started,
          errorCode: error ? error.code ?? 'DB_ERROR' : null,
        },
        gemini: {
          configured: Boolean(env.geminiApiKey),
          model: env.geminiModel,
        },
      });
    } catch (err) {
      next(err);
    }
  });

  /**
   * POST /api/gemini/test
   * Protected server-side Gemini connectivity verification endpoint.
   * Requires authenticated Supabase session and rate limits requests.
   * Never exposes GEMINI_API_KEY and never fabricates AI output on error.
   */
  router.post(
    '/gemini/test',
    requireAuth,
    (req, res, next) => geminiLimiter.middleware(req, res, next),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const parsed = geminiTestRequestSchema.safeParse(req.body ?? {});
        if (!parsed.success) {
          next(
            new HttpError(
              400,
              'VALIDATION_ERROR',
              'Invalid verification prompt.',
              formatZodErrors(parsed.error),
            ),
          );
          return;
        }

        const result = await geminiService.testConnectivity(parsed.data.prompt);
        res.setHeader('Cache-Control', 'no-store');
        res.json({
          ok: true,
          model: result.model,
          latencyMs: result.latencyMs,
          responseText: result.text,
          attempts: result.attempts,
          timestamp: new Date().toISOString(),
        });
      } catch (err) {
        if (err instanceof GeminiServiceError) {
          next(new HttpError(err.httpStatus, err.code, err.message));
          return;
        }
        next(err);
      }
    },
  );

  /**
   * POST /api/diagnostics/rls-isolation
   * Strictly gated, disabled-by-default server-side RLS isolation runner.
   * - Returns 404 unless NODE_ENV is explicitly "development" or "test"
   *   AND ENABLE_RLS_TEST_ROUTE === "true" (captured in validated startup config).
   * - Requires verified, email-confirmed admin account matching RLS_TEST_ADMIN_EMAIL.
   * - Rejects non-empty request bodies to prevent parameter/URL injection.
   * - Rate limited to 1 run per 5 minutes + single-flight lock + 30s timeout.
   * - Never reads or passes SUPABASE_SERVICE_ROLE_KEY.
   */
  router.post(
    '/diagnostics/rls-isolation',
    (_req: Request, _res: Response, next: NextFunction) => {
      if (!env.rlsTestRouteEnabled) {
        next(new HttpError(404, 'NOT_FOUND', 'API endpoint not found.'));
        return;
      }
      next();
    },
    requireAuth,
    (req: Request, _res: Response, next: NextFunction) => {
      const authReq = req as AuthenticatedRequest;
      const verifiedEmail = authReq.authUser.email?.trim().toLowerCase() ?? '';
      const emailConfirmed = Boolean(authReq.authUser.email_confirmed_at);
      const allowedAdmin = env.rlsTestAdminEmail;

      if (!allowedAdmin || !emailConfirmed || verifiedEmail !== allowedAdmin) {
        next(
          new HttpError(
            403,
            'FORBIDDEN',
            'You are not authorized to run this diagnostic test.',
          ),
        );
        return;
      }

      if (req.body && typeof req.body === 'object' && Object.keys(req.body).length > 0) {
        next(
          new HttpError(
            400,
            'INVALID_REQUEST',
            'This endpoint does not accept request body parameters.',
          ),
        );
        return;
      }

      next();
    },
    (req, res, next) => rlsTestLimiter.middleware(req, res, next),
    async (_req: Request, res: Response, next: NextFunction) => {
      try {
        if (!env.supabaseUrl || !env.supabaseAnonKey) {
          next(
            new HttpError(
              503,
              'SUPABASE_NOT_CONFIGURED',
              'Supabase URL and anon key must be configured.',
            ),
          );
          return;
        }

        const report = await runRlsIsolationChecks({
          supabaseUrl: env.supabaseUrl,
          supabaseAnonKey: env.supabaseAnonKey,
          localApiBaseUrl: `http://127.0.0.1:${env.port}`,
          emailA: env.rlsTestCredentials.emailA,
          passwordA: env.rlsTestCredentials.passwordA,
          emailB: env.rlsTestCredentials.emailB,
          passwordB: env.rlsTestCredentials.passwordB,
          confirmIsolatedTest: env.rlsTestCredentials.confirmIsolatedTest,
          timeoutMs: 30_000,
          enforceCooldown: true,
        });

        res.setHeader('Cache-Control', 'no-store');
        res.json(report);
      } catch (err) {
        if (err instanceof RlsRunnerError) {
          next(new HttpError(err.httpStatus, err.code, err.message));
          return;
        }
        next(err);
      }
    },
  );

  return router;
}
