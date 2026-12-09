import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import api from '../lib/api';
import type { Profile, User } from '../lib/types';

interface AuthState {
  user: User | null;
  profile: Profile | null;
  loading: boolean;
  onboardingCompleted: boolean;
  login: (email: string, password: string) => Promise<{ onboardingCompleted: boolean }>;
  register: (name: string, email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  refresh: () => Promise<void>;
  setProfile: (p: Profile | null) => void;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);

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

  useEffect(() => { void refresh(); }, [refresh]);

  const login = useCallback(async (email: string, password: string) => {
    const data = await api<{ user: User; onboardingCompleted: boolean }>('/auth/login', { method: 'POST', body: { email, password } });
    setUser(data.user);
    await refresh();
    return { onboardingCompleted: data.onboardingCompleted };
  }, [refresh]);

  const register = useCallback(async (name: string, email: string, password: string) => {
    const data = await api<{ user: User; onboardingCompleted: boolean }>('/auth/register', { method: 'POST', body: { name, email, password } });
    setUser(data.user);
    await refresh();
  }, [refresh]);

  const logout = useCallback(async () => {
    await api('/auth/logout', { method: 'POST' }).catch(() => undefined);
    setUser(null);
    setProfile(null);
  }, []);

  return (
    <AuthContext.Provider value={{
      user, profile, loading,
      onboardingCompleted: Boolean(profile?.onboarding_completed),
      login, register, logout, refresh, setProfile,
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
