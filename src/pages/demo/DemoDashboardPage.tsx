import { Link } from 'react-router-dom';
import { CalendarDays, Landmark, Receipt, TrendingUp, Users } from 'lucide-react';
import {
  AlertBanner,
  Badge,
  Card,
  CurrencyText,
  PageHeader,
  StatCard,
} from '@/components/ui/Primitives';
import { ResponsiveTable } from '@/components/ui/ResponsiveTable';
import {
  DEMO_DEPOSITS,
  DEMO_EXPENSES,
  DEMO_HISTORICAL_MONTHS,
  DEMO_MEMBER_BALANCES,
  DEMO_MONTH_SUMMARY,
  type DemoMemberBalanceRow,
} from '@/data/demoSampleData';
import { formatBdt } from '@/lib/money';

export function DemoDashboardPage() {
  const s = DEMO_MONTH_SUMMARY;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Dashboard"
        subtitle={`${s.monthLabel} · Live operational overview`}
        badge={<Badge tone="amber">Demo Data</Badge>}
        actions={
          <Link
            to="/meals"
            className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-teal-800"
          >
            <CalendarDays className="h-3.5 w-3.5" />
            Open Daily Meals
          </Link>
        }
      />

      <AlertBanner
        tone="info"
        title="Live Mill Rate & Fund Invariant Verified (Sample Preview)"
        description="Total Member Net Balances (+৳100.00) match Central Mess Fund Balance (+৳100.00). Niyam has ৳600.00 unpaid personal expense reimbursement."
      />

      {/* Row 1: 4 Key Metric Cards */}
      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Live Mill Rate"
          value={formatBdt(s.liveMillRatePaisa)}
          delta="+5.8% vs Nov"
          deltaTone="amber"
          hint="৳4,100.00 food ÷ 41.0 total meals"
          icon={<TrendingUp className="h-4 w-4 text-teal-700" />}
          highlighted
        />
        <StatCard
          label="Central Fund Balance"
          value={formatBdt(s.currentFundBalancePaisa)}
          delta="Cash on hand"
          deltaTone="emerald"
          hint="৳4,000 dep − ৳3,500 exp − ৳400 reimb"
          icon={<Landmark className="h-4 w-4" />}
        />
        <StatCard
          label="Total Expenses"
          value={formatBdt(s.foodExpensesPaisa + s.householdExpensesPaisa)}
          hint="Food ৳4,100.00 · Household ৳400.00"
          icon={<Receipt className="h-4 w-4" />}
        />
        <StatCard
          label="Total Meals & Deposits"
          value={`${s.totalMeals} meals`}
          delta={formatBdt(s.totalDepositsPaisa)}
          deltaTone="teal"
          hint={`${s.totalRegularMeals} regular + ${s.totalGuestMeals} guest meals`}
          icon={<Users className="h-4 w-4" />}
        />
      </div>

      {/* Row 2: Member Balances (Responsive Table -> Cards on Mobile) */}
      <Card className="p-4">
        <div className="mb-3 flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Member Financial Balances</h2>
            <p className="text-xs text-slate-500">
              Positive = entitled to receive from Central Fund · Negative = owes Central Fund
            </p>
          </div>
          <Badge tone="slate">4 Active Members</Badge>
        </div>

        <ResponsiveTable<DemoMemberBalanceRow>
          rows={DEMO_MEMBER_BALANCES}
          keyExtractor={(r) => r.id}
          columns={[
            {
              key: 'name',
              header: 'Member',
              render: (r) => (
                <div>
                  <span className="font-semibold text-slate-900">{r.name}</span>
                  <span className="ml-1.5 text-xs text-slate-400">{r.role}</span>
                </div>
              ),
            },
            {
              key: 'deposits',
              header: 'Deposits',
              align: 'right',
              render: (r) => <CurrencyText paisa={r.depositsPaisa} />,
            },
            {
              key: 'reimb',
              header: 'Unpaid Reimb.',
              align: 'right',
              render: (r) => (
                <CurrencyText paisa={r.personalReimbCreditPaisa - r.reimbPaidPaisa} />
              ),
            },
            {
              key: 'meals',
              header: 'Meals (Own + Guest)',
              align: 'right',
              render: (r) => (
                <span className="font-mono-num text-xs text-slate-700">
                  {r.ownMeals} + {r.guestMeals}
                </span>
              ),
            },
            {
              key: 'liability',
              header: 'Total Liability',
              align: 'right',
              render: (r) => <CurrencyText paisa={r.totalLiabilityPaisa} />,
            },
            {
              key: 'net',
              header: 'Net Balance',
              align: 'right',
              render: (r) => <CurrencyText paisa={r.netBalancePaisa} colorSemantic />,
            },
          ]}
        />
      </Card>

      {/* Row 3: Trends & Recent Activity */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card className="p-4">
          <h2 className="text-sm font-semibold text-slate-900">Mill Rate Trend (Demo History)</h2>
          <p className="mb-4 text-xs text-slate-500">Monthly per-meal rate in BDT</p>
          <div className="space-y-3">
            {DEMO_HISTORICAL_MONTHS.map((m) => {
              const pct = Math.min(100, Math.round((m.millRatePaisa / 11000) * 100));
              return (
                <div key={m.monthId} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-slate-700">{m.label}</span>
                    <span className="font-mono-num font-semibold text-slate-900">
                      {formatBdt(m.millRatePaisa)}
                    </span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                    <div
                      className="h-full rounded-full bg-teal-600"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </Card>

        <Card className="p-4">
          <h2 className="text-sm font-semibold text-slate-900">Recent Transactions</h2>
          <p className="mb-3 text-xs text-slate-500">Latest deposits & expenses (sample)</p>
          <div className="divide-y divide-slate-100">
            {DEMO_EXPENSES.map((e) => (
              <div key={e.id} className="flex items-center justify-between gap-3 py-2.5 text-xs">
                <div className="min-w-0">
                  <p className="truncate font-medium text-slate-800">{e.description}</p>
                  <p className="text-slate-500">
                    {e.date} · {e.paidBy}
                  </p>
                </div>
                <span className="font-mono-num shrink-0 font-semibold text-rose-700">
                  -{formatBdt(e.amountPaisa)}
                </span>
              </div>
            ))}
            {DEMO_DEPOSITS.slice(0, 2).map((d) => (
              <div key={d.id} className="flex items-center justify-between gap-3 py-2.5 text-xs">
                <div className="min-w-0">
                  <p className="truncate font-medium text-slate-800">
                    Deposit · {d.member} ({d.method})
                  </p>
                  <p className="text-slate-500">{d.txnCode}</p>
                </div>
                <span className="font-mono-num shrink-0 font-semibold text-emerald-700">
                  +{formatBdt(d.amountPaisa)}
                </span>
              </div>
            ))}
          </div>
        </Card>
      </div>
    </div>
  );
}
