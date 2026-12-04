import React, { useState } from 'react';
import { NavLink } from 'react-router-dom';
import {
  BarChart3,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Landmark,
  LayoutDashboard,
  LogOut,
  Menu,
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
import type { Member } from '@/types/domain';
import { Badge, Button, cn } from '@/components/ui/Primitives';

interface NavItem {
  to: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}

const NAV_ITEMS: NavItem[] = [
  { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { to: '/meals', label: 'Daily Meals', icon: CalendarDays },
  { to: '/guests', label: 'Guest Meals', icon: UserPlus },
  { to: '/expenses', label: 'Expenses', icon: Receipt },
  { to: '/deposits', label: 'Deposits', icon: Wallet },
  { to: '/fund', label: 'Central Fund', icon: Landmark },
  { to: '/settlements', label: 'Settlements', icon: Scale },
  { to: '/members', label: 'Members', icon: Users },
  { to: '/reports', label: 'Reports', icon: BarChart3 },
  { to: '/settings', label: 'Settings', icon: Settings },
];

export function AppShell({
  activeMonthId,
  onChangeMonth,
  members,
  children,
}: {
  activeMonthId: string;
  onChangeMonth: (nextMonthId: string) => void;
  members: Member[];
  children: React.ReactNode;
}) {
  const { currentMember, isDemoMode, signOut, switchDemoMember } = useAuth();
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 lg:flex">
      {/* Desktop Left Sidebar */}
      <aside className="hidden lg:flex lg:w-60 lg:shrink-0 lg:flex-col lg:border-r lg:border-slate-200 lg:bg-white">
        <div className="flex h-15 items-center justify-between border-b border-slate-200 px-5">
          <div className="flex items-center gap-2">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-emerald-600 text-xs font-bold text-white">
              MF
            </div>
            <div>
              <span className="text-sm font-bold tracking-tight text-slate-900">MESSFLOW</span>
              <span className="block text-[10px] font-medium uppercase tracking-wider text-slate-400">
                Accounting
              </span>
            </div>
          </div>
        </div>

        <nav className="flex-1 space-y-0.5 overflow-y-auto px-3 py-4" aria-label="Primary">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                className={({ isActive }) =>
                  cn(
                    'flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors',
                    isActive
                      ? 'bg-emerald-50 text-emerald-700'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900',
                  )
                }
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{item.label}</span>
              </NavLink>
            );
          })}
        </nav>

        <div className="border-t border-slate-200 p-3">
          {currentMember && (
            <div className="rounded-lg bg-slate-50 p-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="truncate text-xs font-semibold text-slate-800">
                  {currentMember.display_name}
                </span>
                <Badge tone={currentMember.role === 'admin' ? 'emerald' : 'slate'}>
                  {currentMember.role}
                </Badge>
              </div>
              {isDemoMode && members.length > 0 && (
                <div className="mt-2">
                  <label htmlFor="demo-actor-select" className="block text-[10px] text-slate-500">
                    Sandbox Actor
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

      {/* Mobile Drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-900/40"
            onClick={() => setMobileNavOpen(false)}
          />
          <div className="relative flex w-64 flex-col bg-white shadow-xl">
            <div className="flex h-14 items-center justify-between border-b border-slate-200 px-4">
              <span className="text-sm font-bold text-slate-900">MESSFLOW</span>
              <button
                type="button"
                aria-label="Close navigation"
                onClick={() => setMobileNavOpen(false)}
                className="rounded-md p-1 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <nav className="flex-1 space-y-0.5 overflow-y-auto p-3">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    onClick={() => setMobileNavOpen(false)}
                    className={({ isActive }) =>
                      cn(
                        'flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium',
                        isActive
                          ? 'bg-emerald-50 text-emerald-700'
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

      {/* Main Content Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-15 items-center justify-between gap-3 border-b border-slate-200 bg-white/95 px-4 backdrop-blur-xs lg:px-6">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              aria-label="Open navigation"
              onClick={() => setMobileNavOpen(true)}
              className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50 lg:hidden"
            >
              <Menu className="h-4 w-4" />
            </button>

            <div className="flex items-center rounded-lg border border-slate-200 bg-slate-50 p-0.5">
              <button
                type="button"
                aria-label="Previous month"
                onClick={() => onChangeMonth(shiftMonthId(activeMonthId, -1))}
                className="rounded-md p-1 text-slate-600 hover:bg-white hover:text-slate-900"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <span className="min-w-32 px-2 text-center text-xs font-semibold text-slate-800">
                {formatMonthLabel(activeMonthId)}
              </span>
              <button
                type="button"
                aria-label="Next month"
                onClick={() => onChangeMonth(shiftMonthId(activeMonthId, 1))}
                className="rounded-md p-1 text-slate-600 hover:bg-white hover:text-slate-900"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {isDemoMode ? (
              <Badge tone="amber">Local Sandbox</Badge>
            ) : (
              <Badge tone="emerald">PostgreSQL Live</Badge>
            )}
          </div>
        </header>

        <main className="flex-1 p-4 pb-20 lg:p-6 lg:pb-8">{children}</main>
      </div>

      {/* Mobile Bottom Quick Nav */}
      <nav
        aria-label="Mobile quick navigation"
        className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-4 border-t border-slate-200 bg-white lg:hidden"
      >
        {[
          { to: '/dashboard', label: 'Home', icon: LayoutDashboard },
          { to: '/meals', label: 'Meals', icon: CalendarDays },
          { to: '/expenses', label: 'Expenses', icon: Receipt },
          { to: '/members', label: 'Members', icon: Users },
        ].map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              className={({ isActive }) =>
                cn(
                  'flex flex-col items-center gap-0.5 py-2 text-[11px] font-medium',
                  isActive ? 'text-emerald-700' : 'text-slate-500',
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
  );
}
