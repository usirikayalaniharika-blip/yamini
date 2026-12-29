import dotenv from 'dotenv';
import { isRlsTestRouteEnabled } from '../services/rlsIsolationRunner.ts';

dotenv.config();

export interface RlsTestCredentialsConfig {
  emailA: string;
  passwordA: string;
  emailB: string;
  passwordB: string;
  confirmIsolatedTest: boolean;
}

export interface ServerEnvConfig {
  nodeEnv: string;
  port: number;
  appUrl: string | null;
  allowedOrigins: string[];
  geminiApiKey: string | null;
  geminiModel: string;
  geminiTimeoutMs: number;
  supabaseUrl: string | null;
  supabaseAnonKey: string | null;
  supabaseServiceRoleKey: string | null;
  rlsTestRouteEnabled: boolean;
  rlsTestAdminEmail: string | null;
  rlsTestCredentials: RlsTestCredentialsConfig;
}

const DEFAULT_GEMINI_MODEL = 'gemini-helium';
const DEFAULT_GEMINI_TIMEOUT_MS = 20_000;
const ALLOWED_GEMINI_MODELS = new Set([
  'gemini-helium',
  'gemini-4-hydrogen',
  'gemini-3.5-flash-lite',
  'gemini-4-neon',
  'gemini-4-carbon',
  'gemini-4-argon',
]);

function cleanEnvValue(value: string | undefined): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  // Treat obvious template placeholders as unconfigured
  if (
    trimmed.startsWith('MY_') ||
    trimmed.startsWith('YOUR_') ||
    trimmed.includes('YOUR_PROJECT_REF')
  ) {
    return null;
  }
  return trimmed;
}

function isValidHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function getEnvConfig(): ServerEnvConfig {
  const rawNodeEnv = cleanEnvValue(process.env.NODE_ENV);
  const nodeEnv = rawNodeEnv ?? 'development';
  const rawPort = Number.parseInt(process.env.PORT ?? '3000', 10);
  const port = Number.isFinite(rawPort) && rawPort > 0 && rawPort < 65536 ? rawPort : 3000;

  const rawAppUrl = cleanEnvValue(process.env.APP_URL);
  const appUrl = rawAppUrl && isValidHttpUrl(rawAppUrl) ? rawAppUrl.replace(/\/$/, '') : null;

  const extraOrigins = (process.env.ALLOWED_ORIGINS ?? '')
    .split(',')
    .map((o) => o.trim().replace(/\/$/, ''))
    .filter((o) => o.length > 0 && isValidHttpUrl(o));

  const allowedOrigins = Array.from(
    new Set([
      ...(appUrl ? [appUrl] : []),
      ...extraOrigins,
      ...(nodeEnv !== 'production' ? [`http://localhost:${port}`, `http://127.0.0.1:${port}`] : []),
    ]),
  );

  const geminiApiKey = cleanEnvValue(process.env.GEMINI_API_KEY);
  const rawModel = cleanEnvValue(process.env.GEMINI_MODEL);
  let geminiModel = DEFAULT_GEMINI_MODEL;
  if (rawModel) {
    if (ALLOWED_GEMINI_MODELS.has(rawModel)) {
      geminiModel = rawModel;
    } else {
      console.warn(
        `[VidyaGuide AI] Unsupported GEMINI_MODEL configured; falling back to ${DEFAULT_GEMINI_MODEL}.`,
      );
    }
  }

  const rawTimeout = Number.parseInt(process.env.GEMINI_TIMEOUT_MS ?? '', 10);
  const geminiTimeoutMs =
    Number.isFinite(rawTimeout) && rawTimeout >= 2_000 && rawTimeout <= 60_000
      ? rawTimeout
      : DEFAULT_GEMINI_TIMEOUT_MS;

  const rawSupabaseUrl = cleanEnvValue(process.env.SUPABASE_URL);
  const supabaseUrl =
    rawSupabaseUrl && isValidHttpUrl(rawSupabaseUrl) ? rawSupabaseUrl.replace(/\/$/, '') : null;

  const supabaseAnonKey = cleanEnvValue(process.env.SUPABASE_ANON_KEY);
  const supabaseServiceRoleKey = cleanEnvValue(process.env.SUPABASE_SERVICE_ROLE_KEY);
  const rlsTestRouteEnabled = isRlsTestRouteEnabled(rawNodeEnv, process.env.ENABLE_RLS_TEST_ROUTE);
  const rawAdminEmail = cleanEnvValue(process.env.RLS_TEST_ADMIN_EMAIL);
  const rlsTestAdminEmail = rawAdminEmail ? rawAdminEmail.toLowerCase() : null;
  const rlsTestCredentials: RlsTestCredentialsConfig = {
    emailA: process.env.TEST_STUDENT_A_EMAIL?.trim() ?? '',
    passwordA: process.env.TEST_STUDENT_A_PASSWORD ?? '',
    emailB: process.env.TEST_STUDENT_B_EMAIL?.trim() ?? '',
    passwordB: process.env.TEST_STUDENT_B_PASSWORD ?? '',
    confirmIsolatedTest: process.env.CONFIRM_ISOLATED_TEST?.trim() === 'true',
  };

  return {
    nodeEnv,
    port,
    appUrl,
    allowedOrigins,
    geminiApiKey,
    geminiModel,
    geminiTimeoutMs,
    supabaseUrl,
    supabaseAnonKey,
    supabaseServiceRoleKey,
    rlsTestRouteEnabled,
    rlsTestAdminEmail,
    rlsTestCredentials,
  };
}

/**
 * Logs environment readiness using booleans only — never prints secret values.
 */
export function logStartupEnvReport(env: ServerEnvConfig): void {
  const report = [
    `mode=${env.nodeEnv}`,
    `port=${env.port}`,
    `GEMINI_API_KEY=${env.geminiApiKey ? 'configured' : 'missing'}`,
    `GEMINI_MODEL=${env.geminiModel}`,
    `SUPABASE_URL=${env.supabaseUrl ? 'configured' : 'missing'}`,
    `SUPABASE_ANON_KEY=${env.supabaseAnonKey ? 'configured' : 'missing'}`,
    `SUPABASE_SERVICE_ROLE_KEY=${env.supabaseServiceRoleKey ? 'configured' : 'optional-missing'}`,
    `APP_URL=${env.appUrl ? 'configured' : 'missing'}`,
  ].join(' | ');

  console.info(`[VidyaGuide AI] Environment readiness: ${report}`);

  if (!env.supabaseUrl || !env.supabaseAnonKey) {
    console.warn(
      '[VidyaGuide AI] Supabase Auth/DB is not yet configured. Set SUPABASE_URL and SUPABASE_ANON_KEY in Settings > Secrets (or .env) and apply /supabase/migrations/001_initial_schema.sql.',
    );
  }
  if (!env.geminiApiKey) {
    console.warn(
      '[VidyaGuide AI] GEMINI_API_KEY is not configured. Server-side Gemini endpoints will return HTTP 503 until configured.',
    );
  }
}
