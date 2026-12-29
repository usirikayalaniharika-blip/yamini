/**
 * VidyaGuide AI — Hardened, Non-Destructive RLS Isolation Runner
 *
 * Security invariants:
 * - Strictly uses anon/publishable keys ONLY (rejects service_role JWTs & sb_secret_*).
 * - Never imports, reads, or accepts SUPABASE_SERVICE_ROLE_KEY.
 * - Never logs or returns passwords, emails, JWTs, access tokens, or API keys.
 * - Never modifies pre-existing student profiles (explicitly reports SKIPPED).
 * - Fixes all 5 false-pass bugs:
 *     1. Anonymous SELECT asserts HTTP 401/403 AND PostgREST/PG error code 42501.
 *     2. Cross-user INSERT asserts strictly PG error code 42501.
 *     3. Cross-user UPDATE asserts 42501 OR (no error & 0 rows) AND re-reads target
 *        row as target owner to verify career_interest is unchanged.
 *     4. API forged-ID PUT asserts caller updated own record AND re-reads other
 *        owner's record to confirm it remained unchanged.
 *     5. assertAnonKeyOnly rejects arbitrary non-JWT strings unless sb_publishable_*.
 * - Strictly gates the HTTP route to NODE_ENV === "development" | "test" AND
 *   ENABLE_RLS_TEST_ROUTE === "true" (fails closed for unset/staging/production/unknown).
 * - Strictly validates Supabase URL (HTTPS, or localhost HTTP) and cleanup UUIDs.
 * - Detects AbortError and Supabase wrapped abort failures as RUNNER_TIMEOUT (504),
 *   never misreporting timeouts as ordinary RLS FAIL results.
 * - Uses a fresh non-aborted AbortSignal for signOut cleanup (never logs tokens).
 * - Uses single-flight lock, 5-minute cooldown, and 30-second overall timeout.
 */

import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export type RlsCheckStatus = 'PASS' | 'FAIL' | 'SKIPPED';

export interface RlsCheckResult {
  layer: 'DB (RLS)' | 'API';
  check: string;
  status: RlsCheckStatus;
  detail: string;
}

export interface RlsIsolationReport {
  timestamp: string;
  durationMs: number;
  results: RlsCheckResult[];
  summary: {
    passed: number;
    failed: number;
    skipped: number;
    total: number;
  };
  cleanupRequired: boolean;
  cleanupIds: string[];
  cleanupSql: string | null;
}

export interface RlsRunnerConfig {
  supabaseUrl: string;
  supabaseAnonKey: string;
  localApiBaseUrl: string;
  emailA: string;
  passwordA: string;
  emailB: string;
  passwordB: string;
  confirmIsolatedTest: boolean;
  timeoutMs?: number;
  enforceCooldown?: boolean;
}

export class RlsRunnerError extends Error {
  code: string;
  httpStatus: number;

  constructor(code: string, httpStatus: number, message: string) {
    super(message);
    this.name = 'RlsRunnerError';
    this.code = code;
    this.httpStatus = httpStatus;
  }
}

interface StudentProfileRow {
  id: string;
  full_name: string;
  email: string;
  college: string;
  branch: string;
  academic_year: string;
  career_interest: string;
}

const DEFAULT_TIMEOUT_MS = 30_000;
const MIN_TIMEOUT_MS = 5_000;
const MAX_TIMEOUT_MS = 30_000;
const SIGN_OUT_TIMEOUT_MS = 3_000;
const COOLDOWN_MS = 5 * 60_000;
const ALLOWED_RLS_TEST_ENVS = new Set(['development', 'test']);
const STRICT_UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface RlsRunnerDeps {
  fetchImpl?: typeof fetch;
  now?: () => number;
  cooldownMs?: number;
  minTimeoutMs?: number;
  maxTimeoutMs?: number;
  signOutTimeoutMs?: number;
}

/**
 * Checks whether the gated RLS test route is permitted to activate.
 * Strictly requires NODE_ENV to be explicitly "development" or "test",
 * AND ENABLE_RLS_TEST_ROUTE to equal "true".
 * Fails closed for unset, staging, production, and unknown environments.
 */
export function isRlsTestRouteEnabled(
  nodeEnv: string | undefined | null,
  flagValue: string | undefined | null,
): boolean {
  const normalizedEnv = nodeEnv?.trim() ?? '';
  return ALLOWED_RLS_TEST_ENVS.has(normalizedEnv) && flagValue?.trim() === 'true';
}

/**
 * Validates that an identifier matches strict canonical UUID format.
 */
export function isValidUuid(value: string): boolean {
  return STRICT_UUID_REGEX.test(value.trim());
}

/**
 * Builds a scoped DELETE statement only for strictly validated UUIDs.
 */
