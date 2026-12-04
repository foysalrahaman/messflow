import React, { useState } from 'react';
import { NavLink } from 'react-router-dom';
import {
  BarChart3,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  History,
  Landmark,
  LayoutDashboard,
  LogOut,
  Menu,
  MoreHorizontal,
  PanelLeftClose,
  PanelLeftOpen,
  Receipt,
  Scale,
  Settings,
  UserPlus,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { formatMonthLabel, shiftMonthId } from '@/lib/calendar';
import { formatBdt } from '@/lib/money';
import type { Member } from '@/types/domain';
import { Badge, Button, cn } from '@/components/ui/Primitives';

interface NavItem {
  to: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  section: 'core' | 'finance' | 'closing';
}

const NAV_ITEMS: NavItem[] = [
  { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard, section: 'core' },
  { to: '/meals', label: 'Daily Meals', icon: CalendarDays, section: 'core' },
  { to: '/guests', label: 'Guest Meals', icon: UserPlus, section: 'core' },
  { to: '/expenses', label: 'Expenses', icon: Receipt, section: 'finance' },
  { to: '/deposits', label: 'Deposits', icon: Wallet, section: 'finance' },
  { to: '/fund', label: 'Central Fund', icon: Landmark, section: 'finance' },
  { to: '/members', label: 'Members', icon: Users, section: 'finance' },
  { to: '/settlements', label: 'Monthly Settlement', icon: Scale, section: 'closing' },
  { to: '/history', label: 'Monthly History', icon: History, section: 'closing' },
  { to: '/reports', label: 'Reports', icon: BarChart3, section: 'closing' },
  { to: '/settings', label: 'Settings', icon: Settings, section: 'closing' },
];

export function AppShell({
  activeMonthId,
  onChangeMonth,
  members,
  liveMillRatePaisa = 10000,
  isDemoPreview = true,
  children,
}: {
  activeMonthId: string;
  onChangeMonth: (nextMonthId: string) => void;
  members: Member[];
  liveMillRatePaisa?: number;
  isDemoPreview?: boolean;
  children: React.ReactNode;
}) {
  const { currentMember, isDemoMode, signOut, switchDemoMember } = useAuth();
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);

  return (
    <div className="min-h-screen overflow-x-clip bg-[#f4f6fb] text-slate-900 lg:flex print:block print:bg-white">
      {/* Desktop Collapsible Fixed-Height Sidebar */}
      <aside
        aria-label="Desktop sidebar"
        className={cn(
          'hidden lg:sticky lg:top-0 lg:flex lg:h-screen lg:shrink-0 lg:flex-col lg:border-r lg:border-slate-200/75 lg:bg-[#fafbfe] lg:transition-[width] lg:duration-200 print:hidden',
          sidebarCollapsed ? 'lg:w-18' : 'lg:w-60',
        )}
      >
        <div className="flex h-16 items-center justify-between px-4">
          <div className="flex items-center gap-2.5 overflow-hidden">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-violet-600 to-indigo-600 text-xs font-extrabold text-white shadow-xs">
              MF
            </div>
            {!sidebarCollapsed && (
              <div className="min-w-0">
                <span className="block truncate text-sm font-bold tracking-tight text-slate-900">
                  MESSFLOW
                </span>
                <span className="block truncate text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  Smart Ledger
                </span>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => setSidebarCollapsed((c) => !c)}
            aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            title={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            {sidebarCollapsed ? (
              <PanelLeftOpen className="h-4 w-4" />
            ) : (
              <PanelLeftClose className="h-4 w-4" />
            )}
          </button>
        </div>

        <nav className="min-h-0 flex-1 space-y-1 overflow-y-auto px-2.5 py-2" aria-label="Primary">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                title={sidebarCollapsed ? item.label : undefined}
                className={({ isActive }) =>
                  cn(
                    'flex min-h-10 items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-medium transition-colors',
                    sidebarCollapsed && 'justify-center px-0',
                    isActive
                      ? 'bg-violet-100/80 font-semibold text-violet-800'
                      : 'text-slate-600 hover:bg-white hover:text-slate-900',
                  )
                }
              >
                <Icon className="h-4 w-4 shrink-0" />
                {!sidebarCollapsed && <span className="truncate">{item.label}</span>}
              </NavLink>
            );
          })}
        </nav>

        <div className="border-t border-slate-200/70 p-3">
          {currentMember && !sidebarCollapsed && (
            <div className="rounded-2xl border border-slate-200/70 bg-white p-3 shadow-2xs">
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                  <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-violet-100 text-xs font-bold text-violet-700">
                    {currentMember.display_name.slice(0, 1).toUpperCase()}
                  </div>
                  <span className="truncate text-xs font-bold text-slate-800">
                    {currentMember.display_name}
                  </span>
                </div>
                <Badge tone={currentMember.role === 'admin' ? 'indigo' : 'slate'}>
                  {currentMember.role}
                </Badge>
              </div>
              {isDemoMode && members.length > 0 && (
                <div className="mt-2">
                  <label htmlFor="demo-actor-select" className="block text-[10px] text-slate-500">
                    Preview Role
                  </label>
                  <select
                    id="demo-actor-select"
                    value={currentMember.id}
                    onChange={(e) => void switchDemoMember(e.target.value)}
                    className="mt-0.5 w-full rounded border border-slate-200 bg-white px-2 py-1 text-xs text-slate-700"
                  >
                    {members.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.display_name} ({m.role})
                      </option>
                    ))}
                  </select>
                </div>
              )}
              {!isDemoMode && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="mt-2 w-full justify-start text-slate-600"
                  onClick={() => void signOut()}
                >
                  <LogOut className="h-3.5 w-3.5" />
                  Sign out
                </Button>
              )}
            </div>
          )}
        </div>
      </aside>

      {/* Mobile Slide-Out Drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden print:hidden">
          <div
            className="fixed inset-0 bg-slate-900/45"
            onClick={() => setMobileNavOpen(false)}
          />
          <div className="relative flex w-72 max-w-[85vw] flex-col bg-white shadow-xl">
            <div className="flex h-14 items-center justify-between border-b border-slate-200 px-4">
              <span className="text-sm font-bold text-slate-900">MESSFLOW Navigation</span>
              <button
                type="button"
                aria-label="Close navigation"
                onClick={() => setMobileNavOpen(false)}
                className="min-h-10 min-w-10 rounded-md p-2 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <nav className="flex-1 space-y-1 overflow-y-auto p-3" aria-label="Mobile menu">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    onClick={() => setMobileNavOpen(false)}
                    className={({ isActive }) =>
                      cn(
                        'flex min-h-11 items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium',
                        isActive
                          ? 'bg-violet-100/80 font-semibold text-violet-800'
                          : 'text-slate-600 hover:bg-slate-100',
                      )
                    }
                  >
                    <Icon className="h-4 w-4" />
                    <span>{item.label}</span>
                  </NavLink>
                );
              })}
            </nav>
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Structured Top Navigation */}
        <header className="sticky top-0 z-30 flex min-h-16 flex-wrap items-center justify-between gap-2 border-b border-slate-200/70 bg-white/90 px-3.5 py-2.5 backdrop-blur-xs lg:px-6 print:hidden">
          <div className="flex items-center gap-2">
            <button
              type="button"
              aria-label="Open navigation"
              onClick={() => setMobileNavOpen(true)}
              className="flex min-h-10 min-w-10 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 lg:hidden"
            >
              <Menu className="h-4 w-4" />
            </button>

            <div className="flex items-center rounded-xl border border-slate-200/80 bg-[#f6f7fb] p-0.5">
              <button
                type="button"
                aria-label="Previous month"
                onClick={() => onChangeMonth(shiftMonthId(activeMonthId, -1))}
                className="flex min-h-8 min-w-8 items-center justify-center rounded-md text-slate-600 hover:bg-white hover:text-slate-900"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <span className="min-w-28 px-2 text-center text-xs font-semibold text-slate-800">
                {formatMonthLabel(activeMonthId)}
              </span>
              <button
                type="button"
                aria-label="Next month"
                onClick={() => onChangeMonth(shiftMonthId(activeMonthId, 1))}
                className="flex min-h-8 min-w-8 items-center justify-center rounded-md text-slate-600 hover:bg-white hover:text-slate-900"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="hidden items-center gap-1.5 rounded-full border border-violet-200/80 bg-violet-50 px-3 py-1 text-xs sm:flex">
              <span className="font-medium text-violet-700">Live Mill Rate:</span>
              <span className="font-mono-num font-bold text-violet-900">
                {formatBdt(liveMillRatePaisa)}
              </span>
            </div>

            {isDemoPreview && (
              <Badge tone="amber">DEMO DATA · Preview Only</Badge>
            )}
          </div>
        </header>

        {isDemoPreview && (
          <div className="border-b border-amber-200 bg-amber-50/80 px-4 py-1.5 text-center text-[11px] font-medium text-amber-900 print:hidden">
            UI/UX Design Preview — Using realistic sample data for Sabbir, Niyam, Mariful & Arafat. No live database records are connected or modified.
          </div>
        )}

        {/* Print-Only Statement Header */}
        <div className="hidden border-b border-slate-300 pb-3 mb-4 items-center justify-between print:flex">
          <div>
            <p className="text-base font-bold tracking-tight text-slate-900">
              MESSFLOW — Accounting Statement
            </p>
            <p className="text-xs text-slate-600">
              Period: {formatMonthLabel(activeMonthId)} ({activeMonthId})
            </p>
          </div>
          <div className="text-right text-xs text-slate-600">
            <p className="font-mono-num font-semibold text-slate-900">
              Mill Rate · {formatBdt(liveMillRatePaisa)}
            </p>
            <p>Generated: {new Date().toISOString().slice(0, 10)}</p>
          </div>
        </div>

        <main className="mx-auto w-full max-w-[1360px] flex-1 p-3.5 pb-24 sm:p-4 lg:p-6 lg:pb-8 print:max-w-none print:p-0 print:pb-0">
          {children}
        </main>
      </div>

      {/* Mobile Bottom One-Handed Quick Navigation */}
      <nav
        aria-label="Mobile quick navigation"
        className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-slate-200 bg-white lg:hidden print:hidden"
      >
        {[
          { to: '/dashboard', label: 'Home', icon: LayoutDashboard },
          { to: '/meals', label: 'Meals', icon: CalendarDays },
          { to: '/expenses', label: 'Expenses', icon: Receipt },
          { to: '/fund', label: 'Fund', icon: Landmark },
        ].map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              className={({ isActive }) =>
                cn(
                  'flex min-h-14 flex-col items-center justify-center gap-0.5 text-[11px] font-medium',
                  isActive ? 'text-violet-700 font-semibold' : 'text-slate-500',
                )
              }
            >
              <Icon className="h-4 w-4" />
              <span>{item.label}</span>
            </NavLink>
          );
        })}
        <button
          type="button"
          onClick={() => setMobileNavOpen(true)}
          className="flex min-h-14 flex-col items-center justify-center gap-0.5 text-[11px] font-medium text-slate-500"
        >
          <MoreHorizontal className="h-4 w-4" />
          <span>More</span>
        </button>
      </nav>
    </div>
  );
}
