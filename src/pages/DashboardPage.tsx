import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { CalendarDays, Landmark, Receipt, TrendingUp, Users } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import {
  AlertBanner,
  Badge,
  Card,
  CurrencyText,
  EmptyState,
  PageHeader,
  SkeletonRow,
  StatCard,
} from '@/components/ui/Primitives';
import { ResponsiveTable } from '@/components/ui/ResponsiveTable';
import { computeMonthAccounting, type MemberFinancialSummary } from '@/lib/accounting';
import { formatMonthLabel, shiftMonthId } from '@/lib/calendar';
import { formatBdt, formatMealUnits } from '@/lib/money';
import type { Member } from '@/types/domain';

function settlementBadge(status: MemberFinancialSummary['settlementStatus']) {
  if (status === 'member_owes_fund') return <Badge tone="rose">Owes Fund</Badge>;
  if (status === 'fund_owes_member') return <Badge tone="emerald">Fund Owes</Badge>;
  return <Badge tone="slate">Settled</Badge>;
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
    return all.months.map((m) => {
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
        label: formatMonthLabel(m.id),
        millRatePaisa: r.liveMillRatePaisa,
        foodPaisa: r.eligibleFoodExpensePaisa,
        householdPaisa: r.householdExpensePaisa,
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
    return `${diff >= 0 ? '+' : ''}${pct}% vs prior`;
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
    type TxItem = { id: string; date: string; title: string; subtitle: string; amountPaisa: number };
    const list: TxItem[] = [];

    for (const d of data.deposits.filter((x) => !x.is_reversed)) {
      list.push({
        id: `d-${d.id}`,
        date: d.deposit_at,
        title: `Deposit · ${memberName.get(d.member_id) ?? 'Member'}`,
        subtitle: `${d.transaction_code} · ${d.payment_method}`,
        amountPaisa: d.amount_paisa,
      });
    }
    for (const e of data.expenses.filter((x) => !x.is_reversed)) {
      list.push({
        id: `e-${e.id}`,
        date: `${e.expense_date}T12:00:00Z`,
        title: e.description,
        subtitle: `${e.expense_code} · ${
          e.payment_source === 'central_fund'
            ? 'Central Fund'
            : `${memberName.get(e.paid_by_member_id ?? '') ?? 'Member'} (Personal)`
        }`,
        amountPaisa: -e.amount_paisa,
      });
    }
    for (const r of data.reimbursements.filter((x) => !x.is_reversed)) {
      list.push({
        id: `r-${r.id}`,
        date: r.payout_at,
        title: `Reimbursement · ${memberName.get(r.member_id) ?? 'Member'}`,
        subtitle: `${r.payout_code} · ${r.payment_method}`,
        amountPaisa: -r.amount_paisa,
      });
    }
    for (const s of data.settlements.filter((x) => !x.is_reversed)) {
      list.push({
        id: `s-${s.id}`,
        date: s.settled_at,
        title: `Settlement · ${memberName.get(s.member_id) ?? 'Member'}`,
        subtitle: `${s.settlement_code} · ${s.direction}`,
        amountPaisa: s.direction === 'member_to_fund' ? s.amount_paisa : -s.amount_paisa,
      });
    }

    return list.sort((a, b) => b.date.localeCompare(a.date)).slice(0, 8);
  }, [data, members]);

  const maxTrendMillRate = Math.max(1, ...trends.map((t) => t.millRatePaisa));
  const maxTrendExpense = Math.max(1, ...trends.map((t) => t.totalExpensesPaisa));

  return (
    <div className="space-y-5">
      <PageHeader
        title="Dashboard"
        subtitle={`${formatMonthLabel(activeMonthId)} · Real-time database accounting overview`}
        badge={
          data && (
            <Badge tone={data.month.status === 'closed' ? 'slate' : 'emerald'}>
              {data.month.status === 'closed' ? 'Closed Snapshot' : 'Open Month'}
            </Badge>
          )
        }
        actions={
          <Link
            to="/meals"
            className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-teal-800"
          >
            <CalendarDays className="h-3.5 w-3.5" />
            Manage Meals
          </Link>
        }
      />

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
              description={`Live Mill Rate is safely guarded at ৳0.00. ${formatBdt(report.eligibleFoodExpensePaisa)} in food expenses will divide across meals as soon as the first meal is activated.`}
            />
          )}

          {/* Row 1: 4 Primary KPI Tiles */}
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard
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
              hint={`${formatBdt(report.eligibleFoodExpensePaisa)} food ÷ ${formatMealUnits(report.totalMealUnitsMilli)} total units`}
              icon={<TrendingUp className="h-4 w-4 text-teal-700" />}
              highlighted
            />
            <StatCard
              label="Current Fund Balance"
              value={formatBdt(report.fundSummary.currentFundBalancePaisa)}
              delta={report.isBalanced ? 'Reconciled' : 'Check pool'}
              deltaTone={report.isBalanced ? 'emerald' : 'amber'}
              hint={`Opening ${formatBdt(report.fundSummary.openingBalancePaisa)} · Reimb paid ${formatBdt(report.fundSummary.reimbursementsPaidPaisa)}`}
              icon={<Landmark className="h-4 w-4" />}
            />
            <StatCard
              label="Monthly Deposits"
              value={formatBdt(report.fundSummary.totalDepositsPaisa)}
              hint={`${data?.deposits.filter((d) => !d.is_reversed).length ?? 0} posted deposits`}
              icon={<Users className="h-4 w-4" />}
            />
            <StatCard
              label="Monthly Expenses"
              value={formatBdt(report.totalExpensesPaisa)}
              hint={`Food ${formatBdt(report.eligibleFoodExpensePaisa)} · Household ${formatBdt(report.householdExpensePaisa)}`}
              icon={<Receipt className="h-4 w-4" />}
            />
          </div>

          {/* Row 2: Today's Meals Summary */}
          <Card className="p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">Today&apos;s Meals ({todayIso})</h2>
                <p className="text-xs text-slate-500">
                  Guest units today: <strong className="font-mono-num">{formatMealUnits(todayMealsSummary.guestUnitsMilli)}</strong>
                </p>
              </div>
              <Link to="/meals" className="text-xs font-medium text-teal-700 hover:underline">
                Edit daily meals →
              </Link>
            </div>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
              {todayMealsSummary.rows.map((r) => (
                <div
                  key={r.member.id}
                  className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2"
                >
                  <span className="text-xs font-semibold text-slate-900">{r.member.display_name}</span>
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
                        className={`inline-flex h-6 w-6 items-center justify-center rounded text-[11px] font-semibold ${
                          on ? 'bg-teal-600 text-white' : 'bg-white text-slate-400 border border-slate-200'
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

          {/* Row 3: Live Member Balances Table */}
          <Card className="p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">Member Financial Balances</h2>
                <p className="text-xs text-slate-500">
                  Opening + Deposits + Reimb. Credits − Total Liability − Reimbursements Paid + Settlements
                </p>
              </div>
              <Link to="/settlements" className="text-xs font-medium text-teal-700 hover:underline">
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
                      className="font-semibold text-slate-900 hover:text-teal-700 hover:underline"
                    >
                      {m.displayName}
                    </Link>
                  ),
                },
                {
                  key: 'open',
                  header: 'Opening',
                  align: 'right',
                  render: (m) => <CurrencyText paisa={m.openingCreditPaisa} />,
                },
                {
                  key: 'dep',
                  header: 'Deposits',
                  align: 'right',
                  render: (m) => <CurrencyText paisa={m.depositsPaisa} />,
                },
                {
                  key: 'meals',
                  header: 'Meals (Own + Guest)',
                  align: 'right',
                  render: (m) => (
                    <span className="font-mono-num text-xs text-slate-700">
                      {formatMealUnits(m.ownMealUnitsMilli)} + {formatMealUnits(m.guestMealUnitsMilli)}
                    </span>
                  ),
                },
                {
                  key: 'food',
                  header: 'Food Cost',
                  align: 'right',
                  render: (m) => <CurrencyText paisa={m.foodLiabilityPaisa} />,
                },
                {
                  key: 'hh',
                  header: 'Household',
                  align: 'right',
                  render: (m) => <CurrencyText paisa={m.householdLiabilityPaisa} />,
                },
                {
                  key: 'net',
                  header: 'Net Balance',
                  align: 'right',
                  render: (m) => <CurrencyText paisa={m.netBalancePaisa} colorSemantic />,
                },
                {
                  key: 'status',
                  header: 'Settlement',
                  render: (m) => settlementBadge(m.settlementStatus),
                },
              ]}
            />
          </Card>

          {/* Row 4: Charts & Recent Transactions */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <Card className="p-4">
              <h2 className="text-sm font-semibold text-slate-900">Spending & Mill Rate Trend</h2>
              <p className="mb-4 text-xs text-slate-500">Computed across stored accounting months</p>
              {trends.length === 0 ? (
                <EmptyState
                  icon={<TrendingUp className="h-5 w-5" />}
                  title="No trend data yet"
                  description="Monthly spending and mill rate history will appear as months accumulate."
                />
              ) : (
                <div className="space-y-4">
                  {trends.map((t) => (
                    <div key={t.monthId} className="space-y-1.5">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-medium text-slate-800">{t.label}</span>
                        <span className="font-mono-num text-slate-600">
                          Rate: <strong className="text-slate-900">{formatBdt(t.millRatePaisa)}</strong> · Spend:{' '}
                          <strong className="text-slate-900">{formatBdt(t.totalExpensesPaisa)}</strong>
                        </span>
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <div className="h-2 overflow-hidden rounded-full bg-slate-100" title="Mill Rate">
                          <div
                            className="h-full rounded-full bg-teal-600"
                            style={{ width: `${Math.round((t.millRatePaisa / maxTrendMillRate) * 100)}%` }}
                          />
                        </div>
                        <div className="h-2 overflow-hidden rounded-full bg-slate-100" title="Total Spending">
                          <div
                            className="h-full rounded-full bg-indigo-500"
                            style={{ width: `${Math.round((t.totalExpensesPaisa / maxTrendExpense) * 100)}%` }}
                          />
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </Card>

            <Card className="p-4">
              <h2 className="text-sm font-semibold text-slate-900">Recent Transactions</h2>
              <p className="mb-3 text-xs text-slate-500">Latest posted entries for {activeMonthId}</p>
              {recentTransactions.length === 0 ? (
                <EmptyState
                  icon={<Receipt className="h-5 w-5" />}
                  title="No transactions this month"
                  description="Deposits, expenses, reimbursements, and settlements appear here automatically."
                />
              ) : (
                <div className="divide-y divide-slate-100">
                  {recentTransactions.map((tx) => (
                    <div key={tx.id} className="flex items-center justify-between gap-3 py-2.5 text-xs">
                      <div className="min-w-0">
                        <p className="truncate font-medium text-slate-800">{tx.title}</p>
                        <p className="text-slate-500">
                          {tx.date.slice(0, 10)} · {tx.subtitle}
                        </p>
                      </div>
                      <CurrencyText paisa={tx.amountPaisa} colorSemantic />
                    </div>
                  ))}
                </div>
              )}
            </Card>
          </div>
        </>
      )}
    </div>
  );
}
