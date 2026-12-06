import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { AlertTriangle, CheckCircle2, Lock, Scale } from 'lucide-react';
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
  FieldLabel,
  Modal,
  PageHeader,
  SkeletonRow,
  StatCard,
} from '@/components/ui/Primitives';
import { computeMonthAccounting, type MemberFinancialSummary } from '@/lib/accounting';
import { shiftMonthId } from '@/lib/calendar';
import { normalizeAppError } from '@/lib/errors';
import { formatBdt, parseBdtToPaisa } from '@/lib/money';
import type { Member, PaymentMethod } from '@/types/domain';

const settlementSchema = z.object({
  amount_bdt: z
    .string()
    .trim()
    .refine((v) => {
      try {
        return parseBdtToPaisa(v) > 0;
      } catch {
        return false;
      }
    }, 'Enter a positive BDT amount'),
  payment_method: z.enum(['cash', 'bkash', 'nagad', 'bank', 'other']),
  reference_note: z.string().trim(),
});

type SettlementValues = z.infer<typeof settlementSchema>;

function SettlementTransferModal({
  target,
  postingMonthId,
  sourceMonthId,
  onClose,
}: {
  target: {
    memberId: string;
    memberName: string;
    direction: 'member_to_fund' | 'fund_to_member';
    suggestedPaisa: number;
  } | null;
  postingMonthId: string;
  sourceMonthId: string;
  onClose: () => void;
}) {
  const { repository, currentMember } = useAuth();
  const queryClient = useQueryClient();
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [idempotencyKey, setIdempotencyKey] = useState(() => crypto.randomUUID());

  const {
    register,
    reset,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<SettlementValues>({
    resolver: zodResolver(settlementSchema),
  });

  useEffect(() => {
    if (!target) return;
    setSubmitError(null);
    setIdempotencyKey(crypto.randomUUID());
    reset({
      amount_bdt: (target.suggestedPaisa / 100).toFixed(2),
      payment_method: 'cash',
      reference_note: `Settlement for ${sourceMonthId}`,
    });
  }, [target, sourceMonthId, reset]);

  const onSubmit = async (values: SettlementValues) => {
    if (!currentMember || !target) return;
    setSubmitError(null);
    try {
      await repository.recordSettlement(
        {
          idempotency_key: idempotencyKey,
          month_id: postingMonthId,
          source_month_id: sourceMonthId,
          member_id: target.memberId,
          direction: target.direction,
          amount_paisa: parseBdtToPaisa(values.amount_bdt),
          payment_method: values.payment_method as PaymentMethod,
          reference_note: values.reference_note || null,
        },
        currentMember.id,
      );
      await queryClient.invalidateQueries({ queryKey: ['month-data'] });
      await queryClient.invalidateQueries({ queryKey: ['all-months-summary'] });
      onClose();
    } catch (err) {
      setSubmitError(normalizeAppError(err).message);
    }
  };

  return (
    <Modal
      open={Boolean(target)}
      onClose={onClose}
      title={
        target?.direction === 'member_to_fund'
          ? `Receive Settlement: ${target.memberName} → Central Fund`
          : `Pay Settlement: Central Fund → ${target?.memberName ?? ''}`
      }
      description={`All settlements route through the Central Mess Fund (posting to open month ${postingMonthId}).`}
    >
      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
          <FieldLabel htmlFor="stl-amt" label="Amount (BDT)" required error={errors.amount_bdt?.message}>
            <input
              id="stl-amt"
              {...register('amount_bdt')}
              className="font-mono-num w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </FieldLabel>
          <FieldLabel htmlFor="stl-method" label="Method" required>
            <select
              id="stl-method"
              {...register('payment_method')}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              <option value="cash">Cash</option>
              <option value="bkash">bKash</option>
              <option value="nagad">Nagad</option>
              <option value="bank">Bank</option>
              <option value="other">Other</option>
            </select>
          </FieldLabel>
        </div>

        <FieldLabel htmlFor="stl-note" label="Reference / Note">
          <input
            id="stl-note"
            {...register('reference_note')}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
        </FieldLabel>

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
            Record Settlement
          </Button>
        </div>
      </form>
    </Modal>
  );
}

export function SettlementsPage({
  activeMonthId,
  members,
}: {
  activeMonthId: string;
  members: Member[];
}) {
  const { repository, currentMember } = useAuth();
  const { t } = useLanguage();
  const queryClient = useQueryClient();

  const [closeConfirmOpen, setCloseConfirmOpen] = useState(false);
  const [transferTarget, setTransferTarget] = useState<{
    memberId: string;
    memberName: string;
    direction: 'member_to_fund' | 'fund_to_member';
    suggestedPaisa: number;
  } | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const monthQuery = useQuery({
    queryKey: ['month-data', activeMonthId],
    queryFn: () => repository.getMonthData(activeMonthId),
    enabled: Boolean(currentMember),
  });

  const settingsQuery = useQuery({
    queryKey: ['mess-settings'],
    queryFn: () => repository.getSettings(),
    enabled: Boolean(currentMember),
  });

  const closeMutation = useMutation({
    mutationFn: async (notes?: string) => {
      if (!currentMember) throw new Error('Not signed in');
      return repository.closeMonth(activeMonthId, notes ?? null, currentMember.id);
    },
    onSuccess: async () => {
      setActionError(null);
      setCloseConfirmOpen(false);
      await queryClient.invalidateQueries({ queryKey: ['month-data'] });
      await queryClient.invalidateQueries({ queryKey: ['all-months-summary'] });
    },
    onError: (err) => setActionError(normalizeAppError(err).message),
  });

  const data = monthQuery.data;
  const extraChargesQuery = useQuery({
    queryKey: ['extra-charges', activeMonthId],
    queryFn: () => repository.listExtraCharges(activeMonthId),
    enabled: Boolean(currentMember),
  });
  const isClosed = data?.month.status === 'closed';
  const nextMonthId = shiftMonthId(activeMonthId, 1);

  const report = useMemo(() => {
    if (!data) return null;
    return computeMonthAccounting({
      month: data.month,
      members,
      mealEntries: data.mealEntries,
      guestMealEntries: data.guestMealEntries,
      deposits: data.deposits,
      expenses: data.expenses,
      reimbursements: data.reimbursements,
      otherIncomes: data.otherIncomes,
      settlements: data.settlements,
      extraCharges: extraChargesQuery.data ?? [],
      memberOpeningCreditsPaisa: data.memberOpenings,
      defaultHouseholdRule: settingsQuery.data?.default_household_rule ?? 'equal_active',
    });
  }, [data, members, settingsQuery.data?.default_household_rule, extraChargesQuery.data]);

  const pendingExpensesCount =
    data?.expenses.filter((e) => e.approval_status === 'pending' && !e.is_reversed).length ?? 0;

  const owesFund = (report?.memberSummaries ?? []).filter((m) => m.settlementStatus === 'member_owes_fund');
  const fundOwes = (report?.memberSummaries ?? []).filter((m) => m.settlementStatus === 'fund_owes_member');
  const settled = (report?.memberSummaries ?? []).filter((m) => m.settlementStatus === 'settled');

  const renderMemberAction = (
    m: MemberFinancialSummary,
    direction: 'member_to_fund' | 'fund_to_member',
  ) => (
    <RoleGuard allowed={['admin', 'manager']}>
      {!isClosed && (
        <Button
          size="sm"
          variant="secondary"
          onClick={() =>
            setTransferTarget({
              memberId: m.memberId,
              memberName: m.displayName,
              direction,
              suggestedPaisa: Math.abs(m.netBalancePaisa),
            })
          }
        >
          {t('Settle via Fund', 'ফান্ডের মাধ্যমে নিষ্পত্তি')}
        </Button>
      )}
    </RoleGuard>
  );

  return (
    <div className="space-y-5">
      <PageHeader
        title={t('Monthly Settlement & Closing', 'মাসিক নিষ্পত্তি ও ক্লোজিং')}
        subtitle={`${activeMonthId} · ${t('Central Mess Fund acts as the settlement intermediary', 'সেন্ট্রাল মেস ফান্ডের মাধ্যমে মাসিক হিসাব নিষ্পত্তি')}`}
        badge={
          <Badge tone={isClosed ? 'slate' : 'emerald'}>
            {isClosed ? t('Closed & Locked', 'ক্লোজড ও লক') : t('Open Month', 'চলতি মাস')}
          </Badge>
        }
        actions={
          !isClosed && (
            <RoleGuard allowed={['admin']}>
              <Button
                disabled={pendingExpensesCount > 0}
                onClick={() => setCloseConfirmOpen(true)}
              >
                <Lock className="h-4 w-4" />
                {t('Close Month & Carry Forward', 'মাস ক্লোজ ও ক্যারি ফরওয়ার্ড')}
              </Button>
            </RoleGuard>
          )
        }
      />

      {actionError && <AlertBanner tone="error" title="Closing / settlement failed" description={actionError} />}

      {isClosed && data?.closingSnapshot && (
        <AlertBanner
          tone="success"
          title={`Closed Snapshot Locked (${data.closingSnapshot.closed_at.slice(0, 10)})`}
          description={`Ending Fund Balance ${formatBdt(data.closingSnapshot.fund_closing_paisa)} and unsettled member balances carried forward into ${nextMonthId}.`}
        />
      )}

      {monthQuery.isLoading || !report ? (
        <Card className="p-5">
          <SkeletonRow rows={4} />
        </Card>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-4">
            <StatCard label={t('Live Mill Rate', 'লাইভ মিল রেট')} value={formatBdt(report.liveMillRatePaisa)} />
            <StatCard label={t('Central Fund Balance', 'সেন্ট্রাল ফান্ড ব্যালেন্স')} value={formatBdt(report.fundSummary.currentFundBalancePaisa)} highlighted />
            <StatCard
              label={t('Members Owing Fund', 'মেসে টাকা দেবেন')}
              value={String(owesFund.length)}
              hint={formatBdt(owesFund.reduce((a, b) => a + Math.abs(b.netBalancePaisa), 0))}
            />
            <StatCard
              label={t('Fund Owes Members', 'মেস থেকে পাবেন')}
              value={String(fundOwes.length)}
              hint={formatBdt(fundOwes.reduce((a, b) => a + b.netBalancePaisa, 0))}
            />
          </div>

          {!isClosed && (
            <Card className="p-4">
              <h2 className="mb-2.5 text-sm font-semibold text-slate-900">
                {t('Pre-Close Checklist', 'মাস ক্লোজ করার চেকলিস্ট')}
              </h2>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs">
                  {pendingExpensesCount === 0 ? (
                    <CheckCircle2 className="h-4 w-4 text-emerald-700" />
                  ) : (
                    <AlertTriangle className="h-4 w-4 text-amber-700" />
                  )}
                  <span>
                    {pendingExpensesCount === 0
                      ? t('0 pending member expenses', '০টি অনুমোদন বাকি খরচ')
                      : `${pendingExpensesCount} ${t('pending expense(s) must be resolved', 'টি অনুমোদন বাকি খরচ রয়েছে')}`}
                  </span>
                </div>
                <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs">
                  <CheckCircle2 className="h-4 w-4 text-emerald-700" />
                  <span>{t('Total meal units', 'মোট মিল ইউনিট')}: {report.totalMealUnitsMilli / 1000}</span>
                </div>
                <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs">
                  <Scale className="h-4 w-4 text-teal-700" />
                  <span>
                    {t('Ledger invariant', 'হিসাবের মিল')}:{' '}
                    {report.isBalanced ? t('Exact paisa match', 'পয়সায়-পয়সায় মিল আছে') : t('Pre-meal unallocated food', 'মিলের আগে অবণ্টিত খাবার')}
                  </span>
                </div>
              </div>
            </Card>
          )}

          {/* Three Clear Settlement Buckets */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <Card className="p-4">
              <div className="mb-3 flex items-center justify-between">
                <h2 className="text-sm font-semibold text-rose-800">
                  {t('Member Owes the Central Fund', 'মেম্বাররা মেস ফান্ডে দেবেন')}
                </h2>
                <Badge tone="rose">{owesFund.length}</Badge>
              </div>
              {owesFund.length === 0 ? (
                <p className="text-xs text-slate-500">
                  {t('No members currently owe money to the Central Fund.', 'বর্তমানে কোনো মেম্বারের কাছে টাকা বাকি নেই।')}
                </p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {owesFund.map((m) => (
                    <div key={m.memberId} className="flex items-center justify-between gap-2 py-3 text-sm">
                      <div>
                        <span className="font-semibold text-slate-900">{m.displayName}</span>
                        <span className="block text-xs text-slate-500">
                          {t('Liability', 'খরচ')} {formatBdt(m.totalLiabilityPaisa)} · {t('Guest', 'গেস্ট')} {formatBdt(m.guestFoodLiabilityPaisa)} · HH {formatBdt(m.householdLiabilityPaisa)} · {t('Extra', 'এক্সট্রা')} {formatBdt(m.otherChargesPaisa)}
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono-num font-bold text-rose-700">
                          {t('Pay', 'দিবেন')} {formatBdt(Math.abs(m.netBalancePaisa))}
                        </span>
                        {renderMemberAction(m, 'member_to_fund')}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </Card>

            <Card className="p-4">
              <div className="mb-3 flex items-center justify-between">
                <h2 className="text-sm font-semibold text-emerald-800">
                  {t('Central Fund Owes the Member', 'মেস ফান্ড থেকে মেম্বার পাবেন')}
                </h2>
                <Badge tone="emerald">{fundOwes.length}</Badge>
              </div>
              {fundOwes.length === 0 ? (
                <p className="text-xs text-slate-500">
                  {t('Central Fund does not owe any member.', 'কোনো মেম্বারের মেস ফান্ড থেকে পাওনা নেই।')}
                </p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {fundOwes.map((m) => (
                    <div key={m.memberId} className="flex items-center justify-between gap-2 py-3 text-sm">
                      <div>
                        <span className="font-semibold text-slate-900">{m.displayName}</span>
                        <span className="block text-xs text-slate-500">
                          {t('Deposits', 'জমা')} {formatBdt(m.depositsPaisa)} · {t('Unpaid reimb', 'বকেয়া রিইম্বার্সমেন্ট')} {formatBdt(m.unpaidReimbursementPaisa)}
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono-num font-bold text-emerald-700">
                          {t('Receive', 'পাবেন')} {formatBdt(m.netBalancePaisa)}
                        </span>
                        {renderMemberAction(m, 'fund_to_member')}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          </div>

          <Card className="p-4">
            <div className="mb-2 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900">
                {t('Settled Members (৳0.00)', 'হিসাব সমান মেম্বার (৳0.00)')}
              </h2>
              <Badge tone="slate">{settled.length}</Badge>
            </div>
            {settled.length === 0 ? (
              <p className="text-xs text-slate-500">
                {t('No members are at exact ৳0.00 balance yet.', 'এখনো কোনো মেম্বারের ব্যালেন্স ০.০০ টাকায় সমান হয়নি।')}
              </p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {settled.map((m) => (
                  <div
                    key={m.memberId}
                    className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs"
                  >
                    <span className="font-semibold text-slate-800">{m.displayName}</span>
                    <CurrencyText paisa={0} />
                  </div>
                ))}
              </div>
            )}
          </Card>
        </>
      )}

      <SettlementTransferModal
        target={transferTarget}
        postingMonthId={activeMonthId}
        sourceMonthId={activeMonthId}
        onClose={() => setTransferTarget(null)}
      />

      <ConfirmDialog
        open={closeConfirmOpen}
        title={`Close Month ${activeMonthId}?`}
        description={`Freezes the monthly closing snapshot, locks ${activeMonthId} against direct edits, and automatically carries unsettled member & fund balances forward into ${nextMonthId}.`}
        confirmLabel="Close Month & Carry Forward"
        variant="primary"
        requireReason
        reasonLabel="Closing Note (Optional/Audit)"
        loading={closeMutation.isPending}
        onCancel={() => setCloseConfirmOpen(false)}
        onConfirm={(note) => closeMutation.mutate(note)}
      />
    </div>
  );
}
