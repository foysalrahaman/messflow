import { computeMonthAccounting } from '@/lib/accounting';
import { getMonthDates } from '@/lib/calendar';
import { formatBdt, formatMealUnits } from '@/lib/money';
import type { MonthDataBundle } from '@/lib/data/repository';
import type { Member } from '@/types/domain';

export const LEGACY_PROTECTED_SPREADSHEET_ID = '1wbkwesaXXScHy5wb9OyQPLgWKzAWwasZ_EVi1pTiea0';

export interface StructuredSheetTabs {
  monthId: string;
  mealsTabName: string;
  depositsTabName: string;
  expensesTabName: string;
  settlementTabName: string;
  mealsRows: string[][];
  depositsRows: string[][];
  expensesRows: string[][];
  settlementRows: string[][];
}

export function assertSafeTargetSpreadsheetId(spreadsheetId: string): string {
  const clean = spreadsheetId.trim();
  if (!clean) {
    throw new Error('Target Google Sheet ID is required.');
  }
  if (clean.includes(LEGACY_PROTECTED_SPREADSHEET_ID)) {
    throw new Error(
      'Cannot overwrite the original historical Google Sheet. Use a dedicated reporting spreadsheet ID.',
    );
  }
  if (!/^[a-zA-Z0-9_-]{15,}$/.test(clean)) {
    throw new Error('Invalid Google Sheet ID format.');
  }
  return clean;
}

/**
 * Generates chronological (Day 1..End) Daily Meal Report rows + structured tabs
 * for Meals, Deposits, Expenses, and Settlement.
 */
