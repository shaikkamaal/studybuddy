import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import api, { ApiError } from '../lib/api';
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import type { Profile, User } from '../lib/types';

// Dual-mode auth. When Supabase is configured (VITE_SUPABASE_URL/ANON_KEY set),
// sign-up / sign-in / recovery are handled by Supabase Auth and the session is
// the browser client's own. When it is not configured, the original cookie-JWT
// flow against the Express backend is used instead (local dev / fallback).
// Either way, the app's /api/auth/me is the source of truth for the *app*
// profile (onboarding state) — the backend accepts Supabase bearer tokens too.

interface AuthState {
  user: User | null;
  profile: Profile | null;
  loading: boolean;
  onboardingCompleted: boolean;
  authMode: 'supabase' | 'legacy';
  login: (email: string, password: string) => Promise<{ onboardingCompleted: boolean }>;
  register: (name: string, email: string, password: string) => Promise<{ pendingConfirmation: boolean }>;
  logout: () => Promise<void>;
  refresh: () => Promise<void>;
  setProfile: (p: Profile | null) => void;
}

const AuthContext = createContext<AuthState | null>(null);
const authMode: AuthState['authMode'] = isSupabaseConfigured ? 'supabase' : 'legacy';

// Map Supabase Auth errors onto the same ApiError shape the pages already render.
const supaError = (fallback: string, err: { message?: string } | null): ApiError => {
  const msg = (err?.message || '').trim();
  if (/email not confirmed/i.test(msg)) {
    return new ApiError(403, 'EMAIL_NOT_CONFIRMED', 'Please confirm your email first — check your inbox for the verification link we sent you.');
  }
  if (/invalid login credentials/i.test(msg)) {
    return new ApiError(401, 'BAD_CREDENTIALS', 'Incorrect email or password.');
  }
  if (/user already registered/i.test(msg)) {
    return new ApiError(409, 'EMAIL_TAKEN', 'An account with this email already exists. Try logging in instead.');
  }
  if (/password should be at least/i.test(msg)) {
    return new ApiError(400, 'WEAK_PASSWORD', 'Your password is too short — use at least 6 characters (8+ recommended).');
  }
  return new ApiError(400, 'AUTH', msg || fallback);
};

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);

  // Ask the backend for the app-level profile. Relies on api.ts attaching the
  // Supabase bearer token automatically (or the legacy cookie in fallback mode).
  const refresh = useCallback(async () => {
    try {
      const data = await api<{ user: User; profile: Profile }>('/auth/me');
      setUser(data.user);
      setProfile(data.profile);
    } catch {
      setUser(null);
      setProfile(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!isSupabaseConfigured || !supabase) {
      void refresh();
      return;
    }
    let active = true;
    supabase.auth.getSession().then(({ data }) => {
      if (!active) return;
      if (data.session) void refresh(); else setLoading(false);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      if (!active) return;
      if (event === 'SIGNED_OUT' || !session) {
        setUser(null);
        setProfile(null);
        setLoading(false);
      } else if (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED' || event === 'USER_UPDATED') {
        void refresh();
      }
    });
    return () => { active = false; sub.subscription.unsubscribe(); };
  }, [refresh]);

  const login = useCallback(async (email: string, password: string) => {
    if (isSupabaseConfigured && supabase) {
      const { error } = await supabase.auth.signInWithPassword({ email: email.trim().toLowerCase(), password });
      if (error) throw supaError('Could not log you in. Please try again.', error);
      const data = await api<{ user: User; profile: Profile }>('/auth/me');
      setUser(data.user);
      setProfile(data.profile);
      return { onboardingCompleted: Boolean(data.profile?.onboarding_completed) };
    }
    const data = await api<{ user: User; onboardingCompleted: boolean }>('/auth/login', { method: 'POST', body: { email, password } });
    setUser(data.user);
    await refresh();
    return { onboardingCompleted: data.onboardingCompleted };
  }, [refresh]);

  const register = useCallback(async (name: string, email: string, password: string) => {
    if (isSupabaseConfigured && supabase) {
      const fullName = name.trim();
      const { data, error } = await supabase.auth.signUp({
        email: email.trim().toLowerCase(),
        password,
        options: { data: { full_name: fullName } },  // picked up by the handle_new_user trigger
      });
      if (error) throw supaError('Could not create your account. Please try again.', error);
      // Email confirmation is enabled on this project: signUp returns a user but
      // no session until the student clicks the link in their inbox.
      if (!data.session) return { pendingConfirmation: true };
      await refresh();
      return { pendingConfirmation: false };
    }
    const data = await api<{ user: User; onboardingCompleted: boolean }>('/auth/register', { method: 'POST', body: { name, email, password } });
    setUser(data.user);
    await refresh();
    return { pendingConfirmation: false };
  }, [refresh]);

  const logout = useCallback(async () => {
    if (isSupabaseConfigured && supabase) {
      await supabase.auth.signOut().catch(() => undefined);
    } else {
      await api('/auth/logout', { method: 'POST' }).catch(() => undefined);
    }
    setUser(null);
    setProfile(null);
  }, []);

  return (
    <AuthContext.Provider value={{
      user, profile, loading,
      onboardingCompleted: Boolean(profile?.onboarding_completed),
      authMode, login, register, logout, refresh, setProfile,
    }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}
