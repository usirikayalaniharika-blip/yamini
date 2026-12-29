/**
 * VidyaGuide AI — CLI Wrapper for RLS Isolation Runner
 *
 * Delegates all checks to server/services/rlsIsolationRunner.ts so there is no
 * duplicated test logic. Never reads SUPABASE_SERVICE_ROLE_KEY and never prints
 * passwords, JWTs, emails, or API keys.
 */

import { RlsRunnerError, runRlsIsolationChecks } from '../server/services/rlsIsolationRunner.ts';

function readEnv(name: string): string {
  return process.env[name]?.trim() ?? '';
}

async function main(): Promise<void> {
  const report = await runRlsIsolationChecks({
    supabaseUrl: readEnv('SUPABASE_URL'),
    supabaseAnonKey: readEnv('SUPABASE_ANON_KEY'),
    localApiBaseUrl: readEnv('LOCAL_API_URL') || 'http://127.0.0.1:3000',
    emailA: readEnv('TEST_STUDENT_A_EMAIL'),
    passwordA: process.env.TEST_STUDENT_A_PASSWORD ?? '',
    emailB: readEnv('TEST_STUDENT_B_EMAIL'),
    passwordB: process.env.TEST_STUDENT_B_PASSWORD ?? '',
    confirmIsolatedTest: readEnv('CONFIRM_ISOLATED_TEST') === 'true',
    enforceCooldown: false,
  });

  for (const item of report.results) {
    console.log(`[${item.status}] [${item.layer}] ${item.check} — ${item.detail}`);
  }

  if (report.cleanupRequired && report.cleanupSql) {
    console.log('\n[CLEANUP REQUIRED]');
    console.log(
      'Run in Supabase SQL Editor. Only profile row(s) created by this test run are targeted below — do NOT delete pre-existing profiles or Auth users:',
    );
    console.log(`  ${report.cleanupSql}`);
  } else {
    console.log(
      '\n[CLEANUP] No new profile rows were created by this test run. Do not delete any existing profiles or users.',
    );
  }

  console.log(
    `\nSummary: ${report.summary.passed} passed, ${report.summary.failed} failed, ${report.summary.skipped} skipped (${report.durationMs}ms).`,
  );

  if (report.summary.failed > 0) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  const message =
    err instanceof RlsRunnerError ? `${err.code}: ${err.message}` : 'Unexpected CLI error.';
  console.error(`[RLS Isolation CLI Error] ${message}`);
  process.exit(1);
});
