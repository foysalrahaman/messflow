import { getCurrentMonthId, getMonthStartEnd, parseMonthId } from '@/lib/calendar';
import type {
  AccountingMonth,
  AuditLog,
  DeleteMemberResult,
  Deposit,
  Expense,
  GuestMealEntry,
  MealEntry,
  Member,
  MemberLedgerEntry,
  MessSettings,
} from '@/types/domain';
import type {
  CreateMemberInput,
  MemberHistoryBundle,
  MessRepository,
  UpdateMemberInput,
} from './repository';

const STORAGE_KEY = 'messflow_local_db_v1';

export interface LocalDbState {
  settings: MessSettings;
  members: Member[];
  months: AccountingMonth[];
  mealEntries: MealEntry[];
  guestMealEntries: GuestMealEntry[];
  deposits: Deposit[];
  expenses: Expense[];
  memberLedgerEntries: MemberLedgerEntry[];
  auditLogs: AuditLog[];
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

  const members: Member[] = INITIAL_MEMBER_SEEDS.map((seed) => ({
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
    memberLedgerEntries: [],
    auditLogs: [],
  };
}

/**
 * Ensures the four initial members exist without ever removing, renaming,
 * or replacing existing member records.
 */
export function ensureInitialMembersSeeded(state: LocalDbState): LocalDbState {
  const existingNames = new Set(state.members.map((m) => m.display_name));
  const ts = nowIso();
  const today = todayIso();
  let changed = false;

  for (const seed of INITIAL_MEMBER_SEEDS) {
    if (!existingNames.has(seed.display_name)) {
      state.members.push({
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
  if (changed) {
    return { ...state, members: [...state.members] };
  }
  return state;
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

  seedTestDependency(
    fn: (state: LocalDbState) => void,
  ): void {
    const next = structuredClone(this.state);
    fn(next);
    this.save(next);
  }

  private assertAdmin(actorMemberId: string): Member {
    const actor = this.state.members.find((m) => m.id === actorMemberId);
    if (!actor || actor.role !== 'admin') {
      throw new Error('Only administrators can perform this action.');
    }
    return actor;
  }

  async getSettings(): Promise<MessSettings> {
    return structuredClone(this.state.settings);
  }

  async listMembers(): Promise<Member[]> {
    return structuredClone(this.state.members).sort((a, b) =>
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
    const duplicate = this.state.members.some(
      (m) => m.display_name.toLowerCase() === displayName.toLowerCase(),
    );
    if (duplicate) {
      throw new Error(`Member "${displayName}" already exists.`);
    }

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

  async updateMember(input: UpdateMemberInput, actorMemberId: string): Promise<Member> {
    this.assertAdmin(actorMemberId);
    const next = structuredClone(this.state);
    const idx = next.members.findIndex((m) => m.id === input.id);
    if (idx === -1) {
      throw new Error('Member not found.');
    }

    const displayName = input.display_name.trim();
    const duplicate = next.members.some(
      (m) => m.id !== input.id && m.display_name.toLowerCase() === displayName.toLowerCase(),
    );
    if (duplicate) {
      throw new Error(`Another member with display name "${displayName}" already exists.`);
    }

    const existing = next.members[idx];
    const ts = nowIso();
    const updated: Member = {
      ...existing,
      display_name: displayName,
      full_name: input.full_name.trim(),
      email: input.email?.trim() || null,
      phone: input.phone?.trim() || null,
      role: input.role,
      is_active: input.is_active,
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
    if (!target) {
      throw new Error('Member not found.');
    }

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

    const total = meals + guests + deposits + expenses + ledger;
    if (total > 0) {
      return {
        deleted: false,
        reason: `Cannot permanently delete ${target.display_name} because historical records exist (meals: ${meals}, guests: ${guests}, deposits: ${deposits}, expenses: ${expenses}, ledger: ${ledger}). Deactivate the member instead.`,
        dependencies: { meals, guests, deposits, expenses, ledger },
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
}
