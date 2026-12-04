import { useState } from 'react';
import {
  Activity,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  History,
  Lock,
  Printer,
  Scale,
  ShieldCheck,
} from 'lucide-react';
import { checkSupabaseConnectivity, type ConnectivityReport } from '@/lib/health';
import {
  AlertBanner,
  Badge,
  Button,
  Card,
  ConfirmDialog,
  CurrencyText,
  FieldLabel,
  PageHeader,
  StatCard,
  Tabs,
} from '@/components/ui/Primitives';
import { ResponsiveTable } from '@/components/ui/ResponsiveTable';
import {
  DEMO_HISTORICAL_MONTHS,
  DEMO_MEMBER_BALANCES,
  DEMO_MONTH_SUMMARY,
} from '@/data/demoSampleData';
import { formatBdt } from '@/lib/money';

export function DemoReportsPage() {
  const s = DEMO_MONTH_SUMMARY;
  const [syncNotice, setSyncNotice] = useState(false);

  return (
    <div className="space-y-5">
      <PageHeader
        title="Reports & Google Sheets Sync"
        subtitle="Monthly financial statements, guest/household breakdowns, and controlled export"
        badge={<Badge tone="amber">Demo Data</Badge>}
        actions={
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" onClick={() => window.print()}>
              <Printer className="h-4 w-4" />
              Print Statement
            </Button>
            <Button variant="secondary" onClick={() => setSyncNotice(true)}>
              <Download className="h-4 w-4" />
              Export CSV
            </Button>
            <Button onClick={() => setSyncNotice(true)}>
              <FileSpreadsheet className="h-4 w-4" />
              Sync to Google Sheets
            </Button>
          </div>
        }
      />

      {syncNotice && (
        <AlertBanner
          tone="info"
          title="Export & Google Sheets Sync Preview"
          description="In production, PostgreSQL remains the source of truth and syncs one-way to a dedicated reporting spreadsheet without altering your original sheet."
        />
      )}

      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Regular Meals" value={String(s.totalRegularMeals)} />
        <StatCard label="Guest Meals" value={String(s.totalGuestMeals)} hint="Separately tracked" />
        <StatCard label="Food Pool" value={formatBdt(s.foodExpensesPaisa)} />
        <StatCard label="Household Pool" value={formatBdt(s.householdExpensesPaisa)} />
      </div>

      <Card className="p-4">
        <h2 className="mb-3 text-sm font-semibold text-slate-900">
          Member Statement Breakdown ({s.monthLabel})
        </h2>
        <ResponsiveTable
          rows={DEMO_MEMBER_BALANCES}
          keyExtractor={(m) => m.id}
          columns={[
            { key: 'name', header: 'Member', render: (m) => <span className="font-semibold">{m.name}</span> },
            {
              key: 'ownFood',
              header: 'Own Food',
              align: 'right',
              render: (m) => <CurrencyText paisa={m.foodLiabilityPaisa} />,
            },
            {
              key: 'guestFood',
              header: 'Guest Food',
              align: 'right',
              render: (m) => <CurrencyText paisa={m.guestLiabilityPaisa} />,
            },
            {
              key: 'hh',
              header: 'Household',
              align: 'right',
              render: (m) => <CurrencyText paisa={m.householdLiabilityPaisa} />,
            },
            {
              key: 'credits',
              header: 'Dep + Net Reimb',
              align: 'right',
              render: (m) => (
                <CurrencyText
                  paisa={m.depositsPaisa + m.personalReimbCreditPaisa - m.reimbPaidPaisa}
                />
              ),
            },
            {
              key: 'net',
              header: 'Closing Net',
              align: 'right',
              render: (m) => <CurrencyText paisa={m.netBalancePaisa} colorSemantic />,
            },
          ]}
        />
      </Card>
    </div>
  );
}

