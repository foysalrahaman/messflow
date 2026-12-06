import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { Ban, Check, Pencil, Plus, RotateCcw, Search, Trash2, Wallet, X } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { useLanguage } from '@/contexts/LanguageContext';
import { RoleGuard } from '@/components/auth/RoleGuard';
import {
  AlertBanner,
  Badge,
  Button,
  Card,
  ConfirmDialog,
  CurrencyText,
  EmptyState,
  FieldLabel,
  Modal,
  PageHeader,
  SkeletonRow,
  StatCard,
} from '@/components/ui/Primitives';
import { ResponsiveTable } from '@/components/ui/ResponsiveTable';
import { normalizeAppError } from '@/lib/errors';
import { formatBdt, parseBdtToPaisa } from '@/lib/money';
import type { Deposit, Member, PaymentMethod } from '@/types/domain';

const depositSchema = z.object({
  member_id: z.string().min(1, 'Select a member'),
  amount_bdt: z
    .string()
    .trim()
    .refine((v) => {
      try {
        return parseBdtToPaisa(v) > 0;
      } catch {
        return false;
      }
    }, 'Enter a positive BDT amount (max 2 decimals)'),
  deposit_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Valid date required'),
  payment_method: z.enum(['cash', 'bkash', 'nagad', 'bank', 'other']),
  reference_code: z.string().trim(),
  reference_note: z.string().trim(),
  correction_reason: z.string().trim(),
});

type DepositValues = z.infer<typeof depositSchema>;

