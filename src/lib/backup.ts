import type {
  AccountingMonth,
  AuditLog,
  Deposit,
  Expense,
  FundLedgerEntry,
  FundOtherIncome,
  GuestMealEntry,
  MealEntry,
  Member,
  MemberLedgerEntry,
  MessSettings,
  MonthlyClosing,
  ReimbursementPayout,
  SettlementTransaction,
  SheetsSyncLog,
} from '../types/domain';
import { LEGACY_PROTECTED_SPREADSHEET_ID } from './sheetsExport';

export interface MessflowBackupSnapshot {
  schemaVersion: 1;
  exportedAt: string;
  settings: MessSettings;
  members: Member[];
  months: AccountingMonth[];
  mealEntries: MealEntry[];
  guestMealEntries: GuestMealEntry[];
  deposits: Deposit[];
  expenses: Expense[];
  reimbursements: ReimbursementPayout[];
  otherIncomes: FundOtherIncome[];
  settlements: SettlementTransaction[];
  memberOpeningsByMonth: Record<string, Record<string, number>>;
  monthlyClosings: MonthlyClosing[];
  fundLedgerEntries: FundLedgerEntry[];
  memberLedgerEntries: MemberLedgerEntry[];
  sheetsSyncLogs: SheetsSyncLog[];
  auditLogs: AuditLog[];
}

function isObject(val: unknown): val is Record<string, unknown> {
  return typeof val === 'object' && val !== null && !Array.isArray(val);
}

/**
 * Validates and parses a serialized MESSFLOW JSON backup payload before restore.
 */
export function parseAndValidateBackupSnapshot(rawJson: string): MessflowBackupSnapshot {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    throw new Error('Backup JSON is malformed and cannot be parsed.');
  }

  if (!isObject(parsed)) {
    throw new Error('Backup payload must be a JSON object.');
  }

  if (!isObject(parsed.settings) || typeof parsed.settings.mess_name !== 'string') {
    throw new Error('Backup payload is missing valid mess settings.');
  }

  if (
    typeof parsed.settings.google_sheet_id === 'string' &&
    parsed.settings.google_sheet_id.includes(LEGACY_PROTECTED_SPREADSHEET_ID)
  ) {
    throw new Error('Backup contains a prohibited reference to the original legacy Google Sheet.');
  }

  const requiredArrays = [
    'members',
    'months',
    'mealEntries',
    'guestMealEntries',
    'deposits',
    'expenses',
    'reimbursements',
    'otherIncomes',
    'settlements',
    'monthlyClosings',
    'fundLedgerEntries',
    'memberLedgerEntries',
    'auditLogs',
  ] as const;

  for (const key of requiredArrays) {
    if (!Array.isArray(parsed[key])) {
      throw new Error(`Backup payload is missing array "${key}".`);
    }
  }

  if ((parsed.members as Member[]).length === 0) {
    throw new Error('Backup payload cannot restore an empty member directory.');
  }

  const hasActiveAdmin = (parsed.members as Member[]).some(
    (m) => m.role === 'admin' && m.is_active,
  );
  if (!hasActiveAdmin) {
    throw new Error('Backup payload must contain at least one active administrator.');
  }

  return {
    schemaVersion: 1,
    exportedAt: typeof parsed.exportedAt === 'string' ? parsed.exportedAt : new Date().toISOString(),
    settings: parsed.settings as unknown as MessSettings,
    members: parsed.members as Member[],
    months: parsed.months as AccountingMonth[],
    mealEntries: parsed.mealEntries as MealEntry[],
    guestMealEntries: parsed.guestMealEntries as GuestMealEntry[],
    deposits: parsed.deposits as Deposit[],
    expenses: parsed.expenses as Expense[],
    reimbursements: parsed.reimbursements as ReimbursementPayout[],
    otherIncomes: parsed.otherIncomes as FundOtherIncome[],
    settlements: parsed.settlements as SettlementTransaction[],
    memberOpeningsByMonth: isObject(parsed.memberOpeningsByMonth)
      ? (parsed.memberOpeningsByMonth as Record<string, Record<string, number>>)
      : {},
    monthlyClosings: parsed.monthlyClosings as MonthlyClosing[],
    fundLedgerEntries: parsed.fundLedgerEntries as FundLedgerEntry[],
    memberLedgerEntries: parsed.memberLedgerEntries as MemberLedgerEntry[],
    sheetsSyncLogs: Array.isArray(parsed.sheetsSyncLogs) ? (parsed.sheetsSyncLogs as SheetsSyncLog[]) : [],
    auditLogs: parsed.auditLogs as AuditLog[],
  };
}