export function DemoSettlementPage() {
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [closedPreview, setClosedPreview] = useState(false);

  const payers = DEMO_MEMBER_BALANCES.filter((m) => m.netBalancePaisa < 0);
  const receivers = DEMO_MEMBER_BALANCES.filter((m) => m.netBalancePaisa > 0);

  return (
    <div className="space-y-5">
      <PageHeader
        title="Monthly Settlement"
        subtitle="Central Mess Fund acts as the settlement intermediary (no invented P2P transfers)"
        badge={<Badge tone="amber">Demo Data</Badge>}
        actions={
          <Button onClick={() => setConfirmOpen(true)} disabled={closedPreview}>
            <Lock className="h-4 w-4" />
            {closedPreview ? 'Month Locked (Preview)' : 'Close Month & Lock'}
          </Button>
        }
      />

      {closedPreview && (
        <AlertBanner
          tone="success"
          title="Preview: Month Closing Snapshot Generated"
          description="Closing snapshot locked and unsettled balances queued for automatic carryover to January 2027 (preview only)."
        />
      )}

      {/* Pre-close Checklist */}
      <Card className="p-4">
        <h2 className="mb-3 text-sm font-semibold text-slate-900">Pre-Close Verification Checklist</h2>
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
          {[
            'Total Meals > 0 (41.0 meals recorded)',
            '0 pending member expense approvals',
            'Hamilton rounding delta: ৳0.00 exact',
          ].map((item) => (
            <div
              key={item}
              className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-xs font-medium text-emerald-900"
            >
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" />
              <span>{item}</span>
            </div>
          ))}
        </div>
      </Card>

      {/* Settlement Instructions */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card className="p-4">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-rose-800">Pay to Central Mess Fund</h2>
            <Badge tone="rose">Debtors ({payers.length})</Badge>
          </div>
          <div className="divide-y divide-slate-100">
            {payers.map((m) => (
              <div key={m.id} className="flex items-center justify-between py-3 text-sm">
                <div>
                  <span className="font-semibold text-slate-900">{m.name}</span>
                  <span className="block text-xs text-slate-500">
                    Liability {formatBdt(m.totalLiabilityPaisa)} · Deposits {formatBdt(m.depositsPaisa)}
                  </span>
                </div>
                <div className="text-right">
                  <span className="font-mono-num block font-bold text-rose-700">
                    Pay {formatBdt(Math.abs(m.netBalancePaisa))}
                  </span>
                  <span className="text-[11px] text-slate-400">to Central Fund</span>
                </div>
              </div>
            ))}
          </div>
        </Card>

        <Card className="p-4">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-emerald-800">Receive from Central Mess Fund</h2>
            <Badge tone="emerald">Creditors ({receivers.length})</Badge>
          </div>
          <div className="divide-y divide-slate-100">
            {receivers.map((m) => (
              <div key={m.id} className="flex items-center justify-between py-3 text-sm">
                <div>
                  <span className="font-semibold text-slate-900">{m.name}</span>
                  <span className="block text-xs text-slate-500">
                    {m.personalReimbCreditPaisa - m.reimbPaidPaisa > 0
                      ? `Includes ${formatBdt(m.personalReimbCreditPaisa - m.reimbPaidPaisa)} unpaid reimb.`
                      : `Includes ${m.guestMeals} hosted guest meals`}
                  </span>
                </div>
                <div className="text-right">
                  <span className="font-mono-num block font-bold text-emerald-700">
                    Receive {formatBdt(m.netBalancePaisa)}
                  </span>
                  <span className="text-[11px] text-slate-400">from Central Fund</span>
                </div>
              </div>
            ))}
          </div>
        </Card>
      </div>

      <ConfirmDialog
        open={confirmOpen}
        title="Close December 2026 (Preview)"
        description="Closing freezes this month's financial snapshot, locks meal/expense edits, and carries unsettled balances forward into January 2027."
        confirmLabel="Confirm Close Preview"
        variant="primary"
        onCancel={() => setConfirmOpen(false)}
        onConfirm={() => {
          setClosedPreview(true);
          setConfirmOpen(false);
        }}
      />
    </div>
  );
}

export function DemoHistoryPage() {
  return (
    <div className="space-y-5">
      <PageHeader
        title="Monthly History"
        subtitle="Calendar-accurate multi-month ledger archive (28/29/30/31-day months)"
        badge={<Badge tone="amber">Demo Data</Badge>}
      />

      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3">
        <StatCard
          label="Historical Periods"
          value="4 Months"
          icon={<History className="h-4 w-4" />}
        />
        <StatCard label="Closed Snapshots" value="3 Locked" hint="Read-only historical protection" />
        <StatCard label="Legacy Sheet Reference" value="Jul & Aug 2026" hint="Untouched source archive" />
      </div>

      <Card className="p-4">
        <ResponsiveTable
          rows={DEMO_HISTORICAL_MONTHS}
          keyExtractor={(h) => h.monthId}
          columns={[
            {
              key: 'month',
              header: 'Month',
              render: (h) => (
                <div>
                  <span className="font-semibold text-slate-900">{h.label}</span>
                  <span className="block text-xs text-slate-400">{h.daysCount} calendar days</span>
                </div>
              ),
            },
            {
              key: 'status',
              header: 'Status',
              render: (h) => (
                <Badge tone={h.status === 'open' ? 'emerald' : 'slate'}>{h.status}</Badge>
              ),
            },
            {
              key: 'meals',
              header: 'Total Meals',
              align: 'right',
              render: (h) => <span className="font-mono-num">{h.totalMeals}</span>,
            },
            {
              key: 'rate',
              header: 'Mill Rate',
              align: 'right',
              render: (h) => <CurrencyText paisa={h.millRatePaisa} />,
            },
            {
              key: 'food',
              header: 'Food Cost',
              align: 'right',
              render: (h) => <CurrencyText paisa={h.totalFoodPaisa} />,
            },
            {
              key: 'fund',
              header: 'Ending Fund',
              align: 'right',
              render: (h) => <CurrencyText paisa={h.fundBalancePaisa} />,
            },
          ]}
        />
      </Card>
    </div>
  );
}

export function DemoSettingsPage() {
  const [tab, setTab] = useState<'rules' | 'sheets' | 'audit'>('rules');
  const [healthReport, setHealthReport] = useState<ConnectivityReport | null>(null);
  const [checkingHealth, setCheckingHealth] = useState(false);

  const runHealthCheck = async () => {
    setCheckingHealth(true);
    try {
      const report = await checkSupabaseConnectivity();
      setHealthReport(report);
    } finally {
      setCheckingHealth(false);
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Settings"
        subtitle="Accounting configuration, Google Sheets integration, audit log & backup controls"
        badge={<Badge tone="amber">Demo Preview</Badge>}
      />

      <Tabs
        value={tab}
        onChange={setTab}
        items={[
          { id: 'rules', label: 'Accounting Rules' },
          { id: 'sheets', label: 'Google Sheets Sync' },
          { id: 'audit', label: 'Audit & Backups' },
        ]}
      />

      {tab === 'rules' && (
        <Card className="space-y-4 p-5">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <FieldLabel htmlFor="set-b" label="Breakfast Unit Weight">
              <input
                id="set-b"
                defaultValue="1.0"
                className="font-mono-num w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </FieldLabel>
            <FieldLabel htmlFor="set-l" label="Lunch Unit Weight">
              <input
                id="set-l"
                defaultValue="1.0"
                className="font-mono-num w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </FieldLabel>
            <FieldLabel htmlFor="set-d" label="Dinner Unit Weight">
              <input
                id="set-d"
                defaultValue="1.0"
                className="font-mono-num w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </FieldLabel>
          </div>
          <FieldLabel
            htmlFor="set-hh"
            label="Default Household Expense Allocation Rule"
            hint="Non-food categories (Household, Utilities, Cleaning, Maintenance, Other)"
          >
            <select
              id="set-hh"
              defaultValue="equal_active"
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm sm:max-w-md"
            >
              <option value="equal_active">Equal Split Across Active Members</option>
              <option value="meal_proportional">Proportional to Meal Units</option>
            </select>
          </FieldLabel>
        </Card>
      )}

      {tab === 'sheets' && (
        <Card className="space-y-4 p-5">
          <AlertBanner
            tone="info"
            title="PostgreSQL Primary Truth · Google Sheets Secondary Export"
            description="Original historical spreadsheet is never overwritten. Configure a dedicated reporting sheet ID for controlled one-way synchronization."
          />
          <FieldLabel htmlFor="set-gs" label="Target Reporting Google Sheet ID">
            <input
              id="set-gs"
              placeholder="Paste target spreadsheet ID (separate from original sheet)"
              className="font-mono-num w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </FieldLabel>
        </Card>
      )}

      {tab === 'audit' && (
        <Card className="space-y-4 p-5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-teal-700" />
              <h2 className="text-sm font-semibold text-slate-900">Immutable Audit & Backup Readiness</h2>
            </div>
            <Badge tone="teal">Append-Only</Badge>
          </div>
          <p className="text-xs text-slate-600">
            All deposits, expense reversals, meal toggles, member status changes, and month closings emit immutable JSON diffs into <code>audit_logs</code>.
          </p>
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
            <div className="flex items-center gap-2 text-xs text-slate-500">
              <Scale className="h-4 w-4" />
              <span>Verify Supabase Auth & PostgreSQL RLS connectivity safely (read-only).</span>
            </div>
            <Button size="sm" variant="secondary" loading={checkingHealth} onClick={() => void runHealthCheck()}>
              <Activity className="h-3.5 w-3.5" />
              Test DB & Auth Connectivity
            </Button>
          </div>
          {healthReport && (
            <AlertBanner
              tone={healthReport.databaseReachable ? 'success' : 'warning'}
              title={`Environment: ${healthReport.environment} · Supabase ${healthReport.supabaseConfigured ? 'Configured' : 'Not Configured'}`}
              description={healthReport.details}
            />
          )}
        </Card>
      )}
    </div>
  );
}
