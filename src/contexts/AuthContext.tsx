import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { LocalMessRepository } from '@/lib/data/localRepository';
import type { MessRepository } from '@/lib/data/repository';
import { SupabaseMessRepository } from '@/lib/data/supabaseRepository';
import { getSupabaseClient, isLocalDemoEnabled, isSupabaseConfigured } from '@/lib/supabase';
import type { Member, MemberRole } from '@/types/domain';

interface AuthState {
  repository: MessRepository;
  isLoading: boolean;
  isAuthenticated: boolean;
  userEmail: string | null;
  currentMember: Member | null;
  authError: string | null;
  isDemoMode: boolean;
  signInWithPassword: (email: string, password: string) => Promise<void>;
  signUpWithPassword: (email: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
  switchDemoMember: (memberId: string) => Promise<void>;
  refreshProfile: () => Promise<void>;
  hasRole: (allowed: MemberRole[]) => boolean;
}

const AuthContext = createContext<AuthState | null>(null);

const DEMO_ACTOR_KEY = 'messflow_demo_member_id';

function readDemoActorId(): string | null {
  try {
    if (typeof window !== 'undefined' && typeof window.localStorage?.getItem === 'function') {
      return window.localStorage.getItem(DEMO_ACTOR_KEY);
    }
  } catch {
    // Ignore storage access errors in restricted runtimes
  }
  return null;
}

function writeDemoActorId(id: string): void {
  try {
    if (typeof window !== 'undefined' && typeof window.localStorage?.setItem === 'function') {
      window.localStorage.setItem(DEMO_ACTOR_KEY, id);
    }
  } catch {
    // Ignore storage access errors in restricted runtimes
  }
}

export function AuthProvider({
  children,
  injectedRepository,
}: {
  children: React.ReactNode;
  injectedRepository?: MessRepository;
}) {
  const repository = useMemo<MessRepository>(() => {
    if (injectedRepository) return injectedRepository;
    if (isSupabaseConfigured && !isLocalDemoEnabled) {
      return new SupabaseMessRepository();
    }
    return new LocalMessRepository();
  }, [injectedRepository]);

  const isDemoMode = repository.mode === 'local';

  const [isLoading, setIsLoading] = useState(true);
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [userEmail, setUserEmail] = useState<string | null>(null);
  const [currentMember, setCurrentMember] = useState<Member | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);

  const loadLocalDemoProfile = async () => {
    setIsLoading(true);
    setAuthError(null);
    try {
      const members = await repository.listMembers();
      const savedId = readDemoActorId();
      const picked =
        members.find((m) => m.id === savedId) ??
        members.find((m) => m.role === 'admin') ??
        members[0] ??
        null;
      setCurrentMember(picked);
      setIsAuthenticated(Boolean(picked));
      setUserEmail(picked?.email ?? (picked ? `${picked.display_name.toLowerCase()}@local.messflow` : null));
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Failed to initialize local workspace.');
    } finally {
      setIsLoading(false);
    }
  };

  const loadSupabaseProfile = async () => {
    setIsLoading(true);
    setAuthError(null);
    try {
      const supabase = getSupabaseClient();
      const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
      if (sessionError) throw sessionError;
      const user = sessionData.session?.user ?? null;
      if (!user) {
        setIsAuthenticated(false);
        setCurrentMember(null);
        setUserEmail(null);
        return;
      }

      setIsAuthenticated(true);
      setUserEmail(user.email ?? null);

      const { data: existing, error: memberErr } = await supabase
        .from('members')
        .select('*')
        .eq('auth_user_id', user.id)
        .maybeSingle();

      if (memberErr) throw memberErr;
      if (existing) {
        setCurrentMember(existing as Member);
        return;
      }

      // Attempt automatic claim by email
      const { data: claimed, error: claimErr } = await supabase.rpc('rpc_claim_member_profile');
      if (claimErr) {
        setCurrentMember(null);
        setAuthError(claimErr.message);
        return;
      }
      setCurrentMember(claimed as Member);
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : typeof err === 'object' &&
              err !== null &&
              'message' in err &&
              typeof (err as { message: unknown }).message === 'string'
            ? (err as { message: string }).message
            : 'Authentication check failed.';
      setAuthError(msg);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (isDemoMode) {
      void loadLocalDemoProfile();
      return;
    }

    void loadSupabaseProfile();
    const supabase = getSupabaseClient();
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange(() => {
      void loadSupabaseProfile();
    });
    return () => subscription.unsubscribe();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isDemoMode, repository]);

  const signInWithPassword = async (email: string, password: string) => {
    if (isDemoMode) return;
    setAuthError(null);
    const supabase = getSupabaseClient();
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) throw new Error(error.message);
  };

  const signUpWithPassword = async (email: string, password: string) => {
    if (isDemoMode) return;
    setAuthError(null);
    const supabase = getSupabaseClient();
    const { error } = await supabase.auth.signUp({ email, password });
    if (error) throw new Error(error.message);
  };

  const signOut = async () => {
    if (isDemoMode) {
      return;
    }
    const supabase = getSupabaseClient();
    const { error } = await supabase.auth.signOut();
    if (error) throw new Error(error.message);
    setCurrentMember(null);
    setIsAuthenticated(false);
  };

  const switchDemoMember = async (memberId: string) => {
    if (!isDemoMode) return;
    const member = await repository.getMemberById(memberId);
    if (!member) throw new Error('Member not found');
    writeDemoActorId(member.id);
    setCurrentMember(member);
    setUserEmail(member.email ?? `${member.display_name.toLowerCase()}@local.messflow`);
  };

  const refreshProfile = async () => {
    if (isDemoMode) {
      await loadLocalDemoProfile();
    } else {
      await loadSupabaseProfile();
    }
  };

  const hasRole = (allowed: MemberRole[]) => {
    if (!currentMember) return false;
    return allowed.includes(currentMember.role);
  };

  return (
    <AuthContext.Provider
      value={{
        repository,
        isLoading,
        isAuthenticated,
        userEmail,
        currentMember,
        authError,
        isDemoMode,
        signInWithPassword,
        signUpWithPassword,
        signOut,
        switchDemoMember,
        refreshProfile,
        hasRole,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
