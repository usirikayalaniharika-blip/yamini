import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { PublicRuntimeConfig } from '../../shared/types.ts';

let cachedConfigPromise: Promise<PublicRuntimeConfig> | null = null;
let cachedSupabaseClient: SupabaseClient | null = null;

/**
 * Fetches browser-safe configuration from /api/config/public.
 * Never returns or stores service-role keys or Gemini API keys.
 */
export async function fetchPublicConfig(force = false): Promise<PublicRuntimeConfig> {
  if (!cachedConfigPromise || force) {
    cachedConfigPromise = fetch('/api/config/public', {
      method: 'GET',
      headers: { Accept: 'application/json' },
      cache: 'no-store',
    })
      .then(async (res) => {
        if (!res.ok) {
          throw new Error('Unable to load server configuration.');
        }
        return (await res.json()) as PublicRuntimeConfig;
      })
      .catch((err) => {
        cachedConfigPromise = null;
        throw err;
      });
  }
  return cachedConfigPromise;
}

/**
 * Lazily initializes the Supabase browser client using the publishable/anon key.
 * Returns null honestly when Supabase environment variables are not configured.
 */
export async function getSupabaseBrowserClient(): Promise<{
  client: SupabaseClient | null;
  config: PublicRuntimeConfig;
}> {
  const config = await fetchPublicConfig();

  if (!config.supabaseConfigured || !config.supabaseUrl || !config.supabaseAnonKey) {
    return { client: null, config };
  }

  if (!cachedSupabaseClient) {
    cachedSupabaseClient = createClient(config.supabaseUrl, config.supabaseAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
        storageKey: 'vidyaguide-supabase-auth',
      },
    });
  }

  return { client: cachedSupabaseClient, config };
}
