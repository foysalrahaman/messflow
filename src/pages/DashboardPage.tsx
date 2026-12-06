import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowDownLeft,
  ArrowUpRight,
  CalendarDays,
  Check,
  Clock,
  Landmark,
  Plus,
  Receipt,
  TrendingUp,
  UserPlus,
  Wallet,
  X,
} from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { useLanguage } from '@/contexts/LanguageContext';
import { normalizeAppError } from '@/lib/errors';
import { autoEvaluateInlineEquals, parseExpenseItemLines } from '@/pages/ExpensesPage';
import {
  AlertBanner,
  Badge,
  Button,
  Card,
  CurrencyText,
  EmptyState,
  FieldLabel,
  MemberAvatar,
  Modal,
  SkeletonRow,
  StatCard,
} from '@/components/ui/Primitives';
import { ResponsiveTable } from '@/components/ui/ResponsiveTable';
import { computeMonthAccounting, type MemberFinancialSummary } from '@/lib/accounting';
import { formatMonthLabel, getMonthDates, shiftMonthId } from '@/lib/calendar';
import { formatBdt, formatMealUnits, parseBdtToPaisa } from '@/lib/money';
import type { ExpenseCategory, MealSlot, Member, PaymentMethod, PaymentSource } from '@/types/domain';

function settlementBadge(status: MemberFinancialSummary['settlementStatus']) {
  if (status === 'member_owes_fund') return <Badge tone="rose">Owes Fund</Badge>;
  if (status === 'fund_owes_member') return <Badge tone="emerald">Fund Owes</Badge>;
  return <Badge tone="slate">Settled</Badge>;
}

function getTimeGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

