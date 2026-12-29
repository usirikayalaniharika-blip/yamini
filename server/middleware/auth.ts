import type { Request, Response, NextFunction } from 'express';
import type { User } from '@supabase/supabase-js';
import type { ServerEnvConfig } from '../config/env.ts';
import { createPublicSupabaseClient } from '../services/supabaseService.ts';
import { HttpError } from './errorHandler.ts';

export interface AuthenticatedRequest extends Request {
  authUser: User;
  accessToken: string;
}

/**
 * Verifies the Bearer JWT with Supabase Auth (auth.getUser).
 * Never trusts client-supplied user IDs or unverified JWT payloads.
 */
export function createRequireAuth(env: ServerEnvConfig) {
  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!env.supabaseUrl || !env.supabaseAnonKey) {
        next(
          new HttpError(
            503,
            'SUPABASE_NOT_CONFIGURED',
            'Supabase authentication is not configured on the server yet. Set SUPABASE_URL and SUPABASE_ANON_KEY in your environment.',
          ),
        );
        return;
      }

      const authHeader = req.headers.authorization;
      if (!authHeader || !authHeader.startsWith('Bearer ')) {
        next(new HttpError(401, 'UNAUTHORIZED', 'Authentication required. Please sign in.'));
        return;
      }

      const token = authHeader.slice('Bearer '.length).trim();
      if (!token || token.length < 20) {
        next(new HttpError(401, 'INVALID_TOKEN', 'Invalid authentication session.'));
        return;
      }

      const supabase = createPublicSupabaseClient(env);
      const { data, error } = await supabase.auth.getUser(token);

      if (error || !data?.user) {
        next(new HttpError(401, 'INVALID_SESSION', 'Your session has expired or is invalid. Please sign in again.'));
        return;
      }

      const authReq = req as AuthenticatedRequest;
      authReq.authUser = data.user;
      authReq.accessToken = token;
      next();
    } catch {
      next(new HttpError(401, 'AUTH_VERIFICATION_FAILED', 'Unable to verify your session.'));
    }
  };
}
