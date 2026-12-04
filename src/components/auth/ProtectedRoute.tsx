import React from 'react';
import { ShieldAlert } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { LoginPage } from '@/components/auth/LoginPage';
import { Card } from '@/components/ui/Primitives';
import type { MemberRole } from '@/types/domain';

export function ProtectedRoute({
  allowedRoles,
  children,
}: {
  allowedRoles?: MemberRole[];
  children: React.ReactNode;
}) {
  const { isLoading, currentMember, isDemoMode, hasRole } = useAuth();

  if (isLoading) {
    return (
      <div className="flex min-h-[40vh] items-center justify-center text-sm text-slate-500">
        Verifying session...
      </div>
    );
  }

  if (!currentMember && !isDemoMode) {
    return <LoginPage />;
  }

  if (allowedRoles && !hasRole(allowedRoles)) {
    return (
      <Card className="mx-auto max-w-lg p-6">
        <div className="flex items-center gap-2.5 text-amber-700">
          <ShieldAlert className="h-5 w-5" />
          <h2 className="text-base font-semibold text-slate-900">Access Restricted</h2>
        </div>
        <p className="mt-2 text-xs text-slate-600">
          Your current role (<strong>{currentMember?.role ?? 'unknown'}</strong>) does not have
          permission to view this section.
        </p>
      </Card>
    );
  }

  return <>{children}</>;
}
