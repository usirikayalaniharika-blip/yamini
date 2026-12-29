import { useState } from 'react';
import { Menu, X } from 'lucide-react';
import { Link } from '../lib/router.tsx';
import { useAuth } from '../context/AuthContext.tsx';
import { BrandMark } from './BrandMark.tsx';
import { ThemeToggle } from './ThemeToggle.tsx';

export function Navbar() {
  const { user } = useAuth();
  const [menuOpen, setMenuOpen] = useState(false);

  const navLinks = [
    { href: '#overview', label: 'Overview' },
    { href: '#modules', label: 'Modules' },
    { href: '#evidence', label: 'Evidence' },
    { href: '#security', label: 'Architecture' },
  ];

  return (
    <header className="sticky top-0 z-40 border-b border-slate-200/80 dark:border-slate-800 bg-[#F8FAFC]/90 dark:bg-[#0B1224]/90 backdrop-blur-md">
      <div className="max-w-7xl mx-auto px-5 sm:px-8 h-16 flex items-center justify-between gap-8">
        {/* Zone 1: Single-line Brand wordmark */}
        <Link to="/" className="shrink-0 whitespace-nowrap focus-visible:rounded-md">
          <BrandMark />
        </Link>

        {/* Zone 2: Concise single-line navigation links */}
        <nav
          aria-label="Primary"
          className="hidden md:flex items-center gap-7 text-sm font-medium text-[#334155] dark:text-slate-300"
        >
          {navLinks.map((item) => (
            <a
              key={item.href}
              href={item.href}
              className="whitespace-nowrap shrink-0 hover:text-[#172554] dark:hover:text-white transition-colors underline-offset-4 hover:underline"
            >
              {item.label}
            </a>
          ))}
        </nav>

        {/* Zone 3: Primary action zone */}
        <div className="hidden md:flex items-center gap-4 shrink-0">
          {user ? (
            <Link
              to="/dashboard"
              className="inline-flex items-center justify-center min-h-[40px] px-5 py-2 rounded-lg bg-[#6D5AE6] hover:bg-[#5B48D6] text-white text-sm font-semibold transition-colors whitespace-nowrap shrink-0"
            >
              Open Dashboard
            </Link>
          ) : (
            <>
              <Link
                to="/login"
                className="text-sm font-medium text-[#172554] dark:text-slate-200 hover:text-[#6D5AE6] dark:hover:text-[#A598FF] transition-colors whitespace-nowrap shrink-0"
              >
                Sign In
              </Link>
              <Link
                to="/signup"
                className="inline-flex items-center justify-center min-h-[40px] px-5 py-2 rounded-lg bg-[#172554] dark:bg-[#6D5AE6] hover:bg-[#1E3A8A] dark:hover:bg-[#5B48D6] text-white text-sm font-semibold transition-colors whitespace-nowrap shrink-0"
              >
                Create Account
              </Link>
            </>
          )}
        </div>

        {/* Mobile menu toggle */}
        <button
          type="button"
          onClick={() => setMenuOpen((prev) => !prev)}
          aria-expanded={menuOpen}
          aria-controls="mobile-nav"
          aria-label={menuOpen ? 'Close navigation menu' : 'Open navigation menu'}
          className="md:hidden inline-flex items-center justify-center w-11 h-11 rounded-lg border border-slate-200 dark:border-slate-700 text-[#172554] dark:text-slate-200 cursor-pointer"
        >
          {menuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
        </button>
      </div>

      {/* Mobile slide-down menu */}
      {menuOpen && (
        <div
          id="mobile-nav"
          className="md:hidden border-t border-slate-200 dark:border-slate-800 bg-[#F8FAFC] dark:bg-[#0B1224] px-5 py-5 space-y-5"
        >
          <nav aria-label="Mobile" className="flex flex-col space-y-3">
            {navLinks.map((item) => (
              <a
                key={item.href}
                href={item.href}
                onClick={() => setMenuOpen(false)}
                className="py-2 text-base font-medium text-[#172554] dark:text-slate-200 border-b border-slate-200/70 dark:border-slate-800"
              >
                {item.label}
              </a>
            ))}
          </nav>

          <div className="flex flex-col gap-3">
            {user ? (
              <Link
                to="/dashboard"
                onClick={() => setMenuOpen(false)}
                className="inline-flex items-center justify-center min-h-[44px] px-5 py-2.5 rounded-lg bg-[#6D5AE6] text-white text-sm font-semibold"
              >
                Open Dashboard
              </Link>
            ) : (
              <>
                <Link
                  to="/signup"
                  onClick={() => setMenuOpen(false)}
                  className="inline-flex items-center justify-center min-h-[44px] px-5 py-2.5 rounded-lg bg-[#172554] dark:bg-[#6D5AE6] text-white text-sm font-semibold"
                >
                  Create Account
                </Link>
                <Link
                  to="/login"
                  onClick={() => setMenuOpen(false)}
                  className="inline-flex items-center justify-center min-h-[44px] px-5 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 text-[#172554] dark:text-slate-100 text-sm font-semibold"
                >
                  Sign In
                </Link>
              </>
            )}
            <ThemeToggle showLabel className="w-full" />
          </div>
        </div>
      )}
    </header>
  );
}
