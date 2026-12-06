import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { Ban, Landmark, Plus, Search } from 'lucide-react';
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
  Tabs,
} from '@/components/ui/Primitives';
import { ResponsiveTable } from '@/components/ui/ResponsiveTable';
import { computeMonthAccounting } from '@/lib/accounting';
import { normalizeAppError } from '@/lib/errors';
import { formatBdt, parseBdtToPaisa } from '@/lib/money';
import type { FundOtherIncome, Member } from '@/types/domain';

const otherIncomeSchema = z.object({
  source_label: z.string().trim().min(2, 'Source label is required'),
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
  income_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Valid date required'),
  note: z.string().trim(),
});

type OtherIncomeValues = z.infer<typeof otherIncomeSchema>;

export function CentralFundPage({
  activeMonthId,
  members,
}: {
  activeMonthId: string;
  members: Member[];
}) {
  const { repository, currentMember } = useAuth();
  const { t } = useLanguage();
  const queryClient = useQueryClient();

  const [tab, setTab] = useState<'ledger' | 'income'>('ledger');
  const [search, setSearch] = useState('');
  const [directionFilter, setDirectionFilter] = useState<'all' | 'inflow' | 'outflow'>('all');
  const [incomeModalOpen, setIncomeModalOpen] = useState(false);
  const [reverseIncomeTarget, setReverseIncomeTarget] = useState<FundOtherIncome | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [idempotencyKey, setIdempotencyKey] = useState(() => crypto.randomUUID());

  const monthQuery = useQuery({
    queryKey: ['month-data', activeMonthId],
    queryFn: () => repository.getMonthData(activeMonthId),
    enabled: Boolean(currentMember),
  });

  const extraChargesQuery = useQuery({
    queryKey: ['extra-charges', activeMonthId],
    queryFn: () => repository.listExtraCharges(activeMonthId),
    enabled: Boolean(currentMember),
  });

  const data = monthQuery.data;
  const isClosed = data?.month.status === 'closed';

  const accounting = useMemo(() => {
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
      extraCharges: extraChargesQuery.data ?? [],
    });
  }, [data, members, extraChargesQuery.data]);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<OtherIncomeValues>({
    resolver: zodResolver(otherIncomeSchema),
    defaultValues: {
      source_label: '',
      amount_bdt: '',
      income_date: new Date().toISOString().slice(0, 10).startsWith(activeMonthId)
        ? new Date().toISOString().slice(0, 10)
        : `${activeMonthId}-01`,
      note: '',
    },
  });

  const onRecordIncome = async (values: OtherIncomeValues) => {
    if (!currentMember) return;
    setActionError(null);
    try {
      await repository.recordOtherIncome(
        {
          idempotency_key: idempotencyKey,
          amount_paisa: parseBdtToPaisa(values.amount_bdt),
          income_at: `${values.income_date}T12:00:00.000Z`,
          source_label: values.source_label,
          note: values.note || null,
        },
        currentMember.id,
      );
      setIdempotencyKey(crypto.randomUUID());
      reset();
      setIncomeModalOpen(false);
      await queryClient.invalidateQueries({ queryKey: ['month-data', activeMonthId] });
    } catch (err) {
      setActionError(normalizeAppError(err).message);
    }
  };

  const reverseIncomeMutation = useMutation({
    mutationFn: async (vars: { id: string; reason: string }) => {
      if (!currentMember) throw new Error('Not signed in');
      return repository.reverseOtherIncome(vars.id, vars.reason, currentMember.id);
    },
    onSuccess: async () => {
      setActionError(null);
      setReverseIncomeTarget(null);
      await queryClient.invalidateQueries({ queryKey: ['month-data', activeMonthId] });
    },
    onError: (err) => setActionError(normalizeAppError(err).message),
  });

  const filteredLedger = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (data?.fundLedgerEntries ?? []).filter((entry) => {
      if (directionFilter !== 'all' && entry.direction !== directionFilter) return false;
      if (!q) return true;
      return (
        entry.entry_type.toLowerCase().includes(q) ||
        (entry.note?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [data?.fundLedgerEntries, search, directionFilter]);

  const fund = accounting?.fundSummary;

  return (
    <div className="space-y-5">
      <PageHeader
        title={t('Central Mess Fund', 'সেন্ট্রাল মেস ফান্ড')}
        subtitle={`${activeMonthId} · ${t('Cash-on-hand ledger strictly separate from individual member balances', 'হাতে থাকা নগদ টাকার হিসাব (মেম্বার ব্যালেন্স থেকে আলাদা)')}`}
        badge={
          <Badge tone={isClosed ? 'slate' : 'emerald'}>
            {isClosed ? t('Month Closed', 'মাস ক্লোজড') : t('Open Month', 'চলতি মাস')}
          </Badge>
        }
        actions={
          !isClosed && (
            <RoleGuard allowed={['admin', 'manager']}>
              <Button
                onClick={() => {
                  setIdempotencyKey(crypto.randomUUID());
                  setIncomeModalOpen(true);
                }}
              >
                <Plus className="h-4 w-4" />
                {t('Record Other Income', 'অন্যান্য আয় যোগ করুন')}
              </Button>
            </RoleGuard>
          )
        }
      />

      {actionError && <AlertBanner tone="error" title="Fund operation failed" description={actionError} />}

      {fund && (
        <>
          <Card className="border-teal-200 bg-teal-50/40 p-4 dark:border-teal-500/30 dark:bg-teal-950/40">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs font-medium text-teal-950 dark:text-teal-100">
                <Landmark className="h-4 w-4 text-teal-700 dark:text-teal-400" />
                <span>
                  Opening ({formatBdt(fund.openingBalancePaisa)}) + Deposits (
                  {formatBdt(fund.totalDepositsPaisa)}) + Other Income (
                  {formatBdt(fund.totalOtherIncomePaisa)}) − Fund-Paid Expenses (
                  {formatBdt(fund.fundPaidExpensesPaisa)}) − Reimbursements Paid (
                  {formatBdt(fund.reimbursementsPaidPaisa)})
                </span>
              </div>
              <span className="font-mono-num text-lg font-bold text-teal-900 dark:text-teal-300">
                Available: {formatBdt(fund.currentFundBalancePaisa)}
              </span>
            </div>
          </Card>

          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
            <StatCard label={t('Opening Balance', 'শুরুর ব্যালেন্স')} value={formatBdt(fund.openingBalancePaisa)} />
            <StatCard label={t('Total Deposits', 'মোট জমা')} value={formatBdt(fund.totalDepositsPaisa)} />
            <StatCard label={t('Other Income', 'অন্যান্য আয়')} value={formatBdt(fund.totalOtherIncomePaisa)} />
            <StatCard
              label={t('Total Expenses', 'মোট খরচ')}
              value={formatBdt(accounting.totalExpensesPaisa)}
              hint={`${t('Fund-paid', 'ফান্ড থেকে')}: ${formatBdt(fund.fundPaidExpensesPaisa)}`}
            />
            <StatCard label={t('Reimbursements Paid', 'ফেরত প্রদান')} value={formatBdt(fund.reimbursementsPaidPaisa)} />
            <StatCard
              label={t('Available Balance', 'বর্তমান ব্যালেন্স')}
              value={formatBdt(fund.currentFundBalancePaisa)}
              highlighted
            />
          </div>
        </>
      )}

      <Tabs
        value={tab}
        onChange={setTab}
        items={[
          { id: 'ledger', label: t('Fund Cash Ledger', 'ফান্ড ক্যাশ খাতা'), count: data?.fundLedgerEntries.length ?? 0 },
          { id: 'income', label: 'Other Income Entries', count: data?.otherIncomes.length ?? 0 },
        ]}
      />

      <Card className="space-y-4 p-4">
        {tab === 'ledger' ? (
          <>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="relative w-full sm:max-w-xs">
                <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search ledger type or note..."
                  className="w-full rounded-lg border border-slate-300 py-1.5 pr-3 pl-9 text-sm"
                />
              </div>
              <div className="flex gap-1 rounded-lg border border-slate-200 bg-slate-50 p-1">
                {(['all', 'inflow', 'outflow'] as const).map((dir) => (
                  <button
                    key={dir}
                    type="button"
                    onClick={() => setDirectionFilter(dir)}
                    className={`rounded-md px-3 py-1 text-xs font-medium capitalize ${
                      directionFilter === dir ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'
                    }`}
                  >
                    {dir}
                  </button>
                ))}
              </div>
            </div>

            {monthQuery.isLoading ? (
              <SkeletonRow rows={4} />
            ) : (
              <ResponsiveTable
                rows={filteredLedger}
                keyExtractor={(r) => r.id}
                emptyState={
                  <EmptyState
                    icon={<Landmark className="h-5 w-5" />}
                    title="No fund transactions yet"
                    description="Member deposits, fund-paid expenses, and reimbursement payouts appear here atomically."
                  />
                }
                columns={[
                  {
                    key: 'date',
                    header: 'Occurred',
                    render: (r) => <span className="font-mono-num text-xs text-slate-600">{r.occurred_at.slice(0, 10)}</span>,
                  },
                  {
                    key: 'type',
                    header: 'Entry Type',
                    render: (r) => <span className="font-medium text-slate-800">{r.entry_type}</span>,
                  },
                  {
                    key: 'note',
                    header: 'Note / Reference',
                    render: (r) => <span className="text-xs text-slate-500">{r.note ?? '—'}</span>,
                  },
                  {
                    key: 'dir',
                    header: 'Flow',
                    render: (r) => (
                      <Badge tone={r.direction === 'inflow' ? 'emerald' : 'rose'}>{r.direction}</Badge>
                    ),
                  },
                  {
                    key: 'amount',
                    header: 'Cash Change',
                    align: 'right',
                    render: (r) => (
                      <CurrencyText
                        paisa={r.direction === 'inflow' ? r.amount_paisa : -r.amount_paisa}
                        colorSemantic
                      />
                    ),
                  },
                ]}
              />
            )}
          </>
        ) : (
          <ResponsiveTable
            rows={data?.otherIncomes ?? []}
            keyExtractor={(o) => o.id}
            emptyState={
              <EmptyState
                icon={<Landmark className="h-5 w-5" />}
                title="No other fund income"
                description="Miscellaneous mess inflows (e.g., container refunds) appear here."
              />
            }
            columns={[
              {
                key: 'code',
                header: 'Code & Date',
                render: (o) => (
                  <div>
                    <span className="font-mono-num text-xs font-semibold">{o.income_code}</span>
                    <span className="block text-xs text-slate-500">{o.income_at.slice(0, 10)}</span>
                  </div>
                ),
              },
              { key: 'source', header: 'Source', render: (o) => o.source_label },
              { key: 'note', header: 'Note', render: (o) => <span className="text-xs text-slate-500">{o.note ?? '—'}</span> },
              {
                key: 'status',
                header: 'Status',
                render: (o) => (
                  <Badge tone={o.is_reversed ? 'rose' : 'emerald'}>
                    {o.is_reversed ? 'Reversed' : 'Posted'}
                  </Badge>
                ),
              },
              {
                key: 'amount',
                header: 'Amount',
                align: 'right',
                render: (o) => <CurrencyText paisa={o.amount_paisa} />,
              },
              {
                key: 'act',
                header: 'Actions',
                align: 'right',
                render: (o) =>
                  !isClosed &&
                  !o.is_reversed && (
                    <RoleGuard allowed={['admin', 'manager']}>
                      <button
                        type="button"
                        aria-label={`Reverse income ${o.income_code}`}
                        onClick={() => setReverseIncomeTarget(o)}
                        className="rounded-md p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                      >
                        <Ban className="h-3.5 w-3.5" />
                      </button>
                    </RoleGuard>
                  ),
              },
            ]}
          />
        )}
      </Card>

      <Modal
        open={incomeModalOpen}
        onClose={() => setIncomeModalOpen(false)}
        title="Record Other Central Fund Income"
        description="Adds cash directly to the Central Mess Fund without inflating any member deposit."
      >
        <form onSubmit={handleSubmit(onRecordIncome)} className="space-y-4">
          <FieldLabel htmlFor="inc-source" label="Income Source" required error={errors.source_label?.message}>
            <input
              id="inc-source"
              {...register('source_label')}
              placeholder="e.g., Empty oil bottle refund"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </FieldLabel>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <FieldLabel htmlFor="inc-amt" label="Amount (BDT)" required error={errors.amount_bdt?.message}>
              <input
                id="inc-amt"
                {...register('amount_bdt')}
                placeholder="100.00"
                className="font-mono-num w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </FieldLabel>
            <FieldLabel htmlFor="inc-date" label="Date" required error={errors.income_date?.message}>
              <input
                id="inc-date"
                type="date"
                {...register('income_date')}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </FieldLabel>
          </div>
          <FieldLabel htmlFor="inc-note" label="Note">
            <input
              id="inc-note"
              {...register('note')}
              placeholder="Optional note"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </FieldLabel>
          <div className="flex justify-end gap-2 border-t border-slate-200 pt-4">
            <Button type="button" variant="secondary" onClick={() => setIncomeModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={isSubmitting}>
              Record Income
            </Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(reverseIncomeTarget)}
        title={`Reverse Other Income: ${reverseIncomeTarget?.income_code ?? ''}`}
        description="Posts an inverse cash outflow entry to the Central Fund ledger while preserving audit history."
        confirmLabel="Confirm Reversal"
        requireReason
        loading={reverseIncomeMutation.isPending}
        onCancel={() => setReverseIncomeTarget(null)}
        onConfirm={(reason) =>
          reverseIncomeTarget &&
          reason &&
          reverseIncomeMutation.mutate({ id: reverseIncomeTarget.id, reason })
        }
      />
    </div>
  );
}
