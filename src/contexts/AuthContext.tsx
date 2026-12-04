import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { LocalMessRepository } from '@/lib/data/localRepository';
import type { MessRepository } from '@/lib/data/repository';
import { SupabaseMessRepository } from '@/lib/data/supabaseRepository';
import { getSupabaseClient, isLocalDemoEnabled, isSupabaseConfigured } from '@/lib/supabase';
import type { Member, MemberJoinRequest, MemberRole } from '@/types/domain';

export interface SignUpProfileInput {
  display_name: string;
  full_name: string;
  phone?: string;
}

interface AuthState {
  repository: MessRepository;
  isLoading: boolean;
  isAuthenticated: boolean;
  userEmail: string | null;
  currentMember: Member | null;
  pendingJoinRequest: MemberJoinRequest | null;
  authError: string | null;
  isDemoMode: boolean;
  signInWithPassword: (email: string, password: string) => Promise<void>;
  signUpWithPassword: (email: string, password: string, profile?: SignUpProfileInput) => Promise<void>;
  submitPendingJoinRequest: (profile: SignUpProfileInput) => Promise<MemberJoinRequest>;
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
  const [pendingJoinRequest, setPendingJoinRequest] = useState<MemberJoinRequest | null>(null);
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
        setPendingJoinRequest(null);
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
        setPendingJoinRequest(null);
        return;
      }

      // Attempt automatic claim by email
      const { data: claimed, error: claimErr } = await supabase.rpc('rpc_claim_member_profile');
      if (!claimErr && claimed) {
        setCurrentMember(claimed as Member);
        setPendingJoinRequest(null);
        return;
      }

      // Check if user already has a pending/rejected join request
      const { data: reqData } = await supabase.rpc('rpc_get_my_join_request');
      const req = (reqData as MemberJoinRequest | null) ?? null;
      setPendingJoinRequest(req);
      setCurrentMember(null);

      if (req && req.status === 'pending') {
        setAuthError(null);
      } else if (req && req.status === 'rejected') {
        setAuthError('Your membership request was declined by an administrator.');
      } else if (claimErr) {
        setAuthError(claimErr.message);
      }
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

  const signUpWithPassword = async (
    email: string,
    password: string,
    profile?: SignUpProfileInput,
  ) => {
    if (isDemoMode) return;
    setAuthError(null);
    const supabase = getSupabaseClient();
    const { error } = await supabase.auth.signUp({
      email,
      password,
      options: profile
        ? {
            data: {
              display_name: profile.display_name,
              full_name: profile.full_name,
              phone: profile.phone ?? null,
            },
          }
        : undefined,
    });
    if (error) throw new Error(error.message);

    if (profile) {
      const req = await repository.submitJoinRequest({
        display_name: profile.display_name,
        full_name: profile.full_name,
        email,
        phone: profile.phone ?? null,
      });
      setPendingJoinRequest(req);
    }
  };

  const submitPendingJoinRequest = async (profile: SignUpProfileInput) => {
    if (!userEmail) throw new Error('Signed-in email is required.');
    const req = await repository.submitJoinRequest({
      display_name: profile.display_name,
      full_name: profile.full_name,
      email: userEmail,
      phone: profile.phone ?? null,
    });
    setPendingJoinRequest(req);
    setAuthError(null);
    return req;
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
        pendingJoinRequest,
        authError,
        isDemoMode,
        signInWithPassword,
        signUpWithPassword,
        submitPendingJoinRequest,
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
