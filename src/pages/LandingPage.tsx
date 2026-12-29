import { ArrowRight, CheckCircle2, Lock, ShieldCheck, Layers } from 'lucide-react';
import { CAREER_MODULES } from '../../shared/types.ts';
import { Link } from '../lib/router.tsx';
import { useAuth } from '../context/AuthContext.tsx';
import { Navbar } from '../components/Navbar.tsx';
import { MediaFrame } from '../components/MediaFrame.tsx';
import { BrandMark } from '../components/BrandMark.tsx';
import { ThemeToggle } from '../components/ThemeToggle.tsx';

const HERO_IMAGE = '/src/assets/images/hero_campus_studio_1798498232562.jpg';
const EVIDENCE_IMAGE = '/src/assets/images/evidence_workspace_1798498234011.jpg';

const EVIDENCE_DIMENSIONS = [
  {
    name: 'Resume Document Structure',
    module: 'Module 01',
    status: 'Awaiting upload in Phase 2',
  },
  {
    name: 'Verified Skill Diagnostics',
    module: 'Module 02',
    status: 'No diagnostic attempts recorded',
  },
  {
    name: 'Career Track Alignment',
    module: 'Module 03',
    status: 'Evaluated after profile & skill inputs',
  },
  {
    name: 'Learning Roadmap Artifacts',
    module: 'Module 04',
    status: 'Unlocked once skill gaps are mapped',
  },
  {
    name: 'Role Criteria Fit Matrix',
    module: 'Module 06',
    status: 'Requires real role descriptions',
  },
];

