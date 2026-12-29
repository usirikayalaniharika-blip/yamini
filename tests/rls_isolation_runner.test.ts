import test from 'node:test';
import assert from 'node:assert/strict';
import { getEnvConfig } from '../server/config/env.ts';
import {
  RlsRunnerError,
  assertAnonKeyOnly,
  assertSafeSupabaseUrl,
  buildCleanupSql,
  createRlsIsolationRunner,
  isRlsTestRouteEnabled,
  isTriggerDefaultProfile,
  isValidUuid,
  runRlsIsolationChecks,
} from '../server/services/rlsIsolationRunner.ts';

function makeFakeJwt(role: string): string {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const payload = Buffer.from(JSON.stringify({ role })).toString('base64url');
  return `${header}.${payload}.signature`;
}

const UUID_A = '11111111-1111-4111-8111-111111111111';
const UUID_B = '22222222-2222-4222-8222-222222222222';

function makeAuthResponse(id: string, email: string, token: string): Response {
  return new Response(
    JSON.stringify({
      access_token: token,
      token_type: 'bearer',
      expires_in: 3600,
      refresh_token: `refresh-${id}`,
      user: {
        id,
        email,
        email_confirmed_at: '2026-01-01T00:00:00.000Z',
        role: 'authenticated',
      },
    }),
    { status: 200, headers: { 'Content-Type': 'application/json' } },
  );
}

test('assertAnonKeyOnly accepts anon JWT and sb_publishable_ keys only', () => {
  assert.doesNotThrow(() => assertAnonKeyOnly(makeFakeJwt('anon')));
  assert.doesNotThrow(() => assertAnonKeyOnly('sb_publishable_test_placeholder'));

  assert.throws(
    () => assertAnonKeyOnly(makeFakeJwt('service_role')),
    (err: unknown) => err instanceof RlsRunnerError && err.code === 'FORBIDDEN_KEY_TYPE',
  );
  assert.throws(
    () => assertAnonKeyOnly(makeFakeJwt('authenticated')),
    (err: unknown) => err instanceof RlsRunnerError && err.code === 'FORBIDDEN_KEY_TYPE',
  );
  assert.throws(
    () => assertAnonKeyOnly('sb_secret_not_allowed'),
    (err: unknown) => err instanceof RlsRunnerError && err.code === 'FORBIDDEN_KEY_TYPE',
  );
  assert.throws(
    () => assertAnonKeyOnly('random_opaque_string'),
    (err: unknown) => err instanceof RlsRunnerError && err.code === 'INVALID_ANON_KEY',
  );
});

test('isRlsTestRouteEnabled allows only explicit development or test with flag true', () => {
  assert.equal(isRlsTestRouteEnabled('development', 'true'), true);
  assert.equal(isRlsTestRouteEnabled('test', 'true'), true);

  assert.equal(isRlsTestRouteEnabled('production', 'true'), false);
  assert.equal(isRlsTestRouteEnabled('staging', 'true'), false);
  assert.equal(isRlsTestRouteEnabled('unknown', 'true'), false);
  assert.equal(isRlsTestRouteEnabled('DEVELOPMENT', 'true'), false);
  assert.equal(isRlsTestRouteEnabled(undefined, 'true'), false);
  assert.equal(isRlsTestRouteEnabled(null, 'true'), false);
  assert.equal(isRlsTestRouteEnabled('', 'true'), false);

  assert.equal(isRlsTestRouteEnabled('development', undefined), false);
  assert.equal(isRlsTestRouteEnabled('development', 'false'), false);
  assert.equal(isRlsTestRouteEnabled('test', '1'), false);
});

test('getEnvConfig fails closed when NODE_ENV is unset or staging even if route flag is true', () => {
  const originalNodeEnv = process.env.NODE_ENV;
  const originalFlag = process.env.ENABLE_RLS_TEST_ROUTE;

  try {
    process.env.ENABLE_RLS_TEST_ROUTE = 'true';

    delete process.env.NODE_ENV;
    assert.equal(getEnvConfig().rlsTestRouteEnabled, false);

    process.env.NODE_ENV = 'staging';
    assert.equal(getEnvConfig().rlsTestRouteEnabled, false);

    process.env.NODE_ENV = 'production';
    assert.equal(getEnvConfig().rlsTestRouteEnabled, false);

    process.env.NODE_ENV = 'test';
    assert.equal(getEnvConfig().rlsTestRouteEnabled, true);

    process.env.NODE_ENV = 'development';
    assert.equal(getEnvConfig().rlsTestRouteEnabled, true);

    process.env.ENABLE_RLS_TEST_ROUTE = 'false';
    assert.equal(getEnvConfig().rlsTestRouteEnabled, false);
  } finally {
    if (originalNodeEnv === undefined) {
      delete process.env.NODE_ENV;
    } else {
      process.env.NODE_ENV = originalNodeEnv;
    }
    if (originalFlag === undefined) {
      delete process.env.ENABLE_RLS_TEST_ROUTE;
    } else {
      process.env.ENABLE_RLS_TEST_ROUTE = originalFlag;
    }
  }
});

