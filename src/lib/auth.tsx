import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react';
import type { Session, User } from '@supabase/supabase-js';
import { supabase } from './supabase';

export interface Profile {
  id: string;
  full_name: string;
  phone: string;
  emergency_note: string | null;
  created_at: string;
  updated_at: string;
}

export interface UserPreferences {
  user_id: string;
  share_location_default: boolean;
  reminder_minutes: number;
  notify_email: boolean;
  notify_sms_simulated: boolean;
  theme: 'light' | 'dark' | 'system';
  updated_at: string;
}

interface AuthCtx {
  session: Session | null;
  user: User | null;
  profile: Profile | null;
  preferences: UserPreferences | null;
  loading: boolean;
  signUp: (
    email: string,
    password: string,
    fullName: string,
    phone: string,
  ) => Promise<{ needsEmailConfirm: boolean; error: string | null }>;
  signIn: (email: string, password: string) => Promise<string | null>;
  signOut: () => Promise<void>;
  sendPasswordReset: (email: string) => Promise<string | null>;
  updatePassword: (newPassword: string) => Promise<string | null>;
  updateProfile: (p: { full_name: string; phone: string; emergency_note: string | null }) => Promise<string | null>;
  updatePreferences: (p: Partial<Omit<UserPreferences, 'user_id' | 'updated_at'>>) => Promise<string | null>;
  refresh: () => Promise<void>;
}

const Ctx = createContext<AuthCtx | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [preferences, setPreferences] = useState<UserPreferences | null>(null);

  const loadUserData = useCallback(async (userId: string) => {
    const [pRes, prefRes] = await Promise.all([
      supabase.from('profiles').select('*').eq('id', userId).maybeSingle(),
      supabase.from('user_preferences').select('*').eq('user_id', userId).maybeSingle(),
    ]);
    setProfile((pRes.data as Profile) ?? null);
    setPreferences((prefRes.data as UserPreferences) ?? null);
  }, []);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      if (data.session?.user) void loadUserData(data.session.user.id);
      setLoading(false);
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, newSession) => {
      setSession(newSession);
      if (newSession?.user) {
        (async () => {
          await loadUserData(newSession.user.id);
        })();
      } else {
        setProfile(null);
        setPreferences(null);
      }
    });

    return () => subscription.unsubscribe();
  }, [loadUserData]);

  const signUp = useCallback(
    async (email: string, password: string, fullName: string, phone: string) => {
      const { data, error } = await supabase.auth.signUp({
        email,
        password,
        options: { data: { full_name: fullName, phone } },
      });
      if (error) return { needsEmailConfirm: false, error: error.message };
      if (!data.session) return { needsEmailConfirm: true, error: null };
      return { needsEmailConfirm: false, error: null };
    },
    [],
  );

  const signIn = useCallback(async (email: string, password: string) => {
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    return error ? error.message : null;
  }, []);

  const signOut = useCallback(async () => {
    await supabase.auth.signOut();
  }, []);

  const sendPasswordReset = useCallback(async (email: string) => {
    const { error } = await supabase.auth.resetPasswordForEmail(email);
    return error ? error.message : null;
  }, []);

  const updatePassword = useCallback(async (newPassword: string) => {
    const { error } = await supabase.auth.updateUser({ password: newPassword });
    return error ? error.message : null;
  }, []);

  const updateProfile = useCallback(
    async (p: { full_name: string; phone: string; emergency_note: string | null }) => {
      if (!session?.user) return 'Not signed in.';
      const { error } = await supabase
        .from('profiles')
        .update({ ...p, updated_at: new Date().toISOString() })
        .eq('id', session.user.id);
      if (error) return error.message;
      await loadUserData(session.user.id);
      return null;
    },
    [session, loadUserData],
  );

  const updatePreferences = useCallback(
    async (p: Partial<Omit<UserPreferences, 'user_id' | 'updated_at'>>) => {
      if (!session?.user) return 'Not signed in.';
      const { error } = await supabase
        .from('user_preferences')
        .update({ ...p, updated_at: new Date().toISOString() })
        .eq('user_id', session.user.id);
      if (error) return error.message;
      await loadUserData(session.user.id);
      return null;
    },
    [session, loadUserData],
  );

  const refresh = useCallback(async () => {
    if (session?.user) await loadUserData(session.user.id);
  }, [session, loadUserData]);

  return (
    <Ctx.Provider
      value={{
        session,
        user: session?.user ?? null,
        profile,
        preferences,
        loading,
        signUp,
        signIn,
        signOut,
        sendPasswordReset,
        updatePassword,
        updateProfile,
        updatePreferences,
        refresh,
      }}
    >
      {children}
    </Ctx.Provider>
  );
}

export function useAuth(): AuthCtx {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
