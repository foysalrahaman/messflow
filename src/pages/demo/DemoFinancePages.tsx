import { useState } from 'react';
import { Landmark, Plus, Receipt, Wallet } from 'lucide-react';
import {
  AlertBanner,
  Badge,
  Button,
  Card,
  CurrencyText,
  FieldLabel,
  Modal,
  PageHeader,
  StatCard,
  Tabs,
} from '@/components/ui/Primitives';
import { ResponsiveTable } from '@/components/ui/ResponsiveTable';
import {
  DEMO_DEPOSITS,
  DEMO_EXPENSES,
  DEMO_MONTH_SUMMARY,
} from '@/data/demoSampleData';
import { formatBdt } from '@/lib/money';

export function DemoExpensesPage() {
  const [filterPool, setFilterPool] = useState<'all' | 'food' | 'household'>('all');
  const [modalOpen, setModalOpen] = useState(false);

  const filtered = DEMO_EXPENSES.filter((e) => {
    if (filterPool === 'food') return e.category === 'Food / Market';
    if (filterPool === 'household') return e.category !== 'Food / Market';
    return true;
  });

  return (
    <div className="space-y-5">
      <PageHeader
        title="Expenses & Reimbursements"
        subtitle="Food expenses drive the Mill Rate; personal payments create reimbursement credits (never fake deposits)"
        badge={<Badge tone="amber">Demo Data</Badge>}
        actions={
          <Button onClick={() => setModalOpen(true)}>
            <Plus className="h-4 w-4" />
            Record Expense
          </Button>
        }
      />

      <AlertBanner
        tone="warning"
        title="Unpaid Personal Reimbursement: Niyam is owed ৳600.00"
        description="Niyam paid ৳1,000.00 personally for market groceries and was reimbursed ৳400.00 from Central Fund."
        action={
          <Button size="sm" variant="secondary" onClick={() => setModalOpen(true)}>
            Preview Payout Flow
          </Button>
        }
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <Tabs
          value={filterPool}
          onChange={setFilterPool}
          items={[
            { id: 'all', label: 'All Expenses', count: DEMO_EXPENSES.length },
            { id: 'food', label: 'Food / Mill Rate' },
            { id: 'household', label: 'Household & Utilities' },
          ]}
        />
      </div>

      <Card className="p-4">
        <ResponsiveTable
          rows={filtered}
          keyExtractor={(e) => e.id}
          columns={[
            {
              key: 'desc',
              header: 'Description & Code',
              render: (e) => (
                <div>
                  <span className="font-semibold text-slate-900">{e.description}</span>
                  <span className="font-mono-num block text-[11px] text-slate-400">
                    {e.code} · {e.date}
                  </span>
                </div>
              ),
            },
            {
              key: 'category',
              header: 'Category',
              render: (e) => (
                <Badge tone={e.category === 'Food / Market' ? 'teal' : 'indigo'}>
                  {e.category}
                </Badge>
              ),
            },
            {
              key: 'source',
              header: 'Payment Source',
              render: (e) => (
                <Badge tone={e.paymentSource === 'central_fund' ? 'slate' : 'amber'}>
                  {e.paidBy}
                </Badge>
              ),
            },
            {
              key: 'amount',
              header: 'Amount',
              align: 'right',
              render: (e) => <CurrencyText paisa={e.amountPaisa} />,
            },
          ]}
        />
      </Card>

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title="Record Expense (Design Preview)"
        description="Distinguishes Food vs. Household categories and Central Fund vs. Personal payment source."
      >
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <FieldLabel htmlFor="demo-exp-amount" label="Amount (BDT)" required>
              <input
                id="demo-exp-amount"
                defaultValue="1000.00"
                className="font-mono-num w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </FieldLabel>
            <FieldLabel htmlFor="demo-exp-cat" label="Category" required>
              <select
                id="demo-exp-cat"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option>Food / Market (Mill Rate)</option>
                <option>Household essentials</option>
                <option>Utilities</option>
                <option>Cleaning</option>
                <option>Maintenance</option>
                <option>Other</option>
              </select>
            </FieldLabel>
          </div>
          <FieldLabel
            htmlFor="demo-exp-source"
            label="Payment Source"
            hint="Personal payments create a reimbursement credit rather than inflating member deposits."
          >
            <select
              id="demo-exp-source"
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              <option>Central Mess Fund</option>
              <option>Paid Personally by Member</option>
            </select>
          </FieldLabel>
          <div className="flex justify-end border-t border-slate-200 pt-4">
            <Button variant="secondary" onClick={() => setModalOpen(false)}>
              Close Preview
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}

export function DemoDepositsPage() {
  return (
    <div className="space-y-5">
      <PageHeader
        title="Member Deposits"
        subtitle="Deposits increase both Central Mess Fund cash and the depositing member's credit"
        badge={<Badge tone="amber">Demo Data</Badge>}
      />

      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3">
        <StatCard
          label="Total Deposits (Dec 2026)"
          value={formatBdt(DEMO_MONTH_SUMMARY.totalDepositsPaisa)}
          icon={<Wallet className="h-4 w-4" />}
        />
        <StatCard label="Posted Transactions" value="3" hint="Each with unique Transaction ID" />
        <StatCard
          label="Unpaid Member Deposits"
          value="Arafat (৳0.00)"
          hint="Meals consumed without advance deposit"
        />
      </div>

      <Card className="p-4">
        <ResponsiveTable
          rows={DEMO_DEPOSITS}
          keyExtractor={(d) => d.id}
          columns={[
            {
              key: 'txn',
              header: 'Transaction ID',
              render: (d) => <span className="font-mono-num text-xs font-medium">{d.txnCode}</span>,
            },
            { key: 'member', header: 'Member', render: (d) => <span className="font-semibold">{d.member}</span> },
            { key: 'date', header: 'Date & Time', render: (d) => <span className="text-xs text-slate-600">{d.dateTime}</span> },
            { key: 'method', header: 'Method', render: (d) => <Badge tone="slate">{d.method}</Badge> },
            { key: 'note', header: 'Reference', render: (d) => <span className="text-xs text-slate-500">{d.note}</span> },
            {
              key: 'amount',
              header: 'Amount',
              align: 'right',
              render: (d) => <CurrencyText paisa={d.amountPaisa} colorSemantic />,
            },
          ]}
        />
      </Card>
    </div>
  );
}

export function DemoCentralFundPage() {
  const s = DEMO_MONTH_SUMMARY;
  const ledgerRows = [
    { id: 'f1', date: '2026-12-01', type: 'Deposit (Sabbir)', dir: 'inflow', amount: 200000 },
    { id: 'f2', date: '2026-12-01', type: 'Deposit (Niyam)', dir: 'inflow', amount: 150000 },
    { id: 'f3', date: '2026-12-01', type: 'Cleaning Expense', dir: 'outflow', amount: -40000 },
    { id: 'f4', date: '2026-12-02', type: 'Deposit (Mariful)', dir: 'inflow', amount: 50000 },
    { id: 'f5', date: '2026-12-04', type: 'Market Food Expense', dir: 'outflow', amount: -310000 },
    { id: 'f6', date: '2026-12-04', type: 'Reimbursement Payout (Niyam)', dir: 'outflow', amount: -40000 },
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Central Mess Fund"
        subtitle="Cash-on-hand ledger strictly separated from individual member balances"
        badge={<Badge tone="amber">Demo Data</Badge>}
      />

      <Card className="border-teal-200 bg-teal-50/40 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs font-medium text-teal-900">
            <Landmark className="h-4 w-4 text-teal-700" />
            <span>
              Opening ({formatBdt(s.fundOpeningPaisa)}) + Deposits ({formatBdt(s.totalDepositsPaisa)}) + Other Income ({formatBdt(s.otherIncomePaisa)}) − Fund Expenses ({formatBdt(s.fundPaidExpensesPaisa)}) − Reimbursements Paid ({formatBdt(s.reimbursementsPaidPaisa)})
            </span>
          </div>
          <span className="font-mono-num text-lg font-bold text-teal-900">
            = {formatBdt(s.currentFundBalancePaisa)}
          </span>
        </div>
      </Card>

      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Deposits In" value={formatBdt(s.totalDepositsPaisa)} icon={<Wallet className="h-4 w-4" />} />
        <StatCard label="Fund Expenses Out" value={formatBdt(s.fundPaidExpensesPaisa)} icon={<Receipt className="h-4 w-4" />} />
        <StatCard label="Reimbursements Paid" value={formatBdt(s.reimbursementsPaidPaisa)} />
        <StatCard label="Current Fund Balance" value={formatBdt(s.currentFundBalancePaisa)} highlighted />
      </div>

      <Card className="p-4">
        <h2 className="mb-3 text-sm font-semibold text-slate-900">Fund Cash Ledger (Immutable Preview)</h2>
        <ResponsiveTable
          rows={ledgerRows}
          keyExtractor={(r) => r.id}
          columns={[
            { key: 'date', header: 'Date', render: (r) => <span className="text-xs text-slate-600">{r.date}</span> },
            { key: 'type', header: 'Ledger Entry', render: (r) => <span className="font-medium text-slate-800">{r.type}</span> },
            {
              key: 'dir',
              header: 'Flow',
              render: (r) => (
                <Badge tone={r.dir === 'inflow' ? 'emerald' : 'rose'}>{r.dir}</Badge>
              ),
            },
            {
              key: 'amount',
              header: 'Cash Change',
              align: 'right',
              render: (r) => <CurrencyText paisa={r.amount} colorSemantic />,
            },
          ]}
        />
      </Card>
    </div>
  );
}
