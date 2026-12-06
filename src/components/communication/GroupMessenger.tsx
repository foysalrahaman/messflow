import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  CheckCheck,
  Edit3,
  History,
  Lock,
  Reply,
  Search,
  Send,
  Smile,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { Button, ConfirmDialog, MemberAvatar, Modal } from '@/components/ui/Primitives';
import { useAuth } from '@/contexts/AuthContext';
import { useLanguage } from '@/contexts/LanguageContext';
import { getSupabaseClient, isSupabaseConfigured } from '@/lib/supabase';
import type { ChatMessage, Member, MessSettings } from '@/types/domain';

const QUICK_EMOJIS = ['👍', '❤️', '😂', '😮', '😢', '🙏', '🔥'];

interface GroupMessengerProps {
  members: Member[];
  settings: MessSettings;
  onUnreadChange?: () => void;
}

export function GroupMessenger({ members, settings, onUnreadChange }: GroupMessengerProps) {
  const { repository, currentMember } = useAuth();
  const { t } = useLanguage();
  const [searchParams, setSearchParams] = useSearchParams();

  const initialThread =
    searchParams.get('thread') ||
    (currentMember?.is_active ? 'group' : (members.find((m) => m.id !== currentMember?.id)?.id ?? 'group'));
  const [activeThread, setActiveThread] = useState<string>(initialThread);
  const [mobileShowList, setMobileShowList] = useState(false);
  const [threadSearch, setThreadSearch] = useState('');

  useEffect(() => {
    const paramThread = searchParams.get('thread');
    if (paramThread && paramThread !== activeThread) {
      setActiveThread(paramThread);
      setMobileShowList(false);
    }
  }, [searchParams, activeThread]);

  const selectThread = (threadId: string) => {
    setActiveThread(threadId);
    setMobileShowList(false);
    setReplyTo(null);
    const next = new URLSearchParams(searchParams);
    next.set('tab', 'messages');
    next.set('thread', threadId);
    setSearchParams(next, { replace: true });
  };

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [composerText, setComposerText] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  const [editingMsg, setEditingMsg] = useState<ChatMessage | null>(null);
  const [editDraft, setEditDraft] = useState('');
  const [historyMsg, setHistoryMsg] = useState<ChatMessage | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ChatMessage | null>(null);
  const [reactionPickerId, setReactionPickerId] = useState<string | null>(null);
  const [composerEmojiOpen, setComposerEmojiOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [boxHeight, setBoxHeight] = useState<number | null>(null);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const otherMembers = useMemo(
    () => members.filter((m) => m.id !== currentMember?.id),
    [members, currentMember?.id],
  );
  const canUseCommunityGroup = Boolean(currentMember?.is_active);

  const memberMap = useMemo(() => {
    const map = new Map<string, Member>();
    for (const m of members) map.set(m.id, m);
    return map;
  }, [members]);

  const editWindowMinutes = settings.message_edit_window_minutes ?? 5;
  const isPrivileged =
    currentMember?.role === 'admin' || currentMember?.role === 'manager';

  // Fit chat box cleanly into remaining viewport height on any window size
  useEffect(() => {
    const updateHeight = () => {
      if (!containerRef.current || typeof window === 'undefined') return;
      const rect = containerRef.current.getBoundingClientRect();
      const isMobile = window.innerWidth < 1024;
      const bottomReserve = isMobile ? 76 : 20;
      const available = Math.floor(window.innerHeight - rect.top - bottomReserve);
      setBoxHeight(Math.max(320, available));
    };
    updateHeight();
    window.addEventListener('resize', updateHeight);
    return () => window.removeEventListener('resize', updateHeight);
  }, [searchOpen, replyTo]);

  const loadMessages = useCallback(async () => {
    try {
      const list = await repository.listChatMessages(200);
      setMessages(list);
      if (currentMember) {
        const unreadIds = list
          .filter((m) => {
            if (m.sender_id === currentMember.id) return false;
            if ((m.read_by_member_ids ?? []).includes(currentMember.id)) return false;
            if (activeThread === 'group') return !m.recipient_id;
            return m.sender_id === activeThread && m.recipient_id === currentMember.id;
          })
          .map((m) => m.id);
        if (unreadIds.length > 0) {
          await repository.markChatMessagesRead(unreadIds, currentMember.id);
          onUnreadChange?.();
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load messages');
    } finally {
      setLoading(false);
    }
  }, [repository, currentMember, activeThread, onUnreadChange]);

  useEffect(() => {
    void loadMessages();
  }, [loadMessages]);

  // Realtime subscription + polling fallback
  useEffect(() => {
    let channel: ReturnType<ReturnType<typeof getSupabaseClient>['channel']> | null = null;
    if (isSupabaseConfigured) {
      try {
        const supabase = getSupabaseClient();
        channel = supabase
          .channel('messflow-chat-room')
          .on(
            'postgres_changes',
            { event: '*', schema: 'public', table: 'mess_chat_messages' },
            () => void loadMessages(),
          )
          .on(
            'postgres_changes',
            { event: '*', schema: 'public', table: 'mess_message_reactions' },
            () => void loadMessages(),
          )
          .on(
            'postgres_changes',
            { event: '*', schema: 'public', table: 'mess_message_reads' },
            () => void loadMessages(),
          )
          .subscribe();
      } catch {
        // Fallback to polling below
      }
    }
    const timer = window.setInterval(() => {
      void loadMessages();
    }, 8000);
    return () => {
      window.clearInterval(timer);
      if (channel && isSupabaseConfigured) {
        try {
          void getSupabaseClient().removeChannel(channel);
        } catch {
          // ignore
        }
      }
    };
  }, [loadMessages]);

  useEffect(() => {
    if (typeof bottomRef.current?.scrollIntoView === 'function') {
      bottomRef.current.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [messages.length]);

  const handleSend = async () => {
    if (!currentMember || !composerText.trim() || sending) return;
    setSending(true);
    setError(null);
    setComposerEmojiOpen(false);
    try {
      const sent = await repository.sendChatMessage(
        {
          body: composerText,
          reply_to_id: replyTo?.id ?? null,
          recipient_id: activeThread === 'group' ? null : activeThread,
        },
        currentMember.id,
      );
      setMessages((prev) => [...prev, sent]);
      setComposerText('');
      setReplyTo(null);
      if (textareaRef.current) {
        textareaRef.current.style.height = 'auto';
      }
      onUnreadChange?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to send message');
    } finally {
      setSending(false);
    }
  };

  const handleComposerChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    setComposerText(e.target.value);
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
      textareaRef.current.style.height = `${Math.min(textareaRef.current.scrollHeight, 112)}px`;
    }
  };

  const isMobileTouch = useMemo(() => {
    if (typeof window === 'undefined') return false;
    const coarse = typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
    const mobileUa = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(
      navigator.userAgent || '',
    );
    return coarse || mobileUa;
  }, []);

  const handleComposerKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
    if (isMobileTouch) {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        void handleSend();
      }
      return;
    }
    if (!e.shiftKey) {
      e.preventDefault();
      void handleSend();
    }
  };

  const canEditMessage = (msg: ChatMessage): boolean => {
    if (!currentMember || msg.is_deleted || msg.sender_id !== currentMember.id) return false;
    if (editWindowMinutes <= 0) return false;
    const elapsedMs = Date.now() - new Date(msg.created_at).getTime();
    return elapsedMs <= editWindowMinutes * 60_000;
  };

  const handleSaveEdit = async () => {
    if (!currentMember || !editingMsg || !editDraft.trim()) return;
    try {
      await repository.editChatMessage(editingMsg.id, editDraft, currentMember.id);
      setEditingMsg(null);
      setEditDraft('');
      await loadMessages();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to edit message');
    }
  };

  const handleConfirmDelete = async () => {
    if (!currentMember || !deleteTarget) return;
    try {
      await repository.deleteChatMessage(deleteTarget.id, currentMember.id);
      setDeleteTarget(null);
      await loadMessages();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete message');
    }
  };

  const handleToggleReaction = async (messageId: string, emoji: string) => {
    if (!currentMember) return;
    setReactionPickerId(null);
    try {
      await repository.toggleChatReaction(messageId, emoji, currentMember.id);
      await loadMessages();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to toggle reaction');
    }
  };

  const formatDividerTime = (iso: string) => {
    try {
      const d = new Date(iso);
      const today = new Date();
      const sameDay =
        d.getFullYear() === today.getFullYear() &&
        d.getMonth() === today.getMonth() &&
        d.getDate() === today.getDate();
      const time = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      return sameDay
        ? time
        : `${d.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' })} · ${time}`;
    } catch {
      return '';
    }
  };

  const threadList = useMemo(() => {
    if (!currentMember) return [];
    const nonDeleted = messages.filter((m) => !m.is_deleted);

    const groupMsgs = nonDeleted.filter((m) => !m.recipient_id);
    const lastGroup = groupMsgs[groupMsgs.length - 1];
    const groupUnread = groupMsgs.filter(
      (m) =>
        m.sender_id !== currentMember.id &&
        !(m.read_by_member_ids ?? []).includes(currentMember.id),
    ).length;

    const list: Array<{
      id: string;
      name: string;
      preview: string;
      unread: number;
      isGroup: boolean;
      isInactiveMember?: boolean;
      member?: Member;
    }> = [];

    if (canUseCommunityGroup) {
      list.push({
        id: 'group',
        name: t('Mess Group', 'মেস গ্রুপ'),
        preview: lastGroup
          ? `${lastGroup.sender_id === currentMember.id ? t('You: ', 'আপনি: ') : `${memberMap.get(lastGroup.sender_id)?.display_name ?? '?'}: `}${lastGroup.body}`
          : t('Everyone · Group Chat', 'সবার গ্রুপ চ্যাট'),
        unread: groupUnread,
        isGroup: true,
      });
    }

    for (const m of otherMembers) {
      const dms = nonDeleted.filter(
        (msg) =>
          (msg.sender_id === currentMember.id && msg.recipient_id === m.id) ||
          (msg.sender_id === m.id && msg.recipient_id === currentMember.id),
      );
      const lastDm = dms[dms.length - 1];
      const dmUnread = dms.filter(
        (msg) =>
          msg.sender_id === m.id &&
          !(msg.read_by_member_ids ?? []).includes(currentMember.id),
      ).length;
      list.push({
        id: m.id,
        name: m.display_name,
        preview: lastDm
          ? `${lastDm.sender_id === currentMember.id ? t('You: ', 'আপনি: ') : ''}${lastDm.body}`
          : t('Private chat', 'ব্যক্তিগত চ্যাট'),
        unread: dmUnread,
        isGroup: false,
        isInactiveMember: !m.is_active,
        member: m,
      });
    }

    const q = threadSearch.trim().toLowerCase();
    if (!q) return list;
    return list.filter((item) => item.name.toLowerCase().includes(q));
  }, [messages, currentMember, otherMembers, canUseCommunityGroup, memberMap, threadSearch, t]);

  const activePartner = activeThread === 'group' ? null : memberMap.get(activeThread) ?? null;

  const visibleMessages = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return messages.filter((m) => {
      const inThread =
        activeThread === 'group'
          ? !m.recipient_id
          : (m.sender_id === currentMember?.id && m.recipient_id === activeThread) ||
            (m.sender_id === activeThread && m.recipient_id === currentMember?.id);
      if (!inThread) return false;
      if (!q) return true;
      if (m.is_deleted) return false;
      const senderName = memberMap.get(m.sender_id)?.display_name?.toLowerCase() ?? '';
      return m.body.toLowerCase().includes(q) || senderName.includes(q);
    });
  }, [messages, activeThread, currentMember?.id, searchQuery, memberMap]);

  return (
    <div
      ref={containerRef}
      style={boxHeight ? { height: `${boxHeight}px` } : undefined}
      className="flex h-[calc(100dvh-15rem)] min-h-[320px] rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111520] shadow-sm overflow-hidden"
    >
      {/* Left Sidebar: Mess Group (pinned first) + Individual Member DMs */}
      <aside
        className={`${
          mobileShowList ? 'flex w-full' : 'hidden md:flex md:w-72 lg:w-80'
        } flex-col border-r border-slate-200/80 dark:border-slate-800 bg-white dark:bg-[#141926] shrink-0`}
      >
        <div className="p-3 border-b border-slate-200/80 dark:border-slate-800 space-y-2">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
              {t('Chats', 'চ্যাট')}
            </h2>
            <span className="text-[11px] text-slate-400">
              {members.length} {t('members', 'সদস্য')}
            </span>
          </div>
          <div className="flex items-center gap-2 rounded-full bg-slate-100 dark:bg-slate-800 px-3 py-1.5">
            <Search className="h-3.5 w-3.5 text-slate-400 shrink-0" />
            <input
              type="text"
              value={threadSearch}
              onChange={(e) => setThreadSearch(e.target.value)}
              placeholder={t('Search Messenger...', 'মেসেঞ্জার খুঁজুন...')}
              className="w-full bg-transparent text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none"
            />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-1.5 space-y-0.5">
          {threadList.map((th) => {
            const isSelected = activeThread === th.id;
            return (
              <button
                key={th.id}
                type="button"
                onClick={() => selectThread(th.id)}
                className={`w-full flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-left transition-colors ${
                  isSelected
                    ? 'bg-violet-100/80 dark:bg-violet-950/60'
                    : 'hover:bg-slate-100 dark:hover:bg-slate-800/60'
                }`}
              >
                {th.isGroup ? (
                  <div className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#762BFF] to-indigo-600 text-white shadow-xs">
                    <Users className="h-4 w-4" />
                    <span className="absolute bottom-0 right-0 h-2.5 w-2.5 rounded-full border-2 border-white dark:border-[#141926] bg-emerald-500" />
                  </div>
                ) : (
                  <MemberAvatar
                    member={{
                      display_name: th.member?.display_name ?? th.name,
                      avatar_url: th.member?.avatar_url,
                    }}
                    size="md"
                  />
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-1">
                    <span className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                      {th.name}
                    </span>
                    {th.isGroup && (
                      <span className="rounded-full bg-[#762BFF]/15 px-1.5 py-0.5 text-[9px] font-bold text-[#762BFF] dark:text-violet-300">
                        {t('Group', 'গ্রুপ')}
                      </span>
                    )}
                    {th.isInactiveMember && (
                      <span className="rounded-full bg-amber-100 dark:bg-amber-950/60 px-1.5 py-0.5 text-[9px] font-medium text-amber-700 dark:text-amber-300">
                        {t('Inactive', 'নিষ্ক্রিয়')}
                      </span>
                    )}
                  </div>
                  <p
                    className={`truncate text-[11px] ${
                      th.unread > 0
                        ? 'font-semibold text-slate-900 dark:text-slate-100'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {th.preview}
                  </p>
                </div>
                {th.unread > 0 && (
                  <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-[#762BFF] px-1 text-[10px] font-bold text-white shrink-0">
                    {th.unread}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </aside>

      {/* Right Main Conversation Pane */}
      <div className={`${mobileShowList ? 'hidden md:flex' : 'flex'} flex-1 flex-col min-w-0`}>
        {/* Messenger-style Compact Header (No Call Icons) */}
        <div className="flex items-center justify-between px-3.5 py-2.5 border-b border-slate-200/80 dark:border-slate-800 bg-white dark:bg-[#141926] shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setMobileShowList(true)}
              className="md:hidden p-1.5 -ml-1 rounded-full text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              aria-label={t('All chats', 'সব চ্যাট')}
            >
              <ArrowLeft className="h-4 w-4" />
            </button>
            {activePartner ? (
              <MemberAvatar
                member={{
                  display_name: activePartner.display_name,
                  avatar_url: activePartner.avatar_url,
                }}
                size="sm"
              />
            ) : (
              <div className="relative flex h-9 w-9 items-center justify-center rounded-full bg-gradient-to-br from-[#762BFF] to-indigo-600 text-white shadow-xs shrink-0">
                <Users className="h-4 w-4" />
                <span className="absolute bottom-0 right-0 h-2.5 w-2.5 rounded-full border-2 border-white dark:border-[#141926] bg-emerald-500" />
              </div>
            )}
            <div className="min-w-0">
              <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                {activePartner
                  ? activePartner.display_name
                  : `${settings.mess_name || 'MESSFLOW'} · ${t('Group Chat', 'গ্রুপ চ্যাট')}`}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1">
                {activePartner ? (
                  <>
                    <Lock className="h-2.5 w-2.5" />
                    {t('Private Direct Message', 'ব্যক্তিগত চ্যাট')} ·{' '}
                    {t(`${editWindowMinutes}m edit`, `${editWindowMinutes} মি. এডিট`)}
                  </>
                ) : (
                  <>
                    {members.filter((m) => m.is_active).length} {t('active members', 'সক্রিয় সদস্য')} ·{' '}
                    {t(`${editWindowMinutes}m edit`, `${editWindowMinutes} মি. এডিট`)}
                  </>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                setSearchOpen((v) => !v);
                setSearchQuery('');
              }}
              className={`p-2 rounded-full transition-colors ${
                searchOpen
                  ? 'bg-violet-100 text-[#762BFF] dark:bg-violet-950/60 dark:text-violet-300'
                  : 'text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800'
              }`}
              title={t('Search messages', 'মেসেজ খুঁজুন')}
            >
              <Search className="h-4 w-4" />
            </button>
          </div>
        </div>

      {/* Optional Inline Search Bar */}
      {searchOpen && (
        <div className="px-3.5 py-2 border-b border-slate-200/80 dark:border-slate-800 bg-slate-50 dark:bg-[#161B29] flex items-center gap-2 shrink-0">
          <Search className="h-3.5 w-3.5 text-slate-400 shrink-0" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={t('Search conversation...', 'চ্যাটে খুঁজুন...')}
            className="flex-1 bg-transparent text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="text-slate-400 hover:text-slate-600"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      )}

      {error && (
        <div className="px-4 py-1.5 bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 text-xs flex items-center justify-between shrink-0">
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)} className="ml-2">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Messenger Stream */}
      <div className="flex-1 overflow-y-auto px-3 sm:px-5 py-3 bg-gradient-to-b from-slate-50/70 to-white dark:from-[#0C101A] dark:to-[#111520]">
        {activeThread === 'group' && !canUseCommunityGroup ? (
          <div className="flex flex-col items-center justify-center h-full text-center px-6">
            <div className="h-12 w-12 rounded-full bg-amber-100 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400 flex items-center justify-center mb-3">
              <Lock className="h-6 w-6" />
            </div>
            <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">
              {t('Community Group Chat is Paused', 'কমিউনিটি গ্রুপ চ্যাট সাময়িকভাবে বন্ধ')}
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 max-w-sm">
              {t(
                'Your account is currently marked inactive, so community group messages are hidden. You can still chat 1-on-1 with any messmate from the left list.',
                'আপনার অ্যাকাউন্টটি ইনঅ্যাক্টিভ অবস্থায় থাকায় কমিউনিটি গ্রুপ মেসেজ বন্ধ আছে। তবে বাম পাশের তালিকা থেকে সবার সাথে ১-অন-১ কথা বলতে পারবেন।',
              )}
            </p>
          </div>
        ) : loading ? (
          <p className="text-sm text-slate-500 text-center py-8">
            {t('Loading messages...', 'মেসেজ লোড হচ্ছে...')}
          </p>
        ) : visibleMessages.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-full text-center text-slate-500 dark:text-slate-400 text-sm py-8">
            <div className="h-12 w-12 rounded-full bg-violet-100 dark:bg-violet-950/50 text-[#762BFF] flex items-center justify-center mb-2">
              <Users className="h-6 w-6" />
            </div>
            <p className="font-medium text-slate-700 dark:text-slate-300">
              {searchQuery
                ? t('No matching messages', 'কোনো মিল পাওয়া যায়নি')
                : t('Start chatting with your messmates!', 'মেসের সবার সাথে কথা বলা শুরু করুন!')}
            </p>
          </div>
        ) : (
          <div className="space-y-1">
            {visibleMessages.map((msg, index) => {
              const prev = index > 0 ? visibleMessages[index - 1] : null;
              const next = index < visibleMessages.length - 1 ? visibleMessages[index + 1] : null;

              const timeGapMs = prev
                ? new Date(msg.created_at).getTime() - new Date(prev.created_at).getTime()
                : Infinity;
              const showTimeDivider = !prev || timeGapMs > 15 * 60_000;

              const isFirstInGroup =
                !prev || showTimeDivider || prev.sender_id !== msg.sender_id;
              const isLastInGroup =
                !next ||
                new Date(next.created_at).getTime() - new Date(msg.created_at).getTime() >
                  15 * 60_000 ||
                next.sender_id !== msg.sender_id;

              const sender = memberMap.get(msg.sender_id);
              const isOwn = currentMember?.id === msg.sender_id;
              const canDelete = isOwn || isPrivileged;
              const canEdit = canEditMessage(msg);
              const quoted = msg.reply_to_id
                ? messages.find((m) => m.id === msg.reply_to_id)
                : undefined;
              const quotedSender = quoted ? memberMap.get(quoted.sender_id) : undefined;
              const readersCount = (msg.read_by_member_ids ?? []).filter(
                (id) => id !== msg.sender_id,
              ).length;

              const reactionGroups = new Map<string, string[]>();
              for (const r of msg.reactions ?? []) {
                const arr = reactionGroups.get(r.emoji) ?? [];
                arr.push(r.member_id);
                reactionGroups.set(r.emoji, arr);
              }

              return (
                <React.Fragment key={msg.id}>
                  {showTimeDivider && (
                    <div className="py-2.5 text-center">
                      <span className="text-[11px] font-medium text-slate-400 dark:text-slate-500">
                        {formatDividerTime(msg.created_at)}
                      </span>
                    </div>
                  )}

                  <div
                    className={`group flex items-end gap-2 ${isOwn ? 'justify-end' : 'justify-start'} ${
                      isFirstInGroup ? 'mt-2.5' : 'mt-0.5'
                    } ${reactionGroups.size > 0 ? 'mb-3' : ''}`}
                  >
                    {/* Left Avatar for others (only on last bubble in group) */}
                    {!isOwn && (
                      <div className="w-7 shrink-0">
                        {isLastInGroup && (
                          <MemberAvatar
                            member={{
                              display_name: sender?.display_name ?? '?',
                              avatar_url: sender?.avatar_url,
                            }}
                            size="xs"
                          />
                        )}
                      </div>
                    )}

                    {/* Inline Hover Actions for Own Messages (left of bubble) */}
                    {isOwn && !msg.is_deleted && (
                      <div className="hidden sm:flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity text-slate-400 pb-1">
                        {canDelete && (
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(msg)}
                            className="p-1 hover:text-rose-500 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800"
                            title={t('Delete', 'ডিলিট')}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                        {canEdit && (
                          <button
                            type="button"
                            onClick={() => {
                              setEditingMsg(msg);
                              setEditDraft(msg.body);
                            }}
                            className="p-1 hover:text-[#762BFF] rounded-full hover:bg-slate-100 dark:hover:bg-slate-800"
                            title={t('Edit', 'এডিট')}
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setReplyTo(msg)}
                          className="p-1 hover:text-[#762BFF] rounded-full hover:bg-slate-100 dark:hover:bg-slate-800"
                          title={t('Reply', 'উত্তর দিন')}
                        >
                          <Reply className="h-3.5 w-3.5" />
                        </button>
                        <div className="relative">
                          <button
                            type="button"
                            onClick={() =>
                              setReactionPickerId((p) => (p === msg.id ? null : msg.id))
                            }
                            className="p-1 hover:text-[#762BFF] rounded-full hover:bg-slate-100 dark:hover:bg-slate-800"
                            title={t('React', 'রিঅ্যাক্ট')}
                          >
                            <Smile className="h-3.5 w-3.5" />
                          </button>
                          {reactionPickerId === msg.id && (
                            <div className="absolute bottom-7 right-0 z-30 flex items-center gap-1 rounded-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-2 py-1 shadow-lg">
                              {QUICK_EMOJIS.map((em) => (
                                <button
                                  key={em}
                                  type="button"
                                  onClick={() => void handleToggleReaction(msg.id, em)}
                                  className="hover:scale-125 transition-transform text-sm px-0.5"
                                >
                                  {em}
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>
                    )}

                    {/* Bubble Column */}
                    <div
                      className={`relative max-w-[78%] sm:max-w-[62%] flex flex-col ${
                        isOwn ? 'items-end' : 'items-start'
                      }`}
                    >
                      {!isOwn && isFirstInGroup && (
                        <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-0.5 px-2.5">
                          {sender?.display_name ?? t('Former Member', 'প্রাক্তন সদস্য')}
                        </span>
                      )}

                      {quoted && !msg.is_deleted && (
                        <div
                          className={`mb-1 rounded-2xl px-3 py-1.5 text-[11px] max-w-full ${
                            isOwn
                              ? 'bg-violet-100/80 dark:bg-violet-950/50 text-slate-700 dark:text-slate-300'
                              : 'bg-slate-200/70 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          <div className="font-semibold text-[10px] opacity-80">
                            ↩ {quotedSender?.display_name ?? t('Member', 'সদস্য')}
                          </div>
                          <div className="line-clamp-1">
                            {quoted.is_deleted
                              ? t('[Message deleted]', '[মেসেজ মুছে ফেলা হয়েছে]')
                              : quoted.body}
                          </div>
                        </div>
                      )}

                      <div
                        className={`relative px-3.5 py-2 text-[13.5px] leading-snug shadow-xs ${
                          msg.is_deleted
                            ? 'rounded-2xl bg-slate-100 dark:bg-slate-800/60 text-slate-400 italic border border-slate-200 dark:border-slate-700'
                            : isOwn
                              ? 'rounded-2xl rounded-br-md bg-gradient-to-br from-[#762BFF] to-[#6219E8] text-white'
                              : 'rounded-2xl rounded-bl-md bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-100'
                        }`}
                      >
                        {msg.is_deleted ? (
                          <span>
                            {t('This message was deleted', 'এই মেসেজটি মুছে ফেলা হয়েছে')}
                          </span>
                        ) : (
                          <div className="whitespace-pre-wrap break-words">{msg.body}</div>
                        )}

                        {msg.is_edited && !msg.is_deleted && (
                          <button
                            type="button"
                            onClick={() => setHistoryMsg(msg)}
                            className={`mt-0.5 text-[10px] underline decoration-dotted inline-flex items-center gap-0.5 ${
                              isOwn ? 'text-white/80' : 'text-slate-500 dark:text-slate-400'
                            }`}
                          >
                            <History className="h-2.5 w-2.5" />
                            {t('edited', 'সম্পাদিত')}
                          </button>
                        )}

                        {/* Tucked Reaction Pill */}
                        {reactionGroups.size > 0 && !msg.is_deleted && (
                          <div
                            className={`absolute -bottom-3 flex items-center gap-0.5 ${
                              isOwn ? 'right-2' : 'left-2'
                            }`}
                          >
                            {Array.from(reactionGroups.entries()).map(([emoji, userIds]) => {
                              const reacted = currentMember
                                ? userIds.includes(currentMember.id)
                                : false;
                              return (
                                <button
                                  key={emoji}
                                  type="button"
                                  onClick={() => void handleToggleReaction(msg.id, emoji)}
                                  className={`inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[11px] border shadow-xs ${
                                    reacted
                                      ? 'bg-violet-50 dark:bg-violet-950 border-violet-300 dark:border-violet-700 text-violet-700 dark:text-violet-200'
                                      : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                                  }`}
                                >
                                  <span>{emoji}</span>
                                  {userIds.length > 1 && <span>{userIds.length}</span>}
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>

                      {/* Mobile quick action row (tap-friendly on small screens) */}
                      {!msg.is_deleted && (
                        <div className="flex sm:hidden items-center gap-2 mt-1 text-slate-400 text-[11px]">
                          <button type="button" onClick={() => setReplyTo(msg)}>
                            <Reply className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setReactionPickerId((p) => (p === msg.id ? null : msg.id))
                            }
                          >
                            <Smile className="h-3 w-3" />
                          </button>
                          {canEdit && (
                            <button
                              type="button"
                              onClick={() => {
                                setEditingMsg(msg);
                                setEditDraft(msg.body);
                              }}
                            >
                              <Edit3 className="h-3 w-3" />
                            </button>
                          )}
                          {canDelete && (
                            <button type="button" onClick={() => setDeleteTarget(msg)}>
                              <Trash2 className="h-3 w-3" />
                            </button>
                          )}
                        </div>
                      )}
                    </div>

                    {/* Inline Hover Actions for Others' Messages (right of bubble) */}
                    {!isOwn && !msg.is_deleted && (
                      <div className="hidden sm:flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity text-slate-400 pb-1">
                        <div className="relative">
                          <button
                            type="button"
                            onClick={() =>
                              setReactionPickerId((p) => (p === msg.id ? null : msg.id))
                            }
                            className="p-1 hover:text-[#762BFF] rounded-full hover:bg-slate-100 dark:hover:bg-slate-800"
                            title={t('React', 'রিঅ্যাক্ট')}
                          >
                            <Smile className="h-3.5 w-3.5" />
                          </button>
                          {reactionPickerId === msg.id && (
                            <div className="absolute bottom-7 left-0 z-30 flex items-center gap-1 rounded-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-2 py-1 shadow-lg">
                              {QUICK_EMOJIS.map((em) => (
                                <button
                                  key={em}
                                  type="button"
                                  onClick={() => void handleToggleReaction(msg.id, em)}
                                  className="hover:scale-125 transition-transform text-sm px-0.5"
                                >
                                  {em}
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => setReplyTo(msg)}
                          className="p-1 hover:text-[#762BFF] rounded-full hover:bg-slate-100 dark:hover:bg-slate-800"
                          title={t('Reply', 'উত্তর দিন')}
                        >
                          <Reply className="h-3.5 w-3.5" />
                        </button>
                        {canDelete && (
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(msg)}
                            className="p-1 hover:text-rose-500 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800"
                            title={t('Delete', 'ডিলিট')}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    )}

                    {/* Read check on own latest message */}
                    {isOwn && isLastInGroup && !msg.is_deleted && (
                      <span
                        className="text-[10px] text-slate-400 pb-1 shrink-0"
                        title={t(
                          `Seen by ${readersCount} member(s)`,
                          `${readersCount} জন দেখেছেন`,
                        )}
                      >
                        {readersCount > 0 ? (
                          <CheckCheck className="h-3 w-3 text-[#762BFF]" />
                        ) : (
                          <Check className="h-3 w-3" />
                        )}
                      </span>
                    )}
                  </div>
                </React.Fragment>
              );
            })}
            <div ref={bottomRef} />
          </div>
        )}
      </div>

      {/* Reply preview bar */}
      {replyTo && (
        <div className="px-4 py-1.5 bg-slate-50 dark:bg-slate-800/80 border-t border-slate-200 dark:border-slate-700 flex items-center justify-between gap-2 text-xs shrink-0">
          <div className="min-w-0">
            <span className="font-semibold text-[#762BFF] dark:text-violet-400">
              {t('Replying to', 'উত্তর দিচ্ছেন')}{' '}
              {memberMap.get(replyTo.sender_id)?.display_name ?? t('Member', 'সদস্য')}:
            </span>{' '}
            <span className="text-slate-600 dark:text-slate-300 truncate">{replyTo.body}</span>
          </div>
          <button
            type="button"
            onClick={() => setReplyTo(null)}
            className="text-slate-400 hover:text-slate-600 shrink-0"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Messenger-style Sleek Pill Composer */}
      <div className="px-3 py-2 border-t border-slate-200/80 dark:border-slate-800 bg-white dark:bg-[#141926] flex items-end gap-2 shrink-0 relative">
        <div className="relative">
          <button
            type="button"
            onClick={() => setComposerEmojiOpen((v) => !v)}
            className="p-2 rounded-full text-[#762BFF] hover:bg-violet-50 dark:hover:bg-slate-800 transition-colors"
            title={t('Insert emoji', 'ইমোজি যোগ করুন')}
          >
            <Smile className="h-5 w-5" />
          </button>
          {composerEmojiOpen && (
            <div className="absolute bottom-11 left-0 z-30 flex items-center gap-1 rounded-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 shadow-lg">
              {QUICK_EMOJIS.map((em) => (
                <button
                  key={em}
                  type="button"
                  onClick={() => {
                    setComposerText((prev) => `${prev}${em}`);
                    setComposerEmojiOpen(false);
                    textareaRef.current?.focus();
                  }}
                  className="hover:scale-125 transition-transform text-base px-0.5"
                >
                  {em}
                </button>
              ))}
            </div>
          )}
        </div>

        <textarea
          ref={textareaRef}
          rows={1}
          value={composerText}
          onChange={handleComposerChange}
          onKeyDown={handleComposerKeyDown}
          placeholder={
            isMobileTouch
              ? t('Write a message...', 'মেসেজ লিখুন...')
              : t(
                  'Write a message... (Enter = send, Shift+Enter = new line)',
                  'মেসেজ লিখুন... (Enter = পাঠান, Shift+Enter = নতুন লাইন)',
                )
          }
          className="flex-1 resize-none rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800/90 px-3.5 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-violet-500 max-h-28 leading-5"
        />

        <button
          type="button"
          onClick={() => void handleSend()}
          disabled={sending || !composerText.trim()}
          aria-label={t('Send message', 'মেসেজ পাঠান')}
          className="shrink-0 inline-flex h-9 w-9 sm:w-auto sm:px-3.5 items-center justify-center gap-1.5 rounded-full bg-[#762BFF] text-white text-xs font-semibold shadow-xs transition-all hover:bg-[#6219E8] disabled:opacity-40 disabled:cursor-not-allowed"
        >
          <Send className="h-4 w-4" />
          <span className="hidden sm:inline">{t('Send', 'পাঠান')}</span>
        </button>
      </div>

      {/* Edit Message Modal */}
      <Modal
        open={Boolean(editingMsg)}
        onClose={() => setEditingMsg(null)}
        title={t('Edit Message', 'মেসেজ এডিট করুন')}
      >
        <div className="space-y-4">
          <textarea
            rows={4}
            value={editDraft}
            onChange={(e) => setEditDraft(e.target.value)}
            className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-3 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-violet-500"
          />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setEditingMsg(null)}>
              {t('Cancel', 'বাতিল')}
            </Button>
            <Button onClick={() => void handleSaveEdit()} disabled={!editDraft.trim()}>
              {t('Save Changes', 'সংরক্ষণ করুন')}
            </Button>
          </div>
        </div>
      </Modal>

      {/* Edit History Modal */}
      <Modal
        open={Boolean(historyMsg)}
        onClose={() => setHistoryMsg(null)}
        title={t('Message Edit History', 'মেসেজ এডিট ইতিহাস')}
      >
        <div className="space-y-3 max-h-80 overflow-y-auto">
          {(historyMsg?.edits ?? []).length === 0 ? (
            <p className="text-sm text-slate-500">
              {t('No edit records found.', 'কোনো এডিট ইতিহাস পাওয়া যায়নি।')}
            </p>
          ) : (
            (historyMsg?.edits ?? []).map((ed) => (
              <div
                key={ed.id}
                className="rounded-xl border border-slate-200 dark:border-slate-700 p-3 text-xs space-y-1.5"
              >
                <div className="text-slate-400">
                  {new Date(ed.edited_at).toLocaleString()}
                </div>
                <div>
                  <span className="font-semibold text-rose-600 dark:text-rose-400">
                    {t('Previous:', 'আগেরটি:')}{' '}
                  </span>
                  <span className="whitespace-pre-wrap text-slate-700 dark:text-slate-300">
                    {ed.previous_body}
                  </span>
                </div>
                <div>
                  <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                    {t('Updated:', 'পরিবর্তিত:')}{' '}
                  </span>
                  <span className="whitespace-pre-wrap text-slate-700 dark:text-slate-300">
                    {ed.new_body}
                  </span>
                </div>
              </div>
            ))
          )}
        </div>
      </Modal>

      {/* Delete Confirmation */}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => void handleConfirmDelete()}
        title={t('Delete Message?', 'মেসেজ মুছে ফেলবেন?')}
        description={t(
          'This message will be marked as deleted for all mess members.',
          'এই মেসেজটি সবার জন্য মুছে ফেলা হিসেবে দেখানো হবে।',
        )}
        confirmLabel={t('Delete', 'মুছে ফেলুন')}
        variant="danger"
      />
      </div>
    </div>
  );
}