export function DashboardPage({
  activeMonthId,
  members,
}: {
  activeMonthId: string;
  members: Member[];
}) {
  const { repository, currentMember } = useAuth();
  const { t } = useLanguage();
  const queryClient = useQueryClient();
  const memberById = useMemo(() => new Map(members.map((m) => [m.id, m])), [members]);
  const [editingTarget, setEditingTarget] = useState(false);
  const [targetInput, setTargetInput] = useState('');
  const [depositModalOpen, setDepositModalOpen] = useState(false);
  const [depMemberId, setDepMemberId] = useState('');
  const [depAmount, setDepAmount] = useState('');
  const [depDate, setDepDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [depMethod, setDepMethod] = useState<PaymentMethod>('cash');
  const [depRef, setDepRef] = useState('');
  const [depNote, setDepNote] = useState('');
  const [depError, setDepError] = useState<string | null>(null);
  const [expenseModalOpen, setExpenseModalOpen] = useState(false);
  const [expTitle, setExpTitle] = useState('');
  const [expNotes, setExpNotes] = useState('');
  const [expAmount, setExpAmount] = useState('');
  const [expDate, setExpDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [expCategory, setExpCategory] = useState<ExpenseCategory>('food_market');
  const [expSource, setExpSource] = useState<PaymentSource>('central_fund');
  const [expPaidBy, setExpPaidBy] = useState('');
  const [expError, setExpError] = useState<string | null>(null);
  const [monthWelcomeOpen, setMonthWelcomeOpen] = useState(false);
  const [welcomeTargetInput, setWelcomeTargetInput] = useState('');
  const [analyticsMemberId, setAnalyticsMemberId] = useState<string>('');
  const [approvalError, setApprovalError] = useState<string | null>(null);
  const prevMonthRef = useRef(activeMonthId);

  const invalidateFinanceAndNotifs = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['month-data', activeMonthId] }),
      queryClient.invalidateQueries({ queryKey: ['all-months-summary'] }),
      queryClient.invalidateQueries({ queryKey: ['header-fb-notifications'] }),
      queryClient.invalidateQueries({ queryKey: ['comm-unread-count'] }),
      queryClient.invalidateQueries({ queryKey: ['header-chat-preview'] }),
    ]);
  };

  const approveDepositMutation = useMutation({
    mutationFn: async (vars: { id: string; approve: boolean; reason?: string | null }) => {
      if (!currentMember) throw new Error('Not signed in');
      return repository.approveDeposit(vars.id, vars.approve, currentMember.id, vars.reason);
    },
    onSuccess: async () => {
      setApprovalError(null);
      await invalidateFinanceAndNotifs();
    },
    onError: (err) => setApprovalError(normalizeAppError(err).message),
  });

  const approveExpenseMutation = useMutation({
    mutationFn: async (vars: { id: string; approve: boolean; reason?: string | null }) => {
      if (!currentMember) throw new Error('Not signed in');
      return repository.approveExpense(vars.id, vars.approve, currentMember.id, vars.reason);
    },
    onSuccess: async () => {
      setApprovalError(null);
      await invalidateFinanceAndNotifs();
    },
    onError: (err) => setApprovalError(normalizeAppError(err).message),
  });

  const depositMutation = useMutation({
    mutationFn: async () => {
      if (!currentMember) throw new Error('Not signed in');
      const memberId = depMemberId || members[0]?.id;
      if (!memberId) throw new Error('Select a member');
      const paisa = parseBdtToPaisa(depAmount);
      if (paisa <= 0) throw new Error('Enter a positive amount');
      return repository.recordDeposit(
        {
          idempotency_key: crypto.randomUUID(),
          member_id: memberId,
          amount_paisa: paisa,
          deposit_at: `${depDate}T12:00:00.000Z`,
          payment_method: depMethod,
          reference_code: depRef.trim() || null,
          reference_note: depNote.trim() || null,
        },
        currentMember.id,
      );
    },
    onSuccess: async () => {
      setDepError(null);
      setDepAmount('');
      setDepRef('');
      setDepNote('');
      setDepositModalOpen(false);
      await queryClient.invalidateQueries({ queryKey: ['month-data', activeMonthId] });
      await queryClient.invalidateQueries({ queryKey: ['all-months-summary'] });
    },
    onError: (err) => setDepError(err instanceof Error ? err.message : 'Failed to record deposit'),
  });

  const expenseMutation = useMutation({
    mutationFn: async () => {
      if (!currentMember) throw new Error('Not signed in');
      if (expTitle.trim().length < 2) throw new Error('Title is required');
      const paisa = parseBdtToPaisa(expAmount);
      if (paisa <= 0) throw new Error('Enter a positive amount');
      if (expSource === 'personal_member' && !(expPaidBy || currentMember.id)) {
        throw new Error('Select who paid');
      }
      return repository.recordExpense(
        {
          idempotency_key: crypto.randomUUID(),
          expense_date: expDate,
          category: expCategory,
          description: expTitle.trim(),
          notes: expNotes.trim() || null,
          amount_paisa: paisa,
          payment_source: expSource,
          paid_by_member_id: expSource === 'personal_member' ? (expPaidBy || currentMember.id) : null,
          allocation_rule: expCategory === 'food_market' ? 'meal_rate' : householdRule,
          receipt_path: null,
        },
        currentMember.id,
      );
    },
    onSuccess: async () => {
      setExpError(null);
      setExpTitle('');
      setExpNotes('');
      setExpAmount('');
      setExpenseModalOpen(false);
      await queryClient.invalidateQueries({ queryKey: ['month-data', activeMonthId] });
      await queryClient.invalidateQueries({ queryKey: ['all-months-summary'] });
    },
    onError: (err) => setExpError(err instanceof Error ? err.message : 'Failed to record expense'),
  });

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

  const allMonthsQuery = useQuery({
    queryKey: ['all-months-summary'],
    queryFn: () => repository.getAllMonthsSummaryData(),
    enabled: Boolean(currentMember),
  });

  const extraChargesQuery = useQuery({
    queryKey: ['extra-charges', activeMonthId],
    queryFn: () => repository.listExtraCharges(activeMonthId),
    enabled: Boolean(currentMember),
  });

  const [analyticsMode, setAnalyticsMode] = useState<'spend' | 'meals' | 'rate'>('spend');
  const [selectedDayIso, setSelectedDayIso] = useState<string | null>(null);
  const [txSort, setTxSort] = useState<'date_desc' | 'date_asc' | 'amount_desc' | 'amount_asc'>('date_desc');

  const data = monthQuery.data;
  const isMonthClosed = data?.month.status === 'closed';
  const householdRule = settingsQuery.data?.default_household_rule ?? 'equal_active';
  const targetRatePaisa = settingsQuery.data?.target_meal_rate_paisa ?? null;

  const canEditMemberMeals = (memberId: string): boolean => {
    if (!currentMember || isMonthClosed) return false;
    if (currentMember.role === 'admin' || currentMember.role === 'manager') return true;
    if (currentMember.role === 'member') {
      const selfEditAllowed = settingsQuery.data?.member_self_meal_edit ?? true;
      return selfEditAllowed && currentMember.id === memberId;
    }
    return false;
  };

  useEffect(() => {
    if (prevMonthRef.current !== activeMonthId) {
      prevMonthRef.current = activeMonthId;
      setWelcomeTargetInput(targetRatePaisa ? (targetRatePaisa / 100).toFixed(0) : '');
      setMonthWelcomeOpen(true);
    }
  }, [activeMonthId, targetRatePaisa]);

  const [mealSaveError, setMealSaveError] = useState<string | null>(null);

  const todayMealMutation = useMutation({
    mutationFn: async (vars: { memberId: string; slot: MealSlot; isActive: boolean }) => {
      if (!currentMember) throw new Error('Not signed in');
      return repository.setMealEntry(
        todayIso,
        vars.memberId,
        vars.slot,
        vars.isActive,
        currentMember.id,
      );
    },
    onSuccess: async () => {
      setMealSaveError(null);
      await queryClient.invalidateQueries({ queryKey: ['month-data', activeMonthId] });
      await queryClient.invalidateQueries({ queryKey: ['all-months-summary'] });
    },
    onError: (err) => setMealSaveError(err instanceof Error ? err.message : 'Failed to update meal'),
  });

  const targetMutation = useMutation({
    mutationFn: async (nextTargetPaisa: number | null) => {
      if (!currentMember || !settingsQuery.data) return;
      const s = settingsQuery.data;
      return repository.updateSettings(
        {
          mess_name: s.mess_name,
          breakfast_units_milli: s.breakfast_units_milli,
          lunch_units_milli: s.lunch_units_milli,
          dinner_units_milli: s.dinner_units_milli,
          default_household_rule: s.default_household_rule,
          member_self_meal_edit: s.member_self_meal_edit,
          target_meal_rate_paisa: nextTargetPaisa,
          google_sheet_id: s.google_sheet_id,
        },
        currentMember.id,
      );
    },
    onSuccess: async () => {
      setEditingTarget(false);
      await queryClient.invalidateQueries({ queryKey: ['mess-settings'] });
    },
  });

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
      defaultHouseholdRule: householdRule,
    });
  }, [data, members, householdRule, extraChargesQuery.data]);

  const trends = useMemo(() => {
    const all = allMonthsQuery.data;
    if (!all) return [];
    return all.months
      .slice()
      .sort((a, b) => a.id.localeCompare(b.id))
      .slice(-6)
      .map((m) => {
        const r = computeMonthAccounting({
          month: m,
          members,
          mealEntries: all.mealEntries,
          guestMealEntries: all.guestMealEntries,
          deposits: all.deposits,
          expenses: all.expenses,
          reimbursements: all.reimbursements,
          otherIncomes: all.otherIncomes,
          settlements: all.settlements,
          memberOpeningCreditsPaisa: all.memberOpeningsByMonth[m.id],
          defaultHouseholdRule: householdRule,
        });
        return {
          monthId: m.id,
          shortLabel: formatMonthLabel(m.id).slice(0, 3),
          label: formatMonthLabel(m.id),
          millRatePaisa: r.liveMillRatePaisa,
          totalExpensesPaisa: r.totalExpensesPaisa,
        };
      });
  }, [allMonthsQuery.data, members, householdRule]);

  const priorMonthId = shiftMonthId(activeMonthId, -1);
  const priorTrend = trends.find((t) => t.monthId === priorMonthId);
  const millRateDeltaText = useMemo(() => {
    if (!report || !priorTrend || priorTrend.millRatePaisa === 0 || report.liveMillRatePaisa === 0) {
      return undefined;
    }
    const diff = report.liveMillRatePaisa - priorTrend.millRatePaisa;
    const pct = ((diff * 100) / priorTrend.millRatePaisa).toFixed(1);
    return `${diff >= 0 ? '+' : ''}${pct}%`;
  }, [report, priorTrend]);

  const todayIso = new Date().toISOString().slice(0, 10);

  const dailyAnalytics = useMemo(() => {
    const days = getMonthDates(activeMonthId);
    if (!data) return [];

    let cumFoodPaisa = 0;
    let cumUnitsMilli = 0;

    return days.map((day) => {
      const dayExpenses = data.expenses.filter(
        (e) => e.expense_date === day.date && !e.is_reversed && e.approval_status === 'approved',
      );
      const spendPaisa = dayExpenses.reduce((acc, e) => acc + e.amount_paisa, 0);
      const foodPaisa = dayExpenses
        .filter((e) => e.is_food_eligible)
        .reduce((acc, e) => acc + e.amount_paisa, 0);

      const depositPaisa = data.deposits
        .filter(
          (d) =>
            d.deposit_at.slice(0, 10) === day.date &&
            !d.is_reversed &&
            (d.approval_status ?? 'approved') === 'approved',
        )
        .reduce((acc, d) => acc + d.amount_paisa, 0);

      const regularUnitsMilli = data.mealEntries
        .filter((m) => m.meal_date === day.date && m.is_active)
        .reduce((acc, m) => acc + m.units_milli, 0);

      const guestUnitsMilli = data.guestMealEntries
        .filter((g) => g.meal_date === day.date && !g.is_voided)
        .reduce((acc, g) => acc + g.units_milli, 0);

      const totalUnitsMilli = regularUnitsMilli + guestUnitsMilli;
      cumFoodPaisa += foodPaisa;
      cumUnitsMilli += totalUnitsMilli;

      const runningMillRatePaisa =
        cumUnitsMilli > 0 ? Math.round((cumFoodPaisa * 1000) / cumUnitsMilli) : 0;

      return {
        ...day,
        spendPaisa,
        foodPaisa,
        depositPaisa,
        regularUnitsMilli,
        guestUnitsMilli,
        totalUnitsMilli,
        runningMillRatePaisa,
      };
    });
  }, [activeMonthId, data]);

  const activeDayRow = useMemo(() => {
    if (dailyAnalytics.length === 0) return null;
    if (selectedDayIso) {
      const explicit = dailyAnalytics.find((d) => d.date === selectedDayIso);
      if (explicit) return explicit;
    }
    const todayMatch = dailyAnalytics.find((d) => d.date === todayIso);
    if (todayMatch) return todayMatch;
    const latestActive = [...dailyAnalytics]
      .reverse()
      .find((d) => d.spendPaisa > 0 || d.totalUnitsMilli > 0 || d.depositPaisa > 0);
    return latestActive ?? dailyAnalytics[0];
  }, [dailyAnalytics, selectedDayIso, todayIso]);

  const maxDailySpend = Math.max(1, ...dailyAnalytics.map((d) => d.spendPaisa));
  const maxDailyMeals = Math.max(1, ...dailyAnalytics.map((d) => d.totalUnitsMilli));
  const maxDailyRate = Math.max(1, ...dailyAnalytics.map((d) => d.runningMillRatePaisa));
  const todayMealsSummary = useMemo(() => {
    if (!data) return { rows: [], guestUnitsMilli: 0, regularUnitsMilli: 0 };
    const activeMembers = members.filter((m) => m.is_active);
    let regularUnitsMilli = 0;
    const rows = activeMembers.map((m) => {
      const bEntry = data.mealEntries.find(
        (e) => e.member_id === m.id && e.meal_date === todayIso && e.meal_slot === 'breakfast' && e.is_active,
      );
      const lEntry = data.mealEntries.find(
        (e) => e.member_id === m.id && e.meal_date === todayIso && e.meal_slot === 'lunch' && e.is_active,
      );
      const dEntry = data.mealEntries.find(
        (e) => e.member_id === m.id && e.meal_date === todayIso && e.meal_slot === 'dinner' && e.is_active,
      );
      const unitsMilli =
        (bEntry?.units_milli ?? 0) + (lEntry?.units_milli ?? 0) + (dEntry?.units_milli ?? 0);
      regularUnitsMilli += unitsMilli;
      return {
        member: m,
        b: Boolean(bEntry),
        l: Boolean(lEntry),
        d: Boolean(dEntry),
        unitsMilli,
      };
    });
    const guestUnitsMilli = data.guestMealEntries
      .filter((g) => g.meal_date === todayIso && !g.is_voided)
      .reduce((acc, g) => acc + g.units_milli, 0);
    return { rows, guestUnitsMilli, regularUnitsMilli };
  }, [data, members, todayIso]);

  const recentTransactions = useMemo(() => {
    if (!data) return [];
    const memberName = new Map(members.map((m) => [m.id, m.display_name]));
    type TxItem = {
      id: string;
      date: string;
      title: string;
      subtitle: string;
      amountPaisa: number;
      kind: 'inflow' | 'outflow';
    };
    const list: TxItem[] = [];

    for (const d of data.deposits.filter((x) => !x.is_reversed && (x.approval_status ?? 'approved') === 'approved')) {
      list.push({
        id: `d-${d.id}`,
        date: d.deposit_at,
        title: `Deposit · ${memberName.get(d.member_id) ?? 'Member'}`,
        subtitle: `${d.transaction_code} · ${d.payment_method}`,
        amountPaisa: d.amount_paisa,
        kind: 'inflow',
      });
    }
    for (const e of data.expenses.filter((x) => !x.is_reversed && x.approval_status === 'approved')) {
      list.push({
        id: `e-${e.id}`,
        date: `${e.expense_date}T12:00:00Z`,
        title: e.description,
        subtitle: `${e.expense_code} · ${
          e.payment_source === 'central_fund'
            ? 'Mess Fund'
            : `${memberName.get(e.paid_by_member_id ?? '') ?? 'Member'} (Personal)`
        }`,
        amountPaisa: -e.amount_paisa,
        kind: 'outflow',
      });
    }
    for (const r of data.reimbursements.filter((x) => !x.is_reversed)) {
      list.push({
        id: `r-${r.id}`,
        date: r.payout_at,
        title: `Reimbursement · ${memberName.get(r.member_id) ?? 'Member'}`,
        subtitle: `${r.payout_code} · ${r.payment_method}`,
        amountPaisa: -r.amount_paisa,
        kind: 'outflow',
      });
    }
    for (const s of data.settlements.filter((x) => !x.is_reversed)) {
      list.push({
        id: `s-${s.id}`,
        date: s.settled_at,
        title: `Settlement · ${memberName.get(s.member_id) ?? 'Member'}`,
        subtitle: `${s.settlement_code} · ${s.direction}`,
        amountPaisa: s.direction === 'member_to_fund' ? s.amount_paisa : -s.amount_paisa,
        kind: s.direction === 'member_to_fund' ? 'inflow' : 'outflow',
      });
    }

    return list
      .sort((a, b) => {
        if (txSort === 'date_asc') return a.date.localeCompare(b.date);
        if (txSort === 'amount_desc') return Math.abs(b.amountPaisa) - Math.abs(a.amountPaisa);
        if (txSort === 'amount_asc') return Math.abs(a.amountPaisa) - Math.abs(b.amountPaisa);
        return b.date.localeCompare(a.date);
      })
      .slice(0, 50);
  }, [data, members, txSort]);

  return (
    <div className="space-y-5">
      {/* Greeting & Quick Action Bar */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl font-bold tracking-tight text-[#151438]">
              {getTimeGreeting()},{' '}
              <span className="text-[#6d00ff]">{currentMember?.display_name ?? 'Member'}</span>
            </h1>
            {data && (
              <Badge tone={data.month.status === 'closed' ? 'slate' : 'emerald'}>
                {data.month.status === 'closed' ? 'Closed Snapshot' : 'Open Month'}
              </Badge>
            )}
          </div>
          <p className="mt-0.5 text-xs font-medium text-slate-500">
            {formatMonthLabel(activeMonthId)} · Real-time mess overview
          </p>
        </div>

        <div className="grid grid-cols-3 gap-2 sm:flex sm:flex-wrap sm:items-center">
          {currentMember?.role === 'admin' && (
            <button
              type="button"
              onClick={() => {
                setDepMemberId(members[0]?.id ?? '');
                setDepError(null);
                setDepositModalOpen(true);
              }}
              className="inline-flex min-h-9 items-center justify-center gap-1 rounded-xl border border-emerald-200 bg-emerald-50 px-2 py-2 text-[11px] font-semibold whitespace-nowrap text-emerald-800 shadow-2xs transition-colors hover:bg-emerald-100 sm:gap-1.5 sm:px-3.5 sm:text-xs"
            >
              <Wallet className="h-3.5 w-3.5 shrink-0" />
              <span>Deposit</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              const today = new Date().toISOString().slice(0, 10);
              setExpDate(today.startsWith(activeMonthId) ? today : `${activeMonthId}-01`);
              setExpPaidBy(currentMember?.id ?? members[0]?.id ?? '');
              setExpError(null);
              setExpenseModalOpen(true);
            }}
            className="inline-flex min-h-9 items-center justify-center gap-1 rounded-xl border border-slate-200 bg-white px-2 py-2 text-[11px] font-semibold whitespace-nowrap text-slate-700 shadow-2xs transition-colors hover:bg-slate-50 sm:gap-1.5 sm:px-3.5 sm:text-xs"
          >
            <Plus className="h-3.5 w-3.5 shrink-0" />
            <span>Expense</span>
          </button>
          <Link
            to="/meals"
            className="inline-flex min-h-9 items-center justify-center gap-1 rounded-xl bg-violet-600 px-2 py-2 text-[11px] font-semibold whitespace-nowrap text-white shadow-xs transition-colors hover:bg-violet-700 sm:gap-1.5 sm:px-3.5 sm:text-xs"
          >
            <CalendarDays className="h-3.5 w-3.5 shrink-0" />
            <span>Meals</span>
          </Link>
        </div>
      </div>

      {monthQuery.isLoading || !report ? (
        <Card className="p-5">
          <SkeletonRow rows={5} />
        </Card>
      ) : (
        <>
          {report.hasZeroMeals && report.eligibleFoodExpensePaisa > 0 && (
            <AlertBanner
              tone="warning"
              title="No meals recorded yet for this month"
              description={`Live Mill Rate is safely guarded at ৳0.00. ${formatBdt(report.eligibleFoodExpensePaisa)} in food expenses will divide across meals once meals are added.`}
            />
          )}

          {currentMember?.role === 'admin' &&
            (() => {
              const pendingDeps = (monthQuery.data?.deposits ?? []).filter(
                (d) => !d.is_reversed && (d.approval_status ?? 'approved') === 'pending',
              );
              const pendingExps = (monthQuery.data?.expenses ?? []).filter(
                (e) => !e.is_reversed && e.approval_status === 'pending',
              );
              if (pendingDeps.length === 0 && pendingExps.length === 0) return null;
              return (
                <Card className="border-amber-200 bg-amber-50/60 p-4 dark:border-amber-900/50 dark:bg-amber-950/20">
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-3">
                    <div className="flex items-center gap-2">
                      <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300">
                        <Clock className="h-4 w-4" />
                      </span>
                      <div>
                        <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                          {t('Admin Approval Center', 'অ্যাডমিন অনুমোদন কেন্দ্র')} (
                          {pendingDeps.length + pendingExps.length})
                        </h2>
                        <p className="text-xs text-slate-500">
                          {t(
                            'Member deposit & expense requests awaiting your review',
                            'সদস্যদের জমা ও খরচের অনুরোধ অনুমোদনের অপেক্ষায়',
                          )}
                        </p>
                      </div>
                    </div>
                  </div>
                  {approvalError && (
                    <div className="mb-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                      {approvalError}
                    </div>
                  )}
                  <div className="space-y-2">
                    {pendingDeps.map((d) => (
                      <div
                        key={`pdep-${d.id}`}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200/80 bg-white px-3 py-2.5 dark:border-slate-700 dark:bg-slate-900"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <Badge tone="emerald">{t('Deposit', 'জমা')}</Badge>
                            <span className="text-xs font-bold text-slate-900 dark:text-slate-100">
                              {memberById.get(d.member_id)?.display_name ?? 'Member'} ·{' '}
                              <span className="font-mono-num text-emerald-700">
                                {formatBdt(d.amount_paisa)}
                              </span>
                            </span>
                          </div>
                          <p className="mt-0.5 text-[11px] text-slate-500">
                            {d.transaction_code} · {d.payment_method} · {d.deposit_at.slice(0, 10)}
                            {d.reference_note ? ` · ${d.reference_note}` : ''}
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <Button
                            size="sm"
                            loading={approveDepositMutation.isPending}
                            onClick={() => approveDepositMutation.mutate({ id: d.id, approve: true })}
                          >
                            <Check className="h-3.5 w-3.5" />
                            {t('Approve', 'অনুমোদন')}
                          </Button>
                          <Button
                            size="sm"
                            variant="danger"
                            loading={approveDepositMutation.isPending}
                            onClick={() => {
                              const reason = window.prompt(
                                t('Optional rejection reason:', 'বাতিলের কারণ (ঐচ্ছিক):'),
                              );
                              if (reason === null) return;
                              approveDepositMutation.mutate({
                                id: d.id,
                                approve: false,
                                reason: reason.trim() || null,
                              });
                            }}
                          >
                            <X className="h-3.5 w-3.5" />
                            {t('Reject', 'বাতিল')}
                          </Button>
                        </div>
                      </div>
                    ))}
                    {pendingExps.map((e) => (
                      <div
                        key={`pexp-${e.id}`}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200/80 bg-white px-3 py-2.5 dark:border-slate-700 dark:bg-slate-900"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <Badge tone="amber">{t('Expense', 'খরচ')}</Badge>
                            <span className="text-xs font-bold text-slate-900 dark:text-slate-100">
                              {e.description} ·{' '}
                              <span className="font-mono-num text-rose-700">
                                {formatBdt(e.amount_paisa)}
                              </span>
                            </span>
                          </div>
                          <p className="mt-0.5 text-[11px] text-slate-500">
                            {e.expense_code} ·{' '}
                            {memberById.get(e.recorded_by)?.display_name ?? 'Member'} ·{' '}
                            {e.expense_date}
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <Button
                            size="sm"
                            loading={approveExpenseMutation.isPending}
                            onClick={() => approveExpenseMutation.mutate({ id: e.id, approve: true })}
                          >
                            <Check className="h-3.5 w-3.5" />
                            {t('Approve', 'অনুমোদন')}
                          </Button>
                          <Button
                            size="sm"
                            variant="danger"
                            loading={approveExpenseMutation.isPending}
                            onClick={() => {
                              const reason = window.prompt(
                                t('Optional rejection reason:', 'বাতিলের কারণ (ঐচ্ছিক):'),
                              );
                              if (reason === null) return;
                              approveExpenseMutation.mutate({
                                id: e.id,
                                approve: false,
                                reason: reason.trim() || null,
                              });
                            }}
                          >
                            <X className="h-3.5 w-3.5" />
                            {t('Reject', 'বাতিল')}
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                </Card>
              );
            })()}

          {/* Top Bento: Overview Pastel Cards (Left) + Analytics Bar Card (Right) */}
          <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
            <div className="xl:col-span-7">
              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                {(() => {
                  const isOverTarget = Boolean(
                    targetRatePaisa && !report.hasZeroMeals && report.liveMillRatePaisa > targetRatePaisa,
                  );
                  const isNearTarget = Boolean(
                    targetRatePaisa &&
                      !report.hasZeroMeals &&
                      !isOverTarget &&
                      report.liveMillRatePaisa >= targetRatePaisa * 0.9,
                  );
                  const isUnderTarget = Boolean(
                    targetRatePaisa && !report.hasZeroMeals && !isOverTarget && !isNearTarget,
                  );
                  const diffPaisa = targetRatePaisa ? report.liveMillRatePaisa - targetRatePaisa : 0;
                  return (
                    <div className="space-y-2">
                      <StatCard
                        tone={isOverTarget ? 'rose' : isNearTarget ? 'peach' : 'blue'}
                        label={t('Live Mill Rate', 'লাইভ মিল রেট')}
                        value={formatBdt(report.liveMillRatePaisa)}
                        delta={
                          report.hasZeroMeals
                            ? t('No meals yet', 'এখনো মিল নেই')
                            : isOverTarget
                              ? t(`🚨 Over +${formatBdt(diffPaisa)}`, `🚨 টার্গেটের চেয়ে +${formatBdt(diffPaisa)} বেশি`)
                              : isNearTarget
                                ? t('⚠️ Near Target', '⚠️ টার্গেটের কাছাকাছি')
                                : isUnderTarget
                                  ? t('✅ On Target', '✅ টার্গেটের মধ্যে')
                                  : millRateDeltaText ?? `${formatMealUnits(report.totalMealUnitsMilli)} meals`
                        }
                        deltaTone={
                          report.hasZeroMeals
                            ? 'slate'
                            : isOverTarget
                              ? 'rose'
                              : isNearTarget
                                ? 'amber'
                                : isUnderTarget
                                  ? 'emerald'
                                  : priorTrend && report.liveMillRatePaisa > priorTrend.millRatePaisa
                                    ? 'amber'
                                    : 'emerald'
                        }
                        hint={
                          targetRatePaisa
                            ? isOverTarget
                              ? `Target: ${formatBdt(targetRatePaisa)} · 🚨 Exceeding goal`
                              : isNearTarget
                                ? `Target: ${formatBdt(targetRatePaisa)} · ⚠️ Almost touching target`
                                : `Target: ${formatBdt(targetRatePaisa)} · ✅ Under budget`
                            : `Target: Not set · ${formatMealUnits(report.totalMealUnitsMilli)} meals`
                        }
                        icon={
                          <TrendingUp
                            className={`h-4 w-4 ${
                              isOverTarget
                                ? 'text-rose-600'
                                : isNearTarget
                                  ? 'text-amber-600'
                                  : 'text-blue-600'
                            }`}
                          />
                        }
                      />
                      {currentMember?.role === 'admin' && (
                        <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-xs">
                          {!editingTarget ? (
                            <>
                              <span className="text-slate-500">
                                {targetRatePaisa
                                  ? `Goal: ${formatBdt(targetRatePaisa)}/meal`
                                  : 'No meal rate goal set'}
                              </span>
                              <button
                                type="button"
                                onClick={() => {
                                  setTargetInput(
                                    targetRatePaisa ? (targetRatePaisa / 100).toFixed(0) : '30',
                                  );
                                  setEditingTarget(true);
                                }}
                                className="font-semibold text-violet-700 hover:underline"
                              >
                                {targetRatePaisa ? 'Change Target' : 'Set Target'}
                              </button>
                            </>
                          ) : (
                            <form
                              className="flex w-full items-center gap-1.5"
                              onSubmit={(e) => {
                                e.preventDefault();
                                const parsed = Number.parseFloat(targetInput);
                                targetMutation.mutate(
                                  Number.isFinite(parsed) && parsed > 0
                                    ? Math.round(parsed * 100)
                                    : null,
                                );
                              }}
                            >
                              <input
                                type="number"
                                step="0.5"
                                min="0"
                                value={targetInput}
                                onChange={(e) => setTargetInput(e.target.value)}
                                placeholder="30"
                                aria-label="Meal rate target BDT"
                                className="font-mono-num w-20 rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs"
                              />
                              <button
                                type="submit"
                                disabled={targetMutation.isPending}
                                className="rounded-lg bg-violet-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-violet-700"
                              >
                                Save
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingTarget(false)}
                                className="rounded-lg px-2 py-1 text-[11px] font-medium text-slate-500 hover:bg-slate-100"
                              >
                                Cancel
                              </button>
                            </form>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })()}
                <StatCard
                  tone="mint"
                  label={t('Current Fund Balance', 'বর্তমান ফান্ড ব্যালেন্স')}
                  value={formatBdt(report.fundSummary.currentFundBalancePaisa)}
                  delta={report.isBalanced ? t('Reconciled', 'সমন্বিত') : t('Check pool', 'হিসাব দেখুন')}
                  deltaTone={report.isBalanced ? 'emerald' : 'amber'}
                  hint={`${t('Opening', 'শুরু')} ${formatBdt(report.fundSummary.openingBalancePaisa)} · ${t('Reimb paid', 'ফেরত')} ${formatBdt(report.fundSummary.reimbursementsPaidPaisa)}`}
                  icon={<Landmark className="h-4 w-4 text-emerald-600" />}
                />
                {(() => {
                  const personalCreditsPaisa = report.memberSummaries.reduce(
                    (acc, m) => acc + m.unpaidReimbursementPaisa,
                    0,
                  );
                  const totalContributionsPaisa =
                    report.fundSummary.totalDepositsPaisa + personalCreditsPaisa;
                  return (
                    <StatCard
                      tone="lavender"
                      label={t('Monthly Deposits', 'মাসিক জমা')}
                      value={formatBdt(totalContributionsPaisa)}
                      hint={
                        personalCreditsPaisa > 0
                          ? `${t('Cash', 'ক্যাশ')} ${formatBdt(report.fundSummary.totalDepositsPaisa)} + ${t('Personal', 'পার্সোনাল')} ${formatBdt(personalCreditsPaisa)}`
                          : `${data?.deposits.filter((d) => !d.is_reversed && (d.approval_status ?? 'approved') === 'approved').length ?? 0} ${t('posted deposits', 'টি জমা')}`
                      }
                      icon={<Wallet className="h-4 w-4 text-violet-600" />}
                    />
                  );
                })()}
                <StatCard
                  tone="peach"
                  label={t('Monthly Expenses', 'মাসিক খরচ')}
                  value={formatBdt(report.totalExpensesPaisa)}
                  hint={`${t('Food', 'খাবার')} ${formatBdt(report.eligibleFoodExpensePaisa)} · ${t('Household', 'অন্যান্য')} ${formatBdt(report.householdExpensePaisa)}`}
                  icon={<Receipt className="h-4 w-4 text-orange-600" />}
                />
              </div>
            </div>

            {/* Right: Daily Date-Wise Analytics Chart + Selected Day Summary */}
            <Card className="flex flex-col justify-between p-5 xl:col-span-5">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h2 className="text-sm font-bold text-slate-900">
                    {t('Daily Activity & Trend', 'দৈনিক খরচ ও মিল ট্রেন্ড')}
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-500">
                    {analyticsMode === 'spend' && (
                      <>
                        Month Spend:{' '}
                        <strong className="font-mono-num text-slate-900">
                          {formatBdt(report.totalExpensesPaisa)}
                        </strong>
                      </>
                    )}
                    {analyticsMode === 'meals' && (
                      <>
                        Total Meals:{' '}
                        <strong className="font-mono-num text-slate-900">
                          {formatMealUnits(report.totalMealUnitsMilli)}
                        </strong>{' '}
                        ({formatMealUnits(report.totalRegularMealUnitsMilli)} reg +{' '}
                        {formatMealUnits(report.totalGuestMealUnitsMilli)} guest)
                      </>
                    )}
                    {analyticsMode === 'rate' && (
                      <>
                        Live Mill Rate:{' '}
                        <strong className="font-mono-num text-slate-900">
                          {formatBdt(report.liveMillRatePaisa)}
                        </strong>
                      </>
                    )}
                  </p>
                </div>

                <div className="flex gap-1 rounded-xl border border-slate-200/80 bg-[#f6f7fb] p-1">
                  {(
                    [
                      ['spend', 'Spend'],
                      ['meals', 'Meals'],
                      ['rate', 'Rate'],
                    ] as const
                  ).map(([mode, label]) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => setAnalyticsMode(mode)}
                      className={`cursor-pointer rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-all ${
                        analyticsMode === mode
                          ? 'border-[#762BFF] bg-[#762BFF] text-white shadow-xs'
                          : 'border-slate-300/80 bg-white text-slate-700 shadow-2xs hover:border-violet-300 hover:bg-violet-50 hover:text-violet-800'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="mt-4">
                <div className="flex h-28 items-end gap-[2px] sm:gap-[3px]">
                  {dailyAnalytics.map((day) => {
                    const isSelected = activeDayRow?.date === day.date;
                    const metric =
                      analyticsMode === 'spend'
                        ? day.spendPaisa
                        : analyticsMode === 'meals'
                          ? day.totalUnitsMilli
                          : day.runningMillRatePaisa;
                    const maxMetric =
                      analyticsMode === 'spend'
                        ? maxDailySpend
                        : analyticsMode === 'meals'
                          ? maxDailyMeals
                          : maxDailyRate;
                    const hasValue = metric > 0;
                    const heightPct = hasValue
                      ? Math.max(16, Math.round((metric / maxMetric) * 100))
                      : 10;

                    return (
                      <button
                        key={day.date}
                        type="button"
                        onClick={() => setSelectedDayIso(day.date)}
                        aria-label={`${day.date} analytics`}
                        title={`${day.date} (${day.shortWeekday}) · Spend ${formatBdt(day.spendPaisa)} · Meals ${formatMealUnits(day.totalUnitsMilli)} · Rate ${formatBdt(day.runningMillRatePaisa)}`}
                        className="group flex h-full flex-1 flex-col items-center justify-end focus:outline-none"
                      >
                        <div
                          className={
                            isSelected
                              ? 'bg-bar-stripes w-full rounded-t-md shadow-2xs transition-all'
                              : hasValue
                                ? 'w-full rounded-t-md bg-violet-200 transition-all group-hover:bg-violet-400'
                                : 'w-full rounded-t-md bg-[#edf0f8] transition-all group-hover:bg-slate-200'
                          }
                          style={{ height: `${heightPct}%` }}
                        />
                      </button>
                    );
                  })}
                </div>
                <div className="mt-1.5 flex items-center gap-[2px] sm:gap-[3px]">
                  {dailyAnalytics.map((day, idx) => {
                    const isSelected = activeDayRow?.date === day.date;
                    const showOnMobile = (idx + 1) % 2 === 1;
                    return (
                      <button
                        key={day.date}
                        type="button"
                        onClick={() => setSelectedDayIso(day.date)}
                        className={`flex-1 text-center text-[9px] font-semibold tabular-nums transition-colors ${
                          isSelected
                            ? 'font-extrabold text-[#762BFF]'
                            : 'text-slate-400 hover:text-slate-700'
                        }`}
                      >
                        <span className={showOnMobile ? 'inline' : 'hidden sm:inline'}>{idx + 1}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {activeDayRow && (
                <div className="mt-3 rounded-xl border border-slate-200/75 bg-[#f8f9fd] px-3 py-2 text-xs">
                  <div className="flex items-center justify-between font-bold text-slate-800">
                    <span>
                      {activeDayRow.date} · {activeDayRow.weekday}
                    </span>
                    <span className="font-mono-num text-violet-700">
                      Rate {formatBdt(activeDayRow.runningMillRatePaisa)}
                    </span>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
                    <span>
                      Spend: <strong className="font-mono-num text-slate-900">{formatBdt(activeDayRow.spendPaisa)}</strong>
                    </span>
                    <span>
                      Meals:{' '}
                      <strong className="font-mono-num text-slate-900">
                        {formatMealUnits(activeDayRow.totalUnitsMilli)}
                      </strong>{' '}
                      (Reg {formatMealUnits(activeDayRow.regularUnitsMilli)} + Guest{' '}
                      {formatMealUnits(activeDayRow.guestUnitsMilli)})
                    </span>
                    <span>
                      Dep: <strong className="font-mono-num text-emerald-700">{formatBdt(activeDayRow.depositPaisa)}</strong>
                    </span>
                  </div>
                </div>
              )}

              <div
                className={`mt-3 grid gap-2 border-t border-slate-100 pt-3 ${
                  currentMember?.role === 'admin' ? 'grid-cols-3' : 'grid-cols-2'
                }`}
              >
                {currentMember?.role === 'admin' && (
                  <Link
                    to="/deposits"
                    className="flex flex-col items-center gap-1 rounded-xl bg-[#f6f7fb] py-2 text-[11px] font-semibold text-slate-700 transition-colors hover:bg-violet-50 hover:text-violet-700"
                  >
                    <ArrowDownLeft className="h-3.5 w-3.5 text-emerald-600" />
                    Deposit
                  </Link>
                )}
                <Link
                  to="/expenses"
                  className="flex flex-col items-center gap-1 rounded-xl bg-[#f6f7fb] py-2 text-[11px] font-semibold text-slate-700 transition-colors hover:bg-violet-50 hover:text-violet-700"
                >
                  <ArrowUpRight className="h-3.5 w-3.5 text-rose-600" />
                  Expense
                </Link>
                <Link
                  to="/guests"
                  className="flex flex-col items-center gap-1 rounded-xl bg-[#f6f7fb] py-2 text-[11px] font-semibold text-slate-700 transition-colors hover:bg-violet-50 hover:text-violet-700"
                >
                  <UserPlus className="h-3.5 w-3.5 text-violet-600" />
                  Guest
                </Link>
              </div>
            </Card>
          </div>

          {/* Row 2: Today's Meals Bento */}
          <Card className="p-5">
            <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-sm font-bold text-slate-900">Today&apos;s Meals ({todayIso})</h2>
                  <span className="rounded-full bg-violet-50 px-2 py-0.5 text-[11px] font-semibold text-violet-700">
                    Tap B / L / D to toggle
                  </span>
                </div>
                <p className="mt-0.5 text-xs text-slate-500">
                  Regular:{' '}
                  <strong className="font-mono-num text-slate-700">
                    {formatMealUnits(todayMealsSummary.regularUnitsMilli)}
                  </strong>{' '}
                  · Guest units today:{' '}
                  <strong className="font-mono-num text-slate-700">
                    {formatMealUnits(todayMealsSummary.guestUnitsMilli)}
                  </strong>
                </p>
              </div>
              <Link
                to="/meals"
                className="inline-flex items-center gap-1 rounded-lg border border-violet-200 bg-violet-50/70 px-2.5 py-1 text-xs font-semibold text-violet-700 shadow-2xs transition hover:bg-violet-100"
              >
                {t('Edit daily meals →', 'দৈনিক মিল এডিট করুন →')}
              </Link>
            </div>
            {mealSaveError && (
              <p className="mb-3 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">
                {mealSaveError}
              </p>
            )}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {todayMealsSummary.rows.map((r, i) => {
                const editable = canEditMemberMeals(r.member.id);
                const slots: ReadonlyArray<{ short: 'B' | 'L' | 'D'; slot: MealSlot; name: string; on: boolean }> = [
                  { short: 'B', slot: 'breakfast', name: 'Breakfast', on: r.b },
                  { short: 'L', slot: 'lunch', name: 'Lunch', on: r.l },
                  { short: 'D', slot: 'dinner', name: 'Dinner', on: r.d },
                ];
                return (
                  <div
                    key={r.member.id}
                    className="flex items-center justify-between rounded-2xl border border-slate-200/80 bg-[#f8f9fd] px-3.5 py-2.5 transition hover:border-violet-200"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <MemberAvatar member={r.member} size="sm" colorIndex={i} />
                      <div className="min-w-0">
                        <span className="block truncate text-xs font-bold text-slate-900">
                          {r.member.display_name}
                        </span>
                        <span className="font-mono-num text-[10px] font-semibold text-slate-500">
                          {formatMealUnits(r.unitsMilli)} {r.unitsMilli === 1000 ? 'meal' : 'meals'}
                        </span>
                      </div>
                    </div>
                    <div className="flex shrink-0 gap-1.5">
                      {slots.map((item) => (
                        <button
                          key={item.slot}
                          type="button"
                          disabled={!editable || todayMealMutation.isPending}
                          aria-pressed={item.on}
                          aria-label={`${r.member.display_name} ${item.name} today`}
                          title={
                            editable
                              ? `${item.name}: ${item.on ? 'ON (click to turn OFF)' : 'OFF (click to turn ON)'}`
                              : isMonthClosed
                                ? 'Month is closed'
                                : 'Read-only'
                          }
                          onClick={() =>
                            todayMealMutation.mutate({
                              memberId: r.member.id,
                              slot: item.slot,
                              isActive: !item.on,
                            })
                          }
                          className={`inline-flex h-7 w-7 items-center justify-center rounded-lg text-[11px] font-bold transition active:scale-95 disabled:cursor-not-allowed disabled:opacity-60 ${
                            item.on
                              ? 'bg-violet-600 text-white shadow-sm shadow-violet-600/25 hover:bg-violet-700'
                              : 'border border-slate-200/90 bg-white text-slate-500 shadow-2xs hover:border-violet-300 hover:bg-violet-50 hover:text-violet-700'
                          }`}
                        >
                          {item.short}
                        </button>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          </Card>

          {/* Row 2.5: Individual Member Meal Analytics Chart */}
          {(() => {
            const targetId = analyticsMemberId || currentMember?.id || members[0]?.id || '';
            const targetMember = members.find((m) => m.id === targetId);
            const targetRow = report.memberSummaries.find((m) => m.memberId === targetId);
            const memberMeals = (data?.mealEntries ?? []).filter(
              (e) => e.member_id === targetId && e.is_active,
            );
            const memberGuests = (data?.guestMealEntries ?? []).filter(
              (g) => g.host_member_id === targetId && !g.is_voided,
            );

            const daysInMonth = new Date(
              Number(activeMonthId.slice(0, 4)),
              Number(activeMonthId.slice(5, 7)),
              0,
            ).getDate();

            const dailySeries = Array.from({ length: daysInMonth }, (_, idx) => {
              const day = idx + 1;
              const dateStr = `${activeMonthId}-${String(day).padStart(2, '0')}`;
              const regMilli = memberMeals
                .filter((e) => e.meal_date === dateStr)
                .reduce((s, e) => s + e.units_milli, 0);
              const gstMilli = memberGuests
                .filter((g) => g.meal_date === dateStr)
                .reduce((s, g) => s + g.units_milli, 0);
              return { day, dateStr, totalUnits: (regMilli + gstMilli) / 1000 };
            });

            const maxUnits = Math.max(3, ...dailySeries.map((d) => d.totalUnits));
            const totalUnits = (targetRow?.totalMealUnitsMilli ?? 0) / 1000;
            const estMealCost = targetRow?.foodLiabilityPaisa ?? 0;

            return (
              <Card className="p-5">
                <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-sm font-bold text-[#17213A]">
                      {targetMember?.display_name ?? 'Member'}&apos;s Meal Analytics ({activeMonthId})
                    </h2>
                    <p className="text-xs text-[#71819F]">
                      Total: <strong className="font-mono-num text-[#17213A]">{totalUnits.toFixed(1)}</strong> units ·
                      Est. Meal Cost: <strong className="font-mono-num text-[#762BFF]">{formatBdt(estMealCost)}</strong>
                    </p>
                  </div>

                  <select
                    aria-label="Select member for meal analytics"
                    value={targetId}
                    onChange={(e) => setAnalyticsMemberId(e.target.value)}
                    className="rounded-xl border border-[#E5EAF3] bg-white px-3 py-1.5 text-xs font-semibold text-[#17213A]"
                  >
                    {members.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.display_name} {m.id === currentMember?.id ? '(You)' : ''}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex h-28 items-end gap-[2px] rounded-2xl border border-[#E5EAF3] bg-[#F3F5FB]/60 px-2 pt-4 pb-2 sm:gap-1 sm:px-3">
                  {dailySeries.map((d) => {
                    const heightPct = d.totalUnits > 0 ? Math.max(12, Math.round((d.totalUnits / maxUnits) * 100)) : 6;
                    const showOnMobile = d.day % 2 === 1;
                    return (
                      <div
                        key={d.dateStr}
                        title={`${d.dateStr}: ${d.totalUnits.toFixed(1)} meals`}
                        className="group flex h-full flex-1 flex-col items-center justify-end gap-1"
                      >
                        <div
                          style={{ height: `${heightPct}%` }}
                          className={`w-full rounded-t-md transition-all ${
                            d.totalUnits > 0
                              ? 'bg-[#762BFF] group-hover:bg-[#5B21B6]'
                              : 'bg-[#EDE2FF]/70'
                          }`}
                        />
                        <span
                          className={`text-[9px] font-semibold tabular-nums text-[#71819F] ${
                            showOnMobile ? 'inline' : 'hidden sm:inline'
                          }`}
                        >
                          {d.day}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </Card>
            );
          })()}

          {/* Row 3: Transactions & Member Balances */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            <Card className="p-5 lg:col-span-5">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-bold text-slate-900">
                    {t('Recent Transactions', 'সাম্প্রতিক লেনদেন')}
                  </h2>
                  <p className="text-xs text-slate-500">
                    {t(`Latest activity in ${activeMonthId}`, `${activeMonthId} মাসের লেনদেন`)}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <select
                    aria-label="Sort recent transactions"
                    value={txSort}
                    onChange={(e) =>
                      setTxSort(
                        e.target.value as 'date_desc' | 'date_asc' | 'amount_desc' | 'amount_asc',
                      )
                    }
                    className="cursor-pointer rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 shadow-2xs transition hover:border-violet-300"
                  >
                    <option value="date_desc">{t('Newest → Oldest', 'নতুন → পুরনো')}</option>
                    <option value="date_asc">{t('Oldest → Newest', 'পুরনো → নতুন')}</option>
                    <option value="amount_desc">{t('High → Low (৳)', 'বেশি → কম (৳)')}</option>
                    <option value="amount_asc">{t('Low → High (৳)', 'কম → বেশি (৳)')}</option>
                  </select>
                  <Link to="/expenses" className="text-xs font-semibold text-violet-700 hover:underline">
                    {t('See all →', 'সব দেখুন →')}
                  </Link>
                </div>
              </div>
              {recentTransactions.length === 0 ? (
                <EmptyState
                  icon={<Receipt className="h-5 w-5" />}
                  title="No transactions this month"
                  description="Deposits, expenses, reimbursements, and settlements appear here automatically."
                />
              ) : (
                <div className="max-h-[340px] space-y-2.5 overflow-y-auto pr-1">
                  {recentTransactions.map((tx) => (
                    <div
                      key={tx.id}
                      className="flex items-center justify-between gap-3 rounded-xl bg-[#f8f9fd] px-3 py-2.5 text-xs"
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <div
                          className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ${
                            tx.kind === 'inflow'
                              ? 'bg-emerald-100 text-emerald-700'
                              : 'bg-violet-100 text-violet-700'
                          }`}
                        >
                          {tx.kind === 'inflow' ? (
                            <ArrowDownLeft className="h-4 w-4" />
                          ) : (
                            <ArrowUpRight className="h-4 w-4" />
                          )}
                        </div>
                        <div className="min-w-0">
                          <p className="truncate font-bold text-slate-800">{tx.title}</p>
                          <p className="truncate text-[11px] text-slate-500">
                            {tx.date.slice(0, 10)} · {tx.subtitle}
                          </p>
                        </div>
                      </div>
                      <CurrencyText paisa={tx.amountPaisa} colorSemantic />
                    </div>
                  ))}
                </div>
              )}
            </Card>

            <Card className="p-5 lg:col-span-7">
              <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-bold text-slate-900">
                    {t('Member Financial Balances', 'মেম্বারদের আর্থিক ব্যালেন্স')}
                  </h2>
                  <p className="text-xs text-slate-500">
                    {t(
                      'Net position across deposits, food, household & settlements',
                      'জমা, খাবার, শেয়ার্ড খরচ ও নিষ্পত্তির সারসংক্ষেপ',
                    )}
                  </p>
                </div>
                <Link to="/settlements" className="text-xs font-semibold text-violet-700 hover:underline">
                  {t('View settlements →', 'নিষ্পত্তি দেখুন →')}
                </Link>
              </div>

              <ResponsiveTable<MemberFinancialSummary>
                rows={report.memberSummaries}
                keyExtractor={(m) => m.memberId}
                columns={[
                  {
                    key: 'name',
                    header: t('Member', 'মেম্বার'),
                    render: (m) => {
                      const memberObj = memberById.get(m.memberId);
                      return (
                        <Link
                          to={`/members/${m.memberId}`}
                          className="inline-flex items-center gap-2 font-bold text-slate-900 hover:text-violet-700"
                        >
                          <MemberAvatar
                            member={memberObj ?? { display_name: m.displayName }}
                            size="xs"
                          />
                          {m.displayName}
                        </Link>
                      );
                    },
                  },
                  {
                    key: 'dep',
                    header: t('Deposits', 'জমা'),
                    align: 'right',
                    render: (m) => (
                      <div className="text-right">
                        <CurrencyText paisa={m.depositsPaisa + m.unpaidReimbursementPaisa} />
                        {m.unpaidReimbursementPaisa > 0 && (
                          <span className="block text-[10px] font-medium text-emerald-700">
                            +{formatBdt(m.unpaidReimbursementPaisa)} personal
                          </span>
                        )}
                      </div>
                    ),
                  },
                  {
                    key: 'meals',
                    header: t('Meals', 'মিল'),
                    align: 'right',
                    render: (m) => (
                      <span className="font-mono-num text-xs font-medium text-slate-700">
                        {formatMealUnits(m.ownMealUnitsMilli)} + {formatMealUnits(m.guestMealUnitsMilli)}
                      </span>
                    ),
                  },
                  {
                    key: 'cost',
                    header: t('Cost', 'খরচ'),
                    align: 'right',
                    render: (m) => (
                      <div>
                        <CurrencyText paisa={m.totalLiabilityPaisa} />
                        {m.otherChargesPaisa > 0 && (
                          <span className="block text-[10px] font-medium text-violet-600">
                            incl. {formatBdt(m.otherChargesPaisa)} extra
                          </span>
                        )}
                      </div>
                    ),
                  },
                  {
                    key: 'net',
                    header: t('Net Balance', 'নিট ব্যালেন্স'),
                    align: 'right',
                    render: (m) => <CurrencyText paisa={m.netBalancePaisa} colorSemantic />,
                  },
                  {
                    key: 'status',
                    header: t('Status', 'অবস্থা'),
                    render: (m) => settlementBadge(m.settlementStatus),
                  },
                ]}
              />
            </Card>
          </div>
        </>
      )}

      {/* Quick Record Deposit Modal (Admin Only) */}
      <Modal
        open={depositModalOpen}
        onClose={() => setDepositModalOpen(false)}
        title="Record Deposit"
        description="Adds cash to Central Mess Fund and credits the member's balance."
      >
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            depositMutation.mutate();
          }}
        >
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            <FieldLabel htmlFor="dash-dep-member" label="Member" required>
              <select
                id="dash-dep-member"
                value={depMemberId || members[0]?.id || ''}
                onChange={(e) => setDepMemberId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                {members.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.display_name}
                  </option>
                ))}
              </select>
            </FieldLabel>
            <FieldLabel htmlFor="dash-dep-amt" label="Amount (BDT)" required>
              <input
                id="dash-dep-amt"
                value={depAmount}
                onChange={(e) => setDepAmount(e.target.value)}
                placeholder="1000.00"
                className="font-mono-num w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </FieldLabel>
          </div>
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            <FieldLabel htmlFor="dash-dep-date" label="Date" required>
              <input
                id="dash-dep-date"
                type="date"
                value={depDate}
                onChange={(e) => setDepDate(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </FieldLabel>
            <FieldLabel htmlFor="dash-dep-method" label="Payment Method" required>
              <select
                id="dash-dep-method"
                value={depMethod}
                onChange={(e) => setDepMethod(e.target.value as PaymentMethod)}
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
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            <FieldLabel htmlFor="dash-dep-ref" label="Reference Code">
              <input
                id="dash-dep-ref"
                value={depRef}
                onChange={(e) => setDepRef(e.target.value)}
                placeholder="Optional slip/TrxID"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </FieldLabel>
            <FieldLabel htmlFor="dash-dep-note" label="Note">
              <input
                id="dash-dep-note"
                value={depNote}
                onChange={(e) => setDepNote(e.target.value)}
                placeholder="Optional note"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </FieldLabel>
          </div>
          {depError && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
              {depError}
            </div>
          )}
          <div className="flex justify-end gap-2 border-t border-slate-200 pt-3">
            <Button type="button" variant="secondary" onClick={() => setDepositModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={depositMutation.isPending}>
              Post Deposit
            </Button>
          </div>
        </form>
      </Modal>

      {/* Quick Expense Modal */}
      <Modal
        open={expenseModalOpen}
        onClose={() => setExpenseModalOpen(false)}
        title="New Expense"
        description={`Record a mess expense directly from the dashboard (${activeMonthId}).`}
      >
        <form
          className="space-y-3.5"
          onSubmit={(e) => {
            e.preventDefault();
            expenseMutation.mutate();
          }}
        >
          <FieldLabel htmlFor="dash-exp-title" label="Title" required>
            <input
              id="dash-exp-title"
              value={expTitle}
              onChange={(e) => setExpTitle(e.target.value)}
              placeholder="e.g., Boro Bazar / Gas"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </FieldLabel>
          <FieldLabel htmlFor="dash-exp-notes" label="Description (Optional)">
            <textarea
              id="dash-exp-notes"
              rows={3}
              value={expNotes}
              onChange={(e) => {
                const isDelete =
                  (e.nativeEvent as InputEvent | undefined)?.inputType?.startsWith('delete') ?? false;
                const evaluated = isDelete ? e.target.value : autoEvaluateInlineEquals(e.target.value);
                setExpNotes(evaluated);
                const parsed = parseExpenseItemLines(evaluated);
                if (parsed.numericLineCount > 0 && parsed.parsedSumPaisa > 0) {
                  setExpAmount((parsed.parsedSumPaisa / 100).toFixed(2));
                }
              }}
              placeholder={'e.g., rice = 200\nfish = 120'}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            {(() => {
              const parsed = parseExpenseItemLines(expNotes);
              if (parsed.numericLineCount === 0) return null;
              return (
                <div className="mt-1.5 flex items-center justify-between rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 px-3 py-1.5 text-xs text-slate-700 dark:text-slate-300">
                  <span>
                    {parsed.numericLineCount} items ·{' '}
                    <strong className="font-mono-num text-slate-900 dark:text-slate-100">
                      {formatBdt(parsed.parsedSumPaisa)}
                    </strong>
                  </span>
                  <span className="text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
                    Auto-summed
                  </span>
                </div>
              );
            })()}
          </FieldLabel>
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            <FieldLabel htmlFor="dash-exp-amt" label="Amount (BDT)" required>
              <input
                id="dash-exp-amt"
                value={expAmount}
                onChange={(e) => setExpAmount(e.target.value)}
                placeholder="500.00"
                className="font-mono-num w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </FieldLabel>
            <FieldLabel htmlFor="dash-exp-date" label="Date" required>
              <input
                id="dash-exp-date"
                type="date"
                value={expDate}
                onChange={(e) => setExpDate(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </FieldLabel>
          </div>
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            <FieldLabel htmlFor="dash-exp-cat" label="Category" required>
              <select
                id="dash-exp-cat"
                value={expCategory}
                onChange={(e) => setExpCategory(e.target.value as ExpenseCategory)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value="food_market">Food / Market</option>
                <option value="household_utilities">Household &amp; Utilities</option>
                <option value="gas_fuel">Gas / Fuel</option>
                <option value="other">Other</option>
              </select>
            </FieldLabel>
            <FieldLabel htmlFor="dash-exp-src" label="Payment Source" required>
              <select
                id="dash-exp-src"
                value={expSource}
                onChange={(e) => setExpSource(e.target.value as PaymentSource)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value="central_fund">Mess Fund</option>
                <option value="personal_member">Paid Personally</option>
              </select>
            </FieldLabel>
          </div>
          {expSource === 'personal_member' && (
            <FieldLabel htmlFor="dash-exp-payer" label="Paid By Member" required>
              <select
                id="dash-exp-payer"
                value={expPaidBy}
                onChange={(e) => setExpPaidBy(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                {members.filter((m) => m.is_active).map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.display_name}
                  </option>
                ))}
              </select>
            </FieldLabel>
          )}
          {expError && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
              {expError}
            </div>
          )}
          <div className="flex justify-end gap-2 border-t border-slate-200 pt-3">
            <Button type="button" variant="secondary" onClick={() => setExpenseModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={expenseMutation.isPending}>
              Save Expense
            </Button>
          </div>
        </form>
      </Modal>

      {/* Month Switch Summary & Target Goal Popup */}
      <Modal
        open={monthWelcomeOpen}
        onClose={() => setMonthWelcomeOpen(false)}
        title={`${formatMonthLabel(activeMonthId)} Overview`}
        description={`Previous month (${formatMonthLabel(priorMonthId)}) summary & target meal rate.`}
      >
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-xs">
            <div>
              <p className="text-slate-500">Previous Mill Rate</p>
              <p className="font-mono-num mt-0.5 text-base font-bold text-slate-900">
                {priorTrend ? formatBdt(priorTrend.millRatePaisa) : '৳0.00'}
              </p>
            </div>
            <div>
              <p className="text-slate-500">Previous Total Spend</p>
              <p className="font-mono-num mt-0.5 text-base font-bold text-slate-900">
                {priorTrend ? formatBdt(priorTrend.totalExpensesPaisa) : '৳0.00'}
              </p>
            </div>
            <div>
              <p className="text-slate-500">Opening Fund Balance</p>
              <p className="font-mono-num mt-0.5 text-sm font-semibold text-emerald-700">
                {report ? formatBdt(report.fundSummary.openingBalancePaisa) : '৳0.00'}
              </p>
            </div>
            <div>
              <p className="text-slate-500">Current Target Rate</p>
              <p className="font-mono-num mt-0.5 text-sm font-semibold text-violet-700">
                {targetRatePaisa ? formatBdt(targetRatePaisa) : 'Not set'}
              </p>
            </div>
          </div>

          {currentMember?.role === 'admin' && (
            <form
              className="space-y-2"
              onSubmit={(e) => {
                e.preventDefault();
                const parsed = Number.parseFloat(welcomeTargetInput);
                targetMutation.mutate(
                  Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed * 100) : null,
                );
                setMonthWelcomeOpen(false);
              }}
            >
              <FieldLabel htmlFor="welcome-target" label="Set This Month's Target Meal Rate (BDT)">
                <div className="flex gap-2">
                  <input
                    id="welcome-target"
                    type="number"
                    step="0.5"
                    min="0"
                    value={welcomeTargetInput}
                    onChange={(e) => setWelcomeTargetInput(e.target.value)}
                    placeholder="e.g., 30"
                    className="font-mono-num flex-1 rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                  />
                  <Button type="submit" size="sm" loading={targetMutation.isPending}>
                    Save Target
                  </Button>
                </div>
              </FieldLabel>
            </form>
          )}

          <div className="flex justify-end border-t border-slate-200 pt-3">
            <Button type="button" variant="secondary" onClick={() => setMonthWelcomeOpen(false)}>
              Continue
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
