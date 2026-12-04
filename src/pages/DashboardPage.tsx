import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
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
import { formatMonthLabel, shiftMonthId } from '@/lib/calendar';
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

  const data = monthQuery.data;
  const householdRule = settingsQuery.data?.default_household_rule ?? 'equal_active';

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

  const maxTrendExpense = Math.max(1, ...trends.map((t) => t.totalExpensesPaisa));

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
                <StatCard
                  tone="blue"
                  label="Live Mill Rate"
                  value={formatBdt(report.liveMillRatePaisa)}
                  delta={
                    report.hasZeroMeals
                      ? 'No meals yet'
                      : millRateDeltaText ?? `${formatMealUnits(report.totalMealUnitsMilli)} meals`
                  }
                  deltaTone={
                    report.hasZeroMeals
                      ? 'slate'
                      : priorTrend && report.liveMillRatePaisa > priorTrend.millRatePaisa
                        ? 'amber'
                        : 'emerald'
                  }
                  hint={`${formatBdt(report.eligibleFoodExpensePaisa)} food ÷ ${formatMealUnits(report.totalMealUnitsMilli)} units`}
                  icon={<TrendingUp className="h-4 w-4 text-blue-600" />}
                />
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

            {/* Right: Visual Analytics Column Chart + Quick Action Strip */}
            <Card className="flex flex-col justify-between p-5 xl:col-span-5">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h2 className="text-sm font-bold text-slate-900">Spending &amp; Mill Rate Trend</h2>
                  <p className="mt-0.5 text-xs text-slate-500">
                    Active spend:{' '}
                    <strong className="font-mono-num text-slate-900">
                      {formatBdt(report.totalExpensesPaisa)}
                    </strong>
                  </p>
                </div>
                <Badge tone="indigo">{formatMonthLabel(activeMonthId)}</Badge>
              </div>

              {trends.length === 0 ? (
                <div className="my-6 text-center text-xs text-slate-400">
                  Monthly chart bars appear as accounting months are tracked.
                </div>
              ) : (
                <div className="mt-5 flex h-40 items-end justify-between gap-2.5 pt-4">
                  {trends.map((t) => {
                    const isCurrent = t.monthId === activeMonthId;
                    const heightPct = Math.max(
                      18,
                      Math.round((t.totalExpensesPaisa / maxTrendExpense) * 100),
                    );
                    return (
                      <div
                        key={t.monthId}
                        className="flex flex-1 flex-col items-center gap-2"
                        title={`${t.label} · Rate ${formatBdt(t.millRatePaisa)} · Spend ${formatBdt(t.totalExpensesPaisa)}`}
                      >
                        <div className="flex h-28 w-full items-end justify-center">
                          <div
                            className={
                              isCurrent
                                ? 'bg-bar-stripes w-full max-w-12 rounded-xl bg-gradient-to-t from-violet-600 to-violet-400 shadow-sm transition-all'
                                : 'w-full max-w-12 rounded-xl bg-[#eef1fa] transition-all hover:bg-[#e1e6f7]'
                            }
                            style={{ height: `${heightPct}%` }}
                          />
                        </div>
                        <span
                          className={
                            isCurrent
                              ? 'text-[11px] font-bold text-slate-900'
                              : 'text-[11px] font-medium text-slate-400'
                          }
                        >
                          {t.shortLabel}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}

              <div className="mt-4 grid grid-cols-3 gap-2 border-t border-slate-100 pt-3">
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
