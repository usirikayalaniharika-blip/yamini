import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react';
import type { Session, SupabaseClient, User } from '@supabase/supabase-js';
import type {
  PublicRuntimeConfig,
  StudentProfile,
  StudentProfileInput,
} from '../../shared/types.ts';
import { getSupabaseBrowserClient } from '../lib/supabase.ts';
import {
  ApiClientError,
  createStudentProfile,
  fetchStudentProfile,
  updateStudentProfile,
} from '../lib/api.ts';
import { clearAllAssessmentDrafts } from '../lib/assessmentPresentation.ts';

interface AuthContextValue {
  loading: boolean;
  config: PublicRuntimeConfig | null;
  supabaseConfigured: boolean;
  session: Session | null;
  user: User | null;
  profile: StudentProfile | null;
  profileLoading: boolean;
  profileError: string | null;
  profileErrorCode: string | null;
  isPasswordRecovery: boolean;
  configError: string | null;
  signUp: (
    data: StudentProfileInput & { email: string; password: string },
  ) => Promise<{ needsEmailConfirmation: boolean }>;
  signIn: (email: string, password: string) => Promise<void>;
  sendPasswordReset: (email: string) => Promise<void>;
  updatePassword: (newPassword: string) => Promise<void>;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  saveProfile: (input: StudentProfileInput) => Promise<StudentProfile>;
  clearPasswordRecovery: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function friendlyAuthMessage(message: string): string {
  const lower = message.toLowerCase();
  if (lower.includes('invalid login credentials')) {
    return 'Incorrect email or password. Please verify your credentials and try again.';
  }
  if (lower.includes('email not confirmed')) {
    return 'Please confirm your email address using the link we sent before signing in.';
  }
  if (lower.includes('user already registered') || lower.includes('already exists')) {
    return 'Unable to complete registration with that email. Try signing in or resetting your password.';
  }
  if (lower.includes('rate limit') || lower.includes('too many requests')) {
    return 'Too many attempts. Please wait a moment before trying again.';
  }
  return message;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [loading, setLoading] = useState(true);
  const [client, setClient] = useState<SupabaseClient | null>(null);
  const [config, setConfig] = useState<PublicRuntimeConfig | null>(null);
  const [configError, setConfigError] = useState<string | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<StudentProfile | null>(null);
  const [profileLoading, setProfileLoading] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [profileErrorCode, setProfileErrorCode] = useState<string | null>(null);
  const [isPasswordRecovery, setIsPasswordRecovery] = useState(false);

  const loadProfileForSession = useCallback(async (activeSession: Session | null) => {
    if (!activeSession?.access_token) {
      setProfile(null);
      setProfileError(null);
      setProfileErrorCode(null);
      return;
    }

    setProfileLoading(true);
    setProfileError(null);
    setProfileErrorCode(null);

    try {
      const loaded = await fetchStudentProfile(activeSession.access_token);
      setProfile(loaded);
    } catch (err) {
      if (err instanceof ApiClientError && err.code === 'SCHEMA_NOT_READY') {
        // Avoid firing a redundant POST when public.students does not exist yet (PGRST205)
        setProfile(null);
        setProfileErrorCode('SCHEMA_NOT_READY');
        setProfileError(err.message);
        return;
      }

      if (err instanceof ApiClientError && err.status === 404) {
        // Attempt auto-provisioning from authenticated user's signup metadata
        const meta = activeSession.user.user_metadata ?? {};
        if (meta.full_name && meta.college && meta.branch && meta.academic_year && meta.career_interest) {
          try {
            const created = await createStudentProfile(activeSession.access_token, {
              full_name: String(meta.full_name),
              college: String(meta.college),
              branch: String(meta.branch),
              academic_year: meta.academic_year,
              career_interest: String(meta.career_interest),
            });
            setProfile(created);
            setProfileError(null);
            setProfileErrorCode(null);
          } catch (provisionErr) {
            setProfile(null);
            setProfileErrorCode(
              provisionErr instanceof ApiClientError ? provisionErr.code : 'PROFILE_INIT_ERROR',
            );
            setProfileError(
              provisionErr instanceof Error
                ? provisionErr.message
                : 'Profile could not be initialized yet.',
            );
          }
        } else {
          setProfile(null);
          setProfileErrorCode('PROFILE_NOT_FOUND');
          setProfileError('Complete your student profile in Profile Settings.');
        }
      } else {
        setProfile(null);
        setProfileErrorCode(err instanceof ApiClientError ? err.code : 'PROFILE_FETCH_ERROR');
        setProfileError(
          err instanceof Error ? err.message : 'Unable to load your student profile.',
        );
      }
    } finally {
      setProfileLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    let unsubscribe: (() => void) | null = null;

    getSupabaseBrowserClient()
      .then(async ({ client: sb, config: runtimeConfig }) => {
        if (!active) return;
        setConfig(runtimeConfig);
        setClient(sb);

        if (!sb) {
          setLoading(false);
          return;
        }

        const { data } = await sb.auth.getSession();
        if (!active) return;
        setSession(data.session ?? null);
        await loadProfileForSession(data.session ?? null);

        const { data: listener } = sb.auth.onAuthStateChange((event, nextSession) => {
          if (!active) return;
          setSession(nextSession ?? null);
          if (event === 'PASSWORD_RECOVERY') {
            setIsPasswordRecovery(true);
          }
          if (event === 'SIGNED_OUT') {
            clearAllAssessmentDrafts();
            setProfile(null);
            setProfileError(null);
            setProfileErrorCode(null);
            setIsPasswordRecovery(false);
            return;
          }
          if (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED' || event === 'USER_UPDATED') {
            void loadProfileForSession(nextSession ?? null);
          }
        });

        unsubscribe = () => listener.subscription.unsubscribe();
        setLoading(false);
      })
      .catch((err) => {
        if (!active) return;
        setConfigError(err instanceof Error ? err.message : 'Failed to initialize platform configuration.');
        setLoading(false);
      });

    return () => {
      active = false;
      if (unsubscribe) unsubscribe();
    };
  }, [loadProfileForSession]);

  const signUp = useCallback(
    async (data: StudentProfileInput & { email: string; password: string }) => {
      if (!client || !config?.supabaseConfigured) {
        throw new Error(
          'Supabase authentication is not configured yet. Add SUPABASE_URL and SUPABASE_ANON_KEY in Settings > Secrets.',
        );
      }

      const redirectBase = config.appUrl || window.location.origin;
      const { data: authData, error } = await client.auth.signUp({
        email: data.email.trim().toLowerCase(),
        password: data.password,
        options: {
          emailRedirectTo: `${redirectBase}/dashboard`,
          data: {
            full_name: data.full_name.trim(),
            college: data.college.trim(),
            branch: data.branch.trim(),
            academic_year: data.academic_year,
            career_interest: data.career_interest.trim(),
          },
        },
      });

      if (error) {
        throw new Error(friendlyAuthMessage(error.message));
      }

      if (authData.session?.access_token) {
        setSession(authData.session);
        // Ensure student profile row is created under RLS using auth.uid() as id
        try {
          const createdProfile = await createStudentProfile(authData.session.access_token, {
            full_name: data.full_name.trim(),
            college: data.college.trim(),
            branch: data.branch.trim(),
            academic_year: data.academic_year,
            career_interest: data.career_interest.trim(),
          });
          setProfile(createdProfile);
          setProfileError(null);
          setProfileErrorCode(null);
        } catch (profileErr) {
          if (profileErr instanceof ApiClientError && profileErr.code === 'SCHEMA_NOT_READY') {
            setProfile(null);
            setProfileErrorCode('SCHEMA_NOT_READY');
            setProfileError(profileErr.message);
            return { needsEmailConfirmation: false };
          }
          throw profileErr;
        }
        return { needsEmailConfirmation: false };
      }

      return { needsEmailConfirmation: true };
    },
    [client, config],
  );

  const signIn = useCallback(
    async (email: string, password: string) => {
      if (!client) {
        throw new Error(
          'Supabase authentication is not configured yet. Add SUPABASE_URL and SUPABASE_ANON_KEY in Settings > Secrets.',
        );
      }

      const { data, error } = await client.auth.signInWithPassword({
        email: email.trim().toLowerCase(),
        password,
      });

      if (error) {
        throw new Error(friendlyAuthMessage(error.message));
      }

      setSession(data.session ?? null);
    },
    [client],
  );

  const sendPasswordReset = useCallback(
    async (email: string) => {
      if (!client || !config) {
        throw new Error(
          'Supabase authentication is not configured yet. Add SUPABASE_URL and SUPABASE_ANON_KEY in Settings > Secrets.',
        );
      }

      const redirectBase = config.appUrl || window.location.origin;
      // Intentionally ignore account-existence errors to prevent email enumeration
      const { error } = await client.auth.resetPasswordForEmail(email.trim().toLowerCase(), {
        redirectTo: `${redirectBase}/reset-password`,
      });

      if (error && error.status === 429) {
        throw new Error('Too many password reset requests. Please wait a few minutes and try again.');
      }
    },
    [client, config],
  );

  const updatePassword = useCallback(
    async (newPassword: string) => {
      if (!client) {
        throw new Error('Authentication service is unavailable.');
      }
      const { error } = await client.auth.updateUser({ password: newPassword });
      if (error) {
        throw new Error(friendlyAuthMessage(error.message));
      }
      setIsPasswordRecovery(false);
    },
    [client],
  );

  const signOut = useCallback(async () => {
    clearAllAssessmentDrafts();
    if (client) {
      await client.auth.signOut();
    }
    setSession(null);
    setProfile(null);
    setProfileError(null);
    setProfileErrorCode(null);
    setIsPasswordRecovery(false);
  }, [client]);

  const refreshProfile = useCallback(async () => {
    await loadProfileForSession(session);
  }, [loadProfileForSession, session]);

  const saveProfile = useCallback(
    async (input: StudentProfileInput): Promise<StudentProfile> => {
      if (!session?.access_token) {
        throw new Error('Please sign in to save your profile.');
      }
      const saved = profile
        ? await updateStudentProfile(session.access_token, input)
        : await createStudentProfile(session.access_token, input);
      setProfile(saved);
      setProfileError(null);
      setProfileErrorCode(null);
      return saved;
    },
    [profile, session],
  );

  return (
    <AuthContext.Provider
      value={{
        loading,
        config,
        supabaseConfigured: Boolean(config?.supabaseConfigured),
        session,
        user: session?.user ?? null,
        profile,
        profileLoading,
        profileError,
        profileErrorCode,
        isPasswordRecovery,
        configError,
        signUp,
        signIn,
        sendPasswordReset,
        updatePassword,
        signOut,
        refreshProfile,
        saveProfile,
        clearPasswordRecovery: () => setIsPasswordRecovery(false),
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
