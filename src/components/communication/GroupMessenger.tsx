import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  CheckCheck,
  Edit3,
  History,
  Reply,
  Send,
  Smile,
  Trash2,
  X,
} from 'lucide-react';
import { Badge, Button, ConfirmDialog, MemberAvatar, Modal } from '@/components/ui/Primitives';
import { useAuth } from '@/contexts/AuthContext';
import { useLanguage } from '@/contexts/LanguageContext';
import { getSupabaseClient, isSupabaseConfigured } from '@/lib/supabase';
import type { ChatMessage, Member, MessSettings } from '@/types/domain';

const QUICK_EMOJIS = ['👍', '❤️', '😂', '🙏', '🔥'];

interface GroupMessengerProps {
  members: Member[];
  settings: MessSettings;
  onUnreadChange?: () => void;
}

export function GroupMessenger({ members, settings, onUnreadChange }: GroupMessengerProps) {
  const { repository, currentMember } = useAuth();
  const { t } = useLanguage();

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

  const bottomRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const memberMap = useMemo(() => {
    const map = new Map<string, Member>();
    for (const m of members) map.set(m.id, m);
    return map;
  }, [members]);

  const editWindowMinutes = settings.message_edit_window_minutes ?? 5;
  const isPrivileged =
    currentMember?.role === 'admin' || currentMember?.role === 'manager';

  const loadMessages = useCallback(async () => {
    try {
      const list = await repository.listChatMessages(200);
      setMessages(list);
      if (currentMember) {
        const unreadIds = list
          .filter(
            (m) =>
              m.sender_id !== currentMember.id &&
              !(m.read_by_member_ids ?? []).includes(currentMember.id),
          )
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
  }, [repository, currentMember, onUnreadChange]);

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
    try {
      const sent = await repository.sendChatMessage(
        { body: composerText, reply_to_id: replyTo?.id ?? null },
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

  const handleComposerKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    // Enter creates a newline; Ctrl+Enter or Cmd+Enter sends
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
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

  const formatTime = (iso: string) => {
    try {
      return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    } catch {
      return '';
    }
  };

  return (
    <div className="flex flex-col h-[calc(100vh-14rem)] min-h-[420px] max-h-[760px] rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
      {/* Header info */}
      <div className="flex items-center justify-between px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/80">
        <div className="flex items-center gap-2">
          <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" />
          <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            {t('Mess Group Chat', 'মেস গ্রুপ চ্যাট')}
          </span>
          <Badge tone="slate">
            {members.filter((m) => m.is_active).length} {t('members', 'সদস্য')}
          </Badge>
        </div>
        <span className="text-xs text-slate-500 dark:text-slate-400 hidden sm:inline">
          {t(
            `Enter = new line · Ctrl/Cmd+Enter = send · ${editWindowMinutes}m edit window`,
            `Enter = নতুন লাইন · Ctrl/Cmd+Enter = পাঠান · ${editWindowMinutes} মি. এডিট সময়`,
          )}
        </span>
      </div>

      {error && (
        <div className="px-4 py-2 bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 text-xs flex items-center justify-between">
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)} className="ml-2">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Message stream */}
      <div className="flex-1 overflow-y-auto px-3 sm:px-4 py-3 space-y-3">
        {loading ? (
          <p className="text-sm text-slate-500 text-center py-8">
            {t('Loading messages...', 'মেসেজ লোড হচ্ছে...')}
          </p>
        ) : messages.length === 0 ? (
          <div className="text-center py-12 text-slate-500 dark:text-slate-400 text-sm">
            {t(
              'No messages yet. Start the conversation with your messmates!',
              'এখনো কোনো মেসেজ নেই। মেসের সবার সাথে কথা বলা শুরু করুন!',
            )}
          </div>
        ) : (
          messages.map((msg) => {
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

            // Group reactions by emoji
            const reactionGroups = new Map<string, string[]>();
            for (const r of msg.reactions ?? []) {
              const arr = reactionGroups.get(r.emoji) ?? [];
              arr.push(r.member_id);
              reactionGroups.set(r.emoji, arr);
            }

            return (
              <div
                key={msg.id}
                className={`flex gap-2.5 ${isOwn ? 'justify-end' : 'justify-start'}`}
              >
                {!isOwn && (
                  <div className="shrink-0 mt-1">
                    <MemberAvatar
                      member={{
                        display_name: sender?.display_name ?? '?',
                        avatar_url: sender?.avatar_url,
                      }}
                      size="sm"
                    />
                  </div>
                )}

                <div className={`max-w-[85%] sm:max-w-[72%] flex flex-col ${isOwn ? 'items-end' : 'items-start'}`}>
                  {!isOwn && (
                    <span className="text-xs font-medium text-slate-600 dark:text-slate-400 mb-0.5 px-1">
                      {sender?.display_name ?? t('Former Member', 'প্রাক্তন সদস্য')}
                    </span>
                  )}

                  <div
                    className={`group relative rounded-2xl px-3.5 py-2 text-sm shadow-sm ${
                      msg.is_deleted
                        ? 'bg-slate-100 dark:bg-slate-800/60 text-slate-400 italic border border-slate-200 dark:border-slate-700'
                        : isOwn
                          ? 'bg-primary-600 text-white rounded-br-sm'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-bl-sm'
                    }`}
                  >
                    {quoted && !msg.is_deleted && (
                      <div
                        className={`mb-1.5 rounded-lg px-2.5 py-1 text-xs border-l-2 ${
                          isOwn
                            ? 'bg-primary-700/60 border-white/60 text-white/90'
                            : 'bg-slate-200/70 dark:bg-slate-700/60 border-primary-500 text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        <div className="font-semibold">
                          {quotedSender?.display_name ?? t('Member', 'সদস্য')}
                        </div>
                        <div className="line-clamp-2">
                          {quoted.is_deleted
                            ? t('[Message deleted]', '[মেসেজ মুছে ফেলা হয়েছে]')
                            : quoted.body}
                        </div>
                      </div>
                    )}

                    {msg.is_deleted ? (
                      <span>{t('This message was deleted', 'এই মেসেজটি মুছে ফেলা হয়েছে')}</span>
                    ) : (
                      <div className="whitespace-pre-wrap break-words leading-relaxed">
                        {msg.body}
                      </div>
                    )}

                    <div
                      className={`mt-1 flex items-center gap-1.5 text-[10px] ${
                        isOwn ? 'text-white/75 justify-end' : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      <span>{formatTime(msg.created_at)}</span>
                      {msg.is_edited && !msg.is_deleted && (
                        <button
                          type="button"
                          onClick={() => setHistoryMsg(msg)}
                          className="underline decoration-dotted hover:opacity-100 inline-flex items-center gap-0.5"
                          title={t('View edit history', 'এডিট ইতিহাস দেখুন')}
                        >
                          <History className="h-2.5 w-2.5" />
                          {t('(edited)', '(সম্পাদিত)')}
                        </button>
                      )}
                      {isOwn && !msg.is_deleted && (
                        <span
                          title={t(
                            `Seen by ${readersCount} member(s)`,
                            `${readersCount} জন দেখেছেন`,
                          )}
                        >
                          {readersCount > 0 ? (
                            <CheckCheck className="h-3 w-3 inline" />
                          ) : (
                            <Check className="h-3 w-3 inline" />
                          )}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Reactions row */}
                  {reactionGroups.size > 0 && !msg.is_deleted && (
                    <div className="flex flex-wrap gap-1 mt-1">
                      {Array.from(reactionGroups.entries()).map(([emoji, userIds]) => {
                        const reacted = currentMember
                          ? userIds.includes(currentMember.id)
                          : false;
                        return (
                          <button
                            key={emoji}
                            type="button"
                            onClick={() => void handleToggleReaction(msg.id, emoji)}
                            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs border transition-colors ${
                              reacted
                                ? 'bg-primary-50 dark:bg-primary-950/60 border-primary-300 dark:border-primary-700 text-primary-700 dark:text-primary-300'
                                : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                            }`}
                          >
                            <span>{emoji}</span>
                            <span>{userIds.length}</span>
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {/* Message actions */}
                  {!msg.is_deleted && (
                    <div className="flex items-center gap-1 mt-0.5 text-slate-400">
                      <button
                        type="button"
                        onClick={() => setReplyTo(msg)}
                        className="p-1 hover:text-primary-600 dark:hover:text-primary-400 rounded"
                        title={t('Reply', 'উত্তর দিন')}
                      >
                        <Reply className="h-3.5 w-3.5" />
                      </button>
                      <div className="relative">
                        <button
                          type="button"
                          onClick={() =>
                            setReactionPickerId((prev) => (prev === msg.id ? null : msg.id))
                          }
                          className="p-1 hover:text-primary-600 dark:hover:text-primary-400 rounded"
                          title={t('React', 'রিঅ্যাক্ট করুন')}
                        >
                          <Smile className="h-3.5 w-3.5" />
                        </button>
                        {reactionPickerId === msg.id && (
                          <div className="absolute bottom-7 left-0 z-20 flex items-center gap-1 rounded-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-2 py-1 shadow-lg">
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
                      {canEdit && (
                        <button
                          type="button"
                          onClick={() => {
                            setEditingMsg(msg);
                            setEditDraft(msg.body);
                          }}
                          className="p-1 hover:text-primary-600 dark:hover:text-primary-400 rounded"
                          title={t('Edit', 'এডিট')}
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </button>
                      )}
                      {canDelete && (
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(msg)}
                          className="p-1 hover:text-rose-600 dark:hover:text-rose-400 rounded"
                          title={t('Delete', 'ডিলিট')}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })
        )}
        <div ref={bottomRef} />
      </div>

      {/* Reply preview bar */}
      {replyTo && (
        <div className="px-4 py-2 bg-slate-50 dark:bg-slate-800/80 border-t border-slate-200 dark:border-slate-700 flex items-center justify-between gap-2 text-xs">
          <div className="min-w-0">
            <span className="font-semibold text-primary-600 dark:text-primary-400">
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

      {/* Multiline Composer (Enter = newline, Ctrl/Cmd+Enter = send, Send button) */}
      <div className="p-2.5 sm:p-3 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-end gap-2">
        <textarea
          ref={textareaRef}
          rows={2}
          value={composerText}
          onChange={(e) => setComposerText(e.target.value)}
          onKeyDown={handleComposerKeyDown}
          placeholder={t(
            'Write a message... (Enter for new line, Ctrl+Enter to send)',
            'মেসেজ লিখুন... (Enter = নতুন লাইন, Ctrl+Enter = পাঠান)',
          )}
          className="flex-1 resize-none rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-primary-500 max-h-32"
        />
        <Button
          type="button"
          onClick={() => void handleSend()}
          disabled={sending || !composerText.trim()}
          className="shrink-0 h-10 px-4"
          aria-label={t('Send message', 'মেসেজ পাঠান')}
        >
          <Send className="h-4 w-4" />
          <span className="hidden sm:inline">{t('Send', 'পাঠান')}</span>
        </Button>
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
            className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-3 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-primary-500"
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
  );
}
