import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCheck,
  Edit3,
  Megaphone,
  MessageSquare,
  Pin,
  PinOff,
  Plus,
  Send,
  Trash2,
} from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  MemberAvatar,
  Modal,
} from '@/components/ui/Primitives';
import { useAuth } from '@/contexts/AuthContext';
import { useLanguage } from '@/contexts/LanguageContext';
import type { AnnouncementCategory, Member, MessAnnouncement } from '@/types/domain';

const CATEGORIES: AnnouncementCategory[] = ['general', 'billing', 'meals', 'rules', 'urgent'];

export function AnnouncementsTab({
  members,
  onUnreadChange,
}: {
  members: Member[];
  onUnreadChange?: () => void;
}) {
  const { repository, currentMember } = useAuth();
  const { t } = useLanguage();

  const [announcements, setAnnouncements] = useState<MessAnnouncement[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<MessAnnouncement | null>(null);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [category, setCategory] = useState<AnnouncementCategory>('general');
  const [isPinned, setIsPinned] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<MessAnnouncement | null>(null);
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});

  const isInactive = currentMember ? !currentMember.is_active : false;
  const inactiveReason = currentMember?.inactive_reason ?? 'meals_only';

  const visibleAnnouncements = useMemo(() => {
    if (!isInactive) return announcements;
    if (inactiveReason === 'meals_only') {
      return announcements.filter((a) => a.category !== 'meals');
    }
    if (inactiveReason === 'accessories_only') {
      return announcements.filter((a) => a.category !== 'billing');
    }
    // all_facilities / other: hide meal & rent/billing announcements, keep general/rules/urgent visible
    return announcements.filter((a) => a.category !== 'meals' && a.category !== 'billing');
  }, [announcements, isInactive, inactiveReason]);

  const memberMap = useMemo(() => {
    const map = new Map<string, Member>();
    for (const m of members) map.set(m.id, m);
    return map;
  }, [members]);

  const loadAnnouncements = useCallback(async () => {
    try {
      const list = await repository.listAnnouncements();
      setAnnouncements(list);
      if (currentMember) {
        const unread = list.filter((a) => !a.read_by_member_ids.includes(currentMember.id));
        if (unread.length > 0) {
          await Promise.all(
            unread.map((a) => repository.markAnnouncementRead(a.id, currentMember.id)),
          );
          onUnreadChange?.();
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load announcements');
    } finally {
      setLoading(false);
    }
  }, [repository, currentMember, onUnreadChange]);

  useEffect(() => {
    void loadAnnouncements();
  }, [loadAnnouncements]);

  const openNewModal = () => {
    setEditing(null);
    setTitle('');
    setBody('');
    setCategory('general');
    setIsPinned(false);
    setModalOpen(true);
  };

  const openEditModal = (ann: MessAnnouncement) => {
    setEditing(ann);
    setTitle(ann.title);
    setBody(ann.body);
    setCategory(ann.category);
    setIsPinned(ann.is_pinned);
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentMember || !title.trim() || !body.trim()) return;
    setError(null);
    try {
      if (editing) {
        await repository.updateAnnouncement(
          editing.id,
          { title, body, category, is_pinned: isPinned },
          currentMember.id,
        );
      } else {
        await repository.createAnnouncement(
          { title, body, category, is_pinned: isPinned },
          currentMember.id,
        );
      }
      setModalOpen(false);
      await loadAnnouncements();
      onUnreadChange?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save announcement');
    }
  };

  const handleTogglePin = async (ann: MessAnnouncement) => {
    if (!currentMember) return;
    try {
      await repository.updateAnnouncement(
        ann.id,
        { is_pinned: !ann.is_pinned },
        currentMember.id,
      );
      await loadAnnouncements();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update pin');
    }
  };

  const handleDelete = async () => {
    if (!currentMember || !deleteTarget) return;
    try {
      await repository.deleteAnnouncement(deleteTarget.id, currentMember.id);
      setDeleteTarget(null);
      await loadAnnouncements();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete announcement');
    }
  };

  const handleReply = async (announcementId: string) => {
    if (!currentMember) return;
    const msg = (replyDrafts[announcementId] ?? '').trim();
    if (!msg) return;
    try {
      await repository.replyToAnnouncement(announcementId, msg, currentMember.id);
      setReplyDrafts((prev) => ({ ...prev, [announcementId]: '' }));
      await loadAnnouncements();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to post reply');
    }
  };

  const isPrivileged =
    currentMember?.role === 'admin' || currentMember?.role === 'manager';

  const categoryTone = (cat: AnnouncementCategory) => {
    if (cat === 'urgent') return 'rose' as const;
    if (cat === 'billing') return 'amber' as const;
    if (cat === 'meals') return 'emerald' as const;
    if (cat === 'rules') return 'indigo' as const;
    return 'slate' as const;
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            {t('Official Announcements', 'অফিসিয়াল নোটিশ ও ঘোষণা')}
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {t(
              'Pinned mess notices, billing updates, and house rules.',
              'পিন করা মেস নোটিশ, বিল আপডেট এবং মেসের নিয়মাবলি।',
            )}
          </p>
        </div>
        {isPrivileged && (
          <Button onClick={openNewModal} size="sm">
            <Plus className="h-4 w-4" />
            {t('Publish Announcement', 'ঘোষণা প্রকাশ করুন')}
          </Button>
        )}
      </div>

      {error && (
        <div className="rounded-xl bg-rose-50 dark:bg-rose-950/40 px-4 py-2 text-xs text-rose-700 dark:text-rose-300">
          {error}
        </div>
      )}

      {isInactive && (
        <div className="rounded-xl border border-amber-200 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/30 px-4 py-2.5 text-xs text-amber-800 dark:text-amber-200">
          {t(
            `Some announcements are hidden because your account is marked inactive (${inactiveReason.replace('_', ' ')}).`,
            `আপনার অ্যাকাউন্ট ইনঅ্যাক্টিভ থাকায় সংশ্লিষ্ট ক্যাটাগরির ঘোষণাগুলো সাময়িকভাবে বন্ধ রাখা হয়েছে।`,
          )}
        </div>
      )}

      {loading ? (
        <p className="text-sm text-slate-500 py-6 text-center">
          {t('Loading announcements...', 'ঘোষণা লোড হচ্ছে...')}
        </p>
      ) : visibleAnnouncements.length === 0 ? (
        <EmptyState
          icon={<Megaphone className="h-7 w-7 text-slate-400" />}
          title={t('No announcements yet', 'এখনো কোনো ঘোষণা নেই')}
          description={t(
            'Admins and managers can publish pinned announcements here.',
            'অ্যাডমিন বা ম্যানেজার এখানে গুরুত্বপূর্ণ ঘোষণা প্রকাশ করতে পারবেন।',
          )}
        />
      ) : (
        <div className="space-y-3">
          {visibleAnnouncements.map((ann) => {
            const author = memberMap.get(ann.created_by);
            return (
              <Card key={ann.id} className={ann.is_pinned ? 'border-violet-300 dark:border-violet-700' : ''}>
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <MemberAvatar
                      member={{
                        display_name: author?.display_name ?? '?',
                        avatar_url: author?.avatar_url,
                      }}
                      size="sm"
                    />
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {ann.is_pinned && (
                          <Badge tone="indigo">
                            <Pin className="h-3 w-3 mr-0.5 inline" />
                            {t('Pinned', 'পিন করা')}
                          </Badge>
                        )}
                        <Badge tone={categoryTone(ann.category)}>
                          {ann.category.toUpperCase()}
                        </Badge>
                        <h3 className="font-semibold text-slate-900 dark:text-slate-100 text-sm sm:text-base">
                          {ann.title}
                        </h3>
                      </div>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        {author?.display_name ?? t('Admin', 'অ্যাডমিন')} ·{' '}
                        {new Date(ann.created_at).toLocaleString()}
                        {ann.edited_at ? ` · ${t('(edited)', '(সম্পাদিত)')}` : ''}
                      </p>
                    </div>
                  </div>

                  {isPrivileged && (
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => void handleTogglePin(ann)}
                        className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                        title={ann.is_pinned ? t('Unpin', 'আনপিন') : t('Pin', 'পিন')}
                      >
                        {ann.is_pinned ? (
                          <PinOff className="h-4 w-4 text-violet-600" />
                        ) : (
                          <Pin className="h-4 w-4" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditModal(ann)}
                        className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                        title={t('Edit', 'এডিট')}
                      >
                        <Edit3 className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(ann)}
                        className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                        title={t('Delete', 'ডিলিট')}
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  )}
                </div>

                <p className="mt-3 text-sm text-slate-700 dark:text-slate-300 whitespace-pre-wrap leading-relaxed">
                  {ann.body}
                </p>

                <div className="mt-3 pt-2.5 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs text-slate-500">
                  <span className="inline-flex items-center gap-1">
                    <CheckCheck className="h-3.5 w-3.5 text-emerald-500" />
                    {t(
                      `Read by ${ann.read_by_member_ids.length} member(s)`,
                      `${ann.read_by_member_ids.length} জন পড়েছেন`,
                    )}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <MessageSquare className="h-3.5 w-3.5" />
                    {ann.replies.length} {t('replies', 'উত্তর')}
                  </span>
                </div>

                {ann.replies.length > 0 && (
                  <div className="mt-3 space-y-2 pl-3 border-l-2 border-slate-200 dark:border-slate-700">
                    {ann.replies.map((rep) => {
                      const rm = memberMap.get(rep.member_id);
                      return (
                        <div key={rep.id} className="text-xs">
                          <span className="font-semibold text-slate-800 dark:text-slate-200">
                            {rm?.display_name ?? t('Member', 'সদস্য')}:
                          </span>{' '}
                          <span className="text-slate-700 dark:text-slate-300">{rep.message}</span>
                        </div>
                      );
                    })}
                  </div>
                )}

                <div className="mt-3 flex items-center gap-2">
                  <input
                    type="text"
                    value={replyDrafts[ann.id] ?? ''}
                    onChange={(e) =>
                      setReplyDrafts((prev) => ({ ...prev, [ann.id]: e.target.value }))
                    }
                    placeholder={t('Write a reply...', 'উত্তর লিখুন...')}
                    className="flex-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-violet-500"
                  />
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => void handleReply(ann.id)}
                    disabled={!(replyDrafts[ann.id] ?? '').trim()}
                  >
                    <Send className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={
          editing
            ? t('Edit Announcement', 'ঘোষণা এডিট করুন')
            : t('Publish Announcement', 'নতুন ঘোষণা প্রকাশ করুন')
        }
      >
        <form onSubmit={(e) => void handleSave(e)} className="space-y-3">
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              {t('Title', 'শিরোনাম')}
            </label>
            <input
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                {t('Category', 'ক্যাটাগরি')}
              </label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as AnnouncementCategory)}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm"
              >
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c.toUpperCase()}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex items-end pb-2">
              <label className="inline-flex items-center gap-2 text-sm text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={isPinned}
                  onChange={(e) => setIsPinned(e.target.checked)}
                  className="rounded border-slate-300"
                />
                {t('Pin to top', 'উপরে পিন করুন')}
              </label>
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              {t('Message', 'বিস্তারিত')}
            </label>
            <textarea
              required
              rows={4}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-3 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setModalOpen(false)}>
              {t('Cancel', 'বাতিল')}
            </Button>
            <Button type="submit">{t('Save', 'সংরক্ষণ করুন')}</Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => void handleDelete()}
        title={t('Delete Announcement?', 'ঘোষণা মুছে ফেলবেন?')}
        description={t(
          'This announcement and its replies will be permanently removed.',
          'এই ঘোষণা এবং এর উত্তরগুলো স্থায়ীভাবে মুছে যাবে।',
        )}
        confirmLabel={t('Delete', 'মুছে ফেলুন')}
        variant="danger"
      />
    </div>
  );
}