export function buildStructuredSheetExport(
  bundle: MonthDataBundle,
  members: Member[],
  defaultHouseholdRule: 'equal_active' | 'meal_proportional' = 'equal_active',
): StructuredSheetTabs {
  const monthId = bundle.month.id;
  const days = getMonthDates(monthId);
  const sortedMembers = [...members].sort(
    (a, b) =>
      (a.sort_order ?? 9999) - (b.sort_order ?? 9999) ||
      a.display_name.localeCompare(b.display_name),
  );
  const memberNameMap = new Map(sortedMembers.map((m) => [m.id, m.display_name]));

  const report = computeMonthAccounting({
    month: bundle.month,
    members: sortedMembers,
    mealEntries: bundle.mealEntries,
    guestMealEntries: bundle.guestMealEntries,
    deposits: bundle.deposits,
    expenses: bundle.expenses,
    reimbursements: bundle.reimbursements,
    otherIncomes: bundle.otherIncomes,
    settlements: bundle.settlements,
    memberOpeningCreditsPaisa: bundle.memberOpenings,
    defaultHouseholdRule,
  });

  // 1. Meals Tab (Chronological Day 1..End + Member Columns + Guest Units)
  const mealsHeader = [
    'Date',
    'Weekday',
    ...sortedMembers.map((m) => m.display_name),
    'Guest Units',
    'Day Total Units',
  ];
  const mealsRows: string[][] = [mealsHeader];

  for (const day of days) {
    const row: string[] = [day.date, day.weekday];
    let regMilli = 0;
    for (const m of sortedMembers) {
      const mMilli = bundle.mealEntries
        .filter((e) => e.member_id === m.id && e.meal_date === day.date && e.is_active)
        .reduce((acc, e) => acc + e.units_milli, 0);
      regMilli += mMilli;
      row.push(formatMealUnits(mMilli));
    }
    const guestMilli = bundle.guestMealEntries
      .filter((g) => g.meal_date === day.date && !g.is_voided)
      .reduce((acc, g) => acc + g.units_milli, 0);
    row.push(formatMealUnits(guestMilli));
    row.push(formatMealUnits(regMilli + guestMilli));
    mealsRows.push(row);
  }

  mealsRows.push([
    'TOTAL',
    `${days.length} days`,
    ...sortedMembers.map((m) => {
      const s = report.memberSummaries.find((x) => x.memberId === m.id);
      return formatMealUnits(s?.ownMealUnitsMilli ?? 0);
    }),
    formatMealUnits(report.totalGuestMealUnitsMilli),
    formatMealUnits(report.totalMealUnitsMilli),
  ]);

  // 2. Deposits Tab
  const depositsRows: string[][] = [
    ['Transaction ID', 'Date', 'Member', 'Method', 'Reference', 'Note', 'Status', 'Amount (BDT)'],
    ...[...bundle.deposits]
      .sort((a, b) => a.deposit_at.localeCompare(b.deposit_at))
      .map((d) => [
        d.transaction_code,
        d.deposit_at.slice(0, 10),
        memberNameMap.get(d.member_id) ?? 'Unknown',
        d.payment_method,
        d.reference_code ?? '',
        d.reference_note ?? '',
        d.is_reversed
          ? 'Reversed'
          : (d.approval_status ?? 'approved') === 'pending'
            ? 'Pending Approval'
            : d.approval_status === 'rejected'
              ? 'Rejected'
              : 'Posted',
        formatBdt(d.amount_paisa),
      ]),
  ];

  // 3. Expenses Tab
  const expensesRows: string[][] = [
    ['Expense Code', 'Date', 'Category', 'Description', 'Payment Source', 'Paid By', 'Status', 'Amount (BDT)'],
    ...[...bundle.expenses]
      .sort((a, b) => a.expense_date.localeCompare(b.expense_date))
      .map((e) => [
        e.expense_code,
        e.expense_date,
        e.category,
        e.description,
        e.payment_source,
        e.paid_by_member_id ? (memberNameMap.get(e.paid_by_member_id) ?? 'Member') : 'Central Fund',
        e.is_reversed ? 'Reversed' : e.approval_status,
        formatBdt(e.amount_paisa),
      ]),
  ];

  // 4. Settlement Tab
  const settlementRows: string[][] = [
    ['Month', monthId, 'Status', bundle.month.status.toUpperCase()],
    ['Live Mill Rate', formatBdt(report.liveMillRatePaisa), 'Total Meals', formatMealUnits(report.totalMealUnitsMilli)],
    ['Food Pool', formatBdt(report.eligibleFoodExpensePaisa), 'Household Pool', formatBdt(report.householdExpensePaisa)],
    ['Central Fund Balance', formatBdt(report.fundSummary.currentFundBalancePaisa), 'Total Deposits', formatBdt(report.fundSummary.totalDepositsPaisa)],
    [],
    [
      'Member',
      'Opening',
      'Deposits',
      'Reimb. Credits',
      'Reimb. Paid',
      'Own Meals',
      'Guest Meals',
      'Food Cost',
      'Household',
      'Net Balance',
      'Settlement Instruction',
    ],
    ...report.memberSummaries.map((ms) => [
      ms.displayName,
      formatBdt(ms.openingCreditPaisa),
      formatBdt(ms.depositsPaisa),
      formatBdt(ms.approvedReimbursementCreditsPaisa),
      formatBdt(ms.reimbursementsPaidPaisa),
      formatMealUnits(ms.ownMealUnitsMilli),
      formatMealUnits(ms.guestMealUnitsMilli),
      formatBdt(ms.foodLiabilityPaisa),
      formatBdt(ms.householdLiabilityPaisa),
      formatBdt(ms.netBalancePaisa),
      ms.settlementStatus === 'member_owes_fund'
        ? `Pay ${formatBdt(Math.abs(ms.netBalancePaisa))} to Central Fund`
        : ms.settlementStatus === 'fund_owes_member'
          ? `Receive ${formatBdt(ms.netBalancePaisa)} from Central Fund`
          : 'Settled',
    ]),
  ];

  return {
    monthId,
    mealsTabName: `${monthId}_Meals`,
    depositsTabName: `${monthId}_Deposits`,
    expensesTabName: `${monthId}_Expenses`,
    settlementTabName: `${monthId}_Settlement`,
    mealsRows,
    depositsRows,
    expensesRows,
    settlementRows,
  };
}

/**
 * Deterministic SHA-256 hash of structured tabs for duplicate-export prevention.
 */
export async function computeSyncPayloadHash(tabs: StructuredSheetTabs): Promise<string> {
  const canonical = JSON.stringify({
    monthId: tabs.monthId,
    mealsRows: tabs.mealsRows,
    depositsRows: tabs.depositsRows,
    expensesRows: tabs.expensesRows,
    settlementRows: tabs.settlementRows,
  });

  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const bytes = new TextEncoder().encode(canonical);
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }

  // Fallback deterministic FNV-1a hex if WebCrypto subtle is unavailable
  let h = 0x811c9dc5;
  for (let i = 0; i < canonical.length; i++) {
    h ^= canonical.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return `fnv-${(h >>> 0).toString(16).padStart(8, '0')}`;
}

export function rowsToCsv(rows: string[][]): string {
  const escapeCell = (val: string): string => {
    if (/[",\n\r]/.test(val)) {
      return `"${val.replace(/"/g, '""')}"`;
    }
    return val;
  };
  return `\uFEFF${rows.map((r) => r.map(escapeCell).join(',')).join('\r\n')}`;
}
