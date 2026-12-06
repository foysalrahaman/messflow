import { computeMonthAccounting } from '@/lib/accounting';
import { getCurrentMonthId, getMonthStartEnd, parseMonthId, shiftMonthId } from '@/lib/calendar';
import { formatBdtShort } from '@/lib/money';
import type {
  AccountingMonth,
  AnnouncementCategory,
  AuditLog,
  BillPayment,
  ChatMessage,
  DeleteMemberResult,
  Deposit,
  Expense,
  ExtraMemberCharge,
  FundLedgerEntry,
  FundOtherIncome,
  GuestMealEntry,
  InAppNotification,
  MealEntry,
  MealSlot,
  Member,
  MemberJoinRequest,
  MemberLedgerEntry,
  MessAnnouncement,
  MessNotice,
  MessPoll,
  MessSettings,
  MonthlyClosing,
  NotificationPreference,
  NotificationType,
  PushSubscriptionRecord,
  RecurringBill,
  ReimbursementPayout,
  SettlementTransaction,
  SheetsSyncLog,
} from '@/types/domain';
import type {
  AddGuestMealInput,
  AddGuestStayInput,
  CorrectDepositInput,
  CorrectExpenseInput,
  CreateMemberInput,
  MemberHistoryBundle,
  MessRepository,
  MonthDataBundle,
  PayReimbursementInput,
  RecordDepositInput,
  RecordExpenseInput,
  RecordOtherIncomeInput,
  RecordSettlementInput,
  SyncSheetsInput,
  SyncSheetsResult,
  UpdateGuestMealInput,
  UpdateMemberInput,
  UpdateSettingsInput,
} from './repository';
import { parseAndValidateBackupSnapshot } from '@/lib/backup';
import { LEGACY_PROTECTED_SPREADSHEET_ID } from '@/lib/sheetsExport';

const STORAGE_KEY = 'messflow_local_db_v1';

export interface LocalDbState {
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
  sheetsSyncLogs: SheetsSyncLog[];
  memberLedgerEntries: MemberLedgerEntry[];
  auditLogs: AuditLog[];
  recurringBills?: RecurringBill[];
  notices?: MessNotice[];
  joinRequests?: MemberJoinRequest[];
  billPayments?: BillPayment[];
  extraCharges?: ExtraMemberCharge[];
  chatMessages?: ChatMessage[];
  announcements?: MessAnnouncement[];
  polls?: MessPoll[];
  inAppNotifications?: InAppNotification[];
  notificationPreferences?: NotificationPreference[];
  pushSubscriptions?: PushSubscriptionRecord[];
}

function nowIso(): string {
  return new Date().toISOString();
}

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function makeUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

function makeCode(prefix: string, monthId: string): string {
  const rand = makeUuid().replace(/-/g, '').slice(0, 6).toUpperCase();
  return `${prefix}-${monthId.replace('-', '')}-${rand}`;
}

const INITIAL_MEMBER_SEEDS: Array<{ display_name: string; role: 'admin' | 'member' }> = [
  { display_name: 'Sabbir', role: 'admin' },
  { display_name: 'Niyam', role: 'member' },
  { display_name: 'Mariful', role: 'member' },
  { display_name: 'Arafat', role: 'member' },
];

export function createInitialLocalDb(): LocalDbState {
  const ts = nowIso();
  const today = todayIso();
  const currentMonthId = getCurrentMonthId();
  const { year, month } = parseMonthId(currentMonthId);
  const { startDate, endDate } = getMonthStartEnd(currentMonthId);

  const members: Member[] = INITIAL_MEMBER_SEEDS.map((seed, idx) => ({
    id: makeUuid(),
    display_name: seed.display_name,
    full_name: seed.display_name,
    email: null,
    phone: null,
    role: seed.role,
    auth_user_id: null,
    is_active: true,
    joined_on: today,
    left_on: null,
    initial_opening_balance_paisa: 0,
    notes: null,
    sort_order: idx + 1,
    created_at: ts,
    updated_at: ts,
  }));

  return {
    settings: {
      id: 1,
      mess_name: 'MESSFLOW',
      currency_code: 'BDT',
      breakfast_units_milli: 1000,
      lunch_units_milli: 1000,
      dinner_units_milli: 1000,
      default_household_rule: 'equal_active',
      member_self_meal_edit: true,
      daily_meal_cutoff_time: null,
      target_meal_rate_paisa: null,
      google_sheet_id: null,
      updated_at: ts,
    },
    members,
    months: [
      {
        id: currentMonthId,
        year,
        month,
        start_date: startDate,
        end_date: endDate,
        status: 'open',
        fund_opening_balance_paisa: 0,
        closed_at: null,
        closed_by: null,
      },
    ],
    mealEntries: [],
    guestMealEntries: [],
    deposits: [],
    expenses: [],
    reimbursements: [],
    otherIncomes: [],
    settlements: [],
    memberOpeningsByMonth: {},
    monthlyClosings: [],
    fundLedgerEntries: [],
    sheetsSyncLogs: [],
    memberLedgerEntries: [],
    auditLogs: [],
  };
}

export function ensureInitialMembersSeeded(state: LocalDbState): LocalDbState {
  const normalized: LocalDbState = {
    ...state,
    reimbursements: state.reimbursements ?? [],
    otherIncomes: state.otherIncomes ?? [],
    settlements: state.settlements ?? [],
    memberOpeningsByMonth: state.memberOpeningsByMonth ?? {},
    monthlyClosings: state.monthlyClosings ?? [],
    fundLedgerEntries: state.fundLedgerEntries ?? [],
    sheetsSyncLogs: state.sheetsSyncLogs ?? [],
  };
  const existingNames = new Set(normalized.members.map((m) => m.display_name));
  const ts = nowIso();
  const today = todayIso();
  let changed = false;

  for (const seed of INITIAL_MEMBER_SEEDS) {
    if (!existingNames.has(seed.display_name)) {
      normalized.members.push({
        id: makeUuid(),
        display_name: seed.display_name,
        full_name: seed.display_name,
        email: null,
        phone: null,
        role: seed.role,
        auth_user_id: null,
        is_active: true,
        joined_on: today,
        left_on: null,
        initial_opening_balance_paisa: 0,
        notes: null,
        created_at: ts,
        updated_at: ts,
      });
      changed = true;
    }
  }
  return changed ? { ...normalized, members: [...normalized.members] } : normalized;
}

export class LocalMessRepository implements MessRepository {
  readonly mode = 'local' as const;
  private state: LocalDbState;
  private readonly persistToStorage: boolean;

  constructor(initialState?: LocalDbState, persistToStorage = true) {
    this.persistToStorage = persistToStorage;
    if (initialState) {
      this.state = ensureInitialMembersSeeded(structuredClone(initialState));
    } else {
      this.state = this.load();
    }
  }

