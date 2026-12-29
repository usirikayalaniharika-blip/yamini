import { useState, type ReactNode } from 'react';
import {
  Activity,
  Building2,
  ClipboardCheck,
  Compass,
  FileText,
  LayoutDashboard,
  LogOut,
  Map,
  Menu,
  MessageSquare,
  UserCog,
  X,
} from 'lucide-react';
import { Link, useRouter } from '../lib/router.tsx';
import { useAuth } from '../context/AuthContext.tsx';
import { BrandMark } from './BrandMark.tsx';
import { ThemeToggle } from './ThemeToggle.tsx';

interface DashboardShellProps {
  title: string;
  breadcrumb: string;
  children: ReactNode;
}

const NAV_ITEMS = [
  { to: '/dashboard', label: 'Overview', icon: LayoutDashboard },
  { to: '/resumes', label: 'Resumes', icon: FileText },
  { to: '/assessments', label: 'Skill Assessments', icon: ClipboardCheck },
  { to: '/careers', label: 'Career Paths', icon: Compass },
  { to: '/roadmap', label: 'Learning Roadmap', icon: Map },
  { to: '/mentor', label: 'AI Mentor', icon: MessageSquare },
  { to: '/company-fit', label: 'Company Fit', icon: Building2 },
  { to: '/profile', label: 'Profile Settings', icon: UserCog },
  { to: '/diagnostics', label: 'Connectivity Test', icon: Activity },
];

export function DashboardShell({ title, breadcrumb, children }: DashboardShellProps) {
  const { path, navigate } = useRouter();
  const { profile, user, signOut } = useAuth();
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const displayName =
    profile?.full_name ||
    (user?.user_metadata?.full_name as string | undefined) ||
    user?.email ||
    'Student';

  const initials = displayName
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('');

  const handleLogout = async () => {
    await signOut();
    navigate('/', { replace: true });
  };

  return (
    <div className="min-h-screen flex bg-[#F8FAFC] dark:bg-[#0B1224] text-[#172554] dark:text-[#F1F5F9]">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:shrink-0 border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A]">
        <div className="h-16 px-6 flex items-center border-b border-slate-200 dark:border-slate-800">
          <Link to="/">
            <BrandMark />
          </Link>
        </div>

        <nav aria-label="Dashboard navigation" className="flex-1 p-4 space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = path === item.to;
            return (
              <Link
                key={item.to}
                to={item.to}
                className={`flex items-center gap-3 min-h-[42px] px-3.5 py-2 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-[#6D5AE6]/10 text-[#6D5AE6] dark:bg-[#6D5AE6]/20 dark:text-[#C4BAFF]'
                    : 'text-[#334155] dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/80 hover:text-[#172554] dark:hover:text-white'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
          <div className="flex items-center gap-3 px-2 py-1">
            <div
              aria-hidden="true"
              className="w-9 h-9 rounded-lg bg-[#172554] dark:bg-[#6D5AE6] text-white text-xs font-semibold flex items-center justify-center shrink-0"
            >
              {initials || 'ST'}
            </div>
            <div className="min-w-0">
              <p className="text-sm font-medium text-[#172554] dark:text-white truncate">
                {displayName}
              </p>
              <p className="text-xs text-[#334155] dark:text-slate-400 truncate">
                {profile?.academic_year ?? 'Student account'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleLogout}
            className="w-full flex items-center justify-center gap-2 min-h-[40px] px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-[#334155] dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Sign out</span>
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {sidebarOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-[#172554]/50 backdrop-blur-xs"
            onClick={() => setSidebarOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative z-10 w-72 max-w-[85vw] flex flex-col bg-white dark:bg-[#0F172A] border-r border-slate-200 dark:border-slate-800">
            <div className="h-16 px-5 flex items-center justify-between border-b border-slate-200 dark:border-slate-800">
              <Link to="/" onClick={() => setSidebarOpen(false)}>
                <BrandMark />
              </Link>
              <button
                type="button"
                onClick={() => setSidebarOpen(false)}
                aria-label="Close sidebar"
                className="inline-flex items-center justify-center w-10 h-10 rounded-lg text-[#334155] dark:text-slate-300 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <nav className="flex-1 p-4 space-y-1">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = path === item.to;
                return (
                  <Link
                    key={item.to}
                    to={item.to}
                    onClick={() => setSidebarOpen(false)}
                    className={`flex items-center gap-3 min-h-[44px] px-3.5 py-2.5 rounded-lg text-sm font-medium ${
                      active
                        ? 'bg-[#6D5AE6]/10 text-[#6D5AE6] dark:bg-[#6D5AE6]/20 dark:text-[#C4BAFF]'
                        : 'text-[#334155] dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>{item.label}</span>
                  </Link>
                );
              })}
            </nav>

            <div className="p-4 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
              <ThemeToggle showLabel className="w-full" />
              <button
                type="button"
                onClick={handleLogout}
                className="w-full flex items-center justify-center gap-2 min-h-[42px] px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-[#334155] dark:text-slate-200 cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Sign out</span>
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="sticky top-0 z-30 h-16 px-5 sm:px-8 border-b border-slate-200 dark:border-slate-800 bg-[#F8FAFC]/90 dark:bg-[#0B1224]/90 backdrop-blur-md flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden inline-flex items-center justify-center w-10 h-10 rounded-lg border border-slate-200 dark:border-slate-700 text-[#172554] dark:text-slate-200 cursor-pointer shrink-0"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <p className="text-xs text-[#334155] dark:text-slate-400 truncate">
                Workspace / {breadcrumb}
              </p>
              <h1 className="font-display text-base sm:text-lg font-semibold text-[#172554] dark:text-white truncate">
                {title}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <ThemeToggle />
            <Link
              to="/profile"
              className="hidden sm:inline-flex items-center justify-center min-h-[40px] px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-[#172554] dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
            >
              Profile
            </Link>
          </div>
        </header>

        <main className="flex-1 p-5 sm:p-8 max-w-6xl w-full mx-auto">{children}</main>
      </div>
    </div>
  );
}