test('assertSafeSupabaseUrl enforces HTTPS or localhost HTTP only', () => {
  assert.equal(assertSafeSupabaseUrl('https://example.supabase.co/'), 'https://example.supabase.co');
  assert.equal(assertSafeSupabaseUrl('http://127.0.0.1:54321/'), 'http://127.0.0.1:54321');
  assert.equal(assertSafeSupabaseUrl('http://localhost:54321'), 'http://localhost:54321');
  assert.equal(assertSafeSupabaseUrl('http://[::1]:54321'), 'http://[::1]:54321');

  assert.throws(
    () => assertSafeSupabaseUrl('http://example.supabase.co'),
    (err: unknown) => err instanceof RlsRunnerError && err.code === 'INSECURE_SUPABASE_URL',
  );
  assert.throws(
    () => assertSafeSupabaseUrl('ftp://example.supabase.co'),
    (err: unknown) => err instanceof RlsRunnerError && err.code === 'INSECURE_SUPABASE_URL',
  );
  assert.throws(
    () => assertSafeSupabaseUrl('https://user:pass@example.supabase.co'),
    (err: unknown) => err instanceof RlsRunnerError && err.code === 'INVALID_SUPABASE_URL',
  );
  assert.throws(
    () => assertSafeSupabaseUrl('not-a-url'),
    (err: unknown) => err instanceof RlsRunnerError && err.code === 'INVALID_SUPABASE_URL',
  );
});

test('isValidUuid and buildCleanupSql enforce strict UUID validation', () => {
  assert.equal(isValidUuid(UUID_A), true);
  assert.equal(isValidUuid(UUID_A.toUpperCase()), true);
  assert.equal(isValidUuid("11111111-1111-4111-8111-111111111111'; DROP TABLE students;--"), false);
  assert.equal(isValidUuid('not-a-uuid'), false);
  assert.equal(isValidUuid(''), false);

  assert.equal(buildCleanupSql([]), null);
  assert.equal(
    buildCleanupSql([UUID_A.toUpperCase(), UUID_B]),
    `DELETE FROM public.students WHERE id IN ('${UUID_A}', '${UUID_B}');`,
  );
  assert.throws(
    () => buildCleanupSql([UUID_A, "invalid'; DELETE FROM public.students; --"]),
    (err: unknown) => err instanceof RlsRunnerError && err.code === 'INVALID_CLEANUP_ID',
  );
});

test('isTriggerDefaultProfile detects handle_new_student_user default rows accurately', () => {
  assert.equal(
    isTriggerDefaultProfile({
      id: UUID_A,
      full_name: 'Student',
      email: 'temp@example.invalid',
      college: 'Not specified',
      branch: 'Not specified',
      academic_year: '1st Year',
      career_interest: 'Not specified',
    }),
    true,
  );
  assert.equal(
    isTriggerDefaultProfile({
      id: UUID_A,
      full_name: 'Real Student',
      email: 'real@example.edu',
      college: 'NIT',
      branch: 'CSE',
      academic_year: '3rd Year',
      career_interest: 'ML Engineering',
    }),
    false,
  );
});

test('runRlsIsolationChecks blocks non-confirmed runs and non-localhost target hosts', async () => {
  await assert.rejects(
    () =>
      runRlsIsolationChecks({
        supabaseUrl: 'https://example.supabase.co',
        supabaseAnonKey: makeFakeJwt('anon'),
        localApiBaseUrl: 'http://127.0.0.1:3000',
        emailA: 'a@example.invalid',
        passwordA: 'pw-a',
        emailB: 'b@example.invalid',
        passwordB: 'pw-b',
        confirmIsolatedTest: false,
      }),
    (err: unknown) => err instanceof RlsRunnerError && err.code === 'CONFIRMATION_REQUIRED',
  );

  await assert.rejects(
    () =>
      runRlsIsolationChecks({
        supabaseUrl: 'https://example.supabase.co',
        supabaseAnonKey: makeFakeJwt('anon'),
        localApiBaseUrl: 'https://remote.example.com',
        emailA: 'a@example.invalid',
        passwordA: 'pw-a',
        emailB: 'b@example.invalid',
        passwordB: 'pw-b',
        confirmIsolatedTest: true,
      }),
    (err: unknown) => err instanceof RlsRunnerError && err.code === 'FORBIDDEN_TARGET_HOST',
  );
});

