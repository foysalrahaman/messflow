import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  BarChart3,
  Bell,
  CheckCheck,
  ChevronDown,
  ChevronRight,
  LogOut,
  Maximize2,
  Megaphone,
  MessageCircle,
  Pencil,
  Receipt,
  Search,
  Settings,
  UserCheck,
  Users,
  Utensils,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Badge, MemberAvatar } from '@/components/ui/Primitives';
import { useAuth } from '@/contexts/AuthContext';
import { useLanguage } from '@/contexts/LanguageContext';
import { formatBdt } from '@/lib/money';
import type { Member } from '@/types/domain';

export interface UnifiedNotificationItem {
  id: string;
  source: 'chat' | 'announcement' | 'poll' | 'bill_reminder' | 'daily_meal_summary' | 'activity';
  title: string;
  body: string;
  createdAt: string;
  isUnread: boolean;
  link: string;
  actor?: Member;
  markReadAction?: () => Promise<void>;
}

function formatRelativeTime(iso: string): string {
  const diffMs = Date.now() - new Date(iso).getTime();
  const mins = Math.max(0, Math.floor(diffMs / 60_000));
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h`;
  const days = Math.floor(hrs / 24);
  return `${days}d`;
}

function getTimeBucket(iso: string, isUnread: boolean): 'new' | 'today' | 'yesterday' | 'earlier' {
  if (isUnread && Date.now() - new Date(iso).getTime() < 6 * 3_600_000) {
    return 'new';
  }
  const d = new Date(iso);
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfYesterday = startOfToday - 86_400_000;
  const ts = d.getTime();
  if (ts >= startOfToday) return 'today';
  if (ts >= startOfYesterday) return 'yesterday';
  return 'earlier';
}

function useClickOutside(
  ref: React.RefObject<HTMLElement | null>,
  open: boolean,
  onClose: () => void,
) {
  useEffect(() => {
    if (!open) return;
    const onMouseDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        onClose();
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('mousedown', onMouseDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onMouseDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [ref, open, onClose]);
}

export function MessengerHeaderButton({
  members,
  unreadChatCount,
}: {
  members: Member[];
  unreadChatCount: number;
}) {
  const { repository, currentMember } = useAuth();
  const { t } = useLanguage();
  const navigate = useNavigate();

  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState<'all' | 'unread'>('all');
  const [search, setSearch] = useState('');
  const wrapRef = useRef<HTMLDivElement | null>(null);

  useClickOutside(wrapRef, open, () => setOpen(false));

  const memberMap = useMemo(() => {
    const map = new Map<string, Member>();
    for (const m of members) map.set(m.id, m);
    return map;
  }, [members]);

  const chatQuery = useQuery({
    queryKey: ['header-chat-preview', currentMember?.id, open],
    enabled: Boolean(currentMember && open),
    queryFn: () => repository.listChatMessages(150),
  });

  const threads = useMemo(() => {
    if (!currentMember) return [];
    const allMsgs = (chatQuery.data ?? []).filter((m) => !m.is_deleted);

    const groupMsgs = allMsgs.filter((m) => !m.recipient_id);
    const lastGroupMsg = groupMsgs[groupMsgs.length - 1];
    const groupUnread = groupMsgs.filter(
      (m) =>
        m.sender_id !== currentMember.id &&
        !(m.read_by_member_ids ?? []).includes(currentMember.id),
    ).length;

    const result: Array<{
      id: string;
      name: string;
      subtitle: string;
      time: string | null;
      unreadCount: number;
      isGroup: boolean;
      isInactiveMember?: boolean;
      member?: Member;
    }> = [];

    if (currentMember.is_active) {
      result.push({
        id: 'group',
        name: t('Mess Group & Community', 'মেস গ্রুপ ও কমিউনিটি'),
        subtitle: lastGroupMsg
          ? `${lastGroupMsg.sender_id === currentMember.id ? t('You', 'আপনি') : memberMap.get(lastGroupMsg.sender_id)?.display_name ?? '?'}: ${lastGroupMsg.body}`
          : t('Group chat, polls & mess updates', 'গ্রুপ চ্যাট, পোল ও মেস আপডেট'),
        time: lastGroupMsg ? formatRelativeTime(lastGroupMsg.created_at) : null,
        unreadCount: groupUnread,
        isGroup: true,
      });
    }

    const others = members.filter((m) => m.id !== currentMember.id);
    for (const m of others) {
      const dmMsgs = allMsgs.filter(
        (msg) =>
          (msg.sender_id === currentMember.id && msg.recipient_id === m.id) ||
          (msg.sender_id === m.id && msg.recipient_id === currentMember.id),
      );
      const lastDm = dmMsgs[dmMsgs.length - 1];
      const dmUnread = dmMsgs.filter(
        (msg) =>
          msg.sender_id === m.id &&
          !(msg.read_by_member_ids ?? []).includes(currentMember.id),
      ).length;

      result.push({
        id: m.id,
        name: m.display_name,
        subtitle: lastDm
          ? `${lastDm.sender_id === currentMember.id ? t('You: ', 'আপনি: ') : ''}${lastDm.body}`
          : t(`Message ${m.display_name}`, `${m.display_name}-কে মেসেজ দিন`),
        time: lastDm ? formatRelativeTime(lastDm.created_at) : null,
        unreadCount: dmUnread,
        isGroup: false,
        isInactiveMember: !m.is_active,
        member: m,
      });
    }

    const q = search.trim().toLowerCase();
    return result.filter((item) => {
      if (filter === 'unread' && item.unreadCount === 0) return false;
      if (!q) return true;
      return item.name.toLowerCase().includes(q) || item.subtitle.toLowerCase().includes(q);
    });
  }, [chatQuery.data, currentMember, members, memberMap, filter, search, t]);

  return (
    <div ref={wrapRef} className="relative">
      <button
        type="button"
        aria-label={t('Messenger', 'মেসেঞ্জার')}
        title={t('Mess Group Chat', 'মেস গ্রুপ চ্যাট')}
        onClick={() => setOpen((v) => !v)}
        className={`relative flex h-8 w-8 items-center justify-center rounded-xl border transition-colors sm:h-9 sm:w-9 ${
          open
            ? 'border-[#762BFF] bg-violet-50 text-[#762BFF] dark:bg-violet-950/60 dark:text-violet-300'
            : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
        }`}
      >
        <MessageCircle className="h-4 w-4" />
        {unreadChatCount > 0 && (
          <span className="absolute -top-1.5 -right-1.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-[#762BFF] px-1 text-[10px] font-bold text-white shadow-xs">
            {unreadChatCount > 99 ? '99+' : unreadChatCount}
          </span>
        )}
      </button>

      {open && (
        <div className="fixed inset-x-3 top-16 z-50 sm:absolute sm:inset-x-auto sm:right-0 sm:top-11 sm:w-[360px] rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#181C28] shadow-2xl overflow-hidden">
          <div className="px-4 pt-3.5 pb-2.5 border-b border-slate-100 dark:border-slate-800 space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-slate-900 dark:text-slate-100">
                {t('Chats', 'চ্যাটসমূহ')}
              </h3>
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  navigate('/communication?tab=messages');
                }}
                className="p-1.5 rounded-full text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                title={t('Open full Messenger', 'ফুল মেসেঞ্জার খুলুন')}
              >
                <Maximize2 className="h-4 w-4" />
              </button>
            </div>

            <div className="flex items-center gap-2 rounded-full bg-slate-100 dark:bg-slate-800 px-3 py-1.5">
              <Search className="h-3.5 w-3.5 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t('Search Mess Chat', 'মেসেজ খুঁজুন')}
                className="w-full bg-transparent text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none"
              />
            </div>

            <div className="flex items-center gap-1.5">
              {(['all', 'unread'] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setFilter(tab)}
                  className={`rounded-full px-3 py-1 text-xs font-semibold transition-colors ${
                    filter === tab
                      ? 'bg-violet-100 text-[#762BFF] dark:bg-violet-950/80 dark:text-violet-300'
                      : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  {tab === 'all' ? t('All', 'সব') : t('Unread', 'না পড়া')}
                </button>
              ))}
            </div>
          </div>

          <div className="max-h-80 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/60">
            {threads.length === 0 ? (
              <p className="py-8 text-center text-xs text-slate-500">
                {t('No matching conversations', 'কোনো চ্যাট পাওয়া যায়নি')}
              </p>
            ) : (
              threads.map((th) => (
                <button
                  key={th.id}
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    navigate(`/communication?tab=messages&thread=${encodeURIComponent(th.id)}`);
                  }}
                  className="w-full flex items-center gap-3 px-4 py-2.5 text-left hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors"
                >
                  {th.isGroup ? (
                    <div className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#762BFF] to-indigo-600 text-white shadow-xs">
                      <Users className="h-4 w-4" />
                      <span className="absolute bottom-0 right-0 h-2.5 w-2.5 rounded-full border-2 border-white dark:border-[#181C28] bg-emerald-500" />
                    </div>
                  ) : (
                    <MemberAvatar
                      member={{
                        display_name: th.member?.display_name ?? th.name,
                        avatar_url: th.member?.avatar_url,
                      }}
                      size="sm"
                    />
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {th.name}
                        {th.isInactiveMember && (
                          <span className="ml-1.5 rounded-full bg-amber-100 dark:bg-amber-950/60 px-1.5 py-0.5 text-[9px] font-medium text-amber-700 dark:text-amber-300">
                            {t('Inactive', 'নিষ্ক্রিয়')}
                          </span>
                        )}
                      </span>
                      {th.time && (
                        <span className="text-[10px] text-slate-400 shrink-0">{th.time}</span>
                      )}
                    </div>
                    <div
                      className={`text-xs truncate ${
                        th.unreadCount > 0
                          ? 'font-semibold text-slate-900 dark:text-slate-100'
                          : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {th.subtitle}
                    </div>
                  </div>
                  {th.unreadCount > 0 && (
                    <span className="h-2.5 w-2.5 rounded-full bg-[#762BFF] shrink-0" />
                  )}
                </button>
              ))
            )}
          </div>

          <div className="border-t border-slate-100 dark:border-slate-800 p-2 text-center">
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                navigate('/communication?tab=messages');
              }}
              className="w-full rounded-xl py-1.5 text-xs font-semibold text-[#762BFF] dark:text-violet-400 hover:bg-violet-50 dark:hover:bg-violet-950/40"
            >
              {t('See all in Messenger', 'পুরো মেসেঞ্জারে দেখুন')}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export function NotificationsHeaderBell({
  members,
  activeMonthId,
  totalBadgeCount,
}: {
  members: Member[];
  activeMonthId: string;
  totalBadgeCount: number;
}) {
  const { repository, currentMember } = useAuth();
  const { t } = useLanguage();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState<'all' | 'unread'>('all');
  const [showPrevious, setShowPrevious] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);

  useClickOutside(wrapRef, open, () => setOpen(false));

  const memberMap = useMemo(() => {
    const map = new Map<string, Member>();
    for (const m of members) map.set(m.id, m);
    return map;
  }, [members]);

  const feedQuery = useQuery({
    queryKey: ['header-fb-notifications', currentMember?.id, activeMonthId, open],
    enabled: Boolean(currentMember && open),
    queryFn: async (): Promise<UnifiedNotificationItem[]> => {
      if (!currentMember) return [];
      const [chats, announcements, polls, inAppNotifs, monthData] = await Promise.all([
        repository.listChatMessages(30),
        repository.listAnnouncements(),
        repository.listPolls(),
        repository.listInAppNotifications(currentMember.id, 30),
        repository.getMonthData(activeMonthId),
      ]);

      const items: UnifiedNotificationItem[] = [];

      // 1. Recent chat messages (only show Group messages to active members; always show 1-on-1 DMs)
      for (const msg of chats.filter((m) => {
        if (m.is_deleted || m.sender_id === currentMember.id) return false;
        if (!m.recipient_id) return currentMember.is_active;
        return m.recipient_id === currentMember.id;
      })) {
        const sender = memberMap.get(msg.sender_id);
        const isUnread = !(msg.read_by_member_ids ?? []).includes(currentMember.id);
        items.push({
          id: `chat-${msg.id}`,
          source: 'chat',
          title: `${sender?.display_name ?? t('Member', 'সদস্য')} ${t('sent a message', 'মেসেজ পাঠিয়েছেন')}`,
          body: msg.body,
          createdAt: msg.created_at,
          isUnread,
          link: '/communication?tab=messages',
          actor: sender,
          markReadAction: () => repository.markChatMessagesRead([msg.id], currentMember.id),
        });
      }

      // 2. Announcements (respect inactive_reason: meals_only still sees rent/billing, general, rules, urgent)
      const isInactive = !currentMember.is_active;
      const inactiveReason = currentMember.inactive_reason ?? 'meals_only';
      for (const ann of announcements) {
        if (isInactive) {
          if (inactiveReason === 'all_facilities') continue;
          if (inactiveReason === 'accessories_only' && (ann.category === 'billing' || ann.category === 'rules')) continue;
          if (inactiveReason !== 'accessories_only' && ann.category === 'meals') continue;
        }
        const author = memberMap.get(ann.created_by);
        const isUnread = !ann.read_by_member_ids.includes(currentMember.id);
        items.push({
          id: `ann-${ann.id}`,
          source: 'announcement',
          title: `${author?.display_name ?? t('Admin', 'অ্যাডমিন')}: ${ann.title}`,
          body: ann.body,
          createdAt: ann.created_at,
          isUnread,
          link: '/communication?tab=announcements',
          actor: author,
          markReadAction: () => repository.markAnnouncementRead(ann.id, currentMember.id),
        });
      }

      // 3. Polls (active or pending approval)
      for (const poll of polls.filter(
        (p) => p.status === 'active' || p.status === 'pending_approval',
      )) {
        const creator = memberMap.get(poll.created_by);
        const hasVoted = poll.votes.some((v) => v.member_id === currentMember.id);
        items.push({
          id: `poll-${poll.id}`,
          source: 'poll',
          title:
            poll.status === 'pending_approval'
              ? t('Poll awaiting approval', 'পোল অনুমোদনের অপেক্ষায়')
              : t('Active Mess Poll', 'চলমান মেস পোল'),
          body: `${poll.question} (${poll.votes.length} ${t('votes', 'ভোট')})`,
          createdAt: poll.created_at,
          isUnread: poll.status === 'active' && !hasVoted,
          link: '/communication?tab=polls',
          actor: creator,
        });
      }

      // 4. Automated In-App Notifications (hide daily_meal_summary when inactive for meals)
      for (const n of inAppNotifs) {
        if (
          isInactive &&
          n.type === 'daily_meal_summary' &&
          inactiveReason !== 'accessories_only'
        ) {
          continue;
        }
        items.push({
          id: `notif-${n.id}`,
          source:
            n.type === 'bill_reminder'
              ? 'bill_reminder'
              : n.type === 'daily_meal_summary'
                ? 'daily_meal_summary'
                : 'activity',
          title: n.title,
          body: n.body,
          createdAt: n.created_at,
          isUnread: !n.is_read,
          link: n.link || '/communication?tab=notifications',
          markReadAction: () => repository.markNotificationsRead(currentMember.id, [n.id]),
        });
      }

      // 5. Yesterday & Today Mess Activity Snapshot (meals & expenses)
      const now = new Date();
      const todayStr = now.toISOString().slice(0, 10);
      const yestDate = new Date(now.getTime() - 86_400_000);
      const yestStr = yestDate.toISOString().slice(0, 10);

      for (const [label, dateStr, isoStamp] of [
        [t("Today's Mess Activity", 'আজকের মেস আপডেট'), todayStr, now.toISOString()],
        [t("Yesterday's Mess Summary", 'গতকালের মেস সামারি'), yestStr, yestDate.toISOString()],
      ] as const) {
        const dayMeals = monthData.mealEntries.filter(
          (e) => e.meal_date === dateStr && e.is_active,
        );
        const dayGuests = monthData.guestMealEntries.filter(
          (g) => g.meal_date === dateStr && !g.is_voided,
        );
        const dayExpenses = monthData.expenses.filter(
          (ex) => ex.expense_date === dateStr && !ex.is_reversed && ex.approval_status === 'approved',
        );
        const totalUnits =
          (dayMeals.reduce((s, e) => s + e.units_milli, 0) +
            dayGuests.reduce((s, g) => s + g.units_milli, 0)) /
          1000;
        const totalExpPaisa = dayExpenses.reduce((s, ex) => s + ex.amount_paisa, 0);

        if (totalUnits > 0 || totalExpPaisa > 0) {
          items.push({
            id: `activity-${dateStr}`,
            source: 'activity',
            title: label,
            body: `${totalUnits.toFixed(1).replace(/\.0$/, '')} ${t('meals', 'মিল')} · ${formatBdt(totalExpPaisa)} ${t('spent', 'খরচ')}`,
            createdAt: isoStamp,
            isUnread: false,
            link: '/meals',
          });
        }
      }

      items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      return items;
    },
  });

  const filteredItems = useMemo(() => {
    const list = feedQuery.data ?? [];
    const byTab = filter === 'unread' ? list.filter((i) => i.isUnread) : list;
    return showPrevious ? byTab : byTab.slice(0, 8);
  }, [feedQuery.data, filter, showPrevious]);

  const hasMorePrevious = useMemo(() => {
    const list = feedQuery.data ?? [];
    const byTab = filter === 'unread' ? list.filter((i) => i.isUnread) : list;
    return byTab.length > 8 && !showPrevious;
  }, [feedQuery.data, filter, showPrevious]);

  const grouped = useMemo(() => {
    const buckets: Record<'new' | 'today' | 'yesterday' | 'earlier', UnifiedNotificationItem[]> = {
      new: [],
      today: [],
      yesterday: [],
      earlier: [],
    };
    for (const item of filteredItems) {
      buckets[getTimeBucket(item.createdAt, item.isUnread)].push(item);
    }
    return buckets;
  }, [filteredItems]);

  const handleMarkAllRead = async () => {
    if (!currentMember) return;
    await repository.markNotificationsRead(currentMember.id);
    const items = feedQuery.data ?? [];
    await Promise.all(
      items
        .filter((i) => i.isUnread && i.markReadAction)
        .map((i) => i.markReadAction!()),
    );
    await queryClient.invalidateQueries({ queryKey: ['comm-unread-count'] });
    await queryClient.invalidateQueries({ queryKey: ['header-fb-notifications'] });
  };

  const renderBadgeIcon = (source: UnifiedNotificationItem['source']) => {
    switch (source) {
      case 'chat':
        return (
          <span className="flex h-5 w-5 items-center justify-center rounded-full bg-[#762BFF] text-white ring-2 ring-white dark:ring-[#181C28]">
            <MessageCircle className="h-2.5 w-2.5" />
          </span>
        );
      case 'announcement':
        return (
          <span className="flex h-5 w-5 items-center justify-center rounded-full bg-amber-500 text-white ring-2 ring-white dark:ring-[#181C28]">
            <Megaphone className="h-2.5 w-2.5" />
          </span>
        );
      case 'poll':
        return (
          <span className="flex h-5 w-5 items-center justify-center rounded-full bg-emerald-500 text-white ring-2 ring-white dark:ring-[#181C28]">
            <BarChart3 className="h-2.5 w-2.5" />
          </span>
        );
      case 'bill_reminder':
        return (
          <span className="flex h-5 w-5 items-center justify-center rounded-full bg-rose-500 text-white ring-2 ring-white dark:ring-[#181C28]">
            <Receipt className="h-2.5 w-2.5" />
          </span>
        );
      default:
        return (
          <span className="flex h-5 w-5 items-center justify-center rounded-full bg-indigo-500 text-white ring-2 ring-white dark:ring-[#181C28]">
            <Utensils className="h-2.5 w-2.5" />
          </span>
        );
    }
  };

  const sectionLabels: Array<{ key: keyof typeof grouped; label: string }> = [
    { key: 'new', label: t('New', 'নতুন') },
    { key: 'today', label: t('Today', 'আজকে') },
    { key: 'yesterday', label: t('Yesterday', 'গতকাল') },
    { key: 'earlier', label: t('Earlier', 'আগের') },
  ];

  return (
    <div ref={wrapRef} className="relative">
      <button
        type="button"
        aria-label="Notifications"
        title={t('Notifications & Updates', 'নোটিফিকেশন ও আপডেট')}
        onClick={() => setOpen((v) => !v)}
        className={`relative flex h-8 w-8 items-center justify-center rounded-xl border transition-colors sm:h-9 sm:w-9 ${
          open
            ? 'border-[#762BFF] bg-violet-50 text-[#762BFF] dark:bg-violet-950/60 dark:text-violet-300'
            : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
        }`}
      >
        <Bell className="h-4 w-4" />
        {totalBadgeCount > 0 && (
          <span className="absolute -top-1.5 -right-1.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-rose-600 px-1 text-[10px] font-bold text-white shadow-xs">
            {totalBadgeCount > 99 ? '99+' : totalBadgeCount}
          </span>
        )}
      </button>

      {open && (
        <div className="fixed inset-x-3 top-16 z-50 sm:absolute sm:inset-x-auto sm:right-0 sm:top-11 sm:w-[390px] rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#181C28] shadow-2xl overflow-hidden">
          <div className="px-4 pt-3.5 pb-2.5 border-b border-slate-100 dark:border-slate-800 space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-slate-900 dark:text-slate-100">
                {t('Notifications', 'নোটিফিকেশন')}
              </h3>
              <button
                type="button"
                onClick={() => void handleMarkAllRead()}
                className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold text-[#762BFF] dark:text-violet-400 hover:bg-violet-50 dark:hover:bg-violet-950/40"
              >
                <CheckCheck className="h-3.5 w-3.5" />
                {t('Mark all read', 'সব পড়া হয়েছে')}
              </button>
            </div>

            <div className="flex items-center gap-1.5">
              {(['all', 'unread'] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setFilter(tab)}
                  className={`rounded-full px-3 py-1 text-xs font-semibold transition-colors ${
                    filter === tab
                      ? 'bg-violet-100 text-[#762BFF] dark:bg-violet-950/80 dark:text-violet-300'
                      : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  {tab === 'all' ? t('All', 'সব') : t('Unread', 'না পড়া')}
                </button>
              ))}
            </div>
          </div>

          <div className="max-h-[420px] overflow-y-auto px-2 py-2 space-y-3">
            {feedQuery.isLoading ? (
              <p className="py-8 text-center text-xs text-slate-500">
                {t('Loading updates...', 'আপডেট লোড হচ্ছে...')}
              </p>
            ) : filteredItems.length === 0 ? (
              <p className="py-8 text-center text-xs text-slate-500">
                {t('No notifications to show.', 'দেখানোর মতো কোনো নোটিফিকেশন নেই।')}
              </p>
            ) : (
              sectionLabels.map(({ key, label }) => {
                const list = grouped[key];
                if (list.length === 0) return null;
                return (
                  <div key={key} className="space-y-1">
                    <div className="px-2 text-xs font-bold text-slate-700 dark:text-slate-300">
                      {label}
                    </div>
                    {list.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={async () => {
                          if (item.markReadAction) {
                            await item.markReadAction();
                            await queryClient.invalidateQueries({ queryKey: ['comm-unread-count'] });
                          }
                          setOpen(false);
                          navigate(item.link);
                        }}
                        className={`w-full flex items-start gap-3 rounded-xl px-2.5 py-2 text-left transition-colors hover:bg-slate-100 dark:hover:bg-slate-800/70 ${
                          item.isUnread ? 'bg-violet-50/40 dark:bg-violet-950/20' : ''
                        }`}
                      >
                        <div className="relative shrink-0 mt-0.5">
                          {item.actor ? (
                            <MemberAvatar
                              member={{
                                display_name: item.actor.display_name,
                                avatar_url: item.actor.avatar_url,
                              }}
                              size="md"
                            />
                          ) : (
                            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-violet-100 dark:bg-violet-950/60 text-[#762BFF]">
                              <Bell className="h-4 w-4" />
                            </div>
                          )}
                          <div className="absolute -bottom-0.5 -right-0.5">
                            {renderBadgeIcon(item.source)}
                          </div>
                        </div>

                        <div className="min-w-0 flex-1">
                          <p className="text-xs leading-snug text-slate-900 dark:text-slate-100">
                            <span className="font-semibold">{item.title}</span>{' '}
                            <span className="text-slate-600 dark:text-slate-300 line-clamp-2">
                              — {item.body}
                            </span>
                          </p>
                          <p
                            className={`mt-1 text-[11px] font-medium ${
                              item.isUnread
                                ? 'text-[#762BFF] dark:text-violet-400'
                                : 'text-slate-400 dark:text-slate-500'
                            }`}
                          >
                            {formatRelativeTime(item.createdAt)}
                          </p>
                        </div>

                        {item.isUnread && (
                          <span className="mt-3 h-2.5 w-2.5 rounded-full bg-[#762BFF] shrink-0" />
                        )}
                      </button>
                    ))}
                  </div>
                );
              })
            )}
          </div>

          {hasMorePrevious && (
            <div className="border-t border-slate-100 dark:border-slate-800 p-2">
              <button
                type="button"
                onClick={() => setShowPrevious(true)}
                className="w-full rounded-xl bg-slate-100 dark:bg-slate-800 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors"
              >
                {t('See previous notifications', 'আগের নোটিফিকেশনগুলো দেখুন')}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function ProfileHeaderMenu({
  members,
  onOpenProfileModal,
}: {
  members: Member[];
  onOpenProfileModal: () => void;
}) {
  const { currentMember, isDemoMode, signOut, switchDemoMember } = useAuth();
  const { t } = useLanguage();
  const navigate = useNavigate();

  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);

  useClickOutside(wrapRef, open, () => setOpen(false));

  if (!currentMember) return null;

  const isPrivileged = currentMember.role === 'admin' || currentMember.role === 'manager';

  return (
    <div ref={wrapRef} className="relative">
      <button
        type="button"
        aria-label="Account menu"
        title={currentMember.display_name}
        onClick={() => setOpen((v) => !v)}
        className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-slate-200 bg-violet-100 text-xs font-bold text-violet-700 transition-all hover:ring-2 hover:ring-[#762BFF]/40 dark:border-slate-700 dark:bg-slate-800 dark:text-violet-300"
      >
        {currentMember.avatar_url ? (
          <img
            src={currentMember.avatar_url}
            alt={currentMember.display_name}
            className="h-full w-full rounded-full object-cover"
          />
        ) : (
          <span>{currentMember.display_name.slice(0, 1).toUpperCase()}</span>
        )}
        <span className="absolute -bottom-0.5 -right-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-slate-200 text-slate-700 ring-2 ring-white dark:bg-slate-700 dark:text-slate-200 dark:ring-slate-900">
          <ChevronDown className="h-2.5 w-2.5" />
        </span>
      </button>

      {open && (
        <div className="fixed inset-x-3 top-16 z-50 sm:absolute sm:inset-x-auto sm:right-0 sm:top-11 sm:w-[320px] rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#181C28] shadow-2xl p-3 space-y-2.5">
          {/* Profile Card */}
          <div className="rounded-xl border border-slate-200/80 dark:border-slate-700/80 bg-slate-50/70 dark:bg-slate-800/50 p-3 shadow-xs space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2.5">
                <MemberAvatar
                  member={{
                    display_name: currentMember.display_name,
                    avatar_url: currentMember.avatar_url,
                  }}
                  size="md"
                />
                <div className="min-w-0">
                  <div className="truncate text-sm font-bold text-slate-900 dark:text-slate-100">
                    {currentMember.display_name}
                  </div>
                  <div className="truncate text-xs text-slate-500 dark:text-slate-400">
                    {currentMember.room_number || currentMember.full_name}
                  </div>
                </div>
              </div>
              <Badge tone={currentMember.role === 'admin' ? 'indigo' : 'slate'}>
                {currentMember.role}
              </Badge>
            </div>

            {isDemoMode && members.length > 0 && (
              <div>
                <label htmlFor="demo-actor-select" className="block text-[10px] text-slate-500">
                  {t('Preview Role', 'রোল প্রিভিউ')}
                </label>
                <select
                  id="demo-actor-select"
                  value={currentMember.id}
                  onChange={(e) => void switchDemoMember(e.target.value)}
                  className="mt-0.5 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 text-xs text-slate-700 dark:text-slate-200"
                >
                  {members.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.display_name} ({m.role})
                    </option>
                  ))}
                </select>
              </div>
            )}

            <button
              type="button"
              onClick={() => {
                setOpen(false);
                onOpenProfileModal();
              }}
              className="w-full flex items-center justify-center gap-1.5 rounded-lg bg-slate-200/80 dark:bg-slate-700/80 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-300/80 dark:hover:bg-slate-700 transition-colors"
            >
              <Pencil className="h-3.5 w-3.5" />
              {t('Edit My Profile', 'প্রোফাইল এডিট করুন')}
            </button>
          </div>

          {/* Menu Links */}
          <div className="space-y-0.5">
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                navigate('/my-account');
              }}
              className="w-full flex items-center justify-between rounded-xl px-2.5 py-2 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              <span className="flex items-center gap-2.5">
                <span className="flex h-8 w-8 items-center justify-center rounded-full bg-slate-200/80 dark:bg-slate-700 text-slate-700 dark:text-slate-200">
                  <UserCheck className="h-4 w-4" />
                </span>
                {t('My Account & Ledger', 'আমার হিসাব ও লেজার')}
              </span>
              <ChevronRight className="h-4 w-4 text-slate-400" />
            </button>

            {isPrivileged && (
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  navigate('/settings');
                }}
                className="w-full flex items-center justify-between rounded-xl px-2.5 py-2 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              >
                <span className="flex items-center gap-2.5">
                  <span className="flex h-8 w-8 items-center justify-center rounded-full bg-slate-200/80 dark:bg-slate-700 text-slate-700 dark:text-slate-200">
                    <Settings className="h-4 w-4" />
                  </span>
                  {t('Settings & Rules', 'সেটিংস ও নিয়মাবলি')}
                </span>
                <ChevronRight className="h-4 w-4 text-slate-400" />
              </button>
            )}

            {!isDemoMode && (
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  void signOut();
                }}
                className="w-full flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-sm font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors"
              >
                <span className="flex h-8 w-8 items-center justify-center rounded-full bg-rose-100 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400">
                  <LogOut className="h-4 w-4" />
                </span>
                {t('Sign out', 'সাইন আউট')}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
