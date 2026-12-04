import { useState } from 'react';
import { BrowserRouter, MemoryRouter, Navigate, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { AuthProvider, useAuth } from '@/contexts/AuthContext';
import { AppShell } from '@/components/layout/AppShell';
import { LoginPage } from '@/components/auth/LoginPage';
import { getCurrentMonthId } from '@/lib/calendar';
import type { MessRepository } from '@/lib/data/repository';
import { MembersPage } from '@/pages/MembersPage';
import { MemberDetailPage } from '@/pages/MemberDetailPage';
import { ModulePlaceholderPage } from '@/pages/ModulePlaceholderPage';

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
    >
      <Routes>
        <Route path="/" element={<Navigate to="/members" replace />} />
        <Route
          path="/dashboard"
          element={
            <ModulePlaceholderPage
              title="Dashboard"
              phase="Phase 04"
              description="Live Mill Rate, Central Fund cash balance, member net balances, and monthly trends."
            />
          }
        />
        <Route
          path="/meals"
          element={
            <ModulePlaceholderPage
              title="Daily Meal Grid"
              phase="Phase 04"
              description="Breakfast, Lunch, and Dinner matrix with auto-save and dynamic calendar days."
            />
          }
        />
        <Route
          path="/guests"
          element={
            <ModulePlaceholderPage
              title="Guest Meals"
              phase="Phase 04"
              description="Temporary guest meal entries charged to host members."
            />
          }
        />
        <Route
          path="/expenses"
          element={
            <ModulePlaceholderPage
              title="Expenses & Reimbursements"
              phase="Phase 04"
              description="Food and household expenses distinguishing Central Fund vs. Personal payments."
            />
          }
        />
        <Route
          path="/deposits"
          element={
            <ModulePlaceholderPage
              title="Member Deposits"
              phase="Phase 04"
              description="Track member cash/mobile-wallet deposits with reversals and transaction IDs."
            />
          }
        />
        <Route
          path="/fund"
          element={
            <ModulePlaceholderPage
              title="Central Mess Fund"
              phase="Phase 04"
              description="Cashflow statement and immutable fund ledger."
            />
          }
        />
        <Route
          path="/settlements"
          element={
            <ModulePlaceholderPage
              title="Monthly Closing & Settlements"
              phase="Phase 05"
              description="Close months, lock historical snapshots, and record Central Fund settlements."
            />
          }
        />
        <Route
          path="/members"
          element={<MembersPage members={members} isLoading={membersQuery.isLoading} />}
        />
        <Route path="/members/:memberId" element={<MemberDetailPage />} />
        <Route
          path="/reports"
          element={
            <ModulePlaceholderPage
              title="Reports & Exports"
              phase="Phase 05"
              description="Monthly statements, CSV exports, and print-ready financial summaries."
            />
          }
        />
        <Route
          path="/settings"
          element={
            <ModulePlaceholderPage
              title="Settings, Google Sheets & Audit"
              phase="Phase 05"
              description="Meal weights, household allocation rules, Google Sheets sync, and audit logs."
            />
          }
        />
        <Route path="*" element={<Navigate to="/members" replace />} />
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
    <QueryClientProvider client={queryClient}>
      <AuthProvider injectedRepository={injectedRepository}>
        {initialEntries ? (
          <MemoryRouter initialEntries={initialEntries}>{routerContent}</MemoryRouter>
        ) : (
          <BrowserRouter>{routerContent}</BrowserRouter>
        )}
      </AuthProvider>
    </QueryClientProvider>
  );
}

export default MessflowApp;