  private load(): LocalDbState {
    try {
      if (
        this.persistToStorage &&
        typeof window !== 'undefined' &&
        typeof window.localStorage?.getItem === 'function'
      ) {
        const raw = window.localStorage.getItem(STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw) as LocalDbState;
          return ensureInitialMembersSeeded(parsed);
        }
      }
    } catch {
      // Fall back to fresh DB if storage unavailable or corrupted
    }
    const fresh = createInitialLocalDb();
    this.save(fresh);
    return fresh;
  }

  private save(next: LocalDbState = this.state): void {
    this.state = next;
    try {
      if (
        this.persistToStorage &&
        typeof window !== 'undefined' &&
        typeof window.localStorage?.setItem === 'function'
      ) {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      }
    } catch {
      // Ignore storage write errors in restricted runtimes
    }
  }

  getSnapshot(): LocalDbState {
    return structuredClone(this.state);
  }

  seedTestDependency(fn: (state: LocalDbState) => void): void {
    const next = structuredClone(this.state);
    fn(next);
    this.save(next);
  }

  private getActor(actorMemberId: string): Member {
    const actor = this.state.members.find((m) => m.id === actorMemberId);
    if (!actor) throw new Error('Authenticated member profile not found.');
    return actor;
  }

  private assertAdmin(actorMemberId: string): Member {
    const actor = this.getActor(actorMemberId);
    if (actor.role !== 'admin') throw new Error('Only administrators can perform this action.');
    return actor;
  }

  private assertAdminOrManager(actorMemberId: string): Member {
    const actor = this.getActor(actorMemberId);
    if (actor.role !== 'admin' && actor.role !== 'manager') {
      throw new Error('Only administrators or managers can perform this action.');
    }
    return actor;
  }

  private resolveOpenMonthForDate(next: LocalDbState, dateIso: string): AccountingMonth {
    const monthId = dateIso.slice(0, 7);
    let month = next.months.find((m) => m.id === monthId);
    if (!month) {
      const { year, month: mNum } = parseMonthId(monthId);
      const { startDate, endDate } = getMonthStartEnd(monthId);
      month = {
        id: monthId,
        year,
        month: mNum,
        start_date: startDate,
        end_date: endDate,
        status: 'open',
        fund_opening_balance_paisa: 0,
        closed_at: null,
        closed_by: null,
      };
      next.months.push(month);
    }
    if (month.status === 'closed') {
      throw new Error(`Accounting month ${monthId} is closed and locked against direct edits.`);
    }
    return month;
  }

  async getSettings(): Promise<MessSettings> {
    return structuredClone(this.state.settings);
  }

  async updateSettings(input: UpdateSettingsInput, actorMemberId: string): Promise<MessSettings> {
    const actor = this.assertAdmin(actorMemberId);
    if (input.google_sheet_id?.includes(LEGACY_PROTECTED_SPREADSHEET_ID)) {
      throw new Error(
        'Refusing to target the original historical spreadsheet. Use a separate reporting Sheet ID.',
      );
    }
    const bUnits = Math.trunc(input.breakfast_units_milli);
    const lUnits = Math.trunc(input.lunch_units_milli);
    const dUnits = Math.trunc(input.dinner_units_milli);
    if (bUnits < 0 || lUnits < 0 || dUnits < 0 || bUnits + lUnits + dUnits <= 0) {
      throw new Error('Meal unit weights must be non-negative and total at least 1 milli-unit.');
    }
    const next = structuredClone(this.state);
    const ts = nowIso();
    next.settings = {
      ...next.settings,
      mess_name: input.mess_name.trim() || next.settings.mess_name,
      breakfast_units_milli: bUnits,
      lunch_units_milli: lUnits,
      dinner_units_milli: dUnits,
      default_household_rule: input.default_household_rule,
      member_self_meal_edit: input.member_self_meal_edit,
      target_meal_rate_paisa:
        input.target_meal_rate_paisa === undefined
          ? next.settings.target_meal_rate_paisa ?? null
          : input.target_meal_rate_paisa,
      google_sheet_id: input.google_sheet_id?.trim() || null,
      updated_at: ts,
    };
    next.auditLogs.unshift({
      id: makeUuid(),
      table_name: 'mess_settings',
      record_id: '1',
      action: 'UPDATE_SETTINGS',
      actor_member_id: actor.id,
      reason: 'Updated mess settings',
      created_at: ts,
    });
    this.save(next);
    return structuredClone(next.settings);
  }

  async listMembers(): Promise<Member[]> {
    return structuredClone(this.state.members).sort(
      (a, b) =>
        (a.sort_order ?? 9999) - (b.sort_order ?? 9999) ||
        a.display_name.localeCompare(b.display_name),
    );
  }

  async getMemberById(memberId: string): Promise<Member | null> {
    const found = this.state.members.find((m) => m.id === memberId);
    return found ? structuredClone(found) : null;
  }

  async createMember(input: CreateMemberInput, actorMemberId: string): Promise<Member> {
    this.assertAdmin(actorMemberId);
    const displayName = input.display_name.trim();
    const fullName = input.full_name.trim();
    if (!displayName || !fullName) {
      throw new Error('Display name and full name are required.');
    }
    if (this.state.members.some((m) => m.display_name.toLowerCase() === displayName.toLowerCase())) {
      throw new Error(`Member "${displayName}" already exists.`);
    }

    const maxOrder = Math.max(0, ...this.state.members.map((m) => m.sort_order ?? 0));
    const ts = nowIso();
    const member: Member = {
      id: makeUuid(),
      display_name: displayName,
      full_name: fullName,
      email: input.email?.trim() || null,
      phone: input.phone?.trim() || null,
      role: input.role,
      auth_user_id: null,
      is_active: true,
      joined_on: input.joined_on || todayIso(),
      left_on: null,
      initial_opening_balance_paisa: Math.trunc(input.initial_opening_balance_paisa ?? 0),
      notes: input.notes?.trim() || null,
      sort_order: maxOrder + 1,
      created_at: ts,
      updated_at: ts,
    };

    const next = structuredClone(this.state);
    next.members.push(member);
    next.auditLogs.unshift({
      id: makeUuid(),
      table_name: 'members',
      record_id: member.id,
      action: 'CREATE_MEMBER',
      actor_member_id: actorMemberId,
      reason: `Created member ${member.display_name}`,
      created_at: ts,
    });
    this.save(next);
    return structuredClone(member);
  }

  async reorderMembers(orderedMemberIds: string[], actorMemberId: string): Promise<void> {
    this.assertAdmin(actorMemberId);
    const next = structuredClone(this.state);
    const rank = new Map(orderedMemberIds.map((id, idx) => [id, idx + 1]));
    let fallback = orderedMemberIds.length + 1;
    next.members = next.members.map((m) => ({
      ...m,
      sort_order: rank.get(m.id) ?? fallback++,
      updated_at: nowIso(),
    }));
    next.auditLogs.unshift({
      id: makeUuid(),
      table_name: 'members',
      record_id: actorMemberId,
      action: 'REORDER_MEMBERS',
      actor_member_id: actorMemberId,
      reason: 'Updated member display order',
      created_at: nowIso(),
    });
    this.save(next);
  }

  async updateMember(input: UpdateMemberInput, actorMemberId: string): Promise<Member> {
    this.assertAdmin(actorMemberId);
    const next = structuredClone(this.state);
    const idx = next.members.findIndex((m) => m.id === input.id);
    if (idx === -1) throw new Error('Member not found.');

    const displayName = input.display_name.trim();
    if (
      next.members.some(
        (m) => m.id !== input.id && m.display_name.toLowerCase() === displayName.toLowerCase(),
      )
    ) {
      throw new Error(`Another member with display name "${displayName}" already exists.`);
    }

    const existing = next.members[idx];
    if (
      existing.role === 'admin' &&
      existing.is_active &&
      (input.role !== 'admin' || !input.is_active)
    ) {
      const otherActiveAdmins = next.members.filter(
        (m) => m.id !== input.id && m.role === 'admin' && m.is_active,
      ).length;
      if (otherActiveAdmins === 0) {
        throw new Error('Cannot demote or deactivate the last active administrator.');
      }
    }
    const ts = nowIso();
    const updated: Member = {
      ...existing,
      display_name: displayName,
      full_name: input.full_name.trim(),
      email: input.email?.trim() || null,
      phone: input.phone?.trim() || null,
      role: input.role,
      is_active: input.is_active,
      inactive_reason: input.is_active ? null : (input.inactive_reason ?? existing.inactive_reason ?? 'meals_only'),
      left_on: input.is_active ? null : input.left_on ?? existing.left_on ?? todayIso(),
      notes: input.notes?.trim() || null,
      updated_at: ts,
    };
    next.members[idx] = updated;
    next.auditLogs.unshift({
      id: makeUuid(),
      table_name: 'members',
      record_id: updated.id,
      action: 'UPDATE_MEMBER',
      actor_member_id: actorMemberId,
      reason: `Updated member ${updated.display_name} (active=${updated.is_active})`,
      created_at: ts,
    });
    this.save(next);
    return structuredClone(updated);
  }

  async deleteMemberIfUnused(memberId: string, actorMemberId: string): Promise<DeleteMemberResult> {
    this.assertAdmin(actorMemberId);
    const target = this.state.members.find((m) => m.id === memberId);
    if (!target) throw new Error('Member not found.');

    const meals = this.state.mealEntries.filter((e) => e.member_id === memberId).length;
    const guests = this.state.guestMealEntries.filter(
      (g) => g.host_member_id === memberId || g.recorded_by === memberId,
    ).length;
    const deposits = this.state.deposits.filter(
      (d) => d.member_id === memberId || d.recorded_by === memberId,
    ).length;
    const expenses = this.state.expenses.filter(
      (e) => e.paid_by_member_id === memberId || e.recorded_by === memberId,
    ).length;
    const ledger = this.state.memberLedgerEntries.filter((l) => l.member_id === memberId).length;
    const reimb = this.state.reimbursements.filter(
      (r) => r.member_id === memberId || r.recorded_by === memberId,
    ).length;

    if (meals + guests + deposits + expenses + ledger + reimb > 0) {
      return {
        deleted: false,
        reason: `Cannot permanently delete ${target.display_name} because historical records exist (meals: ${meals}, guests: ${guests}, deposits: ${deposits}, expenses: ${expenses}, ledger: ${ledger}, reimbursements: ${reimb}). Deactivate the member instead.`,
        dependencies: { meals, guests, deposits, expenses, ledger, reimbursements: reimb },
      };
    }

    const next = structuredClone(this.state);
    next.members = next.members.filter((m) => m.id !== memberId);
    next.auditLogs.unshift({
      id: makeUuid(),
      table_name: 'members',
      record_id: memberId,
      action: 'DELETE_UNUSED_MEMBER',
      actor_member_id: actorMemberId,
      reason: `Permanently deleted unused member ${target.display_name}`,
      created_at: nowIso(),
    });
    this.save(next);
    return { deleted: true };
  }

  async listMonths(): Promise<AccountingMonth[]> {
    return structuredClone(this.state.months).sort((a, b) => b.id.localeCompare(a.id));
  }

  async ensureMonth(monthId: string): Promise<AccountingMonth> {
    const existing = this.state.months.find((m) => m.id === monthId);
    if (existing) return structuredClone(existing);
    const { year, month } = parseMonthId(monthId);
    const { startDate, endDate } = getMonthStartEnd(monthId);
    const created: AccountingMonth = {
      id: monthId,
      year,
      month,
      start_date: startDate,
      end_date: endDate,
      status: 'open',
      fund_opening_balance_paisa: 0,
      closed_at: null,
      closed_by: null,
    };
    const next = structuredClone(this.state);
    next.months.push(created);
    this.save(next);
    return structuredClone(created);
  }

  private purgeExpiredTrashInPlace(): void {
    const cutoff = Date.now() - 7 * 86_400_000;
    const openMonths = new Set(
      this.state.months.filter((m) => m.status === 'open').map((m) => m.id),
    );
    const expiredExpIds = new Set(
      this.state.expenses
        .filter(
          (e) =>
            e.is_reversed &&
            e.reversed_at &&
            openMonths.has(e.month_id) &&
            Date.parse(e.reversed_at) < cutoff,
        )
        .map((e) => e.id),
    );
    const expiredDepIds = new Set(
      this.state.deposits
        .filter(
          (d) =>
            d.is_reversed &&
            d.reversed_at &&
            openMonths.has(d.month_id) &&
            Date.parse(d.reversed_at) < cutoff,
        )
        .map((d) => d.id),
    );
    if (expiredExpIds.size === 0 && expiredDepIds.size === 0) return;

    const next = structuredClone(this.state);
    if (expiredExpIds.size > 0) {
      next.expenses = next.expenses.filter((e) => !expiredExpIds.has(e.id));
      next.fundLedgerEntries = next.fundLedgerEntries.filter(
        (f) => !(f.source_table === 'expenses' && expiredExpIds.has(f.source_id)),
      );
      next.memberLedgerEntries = next.memberLedgerEntries.filter(
        (m) => !(m.source_table === 'expenses' && expiredExpIds.has(m.source_id)),
      );
    }
    if (expiredDepIds.size > 0) {
      next.deposits = next.deposits.filter((d) => !expiredDepIds.has(d.id));
      next.fundLedgerEntries = next.fundLedgerEntries.filter(
        (f) => !(f.source_table === 'deposits' && expiredDepIds.has(f.source_id)),
      );
      next.memberLedgerEntries = next.memberLedgerEntries.filter(
        (m) => !(m.source_table === 'deposits' && expiredDepIds.has(m.source_id)),
      );
    }
    this.save(next);
  }

  async getMonthData(monthId: string): Promise<MonthDataBundle> {
    this.purgeExpiredTrashInPlace();
    const month = await this.ensureMonth(monthId);
    return {
      month,
      mealEntries: structuredClone(this.state.mealEntries.filter((e) => e.month_id === monthId)),
      guestMealEntries: structuredClone(
        this.state.guestMealEntries
          .filter((g) => g.month_id === monthId)
          .sort((a, b) => b.meal_date.localeCompare(a.meal_date)),
      ),
      deposits: structuredClone(
        this.state.deposits
          .filter((d) => d.month_id === monthId)
          .sort((a, b) => b.deposit_at.localeCompare(a.deposit_at)),
      ),
      expenses: structuredClone(
        this.state.expenses
          .filter((e) => e.month_id === monthId)
          .sort((a, b) => b.expense_date.localeCompare(a.expense_date)),
      ),
      reimbursements: structuredClone(
        this.state.reimbursements
          .filter((r) => r.month_id === monthId)
          .sort((a, b) => b.payout_at.localeCompare(a.payout_at)),
      ),
      otherIncomes: structuredClone(
        this.state.otherIncomes
          .filter((o) => o.month_id === monthId)
          .sort((a, b) => b.income_at.localeCompare(a.income_at)),
      ),
      fundLedgerEntries: structuredClone(
        this.state.fundLedgerEntries
          .filter((f) => f.month_id === monthId)
          .sort((a, b) => b.occurred_at.localeCompare(a.occurred_at)),
      ),
      settlements: structuredClone(
        this.state.settlements
          .filter((s) => s.month_id === monthId)
          .sort((a, b) => b.settled_at.localeCompare(a.settled_at)),
      ),
      memberOpenings: structuredClone(this.state.memberOpeningsByMonth[monthId] ?? {}),
      closingSnapshot: structuredClone(
        this.state.monthlyClosings.find((c) => c.month_id === monthId) ?? null,
      ),
    };
  }

  async getAllMonthsSummaryData() {
    return structuredClone({
      months: [...this.state.months].sort((a, b) => a.id.localeCompare(b.id)),
      mealEntries: this.state.mealEntries,
      guestMealEntries: this.state.guestMealEntries,
      deposits: this.state.deposits,
      expenses: this.state.expenses,
      reimbursements: this.state.reimbursements,
      otherIncomes: this.state.otherIncomes,
      settlements: this.state.settlements,
      memberOpeningsByMonth: this.state.memberOpeningsByMonth,
    });
  }

  async setMealEntry(
    mealDate: string,
    memberId: string,
    mealSlot: MealSlot,
    isActive: boolean,
    actorMemberId: string,
    unitsMilliOverride?: number,
  ): Promise<MealEntry> {
    const actor = this.getActor(actorMemberId);
    if (actor.role === 'viewer') throw new Error('Viewers cannot modify meals.');
    if (
      actor.role === 'member' &&
      (actor.id !== memberId || !this.state.settings.member_self_meal_edit)
    ) {
      throw new Error('You are only permitted to update your own meals.');
    }

    const next = structuredClone(this.state);
    const month = this.resolveOpenMonthForDate(next, mealDate);
    const defaultUnits =
      mealSlot === 'breakfast'
        ? next.settings.breakfast_units_milli
        : mealSlot === 'lunch'
          ? next.settings.lunch_units_milli
          : next.settings.dinner_units_milli;
    const units = unitsMilliOverride && unitsMilliOverride > 0 ? unitsMilliOverride : defaultUnits;

    const ts = nowIso();
    const idx = next.mealEntries.findIndex(
      (e) => e.member_id === memberId && e.meal_date === mealDate && e.meal_slot === mealSlot,
    );

    let saved: MealEntry;
    if (idx >= 0) {
      saved = {
        ...next.mealEntries[idx],
        is_active: isActive,
        units_milli: units,
        updated_by: actor.id,
        updated_at: ts,
      };
      next.mealEntries[idx] = saved;
    } else {
      saved = {
        id: makeUuid(),
        month_id: month.id,
        member_id: memberId,
        meal_date: mealDate,
        meal_slot: mealSlot,
        units_milli: units,
        is_active: isActive,
        updated_by: actor.id,
        updated_at: ts,
      };
      next.mealEntries.push(saved);
    }

    next.auditLogs.unshift({
      id: makeUuid(),
      table_name: 'meal_entries',
      record_id: saved.id,
      action: isActive ? 'MEAL_ACTIVATED' : 'MEAL_DEACTIVATED',
      actor_member_id: actor.id,
      reason: `${mealSlot} on ${mealDate} set to ${isActive}`,
      created_at: ts,
    });
    this.save(next);
    return structuredClone(saved);
  }

  async bulkSetDayMeals(
    mealDate: string,
    memberId: string,
    mode: 'all' | 'none',
    actorMemberId: string,
  ): Promise<MealEntry[]> {
    const slots: MealSlot[] = ['breakfast', 'lunch', 'dinner'];
    const results: MealEntry[] = [];
    for (const slot of slots) {
      results.push(await this.setMealEntry(mealDate, memberId, slot, mode === 'all', actorMemberId));
    }
    return results;
  }

  async addGuestMeal(input: AddGuestMealInput, actorMemberId: string): Promise<GuestMealEntry> {
    const actor = this.getActor(actorMemberId);
    if (actor.role === 'viewer') throw new Error('Viewers cannot log guest meals.');
    if (actor.role === 'member' && actor.id !== input.host_member_id) {
      throw new Error('Members can only log guests under themselves.');
    }
    if (!input.guest_name.trim()) throw new Error('Guest name is required.');
    if (input.units_milli <= 0) throw new Error('Guest meal units must be positive.');

    const next = structuredClone(this.state);
    const month = this.resolveOpenMonthForDate(next, input.meal_date);
    const ts = nowIso();
    const row: GuestMealEntry = {
      id: makeUuid(),
      month_id: month.id,
      host_member_id: input.host_member_id,
      guest_name: input.guest_name.trim(),
      meal_date: input.meal_date,
      meal_slot: input.meal_slot,
      units_milli: Math.trunc(input.units_milli),
      notes: input.notes?.trim() || null,
      is_voided: false,
      recorded_by: actor.id,
      created_at: ts,
    };
    next.guestMealEntries.unshift(row);
    next.auditLogs.unshift({
      id: makeUuid(),
      table_name: 'guest_meal_entries',
      record_id: row.id,
      action: 'ADD_GUEST_MEAL',
      actor_member_id: actor.id,
      reason: `Guest ${row.guest_name} hosted on ${row.meal_date}`,
      created_at: ts,
    });
    this.save(next);
    return structuredClone(row);
  }

  async addGuestStay(input: AddGuestStayInput, actorMemberId: string): Promise<GuestMealEntry[]> {
    if (!input.start_date || !input.end_date || input.end_date < input.start_date) {
      throw new Error('End date must be on or after start date.');
    }
    if (input.meal_slots.length === 0) {
      throw new Error('Select at least one meal slot.');
    }

    const created: GuestMealEntry[] = [];
    const cursor = new Date(`${input.start_date}T00:00:00Z`);
    const end = new Date(`${input.end_date}T00:00:00Z`);

    while (cursor <= end) {
      const dateStr = cursor.toISOString().slice(0, 10);
      for (const slot of input.meal_slots) {
        const entry = await this.addGuestMeal(
          {
            host_member_id: input.host_member_id,
            guest_name: input.guest_name,
            meal_date: dateStr,
            meal_slot: slot,
            units_milli: input.units_milli,
            notes: input.notes,
          },
          actorMemberId,
        );
        created.push(entry);
      }
      cursor.setUTCDate(cursor.getUTCDate() + 1);
    }
    return created;
  }

  async updateGuestMeal(
    input: UpdateGuestMealInput,
    actorMemberId: string,
  ): Promise<GuestMealEntry> {
    const actor = this.getActor(actorMemberId);
    if (actor.role === 'viewer') throw new Error('Viewers cannot edit guest meals.');
    if (!input.guest_name.trim()) throw new Error('Guest name is required.');
    if (input.units_milli <= 0) throw new Error('Guest meal units must be positive.');
    if (!input.reason.trim()) throw new Error('Correction reason is required.');

    const next = structuredClone(this.state);
    const idx = next.guestMealEntries.findIndex((g) => g.id === input.id);
    if (idx === -1) throw new Error('Guest meal entry not found.');
    const existing = next.guestMealEntries[idx];
    if (existing.is_voided) throw new Error('Voided guest meal entries cannot be edited.');
    if (
      actor.role === 'member' &&
      (actor.id !== existing.host_member_id || actor.id !== input.host_member_id)
    ) {
      throw new Error('Members can only correct their own hosted guest meals.');
    }

    this.resolveOpenMonthForDate(next, existing.meal_date);
    const targetMonth = this.resolveOpenMonthForDate(next, input.meal_date);

    const updated: GuestMealEntry = {
      ...existing,
      month_id: targetMonth.id,
      host_member_id: input.host_member_id,
      guest_name: input.guest_name.trim(),
      meal_date: input.meal_date,
      meal_slot: input.meal_slot,
      units_milli: Math.trunc(input.units_milli),
      notes: input.notes?.trim() || null,
    };
    next.guestMealEntries[idx] = updated;
    next.auditLogs.unshift({
      id: makeUuid(),
      table_name: 'guest_meal_entries',
      record_id: updated.id,
      action: 'UPDATE_GUEST_MEAL',
      actor_member_id: actor.id,
      reason: input.reason.trim(),
      created_at: nowIso(),
    });
    this.save(next);
    return structuredClone(updated);
  }

  async voidGuestMeal(
    guestMealId: string,
    reason: string,
    actorMemberId: string,
  ): Promise<GuestMealEntry> {
    const actor = this.assertAdminOrManager(actorMemberId);
    if (!reason.trim()) throw new Error('A void reason is required.');

    const next = structuredClone(this.state);
    const idx = next.guestMealEntries.findIndex((g) => g.id === guestMealId);
    if (idx === -1) throw new Error('Guest meal entry not found.');

    this.resolveOpenMonthForDate(next, next.guestMealEntries[idx].meal_date);
    const updated: GuestMealEntry = { ...next.guestMealEntries[idx], is_voided: true };
    next.guestMealEntries[idx] = updated;
    next.auditLogs.unshift({
      id: makeUuid(),
      table_name: 'guest_meal_entries',
      record_id: updated.id,
      action: 'VOID_GUEST_MEAL',
      actor_member_id: actor.id,
      reason: reason.trim(),
      created_at: nowIso(),
    });
    this.save(next);
    return structuredClone(updated);
  }

  private postDepositLedgerEntries(
    next: LocalDbState,
    deposit: Deposit,
    actorId: string,
  ): void {
    next.fundLedgerEntries.unshift({
      id: makeUuid(),
      month_id: deposit.month_id,
      entry_type: 'deposit',
      direction: 'inflow',
      amount_paisa: deposit.amount_paisa,
      source_table: 'deposits',
      source_id: deposit.id,
      occurred_at: deposit.deposit_at,
      recorded_by: actorId,
      note: deposit.reference_note ?? deposit.transaction_code,
    });
    next.memberLedgerEntries.unshift({
      id: makeUuid(),
      month_id: deposit.month_id,
      member_id: deposit.member_id,
      entry_type: 'deposit',
      signed_amount_paisa: deposit.amount_paisa,
      source_table: 'deposits',
      source_id: deposit.id,
      occurred_at: deposit.deposit_at,
      recorded_by: actorId,
      note: deposit.reference_note ?? deposit.transaction_code,
    });
  }

  private emitSystemChatMessage(
    next: LocalDbState,
    senderId: string,
    body: string,
    recipientId: string | null = null,
    ts: string = nowIso(),
  ): void {
    const msg: ChatMessage = {
      id: makeUuid(),
      sender_id: senderId,
      recipient_id: recipientId,
      body,
      reply_to_id: null,
      reactions: [],
      read_by_member_ids: [senderId],
      is_edited: false,
      edited_at: null,
      is_deleted: false,
      deleted_at: null,
      deleted_by: null,
      created_at: ts,
      updated_at: ts,
    };
    next.chatMessages = [...(next.chatMessages ?? []), msg];
  }

  private pushSystemNotification(
    next: LocalDbState,
    input: {
      member_id: string;
      type: NotificationType;
      title: string;
      body: string;
      link: string;
      dedup_key: string;
      metadata?: Record<string, unknown>;
      ts?: string;
    },
  ): void {
    const list = next.inAppNotifications ?? [];
    if (list.some((n) => n.member_id === input.member_id && n.dedup_key === input.dedup_key)) {
      return;
    }
    next.inAppNotifications = [
      {
        id: makeUuid(),
        member_id: input.member_id,
        type: input.type,
        title: input.title,
        body: input.body,
        link: input.link,
        dedup_key: input.dedup_key,
        metadata: input.metadata ?? {},
        is_read: false,
        read_at: null,
        created_at: input.ts ?? nowIso(),
      },
      ...list,
    ];
  }

  async recordDeposit(input: RecordDepositInput, actorMemberId: string): Promise<Deposit> {
    const actor = this.getActor(actorMemberId);
    if (actor.role === 'viewer') throw new Error('Viewers cannot submit deposits.');
    const existing = this.state.deposits.find((d) => d.idempotency_key === input.idempotency_key);
    if (existing) return structuredClone(existing);
    if (input.amount_paisa <= 0) throw new Error('Deposit amount must be positive.');

    const next = structuredClone(this.state);
    const targetMember = next.members.find((m) => m.id === input.member_id);
    if (!targetMember) throw new Error('Member not found.');
    const month = this.resolveOpenMonthForDate(next, input.deposit_at.slice(0, 10));
    const ts = nowIso();
    const code = makeCode('DEP', month.id);
    const isAdmin = actor.role === 'admin';
    const approvalStatus = isAdmin ? 'approved' : 'pending';
    const amtText = formatBdtShort(Math.trunc(input.amount_paisa));

    const deposit: Deposit = {
      id: makeUuid(),
      transaction_code: code,
      idempotency_key: input.idempotency_key,
      month_id: month.id,
      member_id: input.member_id,
      amount_paisa: Math.trunc(input.amount_paisa),
      deposit_at: input.deposit_at || ts,
      payment_method: input.payment_method,
      reference_code: input.reference_code?.trim() || null,
      reference_note: input.reference_note?.trim() || null,
      approval_status: approvalStatus,
      approved_by: isAdmin ? actor.id : null,
      approved_at: isAdmin ? ts : null,
      rejection_reason: null,
      recorded_by: actor.id,
      is_reversed: false,
      reversed_at: null,
      reversed_by: null,
      reversal_reason: null,
      created_at: ts,
    };

    next.deposits.unshift(deposit);

    if (approvalStatus === 'approved') {
      this.postDepositLedgerEntries(next, deposit, actor.id);
      this.emitSystemChatMessage(
        next,
        actor.id,
        `${targetMember.display_name} has deposited ${amtText}.`,
        null,
        ts,
      );
      for (const m of next.members.filter((mem) => mem.is_active && mem.role !== 'viewer')) {
        this.pushSystemNotification(next, {
          member_id: m.id,
          type: 'transaction_approved',
          title: 'New Deposit Recorded',
          body: `${targetMember.display_name} deposited ${amtText}${deposit.reference_note ? ` (${deposit.reference_note})` : ''}.`,
          link: '/deposits',
          dedup_key: `dep-approved:${deposit.id}`,
          metadata: {
            deposit_id: deposit.id,
            member_id: deposit.member_id,
            amount_paisa: deposit.amount_paisa,
            actor_member_id: actor.id,
          },
          ts,
        });
      }
    } else {
      for (const admin of next.members.filter((mem) => mem.is_active && mem.role === 'admin')) {
        this.pushSystemNotification(next, {
          member_id: admin.id,
          type: 'deposit_approval',
          title: 'Deposit Approval Needed',
          body: `${actor.display_name} submitted a deposit of ${amtText} for ${targetMember.display_name}.`,
          link: '/deposits',
          dedup_key: `dep-pending:${deposit.id}`,
          metadata: {
            deposit_id: deposit.id,
            member_id: deposit.member_id,
            amount_paisa: deposit.amount_paisa,
            actor_member_id: actor.id,
          },
          ts,
        });
      }
    }

    next.auditLogs.unshift({
      id: makeUuid(),
      table_name: 'deposits',
      record_id: deposit.id,
      action: approvalStatus === 'approved' ? 'RECORD_DEPOSIT' : 'SUBMIT_DEPOSIT_PENDING',
      actor_member_id: actor.id,
      reason: `Deposit ${code}`,
      created_at: ts,
    });
    this.save(next);
    return structuredClone(deposit);
  }

  async approveDeposit(
    depositId: string,
    approve: boolean,
    actorMemberId: string,
    reason?: string | null,
  ): Promise<Deposit> {
    const actor = this.assertAdmin(actorMemberId);
    const next = structuredClone(this.state);
    const idx = next.deposits.findIndex((d) => d.id === depositId);
    if (idx === -1) throw new Error('Deposit not found.');
    const existing = next.deposits[idx];
    if ((existing.approval_status ?? 'approved') !== 'pending') {
      return structuredClone(existing);
    }

    this.resolveOpenMonthForDate(next, existing.deposit_at.slice(0, 10));
    const ts = nowIso();
    const cleanReason = reason?.trim() || null;
    const updated: Deposit = {
      ...existing,
      approval_status: approve ? 'approved' : 'rejected',
      approved_by: actor.id,
      approved_at: ts,
      rejection_reason: approve ? null : cleanReason,
    };
    next.deposits[idx] = updated;

    const targetMember = next.members.find((m) => m.id === updated.member_id);
    const submitterId = updated.recorded_by || updated.member_id;
    const amtText = formatBdtShort(updated.amount_paisa);

    if (approve) {
      this.postDepositLedgerEntries(next, updated, actor.id);
      this.emitSystemChatMessage(
        next,
        actor.id,
        `${targetMember?.display_name ?? 'Member'} has deposited ${amtText}.`,
        null,
        ts,
      );
      for (const m of next.members.filter((mem) => mem.is_active && mem.role !== 'viewer')) {
        this.pushSystemNotification(next, {
          member_id: m.id,
          type: 'transaction_approved',
          title: 'Deposit Approved',
          body: `${targetMember?.display_name ?? 'Member'} deposited ${amtText}${updated.reference_note ? ` (${updated.reference_note})` : ''}.`,
          link: '/deposits',
          dedup_key: `dep-approved:${updated.id}`,
          metadata: {
            deposit_id: updated.id,
            member_id: updated.member_id,
            amount_paisa: updated.amount_paisa,
            actor_member_id: actor.id,
          },
          ts,
        });
      }
      if (submitterId && submitterId !== actor.id) {
        this.emitSystemChatMessage(
          next,
          actor.id,
          `Your deposit of ${amtText} has been approved by Admin.`,
          submitterId,
          ts,
        );
      }
    } else {
      if (submitterId) {
        this.pushSystemNotification(next, {
          member_id: submitterId,
          type: 'transaction_rejected',
          title: 'Deposit Request Rejected',
          body: `Your deposit request of ${amtText} was rejected by Admin.${cleanReason ? ` Reason: ${cleanReason}` : ''}`,
          link: '/deposits',
          dedup_key: `dep-rejected:${updated.id}`,
          metadata: {
            deposit_id: updated.id,
            member_id: updated.member_id,
            amount_paisa: updated.amount_paisa,
            actor_member_id: actor.id,
          },
          ts,
        });
      }
      if (submitterId && submitterId !== actor.id) {
        this.emitSystemChatMessage(
          next,
          actor.id,
          `Your deposit request of ${amtText} has been rejected by Admin.${cleanReason ? ` Reason: ${cleanReason}` : ''}`,
          submitterId,
          ts,
        );
      }
    }

    next.auditLogs.unshift({
      id: makeUuid(),
      table_name: 'deposits',
      record_id: updated.id,
      action: approve ? 'APPROVE_DEPOSIT' : 'REJECT_DEPOSIT',
      actor_member_id: actor.id,
      reason: cleanReason ?? `Deposit ${updated.transaction_code}`,
      created_at: ts,
    });
    this.save(next);
    return structuredClone(updated);
  }

  async correctDeposit(input: CorrectDepositInput, actorMemberId: string): Promise<Deposit> {
    this.assertAdminOrManager(actorMemberId);
    const existing = this.state.deposits.find((d) => d.idempotency_key === input.idempotency_key);
    if (existing) return structuredClone(existing);

    await this.reverseDeposit(input.original_deposit_id, input.reason, actorMemberId);
    const created = await this.recordDeposit(input, actorMemberId);
    const next = structuredClone(this.state);
    const idx = next.deposits.findIndex((d) => d.id === created.id);
    if (idx >= 0) {
      next.deposits[idx].supersedes_deposit_id = input.original_deposit_id;
      this.save(next);
      return structuredClone(next.deposits[idx]);
    }
    return created;
  }

  async reverseDeposit(depositId: string, reason: string, actorMemberId: string): Promise<Deposit> {
    const actor = this.assertAdminOrManager(actorMemberId);
    if (!reason.trim()) throw new Error('Reversal reason is required.');

    const next = structuredClone(this.state);
    const idx = next.deposits.findIndex((d) => d.id === depositId);
    if (idx === -1) throw new Error('Deposit not found.');
    const existing = next.deposits[idx];
    if (existing.is_reversed) return structuredClone(existing);

    this.resolveOpenMonthForDate(next, existing.deposit_at.slice(0, 10));
    const ts = nowIso();
    const updated: Deposit = {
      ...existing,
      is_reversed: true,
      reversed_at: ts,
      reversed_by: actor.id,
      reversal_reason: reason.trim(),
    };
    next.deposits[idx] = updated;

    next.fundLedgerEntries.unshift({
      id: makeUuid(),
      month_id: existing.month_id,
      entry_type: 'deposit_reversal',
      direction: 'outflow',
      amount_paisa: existing.amount_paisa,
      source_table: 'deposits',
      source_id: existing.id,
      occurred_at: ts,
      recorded_by: actor.id,
      note: reason.trim(),
    });
    next.memberLedgerEntries.unshift({
      id: makeUuid(),
      month_id: existing.month_id,
      member_id: existing.member_id,
      entry_type: 'deposit_reversal',
      signed_amount_paisa: -existing.amount_paisa,
      source_table: 'deposits',
      source_id: existing.id,
      occurred_at: ts,
      recorded_by: actor.id,
      note: reason.trim(),
    });
    next.auditLogs.unshift({
      id: makeUuid(),
      table_name: 'deposits',
      record_id: existing.id,
      action: 'REVERSE_DEPOSIT',
      actor_member_id: actor.id,
      reason: reason.trim(),
      created_at: ts,
    });
    this.save(next);
    return structuredClone(updated);
  }

  async restoreDeposit(depositId: string, actorMemberId: string): Promise<Deposit> {
    const actor = this.assertAdminOrManager(actorMemberId);
    const next = structuredClone(this.state);
    const idx = next.deposits.findIndex((d) => d.id === depositId);
    if (idx === -1) throw new Error('Deposit not found.');
    const existing = next.deposits[idx];
    if (!existing.is_reversed) return structuredClone(existing);

    this.resolveOpenMonthForDate(next, existing.deposit_at.slice(0, 10));
    const ts = nowIso();
    const updated: Deposit = {
      ...existing,
      is_reversed: false,
      reversed_at: null,
      reversed_by: null,
      reversal_reason: null,
    };
    next.deposits[idx] = updated;

    next.fundLedgerEntries.unshift({
      id: makeUuid(),
      month_id: existing.month_id,
      entry_type: 'deposit',
      direction: 'inflow',
      amount_paisa: existing.amount_paisa,
      source_table: 'deposits',
      source_id: existing.id,
      occurred_at: ts,
      recorded_by: actor.id,
      note: `Restored deposit ${existing.transaction_code}`,
    });
    next.memberLedgerEntries.unshift({
      id: makeUuid(),
      month_id: existing.month_id,
      member_id: existing.member_id,
      entry_type: 'deposit',
      signed_amount_paisa: existing.amount_paisa,
      source_table: 'deposits',
      source_id: existing.id,
      occurred_at: ts,
      recorded_by: actor.id,
      note: `Restored deposit ${existing.transaction_code}`,
    });
    next.auditLogs.unshift({
      id: makeUuid(),
      table_name: 'deposits',
      record_id: existing.id,
      action: 'RESTORE_DEPOSIT',
      actor_member_id: actor.id,
      reason: `Restored reversed deposit ${existing.transaction_code}`,
      created_at: ts,
    });
    this.save(next);
    return structuredClone(updated);
  }

  async deleteReversedDeposit(depositId: string, actorMemberId: string): Promise<void> {
    const actor = this.assertAdmin(actorMemberId);
    const next = structuredClone(this.state);
    const idx = next.deposits.findIndex((d) => d.id === depositId);
    if (idx === -1) throw new Error('Deposit not found.');
    const existing = next.deposits[idx];
    if (!existing.is_reversed) {
      throw new Error('Only already-reversed deposits can be permanently removed.');
    }
    this.resolveOpenMonthForDate(next, existing.deposit_at.slice(0, 10));
    next.deposits.splice(idx, 1);
    next.fundLedgerEntries = next.fundLedgerEntries.filter(
      (f) => !(f.source_table === 'deposits' && f.source_id === existing.id),
    );
    next.memberLedgerEntries = next.memberLedgerEntries.filter(
      (m) => !(m.source_table === 'deposits' && m.source_id === existing.id),
    );
    next.auditLogs.unshift({
      id: makeUuid(),
      table_name: 'deposits',
      record_id: existing.id,
      action: 'REVERSED_DEPOSIT_DELETED',
      actor_member_id: actor.id,
      reason: 'Admin removed reversed deposit entry',
      created_at: nowIso(),
    });
    this.save(next);
  }

  async recordOtherIncome(
    input: RecordOtherIncomeInput,
    actorMemberId: string,
  ): Promise<FundOtherIncome> {
    const actor = this.assertAdminOrManager(actorMemberId);
    const existing = this.state.otherIncomes.find((o) => o.idempotency_key === input.idempotency_key);
    if (existing) return structuredClone(existing);
    if (input.amount_paisa <= 0) throw new Error('Income amount must be positive.');
    if (!input.source_label.trim()) throw new Error('Source label is required.');

    const next = structuredClone(this.state);
    const month = this.resolveOpenMonthForDate(next, input.income_at.slice(0, 10));
    const ts = nowIso();
    const code = makeCode('INC', month.id);

    const row: FundOtherIncome = {
      id: makeUuid(),
      income_code: code,
      idempotency_key: input.idempotency_key,
      month_id: month.id,
      amount_paisa: Math.trunc(input.amount_paisa),
      income_at: input.income_at || ts,
      source_label: input.source_label.trim(),
      note: input.note?.trim() || null,
      recorded_by: actor.id,
      is_reversed: false,
      reversed_at: null,
      reversed_by: null,
      reversal_reason: null,
      created_at: ts,
    };

    next.otherIncomes.unshift(row);
    next.fundLedgerEntries.unshift({
      id: makeUuid(),
      month_id: month.id,
      entry_type: 'other_income',
      direction: 'inflow',
      amount_paisa: row.amount_paisa,
      source_table: 'fund_other_incomes',
      source_id: row.id,
      occurred_at: row.income_at,
      recorded_by: actor.id,
      note: row.source_label,
    });
    next.auditLogs.unshift({
      id: makeUuid(),
      table_name: 'fund_other_incomes',
      record_id: row.id,
      action: 'RECORD_OTHER_INCOME',
      actor_member_id: actor.id,
      reason: row.source_label,
      created_at: ts,
    });
    this.save(next);
    return structuredClone(row);
  }

  async reverseOtherIncome(
    incomeId: string,
    reason: string,
    actorMemberId: string,
  ): Promise<FundOtherIncome> {
    const actor = this.assertAdminOrManager(actorMemberId);
    if (!reason.trim()) throw new Error('Reversal reason is required.');

    const next = structuredClone(this.state);
    const idx = next.otherIncomes.findIndex((o) => o.id === incomeId);
    if (idx === -1) throw new Error('Other income entry not found.');
    const existing = next.otherIncomes[idx];
    if (existing.is_reversed) return structuredClone(existing);

    this.resolveOpenMonthForDate(next, existing.income_at.slice(0, 10));
    const ts = nowIso();
    const updated: FundOtherIncome = {
      ...existing,
      is_reversed: true,
      reversed_at: ts,
      reversed_by: actor.id,
      reversal_reason: reason.trim(),
    };
    next.otherIncomes[idx] = updated;
    next.fundLedgerEntries.unshift({
      id: makeUuid(),
      month_id: existing.month_id,
      entry_type: 'other_income_reversal',
      direction: 'outflow',
      amount_paisa: existing.amount_paisa,
      source_table: 'fund_other_incomes',
      source_id: existing.id,
      occurred_at: ts,
      recorded_by: actor.id,
      note: reason.trim(),
    });
    next.auditLogs.unshift({
      id: makeUuid(),
      table_name: 'fund_other_incomes',
      record_id: existing.id,
      action: 'REVERSE_OTHER_INCOME',
      actor_member_id: actor.id,
      reason: reason.trim(),
      created_at: ts,
    });
    this.save(next);
    return structuredClone(updated);
  }

  async recordExpense(input: RecordExpenseInput, actorMemberId: string): Promise<Expense> {
    const actor = this.getActor(actorMemberId);
    if (actor.role === 'viewer') throw new Error('Viewers cannot record expenses.');
    const existing = this.state.expenses.find((e) => e.idempotency_key === input.idempotency_key);
    if (existing) return structuredClone(existing);
    if (input.amount_paisa <= 0) throw new Error('Expense amount must be positive.');
    if (!input.description.trim()) throw new Error('Expense description is required.');
    if (input.payment_source === 'personal_member' && !input.paid_by_member_id) {
      throw new Error('Select the member who paid personally.');
    }

    const next = structuredClone(this.state);
    const month = this.resolveOpenMonthForDate(next, input.expense_date);
    const isFood = input.category === 'food_market';
    const rule = isFood ? 'meal_rate' : input.allocation_rule === 'meal_rate' ? 'equal_active' : input.allocation_rule;
    const isAdmin = actor.role === 'admin';
    const approvalStatus = isAdmin ? 'approved' : 'pending';
    const ts = nowIso();
    const code = makeCode('EXP', month.id);
    const amtText = formatBdtShort(Math.trunc(input.amount_paisa));

    const expense: Expense = {
      id: makeUuid(),
      expense_code: code,
      idempotency_key: input.idempotency_key,
      month_id: month.id,
      expense_date: input.expense_date,
      category: input.category,
      is_food_eligible: isFood,
      allocation_rule: rule,
      amount_paisa: Math.trunc(input.amount_paisa),
      description: input.description.trim(),
      notes: input.notes?.trim() || null,
      payment_source: input.payment_source,
      paid_by_member_id:
        input.payment_source === 'personal_member' ? input.paid_by_member_id ?? null : null,
      approval_status: approvalStatus,
      approved_by: isAdmin ? actor.id : null,
      approved_at: isAdmin ? ts : null,
      rejection_reason: null,
      receipt_path: input.receipt_path ?? null,
      recorded_by: actor.id,
      is_reversed: false,
      reversed_at: null,
      reversed_by: null,
      reversal_reason: null,
      created_at: ts,
    };

    next.expenses.unshift(expense);
    if (approvalStatus === 'approved') {
      this.postExpenseLedgerEntries(next, expense, actor.id);
      this.emitSystemChatMessage(
        next,
        actor.id,
        `${amtText} has been spent on ${expense.description}.`,
        null,
        ts,
      );
      for (const m of next.members.filter((mem) => mem.is_active && mem.role !== 'viewer')) {
        this.pushSystemNotification(next, {
          member_id: m.id,
          type: 'transaction_approved',
          title: 'New Expense Recorded',
          body: `${actor.display_name} recorded ${amtText} for ${expense.description}.`,
          link: '/expenses',
          dedup_key: `exp-approved:${expense.id}`,
          metadata: {
            expense_id: expense.id,
            amount_paisa: expense.amount_paisa,
            actor_member_id: actor.id,
          },
          ts,
        });
      }
    } else {
      for (const admin of next.members.filter((mem) => mem.is_active && mem.role === 'admin')) {
        this.pushSystemNotification(next, {
          member_id: admin.id,
          type: 'expense_approval',
          title: 'Expense Approval Needed',
          body: `${actor.display_name} submitted an expense of ${amtText} for ${expense.description}.`,
          link: '/expenses',
          dedup_key: `exp-pending:${expense.id}`,
          metadata: {
            expense_id: expense.id,
            amount_paisa: expense.amount_paisa,
            actor_member_id: actor.id,
          },
          ts,
        });
      }
    }

    next.auditLogs.unshift({
      id: makeUuid(),
      table_name: 'expenses',
      record_id: expense.id,
      action: approvalStatus === 'approved' ? 'RECORD_EXPENSE' : 'SUBMIT_EXPENSE_PENDING',
      actor_member_id: actor.id,
      reason: expense.description,
      created_at: ts,
    });
    this.save(next);
    return structuredClone(expense);
  }

  private postExpenseLedgerEntries(
    next: LocalDbState,
    expense: Expense,
    actorId: string,
  ): void {
    if (expense.payment_source === 'central_fund') {
      next.fundLedgerEntries.unshift({
        id: makeUuid(),
        month_id: expense.month_id,
        entry_type: 'fund_expense',
        direction: 'outflow',
        amount_paisa: expense.amount_paisa,
        source_table: 'expenses',
        source_id: expense.id,
        occurred_at: `${expense.expense_date}T12:00:00.000Z`,
        recorded_by: actorId,
        note: expense.description,
      });
    } else if (expense.paid_by_member_id) {
      next.memberLedgerEntries.unshift({
        id: makeUuid(),
        month_id: expense.month_id,
        member_id: expense.paid_by_member_id,
        entry_type: 'personal_expense_credit',
        signed_amount_paisa: expense.amount_paisa,
        source_table: 'expenses',
        source_id: expense.id,
        occurred_at: `${expense.expense_date}T12:00:00.000Z`,
        recorded_by: actorId,
        note: expense.description,
      });
    }
  }

  async correctExpense(input: CorrectExpenseInput, actorMemberId: string): Promise<Expense> {
    this.assertAdminOrManager(actorMemberId);
    const existing = this.state.expenses.find((e) => e.idempotency_key === input.idempotency_key);
    if (existing) return structuredClone(existing);

    await this.reverseExpense(input.original_expense_id, input.reason, actorMemberId);
    const created = await this.recordExpense(input, actorMemberId);
    const next = structuredClone(this.state);
    const idx = next.expenses.findIndex((e) => e.id === created.id);
    if (idx >= 0) {
      next.expenses[idx].supersedes_expense_id = input.original_expense_id;
      this.save(next);
      return structuredClone(next.expenses[idx]);
    }
    return created;
  }

  async approveExpense(
    expenseId: string,
    approve: boolean,
    actorMemberId: string,
    reason?: string | null,
  ): Promise<Expense> {
    const actor = this.assertAdmin(actorMemberId);
    const next = structuredClone(this.state);
    const idx = next.expenses.findIndex((e) => e.id === expenseId);
    if (idx === -1) throw new Error('Expense not found.');
    const existing = next.expenses[idx];
    if (existing.approval_status !== 'pending') return structuredClone(existing);

    this.resolveOpenMonthForDate(next, existing.expense_date);
    const ts = nowIso();
    const cleanReason = reason?.trim() || null;
    const updated: Expense = {
      ...existing,
      approval_status: approve ? 'approved' : 'rejected',
      approved_by: actor.id,
      approved_at: ts,
      rejection_reason: approve ? null : cleanReason,
    };
    next.expenses[idx] = updated;

    const submitterId = updated.recorded_by || updated.paid_by_member_id;
    const submitter = submitterId ? next.members.find((m) => m.id === submitterId) : undefined;
    const amtText = formatBdtShort(updated.amount_paisa);

    if (approve) {
      this.postExpenseLedgerEntries(next, updated, actor.id);
      this.emitSystemChatMessage(
        next,
        actor.id,
        `${amtText} has been spent on ${updated.description}.`,
        null,
        ts,
      );
      for (const m of next.members.filter((mem) => mem.is_active && mem.role !== 'viewer')) {
        this.pushSystemNotification(next, {
          member_id: m.id,
          type: 'transaction_approved',
          title: 'Expense Approved',
          body: `${submitter?.display_name ?? 'Member'}'s expense of ${amtText} for ${updated.description} was approved.`,
          link: '/expenses',
          dedup_key: `exp-approved:${updated.id}`,
          metadata: {
            expense_id: updated.id,
            amount_paisa: updated.amount_paisa,
            actor_member_id: actor.id,
          },
          ts,
        });
      }
      if (submitterId && submitterId !== actor.id) {
        this.emitSystemChatMessage(
          next,
          actor.id,
          `Your expense of ${amtText} has been approved by Admin.`,
          submitterId,
          ts,
        );
      }
    } else {
      if (submitterId) {
        this.pushSystemNotification(next, {
          member_id: submitterId,
          type: 'transaction_rejected',
          title: 'Expense Request Rejected',
          body: `Your expense request of ${amtText} (${updated.description}) was rejected by Admin.${cleanReason ? ` Reason: ${cleanReason}` : ''}`,
          link: '/expenses',
          dedup_key: `exp-rejected:${updated.id}`,
          metadata: {
            expense_id: updated.id,
            amount_paisa: updated.amount_paisa,
            actor_member_id: actor.id,
          },
          ts,
        });
      }
      if (submitterId && submitterId !== actor.id) {
        this.emitSystemChatMessage(
          next,
          actor.id,
          `Your expense request of ${amtText} has been rejected by Admin.${cleanReason ? ` Reason: ${cleanReason}` : ''}`,
          submitterId,
          ts,
        );
      }
    }

    next.auditLogs.unshift({
      id: makeUuid(),
      table_name: 'expenses',
      record_id: updated.id,
      action: approve ? 'APPROVE_EXPENSE' : 'REJECT_EXPENSE',
      actor_member_id: actor.id,
      reason: cleanReason ?? updated.description,
      created_at: ts,
    });
    this.save(next);
    return structuredClone(updated);
  }

  async reverseExpense(expenseId: string, reason: string, actorMemberId: string): Promise<Expense> {
    const actor = this.assertAdminOrManager(actorMemberId);
    if (!reason.trim()) throw new Error('Reversal reason is required.');

    const next = structuredClone(this.state);
    const idx = next.expenses.findIndex((e) => e.id === expenseId);
    if (idx === -1) throw new Error('Expense not found.');
    const existing = next.expenses[idx];
    if (existing.is_reversed) return structuredClone(existing);

    this.resolveOpenMonthForDate(next, existing.expense_date);

    if (
      existing.payment_source === 'personal_member' &&
      existing.paid_by_member_id &&
      existing.approval_status === 'approved'
    ) {
      const remainingCredits = next.expenses
        .filter(
          (e) =>
            e.month_id === existing.month_id &&
            e.payment_source === 'personal_member' &&
            e.paid_by_member_id === existing.paid_by_member_id &&
            e.approval_status === 'approved' &&
            !e.is_reversed &&
            e.id !== existing.id,
        )
        .reduce((acc, e) => acc + e.amount_paisa, 0);

      const paidReimb = next.reimbursements
        .filter(
          (r) =>
            r.month_id === existing.month_id &&
            r.member_id === existing.paid_by_member_id &&
            !r.is_reversed,
        )
        .reduce((acc, r) => acc + r.amount_paisa, 0);

      if (remainingCredits < paidReimb) {
        throw new Error(
          `Cannot reverse personally-paid expense because ${paidReimb} paisa has already been reimbursed (remaining personal credits would be ${remainingCredits} paisa). Reverse the reimbursement payout first.`,
        );
      }
    }

    const ts = nowIso();
    const updated: Expense = {
      ...existing,
      is_reversed: true,
      reversed_at: ts,
      reversed_by: actor.id,
      reversal_reason: reason.trim(),
    };
    next.expenses[idx] = updated;

    if (existing.approval_status === 'approved') {
      if (existing.payment_source === 'central_fund') {
        next.fundLedgerEntries.unshift({
          id: makeUuid(),
          month_id: existing.month_id,
          entry_type: 'fund_expense_reversal',
          direction: 'inflow',
          amount_paisa: existing.amount_paisa,
          source_table: 'expenses',
          source_id: existing.id,
          occurred_at: ts,
          recorded_by: actor.id,
          note: reason.trim(),
        });
      } else if (existing.paid_by_member_id) {
        next.memberLedgerEntries.unshift({
          id: makeUuid(),
          month_id: existing.month_id,
          member_id: existing.paid_by_member_id,
          entry_type: 'personal_expense_reversal',
          signed_amount_paisa: -existing.amount_paisa,
          source_table: 'expenses',
          source_id: existing.id,
          occurred_at: ts,
          recorded_by: actor.id,
          note: reason.trim(),
        });
      }
    }

    next.auditLogs.unshift({
      id: makeUuid(),
      table_name: 'expenses',
      record_id: existing.id,
      action: 'REVERSE_EXPENSE',
      actor_member_id: actor.id,
      reason: reason.trim(),
      created_at: ts,
    });
    this.save(next);
    return structuredClone(updated);
  }

  async restoreExpense(expenseId: string, actorMemberId: string): Promise<Expense> {
    const actor = this.assertAdminOrManager(actorMemberId);
    const next = structuredClone(this.state);
    const idx = next.expenses.findIndex((e) => e.id === expenseId);
    if (idx === -1) throw new Error('Expense not found.');
    const existing = next.expenses[idx];
    if (!existing.is_reversed) return structuredClone(existing);

    this.resolveOpenMonthForDate(next, existing.expense_date);
    const ts = nowIso();
    const updated: Expense = {
      ...existing,
      is_reversed: false,
      reversed_at: null,
      reversed_by: null,
      reversal_reason: null,
    };
    next.expenses[idx] = updated;

    if (existing.approval_status === 'approved') {
      if (existing.payment_source === 'central_fund') {
        next.fundLedgerEntries.unshift({
          id: makeUuid(),
          month_id: existing.month_id,
          entry_type: 'fund_expense',
          direction: 'outflow',
          amount_paisa: existing.amount_paisa,
          source_table: 'expenses',
          source_id: existing.id,
          occurred_at: ts,
          recorded_by: actor.id,
          note: `Restored expense ${existing.expense_code}`,
        });
      } else if (existing.paid_by_member_id) {
        next.memberLedgerEntries.unshift({
          id: makeUuid(),
          month_id: existing.month_id,
          member_id: existing.paid_by_member_id,
          entry_type: 'personal_expense_credit',
          signed_amount_paisa: existing.amount_paisa,
          source_table: 'expenses',
          source_id: existing.id,
          occurred_at: ts,
          recorded_by: actor.id,
          note: `Restored expense ${existing.expense_code}`,
        });
      }
    }

    next.auditLogs.unshift({
      id: makeUuid(),
      table_name: 'expenses',
      record_id: existing.id,
      action: 'RESTORE_EXPENSE',
      actor_member_id: actor.id,
      reason: `Restored reversed expense ${existing.expense_code}`,
      created_at: ts,
    });
    this.save(next);
    return structuredClone(updated);
  }

  async deleteReversedExpense(expenseId: string, actorMemberId: string): Promise<void> {
    const actor = this.assertAdmin(actorMemberId);
    const next = structuredClone(this.state);
    const idx = next.expenses.findIndex((e) => e.id === expenseId);
    if (idx === -1) throw new Error('Expense not found.');
    const existing = next.expenses[idx];
    if (!existing.is_reversed) {
      throw new Error('Only already-reversed expenses can be permanently removed.');
    }
    this.resolveOpenMonthForDate(next, existing.expense_date);
    next.expenses.splice(idx, 1);
    next.fundLedgerEntries = next.fundLedgerEntries.filter(
      (f) => !(f.source_table === 'expenses' && f.source_id === existing.id),
    );
    next.memberLedgerEntries = next.memberLedgerEntries.filter(
      (m) => !(m.source_table === 'expenses' && m.source_id === existing.id),
    );
    next.auditLogs.unshift({
      id: makeUuid(),
      table_name: 'expenses',
      record_id: existing.id,
      action: 'REVERSED_EXPENSE_DELETED',
      actor_member_id: actor.id,
      reason: 'Admin removed reversed expense entry',
      created_at: nowIso(),
    });
    this.save(next);
  }

  async payReimbursement(
    input: PayReimbursementInput,
    actorMemberId: string,
  ): Promise<ReimbursementPayout> {
    const actor = this.assertAdminOrManager(actorMemberId);
    const existing = this.state.reimbursements.find(
      (r) => r.idempotency_key === input.idempotency_key,
    );
    if (existing) return structuredClone(existing);

    const next = structuredClone(this.state);
    const month = this.resolveOpenMonthForDate(next, input.payout_at.slice(0, 10));

    const credits = next.expenses
      .filter(
        (e) =>
          e.month_id === month.id &&
          e.payment_source === 'personal_member' &&
          e.paid_by_member_id === input.member_id &&
          e.approval_status === 'approved' &&
          !e.is_reversed,
      )
      .reduce((acc, e) => acc + e.amount_paisa, 0);

    const alreadyPaid = next.reimbursements
      .filter((r) => r.month_id === month.id && r.member_id === input.member_id && !r.is_reversed)
      .reduce((acc, r) => acc + r.amount_paisa, 0);

    const unpaid = credits - alreadyPaid;
    if (input.amount_paisa <= 0 || input.amount_paisa > unpaid) {
      throw new Error(
        `Reimbursement amount (${input.amount_paisa} paisa) exceeds unpaid personal expense credit (${unpaid} paisa).`,
      );
    }

    const ts = nowIso();
    const code = makeCode('RMB', month.id);
    const payout: ReimbursementPayout = {
      id: makeUuid(),
      payout_code: code,
      idempotency_key: input.idempotency_key,
      month_id: month.id,
      member_id: input.member_id,
      amount_paisa: Math.trunc(input.amount_paisa),
      payout_at: input.payout_at || ts,
      payment_method: input.payment_method,
      reference_note: input.reference_note?.trim() || null,
      recorded_by: actor.id,
      is_reversed: false,
      created_at: ts,
    };

    next.reimbursements.unshift(payout);
    next.fundLedgerEntries.unshift({
      id: makeUuid(),
      month_id: month.id,
      entry_type: 'reimbursement_payout',
      direction: 'outflow',
      amount_paisa: payout.amount_paisa,
      source_table: 'reimbursement_payouts',
      source_id: payout.id,
      occurred_at: payout.payout_at,
      recorded_by: actor.id,
      note: payout.reference_note ?? code,
    });
    next.memberLedgerEntries.unshift({
      id: makeUuid(),
      month_id: month.id,
      member_id: payout.member_id,
      entry_type: 'reimbursement_payout',
      signed_amount_paisa: -payout.amount_paisa,
      source_table: 'reimbursement_payouts',
      source_id: payout.id,
      occurred_at: payout.payout_at,
      recorded_by: actor.id,
      note: payout.reference_note ?? code,
    });
    next.auditLogs.unshift({
      id: makeUuid(),
      table_name: 'reimbursement_payouts',
      record_id: payout.id,
      action: 'PAY_REIMBURSEMENT',
      actor_member_id: actor.id,
      reason: `Reimbursement ${code}`,
      created_at: ts,
    });
    this.save(next);
    return structuredClone(payout);
  }

  async reverseReimbursement(
    reimbursementId: string,
    reason: string,
    actorMemberId: string,
  ): Promise<ReimbursementPayout> {
    const actor = this.assertAdminOrManager(actorMemberId);
    if (!reason.trim()) throw new Error('Reversal reason is required.');

    const next = structuredClone(this.state);
    const idx = next.reimbursements.findIndex((r) => r.id === reimbursementId);
    if (idx === -1) throw new Error('Reimbursement payout not found.');
    const existing = next.reimbursements[idx];
    if (existing.is_reversed) return structuredClone(existing);

    this.resolveOpenMonthForDate(next, existing.payout_at.slice(0, 10));
    const ts = nowIso();
    const updated: ReimbursementPayout = {
      ...existing,
      is_reversed: true,
      reversed_at: ts,
      reversed_by: actor.id,
      reversal_reason: reason.trim(),
    };
    next.reimbursements[idx] = updated;
    next.fundLedgerEntries.unshift({
      id: makeUuid(),
      month_id: existing.month_id,
      entry_type: 'reimbursement_reversal',
      direction: 'inflow',
      amount_paisa: existing.amount_paisa,
      source_table: 'reimbursement_payouts',
      source_id: existing.id,
      occurred_at: ts,
      recorded_by: actor.id,
      note: reason.trim(),
    });
    next.memberLedgerEntries.unshift({
      id: makeUuid(),
      month_id: existing.month_id,
      member_id: existing.member_id,
      entry_type: 'reimbursement_reversal',
      signed_amount_paisa: existing.amount_paisa,
      source_table: 'reimbursement_payouts',
      source_id: existing.id,
      occurred_at: ts,
      recorded_by: actor.id,
      note: reason.trim(),
    });
    next.auditLogs.unshift({
      id: makeUuid(),
      table_name: 'reimbursement_payouts',
      record_id: existing.id,
      action: 'REVERSE_REIMBURSEMENT',
      actor_member_id: actor.id,
      reason: reason.trim(),
      created_at: ts,
    });
    this.save(next);
    return structuredClone(updated);
  }

  async closeMonth(
    monthId: string,
    notes: string | null,
    actorMemberId: string,
  ): Promise<MonthlyClosing> {
    const actor = this.assertAdmin(actorMemberId);
    const existingClosing = this.state.monthlyClosings.find((c) => c.month_id === monthId);
    if (existingClosing) return structuredClone(existingClosing);

    const month = await this.ensureMonth(monthId);
    const pendingCount = this.state.expenses.filter(
      (e) => e.month_id === monthId && e.approval_status === 'pending' && !e.is_reversed,
    ).length;
    if (pendingCount > 0) {
      throw new Error(`Resolve ${pendingCount} pending expense(s) before closing ${monthId}.`);
    }

    const report = computeMonthAccounting({
      month,
      members: this.state.members,
      mealEntries: this.state.mealEntries,
      guestMealEntries: this.state.guestMealEntries,
      deposits: this.state.deposits,
      expenses: this.state.expenses,
      reimbursements: this.state.reimbursements,
      otherIncomes: this.state.otherIncomes,
      settlements: this.state.settlements,
      memberOpeningCreditsPaisa: this.state.memberOpeningsByMonth[monthId],
      defaultHouseholdRule: this.state.settings.default_household_rule,
    });

    const nextMonthId = shiftMonthId(monthId, 1);
    await this.ensureMonth(nextMonthId);

    const next = structuredClone(this.state);
    const ts = nowIso();
    const mIdx = next.months.findIndex((m) => m.id === monthId);
    next.months[mIdx] = {
      ...next.months[mIdx],
      status: 'closed',
      closed_at: ts,
      closed_by: actor.id,
    };

    const closing: MonthlyClosing = {
      month_id: monthId,
      total_regular_units_milli: report.totalRegularMealUnitsMilli,
      total_guest_units_milli: report.totalGuestMealUnitsMilli,
      total_meal_units_milli: report.totalMealUnitsMilli,
      eligible_food_expense_paisa: report.eligibleFoodExpensePaisa,
      household_expense_paisa: report.householdExpensePaisa,
      total_deposits_paisa: report.fundSummary.totalDepositsPaisa,
      total_other_income_paisa: report.fundSummary.totalOtherIncomePaisa,
      total_fund_expenses_paisa: report.fundSummary.fundPaidExpensesPaisa,
      total_reimbursements_paid_paisa: report.fundSummary.reimbursementsPaidPaisa,
      fund_opening_paisa: report.fundSummary.openingBalancePaisa,
      fund_closing_paisa: report.fundSummary.currentFundBalancePaisa,
      notes: notes?.trim() || null,
      closed_by: actor.id,
      closed_at: ts,
    };
    next.monthlyClosings.push(closing);

    const nextIdx = next.months.findIndex((m) => m.id === nextMonthId);
    if (nextIdx >= 0 && next.months[nextIdx].status === 'open') {
      next.months[nextIdx].fund_opening_balance_paisa = closing.fund_closing_paisa;
    }

    const carriedOpenings: Record<string, number> = {};
    for (const ms of report.memberSummaries) {
      carriedOpenings[ms.memberId] = ms.netBalancePaisa;
    }
    next.memberOpeningsByMonth[nextMonthId] = carriedOpenings;

    next.auditLogs.unshift({
      id: makeUuid(),
      table_name: 'monthly_closings',
      record_id: monthId,
      action: 'CLOSE_MONTH',
      actor_member_id: actor.id,
      reason: notes?.trim() || `Closed ${monthId} and carried balances to ${nextMonthId}`,
      created_at: ts,
    });
    this.save(next);
    return structuredClone(closing);
  }

  async recordSettlement(
    input: RecordSettlementInput,
    actorMemberId: string,
  ): Promise<SettlementTransaction> {
    const actor = this.assertAdminOrManager(actorMemberId);
    const existing = this.state.settlements.find(
      (s) => s.idempotency_key === input.idempotency_key,
    );
    if (existing) return structuredClone(existing);
    if (input.amount_paisa <= 0) throw new Error('Settlement amount must be positive.');

    const next = structuredClone(this.state);
    const month = next.months.find((m) => m.id === input.month_id);
    if (!month || month.status === 'closed') {
      throw new Error(`Target posting month ${input.month_id} must be open to record settlement cash flow.`);
    }

    const ts = nowIso();
    const code = makeCode('STL', month.id);
    const row: SettlementTransaction = {
      id: makeUuid(),
      settlement_code: code,
      idempotency_key: input.idempotency_key,
      month_id: month.id,
      source_month_id: input.source_month_id ?? month.id,
      member_id: input.member_id,
      direction: input.direction,
      amount_paisa: Math.trunc(input.amount_paisa),
      payment_method: input.payment_method,
      reference_note: input.reference_note?.trim() || null,
      settled_at: ts,
      recorded_by: actor.id,
      is_reversed: false,
      created_at: ts,
    };

    next.settlements.unshift(row);
    next.fundLedgerEntries.unshift({
      id: makeUuid(),
      month_id: month.id,
      entry_type: input.direction === 'member_to_fund' ? 'settlement_inflow' : 'settlement_outflow',
      direction: input.direction === 'member_to_fund' ? 'inflow' : 'outflow',
      amount_paisa: row.amount_paisa,
      source_table: 'settlement_transactions',
      source_id: row.id,
      occurred_at: ts,
      recorded_by: actor.id,
      note: row.reference_note ?? code,
    });
    next.memberLedgerEntries.unshift({
      id: makeUuid(),
      month_id: month.id,
      member_id: row.member_id,
      entry_type: input.direction === 'member_to_fund' ? 'settlement_inflow' : 'settlement_outflow',
      signed_amount_paisa:
        input.direction === 'member_to_fund' ? row.amount_paisa : -row.amount_paisa,
      source_table: 'settlement_transactions',
      source_id: row.id,
      occurred_at: ts,
      recorded_by: actor.id,
      note: row.reference_note ?? code,
    });
    next.auditLogs.unshift({
      id: makeUuid(),
      table_name: 'settlement_transactions',
      record_id: row.id,
      action: 'RECORD_SETTLEMENT',
      actor_member_id: actor.id,
      reason: row.reference_note ?? `Settlement ${code}`,
      created_at: ts,
    });
    this.save(next);
    return structuredClone(row);
  }

  async getMemberHistory(memberId: string): Promise<MemberHistoryBundle> {
    return {
      meals: structuredClone(
        this.state.mealEntries
          .filter((m) => m.member_id === memberId)
          .sort((a, b) => b.meal_date.localeCompare(a.meal_date)),
      ),
      guestMeals: structuredClone(
        this.state.guestMealEntries
          .filter((g) => g.host_member_id === memberId)
          .sort((a, b) => b.meal_date.localeCompare(a.meal_date)),
      ),
      deposits: structuredClone(
        this.state.deposits
          .filter((d) => d.member_id === memberId)
          .sort((a, b) => b.deposit_at.localeCompare(a.deposit_at)),
      ),
      expenses: structuredClone(
        this.state.expenses
          .filter((e) => e.paid_by_member_id === memberId)
          .sort((a, b) => b.expense_date.localeCompare(a.expense_date)),
      ),
      ledgerEntries: structuredClone(
        this.state.memberLedgerEntries
          .filter((l) => l.member_id === memberId)
          .sort((a, b) => b.occurred_at.localeCompare(a.occurred_at)),
      ),
    };
  }

  async listAuditLogs(limit = 50): Promise<AuditLog[]> {
    return structuredClone(this.state.auditLogs.slice(0, limit));
  }

  async listSheetsSyncLogs(limit = 30): Promise<SheetsSyncLog[]> {
    return structuredClone(this.state.sheetsSyncLogs.slice(0, limit));
  }

  exportBackupJson(actorMemberId: string): string {
    this.assertAdmin(actorMemberId);
    const snap = structuredClone(this.state);
    return JSON.stringify(
      {
        schemaVersion: 1,
        exportedAt: nowIso(),
        ...snap,
      },
      null,
      2,
    );
  }

  restoreBackupJson(rawJson: string, actorMemberId: string): void {
    const actor = this.assertAdmin(actorMemberId);
    const validated = parseAndValidateBackupSnapshot(rawJson);
    const ts = nowIso();
    const restored: LocalDbState = {
      settings: structuredClone(validated.settings),
      members: structuredClone(validated.members),
      months: structuredClone(validated.months),
      mealEntries: structuredClone(validated.mealEntries),
      guestMealEntries: structuredClone(validated.guestMealEntries),
      deposits: structuredClone(validated.deposits),
      expenses: structuredClone(validated.expenses),
      reimbursements: structuredClone(validated.reimbursements),
      otherIncomes: structuredClone(validated.otherIncomes),
      settlements: structuredClone(validated.settlements),
      memberOpeningsByMonth: structuredClone(validated.memberOpeningsByMonth),
      monthlyClosings: structuredClone(validated.monthlyClosings),
      fundLedgerEntries: structuredClone(validated.fundLedgerEntries),
      memberLedgerEntries: structuredClone(validated.memberLedgerEntries),
      sheetsSyncLogs: structuredClone(validated.sheetsSyncLogs),
      auditLogs: [
        {
          id: makeUuid(),
          table_name: 'mess_settings',
          record_id: 'backup_restore',
          action: 'RESTORE_BACKUP',
          actor_member_id: actor.id,
          reason: `Restored validated backup exported at ${validated.exportedAt}`,
          created_at: ts,
        },
        ...structuredClone(validated.auditLogs),
      ],
    };
    this.save(restored);
  }

  async syncMonthToSheets(
    input: SyncSheetsInput,
    actorMemberId: string,
  ): Promise<SyncSheetsResult> {
    const actor = this.assertAdminOrManager(actorMemberId);
    if (input.spreadsheetId.includes(LEGACY_PROTECTED_SPREADSHEET_ID)) {
      throw new Error('Cannot overwrite the original legacy Google Sheet.');
    }

    const next = structuredClone(this.state);
    const ts = nowIso();

    const duplicate = next.sheetsSyncLogs.find(
      (l) =>
        l.month_id === input.monthId &&
        l.spreadsheet_id === input.spreadsheetId &&
        l.payload_hash === input.payloadHash &&
        l.status === 'success',
    );
    if (duplicate) {
      next.sheetsSyncLogs.unshift({
        id: makeUuid(),
        month_id: input.monthId,
        spreadsheet_id: input.spreadsheetId,
        payload_hash: input.payloadHash,
        status: 'skipped_duplicate',
        sheet_tabs_updated: [],
        error_message: 'Skipped duplicate export (unchanged snapshot already synced).',
        triggered_by: actor.id,
        created_at: ts,
      });
      this.save(next);
      return {
        status: 'skipped_duplicate',
        message: 'Skipped duplicate export: this exact monthly snapshot was already synced.',
      };
    }

    // In local sandbox mode (no Google OAuth Service Account configured), clearly report unconfigured error!
    const errMsg =
      'Google Sheets API credentials are not configured in Local Sandbox mode. Deploy to Vercel with GOOGLE_SERVICE_ACCOUNT_JSON to run live Sheets sync.';
    next.sheetsSyncLogs.unshift({
      id: makeUuid(),
      month_id: input.monthId,
      spreadsheet_id: input.spreadsheetId,
      payload_hash: input.payloadHash,
      status: 'failed',
      sheet_tabs_updated: [],
      error_message: errMsg,
      triggered_by: actor.id,
      created_at: ts,
    });
    this.save(next);
    return { status: 'failed', message: errMsg };
  }

  async listRecurringBills(): Promise<RecurringBill[]> {
    return structuredClone(this.state.recurringBills ?? []);
  }

  async saveRecurringBill(
    input: { id?: string; title: string; amount_paisa: number; due_day: number; is_active: boolean },
    actorMemberId: string,
  ): Promise<RecurringBill> {
    this.assertAdmin(actorMemberId);
    if (!input.title.trim()) throw new Error('Bill title is required.');
    if (input.amount_paisa <= 0) throw new Error('Bill amount must be positive.');
    const dueDay = Math.max(1, Math.min(31, Math.trunc(input.due_day)));
    const next = structuredClone(this.state);
    const bills = [...(next.recurringBills ?? [])];
    const ts = nowIso();

    if (input.id) {
      const idx = bills.findIndex((b) => b.id === input.id);
      if (idx === -1) throw new Error('Bill not found.');
      bills[idx] = {
        ...bills[idx],
        title: input.title.trim(),
        amount_paisa: Math.trunc(input.amount_paisa),
        due_day: dueDay,
        is_active: input.is_active,
      };
      next.recurringBills = bills;
      this.save(next);
      return structuredClone(bills[idx]);
    }

    const created: RecurringBill = {
      id: makeUuid(),
      title: input.title.trim(),
      amount_paisa: Math.trunc(input.amount_paisa),
      due_day: dueDay,
      is_active: input.is_active,
      created_at: ts,
    };
    bills.push(created);
    next.recurringBills = bills;
    this.save(next);
    return structuredClone(created);
  }

  async deleteRecurringBill(billId: string, actorMemberId: string): Promise<void> {
    this.assertAdmin(actorMemberId);
    const next = structuredClone(this.state);
    next.recurringBills = (next.recurringBills ?? []).filter((b) => b.id !== billId);
    this.save(next);
  }

  async listNotices(): Promise<MessNotice[]> {
    return structuredClone(this.state.notices ?? []);
  }

  async createNotice(
    input: { title: string; body: string; target_member_id?: string | null },
    actorMemberId: string,
  ): Promise<MessNotice> {
    const actor = this.assertAdmin(actorMemberId);
    if (!input.title.trim() || !input.body.trim()) {
      throw new Error('Notice title and message are required.');
    }
    const next = structuredClone(this.state);
    const ts = nowIso();
    const notice: MessNotice = {
      id: makeUuid(),
      title: input.title.trim(),
      body: input.body.trim(),
      target_member_id: input.target_member_id ?? null,
      created_by: actor.id,
      read_by_member_ids: [actor.id],
      read_at_by_member: { [actor.id]: ts },
      replies: [],
      created_at: ts,
    };
    next.notices = [notice, ...(next.notices ?? [])];
    this.save(next);
    return structuredClone(notice);
  }

  async markNoticeRead(noticeId: string, memberId: string): Promise<void> {
    const next = structuredClone(this.state);
    const notices = [...(next.notices ?? [])];
    const idx = notices.findIndex((n) => n.id === noticeId);
    if (idx === -1) return;
    const ts = nowIso();
    const readSet = new Set(notices[idx].read_by_member_ids);
    readSet.add(memberId);
    notices[idx] = {
      ...notices[idx],
      read_by_member_ids: Array.from(readSet),
      read_at_by_member: {
        ...(notices[idx].read_at_by_member ?? {}),
        [memberId]: ts,
      },
    };
    next.notices = notices;
    this.save(next);
  }

  async replyToNotice(noticeId: string, message: string, memberId: string): Promise<MessNotice> {
    const actor = this.getActor(memberId);
    if (!message.trim()) throw new Error('Reply message is required.');
    const next = structuredClone(this.state);
    const notices = [...(next.notices ?? [])];
    const idx = notices.findIndex((n) => n.id === noticeId);
    if (idx === -1) throw new Error('Notice not found.');
    const ts = nowIso();
    notices[idx] = {
      ...notices[idx],
      read_by_member_ids: [actor.id],
      read_at_by_member: {
        ...(notices[idx].read_at_by_member ?? {}),
        [actor.id]: ts,
      },
      replies: [
        ...notices[idx].replies,
        {
          id: makeUuid(),
          member_id: actor.id,
          member_name: actor.display_name,
          message: message.trim(),
          created_at: ts,
        },
      ],
    };
    next.notices = notices;
    this.save(next);
    return structuredClone(notices[idx]);
  }

  async listJoinRequests(): Promise<MemberJoinRequest[]> {
    return structuredClone(this.state.joinRequests ?? []);
  }

  async submitJoinRequest(input: {
    display_name: string;
    full_name: string;
    email: string;
    phone?: string | null;
  }): Promise<MemberJoinRequest> {
    const email = input.email.trim().toLowerCase();
    const display_name = input.display_name.trim();
    const full_name = input.full_name.trim();
    const phone = input.phone?.trim() || null;
    if (!email || display_name.length < 2 || full_name.length < 2) {
      throw new Error('Full name, nickname, and email are required.');
    }
    const next = structuredClone(this.state);
    const list = [...(next.joinRequests ?? [])];
    const existingIdx = list.findIndex(
      (r) => r.email.toLowerCase() === email && r.status === 'pending',
    );
    const ts = nowIso();
    if (existingIdx !== -1) {
      list[existingIdx] = { ...list[existingIdx], display_name, full_name, phone };
      next.joinRequests = list;
      this.save(next);
      return structuredClone(list[existingIdx]);
    }
    const req: MemberJoinRequest = {
      id: makeUuid(),
      auth_user_id: null,
      display_name,
      full_name,
      email,
      phone,
      status: 'pending',
      target_member_id: null,
      reviewed_by: null,
      reviewed_at: null,
      created_at: ts,
    };
    next.joinRequests = [req, ...list];
    this.save(next);
    return structuredClone(req);
  }

  async approveJoinRequest(requestId: string, targetMemberId?: string | null): Promise<Member> {
    const admin = this.state.members.find((m) => m.role === 'admin') ?? this.state.members[0];
    if (!admin) throw new Error('Admin account required.');
    const next = structuredClone(this.state);
    const list = [...(next.joinRequests ?? [])];
    const idx = list.findIndex((r) => r.id === requestId && r.status === 'pending');
    if (idx === -1) throw new Error('Pending join request not found.');
    const req = list[idx];
    const ts = nowIso();
    let member: Member;
    if (targetMemberId) {
      const mIdx = next.members.findIndex((m) => m.id === targetMemberId);
      if (mIdx === -1) throw new Error('Target member not found.');
      next.members[mIdx] = {
        ...next.members[mIdx],
        full_name: req.full_name,
        email: req.email,
        phone: req.phone ?? next.members[mIdx].phone,
        is_active: true,
        updated_at: ts,
      };
      member = next.members[mIdx];
    } else {
      member = {
        id: makeUuid(),
        auth_user_id: req.auth_user_id,
        display_name: req.display_name,
        full_name: req.full_name,
        email: req.email,
        phone: req.phone,
        role: 'member',
        is_active: true,
        joined_on: todayIso(),
        left_on: null,
        initial_opening_balance_paisa: 0,
        notes: null,
        created_at: ts,
        updated_at: ts,
      };
      next.members = [...next.members, member];
    }
    list[idx] = {
      ...req,
      status: 'approved',
      target_member_id: member.id,
      reviewed_by: admin.id,
      reviewed_at: ts,
    };
    next.joinRequests = list;
    const notice: MessNotice = {
      id: makeUuid(),
      title: 'Approved a new member',
      body: `${member.display_name} (${req.email}) has been approved and added to the mess.`,
      target_member_id: null,
      created_by: admin.id,
      read_by_member_ids: [],
      read_at_by_member: {},
      replies: [],
      created_at: ts,
    };
    next.notices = [notice, ...(next.notices ?? [])];
    this.save(next);
    return structuredClone(member);
  }

  async rejectJoinRequest(requestId: string): Promise<void> {
    const admin = this.state.members.find((m) => m.role === 'admin') ?? this.state.members[0];
    const next = structuredClone(this.state);
    const list = [...(next.joinRequests ?? [])];
    const idx = list.findIndex((r) => r.id === requestId && r.status === 'pending');
    if (idx === -1) throw new Error('Pending join request not found.');
    list[idx] = {
      ...list[idx],
      status: 'rejected',
      reviewed_by: admin?.id ?? null,
      reviewed_at: nowIso(),
    };
    next.joinRequests = list;
    this.save(next);
  }

  async listBillPayments(monthId: string): Promise<BillPayment[]> {
    return structuredClone((this.state.billPayments ?? []).filter((p) => p.month_id === monthId));
  }

  async toggleBillPayment(
    input: {
      bill_id: string;
      month_id: string;
      member_id: string;
      amount_paisa: number;
      paid: boolean;
    },
    actorMemberId: string,
  ): Promise<void> {
    const actor = this.assertAdmin(actorMemberId);
    const next = structuredClone(this.state);
    const list = [...(next.billPayments ?? [])];
    const idx = list.findIndex(
      (p) =>
        p.bill_id === input.bill_id &&
        p.month_id === input.month_id &&
        p.member_id === input.member_id,
    );
    if (!input.paid) {
      if (idx !== -1) {
        list.splice(idx, 1);
      }
      next.billPayments = list;
      this.save(next);
      return;
    }

    const ts = nowIso();
    if (idx === -1) {
      list.push({
        id: makeUuid(),
        bill_id: input.bill_id,
        month_id: input.month_id,
        member_id: input.member_id,
        amount_paisa: input.amount_paisa,
        paid_at: ts,
        marked_by: actor.id,
        thanked_seen_at: null,
      });
    } else {
      list[idx] = {
        ...list[idx],
        amount_paisa: input.amount_paisa,
        paid_at: ts,
        marked_by: actor.id,
        thanked_seen_at: null,
      };
    }
    next.billPayments = list;
    this.save(next);
  }

  async markBillThankYouSeen(paymentId: string): Promise<void> {
    const next = structuredClone(this.state);
    const list = [...(next.billPayments ?? [])];
    const idx = list.findIndex((p) => p.id === paymentId);
    if (idx === -1) return;
    list[idx] = { ...list[idx], thanked_seen_at: nowIso() };
    next.billPayments = list;
    this.save(next);
  }

  async listExtraCharges(monthId: string): Promise<ExtraMemberCharge[]> {
    return structuredClone((this.state.extraCharges ?? []).filter((c) => c.month_id === monthId));
  }

  async addExtraCharge(
    input: { member_id: string; charge_date: string; title: string; amount_paisa: number },
    actorMemberId: string,
  ): Promise<ExtraMemberCharge> {
    const actor = this.getActor(actorMemberId);
    if (actor.role === 'viewer') throw new Error('Viewers cannot add extra charges.');
    if (actor.role === 'member' && input.member_id !== actor.id) {
      throw new Error('Members can only add extra charges for themselves.');
    }
    if (!input.title.trim() || input.amount_paisa <= 0) {
      throw new Error('Item name and positive amount are required.');
    }
    const next = structuredClone(this.state);
    const month = this.resolveOpenMonthForDate(next, input.charge_date);
    const charge: ExtraMemberCharge = {
      id: makeUuid(),
      month_id: month.id,
      member_id: input.member_id,
      charge_date: input.charge_date,
      title: input.title.trim(),
      amount_paisa: input.amount_paisa,
      created_by: actor.id,
      created_at: nowIso(),
    };
    next.extraCharges = [charge, ...(next.extraCharges ?? [])];
    this.save(next);
    return structuredClone(charge);
  }

  async deleteExtraCharge(chargeId: string, actorMemberId: string): Promise<void> {
    this.assertAdminOrManager(actorMemberId);
    const next = structuredClone(this.state);
    next.extraCharges = (next.extraCharges ?? []).filter((c) => c.id !== chargeId);
    this.save(next);
  }

  async updateMyProfile(
    input: {
      display_name: string;
      full_name: string;
      phone?: string | null;
      room_number?: string | null;
      avatar_url?: string | null;
    },
    actorMemberId: string,
  ): Promise<Member> {
    const next = structuredClone(this.state);
    const idx = next.members.findIndex((m) => m.id === actorMemberId);
    if (idx === -1) throw new Error('Member profile not found.');
    next.members[idx] = {
      ...next.members[idx],
      display_name: input.display_name.trim(),
      full_name: input.full_name.trim(),
      phone: input.phone?.trim() || null,
      room_number: input.room_number?.trim() || null,
      avatar_url: input.avatar_url || null,
      updated_at: nowIso(),
    };
    this.save(next);
    return structuredClone(next.members[idx]);
  }

  // ==========================================================================
  // Communication Center: Chat
  // ==========================================================================
  async listChatMessages(limit = 200): Promise<ChatMessage[]> {
    const list = (this.state.chatMessages ?? []).slice(-limit);
    return structuredClone(list);
  }

  async sendChatMessage(
    input: { body: string; reply_to_id?: string | null; recipient_id?: string | null },
    actorMemberId: string,
  ): Promise<ChatMessage> {
    const actor = this.getActor(actorMemberId);
    if (!input.recipient_id && !actor.is_active) {
      throw new Error('Inactive members cannot post in the Community Group Chat. Use 1-on-1 Direct Messages.');
    }
    if (!input.body.trim()) throw new Error('Message cannot be empty.');
    if (input.recipient_id && input.recipient_id === actor.id) {
      throw new Error('Cannot send a direct message to yourself.');
    }
    const next = structuredClone(this.state);
    const now = nowIso();
    const msg: ChatMessage = {
      id: makeUuid(),
      sender_id: actor.id,
      recipient_id: input.recipient_id ?? null,
      body: input.body,
      reply_to_id: input.reply_to_id ?? null,
      is_edited: false,
      edited_at: null,
      is_deleted: false,
      deleted_at: null,
      deleted_by: null,
      created_at: now,
      updated_at: now,
      edits: [],
      reactions: [],
      read_by_member_ids: [actor.id],
    };
    next.chatMessages = [...(next.chatMessages ?? []), msg];
    this.save(next);
    return structuredClone(msg);
  }

  async editChatMessage(
    messageId: string,
    newBody: string,
    actorMemberId: string,
  ): Promise<ChatMessage> {
    const actor = this.getActor(actorMemberId);
    if (!newBody.trim()) throw new Error('Message cannot be empty.');
    const next = structuredClone(this.state);
    const list = next.chatMessages ?? [];
    const idx = list.findIndex((m) => m.id === messageId);
    if (idx === -1) throw new Error('Message not found.');
    const msg = list[idx];
    if (msg.is_deleted) throw new Error('Deleted messages cannot be edited.');
    if (msg.sender_id !== actor.id) throw new Error('Only the sender can edit this message.');
    const windowMins = next.settings.message_edit_window_minutes ?? 5;
    const elapsedMs = Date.now() - new Date(msg.created_at).getTime();
    if (windowMins === 0 || elapsedMs > windowMins * 60_000) {
      throw new Error(`Message edit window (${windowMins} minutes) has expired.`);
    }
    const now = nowIso();
    const editRecord = {
      id: makeUuid(),
      message_id: msg.id,
      previous_body: msg.body,
      new_body: newBody,
      edited_by: actor.id,
      edited_at: now,
    };
    list[idx] = {
      ...msg,
      body: newBody,
      is_edited: true,
      edited_at: now,
      updated_at: now,
      edits: [...(msg.edits ?? []), editRecord],
    };
    next.chatMessages = list;
    this.save(next);
    return structuredClone(list[idx]);
  }

  async deleteChatMessage(messageId: string, actorMemberId: string): Promise<ChatMessage> {
    const actor = this.getActor(actorMemberId);
    const next = structuredClone(this.state);
    const list = next.chatMessages ?? [];
    const idx = list.findIndex((m) => m.id === messageId);
    if (idx === -1) throw new Error('Message not found.');
    const msg = list[idx];
    const isPrivileged = actor.role === 'admin' || actor.role === 'manager';
    if (msg.sender_id !== actor.id && !isPrivileged) {
      throw new Error('You do not have permission to delete this message.');
    }
    const now = nowIso();
    list[idx] = {
      ...msg,
      is_deleted: true,
      deleted_at: now,
      deleted_by: actor.id,
      updated_at: now,
    };
    next.chatMessages = list;
    this.save(next);
    return structuredClone(list[idx]);
  }

  async toggleChatReaction(
    messageId: string,
    emoji: string,
    actorMemberId: string,
  ): Promise<void> {
    const actor = this.getActor(actorMemberId);
    const next = structuredClone(this.state);
    const list = next.chatMessages ?? [];
    const idx = list.findIndex((m) => m.id === messageId);
    if (idx === -1) throw new Error('Message not found.');
    const reactions = list[idx].reactions ?? [];
    const existingIdx = reactions.findIndex(
      (r) => r.member_id === actor.id && r.emoji === emoji,
    );
    if (existingIdx >= 0) {
      reactions.splice(existingIdx, 1);
    } else {
      reactions.push({
        id: makeUuid(),
        message_id: messageId,
        member_id: actor.id,
        emoji,
        created_at: nowIso(),
      });
    }
    list[idx].reactions = reactions;
    next.chatMessages = list;
    this.save(next);
  }

  async markChatMessagesRead(messageIds: string[], memberId: string): Promise<void> {
    if (messageIds.length === 0) return;
    const idSet = new Set(messageIds);
    const next = structuredClone(this.state);
    let changed = false;
    next.chatMessages = (next.chatMessages ?? []).map((m) => {
      if (!idSet.has(m.id)) return m;
      const readers = m.read_by_member_ids ?? [];
      if (readers.includes(memberId)) return m;
      changed = true;
      return { ...m, read_by_member_ids: [...readers, memberId] };
    });
    if (changed) this.save(next);
  }

  // ==========================================================================
  // Communication Center: Announcements
  // ==========================================================================
  async listAnnouncements(): Promise<MessAnnouncement[]> {
    const list = [...(this.state.announcements ?? [])];
    list.sort((a, b) => {
      if (a.is_pinned !== b.is_pinned) return a.is_pinned ? -1 : 1;
      return b.created_at.localeCompare(a.created_at);
    });
    return structuredClone(list);
  }

  async createAnnouncement(
    input: {
      title: string;
      body: string;
      category: AnnouncementCategory;
      is_pinned?: boolean;
    },
    actorMemberId: string,
  ): Promise<MessAnnouncement> {
    this.assertAdminOrManager(actorMemberId);
    if (!input.title.trim() || !input.body.trim()) {
      throw new Error('Title and body are required.');
    }
    const next = structuredClone(this.state);
    const now = nowIso();
    const ann: MessAnnouncement = {
      id: makeUuid(),
      title: input.title.trim(),
      body: input.body.trim(),
      category: input.category,
      is_pinned: Boolean(input.is_pinned),
      created_by: actorMemberId,
      edited_at: null,
      created_at: now,
      updated_at: now,
      read_by_member_ids: [actorMemberId],
      replies: [],
    };
    next.announcements = [ann, ...(next.announcements ?? [])];
    this.save(next);
    return structuredClone(ann);
  }

  async updateAnnouncement(
    id: string,
    input: {
      title?: string;
      body?: string;
      category?: AnnouncementCategory;
      is_pinned?: boolean;
    },
    actorMemberId: string,
  ): Promise<MessAnnouncement> {
    this.assertAdminOrManager(actorMemberId);
    const next = structuredClone(this.state);
    const list = next.announcements ?? [];
    const idx = list.findIndex((a) => a.id === id);
    if (idx === -1) throw new Error('Announcement not found.');
    const now = nowIso();
    list[idx] = {
      ...list[idx],
      title: input.title !== undefined ? input.title.trim() : list[idx].title,
      body: input.body !== undefined ? input.body.trim() : list[idx].body,
      category: input.category ?? list[idx].category,
      is_pinned: input.is_pinned !== undefined ? input.is_pinned : list[idx].is_pinned,
      edited_at: now,
      updated_at: now,
    };
    next.announcements = list;
    this.save(next);
    return structuredClone(list[idx]);
  }

  async deleteAnnouncement(id: string, actorMemberId: string): Promise<void> {
    this.assertAdminOrManager(actorMemberId);
    const next = structuredClone(this.state);
    next.announcements = (next.announcements ?? []).filter((a) => a.id !== id);
    this.save(next);
  }

  async markAnnouncementRead(announcementId: string, memberId: string): Promise<void> {
    const next = structuredClone(this.state);
    const list = next.announcements ?? [];
    const idx = list.findIndex((a) => a.id === announcementId);
    if (idx === -1) return;
    if (!list[idx].read_by_member_ids.includes(memberId)) {
      list[idx].read_by_member_ids.push(memberId);
      next.announcements = list;
      this.save(next);
    }
  }

  async replyToAnnouncement(
    announcementId: string,
    message: string,
    memberId: string,
  ): Promise<MessAnnouncement> {
    if (!message.trim()) throw new Error('Reply cannot be empty.');
    const next = structuredClone(this.state);
    const list = next.announcements ?? [];
    const idx = list.findIndex((a) => a.id === announcementId);
    if (idx === -1) throw new Error('Announcement not found.');
    list[idx].replies.push({
      id: makeUuid(),
      announcement_id: announcementId,
      member_id: memberId,
      message: message.trim(),
      created_at: nowIso(),
    });
    if (!list[idx].read_by_member_ids.includes(memberId)) {
      list[idx].read_by_member_ids.push(memberId);
    }
    next.announcements = list;
    this.save(next);
    return structuredClone(list[idx]);
  }

  // ==========================================================================
  // Communication Center: Polls
  // ==========================================================================
  async listPolls(): Promise<MessPoll[]> {
    const nowMs = Date.now();
    const list = (this.state.polls ?? []).map((p) => {
      if (p.status === 'active' && p.closes_at && new Date(p.closes_at).getTime() <= nowMs) {
        return { ...p, status: 'closed' as const };
      }
      return p;
    });
    return structuredClone(list);
  }

  async createPoll(
    input: {
      question: string;
      description?: string | null;
      options: string[];
      allow_multiple?: boolean;
      is_anonymous?: boolean;
      allow_vote_change?: boolean;
      closes_at?: string | null;
    },
    actorMemberId: string,
  ): Promise<MessPoll> {
    const actor = this.getActor(actorMemberId);
    if (!input.question.trim()) throw new Error('Poll question is required.');
    const cleanOptions = input.options.map((o) => o.trim()).filter(Boolean);
    if (cleanOptions.length < 2) throw new Error('At least 2 poll options are required.');
    const isPrivileged = actor.role === 'admin' || actor.role === 'manager';
    const next = structuredClone(this.state);
    const now = nowIso();
    const pollId = makeUuid();
    const poll: MessPoll = {
      id: pollId,
      question: input.question.trim(),
      description: input.description?.trim() || null,
      status: isPrivileged ? 'active' : 'pending_approval',
      allow_multiple: Boolean(input.allow_multiple),
      is_anonymous: Boolean(input.is_anonymous),
      allow_vote_change: input.allow_vote_change ?? true,
      closes_at: input.closes_at || null,
      created_by: actor.id,
      approved_by: isPrivileged ? actor.id : null,
      approved_at: isPrivileged ? now : null,
      rejection_reason: null,
      created_at: now,
      updated_at: now,
      options: cleanOptions.map((label, idx) => ({
        id: makeUuid(),
        poll_id: pollId,
        label,
        sort_order: idx,
      })),
      votes: [],
    };
    next.polls = [poll, ...(next.polls ?? [])];
    this.save(next);
    return structuredClone(poll);
  }

  async reviewPoll(
    pollId: string,
    approve: boolean,
    actorMemberId: string,
    rejectionReason?: string | null,
  ): Promise<MessPoll> {
    this.assertAdminOrManager(actorMemberId);
    const next = structuredClone(this.state);
    const list = next.polls ?? [];
    const idx = list.findIndex((p) => p.id === pollId);
    if (idx === -1) throw new Error('Poll not found.');
    const now = nowIso();
    list[idx] = {
      ...list[idx],
      status: approve ? 'active' : 'rejected',
      approved_by: actorMemberId,
      approved_at: now,
      rejection_reason: approve ? null : rejectionReason?.trim() || null,
      updated_at: now,
    };
    next.polls = list;
    this.save(next);
    return structuredClone(list[idx]);
  }

  async castPollVote(
    pollId: string,
    optionIds: string[],
    memberId: string,
  ): Promise<void> {
    if (optionIds.length === 0) throw new Error('Select at least one option.');
    const next = structuredClone(this.state);
    const list = next.polls ?? [];
    const idx = list.findIndex((p) => p.id === pollId);
    if (idx === -1) throw new Error('Poll not found.');
    const poll = list[idx];
    if (poll.status !== 'active') throw new Error('This poll is not active.');
    if (poll.closes_at && Date.now() > new Date(poll.closes_at).getTime()) {
      poll.status = 'closed';
      next.polls = list;
      this.save(next);
      throw new Error('This poll has closed.');
    }
    if (!poll.allow_multiple && optionIds.length > 1) {
      throw new Error('Multiple selections are not allowed for this poll.');
    }
    const hasVoted = poll.votes.some((v) => v.member_id === memberId);
    if (hasVoted && !poll.allow_vote_change) {
      throw new Error('Vote changes are not allowed on this poll.');
    }
    const now = nowIso();
    const remaining = poll.votes.filter((v) => v.member_id !== memberId);
    const added = optionIds.map((optId) => ({
      id: makeUuid(),
      poll_id: pollId,
      option_id: optId,
      member_id: memberId,
      created_at: now,
    }));
    poll.votes = [...remaining, ...added];
    next.polls = list;
    this.save(next);
  }

  async closePoll(pollId: string, actorMemberId: string): Promise<MessPoll> {
    const actor = this.getActor(actorMemberId);
    const next = structuredClone(this.state);
    const list = next.polls ?? [];
    const idx = list.findIndex((p) => p.id === pollId);
    if (idx === -1) throw new Error('Poll not found.');
    const isPrivileged = actor.role === 'admin' || actor.role === 'manager';
    if (list[idx].created_by !== actor.id && !isPrivileged) {
      throw new Error('Only admin, manager, or poll creator can close this poll.');
    }
    list[idx] = { ...list[idx], status: 'closed', updated_at: nowIso() };
    next.polls = list;
    this.save(next);
    return structuredClone(list[idx]);
  }

  // ==========================================================================
  // Automated Notifications & Preferences
  // ==========================================================================
  async listInAppNotifications(memberId: string, limit = 50): Promise<InAppNotification[]> {
    const list = (this.state.inAppNotifications ?? [])
      .filter((n) => n.member_id === memberId)
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .slice(0, limit);
    return structuredClone(list);
  }

  async createInAppNotification(input: {
    member_id: string;
    type: NotificationType;
    title: string;
    body: string;
    link?: string | null;
    dedup_key?: string | null;
    metadata?: Record<string, unknown>;
  }): Promise<InAppNotification | null> {
    const next = structuredClone(this.state);
    const existingList = next.inAppNotifications ?? [];
    if (
      input.dedup_key &&
      existingList.some((n) => n.member_id === input.member_id && n.dedup_key === input.dedup_key)
    ) {
      return null;
    }
    const notif: InAppNotification = {
      id: makeUuid(),
      member_id: input.member_id,
      type: input.type,
      title: input.title,
      body: input.body,
      link: input.link ?? null,
      dedup_key: input.dedup_key ?? null,
      metadata: input.metadata ?? {},
      is_read: false,
      read_at: null,
      created_at: nowIso(),
    };
    next.inAppNotifications = [notif, ...existingList];
    this.save(next);
    return structuredClone(notif);
  }

  async markNotificationsRead(memberId: string, notificationIds?: string[]): Promise<void> {
    const next = structuredClone(this.state);
    const idSet = notificationIds ? new Set(notificationIds) : null;
    const now = nowIso();
    let changed = false;
    next.inAppNotifications = (next.inAppNotifications ?? []).map((n) => {
      if (n.member_id !== memberId || n.is_read) return n;
      if (idSet && !idSet.has(n.id)) return n;
      changed = true;
      return { ...n, is_read: true, read_at: now };
    });
    if (changed) this.save(next);
  }

  async getNotificationPreferences(memberId: string): Promise<NotificationPreference> {
    const found = (this.state.notificationPreferences ?? []).find(
      (p) => p.member_id === memberId,
    );
    if (found) return structuredClone(found);
    return {
      member_id: memberId,
      in_app_enabled: true,
      push_enabled: false,
      bill_reminders_enabled: true,
      daily_meal_summary_enabled: true,
      chat_mentions_enabled: true,
      announcements_enabled: true,
      polls_enabled: true,
      updated_at: nowIso(),
    };
  }

  async saveNotificationPreferences(
    memberId: string,
    prefs: Partial<Omit<NotificationPreference, 'member_id' | 'updated_at'>>,
  ): Promise<NotificationPreference> {
    const current = await this.getNotificationPreferences(memberId);
    const updated: NotificationPreference = {
      ...current,
      ...prefs,
      member_id: memberId,
      updated_at: nowIso(),
    };
    const next = structuredClone(this.state);
    const list = (next.notificationPreferences ?? []).filter((p) => p.member_id !== memberId);
    next.notificationPreferences = [...list, updated];
    this.save(next);
    return structuredClone(updated);
  }

  async savePushSubscription(
    memberId: string,
    sub: { endpoint: string; p256dh: string; auth: string; user_agent?: string | null },
  ): Promise<PushSubscriptionRecord> {
    const next = structuredClone(this.state);
    const now = nowIso();
    const record: PushSubscriptionRecord = {
      id: makeUuid(),
      member_id: memberId,
      endpoint: sub.endpoint,
      p256dh: sub.p256dh,
      auth: sub.auth,
      user_agent: sub.user_agent ?? null,
      is_active: true,
      created_at: now,
      updated_at: now,
    };
    const list = (next.pushSubscriptions ?? []).filter((s) => s.endpoint !== sub.endpoint);
    next.pushSubscriptions = [...list, record];
    this.save(next);
    return structuredClone(record);
  }

  async removePushSubscription(memberId: string, endpoint: string): Promise<void> {
    const next = structuredClone(this.state);
    next.pushSubscriptions = (next.pushSubscriptions ?? []).filter(
      (s) => !(s.member_id === memberId && s.endpoint === endpoint),
    );
    this.save(next);
  }

  async updateCommunicationSettings(
    input: {
      message_edit_window_minutes: number;
      daily_meal_summary_enabled: boolean;
      daily_meal_summary_hour: number;
    },
    actorMemberId: string,
  ): Promise<MessSettings> {
    this.assertAdmin(actorMemberId);
    const next = structuredClone(this.state);
    next.settings = {
      ...next.settings,
      message_edit_window_minutes: Math.max(0, Math.min(1440, input.message_edit_window_minutes)),
      daily_meal_summary_enabled: input.daily_meal_summary_enabled,
      daily_meal_summary_hour: Math.max(0, Math.min(23, input.daily_meal_summary_hour)),
      updated_at: nowIso(),
    };
    this.save(next);
    return structuredClone(next.settings);
  }
}