function DepositFormModal({
  open,
  editingDeposit,
  activeMonthId,
  members,
  onClose,
}: {
  open: boolean;
  editingDeposit: Deposit | null;
  activeMonthId: string;
  members: Member[];
  onClose: () => void;
}) {
  const { repository, currentMember } = useAuth();
  const queryClient = useQueryClient();
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [idempotencyKey, setIdempotencyKey] = useState(() => crypto.randomUUID());

  const today = new Date().toISOString().slice(0, 10);
  const defaultDate = today.startsWith(activeMonthId) ? today : `${activeMonthId}-01`;

  const {
    register,
    reset,
    watch,
    setValue,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<DepositValues>({
    resolver: zodResolver(depositSchema),
  });

  const selectedMemberId = watch('member_id');

  useEffect(() => {
    if (!open) return;
    setSubmitError(null);
    setIdempotencyKey(crypto.randomUUID());
    if (editingDeposit) {
      reset({
        member_id: editingDeposit.member_id,
        amount_bdt: (editingDeposit.amount_paisa / 100).toFixed(2),
        deposit_date: editingDeposit.deposit_at.slice(0, 10),
        payment_method: editingDeposit.payment_method,
        reference_code: editingDeposit.reference_code ?? '',
        reference_note: editingDeposit.reference_note ?? '',
        correction_reason: '',
      });
    } else {
      reset({
        member_id: members.find((m) => m.is_active)?.id ?? members[0]?.id ?? '',
        amount_bdt: '',
        deposit_date: defaultDate,
        payment_method: 'cash',
        reference_code: '',
        reference_note: '',
        correction_reason: 'Initial entry',
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, editingDeposit, defaultDate, reset]);

  useEffect(() => {
    if (open && !editingDeposit && !selectedMemberId && members.length > 0) {
      setValue('member_id', members.find((m) => m.is_active)?.id ?? members[0].id);
    }
  }, [open, editingDeposit, selectedMemberId, members, setValue]);

  const onSubmit = async (values: DepositValues) => {
    if (!currentMember) return;
    setSubmitError(null);
    const amountPaisa = parseBdtToPaisa(values.amount_bdt);

    try {
      if (editingDeposit) {
        if (!values.correction_reason.trim()) {
          setSubmitError('A correction reason is required to safely replace a deposit.');
          return;
        }
        await repository.correctDeposit(
          {
            original_deposit_id: editingDeposit.id,
            idempotency_key: idempotencyKey,
            member_id: values.member_id,
            amount_paisa: amountPaisa,
            deposit_at: `${values.deposit_date}T12:00:00.000Z`,
            payment_method: values.payment_method as PaymentMethod,
            reference_code: values.reference_code || null,
            reference_note: values.reference_note || null,
            reason: values.correction_reason,
          },
          currentMember.id,
        );
      } else {
        await repository.recordDeposit(
          {
            idempotency_key: idempotencyKey,
            member_id: values.member_id,
            amount_paisa: amountPaisa,
            deposit_at: `${values.deposit_date}T12:00:00.000Z`,
            payment_method: values.payment_method as PaymentMethod,
            reference_code: values.reference_code || null,
            reference_note: values.reference_note || null,
          },
          currentMember.id,
        );
      }

      setIdempotencyKey(crypto.randomUUID());
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['month-data'] }),
        queryClient.invalidateQueries({ queryKey: ['all-months-summary'] }),
        queryClient.invalidateQueries({ queryKey: ['header-fb-notifications'] }),
        queryClient.invalidateQueries({ queryKey: ['comm-unread-count'] }),
        queryClient.invalidateQueries({ queryKey: ['header-chat-preview'] }),
      ]);
      onClose();
    } catch (err) {
      setSubmitError(normalizeAppError(err).message);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={editingDeposit ? `Correct Deposit: ${editingDeposit.transaction_code}` : 'Record Member Deposit'}
      description={
        editingDeposit
          ? 'Atomically reverses the original deposit and posts a corrected replacement with full audit trail.'
          : currentMember?.role === 'admin'
            ? 'Deposits increase both Central Mess Fund cash and the depositing member’s financial credit.'
            : 'Your deposit submission will be sent to Admin for approval before updating balances.'
      }
    >
      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
          <FieldLabel htmlFor="dep-member" label="Member" required error={errors.member_id?.message}>
            <select
              id="dep-member"
              {...register('member_id')}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              {members.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.display_name}
                </option>
              ))}
            </select>
          </FieldLabel>

          <FieldLabel htmlFor="dep-amount" label="Amount (BDT)" required error={errors.amount_bdt?.message}>
            <input
              id="dep-amount"
              {...register('amount_bdt')}
              placeholder="1500.00"
              className="font-mono-num w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </FieldLabel>
        </div>

        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
          <FieldLabel htmlFor="dep-date" label="Deposit Date" required error={errors.deposit_date?.message}>
            <input
              id="dep-date"
              type="date"
              {...register('deposit_date')}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </FieldLabel>

          <FieldLabel htmlFor="dep-method" label="Payment Method" required error={errors.payment_method?.message}>
            <select
              id="dep-method"
              {...register('payment_method')}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              <option value="cash">Cash</option>
              <option value="bkash">bKash</option>
              <option value="nagad">Nagad</option>
              <option value="bank">Bank Transfer</option>
              <option value="other">Other</option>
            </select>
          </FieldLabel>
        </div>

        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
          <FieldLabel htmlFor="dep-ref" label="External Reference (TrxID)">
            <input
              id="dep-ref"
              {...register('reference_code')}
              placeholder="e.g., bKash TrxID"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </FieldLabel>

          <FieldLabel htmlFor="dep-note" label="Note">
            <input
              id="dep-note"
              {...register('reference_note')}
              placeholder="Optional description"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </FieldLabel>
        </div>

        {editingDeposit && (
          <FieldLabel htmlFor="dep-reason" label="Correction Reason" required>
            <input
              id="dep-reason"
              {...register('correction_reason')}
              placeholder="Explain why this deposit is being corrected"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </FieldLabel>
        )}

        {submitError && (
          <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
            {submitError}
          </div>
        )}

        <div className="flex justify-end gap-2 border-t border-slate-200 pt-4">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" loading={isSubmitting}>
            {editingDeposit ? 'Save Corrected Deposit' : 'Post Deposit'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

export function DepositsPage({
  activeMonthId,
  members,
}: {
  activeMonthId: string;
  members: Member[];
}) {
  const { repository, currentMember } = useAuth();
  const { t } = useLanguage();
  const queryClient = useQueryClient();

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'posted' | 'pending' | 'rejected' | 'reversed'>('all');
  const [memberFilter, setMemberFilter] = useState<string>('all');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingDeposit, setEditingDeposit] = useState<Deposit | null>(null);
  const [reverseTarget, setReverseTarget] = useState<Deposit | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const monthQuery = useQuery({
    queryKey: ['month-data', activeMonthId],
    queryFn: () => repository.getMonthData(activeMonthId),
    enabled: Boolean(currentMember),
  });

  const approveMutation = useMutation({
    mutationFn: async (vars: { id: string; approve: boolean; reason?: string | null }) => {
      if (!currentMember) throw new Error('Not signed in');
      return repository.approveDeposit(vars.id, vars.approve, currentMember.id, vars.reason);
    },
    onSuccess: async () => {
      setActionError(null);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['month-data', activeMonthId] }),
        queryClient.invalidateQueries({ queryKey: ['all-months-summary'] }),
        queryClient.invalidateQueries({ queryKey: ['header-fb-notifications'] }),
        queryClient.invalidateQueries({ queryKey: ['comm-unread-count'] }),
        queryClient.invalidateQueries({ queryKey: ['header-chat-preview'] }),
      ]);
    },
    onError: (err) => setActionError(normalizeAppError(err).message),
  });

  const reverseMutation = useMutation({
    mutationFn: async (vars: { id: string; reason: string }) => {
      if (!currentMember) throw new Error('Not signed in');
      return repository.reverseDeposit(vars.id, vars.reason, currentMember.id);
    },
    onSuccess: async () => {
      setActionError(null);
      setReverseTarget(null);
      await queryClient.invalidateQueries({ queryKey: ['month-data', activeMonthId] });
      await queryClient.invalidateQueries({ queryKey: ['all-months-summary'] });
    },
    onError: (err) => setActionError(normalizeAppError(err).message),
  });

  const restoreMutation = useMutation({
    mutationFn: async (depositId: string) => {
      if (!currentMember) throw new Error('Not signed in');
      return repository.restoreDeposit(depositId, currentMember.id);
    },
    onSuccess: async () => {
      setActionError(null);
      await queryClient.invalidateQueries({ queryKey: ['month-data', activeMonthId] });
      await queryClient.invalidateQueries({ queryKey: ['all-months-summary'] });
    },
    onError: (err) => setActionError(normalizeAppError(err).message),
  });

  const deleteReversedMutation = useMutation({
    mutationFn: async (depositId: string) => {
      if (!currentMember) throw new Error('Not signed in');
      return repository.deleteReversedDeposit(depositId, currentMember.id);
    },
    onSuccess: async () => {
      setActionError(null);
      await queryClient.invalidateQueries({ queryKey: ['month-data', activeMonthId] });
      await queryClient.invalidateQueries({ queryKey: ['all-months-summary'] });
    },
    onError: (err) => setActionError(normalizeAppError(err).message),
  });

  const memberNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const m of members) map.set(m.id, m.display_name);
    return map;
  }, [members]);

  const deposits = monthQuery.data?.deposits ?? [];
  const isClosed = monthQuery.data?.month.status === 'closed';
  const isAdmin = currentMember?.role === 'admin';
  const canSubmitDeposit = Boolean(currentMember && currentMember.role !== 'viewer');
  const postedDeposits = deposits.filter(
    (d) => !d.is_reversed && (d.approval_status ?? 'approved') === 'approved',
  );
  const pendingDeposits = deposits.filter(
    (d) => !d.is_reversed && (d.approval_status ?? 'approved') === 'pending',
  );
  const totalPostedPaisa = postedDeposits.reduce((acc, d) => acc + d.amount_paisa, 0);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return deposits.filter((d) => {
      const status = d.approval_status ?? 'approved';
      if (statusFilter === 'posted' && (d.is_reversed || status !== 'approved')) return false;
      if (statusFilter === 'pending' && (d.is_reversed || status !== 'pending')) return false;
      if (statusFilter === 'rejected' && (d.is_reversed || status !== 'rejected')) return false;
      if (statusFilter === 'reversed' && !d.is_reversed) return false;
      if (memberFilter !== 'all' && d.member_id !== memberFilter) return false;
      if (!q) return true;
      const memberName = (memberNameMap.get(d.member_id) ?? '').toLowerCase();
      return (
        d.transaction_code.toLowerCase().includes(q) ||
        memberName.includes(q) ||
        (d.reference_code?.toLowerCase().includes(q) ?? false) ||
        (d.reference_note?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [deposits, statusFilter, memberFilter, search, memberNameMap]);

  return (
    <div className="space-y-5">
      <PageHeader
        title={t('Member Deposits', 'মেম্বার ডিপোজিট (জমা)')}
        subtitle={`${activeMonthId} · ${t('Every deposit credits both the Central Mess Fund and the member’s ledger', 'প্রতিটি জমা মেস ফান্ড এবং মেম্বারের ব্যক্তিগত হিসাবে যোগ হয়')}`}
        badge={
          <Badge tone={isClosed ? 'slate' : 'emerald'}>
            {isClosed ? t('Month Closed', 'মাস ক্লোজড') : t('Open Month', 'চলতি মাস')}
          </Badge>
        }
        actions={
          !isClosed &&
          canSubmitDeposit && (
            <Button
              onClick={() => {
                setEditingDeposit(null);
                setModalOpen(true);
              }}
            >
              <Plus className="h-4 w-4" />
              {isAdmin ? t('Record Deposit', 'জমা যোগ করুন') : t('Submit Deposit', 'জমা জমা দিন')}
            </Button>
          )
        }
      />

      {actionError && <AlertBanner tone="error" title="Deposit action failed" description={actionError} />}

      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3">
        <StatCard
          label={t('Total Posted Deposits', 'মোট জমা')}
          value={formatBdt(totalPostedPaisa)}
          icon={<Wallet className="h-4 w-4" />}
          highlighted
        />
        <StatCard label={t('Active Transactions', 'সক্রিয় লেনদেন')} value={String(postedDeposits.length)} />
        <StatCard
          label={t('Pending Approval', 'অনুমোদনের অপেক্ষায়')}
          value={String(pendingDeposits.length)}
        />
      </div>

      {isAdmin && pendingDeposits.length > 0 && (
        <AlertBanner
          tone="warning"
          title={t(
            `${pendingDeposits.length} Deposit Request(s) Pending Approval`,
            `${pendingDeposits.length}টি জমার অনুরোধ অনুমোদনের অপেক্ষায়`,
          )}
          description={t(
            'Review member deposit requests below before they are added to official balances.',
            'অফিশিয়াল হিসাবে যোগ করার আগে নিচের জমার অনুরোধগুলো অনুমোদন বা বাতিল করুন।',
          )}
        />
      )}

      <Card className="space-y-4 p-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="relative w-full lg:max-w-xs">
            <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search code, member, reference..."
              className="w-full rounded-lg border border-slate-300 py-1.5 pr-3 pl-9 text-sm"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Filter deposits by member"
              value={memberFilter}
              onChange={(e) => setMemberFilter(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium"
            >
              <option value="all">All Members</option>
              {members.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.display_name}
                </option>
              ))}
            </select>

            <div className="flex flex-wrap gap-1.5 rounded-xl border border-slate-200 bg-slate-100/80 p-1">
              {(['all', 'posted', 'pending', 'rejected', 'reversed'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`cursor-pointer rounded-lg border px-2.5 py-1 text-xs font-semibold capitalize transition-all ${
                    statusFilter === st
                      ? 'border-[#762BFF] bg-[#762BFF] text-white shadow-xs'
                      : 'border-slate-300/90 bg-white text-slate-700 shadow-2xs hover:border-violet-300 hover:bg-violet-50 hover:text-violet-800'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>
          </div>
        </div>

        {monthQuery.isLoading ? (
          <SkeletonRow rows={4} />
        ) : (
          <ResponsiveTable
            rows={filtered}
            keyExtractor={(d) => d.id}
            emptyState={
              <EmptyState
                icon={<Wallet className="h-5 w-5" />}
                title="No deposits recorded"
                description="Record cash, bKash, Nagad, or bank deposits here."
              />
            }
            columns={[
              {
                key: 'code',
                header: 'Txn ID & Date',
                render: (d) => (
                  <div>
                    <span className="font-mono-num text-xs font-semibold text-slate-900">
                      {d.transaction_code}
                    </span>
                    <span className="block text-xs text-slate-500">{d.deposit_at.slice(0, 10)}</span>
                  </div>
                ),
              },
              {
                key: 'member',
                header: 'Member',
                render: (d) => (
                  <span className="font-semibold text-slate-900">
                    {memberNameMap.get(d.member_id) ?? 'Unknown'}
                  </span>
                ),
              },
              {
                key: 'method',
                header: 'Method & Ref',
                render: (d) => (
                  <div>
                    <Badge tone="slate">{d.payment_method}</Badge>
                    {(d.reference_code || d.reference_note) && (
                      <span className="mt-0.5 block text-xs text-slate-500">
                        {[d.reference_code, d.reference_note].filter(Boolean).join(' · ')}
                      </span>
                    )}
                  </div>
                ),
              },
              {
                key: 'status',
                header: 'Status',
                render: (d) => {
                  const status = d.approval_status ?? 'approved';
                  const daysLeft =
                    d.is_reversed && d.reversed_at
                      ? Math.max(
                          0,
                          7 - Math.floor((Date.now() - Date.parse(d.reversed_at)) / 86_400_000),
                        )
                      : null;
                  return (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge
                        tone={
                          d.is_reversed
                            ? 'rose'
                            : status === 'pending'
                              ? 'amber'
                              : status === 'rejected'
                                ? 'rose'
                                : 'emerald'
                        }
                      >
                        {d.is_reversed
                          ? 'Reversed'
                          : status === 'pending'
                            ? 'Pending Approval'
                            : status === 'rejected'
                              ? 'Rejected'
                              : 'Posted'}
                      </Badge>
                      {d.rejection_reason && status === 'rejected' && (
                        <span className="text-[10px] font-medium text-rose-500">
                          {d.rejection_reason}
                        </span>
                      )}
                      {daysLeft !== null && (
                        <span className="text-[10px] font-medium text-slate-400">
                          {t(`${daysLeft}d auto-delete`, `${daysLeft} দিনে অটো-ডিলিট`)}
                        </span>
                      )}
                    </div>
                  );
                },
              },
              {
                key: 'amount',
                header: 'Amount',
                align: 'right',
                render: (d) => (
                  <CurrencyText paisa={d.amount_paisa} colorSemantic={!d.is_reversed} />
                ),
              },
              {
                key: 'actions',
                header: 'Actions',
                align: 'right',
                render: (d) =>
                  !isClosed && (
                    <div className="flex justify-end gap-1">
                      {!d.is_reversed && (d.approval_status ?? 'approved') === 'pending' && isAdmin && (
                        <>
                          <button
                            type="button"
                            disabled={approveMutation.isPending}
                            aria-label={`Approve deposit ${d.transaction_code}`}
                            title="Approve deposit"
                            onClick={() => approveMutation.mutate({ id: d.id, approve: true })}
                            className="rounded-md p-1.5 text-emerald-600 hover:bg-emerald-50 disabled:opacity-40"
                          >
                            <Check className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={approveMutation.isPending}
                            aria-label={`Reject deposit ${d.transaction_code}`}
                            title="Reject deposit"
                            onClick={() => {
                              const reason = window.prompt(
                                t('Optional rejection reason:', 'বাতিলের কারণ (ঐচ্ছিক):'),
                              );
                              if (reason === null) return;
                              approveMutation.mutate({
                                id: d.id,
                                approve: false,
                                reason: reason.trim() || null,
                              });
                            }}
                            className="rounded-md p-1.5 text-rose-600 hover:bg-rose-50 disabled:opacity-40"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </>
                      )}
                      <RoleGuard allowed={['admin', 'manager']}>
                        {d.is_reversed ? (
                          <div className="flex justify-end gap-1.5">
                            <button
                              type="button"
                              disabled={restoreMutation.isPending}
                              aria-label={`Restore deposit ${d.transaction_code}`}
                              title="Restore reversed deposit back to Posted"
                              onClick={() => restoreMutation.mutate(d.id)}
                              className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700 transition hover:bg-emerald-100 disabled:opacity-40"
                            >
                              <RotateCcw className="h-3.5 w-3.5" />
                              Restore
                            </button>
                            {currentMember?.role === 'admin' && (
                              <button
                                type="button"
                                disabled={deleteReversedMutation.isPending}
                                aria-label={`Delete reversed deposit ${d.transaction_code}`}
                                title="Permanently delete reversed deposit"
                                onClick={() => deleteReversedMutation.mutate(d.id)}
                                className="cursor-pointer rounded-md p-1.5 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600 disabled:opacity-40"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        ) : (
                          (d.approval_status ?? 'approved') === 'approved' && (
                            <div className="flex justify-end gap-1">
                              <button
                                type="button"
                                aria-label={`Edit deposit ${d.transaction_code}`}
                                onClick={() => {
                                  setEditingDeposit(d);
                                  setModalOpen(true);
                                }}
                                className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                aria-label={`Reverse deposit ${d.transaction_code}`}
                                onClick={() => setReverseTarget(d)}
                                className="rounded-md p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                              >
                                <Ban className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          )
                        )}
                      </RoleGuard>
                    </div>
                  ),
              },
            ]}
          />
        )}
      </Card>

      <DepositFormModal
        open={modalOpen}
        editingDeposit={editingDeposit}
        activeMonthId={activeMonthId}
        members={members}
        onClose={() => {
          setModalOpen(false);
          setEditingDeposit(null);
        }}
      />

      <ConfirmDialog
        open={Boolean(reverseTarget)}
        title={`Reverse Deposit: ${reverseTarget?.transaction_code ?? ''}`}
        description={`Reverses ${reverseTarget ? formatBdt(reverseTarget.amount_paisa) : ''} from both the Central Mess Fund and the member's credit ledger while preserving audit history.`}
        confirmLabel="Confirm Reversal"
        requireReason
        loading={reverseMutation.isPending}
        onCancel={() => setReverseTarget(null)}
        onConfirm={(reason) =>
          reverseTarget && reason && reverseMutation.mutate({ id: reverseTarget.id, reason })
        }
      />
    </div>
  );
}