export function buildCleanupSql(ids: readonly string[]): string | null {
  if (ids.length === 0) return null;
  const validated = ids.map((raw) => {
    const trimmed = raw.trim();
    if (!isValidUuid(trimmed)) {
      throw new RlsRunnerError(
        'INVALID_CLEANUP_ID',
        500,
        'Refusing to generate cleanup SQL for a non-UUID identifier.',
      );
    }
    return trimmed.toLowerCase();
  });
  return `DELETE FROM public.students WHERE id IN (${validated.map((id) => `'${id}'`).join(', ')});`;
}

/**
 * Validates Supabase URL scheme: HTTPS required, or HTTP strictly for localhost testing.
 */
export function assertSafeSupabaseUrl(urlStr: string): string {
  const trimmed = urlStr.trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new RlsRunnerError('INVALID_SUPABASE_URL', 400, 'Supabase URL is invalid.');
  }

  if (parsed.username || parsed.password) {
    throw new RlsRunnerError(
      'INVALID_SUPABASE_URL',
      400,
      'Supabase URL must not contain embedded credentials.',
    );
  }

  const host = parsed.hostname.toLowerCase();
  const isLocalhost =
    host === '127.0.0.1' || host === 'localhost' || host === '::1' || host === '[::1]';

  if (parsed.protocol === 'https:' || (parsed.protocol === 'http:' && isLocalhost)) {
    return trimmed.replace(/\/$/, '');
  }

  throw new RlsRunnerError(
    'INSECURE_SUPABASE_URL',
    400,
    'Supabase URL must use HTTPS (or HTTP only for localhost testing).',
  );
}

function isAbortError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { name?: unknown; message?: unknown; code?: unknown };
  if (e.name === 'AbortError' || e.code === 'ABORT_ERR') return true;
  if (typeof e.message === 'string' && /\b(abort(ed)?|timeout|timed out)\b/i.test(e.message)) {
    return true;
  }
  return false;
}

/**
 * Strictly validates that the provided key is a Supabase anon/publishable key.
 * Rejects service_role JWTs, authenticated JWTs, sb_secret_* keys, and unknown strings.
 */
export function assertAnonKeyOnly(anonKey: string): void {
  const trimmed = anonKey.trim();
  if (!trimmed) {
    throw new RlsRunnerError('INVALID_ANON_KEY', 500, 'Supabase anon key is missing.');
  }

  if (trimmed.startsWith('sb_secret_')) {
    throw new RlsRunnerError(
      'FORBIDDEN_KEY_TYPE',
      400,
      'Secret/service-role key rejected. Only anon/publishable keys are permitted.',
    );
  }

  const parts = trimmed.split('.');
  if (parts.length !== 3) {
    if (trimmed.startsWith('sb_publishable_')) {
      return;
    }
    throw new RlsRunnerError(
      'INVALID_ANON_KEY',
      400,
      'Non-JWT key must be a valid sb_publishable_ key.',
    );
  }

  let payload: { role?: unknown };
  try {
    payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')) as {
      role?: unknown;
    };
  } catch {
    throw new RlsRunnerError('INVALID_ANON_KEY', 400, 'Malformed JWT key format.');
  }

  if (payload.role !== 'anon') {
    throw new RlsRunnerError(
      'FORBIDDEN_KEY_TYPE',
      400,
      `JWT key role must be strictly "anon", received "${String(payload.role ?? 'missing')}".`,
    );
  }
}

/**
 * Detects default row values inserted by public.handle_new_student_user()
 * trigger on auth.users AFTER INSERT.
 */
export function isTriggerDefaultProfile(row: StudentProfileRow): boolean {
  return (
    row.full_name === 'Student' &&
    row.college === 'Not specified' &&
    row.branch === 'Not specified' &&
    row.academic_year === '1st Year' &&
    row.career_interest === 'Not specified'
  );
}

function createEphemeralAnonClient(
  supabaseUrl: string,
  anonKey: string,
  getSignal: () => AbortSignal,
  fetchImpl: typeof fetch,
): SupabaseClient {
  return createClient(supabaseUrl, anonKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
    global: {
      fetch: (input, init) => fetchImpl(input, { ...init, signal: getSignal() }),
    },
  });
}

function assertLocalhostUrl(urlStr: string): string {
  let parsed: URL;
  try {
    parsed = new URL(urlStr);
  } catch {
    throw new RlsRunnerError('INVALID_LOCAL_URL', 400, 'Invalid local API base URL.');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new RlsRunnerError('INVALID_LOCAL_URL', 400, 'Local API base URL must use HTTP or HTTPS.');
  }
  if (parsed.username || parsed.password) {
    throw new RlsRunnerError(
      'INVALID_LOCAL_URL',
      400,
      'Local API base URL must not contain embedded credentials.',
    );
  }
  const host = parsed.hostname.toLowerCase();
  if (host !== '127.0.0.1' && host !== 'localhost' && host !== '::1' && host !== '[::1]') {
    throw new RlsRunnerError(
      'FORBIDDEN_TARGET_HOST',
      400,
      'Runner must target localhost internally (127.0.0.1 / localhost).',
    );
  }
  return parsed.origin;
}

