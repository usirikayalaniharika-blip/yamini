import type { ReactNode } from 'react';
import { AlertCircle, ArrowLeft } from 'lucide-react';
import { Link } from '../lib/router.tsx';
import { useAuth } from '../context/AuthContext.tsx';
import { BrandMark } from './BrandMark.tsx';
import { ThemeToggle } from './ThemeToggle.tsx';
import { MediaFrame } from './MediaFrame.tsx';

const AUTH_IMAGE = '/src/assets/images/auth_architecture_panel_1798498233249.jpg';

interface AuthShellProps {
  title: string;
  subtitle: string;
  children: ReactNode;
  footer?: ReactNode;
}

export function AuthShell({ title, subtitle, children, footer }: AuthShellProps) {
  const { loading, supabaseConfigured } = useAuth();

  return (
    <div className="min-h-screen grid grid-cols-1 lg:grid-cols-12 bg-[#F8FAFC] dark:bg-[#0B1224] text-[#172554] dark:text-[#F1F5F9]">
      {/* Left Form Column */}
      <div className="lg:col-span-7 flex flex-col justify-between px-5 sm:px-10 lg:px-16 py-8">
        <div className="flex items-center justify-between gap-4">
          <Link to="/" className="shrink-0">
            <BrandMark />
          </Link>
          <div className="flex items-center gap-3">
            <Link
              to="/"
              className="hidden sm:inline-flex items-center gap-1.5 text-xs font-medium text-[#334155] dark:text-slate-400 hover:text-[#172554] dark:hover:text-white transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
              Back to Home
            </Link>
            <ThemeToggle />
          </div>
        </div>

        <main className="w-full max-w-lg mx-auto py-10">
          <div className="space-y-2 mb-8">
            <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#172554] dark:text-white">
              {title}
            </h1>
            <p className="text-sm sm:text-base text-[#334155] dark:text-slate-400 leading-relaxed">
              {subtitle}
            </p>
          </div>

          {!loading && !supabaseConfigured && (
            <div
              role="status"
              className="mb-6 p-4 rounded-lg border border-amber-300 dark:border-amber-700/70 bg-amber-50 dark:bg-amber-950/30 text-amber-950 dark:text-amber-200 text-xs sm:text-sm space-y-2"
            >
              <div className="flex items-center gap-2 font-semibold">
                <AlertCircle className="w-4 h-4 shrink-0 text-[#B45309] dark:text-[#F59E0B]" aria-hidden="true" />
                <span>Supabase credentials required</span>
              </div>
              <p className="leading-relaxed">
                Authentication is wired to Supabase Auth and Row Level Security. To enable real sign-up and sign-in, configure{' '}
                <code className="font-mono text-xs px-1 py-0.5 rounded bg-amber-100 dark:bg-amber-900/50">
                  SUPABASE_URL
                </code>{' '}
                and{' '}
                <code className="font-mono text-xs px-1 py-0.5 rounded bg-amber-100 dark:bg-amber-900/50">
                  SUPABASE_ANON_KEY
                </code>{' '}
                in Settings &gt; Secrets (or <code className="font-mono text-xs">.env</code>), then apply{' '}
                <code className="font-mono text-xs">/supabase/migrations/001_initial_schema.sql</code>.
              </p>
            </div>
          )}

          {children}

          {footer && <div className="mt-8 pt-6 border-t border-slate-200 dark:border-slate-800">{footer}</div>}
        </main>

        <footer className="text-xs text-[#334155] dark:text-slate-500">
          VidyaGuide AI · Developed by Team PathMakers
        </footer>
      </div>

      {/* Right Editorial Architectural Panel */}
      <aside className="hidden lg:block lg:col-span-5 relative border-l border-slate-200 dark:border-slate-800">
        <MediaFrame
          src={AUTH_IMAGE}
          alt="Sunlit modern university library atrium with geometric concrete stairs and deep navy railings"
          fallbackTitle="VidyaGuide AI"
          className="absolute inset-0 w-full h-full"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-[#172554]/90 via-[#172554]/30 to-transparent" />
        <div className="absolute bottom-0 inset-x-0 p-10 text-white space-y-3">
          <p className="text-xs font-medium text-[#2DD4BF]">Evidence-First Platform</p>
          <p className="font-display text-xl font-semibold leading-snug">
            Your academic profile, skill checks, and career artifacts remain strictly private to your student account.
          </p>
          <p className="text-xs text-slate-300">
            Protected with Supabase Auth and PostgreSQL Row Level Security.
          </p>
        </div>
      </aside>
    </div>
  );
}
