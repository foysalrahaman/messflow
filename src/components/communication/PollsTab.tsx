import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { BarChart3, Check, Clock, Lock, Plus, ThumbsDown, ThumbsUp, X } from 'lucide-react';
import { Badge, Button, Card, EmptyState, Modal } from '@/components/ui/Primitives';
import { useAuth } from '@/contexts/AuthContext';
import { useLanguage } from '@/contexts/LanguageContext';
import type { Member, MessPoll } from '@/types/domain';

export function PollsTab({ members }: { members: Member[] }) {
  const { repository, currentMember } = useAuth();
  const { t } = useLanguage();

  const [polls, setPolls] = useState<MessPoll[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);

  const [question, setQuestion] = useState('');
  const [description, setDescription] = useState('');
  const [options, setOptions] = useState<string[]>(['', '']);
  const [allowMultiple, setAllowMultiple] = useState(false);
  const [isAnonymous, setIsAnonymous] = useState(false);
  const [allowVoteChange, setAllowVoteChange] = useState(true);
  const [closesAt, setClosesAt] = useState('');

  const [selectedByPoll, setSelectedByPoll] = useState<Record<string, string[]>>({});

  const isPrivileged =
    currentMember?.role === 'admin' || currentMember?.role === 'manager';

  const memberMap = useMemo(() => {
    const map = new Map<string, Member>();
    for (const m of members) map.set(m.id, m);
    return map;
  }, [members]);

  const loadPolls = useCallback(async () => {
    try {
      const list = await repository.listPolls();
      setPolls(list);
      if (currentMember) {
        const initSel: Record<string, string[]> = {};
        for (const p of list) {
          initSel[p.id] = p.votes
            .filter((v) => v.member_id === currentMember.id)
            .map((v) => v.option_id);
        }
        setSelectedByPoll(initSel);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load polls');
    } finally {
      setLoading(false);
    }
  }, [repository, currentMember]);

  useEffect(() => {
    void loadPolls();
  }, [loadPolls]);

  const handleCreatePoll = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentMember) return;
    const cleanOpts = options.map((o) => o.trim()).filter(Boolean);
    if (!question.trim() || cleanOpts.length < 2) {
      setError(t('Enter a question and at least 2 options.', 'প্রশ্ন এবং কমপক্ষে ২টি অপশন দিন।'));
      return;
    }
    setError(null);
    try {
      await repository.createPoll(
        {
          question,
          description: description || null,
          options: cleanOpts,
          allow_multiple: allowMultiple,
          is_anonymous: isAnonymous,
          allow_vote_change: allowVoteChange,
          closes_at: closesAt ? new Date(closesAt).toISOString() : null,
        },
        currentMember.id,
      );
      setCreateOpen(false);
      setQuestion('');
      setDescription('');
      setOptions(['', '']);
      setAllowMultiple(false);
      setIsAnonymous(false);
      setAllowVoteChange(true);
      setClosesAt('');
      await loadPolls();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create poll');
    }
  };

  const toggleOption = (poll: MessPoll, optionId: string) => {
    setSelectedByPoll((prev) => {
      const current = prev[poll.id] ?? [];
      if (!poll.allow_multiple) {
        return { ...prev, [poll.id]: [optionId] };
      }
      if (current.includes(optionId)) {
        return { ...prev, [poll.id]: current.filter((id) => id !== optionId) };
      }
      return { ...prev, [poll.id]: [...current, optionId] };
    });
  };

  const handleVote = async (pollId: string) => {
    if (!currentMember) return;
    const optIds = selectedByPoll[pollId] ?? [];
    if (optIds.length === 0) return;
    setError(null);
    try {
      await repository.castPollVote(pollId, optIds, currentMember.id);
      await loadPolls();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to submit vote');
    }
  };

  const handleReview = async (pollId: string, approve: boolean) => {
    if (!currentMember) return;
    try {
      await repository.reviewPoll(pollId, approve, currentMember.id);
      await loadPolls();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to review poll');
    }
  };

  const handleClose = async (pollId: string) => {
    if (!currentMember) return;
    try {
      await repository.closePoll(pollId, currentMember.id);
      await loadPolls();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to close poll');
    }
  };

  const isInactive = currentMember ? !currentMember.is_active : false;
  const hidePollsForInactive =
    isInactive &&
    (currentMember?.inactive_reason === 'all_facilities' ||
      currentMember?.inactive_reason === 'other' ||
      currentMember?.inactive_reason === 'meals_only');

  const visiblePolls = hidePollsForInactive
    ? []
    : polls.filter(
        (p) =>
          p.status === 'active' ||
          p.status === 'closed' ||
          isPrivileged ||
          p.created_by === currentMember?.id,
      );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            {t('Mess Polls & Voting', 'মেস পোল ও ভোটিং')}
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {t(
              'Members can propose polls; admin/manager approval activates voting.',
              'সদস্যরা পোল প্রস্তাব করতে পারবেন; অ্যাডমিন/ম্যানেজার অনুমোদন করলে ভোট চালু হবে।',
            )}
          </p>
        </div>
        <Button size="sm" onClick={() => setCreateOpen(true)}>
          <Plus className="h-4 w-4" />
          {isPrivileged
            ? t('Create Poll', 'নতুন পোল তৈরি করুন')
            : t('Propose Poll', 'পোল প্রস্তাব করুন')}
        </Button>
      </div>

      {error && (
        <div className="rounded-xl bg-rose-50 dark:bg-rose-950/40 px-4 py-2 text-xs text-rose-700 dark:text-rose-300">
          {error}
        </div>
      )}

      {loading ? (
        <p className="text-sm text-slate-500 py-6 text-center">
          {t('Loading polls...', 'পোল লোড হচ্ছে...')}
        </p>
      ) : visiblePolls.length === 0 ? (
        <EmptyState
          icon={<BarChart3 className="h-7 w-7 text-slate-400" />}
          title={t('No polls yet', 'এখনো কোনো পোল নেই')}
          description={t(
            'Create or propose a poll for meal menu, house rules, or mess decisions.',
            'মিল মেনু বা মেসের সিদ্ধান্তের জন্য নতুন পোল তৈরি বা প্রস্তাব করুন।',
          )}
        />
      ) : (
        <div className="space-y-3">
          {visiblePolls.map((poll) => {
            const creator = memberMap.get(poll.created_by);
            const totalVotes = poll.votes.length;
            const uniqueVoters = new Set(poll.votes.map((v) => v.member_id)).size;
            const myVotes = poll.votes.filter((v) => v.member_id === currentMember?.id);
            const hasVoted = myVotes.length > 0;
            const canVote =
              poll.status === 'active' && (!hasVoted || poll.allow_vote_change);

            return (
              <Card key={poll.id}>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge
                        tone={
                          poll.status === 'active'
                            ? 'emerald'
                            : poll.status === 'pending_approval'
                              ? 'amber'
                              : poll.status === 'rejected'
                                ? 'rose'
                                : 'slate'
                        }
                      >
                        {poll.status === 'pending_approval'
                          ? t('Pending Approval', 'অনুমোদনের অপেক্ষায়')
                          : poll.status === 'active'
                            ? t('Active', 'চলমান')
                            : poll.status === 'rejected'
                              ? t('Rejected', 'প্রত্যাখ্যাত')
                              : t('Closed', 'সমাপ্ত')}
                      </Badge>
                      {poll.is_anonymous && (
                        <Badge tone="slate">
                          <Lock className="h-3 w-3 mr-0.5 inline" />
                          {t('Anonymous', 'গোপনীয়')}
                        </Badge>
                      )}
                      {poll.allow_multiple && (
                        <Badge tone="indigo">{t('Multi-select', 'একাধিক পছন্দ')}</Badge>
                      )}
                    </div>
                    <h3 className="mt-1.5 font-semibold text-slate-900 dark:text-slate-100">
                      {poll.question}
                    </h3>
                    {poll.description && (
                      <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                        {poll.description}
                      </p>
                    )}
                    <p className="text-xs text-slate-500 mt-1">
                      {t('By', 'প্রস্তাবক')} {creator?.display_name ?? t('Member', 'সদস্য')} ·{' '}
                      {uniqueVoters} {t('voter(s)', 'জন ভোট দিয়েছেন')}
                      {poll.closes_at && (
                        <span className="inline-flex items-center gap-1 ml-2">
                          <Clock className="h-3 w-3" />
                          {t('Closes', 'শেষ')}: {new Date(poll.closes_at).toLocaleString()}
                        </span>
                      )}
                    </p>
                  </div>

                  <div className="flex items-center gap-1.5">
                    {poll.status === 'pending_approval' && isPrivileged && (
                      <>
                        <Button size="sm" onClick={() => void handleReview(poll.id, true)}>
                          <ThumbsUp className="h-3.5 w-3.5" />
                          {t('Approve', 'অনুমোদন')}
                        </Button>
                        <Button
                          size="sm"
                          variant="danger"
                          onClick={() => void handleReview(poll.id, false)}
                        >
                          <ThumbsDown className="h-3.5 w-3.5" />
                          {t('Reject', 'বাতিল')}
                        </Button>
                      </>
                    )}
                    {poll.status === 'active' &&
                      (isPrivileged || poll.created_by === currentMember?.id) && (
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => void handleClose(poll.id)}
                        >
                          {t('Close Poll', 'বন্ধ করুন')}
                        </Button>
                      )}
                  </div>
                </div>

                {/* Options */}
                <div className="mt-3 space-y-2">
                  {poll.options.map((opt) => {
                    const optVotes = poll.votes.filter((v) => v.option_id === opt.id);
                    const pct =
                      totalVotes > 0 ? Math.round((optVotes.length / totalVotes) * 100) : 0;
                    const isSelected = (selectedByPoll[poll.id] ?? []).includes(opt.id);

                    return (
                      <button
                        key={opt.id}
                        type="button"
                        disabled={!canVote}
                        onClick={() => toggleOption(poll, opt.id)}
                        className={`w-full text-left rounded-xl border p-2.5 transition-colors relative overflow-hidden ${
                          isSelected
                            ? 'border-violet-500 bg-violet-50/40 dark:bg-violet-950/30'
                            : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                        } ${!canVote ? 'cursor-default' : 'cursor-pointer'}`}
                      >
                        <div
                          className="absolute inset-y-0 left-0 bg-violet-500/10 dark:bg-violet-400/15 transition-all"
                          style={{ width: `${pct}%` }}
                        />
                        <div className="relative flex items-center justify-between gap-2 text-sm">
                          <span className="flex items-center gap-2 font-medium text-slate-900 dark:text-slate-100">
                            <span
                              className={`h-4 w-4 rounded-full border flex items-center justify-center ${
                                isSelected
                                  ? 'bg-[#762BFF] border-[#762BFF] text-white'
                                  : 'border-slate-300 dark:border-slate-600'
                              }`}
                            >
                              {isSelected && <Check className="h-2.5 w-2.5" />}
                            </span>
                            {opt.label}
                          </span>
                          <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                            {optVotes.length} ({pct}%)
                          </span>
                        </div>
                        {!poll.is_anonymous && optVotes.length > 0 && (
                          <div className="relative mt-1 pl-6 text-[11px] text-slate-500 dark:text-slate-400">
                            {optVotes
                              .map((v) => memberMap.get(v.member_id)?.display_name ?? '?')
                              .join(', ')}
                          </div>
                        )}
                      </button>
                    );
                  })}
                </div>

                {canVote && (
                  <div className="mt-3 flex justify-end">
                    <Button
                      size="sm"
                      onClick={() => void handleVote(poll.id)}
                      disabled={(selectedByPoll[poll.id] ?? []).length === 0}
                    >
                      {hasVoted ? t('Update Vote', 'ভোট পরিবর্তন করুন') : t('Submit Vote', 'ভোট দিন')}
                    </Button>
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      )}

      {/* Create / Propose Poll Modal */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title={
          isPrivileged
            ? t('Create New Poll', 'নতুন পোল তৈরি করুন')
            : t('Propose a Poll', 'নতুন পোল প্রস্তাব করুন')
        }
      >
        <form onSubmit={(e) => void handleCreatePoll(e)} className="space-y-3">
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              {t('Question', 'প্রশ্ন')}
            </label>
            <input
              required
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder={t('e.g., Friday special dinner menu?', 'যেমন: শুক্রবারের স্পেশাল ডিনার কী হবে?')}
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              {t('Description (optional)', 'বিবরণ (ঐচ্ছিক)')}
            </label>
            <input
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm"
            />
          </div>
          <div className="space-y-2">
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              {t('Options', 'অপশনসমূহ')}
            </label>
            {options.map((opt, idx) => (
              <div key={idx} className="flex items-center gap-2">
                <input
                  required
                  value={opt}
                  onChange={(e) =>
                    setOptions((prev) => prev.map((v, i) => (i === idx ? e.target.value : v)))
                  }
                  placeholder={`${t('Option', 'অপশন')} ${idx + 1}`}
                  className="flex-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-sm"
                />
                {options.length > 2 && (
                  <button
                    type="button"
                    onClick={() => setOptions((prev) => prev.filter((_, i) => i !== idx))}
                    className="p-1.5 text-slate-400 hover:text-rose-500"
                  >
                    <X className="h-4 w-4" />
                  </button>
                )}
              </div>
            ))}
            {options.length < 8 && (
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() => setOptions((prev) => [...prev, ''])}
              >
                <Plus className="h-3.5 w-3.5" />
                {t('Add Option', 'অপশন যোগ করুন')}
              </Button>
            )}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1 text-xs">
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={allowMultiple}
                onChange={(e) => setAllowMultiple(e.target.checked)}
              />
              {t('Allow multiple choices', 'একাধিক পছন্দ অনুমোদিত')}
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={isAnonymous}
                onChange={(e) => setIsAnonymous(e.target.checked)}
              />
              {t('Anonymous voting', 'গোপনীয় ভোটিং')}
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={allowVoteChange}
                onChange={(e) => setAllowVoteChange(e.target.checked)}
              />
              {t('Allow changing vote', 'ভোট পরিবর্তনের সুযোগ')}
            </label>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              {t('Deadline (optional)', 'শেষ সময় (ঐচ্ছিক)')}
            </label>
            <input
              type="datetime-local"
              value={closesAt}
              onChange={(e) => setClosesAt(e.target.value)}
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setCreateOpen(false)}>
              {t('Cancel', 'বাতিল')}
            </Button>
            <Button type="submit">
              {isPrivileged ? t('Publish Poll', 'প্রকাশ করুন') : t('Submit Proposal', 'প্রস্তাব পাঠান')}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
