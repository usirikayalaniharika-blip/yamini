import test from 'node:test';
import assert from 'node:assert/strict';
import { GeminiService, GeminiServiceError, classifyGeminiError } from '../server/services/geminiService.ts';
import type { ServerEnvConfig } from '../server/config/env.ts';

function makeEnv(overrides: Partial<ServerEnvConfig> = {}): ServerEnvConfig {
  return {
    nodeEnv: 'test',
    port: 3000,
    appUrl: 'http://localhost:3000',
    allowedOrigins: ['http://localhost:3000'],
    geminiApiKey: 'test-placeholder-key',
    geminiModel: 'gemini-helium',
    geminiTimeoutMs: 5_000,
    supabaseUrl: null,
    supabaseAnonKey: null,
    supabaseServiceRoleKey: null,
    rlsTestRouteEnabled: false,
    rlsTestAdminEmail: null,
    rlsTestCredentials: {
      emailA: '',
      passwordA: '',
      emailB: '',
      passwordB: '',
      confirmIsolatedTest: false,
    },
    ...overrides,
  };
}

test('classifyGeminiError maps invalid key, quota, timeout, and missing model accurately', () => {
  const invalidKey = classifyGeminiError(Object.assign(new Error('API_KEY_INVALID'), { status: 400 }));
  assert.equal(invalidKey.code, 'GEMINI_INVALID_KEY');
  assert.equal(invalidKey.retryable, false);

  const rateLimited = classifyGeminiError(Object.assign(new Error('RESOURCE_EXHAUSTED'), { status: 429 }));
  assert.equal(rateLimited.code, 'GEMINI_RATE_LIMITED');
  assert.equal(rateLimited.retryable, true);

  const timeoutErr = classifyGeminiError(new Error('Gemini request timeout after 200ms'));
  assert.equal(timeoutErr.code, 'GEMINI_TIMEOUT');
  assert.equal(timeoutErr.retryable, true);

  const notFound = classifyGeminiError(Object.assign(new Error('NOT_FOUND'), { status: 404 }));
  assert.equal(notFound.code, 'GEMINI_MODEL_NOT_FOUND');
  assert.equal(notFound.retryable, false);
});

test('GeminiService fails immediately without key and never fabricates output', async () => {
  const svc = new GeminiService(makeEnv({ geminiApiKey: null }));
  await assert.rejects(
    () => svc.testConnectivity('Hello'),
    (err: unknown) => err instanceof GeminiServiceError && err.code === 'GEMINI_NOT_CONFIGURED',
  );
});

test('GeminiService does not retry invalid API key errors', async () => {
  const svc = new GeminiService(makeEnv());
  let calls = 0;

  await assert.rejects(
    () =>
      svc.generateText(
        { taskInstruction: 'Test', userInput: 'Ping', maxAttempts: 3 },
        async () => {
          calls += 1;
          throw Object.assign(new Error('PERMISSION_DENIED: invalid api key'), { status: 403 });
        },
      ),
    (err: unknown) => err instanceof GeminiServiceError && err.code === 'GEMINI_INVALID_KEY',
  );
  assert.equal(calls, 1);
});

test('GeminiService retries transient rate-limit errors with backoff and succeeds', async () => {
  const svc = new GeminiService(makeEnv());
  let calls = 0;

  const result = await svc.generateText(
    { taskInstruction: 'Test', userInput: 'Ping', maxAttempts: 3 },
    async () => {
      calls += 1;
      if (calls === 1) {
        throw Object.assign(new Error('RESOURCE_EXHAUSTED'), { status: 429 });
      }
      return 'Connectivity confirmed.';
    },
  );

  assert.equal(calls, 2);
  assert.equal(result.attempts, 2);
  assert.equal(result.text, 'Connectivity confirmed.');
});

test('GeminiService enforces request timeouts', async () => {
  const svc = new GeminiService(makeEnv({ geminiTimeoutMs: 120 }));
  await assert.rejects(
    () =>
      svc.generateText(
        { taskInstruction: 'Test', userInput: 'Slow', maxAttempts: 1, timeoutMs: 120 },
        () => new Promise((resolve) => setTimeout(() => resolve('Too late'), 500)),
      ),
    (err: unknown) => err instanceof GeminiServiceError && err.code === 'GEMINI_TIMEOUT',
  );
});