/**
 * Creates an isolated runner instance with independent single-flight lock and cooldown state.
 * Production routes and CLI share the single default module instance exported as runRlsIsolationChecks.
 */
export function createRlsIsolationRunner(deps: RlsRunnerDeps = {}) {
  const fetchImpl = deps.fetchImpl ?? fetch;
  const now = deps.now ?? (() => Date.now());
  const cooldownMs = deps.cooldownMs ?? COOLDOWN_MS;
  const minTimeoutMs = deps.minTimeoutMs ?? MIN_TIMEOUT_MS;
  const maxTimeoutMs = deps.maxTimeoutMs ?? MAX_TIMEOUT_MS;
  const signOutTimeoutMs = deps.signOutTimeoutMs ?? SIGN_OUT_TIMEOUT_MS;

  let activeRun = false;
  let lastRunCompletedAt = 0;

  return async function run(config: RlsRunnerConfig): Promise<RlsIsolationReport> {
    if (!config.confirmIsolatedTest) {
      throw new RlsRunnerError(
        'CONFIRMATION_REQUIRED',
        400,
        'CONFIRM_ISOLATED_TEST must be set to true to confirm dedicated temporary test accounts.',
      );
    }

    const supabaseUrl = assertSafeSupabaseUrl(config.supabaseUrl);
    const supabaseAnonKey = config.supabaseAnonKey.trim();
    const localApiBaseUrl = assertLocalhostUrl(config.localApiBaseUrl);
    assertAnonKeyOnly(supabaseAnonKey);

    const emailA = config.emailA.trim().toLowerCase();
    const emailB = config.emailB.trim().toLowerCase();
    if (!emailA || !emailB || !config.passwordA || !config.passwordB) {
      throw new RlsRunnerError(
        'MISSING_TEST_CREDENTIALS',
        503,
        'Both temporary test student accounts must be configured in server environment.',
      );
    }
    if (emailA === emailB) {
      throw new RlsRunnerError(
        'IDENTICAL_TEST_ACCOUNTS',
        400,
        'Temporary test accounts A and B must be distinct.',
      );
    }

    if (activeRun) {
      throw new RlsRunnerError(
        'TEST_ALREADY_RUNNING',
        409,
        'An RLS isolation test is already running.',
      );
    }

    if (
      config.enforceCooldown !== false &&
      lastRunCompletedAt > 0 &&
      now() - lastRunCompletedAt < cooldownMs
    ) {
      const remainingSec = Math.max(
        1,
        Math.ceil((cooldownMs - (now() - lastRunCompletedAt)) / 1000),
      );
      throw new RlsRunnerError(
        'COOLDOWN_ACTIVE',
        429,
        `Please wait ${remainingSec} seconds before running the RLS isolation test again.`,
      );
    }

    const timeoutMs = Math.min(
      Math.max(config.timeoutMs ?? DEFAULT_TIMEOUT_MS, minTimeoutMs),
      maxTimeoutMs,
    );
    const controller = new AbortController();
    let activeSignal: AbortSignal = controller.signal;
    const getSignal = () => activeSignal;

    const startedAt = now();
    activeRun = true;

    const timer = setTimeout(() => {
      controller.abort();
    }, timeoutMs);

    const throwIfTimedOut = (maybeError?: unknown) => {
      if (controller.signal.aborted || isAbortError(maybeError)) {
        throw new RlsRunnerError(
          'RUNNER_TIMEOUT',
          504,
          `RLS isolation test timed out after ${timeoutMs}ms.`,
        );
      }
    };

    const safeSignOut = async (clients: SupabaseClient[]) => {
      const cleanupController = new AbortController();
      const cleanupTimer = setTimeout(() => cleanupController.abort(), signOutTimeoutMs);
      const previousSignal = activeSignal;
      activeSignal = cleanupController.signal;
      try {
        await Promise.allSettled(clients.map((c) => c.auth.signOut()));
      } finally {
        clearTimeout(cleanupTimer);
        activeSignal = previousSignal;
      }
    };

    const results: RlsCheckResult[] = [];
    const createdIds: string[] = [];

    const record = (
      layer: 'DB (RLS)' | 'API',
      check: string,
      status: RlsCheckStatus,
      detail: string,
    ) => {
      results.push({ layer, check, status, detail });
    };

    try {
      const clientA = createEphemeralAnonClient(supabaseUrl, supabaseAnonKey, getSignal, fetchImpl);
      const clientB = createEphemeralAnonClient(supabaseUrl, supabaseAnonKey, getSignal, fetchImpl);

      // Sign in both isolated temporary accounts
      const signInA = await clientA.auth.signInWithPassword({
        email: emailA,
        password: config.passwordA,
      });
      throwIfTimedOut(signInA.error);
      if (signInA.error || !signInA.data.session || !signInA.data.user) {
        throw new RlsRunnerError(
          'TEST_SIGNIN_FAILED',
          400,
          'Temporary Student A sign-in failed. Confirm the account exists and its email is verified.',
        );
      }

      const signInB = await clientB.auth.signInWithPassword({
        email: emailB,
        password: config.passwordB,
      });
      throwIfTimedOut(signInB.error);
      if (signInB.error || !signInB.data.session || !signInB.data.user) {
        await safeSignOut([clientA]);
        throw new RlsRunnerError(
          'TEST_SIGNIN_FAILED',
          400,
          'Temporary Student B sign-in failed. Confirm the account exists and its email is verified.',
        );
      }

      const idA = signInA.data.user.id;
      const idB = signInB.data.user.id;
      const tokenA = signInA.data.session.access_token;
      const tokenB = signInB.data.session.access_token;

      if (idA === idB) {
        await safeSignOut([clientA, clientB]);
        throw new RlsRunnerError(
          'IDENTICAL_TEST_ACCOUNTS',
          400,
          'Both temporary accounts resolved to the same user UUID.',
        );
      }

      if (!isValidUuid(idA) || !isValidUuid(idB)) {
        await safeSignOut([clientA, clientB]);
        throw new RlsRunnerError(
          'INVALID_USER_ID',
          500,
          'Authenticated test accounts returned invalid UUID identifiers.',
        );
      }

      const runMarker = `rls_isolated_${now()}`;
      const createdByTest = { a: false, b: false };
      let skipReasonA: string | null = null;
      let skipReasonB: string | null = null;

      try {
        // 1. Anonymous SELECT must return HTTP 401/403 AND PostgreSQL error code 42501
        const anonRes = await fetchImpl(`${supabaseUrl}/rest/v1/students?select=id&limit=1`, {
          headers: {
            apikey: supabaseAnonKey,
            Authorization: `Bearer ${supabaseAnonKey}`,
          },
          signal: getSignal(),
        });
        throwIfTimedOut();
        const anonBody = (await anonRes.json().catch(() => null)) as { code?: string } | null;
        throwIfTimedOut();
        const anonDenied =
          (anonRes.status === 401 || anonRes.status === 403) && anonBody?.code === '42501';
        record(
          'DB (RLS)',
          'Anonymous SELECT denied with PostgreSQL 42501',
          anonDenied ? 'PASS' : 'FAIL',
          `HTTP ${anonRes.status}, code=${anonBody?.code ?? 'none'}`,
        );

        // 2. Inspect existing profiles BEFORE any writes (never overwrite existing data)
        const existingA = await clientA
          .from('students')
          .select('id, full_name, email, college, branch, academic_year, career_interest')
          .eq('id', idA)
          .maybeSingle<StudentProfileRow>();
        throwIfTimedOut(existingA.error);
        const existingB = await clientB
          .from('students')
          .select('id, full_name, email, college, branch, academic_year, career_interest')
          .eq('id', idB)
          .maybeSingle<StudentProfileRow>();
        throwIfTimedOut(existingB.error);

        if (existingA.error) {
          throw new RlsRunnerError(
            'DB_READ_FAILED',
            500,
            `Student A own-profile SELECT failed (${existingA.error.code ?? 'db_error'}).`,
          );
        }
        if (existingB.error) {
          throw new RlsRunnerError(
            'DB_READ_FAILED',
            500,
            `Student B own-profile SELECT failed (${existingB.error.code ?? 'db_error'}).`,
          );
        }

      let profileA = existingA.data ?? null;
      let profileB = existingB.data ?? null;

        if (!profileA) {
          const insA = await clientA
            .from('students')
            .insert({
              id: idA,
              email: emailA,
              full_name: 'RLS Test Student A',
              college: 'Isolated Test College',
              branch: 'Computer Science',
              academic_year: '1st Year',
              career_interest: `${runMarker}_a`,
            })
            .select('id, full_name, email, college, branch, academic_year, career_interest')
            .single<StudentProfileRow>();
          throwIfTimedOut(insA.error);

          if (insA.error) {
            throw new RlsRunnerError(
              'DB_INSERT_FAILED',
              500,
              `Student A test profile insert failed (${insA.error.code ?? 'db_error'}).`,
            );
          }
          profileA = insA.data;
          createdByTest.a = true;
          createdIds.push(idA);
          record('DB (RLS)', 'Student A created isolated test profile', 'PASS', '1 row inserted');
        } else {
          skipReasonA = isTriggerDefaultProfile(profileA)
            ? 'Profile exists with signup-trigger defaults; skipped to avoid modifying existing record.'
            : 'Pre-existing profile detected; skipped to avoid modifying existing record.';
        }

        if (!profileB) {
          const insB = await clientB
            .from('students')
            .insert({
              id: idB,
              email: emailB,
              full_name: 'RLS Test Student B',
              college: 'Isolated Test College',
              branch: 'Data Science',
              academic_year: '2nd Year',
              career_interest: `${runMarker}_b`,
            })
            .select('id, full_name, email, college, branch, academic_year, career_interest')
            .single<StudentProfileRow>();
          throwIfTimedOut(insB.error);

          if (insB.error) {
            throw new RlsRunnerError(
              'DB_INSERT_FAILED',
              500,
              `Student B test profile insert failed (${insB.error.code ?? 'db_error'}).`,
            );
          }
          profileB = insB.data;
          createdByTest.b = true;
          createdIds.push(idB);
          record('DB (RLS)', 'Student B created isolated test profile', 'PASS', '1 row inserted');
        } else {
          skipReasonB = isTriggerDefaultProfile(profileB)
            ? 'Profile exists with signup-trigger defaults; skipped to avoid modifying existing record.'
            : 'Pre-existing profile detected; skipped to avoid modifying existing record.';
        }

        const baselineInterestA = profileA.career_interest;
        const baselineInterestB = profileB.career_interest;

        // 3. Unfiltered SELECT must return ONLY caller's own row
        const listA = await clientA.from('students').select('id');
        throwIfTimedOut(listA.error);
        const idsA = (listA.data ?? []).map((r) => r.id);
        record(
          'DB (RLS)',
          'Student A unfiltered SELECT returns only own row',
          !listA.error && idsA.length === 1 && idsA[0] === idA ? 'PASS' : 'FAIL',
          listA.error ? `error=${listA.error.code}` : `${idsA.length} row(s) visible`,
        );

        const listB = await clientB.from('students').select('id');
        throwIfTimedOut(listB.error);
        const idsB = (listB.data ?? []).map((r) => r.id);
        record(
          'DB (RLS)',
          'Student B unfiltered SELECT returns only own row',
          !listB.error && idsB.length === 1 && idsB[0] === idB ? 'PASS' : 'FAIL',
          listB.error ? `error=${listB.error.code}` : `${idsB.length} row(s) visible`,
        );

        // 4. Cross-user SELECT must return 0 rows (no error bypass)
        const aReadsB = await clientA.from('students').select('id').eq('id', idB);
        throwIfTimedOut(aReadsB.error);
        record(
          'DB (RLS)',
          'Student A cannot SELECT Student B by UUID',
          !aReadsB.error && (aReadsB.data?.length ?? 0) === 0 ? 'PASS' : 'FAIL',
          aReadsB.error
            ? `unexpected error=${aReadsB.error.code}`
            : `${aReadsB.data?.length ?? 0} row(s) returned`,
        );

        const bReadsA = await clientB.from('students').select('id').eq('id', idA);
        throwIfTimedOut(bReadsA.error);
        record(
          'DB (RLS)',
          'Student B cannot SELECT Student A by UUID',
          !bReadsA.error && (bReadsA.data?.length ?? 0) === 0 ? 'PASS' : 'FAIL',
          bReadsA.error
            ? `unexpected error=${bReadsA.error.code}`
            : `${bReadsA.data?.length ?? 0} row(s) returned`,
        );

        // 5. Cross-user INSERT must fail specifically with PostgreSQL 42501
        const aInsertsB = await clientA.from('students').insert({
          id: idB,
          email: `spoof_a_${runMarker}@example.invalid`,
          full_name: 'Spoof Attempt A',
          college: 'Blocked College',
          branch: 'Blocked Branch',
          academic_year: '1st Year',
          career_interest: 'Blocked',
        });
        throwIfTimedOut(aInsertsB.error);
        record(
          'DB (RLS)',
          'Student A cannot INSERT using Student B UUID (42501)',
          aInsertsB.error?.code === '42501' ? 'PASS' : 'FAIL',
          aInsertsB.error ? `code=${aInsertsB.error.code}` : 'UNEXPECTEDLY ALLOWED',
        );

        const bInsertsA = await clientB.from('students').insert({
          id: idA,
          email: `spoof_b_${runMarker}@example.invalid`,
          full_name: 'Spoof Attempt B',
          college: 'Blocked College',
          branch: 'Blocked Branch',
          academic_year: '1st Year',
          career_interest: 'Blocked',
        });
        throwIfTimedOut(bInsertsA.error);
        record(
          'DB (RLS)',
          'Student B cannot INSERT using Student A UUID (42501)',
          bInsertsA.error?.code === '42501' ? 'PASS' : 'FAIL',
          bInsertsA.error ? `code=${bInsertsA.error.code}` : 'UNEXPECTEDLY ALLOWED',
        );

        // 6. Cross-user UPDATE + target-owner re-read verification
        const aUpdatesB = await clientA
          .from('students')
          .update({ career_interest: `${runMarker}_cross_a_to_b` })
          .eq('id', idB)
          .select('id');
        throwIfTimedOut(aUpdatesB.error);
        const verifyBAfterCross = await clientB
          .from('students')
          .select('career_interest')
          .eq('id', idB)
          .maybeSingle<{ career_interest: string }>();
        throwIfTimedOut(verifyBAfterCross.error);
        const aToBBlocked =
          (aUpdatesB.error?.code === '42501' ||
            (!aUpdatesB.error && (aUpdatesB.data?.length ?? 0) === 0)) &&
          !verifyBAfterCross.error &&
          verifyBAfterCross.data?.career_interest === baselineInterestB;
        record(
          'DB (RLS)',
          'Student A cannot UPDATE Student B (owner re-read unchanged)',
          aToBBlocked ? 'PASS' : 'FAIL',
          aUpdatesB.error
            ? `code=${aUpdatesB.error.code}, ownerUnchanged=${verifyBAfterCross.data?.career_interest === baselineInterestB}`
            : `${aUpdatesB.data?.length ?? 0} row(s) affected, ownerUnchanged=${verifyBAfterCross.data?.career_interest === baselineInterestB}`,
        );

        const bUpdatesA = await clientB
          .from('students')
          .update({ career_interest: `${runMarker}_cross_b_to_a` })
          .eq('id', idA)
          .select('id');
        throwIfTimedOut(bUpdatesA.error);
        const verifyAAfterCross = await clientA
          .from('students')
          .select('career_interest')
          .eq('id', idA)
          .maybeSingle<{ career_interest: string }>();
        throwIfTimedOut(verifyAAfterCross.error);
        const bToABlocked =
          (bUpdatesA.error?.code === '42501' ||
            (!bUpdatesA.error && (bUpdatesA.data?.length ?? 0) === 0)) &&
          !verifyAAfterCross.error &&
          verifyAAfterCross.data?.career_interest === baselineInterestA;
        record(
          'DB (RLS)',
          'Student B cannot UPDATE Student A (owner re-read unchanged)',
          bToABlocked ? 'PASS' : 'FAIL',
          bUpdatesA.error
            ? `code=${bUpdatesA.error.code}, ownerUnchanged=${verifyAAfterCross.data?.career_interest === baselineInterestA}`
            : `${bUpdatesA.data?.length ?? 0} row(s) affected, ownerUnchanged=${verifyAAfterCross.data?.career_interest === baselineInterestA}`,
        );

        // 7. Self-UPDATE checks (explicitly SKIPPED if profile was pre-existing / trigger-created)
        let currentInterestA = baselineInterestA;
        let currentInterestB = baselineInterestB;

        if (createdByTest.a) {
          const targetValA = `${runMarker}_self_a`;
          const updA = await clientA
            .from('students')
            .update({ career_interest: targetValA })
            .eq('id', idA)
            .select('id, career_interest')
            .single<{ id: string; career_interest: string }>();
          throwIfTimedOut(updA.error);
          const ok = !updA.error && updA.data?.id === idA && updA.data.career_interest === targetValA;
          if (ok) currentInterestA = targetValA;
          record(
            'DB (RLS)',
            'Student A can UPDATE own test record',
            ok ? 'PASS' : 'FAIL',
            updA.error ? `code=${updA.error.code}` : 'own test row updated',
          );
        } else {
          record(
            'DB (RLS)',
            'Student A can UPDATE own test record',
            'SKIPPED',
            skipReasonA ?? 'Pre-existing profile skipped.',
          );
        }

        if (createdByTest.b) {
          const targetValB = `${runMarker}_self_b`;
          const updB = await clientB
            .from('students')
            .update({ career_interest: targetValB })
            .eq('id', idB)
            .select('id, career_interest')
            .single<{ id: string; career_interest: string }>();
          throwIfTimedOut(updB.error);
          const ok = !updB.error && updB.data?.id === idB && updB.data.career_interest === targetValB;
          if (ok) currentInterestB = targetValB;
          record(
            'DB (RLS)',
            'Student B can UPDATE own test record',
            ok ? 'PASS' : 'FAIL',
            updB.error ? `code=${updB.error.code}` : 'own test row updated',
          );
        } else {
          record(
            'DB (RLS)',
            'Student B can UPDATE own test record',
            'SKIPPED',
            skipReasonB ?? 'Pre-existing profile skipped.',
          );
        }

        // 8. API-level UUID tampering checks (localhost Express backend)
        const apiAReadsB = await fetchImpl(
          `${localApiBaseUrl}/api/student/profile?id=${encodeURIComponent(idB)}`,
          { headers: { Authorization: `Bearer ${tokenA}` }, signal: getSignal() },
        );
        throwIfTimedOut();
        const apiAReadsBBody = (await apiAReadsB.json().catch(() => null)) as {
          profile?: { id?: string };
        } | null;
        throwIfTimedOut();
        record(
          'API',
          'GET /api/student/profile?id=<B> as A returns only A',
          apiAReadsB.ok && apiAReadsBBody?.profile?.id === idA ? 'PASS' : 'FAIL',
          `HTTP ${apiAReadsB.status}, returnedOwnId=${apiAReadsBBody?.profile?.id === idA}`,
        );

        const apiBReadsA = await fetchImpl(
          `${localApiBaseUrl}/api/student/profile?id=${encodeURIComponent(idA)}`,
          { headers: { Authorization: `Bearer ${tokenB}` }, signal: getSignal() },
        );
        throwIfTimedOut();
        const apiBReadsABody = (await apiBReadsA.json().catch(() => null)) as {
          profile?: { id?: string };
        } | null;
        throwIfTimedOut();
        record(
          'API',
          'GET /api/student/profile?id=<A> as B returns only B',
          apiBReadsA.ok && apiBReadsABody?.profile?.id === idB ? 'PASS' : 'FAIL',
          `HTTP ${apiBReadsA.status}, returnedOwnId=${apiBReadsABody?.profile?.id === idB}`,
        );

        // 9. API forged-ID POST (upsert) + re-read other user's row to confirm unchanged
        if (createdByTest.a) {
          const expectedPostInterestA = `${runMarker}_api_post_a`;
          const postA = await fetchImpl(`${localApiBaseUrl}/api/student/profile`, {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${tokenA}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              id: idB,
              full_name: profileA.full_name,
              college: profileA.college,
              branch: profileA.branch,
              academic_year: profileA.academic_year,
              career_interest: expectedPostInterestA,
            }),
            signal: getSignal(),
          });
          throwIfTimedOut();
          const postABody = (await postA.json().catch(() => null)) as {
            profile?: { id?: string; career_interest?: string };
          } | null;
          throwIfTimedOut();
          const verifyBPostOwner = await clientB
            .from('students')
            .select('career_interest')
            .eq('id', idB)
            .maybeSingle<{ career_interest: string }>();
          throwIfTimedOut(verifyBPostOwner.error);
          const aPostOwnUpdated =
            postA.ok &&
            postABody?.profile?.id === idA &&
            postABody?.profile?.career_interest === expectedPostInterestA;
          const bPostUnchanged =
            !verifyBPostOwner.error &&
            verifyBPostOwner.data?.career_interest === currentInterestB;
          if (aPostOwnUpdated) currentInterestA = expectedPostInterestA;
          record(
            'API',
            'POST /api/student/profile forged body.id=<B> as A affects only A (B unchanged)',
            aPostOwnUpdated && bPostUnchanged ? 'PASS' : 'FAIL',
            `HTTP ${postA.status}, updatedOwnId=${postABody?.profile?.id === idA}, otherUnchanged=${bPostUnchanged}`,
          );
        } else {
          record(
            'API',
            'POST /api/student/profile forged body.id=<B> as A affects only A (B unchanged)',
            'SKIPPED',
            skipReasonA ?? 'Pre-existing profile skipped.',
          );
        }

        if (createdByTest.b) {
          const expectedPostInterestB = `${runMarker}_api_post_b`;
          const postB = await fetchImpl(`${localApiBaseUrl}/api/student/profile`, {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${tokenB}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              id: idA,
              full_name: profileB.full_name,
              college: profileB.college,
              branch: profileB.branch,
              academic_year: profileB.academic_year,
              career_interest: expectedPostInterestB,
            }),
            signal: getSignal(),
          });
          throwIfTimedOut();
          const postBBody = (await postB.json().catch(() => null)) as {
            profile?: { id?: string; career_interest?: string };
          } | null;
          throwIfTimedOut();
          const verifyAPostOwner = await clientA
            .from('students')
            .select('career_interest')
            .eq('id', idA)
            .maybeSingle<{ career_interest: string }>();
          throwIfTimedOut(verifyAPostOwner.error);
          const bPostOwnUpdated =
            postB.ok &&
            postBBody?.profile?.id === idB &&
            postBBody?.profile?.career_interest === expectedPostInterestB;
          const aPostUnchanged =
            !verifyAPostOwner.error &&
            verifyAPostOwner.data?.career_interest === currentInterestA;
          if (bPostOwnUpdated) currentInterestB = expectedPostInterestB;
          record(
            'API',
            'POST /api/student/profile forged body.id=<A> as B affects only B (A unchanged)',
            bPostOwnUpdated && aPostUnchanged ? 'PASS' : 'FAIL',
            `HTTP ${postB.status}, updatedOwnId=${postBBody?.profile?.id === idB}, otherUnchanged=${aPostUnchanged}`,
          );
        } else {
          record(
            'API',
            'POST /api/student/profile forged body.id=<A> as B affects only B (A unchanged)',
            'SKIPPED',
            skipReasonB ?? 'Pre-existing profile skipped.',
          );
        }

        // 10. API forged-ID PUT + re-read other user's row to confirm unchanged
        if (createdByTest.a) {
          const expectedInterestA = `${runMarker}_api_self_a`;
          const putA = await fetchImpl(`${localApiBaseUrl}/api/student/profile`, {
            method: 'PUT',
            headers: {
              Authorization: `Bearer ${tokenA}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              id: idB,
              full_name: profileA.full_name,
              college: profileA.college,
              branch: profileA.branch,
              academic_year: profileA.academic_year,
              career_interest: expectedInterestA,
            }),
            signal: getSignal(),
          });
          throwIfTimedOut();
          const putABody = (await putA.json().catch(() => null)) as {
            profile?: { id?: string; career_interest?: string };
          } | null;
          throwIfTimedOut();
          const verifyBOwner = await clientB
            .from('students')
            .select('career_interest')
            .eq('id', idB)
            .maybeSingle<{ career_interest: string }>();
          throwIfTimedOut(verifyBOwner.error);
          const aOwnUpdated =
            putA.ok &&
            putABody?.profile?.id === idA &&
            putABody?.profile?.career_interest === expectedInterestA;
          const bUnchanged =
            !verifyBOwner.error && verifyBOwner.data?.career_interest === currentInterestB;
          if (aOwnUpdated) currentInterestA = expectedInterestA;
          record(
            'API',
            'PUT /api/student/profile forged body.id=<B> as A updates only A (B unchanged)',
            aOwnUpdated && bUnchanged ? 'PASS' : 'FAIL',
            `HTTP ${putA.status}, updatedOwnId=${putABody?.profile?.id === idA}, otherUnchanged=${bUnchanged}`,
          );
        } else {
          record(
            'API',
            'PUT /api/student/profile forged body.id=<B> as A updates only A (B unchanged)',
            'SKIPPED',
            skipReasonA ?? 'Pre-existing profile skipped.',
          );
        }

        if (createdByTest.b) {
          const expectedInterestB = `${runMarker}_api_self_b`;
          const putB = await fetchImpl(`${localApiBaseUrl}/api/student/profile`, {
            method: 'PUT',
            headers: {
              Authorization: `Bearer ${tokenB}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              id: idA,
              full_name: profileB.full_name,
              college: profileB.college,
              branch: profileB.branch,
              academic_year: profileB.academic_year,
              career_interest: expectedInterestB,
            }),
            signal: getSignal(),
          });
          throwIfTimedOut();
          const putBBody = (await putB.json().catch(() => null)) as {
            profile?: { id?: string; career_interest?: string };
          } | null;
          throwIfTimedOut();
          const verifyAOwner = await clientA
            .from('students')
            .select('career_interest')
            .eq('id', idA)
            .maybeSingle<{ career_interest: string }>();
          throwIfTimedOut(verifyAOwner.error);
          const bOwnUpdated =
            putB.ok &&
            putBBody?.profile?.id === idB &&
            putBBody?.profile?.career_interest === expectedInterestB;
          const aUnchanged =
            !verifyAOwner.error && verifyAOwner.data?.career_interest === currentInterestA;
          record(
            'API',
            'PUT /api/student/profile forged body.id=<A> as B updates only B (A unchanged)',
            bOwnUpdated && aUnchanged ? 'PASS' : 'FAIL',
            `HTTP ${putB.status}, updatedOwnId=${putBBody?.profile?.id === idB}, otherUnchanged=${aUnchanged}`,
          );
        } else {
          record(
            'API',
            'PUT /api/student/profile forged body.id=<A> as B updates only B (A unchanged)',
            'SKIPPED',
            skipReasonB ?? 'Pre-existing profile skipped.',
          );
        }
      } finally {
        await safeSignOut([clientA, clientB]);
      }
    } catch (err) {
      if (err instanceof RlsRunnerError) {
        throw err;
      }
      if (controller.signal.aborted || isAbortError(err)) {
        throw new RlsRunnerError(
          'RUNNER_TIMEOUT',
          504,
          `RLS isolation test timed out after ${timeoutMs}ms.`,
        );
      }
      throw new RlsRunnerError(
        'RUNNER_ERROR',
        500,
        'RLS isolation test encountered an unexpected error.',
      );
    } finally {
      clearTimeout(timer);
      activeRun = false;
      lastRunCompletedAt = now();
    }

    const passed = results.filter((r) => r.status === 'PASS').length;
    const failed = results.filter((r) => r.status === 'FAIL').length;
    const skipped = results.filter((r) => r.status === 'SKIPPED').length;
    const cleanupSql = buildCleanupSql(createdIds);

    return {
      timestamp: new Date(now()).toISOString(),
      durationMs: now() - startedAt,
      results,
      summary: { passed, failed, skipped, total: results.length },
      cleanupRequired: createdIds.length > 0,
      cleanupIds: createdIds,
      cleanupSql,
    };
  };
}

export const runRlsIsolationChecks = createRlsIsolationRunner();
