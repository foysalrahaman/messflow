import { parseMonthId } from '@/lib/calendar';
import { getSupabaseClient } from '@/lib/supabase';
import type {
  AccountingMonth,
  AuditLog,
  DeleteMemberResult,
  Member,
  MessSettings,
} from '@/types/domain';
import type {
  CreateMemberInput,
  MemberHistoryBundle,
  MessRepository,
  UpdateMemberInput,
} from './repository';

export class SupabaseMessRepository implements MessRepository {
  readonly mode = 'supabase' as const;

  async getSettings(): Promise<MessSettings> {
    const supabase = getSupabaseClient();
    const { data, error } = await supabase.from('mess_settings').select('*').eq('id', 1).single();
    if (error) throw new Error(error.message);
    return data as MessSettings;
  }

  async listMembers(): Promise<Member[]> {
    const supabase = getSupabaseClient();
    const { data, error } = await supabase
      .from('members')
      .select('*')
      .order('display_name', { ascending: true });
    if (error) throw new Error(error.message);
    return (data ?? []) as Member[];
  }

  async getMemberById(memberId: string): Promise<Member | null> {
    const supabase = getSupabaseClient();
    const { data, error } = await supabase
      .from('members')
      .select('*')
      .eq('id', memberId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    return data as Member | null;
  }

  async createMember(input: CreateMemberInput): Promise<Member> {
    const supabase = getSupabaseClient();
    const { data, error } = await supabase.rpc('rpc_create_member', {
      p_display_name: input.display_name,
      p_full_name: input.full_name,
      p_email: input.email ?? null,
      p_phone: input.phone ?? null,
      p_role: input.role,
      p_joined_on: input.joined_on ?? new Date().toISOString().slice(0, 10),
      p_initial_opening_balance_paisa: input.initial_opening_balance_paisa ?? 0,
      p_notes: input.notes ?? null,
    });
    if (error) throw new Error(error.message);
    return data as Member;
  }

  async updateMember(input: UpdateMemberInput): Promise<Member> {
    const supabase = getSupabaseClient();
    const { data, error } = await supabase.rpc('rpc_update_member', {
      p_member_id: input.id,
      p_display_name: input.display_name,
      p_full_name: input.full_name,
      p_email: input.email ?? null,
      p_phone: input.phone ?? null,
      p_role: input.role,
      p_is_active: input.is_active,
      p_left_on: input.left_on ?? null,
      p_notes: input.notes ?? null,
    });
    if (error) throw new Error(error.message);
    return data as Member;
  }

  async deleteMemberIfUnused(memberId: string): Promise<DeleteMemberResult> {
    const supabase = getSupabaseClient();
    const { data, error } = await supabase.rpc('rpc_delete_member_if_unused', {
      p_member_id: memberId,
    });
    if (error) throw new Error(error.message);
    return data as DeleteMemberResult;
  }

  async listMonths(): Promise<AccountingMonth[]> {
    const supabase = getSupabaseClient();
    const { data, error } = await supabase
      .from('accounting_months')
      .select('*')
      .order('id', { ascending: false });
    if (error) throw new Error(error.message);
    return (data ?? []) as AccountingMonth[];
  }

  async ensureMonth(monthId: string): Promise<AccountingMonth> {
    const supabase = getSupabaseClient();
    const { year, month } = parseMonthId(monthId);
    const { error: rpcError } = await supabase.rpc('ensure_accounting_month', {
      p_year: year,
      p_month: month,
    });
    if (rpcError) throw new Error(rpcError.message);

    const { data, error } = await supabase
      .from('accounting_months')
      .select('*')
      .eq('id', monthId)
      .single();
    if (error) throw new Error(error.message);
    return data as AccountingMonth;
  }

  async getMemberHistory(memberId: string): Promise<MemberHistoryBundle> {
    const supabase = getSupabaseClient();
    const [mealsRes, guestsRes, depositsRes, expensesRes, ledgerRes] = await Promise.all([
      supabase
        .from('meal_entries')
        .select('*')
        .eq('member_id', memberId)
        .order('meal_date', { ascending: false }),
      supabase
        .from('guest_meal_entries')
        .select('*')
        .eq('host_member_id', memberId)
        .order('meal_date', { ascending: false }),
      supabase
        .from('deposits')
        .select('*')
        .eq('member_id', memberId)
        .order('deposit_at', { ascending: false }),
      supabase
        .from('expenses')
        .select('*')
        .eq('paid_by_member_id', memberId)
        .order('expense_date', { ascending: false }),
      supabase
        .from('member_ledger_entries')
        .select('*')
        .eq('member_id', memberId)
        .order('occurred_at', { ascending: false }),
    ]);

    if (mealsRes.error) throw new Error(mealsRes.error.message);
    if (guestsRes.error) throw new Error(guestsRes.error.message);
    if (depositsRes.error) throw new Error(depositsRes.error.message);
    if (expensesRes.error) throw new Error(expensesRes.error.message);
    if (ledgerRes.error) throw new Error(ledgerRes.error.message);

    return {
      meals: (mealsRes.data ?? []) as MemberHistoryBundle['meals'],
      guestMeals: (guestsRes.data ?? []) as MemberHistoryBundle['guestMeals'],
      deposits: (depositsRes.data ?? []) as MemberHistoryBundle['deposits'],
      expenses: (expensesRes.data ?? []) as MemberHistoryBundle['expenses'],
      ledgerEntries: (ledgerRes.data ?? []) as MemberHistoryBundle['ledgerEntries'],
    };
  }

  async listAuditLogs(limit = 50): Promise<AuditLog[]> {
    const supabase = getSupabaseClient();
    const { data, error } = await supabase
      .from('audit_logs')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(limit);
    if (error) throw new Error(error.message);
    return (data ?? []) as AuditLog[];
  }
}
