import path from 'path';
import fs from 'fs';
import express from 'express';
import helmet from 'helmet';
import { createServer as createViteServer } from 'vite';
import { getEnvConfig, logStartupEnvReport } from './server/config/env.ts';
import { createCorsMiddleware } from './server/middleware/cors.ts';
import { errorHandler, notFoundApiHandler } from './server/middleware/errorHandler.ts';
import { createApiRouter } from './server/routes/api.ts';
import { validateQuestionBank } from './server/data/assessmentQuestionBank.ts';

async function startServer(): Promise<void> {
  const env = getEnvConfig();
  logStartupEnvReport(env);

  const bankValidation = validateQuestionBank();
  if (!bankValidation.valid) {
    throw new Error(
      `Invalid assessment question bank: ${bankValidation.errors.join('; ')}`,
    );
  }

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  // Baseline security headers tuned for iframe preview compatibility
  app.use(
    helmet({
      contentSecurityPolicy: false,
      crossOriginEmbedderPolicy: false,
      crossOriginResourcePolicy: { policy: 'same-origin' },
      frameguard: false,
    }),
  );

  // Strict origin-checked CORS (never wildcard * on authenticated routes)
  app.use('/api', createCorsMiddleware(env.allowedOrigins));

  // Enforce strict payload size cap on JSON bodies
  app.use(express.json({ limit: '100kb' }));

  // Mount API routes
  app.use('/api', createApiRouter(env));
  app.use('/api', notFoundApiHandler);

  // Serve Vite dev middleware in development, static dist/ in production
  if (env.nodeEnv !== 'production') {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR !== 'true',
        watch: process.env.DISABLE_HMR === 'true' ? null : {},
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir, { index: false }));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  app.use(errorHandler);

  app.listen(env.port, '0.0.0.0', () => {
    console.info(`[VidyaGuide AI] Server listening on port ${env.port}`);
  });
}

startServer().catch((err) => {
  console.error(`[VidyaGuide AI] Failed to start server: ${err instanceof Error ? err.name : 'UnknownError'}`);
  process.exit(1);
});
