import { useState } from 'react';
import { BrowserRouter, MemoryRouter, Navigate, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { AuthProvider, useAuth } from '@/contexts/AuthContext';
import { AppShell } from '@/components/layout/AppShell';
import { LoginPage } from '@/components/auth/LoginPage';
import { ProtectedRoute } from '@/components/auth/ProtectedRoute';
import { ErrorBoundary } from '@/components/ui/ErrorBoundary';
import { getCurrentMonthId } from '@/lib/calendar';
import type { MessRepository } from '@/lib/data/repository';
import { MembersPage } from '@/pages/MembersPage';
import { MemberDetailPage } from '@/pages/MemberDetailPage';
import { MealsPage } from '@/pages/MealsPage';
import { GuestsPage } from '@/pages/GuestsPage';
import { ExpensesPage } from '@/pages/ExpensesPage';
import { DepositsPage } from '@/pages/DepositsPage';
import { CentralFundPage } from '@/pages/CentralFundPage';
import { DemoDashboardPage } from '@/pages/demo/DemoDashboardPage';
import {
  DemoHistoryPage,
  DemoReportsPage,
  DemoSettingsPage,
  DemoSettlementPage,
} from '@/pages/demo/DemoClosingAndReportsPages';

function AuthenticatedRoutes() {
  const { repository, isLoading, currentMember, isDemoMode } = useAuth();
  const [activeMonthId, setActiveMonthId] = useState<string>(() => getCurrentMonthId());

  const membersQuery = useQuery({
    queryKey: ['members'],
    queryFn: () => repository.listMembers(),
    enabled: Boolean(currentMember),
  });

  if (isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 text-sm text-slate-500">
        Initializing MESSFLOW...
      </div>
    );
  }

  if (!currentMember && !isDemoMode) {
    return <LoginPage />;
  }

  const members = membersQuery.data ?? [];

  return (
    <AppShell
      activeMonthId={activeMonthId}
      onChangeMonth={setActiveMonthId}
      members={members}
      isDemoPreview={isDemoMode}
    >
      <Routes>
        <Route path="/" element={<Navigate to="/dashboard" replace />} />
        <Route
          path="/dashboard"
          element={
            <ProtectedRoute>
              <DemoDashboardPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/meals"
          element={
            <ProtectedRoute>
              <MealsPage activeMonthId={activeMonthId} members={members} />
            </ProtectedRoute>
          }
        />
        <Route
          path="/guests"
          element={
            <ProtectedRoute>
              <GuestsPage activeMonthId={activeMonthId} members={members} />
            </ProtectedRoute>
          }
        />
        <Route
          path="/expenses"
          element={
            <ProtectedRoute>
              <ExpensesPage activeMonthId={activeMonthId} members={members} />
            </ProtectedRoute>
          }
        />
        <Route
          path="/deposits"
          element={
            <ProtectedRoute>
              <DepositsPage activeMonthId={activeMonthId} members={members} />
            </ProtectedRoute>
          }
        />
        <Route
          path="/fund"
          element={
            <ProtectedRoute>
              <CentralFundPage activeMonthId={activeMonthId} members={members} />
            </ProtectedRoute>
          }
        />
        <Route
          path="/settlements"
          element={
            <ProtectedRoute>
              <DemoSettlementPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/history"
          element={
            <ProtectedRoute>
              <DemoHistoryPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/reports"
          element={
            <ProtectedRoute>
              <DemoReportsPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/settings"
          element={
            <ProtectedRoute allowedRoles={['admin', 'manager']}>
              <DemoSettingsPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/members"
          element={
            <ProtectedRoute>
              <MembersPage members={members} isLoading={membersQuery.isLoading} />
            </ProtectedRoute>
          }
        />
        <Route
          path="/members/:memberId"
          element={
            <ProtectedRoute>
              <MemberDetailPage />
            </ProtectedRoute>
          }
        />
        <Route path="*" element={<Navigate to="/dashboard" replace />} />
      </Routes>
    </AppShell>
  );
}

export function MessflowApp({
  injectedRepository,
  initialEntries,
}: {
  injectedRepository?: MessRepository;
  initialEntries?: string[];
} = {}) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 10_000,
            retry: 1,
          },
        },
      }),
  );

  const routerContent = <AuthenticatedRoutes />;

  return (
    <ErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <AuthProvider injectedRepository={injectedRepository}>
          {initialEntries ? (
            <MemoryRouter initialEntries={initialEntries}>{routerContent}</MemoryRouter>
          ) : (
            <BrowserRouter>{routerContent}</BrowserRouter>
          )}
        </AuthProvider>
      </QueryClientProvider>
    </ErrorBoundary>
  );
}

export default MessflowApp;
