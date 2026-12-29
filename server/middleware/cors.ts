import type { Request, Response, NextFunction } from 'express';

/**
 * Strict CORS middleware that allows:
 * - Same-origin requests (matching Host / X-Forwarded-Host)
 * - Explicitly configured origins (APP_URL and ALLOWED_ORIGINS)
 * - Never sends Access-Control-Allow-Origin: * on authenticated routes
 */
export function isOriginAllowed(origin: string, allowedOrigins: string[], requestHost?: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(origin);
  } catch {
    return false;
  }
  const normalized = parsed.origin;

  if (requestHost && parsed.host.toLowerCase() === requestHost.toLowerCase()) {
    return true;
  }

  return allowedOrigins.some((allowed) => {
    try {
      return new URL(allowed).origin === normalized;
    } catch {
      return false;
    }
  });
}

export function createCorsMiddleware(allowedOrigins: string[]) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const origin = req.headers.origin;
    const rawHost = (req.headers['x-forwarded-host'] as string | undefined) ?? req.headers.host;
    const requestHost = rawHost ? rawHost.split(',')[0].trim() : undefined;

    if (origin) {
      if (isOriginAllowed(origin, allowedOrigins, requestHost)) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Vary', 'Origin');
        res.setHeader('Access-Control-Allow-Credentials', 'true');
        res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, X-Requested-With');
        res.setHeader('Access-Control-Max-Age', '600');
      } else {
        if (req.method === 'OPTIONS') {
          res.status(403).json({
            error: {
              code: 'CORS_FORBIDDEN',
              message: 'Cross-origin request denied by server policy.',
            },
          });
          return;
        }
      }
    }

    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }

    next();
  };
}