test('timeout reports RUNNER_TIMEOUT (504) and signOut cleanup uses a fresh non-aborted signal', async () => {
  const logoutSignalAborted: boolean[] = [];

  const mockFetch: typeof fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;

    if (url.includes('/auth/v1/token')) {
      const body = JSON.parse(String(init?.body ?? '{}')) as { email?: string };
      if (body.email === 'a@example.invalid') {
        return makeAuthResponse(UUID_A, 'a@example.invalid', 'tok-a');
      }
      return makeAuthResponse(UUID_B, 'b@example.invalid', 'tok-b');
    }

    if (url.includes('/auth/v1/logout')) {
      logoutSignalAborted.push(Boolean(init?.signal?.aborted));
      return new Response(null, { status: 204 });
    }

    // Hang the DB request until the runner's AbortSignal fires
    return await new Promise<Response>((_resolve, reject) => {
      const signal = init?.signal;
      if (signal?.aborted) {
        const err = new Error('The operation was aborted.');
        err.name = 'AbortError';
        reject(err);
        return;
      }
      signal?.addEventListener(
        'abort',
        () => {
          const err = new Error('The operation was aborted.');
          err.name = 'AbortError';
          reject(err);
        },
        { once: true },
      );
    });
  };

  const runner = createRlsIsolationRunner({
    fetchImpl: mockFetch,
    minTimeoutMs: 25,
    maxTimeoutMs: 1_000,
    signOutTimeoutMs: 500,
  });

  await assert.rejects(
    () =>
      runner({
        supabaseUrl: 'https://example.supabase.co',
        supabaseAnonKey: makeFakeJwt('anon'),
        localApiBaseUrl: 'http://127.0.0.1:3000',
        emailA: 'a@example.invalid',
        passwordA: 'pw-a',
        emailB: 'b@example.invalid',
        passwordB: 'pw-b',
        confirmIsolatedTest: true,
        timeoutMs: 25,
      }),
    (err: unknown) =>
      err instanceof RlsRunnerError && err.code === 'RUNNER_TIMEOUT' && err.httpStatus === 504,
  );

  assert.equal(logoutSignalAborted.length, 2);
  assert.deepEqual(logoutSignalAborted, [false, false]);
});