export function LandingPage() {
  const { user } = useAuth();

  return (
    <div className="min-h-screen flex flex-col bg-[#F8FAFC] dark:bg-[#0B1224] text-[#172554] dark:text-[#F1F5F9]">
      <Navbar />

      <main className="flex-1">
        {/* Hero Section */}
        <section className="max-w-7xl mx-auto px-5 sm:px-8 pt-12 pb-16 lg:pt-20 lg:pb-24">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-stretch">
            <div className="lg:col-span-6 flex flex-col justify-between gap-8">
              <div className="space-y-6">
                <p className="text-sm font-medium text-[#6D5AE6] dark:text-[#A598FF]">
                  Built by Team PathMakers
                </p>
                <h1 className="font-display text-[clamp(2.25rem,4vw,3.5rem)] leading-[1.08] font-bold tracking-tight text-[#172554] dark:text-white">
                  Career guidance built on student evidence, not guesswork.
                </h1>
                <p className="text-base sm:text-lg leading-relaxed text-[#334155] dark:text-slate-300 max-w-xl">
                  VidyaGuide AI is a structured career readiness platform for university students. It connects your resume, verified skill assessments, learning roadmap, and role fit criteria inside one private student workspace.
                </p>
              </div>

              <div className="space-y-6">
                <div className="flex flex-wrap items-center gap-4">
                  <Link
                    to={user ? '/dashboard' : '/signup'}
                    className="inline-flex items-center justify-center gap-2 min-h-[48px] px-7 py-3 rounded-lg bg-[#6D5AE6] hover:bg-[#5B48D6] text-white text-sm font-semibold transition-colors whitespace-nowrap shrink-0"
                  >
                    <span>{user ? 'Open Student Dashboard' : 'Create Student Account'}</span>
                    <ArrowRight className="w-4 h-4" aria-hidden="true" />
                  </Link>
                  {!user && (
                    <Link
                      to="/login"
                      className="inline-flex items-center justify-center min-h-[48px] px-6 py-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-[#172554] dark:text-slate-100 text-sm font-semibold transition-colors whitespace-nowrap shrink-0"
                    >
                      Sign In
                    </Link>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#334155] dark:text-slate-400">
                  <span>Phase 1 Foundation</span>
                  <span aria-hidden="true">·</span>
                  <span>Private Row Level Security</span>
                  <span aria-hidden="true">·</span>
                  <span>Server-side AI integration</span>
                </div>
              </div>
            </div>

            <div className="lg:col-span-6">
              <MediaFrame
                src={HERO_IMAGE}
                alt="University students studying and preparing career portfolios in a sunlit architectural studio"
                fallbackTitle="VidyaGuide AI Career Studio"
                className="w-full h-72 sm:h-96 lg:h-full lg:min-h-[420px] rounded-xl border border-slate-200/80 dark:border-slate-800"
              />
            </div>
          </div>

          {/* Full-width foundation summary strip below hero */}
          <div className="mt-14 pt-8 border-t border-slate-200 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-8">
            <div className="space-y-1.5">
              <p className="font-mono text-sm font-medium text-[#172554] dark:text-white tabular-nums">
                6 Modules
              </p>
              <p className="text-sm text-[#334155] dark:text-slate-400 leading-relaxed">
                Planned sequentially from resume structure to role fit comparison.
              </p>
            </div>
            <div className="space-y-1.5">
              <p className="font-mono text-sm font-medium text-[#172554] dark:text-white tabular-nums">
                0 Fake Metrics
              </p>
              <p className="text-sm text-[#334155] dark:text-slate-400 leading-relaxed">
                Dashboards display honest empty states until real assessments run.
              </p>
            </div>
            <div className="space-y-1.5">
              <p className="font-mono text-sm font-medium text-[#172554] dark:text-white">
                Supabase RLS
              </p>
              <p className="text-sm text-[#334155] dark:text-slate-400 leading-relaxed">
                Each student profile is strictly isolated to its own authenticated UUID.
              </p>
            </div>
            <div className="space-y-1.5">
              <p className="font-mono text-sm font-medium text-[#172554] dark:text-white">
                Server-Side AI
              </p>
              <p className="text-sm text-[#334155] dark:text-slate-400 leading-relaxed">
                Gemini keys stay on the backend with timeouts, retries, and input guards.
              </p>
            </div>
          </div>
        </section>

        {/* Project Introduction */}
        <section
          id="overview"
          className="border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A]"
        >
          <div className="max-w-7xl mx-auto px-5 sm:px-8 py-16 lg:py-24">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-16 items-start">
              <div className="lg:col-span-5 space-y-4">
                <p className="text-xs font-medium text-[#14B8A6] dark:text-[#2DD4BF]">
                  Why VidyaGuide AI
                </p>
                <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#172554] dark:text-white">
                  Replace vague career advice with traceable student progress.
                </h2>
              </div>
              <div className="lg:col-span-7 space-y-5 text-base leading-relaxed text-[#334155] dark:text-slate-300">
                <p>
                  Students often receive generic checklists, inflated compatibility percentages, or unverified job recommendations disconnected from what they have actually built. VidyaGuide AI takes a disciplined alternative: every recommendation must point back to a real document, skill check, or project artifact in the student’s record.
                </p>
                <p>
                  This Phase 1 release establishes the reliable engineering foundation—account authentication, isolated student profile storage in Supabase PostgreSQL, and a secure server-side Gemini integration—so each of the six intelligence modules ships on top of verified infrastructure rather than mock interfaces.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Six Modules Overview — Asymmetric Bento Layout */}
        <section id="modules" className="max-w-7xl mx-auto px-5 sm:px-8 py-16 lg:py-24">
          <div className="max-w-2xl space-y-3 mb-12">
            <p className="text-xs font-medium text-[#6D5AE6] dark:text-[#A598FF]">
              Platform Architecture
            </p>
            <h2 className="font-display text-2xl sm:text-4xl font-bold tracking-tight text-[#172554] dark:text-white">
              Six connected modules built in phased releases.
            </h2>
            <p className="text-base text-[#334155] dark:text-slate-300 leading-relaxed">
              Each module feeds verified output into your Career Readiness Evidence Tracker. Modules appear as Coming Soon inside the dashboard until their live analysis engine ships.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {CAREER_MODULES.map((mod, index) => {
              const isWide = index === 0 || index === 5;
              return (
                <article
                  key={mod.id}
                  className={`flex flex-col justify-between p-6 sm:p-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] transition-colors hover:border-[#6D5AE6]/50 dark:hover:border-[#6D5AE6]/60 ${
                    isWide ? 'lg:col-span-2' : 'lg:col-span-1'
                  }`}
                >
                  <div className="space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#334155] dark:text-slate-400">
                      <span className="font-mono font-medium text-[#172554] dark:text-slate-200 tabular-nums">
                        {mod.number}. {mod.evidenceCategory}
                      </span>
                      <span className="text-[#B45309] dark:text-[#FBBF24] font-medium">
                        {mod.phase}
                      </span>
                    </div>

                    <h3 className="font-display text-xl font-semibold tracking-tight text-[#172554] dark:text-white">
                      {mod.title}
                    </h3>
                    <p className="text-sm sm:text-[15px] leading-relaxed text-[#334155] dark:text-slate-300 max-w-2xl">
                      {mod.summary}
                    </p>
                  </div>

                  <div className="mt-6 pt-4 border-t border-slate-100 dark:border-slate-800/80 text-xs text-[#334155] dark:text-slate-400">
                    <span className="font-medium text-[#172554] dark:text-slate-200">Planned output:</span>{' '}
                    {mod.deliverable}
                  </div>
                </article>
              );
            })}
          </div>
        </section>

        {/* Career Readiness Evidence Tracker Introduction */}
        <section
          id="evidence"
          className="border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A]"
        >
          <div className="max-w-7xl mx-auto px-5 sm:px-8 py-16 lg:py-24">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-14 items-stretch">
              <div className="lg:col-span-5 flex flex-col gap-6">
                <div className="space-y-3">
                  <p className="text-xs font-medium text-[#14B8A6] dark:text-[#2DD4BF]">
                    Evidence-First Tracking
                  </p>
                  <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#172554] dark:text-white">
                    Career Readiness Evidence Tracker
                  </h2>
                  <p className="text-sm sm:text-base text-[#334155] dark:text-slate-300 leading-relaxed">
                    Instead of inventing arbitrary readiness scores on day one, the tracker records five concrete categories of proof as you complete modules. Nothing is marked verified until backing evidence exists.
                  </p>
                </div>

                <MediaFrame
                  src={EVIDENCE_IMAGE}
                  alt="Minimalist engineering student desk with navy laptop, linen portfolio notebook, and brass drafting triangle"
                  fallbackTitle="Evidence Portfolio Workspace"
                  className="w-full h-64 sm:h-72 lg:flex-1 rounded-xl border border-slate-200 dark:border-slate-800"
                />
              </div>

              <div className="lg:col-span-7 flex flex-col justify-center">
                <div className="border-t border-slate-200 dark:border-slate-800 divide-y divide-slate-200 dark:divide-slate-800">
                  {EVIDENCE_DIMENSIONS.map((row) => (
                    <div
                      key={row.name}
                      className="py-5 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                    >
                      <div className="space-y-1">
                        <p className="font-display text-base font-semibold text-[#172554] dark:text-white">
                          {row.name}
                        </p>
                        <p className="text-xs text-[#334155] dark:text-slate-400">
                          Fed by {row.module}
                        </p>
                      </div>
                      <p className="text-xs font-mono text-[#334155] dark:text-slate-400 sm:text-right">
                        {row.status}
                      </p>
                    </div>
                  ))}
                </div>
                <p className="mt-6 text-xs text-[#334155] dark:text-slate-400 leading-relaxed">
                  No fabricated company recommendations, sample candidate scores, or fictional job vacancies are displayed anywhere in this platform.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Security & Architecture Foundation */}
        <section id="security" className="max-w-7xl mx-auto px-5 sm:px-8 py-16 lg:py-24">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-start">
            <div className="lg:col-span-4 space-y-3">
              <p className="text-xs font-medium text-[#6D5AE6] dark:text-[#A598FF]">
                Phase 1 Foundation
              </p>
              <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#172554] dark:text-white">
                Engineered for privacy from the first migration.
              </h2>
              <p className="text-sm text-[#334155] dark:text-slate-300 leading-relaxed">
                Student career records contain personal academic details. Our backend enforces isolation and credential boundaries at every layer.
              </p>
            </div>

            <div className="lg:col-span-8 grid grid-cols-1 sm:grid-cols-2 gap-8">
              <div className="space-y-2.5">
                <ShieldCheck className="w-5 h-5 text-[#14B8A6]" aria-hidden="true" />
                <h3 className="font-display text-base font-semibold text-[#172554] dark:text-white">
                  Supabase Auth &amp; Row Level Security
                </h3>
                <p className="text-sm text-[#334155] dark:text-slate-300 leading-relaxed">
                  Passwords are handled strictly by Supabase Auth. Student rows reference auth.users UUIDs and enforce SELECT, INSERT, and UPDATE policies scoped to auth.uid().
                </p>
              </div>

              <div className="space-y-2.5">
                <Lock className="w-5 h-5 text-[#6D5AE6]" aria-hidden="true" />
                <h3 className="font-display text-base font-semibold text-[#172554] dark:text-white">
                  Server-Only Gemini Credentials
                </h3>
                <p className="text-sm text-[#334155] dark:text-slate-300 leading-relaxed">
                  GEMINI_API_KEY and optional service-role credentials remain strictly on the Express backend. Requests enforce timeouts, controlled retries, and rate limits.
                </p>
              </div>

              <div className="space-y-2.5">
                <Layers className="w-5 h-5 text-[#172554] dark:text-slate-200" aria-hidden="true" />
                <h3 className="font-display text-base font-semibold text-[#172554] dark:text-white">
                  Prompt-Injection Boundaries
                </h3>
                <p className="text-sm text-[#334155] dark:text-slate-300 leading-relaxed">
                  Uploaded resumes and student inputs are wrapped as untrusted data inside delimited boundaries so untrusted text cannot override system rules.
                </p>
              </div>

              <div className="space-y-2.5">
                <CheckCircle2 className="w-5 h-5 text-[#14B8A6]" aria-hidden="true" />
                <h3 className="font-display text-base font-semibold text-[#172554] dark:text-white">
                  Input Validation &amp; Origin Controls
                </h3>
                <p className="text-sm text-[#334155] dark:text-slate-300 leading-relaxed">
                  Both client forms and backend API endpoints validate input schemas, sanitize control characters, restrict CORS origins, and avoid leaking personal data in logs.
                </p>
              </div>
            </div>
          </div>

          {/* Closing Conversion Block */}
          <div className="mt-16 p-8 sm:p-10 rounded-xl bg-[#172554] text-white flex flex-col md:flex-row md:items-center justify-between gap-6">
            <div className="space-y-2 max-w-xl">
              <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight">
                Start your VidyaGuide AI profile.
              </h2>
              <p className="text-sm sm:text-base text-slate-300 leading-relaxed">
                Create your student account to access your private dashboard, verify backend connectivity, and prepare for Phase 2 modules.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3 shrink-0">
              <Link
                to={user ? '/dashboard' : '/signup'}
                className="inline-flex items-center justify-center min-h-[44px] px-6 py-2.5 rounded-lg bg-[#6D5AE6] hover:bg-[#5B48D6] text-white text-sm font-semibold transition-colors whitespace-nowrap"
              >
                {user ? 'Go to Dashboard' : 'Create Account'}
              </Link>
              {!user && (
                <Link
                  to="/login"
                  className="inline-flex items-center justify-center min-h-[44px] px-6 py-2.5 rounded-lg border border-white/25 hover:bg-white/10 text-white text-sm font-semibold transition-colors whitespace-nowrap"
                >
                  Sign In
                </Link>
              )}
            </div>
          </div>
        </section>
      </main>

      {/* Quiet Footer */}
      <footer className="border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1224]">
        <div className="max-w-7xl mx-auto px-5 sm:px-8 py-10 flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
          <div className="space-y-2">
            <BrandMark />
            <p className="text-xs text-[#334155] dark:text-slate-400">
              Developed by Team PathMakers · Phase 1 Project Foundation
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-6 text-sm text-[#334155] dark:text-slate-400">
            <a href="#overview" className="hover:text-[#172554] dark:hover:text-white transition-colors">
              Overview
            </a>
            <a href="#modules" className="hover:text-[#172554] dark:hover:text-white transition-colors">
              Modules
            </a>
            <a href="#evidence" className="hover:text-[#172554] dark:hover:text-white transition-colors">
              Evidence Tracker
            </a>
            <Link to="/login" className="hover:text-[#172554] dark:hover:text-white transition-colors">
              Sign In
            </Link>
            <ThemeToggle />
          </div>
        </div>
      </footer>
    </div>
  );
}
