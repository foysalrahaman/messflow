import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BarChart3, Download, FileSpreadsheet, Printer } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { useLanguage } from '@/contexts/LanguageContext';
import { RoleGuard } from '@/components/auth/RoleGuard';
import {
  AlertBanner,
  Badge,
  Button,
  Card,
  CurrencyText,
  EmptyState,
  PageHeader,
  SkeletonRow,
  StatCard,
  Tabs,
} from '@/components/ui/Primitives';
import { ResponsiveTable } from '@/components/ui/ResponsiveTable';
import { computeMonthAccounting } from '@/lib/accounting';
import { getMonthDates } from '@/lib/calendar';
import { normalizeAppError } from '@/lib/errors';
import { formatBdt, formatMealUnits } from '@/lib/money';
import {
  assertSafeTargetSpreadsheetId,
  buildStructuredSheetExport,
  computeSyncPayloadHash,
  rowsToCsv,
} from '@/lib/sheetsExport';
import type { SyncSheetsResult } from '@/lib/data/repository';
import type { Member } from '@/types/domain';

type ReportKind =
  | 'monthly'
  | 'daily'
  | 'member'
  | 'guest'
  | 'deposit'
  | 'expense'
  | 'fund'
  | 'settlement';

function downloadCsvFile(filename: string, rows: string[][]): void {
  const csv = rowsToCsv(rows);
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function ReportsPage({
  activeMonthId,
  members,
}: {
  activeMonthId: string;
  members: Member[];
}) {
  const { repository, currentMember } = useAuth();
  const { t } = useLanguage();
  const queryClient = useQueryClient();

  const [reportTab, setReportTab] = useState<ReportKind>('monthly');
  const [syncResult, setSyncResult] = useState<SyncSheetsResult | null>(null);
  const [targetSheetInput, setTargetSheetInput] = useState('');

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

  const syncLogsQuery = useQuery({
    queryKey: ['sheets-sync-logs'],
    queryFn: () => repository.listSheetsSyncLogs(20),
    enabled: Boolean(currentMember && (currentMember.role === 'admin' || currentMember.role === 'manager')),
  });

  const data = monthQuery.data;
  const extraChargesQuery = useQuery({
    queryKey: ['extra-charges', activeMonthId],
    queryFn: () => repository.listExtraCharges(activeMonthId),
    enabled: Boolean(currentMember),
  });
  const calendarDays = useMemo(() => getMonthDates(activeMonthId), [activeMonthId]);
  const memberNameMap = useMemo(
    () => new Map(members.map((m) => [m.id, m.display_name])),
    [members],
  );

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

  // Chronological Day 1..End Daily Report
  const dailyRows = useMemo(() => {
    if (!data) return [];
    return calendarDays.map((day) => {
      let b = 0;
      let l = 0;
      let d = 0;
      let regMilli = 0;
      for (const e of data.mealEntries) {
        if (e.meal_date !== day.date || !e.is_active) continue;
        regMilli += e.units_milli;
        if (e.meal_slot === 'breakfast') b += 1;
        else if (e.meal_slot === 'lunch') l += 1;
        else if (e.meal_slot === 'dinner') d += 1;
      }
      const guestMilli = data.guestMealEntries
        .filter((g) => g.meal_date === day.date && !g.is_voided)
        .reduce((acc, g) => acc + g.units_milli, 0);
      const expensePaisa = data.expenses
        .filter((e) => e.expense_date === day.date && !e.is_reversed && e.approval_status === 'approved')
        .reduce((acc, e) => acc + e.amount_paisa, 0);
      const depositPaisa = data.deposits
        .filter((dep) => dep.deposit_at.slice(0, 10) === day.date && !dep.is_reversed)
        .reduce((acc, dep) => acc + dep.amount_paisa, 0);

      return {
        date: day.date,
        weekday: day.weekday,
        b,
        l,
        d,
        regMilli,
        guestMilli,
        totalMilli: regMilli + guestMilli,
        expensePaisa,
        depositPaisa,
      };
    });
  }, [data, calendarDays]);

  const structuredExport = useMemo(() => {
    if (!data) return null;
    return buildStructuredSheetExport(
      data,
      members,
      settingsQuery.data?.default_household_rule ?? 'equal_active',
    );
  }, [data, members, settingsQuery.data?.default_household_rule]);

  const syncMutation = useMutation({
    mutationFn: async () => {
      if (!currentMember || !structuredExport) throw new Error('Data not ready');
      const configuredId = targetSheetInput.trim() || settingsQuery.data?.google_sheet_id || '';
      const safeId = assertSafeTargetSpreadsheetId(configuredId);
      const payloadHash = await computeSyncPayloadHash(structuredExport);
      return repository.syncMonthToSheets(
        {
          monthId: activeMonthId,
          spreadsheetId: safeId,
          payloadHash,
          tabs: [
            { title: structuredExport.mealsTabName, rows: structuredExport.mealsRows },
            { title: structuredExport.depositsTabName, rows: structuredExport.depositsRows },
            { title: structuredExport.expensesTabName, rows: structuredExport.expensesRows },
            { title: structuredExport.settlementTabName, rows: structuredExport.settlementRows },
          ],
        },
        currentMember.id,
      );
    },
    onSuccess: async (res) => {
      setSyncResult(res);
      await queryClient.invalidateQueries({ queryKey: ['sheets-sync-logs'] });
    },
    onError: (err) => {
      setSyncResult({ status: 'failed', message: normalizeAppError(err).message });
    },
  });

  const handleExportCsv = () => {
    if (!structuredExport || !report) return;
    if (reportTab === 'daily') {
      downloadCsvFile(`messflow-${activeMonthId}-daily.csv`, [
        ['Date', 'Weekday', 'B', 'L', 'D', 'Regular Units', 'Guest Units', 'Total Units', 'Expenses (BDT)', 'Deposits (BDT)'],
        ...dailyRows.map((r) => [
          r.date,
          r.weekday,
          String(r.b),
          String(r.l),
          String(r.d),
          formatMealUnits(r.regMilli),
          formatMealUnits(r.guestMilli),
          formatMealUnits(r.totalMilli),
          formatBdt(r.expensePaisa),
          formatBdt(r.depositPaisa),
        ]),
      ]);
    } else if (reportTab === 'deposit') {
      downloadCsvFile(`messflow-${activeMonthId}-deposits.csv`, structuredExport.depositsRows);
    } else if (reportTab === 'expense') {
      downloadCsvFile(`messflow-${activeMonthId}-expenses.csv`, structuredExport.expensesRows);
    } else if (reportTab === 'guest') {
      downloadCsvFile(`messflow-${activeMonthId}-guests.csv`, [
        ['Date', 'Slot', 'Guest Label', 'Host', 'Units', 'Status', 'Notes'],
        ...(data?.guestMealEntries ?? []).map((g) => [
          g.meal_date,
          g.meal_slot,
          g.guest_name,
          memberNameMap.get(g.host_member_id) ?? 'Unknown',
          formatMealUnits(g.units_milli),
          g.is_voided ? 'Voided' : 'Active',
          g.notes ?? '',
        ]),
      ]);
    } else if (reportTab === 'fund') {
      downloadCsvFile(`messflow-${activeMonthId}-fund.csv`, [
        ['Occurred', 'Type', 'Flow', 'Amount (BDT)', 'Note'],
        ...(data?.fundLedgerEntries ?? []).map((f) => [
          f.occurred_at.slice(0, 10),
          f.entry_type,
          f.direction,
          formatBdt(f.amount_paisa),
          f.note ?? '',
        ]),
      ]);
    } else {
      downloadCsvFile(`messflow-${activeMonthId}-settlement.csv`, structuredExport.settlementRows);
    }
  };

  return (
    <div className="space-y-5">
      <div className="print:hidden">
        <PageHeader
          title={t('Reports & Google Sheets Sync', 'রিপোর্ট ও গুগল শিট সিঙ্ক')}
          subtitle={`${activeMonthId} · ${calendarDays.length} ${t('calendar days · PostgreSQL remains primary source of truth', 'দিন · ডাটাবেস মূল উৎস হিসেবে সংরক্ষিত')}`}
          actions={
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" onClick={() => window.print()}>
                <Printer className="h-4 w-4" />
                {t('Print / Save PDF', 'প্রিন্ট / PDF সেভ')}
              </Button>
              <Button variant="secondary" onClick={handleExportCsv} disabled={!data}>
                <Download className="h-4 w-4" />
                {t('Export CSV', 'CSV ডাউনলোড')}
              </Button>
            </div>
          }
        />
      </div>

      <div className="print:hidden">
        <Tabs
          value={reportTab}
          onChange={setReportTab}
          items={[
            { id: 'monthly', label: t('Monthly', 'মাসিক') },
            { id: 'daily', label: t('Daily', 'দৈনিক') },
            { id: 'member', label: t('Member-Wise', 'মেম্বার ভিত্তিক') },
            { id: 'guest', label: t('Guests', 'গেস্ট') },
            { id: 'deposit', label: t('Deposits', 'জমা') },
            { id: 'expense', label: t('Expenses', 'খরচ') },
            { id: 'fund', label: t('Fund', 'ফান্ড') },
            { id: 'settlement', label: t('Settlement', 'নিষ্পত্তি') },
          ]}
        />
      </div>

      {monthQuery.isLoading || !report || !data ? (
        <Card className="p-5">
          <SkeletonRow rows={5} />
        </Card>
      ) : (
        <>
          {reportTab === 'monthly' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4 print:grid-cols-4 print:gap-2">
                <StatCard label={t('Live Mill Rate', 'লাইভ মিল রেট')} value={formatBdt(report.liveMillRatePaisa)} highlighted />
                <StatCard
                  label={t('Total Meal Units', 'মোট মিল ইউনিট')}
                  value={formatMealUnits(report.totalMealUnitsMilli)}
                  hint={`${t('Regular', 'নিয়মিত')} ${formatMealUnits(report.totalRegularMealUnitsMilli)} + ${t('Guest', 'গেস্ট')} ${formatMealUnits(report.totalGuestMealUnitsMilli)}`}
                />
                <StatCard
                  label={t('Total Expenses', 'মোট খরচ')}
                  value={formatBdt(report.totalExpensesPaisa)}
                  hint={`${t('Food', 'খাবার')} ${formatBdt(report.eligibleFoodExpensePaisa)} · ${t('Household', 'অন্যান্য')} ${formatBdt(report.householdExpensePaisa)}`}
                />
                <StatCard
                  label={t('Fund Balance', 'ফান্ড ব্যালেন্স')}
                  value={formatBdt(report.fundSummary.currentFundBalancePaisa)}
                  hint={`${t('Deposits', 'জমা')} ${formatBdt(report.fundSummary.totalDepositsPaisa)}`}
                />
              </div>

              <Card className="p-4">
                <h2 className="mb-3 text-sm font-semibold text-slate-900">
                  {t(`Member Financial Summary (${activeMonthId})`, `মেম্বারদের আর্থিক সারসংক্ষেপ (${activeMonthId})`)}
                </h2>
                <ResponsiveTable
                  rows={report.memberSummaries}
                  keyExtractor={(m) => m.memberId}
                  columns={[
                    { key: 'name', header: t('Member', 'মেম্বার'), render: (m) => <span className="font-medium">{m.displayName}</span> },
                    { key: 'dep', header: t('Deposits', 'জমা'), align: 'right', render: (m) => <span className="font-mono-num">{formatBdt(m.depositsPaisa)}</span> },
                    { key: 'meals', header: t('Total Units', 'মোট ইউনিট'), align: 'right', render: (m) => <span className="font-mono-num">{formatMealUnits(m.totalMealUnitsMilli)}</span> },
                    { key: 'cost', header: t('Liability', 'দেনা / খরচ'), align: 'right', render: (m) => <span className="font-mono-num">{formatBdt(m.totalLiabilityPaisa)}</span> },
                    { key: 'net', header: t('Net Balance', 'নিট ব্যালেন্স'), align: 'right', render: (m) => <CurrencyText paisa={m.netBalancePaisa} colorSemantic /> },
                    {
                      key: 'st',
                      header: t('Status', 'অবস্থা'),
                      render: (m) => (
                        <Badge tone={m.netBalancePaisa < 0 ? 'rose' : m.netBalancePaisa > 0 ? 'emerald' : 'slate'}>
                          {m.netBalancePaisa < 0
                            ? t('Member Owes', 'বাকি আছে')
                            : m.netBalancePaisa > 0
                              ? t('Fund Owes', 'পাবেন')
                              : t('Settled', 'সমান')}
                        </Badge>
                      ),
                    },
                  ]}
                />
              </Card>
            </div>
          )}

          {reportTab === 'daily' && (
            <Card className="p-4">
              <h2 className="mb-3 text-sm font-semibold text-slate-900">
                Chronological Daily Report ({calendarDays[0]?.date} to {calendarDays[calendarDays.length - 1]?.date})
              </h2>
              <ResponsiveTable
                rows={dailyRows}
                keyExtractor={(r) => r.date}
                columns={[
                  {
                    key: 'date',
                    header: 'Date & Weekday',
                    render: (r) => (
                      <span className="text-xs font-medium">
                        <span className="font-mono-num">{r.date}</span> · {r.weekday}
                      </span>
                    ),
                  },
                  {
                    key: 'bld',
                    header: 'B / L / D',
                    align: 'right',
                    render: (r) => <span className="font-mono-num text-xs">{r.b}/{r.l}/{r.d}</span>,
                  },
                  {
                    key: 'reg',
                    header: 'Regular',
                    align: 'right',
                    render: (r) => <span className="font-mono-num">{formatMealUnits(r.regMilli)}</span>,
                  },
                  {
                    key: 'gst',
                    header: 'Guest',
                    align: 'right',
                    render: (r) => <span className="font-mono-num">{formatMealUnits(r.guestMilli)}</span>,
                  },
                  {
                    key: 'exp',
                    header: 'Expenses',
                    align: 'right',
                    render: (r) => <CurrencyText paisa={r.expensePaisa} />,
                  },
                  {
                    key: 'dep',
                    header: 'Deposits',
                    align: 'right',
                    render: (r) => <CurrencyText paisa={r.depositPaisa} />,
                  },
                ]}
              />
            </Card>
          )}

          {(reportTab === 'member' || reportTab === 'settlement') && (
            <Card className="p-4">
              <h2 className="mb-3 text-sm font-semibold text-slate-900">
                {reportTab === 'member' ? 'Member-Wise Financial Report' : 'Monthly Settlement Report'}
              </h2>
              <ResponsiveTable
                rows={report.memberSummaries}
                keyExtractor={(m) => m.memberId}
                columns={[
                  { key: 'name', header: 'Member', render: (m) => <span className="font-semibold">{m.displayName}</span> },
                  { key: 'open', header: 'Opening', align: 'right', render: (m) => <CurrencyText paisa={m.openingCreditPaisa} /> },
                  { key: 'dep', header: 'Deposits', align: 'right', render: (m) => <CurrencyText paisa={m.depositsPaisa} /> },
                  {
                    key: 'meals',
                    header: 'Own + Guest Meals',
                    align: 'right',
                    render: (m) => (
                      <span className="font-mono-num text-xs">
                        {formatMealUnits(m.ownMealUnitsMilli)} + {formatMealUnits(m.guestMealUnitsMilli)}
                      </span>
                    ),
                  },
                  { key: 'food', header: 'Food Cost', align: 'right', render: (m) => <CurrencyText paisa={m.foodLiabilityPaisa} /> },
                  { key: 'hh', header: 'Household', align: 'right', render: (m) => <CurrencyText paisa={m.householdLiabilityPaisa} /> },
                  { key: 'extra', header: 'Extra', align: 'right', render: (m) => <CurrencyText paisa={m.otherChargesPaisa} /> },
                  { key: 'net', header: 'Net Balance', align: 'right', render: (m) => <CurrencyText paisa={m.netBalancePaisa} colorSemantic /> },
                ]}
              />
            </Card>
          )}

          {reportTab === 'guest' && (
            <Card className="p-4">
              <h2 className="mb-3 text-sm font-semibold text-slate-900">Guest Meal Report</h2>
              <ResponsiveTable
                rows={data.guestMealEntries}
                keyExtractor={(g) => g.id}
                emptyState={
                  <EmptyState
                    icon={<BarChart3 className="h-5 w-5" />}
                    title="No guest meals"
                    description="No guest meal records exist for this month."
                  />
                }
                columns={[
                  { key: 'date', header: 'Date', render: (g) => <span className="font-mono-num text-xs">{g.meal_date} ({g.meal_slot})</span> },
                  { key: 'guest', header: 'Guest', render: (g) => g.guest_name },
                  { key: 'host', header: 'Host', render: (g) => memberNameMap.get(g.host_member_id) ?? 'Unknown' },
                  { key: 'units', header: 'Units', align: 'right', render: (g) => formatMealUnits(g.units_milli) },
                  { key: 'st', header: 'Status', render: (g) => <Badge tone={g.is_voided ? 'rose' : 'emerald'}>{g.is_voided ? 'Voided' : 'Active'}</Badge> },
                ]}
              />
            </Card>
          )}

          {reportTab === 'deposit' && (
            <Card className="p-4">
              <h2 className="mb-3 text-sm font-semibold text-slate-900">Deposit Report</h2>
              <ResponsiveTable
                rows={data.deposits.filter((d) => !d.is_reversed)}
                keyExtractor={(d) => d.id}
                columns={[
                  { key: 'code', header: 'Txn Code', render: (d) => <span className="font-mono-num text-xs">{d.transaction_code}</span> },
                  { key: 'date', header: 'Date', render: (d) => d.deposit_at.slice(0, 10) },
                  { key: 'mem', header: 'Member', render: (d) => memberNameMap.get(d.member_id) ?? 'Unknown' },
                  { key: 'm', header: 'Method', render: (d) => d.payment_method },
                  { key: 'st', header: 'Status', render: (d) => <Badge tone={d.is_reversed ? 'rose' : 'emerald'}>{d.is_reversed ? 'Reversed' : 'Posted'}</Badge> },
                  { key: 'amt', header: 'Amount', align: 'right', render: (d) => <CurrencyText paisa={d.amount_paisa} /> },
                ]}
              />
            </Card>
          )}

          {reportTab === 'expense' && (
            <Card className="p-4">
              <h2 className="mb-3 text-sm font-semibold text-slate-900">Expense Report</h2>
              <ResponsiveTable
                rows={data.expenses.filter((e) => !e.is_reversed)}
                keyExtractor={(e) => e.id}
                columns={[
                  { key: 'code', header: 'Code', render: (e) => <span className="font-mono-num text-xs">{e.expense_code}</span> },
                  { key: 'date', header: 'Date', render: (e) => e.expense_date },
                  { key: 'cat', header: 'Category', render: (e) => e.category },
                  { key: 'desc', header: 'Description', render: (e) => e.description },
                  { key: 'src', header: 'Source', render: (e) => e.payment_source },
                  { key: 'amt', header: 'Amount', align: 'right', render: (e) => <CurrencyText paisa={e.amount_paisa} /> },
                ]}
              />
            </Card>
          )}

          {reportTab === 'fund' && (
            <Card className="p-4">
              <h2 className="mb-3 text-sm font-semibold text-slate-900">Central Fund Ledger Report</h2>
              <ResponsiveTable
                rows={data.fundLedgerEntries}
                keyExtractor={(f) => f.id}
                columns={[
                  { key: 'date', header: 'Date', render: (f) => f.occurred_at.slice(0, 10) },
                  { key: 'type', header: 'Entry Type', render: (f) => f.entry_type },
                  { key: 'dir', header: 'Flow', render: (f) => <Badge tone={f.direction === 'inflow' ? 'emerald' : 'rose'}>{f.direction}</Badge> },
                  { key: 'note', header: 'Note', render: (f) => f.note ?? '—' },
                  {
                    key: 'amt',
                    header: 'Cash Change',
                    align: 'right',
                    render: (f) => (
                      <CurrencyText
                        paisa={f.direction === 'inflow' ? f.amount_paisa : -f.amount_paisa}
                        colorSemantic
                      />
                    ),
                  },
                ]}
              />
            </Card>
          )}

          {/* Google Sheets Export & Status Panel */}
          <div className="print:hidden">
          <RoleGuard allowed={['admin', 'manager']}>
            <Card className="space-y-4 p-5">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">
                    Google Sheets Controlled Export
                  </h2>
                  <p className="text-xs text-slate-500">
                    Exports structured tabs (<code>{structuredExport?.mealsTabName}</code>,{' '}
                    <code>{structuredExport?.depositsTabName}</code>,{' '}
                    <code>{structuredExport?.expensesTabName}</code>,{' '}
                    <code>{structuredExport?.settlementTabName}</code>) without overwriting your legacy sheet.
                  </p>
                </div>
                <Button
                  loading={syncMutation.isPending}
                  onClick={() => syncMutation.mutate()}
                >
                  <FileSpreadsheet className="h-4 w-4" />
                  {t(`Sync ${activeMonthId} to Google Sheets`, `${activeMonthId} গুগল শিটে সিঙ্ক করুন`)}
                </Button>
              </div>

              <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                <input
                  type="text"
                  value={targetSheetInput}
                  onChange={(e) => setTargetSheetInput(e.target.value)}
                  placeholder={
                    settingsQuery.data?.google_sheet_id ||
                    'Target Google Sheet ID (separate from original spreadsheet)'
                  }
                  aria-label="Target Google Sheet ID"
                  className="font-mono-num w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs sm:max-w-md"
                />
              </div>

              {syncResult && (
                <AlertBanner
                  tone={
                    syncResult.status === 'success'
                      ? 'success'
                      : syncResult.status === 'skipped_duplicate'
                        ? 'info'
                        : 'error'
                  }
                  title={`Sync Status: ${syncResult.status}`}
                  description={syncResult.message}
                />
              )}

              {(syncLogsQuery.data?.length ?? 0) > 0 && (
                <ResponsiveTable
                  rows={syncLogsQuery.data ?? []}
                  keyExtractor={(l) => l.id}
                  columns={[
                    { key: 'time', header: 'Timestamp', render: (l) => <span className="font-mono-num text-xs">{l.created_at.slice(0, 19)}</span> },
                    { key: 'm', header: 'Month', render: (l) => l.month_id ?? '—' },
                    {
                      key: 'st',
                      header: 'Status',
                      render: (l) => (
                        <Badge
                          tone={
                            l.status === 'success'
                              ? 'emerald'
                              : l.status === 'skipped_duplicate'
                                ? 'indigo'
                                : 'rose'
                          }
                        >
                          {l.status}
                        </Badge>
                      ),
                    },
                    { key: 'err', header: 'Details', render: (l) => <span className="text-xs text-slate-600">{l.error_message ?? l.sheet_tabs_updated.join(', ')}</span> },
                  ]}
                />
              )}
            </Card>
          </RoleGuard>
          </div>
        </>
      )}
    </div>
  );
}
