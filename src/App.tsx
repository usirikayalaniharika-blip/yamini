import { useEffect } from 'react';
import { ThemeProvider } from './context/ThemeContext.tsx';
import { AuthProvider, useAuth } from './context/AuthContext.tsx';
import { RouterProvider, useRouter } from './lib/router.tsx';
import { ProtectedRoute } from './components/ProtectedRoute.tsx';
import { LandingPage } from './pages/LandingPage.tsx';
import { LoginPage } from './pages/LoginPage.tsx';
import { SignupPage } from './pages/SignupPage.tsx';
import { ForgotPasswordPage } from './pages/ForgotPasswordPage.tsx';
import { ResetPasswordPage } from './pages/ResetPasswordPage.tsx';
import { DashboardPage } from './pages/DashboardPage.tsx';
import { ProfileSettingsPage } from './pages/ProfileSettingsPage.tsx';
import { DiagnosticsPage } from './pages/DiagnosticsPage.tsx';
import { ResumesPage } from './pages/ResumesPage.tsx';
import { AssessmentsPage } from './pages/AssessmentsPage.tsx';
import { CareersPage } from './pages/CareersPage.tsx';
import { RoadmapPage } from './pages/RoadmapPage.tsx';
import { MentorPage } from './pages/MentorPage.tsx';
import { CompanyFitPage } from './pages/CompanyFitPage.tsx';

function AppRoutes() {
  const { path, navigate } = useRouter();
  const { isPasswordRecovery } = useAuth();

  // Redirect automatically to /reset-password when Supabase emits PASSWORD_RECOVERY
  useEffect(() => {
    if (isPasswordRecovery && path !== '/reset-password') {
      navigate('/reset-password', { replace: true });
    }
  }, [isPasswordRecovery, path, navigate]);

  switch (path) {
    case '/login':
      return <LoginPage />;
    case '/signup':
      return <SignupPage />;
    case '/forgot-password':
      return <ForgotPasswordPage />;
    case '/reset-password':
      return <ResetPasswordPage />;
    case '/dashboard':
      return (
        <ProtectedRoute>
          <DashboardPage />
        </ProtectedRoute>
      );
    case '/profile':
      return (
        <ProtectedRoute>
          <ProfileSettingsPage />
        </ProtectedRoute>
      );
    case '/resumes':
      return (
        <ProtectedRoute>
          <ResumesPage />
        </ProtectedRoute>
      );
    case '/assessments':
      return (
        <ProtectedRoute>
          <AssessmentsPage />
        </ProtectedRoute>
      );
    case '/careers':
      return (
        <ProtectedRoute>
          <CareersPage />
        </ProtectedRoute>
      );
    case '/roadmap':
      return (
        <ProtectedRoute>
          <RoadmapPage />
        </ProtectedRoute>
      );
    case '/mentor':
      return (
        <ProtectedRoute>
          <MentorPage />
        </ProtectedRoute>
      );
    case '/company-fit':
      return (
        <ProtectedRoute>
          <CompanyFitPage />
        </ProtectedRoute>
      );
    case '/diagnostics':
      return (
        <ProtectedRoute>
          <DiagnosticsPage />
        </ProtectedRoute>
      );
    case '/':
    default:
      return <LandingPage />;
  }
}

export default function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <RouterProvider>
          <AppRoutes />
        </RouterProvider>
      </AuthProvider>
    </ThemeProvider>
  );
}
