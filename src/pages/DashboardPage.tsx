import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowDownLeft,
  ArrowUpRight,
  CalendarDays,
  Landmark,
  Plus,
  Receipt,
  TrendingUp,
  UserPlus,
  Wallet,
} from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import {
  AlertBanner,
  Badge,
  Card,
  CurrencyText,
  EmptyState,
  SkeletonRow,
  StatCard,
} from '@/components/ui/Primitives';
import { ResponsiveTable } from '@/components/ui/ResponsiveTable';
import { computeMonthAccounting, type MemberFinancialSummary } from '@/lib/accounting';
import { formatMonthLabel, getMonthDates, shiftMonthId } from '@/lib/calendar';
import { formatBdt, formatMealUnits } from '@/lib/money';
import type { Member } from '@/types/domain';

const AVATAR_TONES = [
  'bg-violet-100 text-violet-700',
  'bg-blue-100 text-blue-700',
  'bg-emerald-100 text-emerald-700',
  'bg-amber-100 text-amber-800',
];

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
  const queryClient = useQueryClient();
  const [editingTarget, setEditingTarget] = useState(false);
  const [targetInput, setTargetInput] = useState('');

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

  const [analyticsMode, setAnalyticsMode] = useState<'spend' | 'meals' | 'rate'>('spend');
  const [selectedDayIso, setSelectedDayIso] = useState<string | null>(null);

  const data = monthQuery.data;
  const householdRule = settingsQuery.data?.default_household_rule ?? 'equal_active';
  const targetRatePaisa = settingsQuery.data?.target_meal_rate_paisa ?? null;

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
      memberOpeningCreditsPaisa: data.memberOpenings,
      defaultHouseholdRule: householdRule,
    });
  }, [data, members, householdRule]);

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
        .filter((d) => d.deposit_at.slice(0, 10) === day.date && !d.is_reversed)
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
    if (!data) return { rows: [], guestUnitsMilli: 0 };
    const activeMembers = members.filter((m) => m.is_active);
    const rows = activeMembers.map((m) => {
      const b = data.mealEntries.some(
        (e) => e.member_id === m.id && e.meal_date === todayIso && e.meal_slot === 'breakfast' && e.is_active,
      );
      const l = data.mealEntries.some(
        (e) => e.member_id === m.id && e.meal_date === todayIso && e.meal_slot === 'lunch' && e.is_active,
      );
      const d = data.mealEntries.some(
        (e) => e.member_id === m.id && e.meal_date === todayIso && e.meal_slot === 'dinner' && e.is_active,
      );
      return { member: m, b, l, d };
    });
    const guestUnitsMilli = data.guestMealEntries
      .filter((g) => g.meal_date === todayIso && !g.is_voided)
      .reduce((acc, g) => acc + g.units_milli, 0);
    return { rows, guestUnitsMilli };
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

    for (const d of data.deposits.filter((x) => !x.is_reversed)) {
      list.push({
        id: `d-${d.id}`,
        date: d.deposit_at,
        title: `Deposit · ${memberName.get(d.member_id) ?? 'Member'}`,
        subtitle: `${d.transaction_code} · ${d.payment_method}`,
        amountPaisa: d.amount_paisa,
        kind: 'inflow',
      });
    }
    for (const e of data.expenses.filter((x) => !x.is_reversed)) {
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

    return list.sort((a, b) => b.date.localeCompare(a.date)).slice(0, 6);
  }, [data, members]);

  return (
    <div className="space-y-5">
      {/* Greeting & Quick Action Bar */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">
              {getTimeGreeting()}, {currentMember?.display_name ?? 'Member'}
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

        <div className="flex flex-wrap items-center gap-2">
          {currentMember?.role === 'admin' && (
            <Link
              to="/deposits"
              className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-emerald-800 shadow-2xs transition-colors hover:bg-emerald-100"
            >
              <Wallet className="h-3.5 w-3.5" />
              Add Deposit
            </Link>
          )}
          <Link
            to="/expenses"
            className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 shadow-2xs transition-colors hover:bg-slate-50"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Expense
          </Link>
          <Link
            to="/meals"
            className="inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-violet-600 px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-violet-700"
          >
            <CalendarDays className="h-3.5 w-3.5" />
            Manage Meals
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

          {/* Top Bento: Overview Pastel Cards (Left) + Analytics Bar Card (Right) */}
          <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
            <div className="xl:col-span-7">
              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                {(() => {
                  const isOverTarget = Boolean(
                    targetRatePaisa && !report.hasZeroMeals && report.liveMillRatePaisa > targetRatePaisa,
                  );
                  const isOnTarget = Boolean(
                    targetRatePaisa && !report.hasZeroMeals && report.liveMillRatePaisa <= targetRatePaisa,
                  );
                  return (
                    <div className="space-y-2">
                      <StatCard
                        tone={isOverTarget ? 'rose' : 'blue'}
                        label="Live Mill Rate"
                        value={formatBdt(report.liveMillRatePaisa)}
                        delta={
                          report.hasZeroMeals
                            ? 'No meals yet'
                            : isOverTarget
                              ? `Over Target (${formatBdt(targetRatePaisa!)})`
                              : isOnTarget
                                ? `On Target (${formatBdt(targetRatePaisa!)})`
                                : millRateDeltaText ?? `${formatMealUnits(report.totalMealUnitsMilli)} meals`
                        }
                        deltaTone={
                          report.hasZeroMeals
                            ? 'slate'
                            : isOverTarget
                              ? 'rose'
                              : isOnTarget
                                ? 'emerald'
                                : priorTrend && report.liveMillRatePaisa > priorTrend.millRatePaisa
                                  ? 'amber'
                                  : 'emerald'
                        }
                        hint={`${formatBdt(report.eligibleFoodExpensePaisa)} food ÷ ${formatMealUnits(report.totalMealUnitsMilli)} units`}
                        icon={
                          <TrendingUp
                            className={`h-4 w-4 ${isOverTarget ? 'text-rose-600' : 'text-blue-600'}`}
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
                  tone="lavender"
                  label="Monthly Deposits"
                  value={formatBdt(report.fundSummary.totalDepositsPaisa)}
                  hint={`${data?.deposits.filter((d) => !d.is_reversed).length ?? 0} posted deposits`}
                  icon={<Wallet className="h-4 w-4 text-violet-600" />}
                />
                <StatCard
                  tone="mint"
                  label="Current Fund Balance"
                  value={formatBdt(report.fundSummary.currentFundBalancePaisa)}
                  delta={report.isBalanced ? 'Reconciled' : 'Check pool'}
                  deltaTone={report.isBalanced ? 'emerald' : 'amber'}
                  hint={`Opening ${formatBdt(report.fundSummary.openingBalancePaisa)} · Reimb paid ${formatBdt(report.fundSummary.reimbursementsPaidPaisa)}`}
                  icon={<Landmark className="h-4 w-4 text-emerald-600" />}
                />
                <StatCard
                  tone="peach"
                  label="Monthly Expenses"
                  value={formatBdt(report.totalExpensesPaisa)}
                  hint={`Food ${formatBdt(report.eligibleFoodExpensePaisa)} · Household ${formatBdt(report.householdExpensePaisa)}`}
                  icon={<Receipt className="h-4 w-4 text-orange-600" />}
                />
              </div>
            </div>

            {/* Right: Daily Date-Wise Analytics Chart + Selected Day Summary */}
            <Card className="flex flex-col justify-between p-5 xl:col-span-5">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h2 className="text-sm font-bold text-slate-900">Daily Activity &amp; Trend</h2>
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

                <div className="flex rounded-xl border border-slate-200/80 bg-[#f6f7fb] p-0.5">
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
                      className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold transition-all ${
                        analyticsMode === mode
                          ? 'bg-violet-600 text-white shadow-2xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="mt-4">
                <div className="flex h-28 items-end gap-[3px]">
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
                <div className="mt-1.5 flex justify-between text-[10px] font-medium text-slate-400">
                  <span>1</span>
                  <span>10</span>
                  <span>20</span>
                  <span>{dailyAnalytics.length}</span>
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

              <div className="mt-3 grid grid-cols-3 gap-2 border-t border-slate-100 pt-3">
                <Link
                  to="/deposits"
                  className="flex flex-col items-center gap-1 rounded-xl bg-[#f6f7fb] py-2 text-[11px] font-semibold text-slate-700 transition-colors hover:bg-violet-50 hover:text-violet-700"
                >
                  <ArrowDownLeft className="h-3.5 w-3.5 text-emerald-600" />
                  Deposit
                </Link>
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
                <h2 className="text-sm font-bold text-slate-900">Today&apos;s Meals ({todayIso})</h2>
                <p className="text-xs text-slate-500">
                  Guest units today: <strong className="font-mono-num">{formatMealUnits(todayMealsSummary.guestUnitsMilli)}</strong>
                </p>
              </div>
              <Link to="/meals" className="text-xs font-semibold text-violet-700 hover:underline">
                Edit daily meals →
              </Link>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {todayMealsSummary.rows.map((r, i) => (
                <div
                  key={r.member.id}
                  className="flex items-center justify-between rounded-2xl border border-slate-200/70 bg-[#f8f9fd] px-3.5 py-2.5"
                >
                  <div className="flex items-center gap-2.5">
                    <div
                      className={`flex h-7 w-7 items-center justify-center rounded-full text-xs font-bold ${AVATAR_TONES[i % AVATAR_TONES.length]}`}
                    >
                      {r.member.display_name.slice(0, 1).toUpperCase()}
                    </div>
                    <span className="text-xs font-bold text-slate-900">{r.member.display_name}</span>
                  </div>
                  <div className="flex gap-1">
                    {(
                      [
                        ['B', r.b],
                        ['L', r.l],
                        ['D', r.d],
                      ] as const
                    ).map(([label, on]) => (
                      <span
                        key={label}
                        className={`inline-flex h-6 w-6 items-center justify-center rounded-lg text-[11px] font-bold ${
                          on
                            ? 'bg-violet-600 text-white shadow-2xs'
                            : 'border border-slate-200 bg-white text-slate-400'
                        }`}
                      >
                        {label}
                      </span>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </Card>

          {/* Row 3: Transactions & Member Balances */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            <Card className="p-5 lg:col-span-5">
              <div className="mb-3 flex items-center justify-between">
                <div>
                  <h2 className="text-sm font-bold text-slate-900">Recent Transactions</h2>
                  <p className="text-xs text-slate-500">Latest activity in {activeMonthId}</p>
                </div>
                <Link to="/expenses" className="text-xs font-semibold text-violet-700 hover:underline">
                  See all →
                </Link>
              </div>
              {recentTransactions.length === 0 ? (
                <EmptyState
                  icon={<Receipt className="h-5 w-5" />}
                  title="No transactions this month"
                  description="Deposits, expenses, reimbursements, and settlements appear here automatically."
                />
              ) : (
                <div className="space-y-2.5">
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
                  <h2 className="text-sm font-bold text-slate-900">Member Financial Balances</h2>
                  <p className="text-xs text-slate-500">
                    Net position across deposits, food, household &amp; settlements
                  </p>
                </div>
                <Link to="/settlements" className="text-xs font-semibold text-violet-700 hover:underline">
                  View settlements →
                </Link>
              </div>

              <ResponsiveTable<MemberFinancialSummary>
                rows={report.memberSummaries}
                keyExtractor={(m) => m.memberId}
                columns={[
                  {
                    key: 'name',
                    header: 'Member',
                    render: (m) => (
                      <Link
                        to={`/members/${m.memberId}`}
                        className="inline-flex items-center gap-2 font-bold text-slate-900 hover:text-violet-700"
                      >
                        <span className="flex h-6 w-6 items-center justify-center rounded-full bg-slate-100 text-[11px] font-bold text-slate-700">
                          {m.displayName.slice(0, 1).toUpperCase()}
                        </span>
                        {m.displayName}
                      </Link>
                    ),
                  },
                  {
                    key: 'dep',
                    header: 'Deposits',
                    align: 'right',
                    render: (m) => <CurrencyText paisa={m.depositsPaisa} />,
                  },
                  {
                    key: 'meals',
                    header: 'Meals',
                    align: 'right',
                    render: (m) => (
                      <span className="font-mono-num text-xs font-medium text-slate-700">
                        {formatMealUnits(m.ownMealUnitsMilli)} + {formatMealUnits(m.guestMealUnitsMilli)}
                      </span>
                    ),
                  },
                  {
                    key: 'cost',
                    header: 'Cost',
                    align: 'right',
                    render: (m) => <CurrencyText paisa={m.totalLiabilityPaisa} />,
                  },
                  {
                    key: 'net',
                    header: 'Net Balance',
                    align: 'right',
                    render: (m) => <CurrencyText paisa={m.netBalancePaisa} colorSemantic />,
                  },
                  {
                    key: 'status',
                    header: 'Status',
                    render: (m) => settlementBadge(m.settlementStatus),
                  },
                ]}
              />
            </Card>
          </div>
        </>
      )}
    </div>
  );
}
