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
  MemberRole,
  MessSettings,
} from '@/types/domain';

export interface CreateMemberInput {
  display_name: string;
  full_name: string;
  email?: string | null;
  phone?: string | null;
  role: MemberRole;
  joined_on?: string;
  initial_opening_balance_paisa?: number;
  notes?: string | null;
}

export interface UpdateMemberInput {
  id: string;
  display_name: string;
  full_name: string;
  email?: string | null;
  phone?: string | null;
  role: MemberRole;
  is_active: boolean;
  left_on?: string | null;
  notes?: string | null;
}

export interface MemberHistoryBundle {
  meals: MealEntry[];
  guestMeals: GuestMealEntry[];
  deposits: Deposit[];
  expenses: Expense[];
  ledgerEntries: MemberLedgerEntry[];
}

export interface MessRepository {
  readonly mode: 'supabase' | 'local';
  getSettings(): Promise<MessSettings>;
  listMembers(): Promise<Member[]>;
  getMemberById(memberId: string): Promise<Member | null>;
  createMember(input: CreateMemberInput, actorMemberId: string): Promise<Member>;
  updateMember(input: UpdateMemberInput, actorMemberId: string): Promise<Member>;
  deleteMemberIfUnused(memberId: string, actorMemberId: string): Promise<DeleteMemberResult>;
  listMonths(): Promise<AccountingMonth[]>;
  ensureMonth(monthId: string): Promise<AccountingMonth>;
  getMemberHistory(memberId: string): Promise<MemberHistoryBundle>;
  listAuditLogs(limit?: number): Promise<AuditLog[]>;
}
