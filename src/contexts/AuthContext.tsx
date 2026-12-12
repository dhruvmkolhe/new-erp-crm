import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Session, User } from '@supabase/supabase-js';
import supabase from '../lib/supabase';
import { api } from '../lib/api';
import type { Role } from '../lib/rbac';

export type UserProfile = {
  id: number;
  email: string;
  name: string;
  role: Role;
  title?: string | null;
  active: boolean;
};

type AuthContextValue = {
  user: User | null;
  session: Session | null;
  profile: UserProfile | null;
  role: Role | null;
  loading: boolean;
  refreshProfile: () => Promise<void>;
  signOut: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue>({
  user: null,
  session: null,
  profile: null,
  role: null,
  loading: true,
  refreshProfile: async () => {},
  signOut: async () => {},
});

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);

  // getSession() + onAuthStateChange both fire on startup (and StrictMode
  // doubles effects) — dedupe profile fetches per email.
  const profileKeyRef = useRef<string | null>(null);
  const loadProfile = useCallback(async (email: string, force = false) => {
    if (!force && profileKeyRef.current === email) return;
    profileKeyRef.current = email;
    try {
      const data = await api<UserProfile>('/api/system', {
        params: { resource: 'profile', email },
        auth: false,
      });
      if (profileKeyRef.current === email) setProfile(data);
    } catch (err) {
      console.error('[auth] profile load failed', err);
      if (profileKeyRef.current === email) setProfile(null);
    }
  }, []);

  useEffect(() => {
    let active = true;
    supabase.auth.getSession().then(({ data }) => {
      if (!active) return;
      setSession(data.session);
      setUser(data.session?.user ?? null);
      if (data.session?.user?.email) loadProfile(data.session.user.email);
      setLoading(false);
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
      setUser(nextSession?.user ?? null);
      if (nextSession?.user?.email) loadProfile(nextSession.user.email);
      else {
        profileKeyRef.current = null;
        setProfile(null);
      }
      setLoading(false);
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, [loadProfile]);

  const refreshProfile = useCallback(async () => {
    if (user?.email) await loadProfile(user.email, true);
  }, [user, loadProfile]);

  const signOut = useCallback(async () => {
    await supabase.auth.signOut();
    setProfile(null);
  }, []);

  const value = useMemo(
    () => ({ user, session, profile, role: profile?.role ?? null, loading, refreshProfile, signOut }),
    [user, session, profile, loading, refreshProfile, signOut],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  return useContext(AuthContext);
}
