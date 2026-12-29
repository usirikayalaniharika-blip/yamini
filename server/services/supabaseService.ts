import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { ServerEnvConfig } from '../config/env.ts';

/**
 * Creates a request-scoped Supabase client authenticated as the calling student.
 * All queries executed through this client enforce Supabase Row Level Security (RLS)
 * using auth.uid().
 */
export function createScopedSupabaseClient(
  env: ServerEnvConfig,
  accessToken: string,
): SupabaseClient {
  if (!env.supabaseUrl || !env.supabaseAnonKey) {
    throw new Error('SUPABASE_NOT_CONFIGURED');
  }

  return createClient(env.supabaseUrl, env.supabaseAnonKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
    global: {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    },
  });
}

/**
 * Creates a public anon client strictly for token verification (auth.getUser).
 * Never stores sessions on the server process.
 */
export function createPublicSupabaseClient(env: ServerEnvConfig): SupabaseClient {
  if (!env.supabaseUrl || !env.supabaseAnonKey) {
    throw new Error('SUPABASE_NOT_CONFIGURED');
  }

  return createClient(env.supabaseUrl, env.supabaseAnonKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
}

/**
 * Server-only admin client using SUPABASE_SERVICE_ROLE_KEY.
 * Returns null if not configured. NEVER expose or import this module in frontend code.
 */
export function getSupabaseAdminClient(env: ServerEnvConfig): SupabaseClient | null {
  if (!env.supabaseUrl || !env.supabaseServiceRoleKey) {
    return null;
  }

  return createClient(env.supabaseUrl, env.supabaseServiceRoleKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
}
