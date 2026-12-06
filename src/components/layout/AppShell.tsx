import React, { useEffect, useMemo, useState } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  BarChart3,
  CalendarDays,
  Camera,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Crop,
  History,
  Landmark,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquare,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  PartyPopper,
  Pencil,
  Receipt,
  Scale,
  Send,
  Settings,
  Sparkles,
  Sun,
  UserCheck,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { useLanguage } from '@/contexts/LanguageContext';
import { formatMonthLabel, getCurrentMonthId, shiftMonthId } from '@/lib/calendar';
import { formatBdt } from '@/lib/money';
import type { Member } from '@/types/domain';
import { Badge, Button, FieldLabel, Modal, cn } from '@/components/ui/Primitives';
import { AvatarCropper } from '@/components/AvatarCropper';
import {
  MessengerHeaderButton,
  NotificationsHeaderBell,
} from '@/components/layout/HeaderPopovers';

interface NavItem {
  to: string;
  label: string;
  bnLabel: string;
  icon: React.ComponentType<{ className?: string }>;
  iconBg: string;
  section: 'core' | 'finance' | 'closing';
}

const NAV_ITEMS: NavItem[] = [
  { to: '/dashboard', label: 'Dashboard', bnLabel: 'ড্যাশবোর্ড', icon: LayoutDashboard, iconBg: 'from-[#762BFF] to-indigo-600', section: 'core' },
  { to: '/my-account', label: 'My Account', bnLabel: 'আমার হিসাব', icon: UserCheck, iconBg: 'from-sky-500 to-blue-600', section: 'core' },
  { to: '/meals', label: 'Daily Meals', bnLabel: 'দৈনিক মিল', icon: CalendarDays, iconBg: 'from-amber-500 to-orange-500', section: 'core' },
  { to: '/communication', label: 'Messages', bnLabel: 'যোগাযোগ', icon: MessageSquare, iconBg: 'from-violet-600 to-fuchsia-600', section: 'core' },
  { to: '/expenses', label: 'Expenses', bnLabel: 'খরচ', icon: Receipt, iconBg: 'from-rose-500 to-pink-600', section: 'finance' },
  { to: '/deposits', label: 'Deposits', bnLabel: 'জমা', icon: Wallet, iconBg: 'from-emerald-500 to-teal-600', section: 'finance' },
  { to: '/fund', label: 'Central Fund', bnLabel: 'সেন্ট্রাল ফান্ড', icon: Landmark, iconBg: 'from-indigo-500 to-blue-600', section: 'finance' },
  { to: '/members', label: 'Members', bnLabel: 'মেম্বার', icon: Users, iconBg: 'from-cyan-500 to-sky-600', section: 'finance' },
  { to: '/settlements', label: 'Monthly Settlement', bnLabel: 'মাসিক নিষ্পত্তি', icon: Scale, iconBg: 'from-purple-500 to-violet-600', section: 'closing' },
  { to: '/history', label: 'Monthly History', bnLabel: 'মাসিক ইতিহাস', icon: History, iconBg: 'from-blue-500 to-indigo-600', section: 'closing' },
  { to: '/reports', label: 'Reports', bnLabel: 'রিপোর্ট', icon: BarChart3, iconBg: 'from-teal-500 to-emerald-600', section: 'closing' },
  { to: '/settings', label: 'Settings', bnLabel: 'সেটিংস', icon: Settings, iconBg: 'from-slate-600 to-slate-800', section: 'closing' },
];

function getBillEmoji(title: string): string {
  const t = title.toLowerCase();
  if (t.includes('rent') || t.includes('home') || t.includes('basha')) return '🏠';
  if (t.includes('electric') || t.includes('current')) return '⚡';
  if (t.includes('wifi') || t.includes('net') || t.includes('internet')) return '📶';
  if (t.includes('pani') || t.includes('water')) return '💧';
  if (t.includes('gas')) return '🔥';
  if (t.includes('bua') || t.includes('maid')) return '🧹';
  return '🧾';
}

function getSuggestedReplies(
  title: string,
  body: string,
  currentMember: Member | null,
): string[] {
  const text = `${title} ${body}`.toLowerCase();
  if (
    text.includes('bill') ||
    text.includes('rent') ||
    text.includes('electricity') ||
    text.includes('wifi') ||
    text.includes('pani') ||
    text.includes('gas') ||
    text.includes('last date') ||
    text.includes('pay')
  ) {
    return ['Paid ✅', 'Will pay today 💸', 'Got it 👍'];
  }
  if (text.includes('welcome to the mess') || text.includes('আমাদের মেসে আপনাকে স্বাগতম')) {
    return ['Thank you! 🙏', 'Happy to be here! 🎉'];
  }
  if (
    text.includes('approved a new member') ||
    text.includes('new member joined') ||
    text.includes('added to the mess')
  ) {
    const isSelf =
      currentMember &&
      (text.includes(currentMember.display_name.toLowerCase()) ||
        (currentMember.email ? text.includes(currentMember.email.toLowerCase()) : false));
    return isSelf
      ? ['Thank you everyone! 🙏', 'Happy to join! 😊']
      : ['Welcome! 🎉', 'Congrats! 👏', '👍'];
  }
  if (
    text.includes('clean') ||
    text.includes('bazar') ||
    text.includes('musbe') ||
    text.includes('task') ||
    text.includes('duty')
  ) {
    return ['Done ✅', 'On it 👍', 'Okay, noted'];
  }
  return ['Got it 👍', 'Okay, noted', 'Thanks!'];
}

