import { useMemo, useState } from 'react';
import { BrowserRouter, MemoryRouter, Navigate, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { AuthProvider, useAuth } from '@/contexts/AuthContext';
import { LanguageProvider } from '@/contexts/LanguageContext';
import { AppShell } from '@/components/layout/AppShell';
import { AutoSheetsSync } from '@/components/AutoSheetsSync';
import { LoginPage } from '@/components/auth/LoginPage';
import { ProtectedRoute } from '@/components/auth/ProtectedRoute';
import { ErrorBoundary } from '@/components/ui/ErrorBoundary';
import { computeMonthAccounting } from '@/lib/accounting';
import { getCurrentMonthId } from '@/lib/calendar';
import type { MessRepository } from '@/lib/data/repository';
import { MembersPage } from '@/pages/MembersPage';
import { MemberDetailPage } from '@/pages/MemberDetailPage';
import { MealsPage } from '@/pages/MealsPage';
import { GuestsPage } from '@/pages/GuestsPage';
import { ExpensesPage } from '@/pages/ExpensesPage';
import { DepositsPage } from '@/pages/DepositsPage';
import { CentralFundPage } from '@/pages/CentralFundPage';
import { DashboardPage } from '@/pages/DashboardPage';
import { MyAccountPage } from '@/pages/MyAccountPage';
import { SettlementsPage } from '@/pages/SettlementsPage';
import { ReportsPage } from '@/pages/ReportsPage';
import { HistoryPage } from '@/pages/HistoryPage';
import { SettingsPage } from '@/pages/SettingsPage';

function AuthenticatedRoutes() {
  const { repository, isLoading, currentMember, isDemoMode } = useAuth();
  const [activeMonthId, setActiveMonthId] = useState<string>(() => getCurrentMonthId());

  const membersQuery = useQuery({
    queryKey: ['members'],
    queryFn: () => repository.listMembers(),
    enabled: Boolean(currentMember),
  });

  const activeMonthQuery = useQuery({
    queryKey: ['month-data', activeMonthId],
    queryFn: () => repository.getMonthData(activeMonthId),
    enabled: Boolean(currentMember),
  });

  const members = membersQuery.data ?? [];

  const liveMillRatePaisa = useMemo(() => {
    const d = activeMonthQuery.data;
    if (!d) return 0;
    return computeMonthAccounting({
      month: d.month,
      members,
      mealEntries: d.mealEntries,
      guestMealEntries: d.guestMealEntries,
      deposits: d.deposits,
      expenses: d.expenses,
      reimbursements: d.reimbursements,
      otherIncomes: d.otherIncomes,
      settlements: d.settlements,
      memberOpeningCreditsPaisa: d.memberOpenings,
    }).liveMillRatePaisa;
  }, [activeMonthQuery.data, members]);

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

  return (
    <AppShell
      activeMonthId={activeMonthId}
      onChangeMonth={setActiveMonthId}
      members={members}
      liveMillRatePaisa={liveMillRatePaisa}
      isDemoPreview={isDemoMode}
    >
      <AutoSheetsSync activeMonthId={activeMonthId} members={members} />
      <Routes>
        <Route path="/" element={<Navigate to="/dashboard" replace />} />
        <Route
          path="/dashboard"
          element={
            <ProtectedRoute>
              <DashboardPage activeMonthId={activeMonthId} members={members} />
            </ProtectedRoute>
          }
        />
        <Route
          path="/my-account"
          element={
            <ProtectedRoute>
              <MyAccountPage activeMonthId={activeMonthId} members={members} />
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
              <SettlementsPage activeMonthId={activeMonthId} members={members} />
            </ProtectedRoute>
          }
        />
        <Route
          path="/history"
          element={
            <ProtectedRoute>
              <HistoryPage members={members} onSelectMonth={setActiveMonthId} />
            </ProtectedRoute>
          }
        />
        <Route
          path="/reports"
          element={
            <ProtectedRoute>
              <ReportsPage activeMonthId={activeMonthId} members={members} />
            </ProtectedRoute>
          }
        />
        <Route
          path="/settings"
          element={
            <ProtectedRoute allowedRoles={['admin', 'manager']}>
              <SettingsPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/members"
          element={
            <ProtectedRoute>
              <MembersPage
                activeMonthId={activeMonthId}
                members={members}
                isLoading={membersQuery.isLoading}
              />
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
        <LanguageProvider>
          <AuthProvider injectedRepository={injectedRepository}>
            {initialEntries ? (
              <MemoryRouter initialEntries={initialEntries}>{routerContent}</MemoryRouter>
            ) : (
              <BrowserRouter>{routerContent}</BrowserRouter>
            )}
          </AuthProvider>
        </LanguageProvider>
      </QueryClientProvider>
    </ErrorBoundary>
  );
}

export default MessflowApp;
