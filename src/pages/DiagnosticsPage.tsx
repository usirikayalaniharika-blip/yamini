import { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Loader2, RefreshCw } from 'lucide-react';
import type { GeminiTestResult } from '../../shared/types.ts';
import { useAuth } from '../context/AuthContext.tsx';
import {
  fetchDiagnosticsStatus,
  runGeminiConnectivityTest,
  type DiagnosticsResponse,
} from '../lib/api.ts';
import { DashboardShell } from '../components/DashboardShell.tsx';

export function DiagnosticsPage() {
  const { session } = useAuth();
  const [diag, setDiag] = useState<DiagnosticsResponse | null>(null);
  const [diagLoading, setDiagLoading] = useState(false);
  const [diagError, setDiagError] = useState<string | null>(null);

  const [prompt, setPrompt] = useState('Confirm VidyaGuide AI server connectivity in one concise sentence.');
  const [geminiLoading, setGeminiLoading] = useState(false);
  const [geminiResult, setGeminiResult] = useState<GeminiTestResult | null>(null);
  const [geminiError, setGeminiError] = useState<string | null>(null);

  const loadDiagnostics = async () => {
    if (!session?.access_token) return;
    setDiagLoading(true);
    setDiagError(null);
    try {
      const data = await fetchDiagnosticsStatus(session.access_token);
      setDiag(data);
    } catch (err) {
      setDiagError(err instanceof Error ? err.message : 'Unable to check backend status.');
    } finally {
      setDiagLoading(false);
    }
  };

  useEffect(() => {
    void loadDiagnostics();
  }, [session?.access_token]);

  const handleTestGemini = async () => {
    if (!session?.access_token) return;
    setGeminiLoading(true);
    setGeminiError(null);
    setGeminiResult(null);
    try {
      const result = await runGeminiConnectivityTest(session.access_token, prompt);
      setGeminiResult(result);
    } catch (err) {
      setGeminiError(err instanceof Error ? err.message : 'Gemini connectivity check failed.');
    } finally {
      setGeminiLoading(false);
    }
  };

  return (
    <DashboardShell title="Connectivity Verification" breadcrumb="Connectivity Test">
      <div className="max-w-3xl space-y-8">
        <div className="space-y-1.5">
          <h2 className="font-display text-2xl font-bold text-[#172554] dark:text-white">
            Protected Backend Verification
          </h2>
          <p className="text-sm text-[#334155] dark:text-slate-400">
            Verify live Supabase Row Level Security access and server-side Gemini API connectivity. Secret values and API keys are never returned to the browser.
          </p>
        </div>

        {/* Supabase RLS Check */}
        <section className="p-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] space-y-4">
          <div className="flex items-center justify-between gap-4">
            <div>
              <h3 className="font-display text-lg font-semibold text-[#172554] dark:text-white">
                Supabase Database &amp; RLS
              </h3>
              <p className="text-xs text-[#334155] dark:text-slate-400">
                Runs a scoped SELECT on public.students using your verified access token.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void loadDiagnostics()}
              disabled={diagLoading}
              className="inline-flex items-center gap-2 min-h-[40px] px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-[#172554] dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 cursor-pointer shrink-0"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${diagLoading ? 'animate-spin' : ''}`} aria-hidden="true" />
              <span>Re-check</span>
            </button>
          </div>

          {diagError && (
            <div role="alert" className="p-3.5 rounded-lg border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 text-xs text-red-700 dark:text-red-300">
              {diagError}
            </div>
          )}

          {diag && (
            <div className="space-y-4 pt-2 border-t border-slate-100 dark:border-slate-800">
              <dl className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-sm">
                <div>
                  <dt className="text-xs text-[#334155] dark:text-slate-400">Database reachable</dt>
                  <dd className="font-mono font-medium text-[#172554] dark:text-white mt-0.5">
                    {diag.supabase.reachable ? 'Yes' : `No (${diag.supabase.errorCode ?? 'error'})`}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-[#334155] dark:text-slate-400">Own profile row</dt>
                  <dd className="font-mono font-medium text-[#172554] dark:text-white mt-0.5">
                    {diag.supabase.profileFound ? 'Found' : 'Not created'}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-[#334155] dark:text-slate-400">Round-trip latency</dt>
                  <dd className="font-mono font-medium text-[#172554] dark:text-white mt-0.5 tabular-nums">
                    {diag.supabase.latencyMs} ms
                  </dd>
                </div>
              </dl>

              {(diag.supabase.errorCode === 'PGRST205' || diag.supabase.errorCode === '42P01') && (
                <div
                  role="alert"
                  className="p-4 rounded-lg border border-amber-300 dark:border-amber-700/70 bg-amber-50 dark:bg-amber-950/30 text-xs sm:text-sm text-amber-950 dark:text-amber-200 space-y-1.5"
                >
                  <p className="font-semibold">
                    Missing table: <code className="font-mono">public.students</code> ({diag.supabase.errorCode})
                  </p>
                  <p className="leading-relaxed">
                    Open your Supabase Dashboard → <strong>SQL Editor</strong>, paste and run{' '}
                    <code className="font-mono">supabase/migrations/001_initial_schema.sql</code>, then click <strong>Re-check</strong>. The migration includes <code className="font-mono">NOTIFY pgrst, &apos;reload schema&apos;;</code> to refresh the API cache immediately.
                  </p>
                </div>
              )}
            </div>
          )}
        </section>

        {/* Server-Side Gemini Connectivity Test */}
        <section className="p-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] space-y-5">
          <div className="space-y-1">
            <h3 className="font-display text-lg font-semibold text-[#172554] dark:text-white">
              Server-Side Gemini API Test
            </h3>
            <p className="text-xs text-[#334155] dark:text-slate-400">
              Sends an authenticated POST to <code className="font-mono">/api/gemini/test</code> using your server’s configured model ({diag?.gemini.model ?? 'gemini-helium'}).
            </p>
          </div>

          <div className="space-y-2">
            <label
              htmlFor="gemini-test-prompt"
              className="block text-sm font-medium text-[#172554] dark:text-slate-200"
            >
              Verification prompt
            </label>
            <textarea
              id="gemini-test-prompt"
              rows={2}
              maxLength={240}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm text-[#172554] dark:text-slate-100"
            />
          </div>

          <button
            type="button"
            onClick={() => void handleTestGemini()}
            disabled={geminiLoading}
            className="inline-flex items-center justify-center gap-2 min-h-[44px] px-6 py-2.5 rounded-lg bg-[#6D5AE6] hover:bg-[#5B48D6] disabled:opacity-50 text-white text-sm font-semibold transition-colors cursor-pointer"
          >
            {geminiLoading && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
            <span>{geminiLoading ? 'Testing server connection...' : 'Run Gemini Test'}</span>
          </button>

          {geminiError && (
            <div
              role="alert"
              className="p-4 rounded-lg border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 flex items-start gap-2.5 text-sm text-red-700 dark:text-red-300"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{geminiError}</span>
            </div>
          )}

          {geminiResult && (
            <div
              role="status"
              className="p-4 rounded-lg border border-teal-300 dark:border-teal-800 bg-teal-50 dark:bg-teal-950/30 space-y-2.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-medium text-teal-900 dark:text-teal-200">
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 text-[#14B8A6]" aria-hidden="true" />
                  Connected successfully
                </span>
                <span className="font-mono tabular-nums">
                  {geminiResult.model} · {geminiResult.latencyMs} ms · Attempt {geminiResult.attempts}
                </span>
              </div>
              <p className="text-sm text-[#172554] dark:text-slate-100 leading-relaxed">
                {geminiResult.responseText}
              </p>
            </div>
          )}
        </section>
      </div>
    </DashboardShell>
  );
}