export function AppShell({
  activeMonthId,
  onChangeMonth,
  members,
  liveMillRatePaisa = 10000,
  isDemoPreview: _isDemoPreview = true,
  children,
}: {
  activeMonthId: string;
  onChangeMonth: (nextMonthId: string) => void;
  members: Member[];
  liveMillRatePaisa?: number;
  isDemoPreview?: boolean;
  children: React.ReactNode;
}) {
  const { pathname } = useLocation();
  const { repository, currentMember, isDemoMode, signOut, switchDemoMember, refreshProfile } =
    useAuth();
  const { lang, setLang, t } = useLanguage();

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);
  const queryClient = useQueryClient();
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [dismissedBillBanner, setDismissedBillBanner] = useState(false);
  const [noticeTitle, setNoticeTitle] = useState('');
  const [noticeBody, setNoticeBody] = useState('');
  const [noticeTargetId, setNoticeTargetId] = useState('');
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [replyError, setReplyError] = useState<string | null>(null);
  const [sendingQuickNoticeId, setSendingQuickNoticeId] = useState<string | null>(null);
  const [profileOpen, setProfileOpen] = useState(false);
  const [profDisplayName, setProfDisplayName] = useState('');
  const [profFullName, setProfFullName] = useState('');
  const [profPhone, setProfPhone] = useState('');
  const [profRoom, setProfRoom] = useState('');
  const [profAvatar, setProfAvatar] = useState<string | null>(null);
  const [cropSource, setCropSource] = useState<string | null>(null);
  const [profError, setProfError] = useState<string | null>(null);
  const [profSaving, setProfSaving] = useState(false);

  const commUnreadQuery = useQuery({
    queryKey: ['comm-unread-count', currentMember?.id],
    enabled: Boolean(currentMember),
    refetchInterval: 15_000,
    queryFn: async () => {
      if (!currentMember) return { total: 0, unreadChat: 0 };
      const [msgs, anns, notifs] = await Promise.all([
        repository.listChatMessages(100),
        repository.listAnnouncements(),
        repository.listInAppNotifications(currentMember.id, 50),
      ]);
      const unreadChat = msgs.filter(
        (m) =>
          !m.is_deleted &&
          m.sender_id !== currentMember.id &&
          !(m.read_by_member_ids ?? []).includes(currentMember.id),
      ).length;
      const unreadAnn = anns.filter(
        (a) => !a.read_by_member_ids.includes(currentMember.id),
      ).length;
      const unreadNotifs = notifs.filter((n) => !n.is_read).length;
      return { total: unreadChat + unreadAnn + unreadNotifs, unreadChat };
    },
  });
  const commUnreadCount = commUnreadQuery.data?.total ?? 0;
  const unreadChatCount = commUnreadQuery.data?.unreadChat ?? 0;

  const openProfileModal = () => {
    if (!currentMember) return;
    setProfDisplayName(currentMember.display_name);
    setProfFullName(currentMember.full_name);
    setProfPhone(currentMember.phone ?? '');
    setProfRoom(currentMember.room_number ?? '');
    setProfAvatar(currentMember.avatar_url ?? null);
    setCropSource(null);
    setProfError(null);
    setProfileOpen(true);
  };
  const [now, setNow] = useState(() => new Date());
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    try {
      return window.localStorage.getItem('messflow_theme_v1') === 'dark' ? 'dark' : 'light';
    } catch {
      return 'light';
    }
  });

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    try {
      window.localStorage.setItem('messflow_theme_v1', theme);
    } catch {
      // ignore storage errors
    }
  }, [theme]);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const [localReadMap, setLocalReadMap] = useState<Record<string, string>>(() => {
    try {
      const raw = window.localStorage.getItem(`messflow_notice_read_${currentMember?.id ?? 'anon'}`);
      return raw ? (JSON.parse(raw) as Record<string, string>) : {};
    } catch {
      return {};
    }
  });

  const markNoticesReadLocally = (ids: string[]) => {
    if (!currentMember || ids.length === 0) return;
    const ts = new Date().toISOString();
    setLocalReadMap((prev) => {
      const next = { ...prev };
      for (const id of ids) next[id] = ts;
      try {
        window.localStorage.setItem(`messflow_notice_read_${currentMember.id}`, JSON.stringify(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  const billsQuery = useQuery({
    queryKey: ['recurring-bills'],
    queryFn: () => repository.listRecurringBills(),
    enabled: Boolean(currentMember),
  });

  const noticesQuery = useQuery({
    queryKey: ['mess-notices'],
    queryFn: () => repository.listNotices(),
    enabled: Boolean(currentMember),
  });

  const todayDay = new Date().getDate();
  const billPaymentsQuery = useQuery({
    queryKey: ['bill-payments', activeMonthId],
    queryFn: () => repository.listBillPayments(activeMonthId),
    enabled: Boolean(currentMember),
  });

  const upcomingBills = useMemo(() => {
    const payments = billPaymentsQuery.data ?? [];
    return (billsQuery.data ?? []).filter((b) => {
      if (!b.is_active) return false;
      const diff = b.due_day - todayDay;
      if (diff < 0 || diff > 2) return false;
      if (
        currentMember &&
        payments.some((p) => p.bill_id === b.id && p.member_id === currentMember.id)
      ) {
        return false;
      }
      return true;
    });
  }, [billsQuery.data, billPaymentsQuery.data, currentMember, todayDay]);

  const visibleNotices = useMemo(() => {
    if (!currentMember) return [];
    return (noticesQuery.data ?? []).filter(
      (n) =>
        !n.target_member_id ||
        n.target_member_id === currentMember.id ||
        currentMember.role === 'admin',
    );
  }, [noticesQuery.data, currentMember]);

  const getNoticeUnreadForMember = (
    notice: (typeof visibleNotices)[number],
    memberId: string,
  ): number => {
    const lastRead = notice.read_at_by_member?.[memberId] ?? localReadMap[notice.id];
    const isMarkedInArray = notice.read_by_member_ids.includes(memberId);
    let count = 0;
    if (
      notice.created_by !== memberId &&
      !isMarkedInArray &&
      (!lastRead || lastRead < notice.created_at)
    ) {
      count += 1;
    }
    for (const r of notice.replies) {
      if (r.member_id !== memberId && (!lastRead || r.created_at > lastRead)) {
        count += 1;
      }
    }
    return count;
  };

  const joinRequestsQuery = useQuery({
    queryKey: ['join-requests'],
    queryFn: () => repository.listJoinRequests(),
    enabled: currentMember?.role === 'admin',
  });

  const pendingJoinRequests = useMemo(
    () => (joinRequestsQuery.data ?? []).filter((r) => r.status === 'pending'),
    [joinRequestsQuery.data],
  );

  const unseenThankYouPayment = useMemo(() => {
    if (!currentMember) return null;
    const payments = billPaymentsQuery.data ?? [];
    return payments.find((p) => p.member_id === currentMember.id && !p.thanked_seen_at) ?? null;
  }, [billPaymentsQuery.data, currentMember]);

  const unseenThankYouBill = useMemo(() => {
    if (!unseenThankYouPayment) return null;
    return (billsQuery.data ?? []).find((b) => b.id === unseenThankYouPayment.bill_id) ?? null;
  }, [billsQuery.data, unseenThankYouPayment]);

  const unreadNoticesCount = useMemo(() => {
    if (!currentMember) return 0;
    return visibleNotices.reduce(
      (sum, n) => sum + getNoticeUnreadForMember(n, currentMember.id),
      0,
    );
  }, [visibleNotices, currentMember]);

  const totalBadgeCount =
    unreadNoticesCount + upcomingBills.length + pendingJoinRequests.length;

  return (
    <div className="min-h-screen overflow-x-clip bg-[#F3F5FB] text-[#17213A] lg:flex print:block print:bg-white">
      {/* Desktop Collapsible Fixed-Height Sidebar */}
      <aside
        aria-label="Desktop sidebar"
        className={cn(
          'hidden lg:sticky lg:top-0 lg:flex lg:h-screen lg:shrink-0 lg:flex-col lg:border-r lg:border-[#E5EAF3] lg:bg-[#FAFBFE] lg:transition-[width] lg:duration-200 print:hidden',
          sidebarCollapsed ? 'lg:w-18' : 'lg:w-60',
        )}
      >
        <div className="flex h-16 items-center justify-between px-4">
          <a
            href="/"
            aria-label="MessFlow Dashboard"
            className="flex items-center gap-2.5 overflow-hidden rounded-xl transition-opacity hover:opacity-85"
          >
            <img
              src="/logo.png"
              alt="MessFlow logo"
              className="h-9 w-9 shrink-0 rounded-xl bg-white object-contain p-0.5 shadow-xs ring-1 ring-slate-200/70"
            />
            {!sidebarCollapsed && (
              <div className="min-w-0">
                <span className="block truncate text-[17px] font-extrabold tracking-tight leading-tight">
                  <span className="text-[#151438]">Mess</span>
                  <span className="text-[#6d00ff]">Flow</span>
                </span>
                <span className="block truncate text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  Smart Ledger
                </span>
              </div>
            )}
          </a>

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
                      : 'text-slate-600 hover:bg-white hover:text-slate-900 dark:text-slate-300 dark:hover:bg-white/10 dark:hover:text-white',
                  )
                }
              >
                <span
                  className={cn(
                    'flex h-7 w-7 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br text-white shadow-xs',
                    item.iconBg,
                  )}
                >
                  <Icon className="h-3.5 w-3.5" />
                </span>
                {!sidebarCollapsed && (
                  <span className="truncate">{lang === 'bn' ? item.bnLabel : item.label}</span>
                )}
              </NavLink>
            );
          })}
        </nav>

        <div className="border-t border-slate-200/70 p-3">
          {currentMember && !sidebarCollapsed && (
            <div className="rounded-2xl border border-slate-200/70 bg-white p-3 shadow-2xs">
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                  {currentMember.avatar_url ? (
                    <img
                      src={currentMember.avatar_url}
                      alt={currentMember.display_name}
                      className="h-7 w-7 shrink-0 rounded-full object-cover ring-1 ring-violet-200"
                    />
                  ) : (
                    <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-violet-100 text-xs font-bold text-violet-700">
                      {currentMember.display_name.slice(0, 1).toUpperCase()}
                    </div>
                  )}
                  <div className="min-w-0">
                    <span className="block truncate text-xs font-bold text-slate-800">
                      {currentMember.display_name}
                    </span>
                    {currentMember.room_number && (
                      <span className="block truncate text-[10px] text-slate-400">
                        {currentMember.room_number}
                      </span>
                    )}
                  </div>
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
              <Button
                variant="ghost"
                size="sm"
                className="mt-2 w-full justify-start text-slate-600"
                onClick={openProfileModal}
              >
                <Pencil className="h-3.5 w-3.5" />
                My Profile
              </Button>
              {!isDemoMode && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="mt-1 w-full justify-start text-slate-600"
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
          <div className="relative mt-auto flex max-h-[84vh] w-full flex-col rounded-t-3xl border-t border-slate-200/80 bg-white shadow-2xl">
            <div className="flex flex-col items-center pt-2.5 pb-1">
              <span className="h-1 w-10 rounded-full bg-slate-300" />
            </div>
            <div className="flex items-center justify-between border-b border-slate-200/70 px-4 py-2.5">
              <div className="flex items-center gap-2">
                <img src="/logo.png" alt="MESSFLOW" className="h-6 w-6 rounded-md object-contain" />
                <span className="text-sm font-bold text-slate-900">
                  {t('All Features', 'সব মেনু')}
                </span>
              </div>
              <button
                type="button"
                aria-label="Close navigation"
                onClick={() => setMobileNavOpen(false)}
                className="flex h-9 w-9 items-center justify-center rounded-full bg-slate-100 text-slate-600 hover:bg-slate-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {currentMember && (
              <div className="border-b border-slate-200/70 px-4 py-3">
                <div className="flex items-center justify-between gap-2 rounded-2xl border border-slate-200/70 bg-slate-50/70 p-2.5">
                  <div className="flex min-w-0 items-center gap-2.5">
                    {currentMember.avatar_url ? (
                      <img
                        src={currentMember.avatar_url}
                        alt={currentMember.display_name}
                        className="h-9 w-9 shrink-0 rounded-full object-cover ring-1 ring-violet-200"
                      />
                    ) : (
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-violet-100 text-xs font-bold text-violet-700">
                        {currentMember.display_name.slice(0, 1).toUpperCase()}
                      </div>
                    )}
                    <div className="min-w-0">
                      <span className="block truncate text-xs font-bold text-slate-800">
                        {currentMember.display_name}
                      </span>
                      <span className="block truncate text-[10px] text-slate-500">
                        {currentMember.room_number || currentMember.email || 'Mess Member'}
                      </span>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <Badge tone={currentMember.role === 'admin' ? 'indigo' : 'slate'}>
                      {currentMember.role}
                    </Badge>
                    {!isDemoMode && (
                      <button
                        type="button"
                        onClick={() => {
                          setMobileNavOpen(false);
                          void signOut();
                        }}
                        aria-label="Sign out"
                        title={t('Sign out', 'লগআউট')}
                        className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] font-semibold text-rose-700"
                      >
                        <LogOut className="h-3 w-3" />
                        {t('Sign out', 'লগআউট')}
                      </button>
                    )}
                  </div>
                </div>
                {isDemoMode && members.length > 0 && (
                  <div className="mt-2">
                    <select
                      id="mobile-demo-actor-select"
                      aria-label="Preview Role"
                      value={currentMember.id}
                      onChange={(e) => void switchDemoMember(e.target.value)}
                      className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-700"
                    >
                      {members.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.display_name} ({m.role})
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>
            )}

            <nav
              className="grid flex-1 grid-cols-3 gap-2 overflow-y-auto p-3.5 pb-[calc(1rem+env(safe-area-inset-bottom))]"
              aria-label="Mobile menu"
            >
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    onClick={() => setMobileNavOpen(false)}
                    className={({ isActive }) =>
                      cn(
                        'flex flex-col items-center justify-center gap-1.5 rounded-2xl border p-3 text-center transition-all active:scale-95',
                        isActive
                          ? 'border-violet-300 bg-violet-100/80 text-violet-800 shadow-2xs'
                          : 'border-slate-200/70 bg-slate-50/70 text-slate-700 hover:bg-slate-100',
                      )
                    }
                  >
                    <div
                      className={cn(
                        'flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br text-white shadow-xs',
                        item.iconBg,
                      )}
                    >
                      <Icon className="h-4 w-4" />
                    </div>
                    <span className="line-clamp-1 text-[11px] font-semibold">
                      {lang === 'bn' ? item.bnLabel : item.label}
                    </span>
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
        <header className="sticky top-0 z-30 flex min-h-14 flex-nowrap items-center justify-between gap-1.5 border-b border-slate-200/70 bg-white/90 px-3 pt-[calc(0.5rem+env(safe-area-inset-top))] pb-2 backdrop-blur-xs sm:min-h-16 sm:gap-2 sm:px-4 lg:px-6 print:hidden">
          <div className="flex min-w-0 items-center gap-2">
            <Link
              to="/dashboard"
              aria-label="MessFlow Dashboard"
              className="flex shrink-0 items-center gap-1.5 rounded-lg transition-opacity hover:opacity-85 lg:hidden"
            >
              <img
                src="/logo.png"
                alt="MessFlow"
                className="h-7 w-7 rounded-lg bg-white object-contain p-0.5 ring-1 ring-slate-200/70 sm:h-8 sm:w-8"
              />
              <span className="hidden text-sm font-extrabold tracking-tight sm:inline">
                <span className="text-[#151438]">Mess</span>
                <span className="text-[#6d00ff]">Flow</span>
              </span>
            </Link>

            <div className="flex min-w-0 items-center rounded-xl border border-slate-200/80 bg-[#f6f7fb] p-0.5">
              <button
                type="button"
                aria-label="Previous month"
                onClick={() => onChangeMonth(shiftMonthId(activeMonthId, -1))}
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-slate-600 hover:bg-white hover:text-slate-900 sm:h-8 sm:w-8"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <span className="truncate px-1.5 text-center text-[11px] font-semibold whitespace-nowrap text-slate-800 sm:min-w-28 sm:px-2 sm:text-xs">
                {formatMonthLabel(activeMonthId)}
              </span>
              <button
                type="button"
                aria-label="Next month"
                disabled={activeMonthId >= getCurrentMonthId()}
                onClick={() => {
                  if (activeMonthId < getCurrentMonthId()) {
                    onChangeMonth(shiftMonthId(activeMonthId, 1));
                  }
                }}
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-slate-600 hover:bg-white hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-35 sm:h-8 sm:w-8"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <div className="hidden items-center gap-1.5 rounded-full border border-[#E5EAF3] bg-[#F3F5FB] px-3 py-1 text-xs text-[#17213A] md:flex">
              <Clock className="h-3.5 w-3.5 text-[#762BFF]" />
              <span className="font-mono-num font-bold">
                {now.toLocaleTimeString('en-US', {
                  hour: '2-digit',
                  minute: '2-digit',
                  second: '2-digit',
                  hour12: true,
                })}
              </span>
              <span className="text-[#71819F]">
                · {now.toLocaleDateString('en-GB', { day: '2-digit', month: 'short' })}
              </span>
            </div>

            <div className="hidden items-center gap-1.5 rounded-full border border-violet-200/80 bg-violet-50 px-3 py-1 text-xs sm:flex">
              <span className="font-medium text-violet-700">
                {t('Live Mill Rate:', 'লাইভ মিল রেট:')}
              </span>
              <span className="font-mono-num font-bold text-violet-900">
                {formatBdt(liveMillRatePaisa)}
              </span>
            </div>

            <div
              role="group"
              aria-label="Language switch"
              className="inline-flex items-center rounded-xl border border-slate-200 bg-white p-0.5 shadow-2xs"
            >
              <button
                type="button"
                onClick={() => setLang('en')}
                className={cn(
                  'cursor-pointer rounded-lg px-2 py-1 text-[11px] font-bold transition-colors',
                  lang === 'en'
                    ? 'bg-[#762BFF] text-white'
                    : 'text-slate-600 hover:text-slate-900',
                )}
              >
                EN
              </button>
              <button
                type="button"
                onClick={() => setLang('bn')}
                className={cn(
                  'cursor-pointer rounded-lg px-2 py-1 text-[11px] font-bold transition-colors',
                  lang === 'bn'
                    ? 'bg-[#762BFF] text-white'
                    : 'text-slate-600 hover:text-slate-900',
                )}
              >
                BN
              </button>
            </div>

            <button
              type="button"
              aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              title={theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
              onClick={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
              className="flex h-8 w-8 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 transition-all duration-200 hover:bg-slate-50 hover:text-[#762BFF] active:scale-95 sm:h-9 sm:w-9"
            >
              {theme === 'dark' ? (
                <Sun className="h-4 w-4 text-amber-400" />
              ) : (
                <Moon className="h-4 w-4" />
              )}
            </button>

            <MessengerHeaderButton members={members} unreadChatCount={unreadChatCount} />

            <NotificationsHeaderBell
              members={members}
              activeMonthId={activeMonthId}
              totalBadgeCount={commUnreadCount + totalBadgeCount}
            />

            {currentMember && (
              <button
                type="button"
                aria-label="My Profile"
                title="My Profile"
                onClick={openProfileModal}
                className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-slate-200 bg-violet-100 text-xs font-bold text-violet-700 transition-colors hover:ring-2 hover:ring-violet-300 sm:h-9 sm:w-9 lg:hidden"
              >
                {currentMember.avatar_url ? (
                  <img
                    src={currentMember.avatar_url}
                    alt={currentMember.display_name}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <span>{currentMember.display_name.slice(0, 1).toUpperCase()}</span>
                )}
              </button>
            )}
          </div>
        </header>

        {/* Print-Only Statement Header */}
        <div className="hidden border-b border-slate-300 pb-3 mb-4 items-center justify-between print:flex">
          <div className="flex items-center gap-2.5">
            <img src="/logo.png" alt="MESSFLOW" className="h-8 w-8 object-contain" />
            <div>
              <p className="text-base font-bold tracking-tight text-slate-900">
                MESSFLOW — Accounting Statement
              </p>
              <p className="text-xs text-slate-600">
                Period: {formatMonthLabel(activeMonthId)} ({activeMonthId})
              </p>
            </div>
          </div>
          <div className="text-right text-xs text-slate-600">
            <p className="font-mono-num font-semibold text-slate-900">
              Mill Rate · {formatBdt(liveMillRatePaisa)}
            </p>
            <p>Generated: {new Date().toISOString().slice(0, 10)}</p>
          </div>
        </div>

        <main className="mx-auto w-full max-w-[1360px] flex-1 p-3.5 pb-24 sm:p-4 lg:p-6 lg:pb-8 print:max-w-none print:p-0 print:pb-0">
          {upcomingBills.length > 0 && !dismissedBillBanner && (
            <div className="relative mb-4 flex items-start justify-between gap-2.5 overflow-hidden rounded-2xl border border-[#DFCFFF] bg-gradient-to-br from-[#F3EAFF] to-[#E9DAFF] px-3 py-2.5 text-[#17213A] shadow-xs sm:mb-5 sm:items-center sm:px-4 sm:py-3 print:hidden">
              <div className="pointer-events-none absolute -right-5 -bottom-6 h-24 w-24 rounded-full bg-[#D7BDFD]/45" />
              <div className="relative flex min-w-0 flex-1 items-start gap-2.5 sm:items-center sm:gap-3">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-white text-base shadow-2xs ring-1 ring-[#E2D4FC] sm:h-10 sm:w-10 sm:text-lg">
                  {upcomingBills.some((b) => b.due_day === todayDay) ? '🚨' : '⏰'}
                </span>
                <div className="flex min-w-0 flex-wrap items-center gap-1.5 sm:gap-2">
                  <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#762BFF] sm:text-xs">
                    {t('Bill Due:', 'বিল বাকি:')}
                  </span>
                  {upcomingBills.map((b) => {
                    const splitCount = Math.max(1, members.length);
                    const mySharePaisa = Math.round(b.amount_paisa / splitCount);
                    const left = b.due_day - todayDay;
                    const isToday = left === 0;
                    const when = isToday ? 'DUE TODAY!' : `Due in ${left} day${left > 1 ? 's' : ''}`;
                    return (
                      <span
                        key={b.id}
                        className="inline-flex flex-wrap items-center gap-1.5 rounded-xl bg-white/95 px-2.5 py-1 text-[11px] font-bold text-[#17213A] shadow-2xs ring-1 ring-[#E5EAF3] sm:px-3 sm:py-1.5 sm:text-xs"
                      >
                        <span>{getBillEmoji(b.title)}</span>
                        <span>{b.title}</span>
                        <span className="font-mono-num text-[#762BFF]">{formatBdt(mySharePaisa)}</span>
                        {splitCount > 1 && (
                          <span className="hidden text-[10px] font-medium text-slate-400 sm:inline">
                            (your share of {formatBdt(b.amount_paisa)})
                          </span>
                        )}
                        <span
                          className={cn(
                            'rounded-md px-1.5 py-0.5 text-[10px] font-extrabold uppercase',
                            isToday
                              ? 'animate-pulse bg-[#EF4444]/12 text-[#EF4444]'
                              : 'bg-[#F59E0B]/15 text-amber-700',
                          )}
                        >
                          {when}
                        </span>
                      </span>
                    );
                  })}
                </div>
              </div>
              <button
                type="button"
                aria-label="Dismiss bill alert"
                onClick={() => setDismissedBillBanner(true)}
                className="relative shrink-0 rounded-xl bg-white/90 px-2.5 py-1 text-[11px] font-bold text-[#71819F] ring-1 ring-[#E5EAF3] transition-colors hover:bg-white hover:text-[#17213A] sm:px-3 sm:py-1.5 sm:text-xs"
              >
                {t('Dismiss', 'বন্ধ')}
              </button>
            </div>
          )}
          {children}
        </main>

      <Modal
        open={notifOpen}
        onClose={() => setNotifOpen(false)}
        title="Notifications &amp; Mess Notices"
        description="Upcoming utility bill reminders and messages from Admin."
      >
        <div className="space-y-4">
          {upcomingBills.length > 0 && (
            <div className="space-y-2">
              <p className="text-xs font-bold uppercase tracking-wide text-amber-700">
                Upcoming Bill Deadlines (Next 2 Days)
              </p>
              {upcomingBills.map((b) => {
                const splitCount = Math.max(1, members.length);
                const mySharePaisa = Math.round(b.amount_paisa / splitCount);
                const left = b.due_day - todayDay;
                return (
                  <div
                    key={b.id}
                    className="flex items-center justify-between rounded-xl border border-amber-200 bg-amber-50/70 px-3 py-2 text-xs"
                  >
                    <div>
                      <p className="font-bold text-slate-900">{b.title}</p>
                      <p className="text-slate-600">
                        {left === 0 ? 'Last date TODAY!' : `Due in ${left} day(s) (Day ${b.due_day})`}
                      </p>
                    </div>
                    <div className="text-right">
                      <span className="font-mono-num block font-bold text-slate-900">
                        {formatBdt(mySharePaisa)}
                      </span>
                      {splitCount > 1 && (
                        <span className="text-[10px] text-slate-500">
                          of {formatBdt(b.amount_paisa)} ÷ {splitCount}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {currentMember?.role === 'admin' && pendingJoinRequests.length > 0 && (
            <div className="space-y-2 rounded-xl border border-violet-200 bg-violet-50/70 p-3 text-xs">
              <div className="flex items-center justify-between gap-2">
                <p className="font-bold text-violet-900">
                  Pending Member Requests ({pendingJoinRequests.length})
                </p>
                <Link
                  to="/members"
                  onClick={() => setNotifOpen(false)}
                  className="font-semibold text-violet-700 hover:underline"
                >
                  Review in Members →
                </Link>
              </div>
              <div className="space-y-1">
                {pendingJoinRequests.map((req) => (
                  <p key={req.id} className="text-violet-800">
                    <strong>{req.display_name}</strong> ({req.full_name}) · {req.email}
                  </p>
                ))}
              </div>
            </div>
          )}

          {currentMember?.role === 'admin' && (
            <form
              className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50/80 p-3"
              onSubmit={async (e) => {
                e.preventDefault();
                if (!noticeTitle.trim() || !noticeBody.trim()) return;
                await repository.createNotice(
                  {
                    title: noticeTitle.trim(),
                    body: noticeBody.trim(),
                    target_member_id: noticeTargetId || null,
                  },
                  currentMember.id,
                );
                setNoticeTitle('');
                setNoticeBody('');
                setNoticeTargetId('');
                await queryClient.invalidateQueries({ queryKey: ['mess-notices'] });
              }}
            >
              <p className="text-xs font-bold text-slate-800">Send Notice / Task to Members</p>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <input
                  value={noticeTitle}
                  onChange={(e) => setNoticeTitle(e.target.value)}
                  placeholder="Title (e.g., Cleaning / Bazar)"
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                />
                <select
                  value={noticeTargetId}
                  onChange={(e) => setNoticeTargetId(e.target.value)}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                >
                  <option value="">All Members</option>
                  {members.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.display_name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex gap-2">
                <input
                  value={noticeBody}
                  onChange={(e) => setNoticeBody(e.target.value)}
                  placeholder="Message (e.g., Aj Niyam ghor musbe)"
                  className="flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                />
                <Button type="submit" size="sm">
                  <Send className="h-3.5 w-3.5" />
                  Send
                </Button>
              </div>
            </form>
          )}

          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-bold uppercase tracking-wide text-slate-500">
                Messages &amp; Feedback
              </p>
              {currentMember && visibleNotices.length > 0 && (
                <button
                  type="button"
                  disabled={unreadNoticesCount === 0}
                  onClick={async () => {
                    const unreadIds = visibleNotices
                      .filter((n) => getNoticeUnreadForMember(n, currentMember.id) > 0)
                      .map((n) => n.id);
                    if (unreadIds.length === 0) return;
                    markNoticesReadLocally(unreadIds);
                    await Promise.all(
                      unreadIds.map((id) => repository.markNoticeRead(id, currentMember.id)),
                    );
                    await queryClient.invalidateQueries({ queryKey: ['mess-notices'] });
                  }}
                  className={cn(
                    'rounded-lg px-2.5 py-1 text-[11px] font-bold transition-colors',
                    unreadNoticesCount > 0
                      ? 'bg-[#EDE2FF] text-[#762BFF] hover:bg-[#DFCFFF]'
                      : 'cursor-default bg-slate-100 text-slate-500',
                  )}
                >
                  {unreadNoticesCount > 0 ? `Mark all read (${unreadNoticesCount})` : 'All read ✓'}
                </button>
              )}
            </div>
            {visibleNotices.length === 0 ? (
              <p className="text-xs text-slate-500">No messages yet.</p>
            ) : (
              visibleNotices.map((n) => {
                const isRead = currentMember
                  ? getNoticeUnreadForMember(n, currentMember.id) === 0
                  : true;
                return (
                  <div
                    key={n.id}
                    className={cn(
                      'space-y-2 rounded-xl border p-3 text-xs',
                      isRead ? 'border-slate-200 bg-white' : 'border-violet-200 bg-violet-50/50',
                    )}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="font-bold text-slate-900">{n.title}</p>
                        <p className="mt-0.5 text-slate-700">{n.body}</p>
                      </div>
                      {!isRead && currentMember && (
                        <button
                          type="button"
                          onClick={async () => {
                            markNoticesReadLocally([n.id]);
                            await repository.markNoticeRead(n.id, currentMember.id);
                            await queryClient.invalidateQueries({ queryKey: ['mess-notices'] });
                          }}
                          className="shrink-0 rounded-md bg-violet-100 px-2 py-0.5 text-[10px] font-semibold text-violet-800 hover:bg-violet-200"
                        >
                          Mark read
                        </button>
                      )}
                    </div>

                    {n.replies.length > 0 && (
                      <div className="space-y-1 border-t border-slate-100 pt-2">
                        {n.replies.map((r) => (
                          <p key={r.id} className="text-[11px] text-slate-600">
                            <strong className="text-slate-800">{r.member_name}:</strong> {r.message}
                          </p>
                        ))}
                      </div>
                    )}

                    {currentMember && (() => {
                      const suggestions = getSuggestedReplies(n.title, n.body, currentMember);
                      const hasUsedQuickReply = n.replies.some(
                        (r) => r.member_id === currentMember.id && suggestions.includes(r.message),
                      );
                      return (
                      <div className="space-y-1.5 pt-1">
                        {!hasUsedQuickReply && suggestions.length > 0 && (
                        <div className="flex flex-wrap gap-1">
                          {suggestions.map((quick) => (
                            <button
                              key={quick}
                              type="button"
                              disabled={sendingQuickNoticeId === n.id}
                              onClick={async () => {
                                if (sendingQuickNoticeId === n.id) return;
                                setReplyError(null);
                                setSendingQuickNoticeId(n.id);
                                try {
                                  await repository.replyToNotice(n.id, quick, currentMember.id);
                                  await queryClient.invalidateQueries({ queryKey: ['mess-notices'] });
                                } catch (err) {
                                  setReplyError(
                                    err instanceof Error ? err.message : 'Failed to send reply.',
                                  );
                                } finally {
                                  setSendingQuickNoticeId(null);
                                }
                              }}
                              className="rounded-full border border-[#E5EAF3] bg-[#F3F5FB] px-2 py-0.5 text-[10px] font-semibold text-[#17213A] transition-colors hover:border-[#762BFF]/40 hover:bg-[#EDE2FF] hover:text-[#762BFF] disabled:opacity-50"
                            >
                              {quick}
                            </button>
                          ))}
                        </div>
                        )}
                        {replyError && (
                          <p className="text-[11px] font-medium text-rose-600">{replyError}</p>
                        )}
                        <form
                          className="flex gap-1.5"
                          onSubmit={async (e) => {
                            e.preventDefault();
                            const draft = (replyDrafts[n.id] ?? '').trim();
                            if (!draft) return;
                            setReplyError(null);
                            try {
                              await repository.replyToNotice(n.id, draft, currentMember.id);
                              setReplyDrafts((prev) => ({ ...prev, [n.id]: '' }));
                              await queryClient.invalidateQueries({ queryKey: ['mess-notices'] });
                            } catch (err) {
                              setReplyError(
                                err instanceof Error ? err.message : 'Failed to send reply.',
                              );
                            }
                          }}
                        >
                        <input
                          value={replyDrafts[n.id] ?? ''}
                          onChange={(e) =>
                            setReplyDrafts((prev) => ({ ...prev, [n.id]: e.target.value }))
                          }
                          placeholder="Write reply / feedback..."
                          className="flex-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px]"
                        />
                        <button
                          type="submit"
                          className="rounded-lg bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-slate-800"
                        >
                          Reply
                        </button>
                      </form>
                      </div>
                      );
                    })()}
                  </div>
                );
              })
            )}
          </div>
        </div>
      </Modal>
      </div>

      {/* Mobile Bottom One-Handed Quick Navigation (4-Item Simplified App Bar) */}
      <nav
        aria-label="Mobile quick navigation"
        className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-4 border-t border-slate-200/80 bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-md dark:border-slate-800 dark:bg-slate-900/95 lg:hidden print:hidden"
      >
        {[
          { to: '/dashboard', label: t('Home', 'হোম'), icon: LayoutDashboard, badge: 0 },
          { to: '/meals', label: t('Meals', 'মিল'), icon: CalendarDays, badge: 0 },
          {
            to: '/communication',
            label: t('Messages', 'মেসেজ'),
            icon: MessageSquare,
            badge: commUnreadCount,
          },
        ].map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              className={({ isActive }) =>
                cn(
                  'relative flex min-h-14 flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors',
                  isActive ? 'font-bold text-[#762BFF]' : 'text-slate-500 dark:text-slate-400',
                )
              }
            >
              {({ isActive }) => (
                <>
                  {isActive && (
                    <span className="absolute top-0 h-0.5 w-8 rounded-b-full bg-[#762BFF]" />
                  )}
                  <span className="relative">
                    <Icon className="h-4 w-4" />
                    {item.badge > 0 && (
                      <span className="absolute -right-2 -top-1.5 inline-flex min-w-4 items-center justify-center rounded-full bg-rose-600 px-1 text-[9px] font-bold text-white">
                        {item.badge > 99 ? '99+' : item.badge}
                      </span>
                    )}
                  </span>
                  <span>{item.label}</span>
                </>
              )}
            </NavLink>
          );
        })}
        <button
          type="button"
          onClick={() => setMobileNavOpen(true)}
          className={cn(
            'relative flex min-h-14 flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors',
            mobileNavOpen ? 'font-bold text-[#762BFF]' : 'text-slate-500 dark:text-slate-400',
          )}
        >
          <Menu className="h-4 w-4" />
          <span>{t('Menu', 'মেনু')}</span>
        </button>
      </nav>

      {/* Self-Service My Profile Modal */}
      <Modal
        open={profileOpen}
        onClose={() => setProfileOpen(false)}
        title="My Profile"
        description="Update your nickname, full name, phone number, room info, and profile picture (max 1 MB)."
      >
        <form
          className="space-y-4"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!currentMember) return;
            setProfError(null);
            if (profDisplayName.trim().length < 2 || profFullName.trim().length < 2) {
              setProfError('Nickname and Full Name must be at least 2 characters.');
              return;
            }
            setProfSaving(true);
            try {
              await repository.updateMyProfile(
                {
                  display_name: profDisplayName.trim(),
                  full_name: profFullName.trim(),
                  phone: profPhone.trim() || null,
                  room_number: profRoom.trim() || null,
                  avatar_url: profAvatar,
                },
                currentMember.id,
              );
              await Promise.all([
                refreshProfile(),
                queryClient.invalidateQueries({ queryKey: ['members'] }),
              ]);
              setProfileOpen(false);
            } catch (err) {
              setProfError(err instanceof Error ? err.message : 'Failed to update profile.');
            } finally {
              setProfSaving(false);
            }
          }}
        >
          {cropSource ? (
            <AvatarCropper
              imageSrc={cropSource}
              onCancel={() => setCropSource(null)}
              onApply={(cropped) => {
                setProfAvatar(cropped);
                setCropSource(null);
              }}
            />
          ) : (
            <div className="flex flex-wrap items-center gap-4">
              {profAvatar ? (
                <img
                  src={profAvatar}
                  alt="Profile preview"
                  className="h-14 w-14 shrink-0 rounded-full object-cover ring-2 ring-[#762BFF]/40"
                />
              ) : (
                <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-violet-100 text-lg font-bold text-violet-700">
                  {profDisplayName.slice(0, 1).toUpperCase() || 'M'}
                </div>
              )}
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-50">
                  <Camera className="h-3.5 w-3.5 text-[#762BFF]" />
                  <span>Upload Photo (Max 1 MB)</span>
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      e.target.value = '';
                      if (!file) return;
                      if (file.size > 1024 * 1024) {
                        setProfError('Profile picture must be 1 MB or smaller.');
                        return;
                      }
                      setProfError(null);
                      const reader = new FileReader();
                      reader.onload = () => {
                        if (typeof reader.result === 'string') {
                          setCropSource(reader.result);
                        }
                      };
                      reader.readAsDataURL(file);
                    }}
                  />
                </label>
                {profAvatar && (
                  <>
                    <button
                      type="button"
                      onClick={() => setCropSource(profAvatar)}
                      className="inline-flex items-center gap-1 rounded-lg border border-violet-200 bg-violet-50 px-2.5 py-1.5 text-[11px] font-semibold text-violet-700 hover:bg-violet-100"
                    >
                      <Crop className="h-3 w-3" />
                      Crop / Adjust
                    </button>
                    <button
                      type="button"
                      onClick={() => setProfAvatar(null)}
                      className="text-[11px] font-semibold text-rose-600 hover:underline"
                    >
                      Remove
                    </button>
                  </>
                )}
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <FieldLabel htmlFor="prof-display" label={t('Display Name / Nickname', 'নাম / ডাকনাম')} required>
              <input
                id="prof-display"
                value={profDisplayName}
                onChange={(e) => setProfDisplayName(e.target.value)}
                required
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </FieldLabel>
            <FieldLabel htmlFor="prof-full" label="Full Name" required>
              <input
                id="prof-full"
                value={profFullName}
                onChange={(e) => setProfFullName(e.target.value)}
                required
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </FieldLabel>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <FieldLabel htmlFor="prof-phone" label="Phone Number">
              <input
                id="prof-phone"
                type="tel"
                value={profPhone}
                onChange={(e) => setProfPhone(e.target.value)}
                placeholder="+8801..."
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </FieldLabel>
            <FieldLabel htmlFor="prof-room" label="Room Number / Info">
              <input
                id="prof-room"
                value={profRoom}
                onChange={(e) => setProfRoom(e.target.value)}
                placeholder="e.g., Room 1 / Seat 2"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </FieldLabel>
          </div>

          {profError && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
              {profError}
            </div>
          )}

          {currentMember && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-slate-50/70 px-3 py-2">
              <Link
                to="/my-account"
                onClick={() => setProfileOpen(false)}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#762BFF] hover:underline"
              >
                <UserCheck className="h-3.5 w-3.5" />
                {t('View My Account Statement →', 'আমার হিসাব দেখুন →')}
              </Link>
              {!isDemoMode && (
                <button
                  type="button"
                  onClick={() => {
                    setProfileOpen(false);
                    void signOut();
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-xs font-semibold text-rose-700 hover:bg-rose-100"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  {t('Sign out', 'লগআউট')}
                </button>
              )}
            </div>
          )}

          <div className="flex justify-end gap-2 border-t border-slate-200 pt-3">
            <Button type="button" variant="secondary" onClick={() => setProfileOpen(false)}>
              {t('Cancel', 'বাতিল')}
            </Button>
            <Button type="submit" loading={profSaving}>
              {t('Save Profile', 'সেভ করুন')}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Member Bill Paid Thank-You Celebration Animation */}
      {unseenThankYouPayment && unseenThankYouBill && currentMember && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Bill payment thank you"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs print:hidden"
        >
          <div className="relative w-full max-w-sm overflow-hidden rounded-3xl border border-emerald-200 bg-white p-6 text-center shadow-2xl">
            <div className="pointer-events-none absolute -top-6 -left-6 h-24 w-24 animate-ping rounded-full bg-emerald-200/40" />
            <div className="pointer-events-none absolute -right-6 -bottom-6 h-24 w-24 animate-pulse rounded-full bg-violet-200/40" />

            <div className="relative mx-auto flex h-16 w-16 animate-bounce items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white shadow-lg">
              <PartyPopper className="h-8 w-8" />
            </div>

            <div className="mt-4 flex items-center justify-center gap-1.5 text-emerald-700">
              <Sparkles className="h-4 w-4 animate-pulse" />
              <span className="text-xs font-bold uppercase tracking-wider">Payment Received</span>
              <Sparkles className="h-4 w-4 animate-pulse" />
            </div>

            <h2 className="mt-2 text-lg font-extrabold text-slate-900">
              {t(`Thank you, ${currentMember.display_name}!`, `ধন্যবাদ, ${currentMember.display_name}!`)} 🎉
            </h2>

            <p className="mt-2 text-sm leading-relaxed text-slate-600">
              {lang === 'bn' ? (
                <>
                  আপনার <strong className="text-slate-900">{unseenThankYouBill.title}</strong> (
                  <span className="font-mono-num font-bold text-emerald-700">
                    {formatBdt(unseenThankYouPayment.amount_paisa)}
                  </span>
                  ) দেওয়ার জন্য অসংখ্য ধন্যবাদ!
                </>
              ) : (
                <>
                  Thank you for paying your{' '}
                  <strong className="text-slate-900">{unseenThankYouBill.title}</strong> share of{' '}
                  <span className="font-mono-num font-bold text-emerald-700">
                    {formatBdt(unseenThankYouPayment.amount_paisa)}
                  </span>
                  !
                </>
              )}
            </p>

            <div className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700">
              <CheckCircle2 className="h-3.5 w-3.5" />
              Paid · {unseenThankYouPayment.month_id}
            </div>

            <div className="mt-5">
              <Button
                className="w-full"
                onClick={async () => {
                  await repository.markBillThankYouSeen(unseenThankYouPayment.id);
                  await queryClient.invalidateQueries({
                    queryKey: ['bill-payments', activeMonthId],
                  });
                }}
              >
                {t('Got it', 'ধন্যবাদ · ঠিক আছে')}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