test('single-flight lock rejects overlapping runs with TEST_ALREADY_RUNNING (409)', async () => {
  let releaseFirstRun!: () => void;
  const firstRunGate = new Promise<void>((resolve) => {
    releaseFirstRun = resolve;
  });

  const mockFetch: typeof fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (url.includes('/auth/v1/token')) {
      await firstRunGate;
      return new Response(JSON.stringify({ message: 'denied' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (url.includes('/auth/v1/logout')) {
      return new Response(null, { status: 204 });
    }
    void init;
    return new Response(JSON.stringify({ code: '42501' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' },
    });
  };

  const runner = createRlsIsolationRunner({ fetchImpl: mockFetch });
  const cfg = {
    supabaseUrl: 'https://example.supabase.co',
    supabaseAnonKey: makeFakeJwt('anon'),
    localApiBaseUrl: 'http://127.0.0.1:3000',
    emailA: 'a@example.invalid',
    passwordA: 'pw-a',
    emailB: 'b@example.invalid',
    passwordB: 'pw-b',
    confirmIsolatedTest: true,
    enforceCooldown: false,
  };

  const first = runner(cfg);

  await assert.rejects(
    () => runner(cfg),
    (err: unknown) =>
      err instanceof RlsRunnerError &&
      err.code === 'TEST_ALREADY_RUNNING' &&
      err.httpStatus === 409,
  );

  releaseFirstRun();
  await assert.rejects(
    () => first,
    (err: unknown) => err instanceof RlsRunnerError && err.code === 'TEST_SIGNIN_FAILED',
  );
});

test('cooldown enforces 5-minute delay and permits retry once expired', async () => {
  let currentTime = 1_000_000;
  const mockFetch: typeof fetch = async () =>
    new Response(JSON.stringify({ message: 'denied' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    });

  const runner = createRlsIsolationRunner({
    fetchImpl: mockFetch,
    now: () => currentTime,
    cooldownMs: 5 * 60_000,
  });

  const cfg = {
    supabaseUrl: 'https://example.supabase.co',
    supabaseAnonKey: makeFakeJwt('anon'),
    localApiBaseUrl: 'http://127.0.0.1:3000',
    emailA: 'a@example.invalid',
    passwordA: 'pw-a',
    emailB: 'b@example.invalid',
    passwordB: 'pw-b',
    confirmIsolatedTest: true,
    enforceCooldown: true,
  };

  // First run executes (fails sign-in, sets lastRunCompletedAt)
  await assert.rejects(
    () => runner(cfg),
    (err: unknown) => err instanceof RlsRunnerError && err.code === 'TEST_SIGNIN_FAILED',
  );

  // Immediately re-running hits COOLDOWN_ACTIVE (429)
  currentTime += 60_000;
  await assert.rejects(
    () => runner(cfg),
    (err: unknown) =>
      err instanceof RlsRunnerError && err.code === 'COOLDOWN_ACTIVE' && err.httpStatus === 429,
  );

  // Once 5 minutes have elapsed, runner executes again
  currentTime += 4 * 60_000;
  await assert.rejects(
    () => runner(cfg),
    (err: unknown) => err instanceof RlsRunnerError && err.code === 'TEST_SIGNIN_FAILED',
  );
});

test('forged-ID POST check is SKIPPED when profiles are pre-existing and never modifies them', async () => {
  let apiPostCalls = 0;
  let apiPutCalls = 0;

  const mockFetch: typeof fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const method = (init?.method ?? 'GET').toUpperCase();
    const authHeader = new Headers(init?.headers).get('Authorization') ?? '';

    if (url.includes('/auth/v1/token')) {
      const body = JSON.parse(String(init?.body ?? '{}')) as { email?: string };
      return body.email === 'a@example.invalid'
        ? makeAuthResponse(UUID_A, 'a@example.invalid', 'tok-a')
        : makeAuthResponse(UUID_B, 'b@example.invalid', 'tok-b');
    }

    if (url.includes('/auth/v1/logout')) {
      return new Response(null, { status: 204 });
    }

    // Local API calls
    if (url.startsWith('http://127.0.0.1:3000/api/student/profile')) {
      if (method === 'POST') apiPostCalls += 1;
      if (method === 'PUT') apiPutCalls += 1;
      const callerId = authHeader.includes('tok-a') ? UUID_A : UUID_B;
      return new Response(JSON.stringify({ profile: { id: callerId } }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    // Supabase anonymous SELECT
    if (url.includes('/rest/v1/students') && authHeader.includes(makeFakeJwt('anon'))) {
      return new Response(JSON.stringify({ code: '42501', message: 'permission denied' }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    // Supabase authenticated calls
    const isA = authHeader.includes('tok-a');
    const ownId = isA ? UUID_A : UUID_B;
    const otherId = isA ? UUID_B : UUID_A;

    if (method === 'GET' && url.includes(`id=eq.${otherId}`)) {
      return new Response(JSON.stringify([]), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (method === 'GET') {
      const accept = new Headers(init?.headers).get('Accept') ?? '';
      const row = {
        id: ownId,
        full_name: 'Student',
        email: isA ? 'a@example.invalid' : 'b@example.invalid',
        college: 'Not specified',
        branch: 'Not specified',
        academic_year: '1st Year',
        career_interest: 'Not specified',
      };
      return new Response(JSON.stringify(accept.includes('vnd.pgrst.object') ? row : [row]), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (method === 'POST') {
      return new Response(JSON.stringify({ code: '42501', message: 'row-level security violation' }), {
        status: 403,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (method === 'PATCH') {
      return new Response(JSON.stringify([]), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    return new Response(JSON.stringify({}), { status: 200 });
  };

  const runner = createRlsIsolationRunner({ fetchImpl: mockFetch });
  const report = await runner({
    supabaseUrl: 'https://example.supabase.co',
    supabaseAnonKey: makeFakeJwt('anon'),
    localApiBaseUrl: 'http://127.0.0.1:3000',
    emailA: 'a@example.invalid',
    passwordA: 'pw-a',
    emailB: 'b@example.invalid',
    passwordB: 'pw-b',
    confirmIsolatedTest: true,
    enforceCooldown: false,
  });

  assert.equal(apiPostCalls, 0);
  assert.equal(apiPutCalls, 0);
  assert.equal(report.summary.failed, 0);
  assert.equal(report.summary.skipped, 6); // 2 self-UPDATE + 2 forged POST + 2 forged PUT
  assert.equal(report.cleanupRequired, false);
  assert.equal(report.cleanupSql, null);

  const postChecks = report.results.filter((r) => r.check.startsWith('POST /api/student/profile'));
  assert.equal(postChecks.length, 2);
  assert.ok(postChecks.every((c) => c.status === 'SKIPPED'));
});
