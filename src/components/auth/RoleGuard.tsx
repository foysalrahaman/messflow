import React from 'react';
import { useAuth } from '@/contexts/AuthContext';
import type { MemberRole } from '@/types/domain';

export function RoleGuard({
  allowed,
  fallback = null,
  children,
}: {
  allowed: MemberRole[];
  fallback?: React.ReactNode;
  children: React.ReactNode;
}) {
  const { hasRole } = useAuth();
  if (!hasRole(allowed)) return <>{fallback}</>;
  return <>{children}</>;
}
