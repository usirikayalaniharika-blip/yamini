import type { Request, Response, NextFunction } from 'express';

interface RateLimitOptions {
  windowMs: number;
  maxRequests: number;
  keyPrefix: string;
}

interface BucketEntry {
  timestamps: number[];
}

/**
 * Lightweight sliding-window rate limiter for sensitive API endpoints.
 * Keys use client IP + optional authenticated user ID (no PII stored).
 */
export function createRateLimiter(options: RateLimitOptions) {
  const buckets = new Map<string, BucketEntry>();
  const { windowMs, maxRequests, keyPrefix } = options;

  // Periodic sweep to keep memory bounded
  const sweepInterval = setInterval(() => {
    const cutoff = Date.now() - windowMs;
    for (const [key, entry] of buckets.entries()) {
      const fresh = entry.timestamps.filter((t) => t > cutoff);
      if (fresh.length === 0) {
        buckets.delete(key);
      } else {
        entry.timestamps = fresh;
      }
    }
  }, Math.max(windowMs, 60_000));
  sweepInterval.unref();

  return {
    check(identifier: string, now = Date.now()): { allowed: boolean; remaining: number; retryAfterSec: number } {
      const key = `${keyPrefix}:${identifier}`;
      const cutoff = now - windowMs;
      const entry = buckets.get(key) ?? { timestamps: [] };
      const fresh = entry.timestamps.filter((t) => t > cutoff);

      if (fresh.length >= maxRequests) {
        const oldest = fresh[0];
        const retryAfterSec = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
        buckets.set(key, { timestamps: fresh });
        return { allowed: false, remaining: 0, retryAfterSec };
      }

      fresh.push(now);
      buckets.set(key, { timestamps: fresh });
      return { allowed: true, remaining: Math.max(0, maxRequests - fresh.length), retryAfterSec: 0 };
    },

    middleware(req: Request, res: Response, next: NextFunction): void {
      const userId = (req as Request & { authUser?: { id: string } }).authUser?.id;
      const ip = req.ip || req.socket.remoteAddress || 'unknown';
      const identifier = userId ? `u:${userId}` : `ip:${ip}`;
      const result = this.check(identifier);

      res.setHeader('X-RateLimit-Limit', String(maxRequests));
      res.setHeader('X-RateLimit-Remaining', String(result.remaining));

      if (!result.allowed) {
        res.setHeader('Retry-After', String(result.retryAfterSec));
        res.status(429).json({
          error: {
            code: 'RATE_LIMITED',
            message: `Too many requests. Please wait ${result.retryAfterSec} seconds and try again.`,
          },
        });
        return;
      }

      next();
    },
  };
}
