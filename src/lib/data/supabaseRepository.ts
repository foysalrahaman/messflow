import { parseMonthId } from '@/lib/calendar';
import { getSupabaseClient } from '@/lib/supabase';
import type {
  AccountingMonth,
  AuditLog,
  BillPayment,
  DeleteMemberResult,
  Deposit,
  Expense,
  ExtraMemberCharge,
  FundLedgerEntry,
  FundOtherIncome,
  GuestMealEntry,
  MealEntry,
  MealSlot,
  Member,
  MemberJoinRequest,
  MessNotice,
  MessSettings,
  MonthlyClosing,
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

export class SupabaseMessRepository implements MessRepository {
  readonly mode = 'supabase' as const;

  async getSettings(): Promise<MessSettings> {
    const supabase = getSupabaseClient();
    const { data, error } = await supabase.from('mess_settings').select('*').eq('id', 1).single();
    if (error) throw new Error(error.message);
    return data as MessSettings;
  }

  async updateSettings(input: UpdateSettingsInput): Promise<MessSettings> {
    const supabase = getSupabaseClient();
    const { data, error } = await supabase.rpc('rpc_update_mess_settings', {
      p_mess_name: input.mess_name,
      p_breakfast_units_milli: input.breakfast_units_milli,
      p_lunch_units_milli: input.lunch_units_milli,
      p_dinner_units_milli: input.dinner_units_milli,
      p_default_household_rule: input.default_household_rule,
      p_member_self_meal_edit: input.member_self_meal_edit,
      p_google_sheet_id: input.google_sheet_id ?? null,
      p_target_meal_rate_paisa: input.target_meal_rate_paisa ?? null,
    });
    if (error) throw new Error(error.message);
    return data as MessSettings;
  }

  async listMembers(): Promise<Member[]> {
    const supabase = getSupabaseClient();
    const { data, error } = await supabase
      .from('members')
      .select('*')
      .order('sort_order', { ascending: true })
      .order('display_name', { ascending: true });
    if (error && /sort_order/i.test(error.message)) {
      const fallback = await supabase
        .from('members')
        .select('*')
        .order('display_name', { ascending: true });
      if (fallback.error) throw new Error(fallback.error.message);
      return (fallback.data ?? []) as Member[];
    }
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

  async reorderMembers(orderedMemberIds: string[], actorMemberId: string): Promise<void> {
    const supabase = getSupabaseClient();
    const { error } = await supabase.rpc('rpc_reorder_members', {
      p_member_ids: orderedMemberIds,
      p_actor_member_id: actorMemberId,
    });
    if (error) throw new Error(error.message);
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

  private purgedTrashOnce = false;

  async getMonthData(monthId: string): Promise<MonthDataBundle> {
    const supabase = getSupabaseClient();
    if (!this.purgedTrashOnce) {
      this.purgedTrashOnce = true;
      void supabase.rpc('rpc_purge_expired_trash').then(() => {}, () => {});
    }
    const month = await this.ensureMonth(monthId);

    const [
      mealsRes,
      guestsRes,
      depositsRes,
      expensesRes,
      reimbRes,
      incomeRes,
      ledgerRes,
      settlementsRes,
      openingsRes,
      closingRes,
    ] = await Promise.all([
      supabase.from('meal_entries').select('*').eq('month_id', monthId),
      supabase
        .from('guest_meal_entries')
        .select('*')
        .eq('month_id', monthId)
        .order('meal_date', { ascending: false }),
      supabase
        .from('deposits')
        .select('*')
        .eq('month_id', monthId)
        .order('deposit_at', { ascending: false }),
      supabase
        .from('expenses')
        .select('*')
        .eq('month_id', monthId)
        .order('expense_date', { ascending: false }),
      supabase
        .from('reimbursement_payouts')
        .select('*')
        .eq('month_id', monthId)
        .order('payout_at', { ascending: false }),
      supabase
        .from('fund_other_incomes')
        .select('*')
        .eq('month_id', monthId)
        .order('income_at', { ascending: false }),
      supabase
        .from('fund_ledger_entries')
        .select('*')
        .eq('month_id', monthId)
        .order('occurred_at', { ascending: false }),
      supabase
        .from('settlement_transactions')
        .select('*')
        .eq('month_id', monthId)
        .order('settled_at', { ascending: false }),
      supabase.from('period_member_openings').select('*').eq('month_id', monthId),
      supabase.from('monthly_closings').select('*').eq('month_id', monthId).maybeSingle(),
    ]);

    const firstErr = [
      mealsRes,
      guestsRes,
      depositsRes,
      expensesRes,
      reimbRes,
      incomeRes,
      ledgerRes,
      settlementsRes,
      openingsRes,
      closingRes,
    ].find((r) => r.error)?.error;
    if (firstErr) throw new Error(firstErr.message);

    const memberOpenings: Record<string, number> = {};
    for (const row of (openingsRes.data ?? []) as Array<{ member_id: string; opening_credit_paisa: number }>) {
      memberOpenings[row.member_id] = row.opening_credit_paisa;
    }

    return {
      month,
      mealEntries: (mealsRes.data ?? []) as MealEntry[],
      guestMealEntries: (guestsRes.data ?? []) as GuestMealEntry[],
      deposits: (depositsRes.data ?? []) as Deposit[],
      expenses: (expensesRes.data ?? []) as Expense[],
      reimbursements: (reimbRes.data ?? []) as ReimbursementPayout[],
      otherIncomes: (incomeRes.data ?? []) as FundOtherIncome[],
      fundLedgerEntries: (ledgerRes.data ?? []) as FundLedgerEntry[],
      settlements: (settlementsRes.data ?? []) as SettlementTransaction[],
      memberOpenings,
      closingSnapshot: (closingRes.data ?? null) as MonthlyClosing | null,
    };
  }

  async getAllMonthsSummaryData() {
    const supabase = getSupabaseClient();
    const [monthsRes, mealsRes, guestsRes, depositsRes, expensesRes, reimbRes, incomeRes, stlRes, openingsRes] =
      await Promise.all([
        supabase.from('accounting_months').select('*').order('id', { ascending: true }),
        supabase.from('meal_entries').select('*'),
        supabase.from('guest_meal_entries').select('*'),
        supabase.from('deposits').select('*'),
        supabase.from('expenses').select('*'),
        supabase.from('reimbursement_payouts').select('*'),
        supabase.from('fund_other_incomes').select('*'),
        supabase.from('settlement_transactions').select('*'),
        supabase.from('period_member_openings').select('*'),
      ]);

    const firstErr = [
      monthsRes,
      mealsRes,
      guestsRes,
      depositsRes,
      expensesRes,
      reimbRes,
      incomeRes,
      stlRes,
      openingsRes,
    ].find((r) => r.error)?.error;
    if (firstErr) throw new Error(firstErr.message);

    const memberOpeningsByMonth: Record<string, Record<string, number>> = {};
    for (const row of (openingsRes.data ?? []) as Array<{
      month_id: string;
      member_id: string;
      opening_credit_paisa: number;
    }>) {
      if (!memberOpeningsByMonth[row.month_id]) memberOpeningsByMonth[row.month_id] = {};
      memberOpeningsByMonth[row.month_id][row.member_id] = row.opening_credit_paisa;
    }

    return {
      months: (monthsRes.data ?? []) as AccountingMonth[],
      mealEntries: (mealsRes.data ?? []) as MealEntry[],
      guestMealEntries: (guestsRes.data ?? []) as GuestMealEntry[],
      deposits: (depositsRes.data ?? []) as Deposit[],
      expenses: (expensesRes.data ?? []) as Expense[],
      reimbursements: (reimbRes.data ?? []) as ReimbursementPayout[],
      otherIncomes: (incomeRes.data ?? []) as FundOtherIncome[],
      settlements: (stlRes.data ?? []) as SettlementTransaction[],
      memberOpeningsByMonth,
    };
  }

  async setMealEntry(
    mealDate: string,
    memberId: string,
    mealSlot: MealSlot,
    isActive: boolean,
    _actorMemberId: string,
    unitsMilliOverride?: number,
  ): Promise<MealEntry> {
    const supabase = getSupabaseClient();
    const { data, error } = await supabase.rpc('rpc_set_meal_entry', {
      p_meal_date: mealDate,
      p_member_id: memberId,
      p_meal_slot: mealSlot,
      p_is_active: isActive,
      p_units_milli: unitsMilliOverride ?? null,
    });
    if (error) throw new Error(error.message);
    return data as MealEntry;
  }

  async bulkSetDayMeals(
    mealDate: string,
    memberId: string,
    mode: 'all' | 'none',
  ): Promise<MealEntry[]> {
    const supabase = getSupabaseClient();
    const { data, error } = await supabase.rpc('rpc_bulk_set_day_meals', {
      p_meal_date: mealDate,
      p_member_id: memberId,
      p_mode: mode,
    });
    if (error) throw new Error(error.message);
    return (data ?? []) as MealEntry[];
  }

  async addGuestMeal(input: AddGuestMealInput): Promise<GuestMealEntry> {
    const supabase = getSupabaseClient();
    const { data, error } = await supabase.rpc('rpc_add_guest_meal', {
      p_host_member_id: input.host_member_id,
      p_guest_name: input.guest_name,
      p_meal_date: input.meal_date,
      p_meal_slot: input.meal_slot,
      p_units_milli: input.units_milli,
      p_notes: input.notes ?? null,
    });
    if (error) throw new Error(error.message);
    return data as GuestMealEntry;
  }

  async addGuestStay(input: AddGuestStayInput): Promise<GuestMealEntry[]> {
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
        created.push(
          await this.addGuestMeal({
            host_member_id: input.host_member_id,
            guest_name: input.guest_name,
            meal_date: dateStr,
            meal_slot: slot,
            units_milli: input.units_milli,
            notes: input.notes,
          }),
        );
      }
      cursor.setUTCDate(cursor.getUTCDate() + 1);
    }
    return created;
  }

  async updateGuestMeal(input: UpdateGuestMealInput): Promise<GuestMealEntry> {
    const supabase = getSupabaseClient();
    const { data, error } = await supabase.rpc('rpc_update_guest_meal', {
      p_guest_meal_id: input.id,
      p_host_member_id: input.host_member_id,
      p_guest_name: input.guest_name,
      p_meal_date: input.meal_date,
      p_meal_slot: input.meal_slot,
      p_units_milli: input.units_milli,
      p_notes: input.notes ?? null,
      p_reason: input.reason,
    });
    if (error) throw new Error(error.message);
    return data as GuestMealEntry;
  }

  async voidGuestMeal(guestMealId: string, reason: string): Promise<GuestMealEntry> {
    const supabase = getSupabaseClient();
    const { data, error } = await supabase.rpc('rpc_void_guest_meal', {
      p_guest_meal_id: guestMealId,
      p_reason: reason,
    });
    if (error) throw new Error(error.message);
    return data as GuestMealEntry;
  }

  async recordDeposit(input: RecordDepositInput): Promise<Deposit> {
    const supabase = getSupabaseClient();
    const { data, error } = await supabase.rpc('rpc_record_deposit', {
      p_idempotency_key: input.idempotency_key,
      p_member_id: input.member_id,
      p_amount_paisa: input.amount_paisa,
      p_deposit_at: input.deposit_at,
      p_payment_method: input.payment_method,
      p_reference_note: input.reference_note ?? null,
      p_reference_code: input.reference_code ?? null,
    });
    if (error) throw new Error(error.message);
    return data as Deposit;
  }

  async correctDeposit(input: CorrectDepositInput): Promise<Deposit> {
    const supabase = getSupabaseClient();
    const { data, error } = await supabase.rpc('rpc_correct_deposit', {
      p_original_deposit_id: input.original_deposit_id,
      p_idempotency_key: input.idempotency_key,
      p_member_id: input.member_id,
      p_amount_paisa: input.amount_paisa,
      p_deposit_at: input.deposit_at,
      p_payment_method: input.payment_method,
      p_reference_code: input.reference_code ?? null,
      p_reference_note: input.reference_note ?? null,
      p_reason: input.reason,
    });
    if (error) throw new Error(error.message);
    return data as Deposit;
  }

  async reverseDeposit(depositId: string, reason: string): Promise<Deposit> {
    const supabase = getSupabaseClient();
    const { data, error } = await supabase.rpc('rpc_reverse_deposit', {
      p_deposit_id: depositId,
      p_reason: reason,
    });
    if (error) throw new Error(error.message);
    return data as Deposit;
  }

  async restoreDeposit(depositId: string): Promise<Deposit> {
    const supabase = getSupabaseClient();
    const { data, error } = await supabase.rpc('rpc_restore_deposit', {
      p_deposit_id: depositId,
    });
    if (error) throw new Error(error.message);
    return data as Deposit;
  }

  async deleteReversedDeposit(depositId: string): Promise<void> {
    const supabase = getSupabaseClient();
    const { error } = await supabase.rpc('rpc_delete_reversed_deposit', {
      p_deposit_id: depositId,
    });
    if (error) throw new Error(error.message);
  }

  async recordOtherIncome(input: RecordOtherIncomeInput): Promise<FundOtherIncome> {
    const supabase = getSupabaseClient();
    const { data, error } = await supabase.rpc('rpc_record_other_income', {
      p_idempotency_key: input.idempotency_key,
      p_amount_paisa: input.amount_paisa,
      p_income_at: input.income_at,
      p_source_label: input.source_label,
      p_note: input.note ?? null,
    });
    if (error) throw new Error(error.message);
    return data as FundOtherIncome;
  }

  async reverseOtherIncome(incomeId: string, reason: string): Promise<FundOtherIncome> {
    const supabase = getSupabaseClient();
    const { data, error } = await supabase.rpc('rpc_reverse_other_income', {
      p_income_id: incomeId,
      p_reason: reason,
    });
    if (error) throw new Error(error.message);
    return data as FundOtherIncome;
  }

  async recordExpense(input: RecordExpenseInput): Promise<Expense> {
    const supabase = getSupabaseClient();
    const { data, error } = await supabase.rpc('rpc_record_expense', {
      p_idempotency_key: input.idempotency_key,
      p_expense_date: input.expense_date,
      p_category: input.category,
      p_allocation_rule: input.allocation_rule,
      p_amount_paisa: input.amount_paisa,
      p_description: input.description,
      p_payment_source: input.payment_source,
      p_paid_by_member_id: input.paid_by_member_id ?? null,
      p_receipt_path: input.receipt_path ?? null,
      p_notes: input.notes ?? null,
    });
    if (error) throw new Error(error.message);
    return data as Expense;
  }

  async correctExpense(input: CorrectExpenseInput): Promise<Expense> {
    const supabase = getSupabaseClient();
    const { data, error } = await supabase.rpc('rpc_correct_expense', {
      p_original_expense_id: input.original_expense_id,
      p_idempotency_key: input.idempotency_key,
      p_expense_date: input.expense_date,
      p_category: input.category,
      p_allocation_rule: input.allocation_rule,
      p_amount_paisa: input.amount_paisa,
      p_description: input.description,
      p_payment_source: input.payment_source,
      p_paid_by_member_id: input.paid_by_member_id ?? null,
      p_receipt_path: input.receipt_path ?? null,
      p_notes: input.notes ?? null,
      p_reason: input.reason,
    });
    if (error) throw new Error(error.message);
    return data as Expense;
  }

  async approveExpense(expenseId: string, approve: boolean): Promise<Expense> {
    const supabase = getSupabaseClient();
    const { data, error } = await supabase.rpc('rpc_approve_expense', {
      p_expense_id: expenseId,
      p_approve: approve,
    });
    if (error) throw new Error(error.message);
    return data as Expense;
  }

  async reverseExpense(expenseId: string, reason: string): Promise<Expense> {
    const supabase = getSupabaseClient();
    const { data, error } = await supabase.rpc('rpc_reverse_expense', {
      p_expense_id: expenseId,
      p_reason: reason,
    });
    if (error) throw new Error(error.message);
    return data as Expense;
  }

  async restoreExpense(expenseId: string): Promise<Expense> {
    const supabase = getSupabaseClient();
    const { data, error } = await supabase.rpc('rpc_restore_expense', {
      p_expense_id: expenseId,
    });
    if (error) throw new Error(error.message);
    return data as Expense;
  }

  async deleteReversedExpense(expenseId: string): Promise<void> {
    const supabase = getSupabaseClient();
    const { error } = await supabase.rpc('rpc_delete_reversed_expense', {
      p_expense_id: expenseId,
    });
    if (error) throw new Error(error.message);
  }

  async payReimbursement(input: PayReimbursementInput): Promise<ReimbursementPayout> {
    const supabase = getSupabaseClient();
    const { data, error } = await supabase.rpc('rpc_pay_reimbursement', {
      p_idempotency_key: input.idempotency_key,
      p_member_id: input.member_id,
      p_amount_paisa: input.amount_paisa,
      p_payout_at: input.payout_at,
      p_payment_method: input.payment_method,
      p_reference_note: input.reference_note ?? null,
    });
    if (error) throw new Error(error.message);
    return data as ReimbursementPayout;
  }

  async reverseReimbursement(reimbursementId: string, reason: string): Promise<ReimbursementPayout> {
    const supabase = getSupabaseClient();
    const { data, error } = await supabase.rpc('rpc_reverse_reimbursement', {
      p_reimbursement_id: reimbursementId,
      p_reason: reason,
    });
    if (error) throw new Error(error.message);
    return data as ReimbursementPayout;
  }

  async closeMonth(monthId: string, notes: string | null): Promise<MonthlyClosing> {
    const supabase = getSupabaseClient();
    const { data, error } = await supabase.rpc('rpc_close_month', {
      p_month_id: monthId,
      p_notes: notes,
    });
    if (error) throw new Error(error.message);
    return data as MonthlyClosing;
  }

  async recordSettlement(input: RecordSettlementInput): Promise<SettlementTransaction> {
    const supabase = getSupabaseClient();
    const { data, error } = await supabase.rpc('rpc_record_settlement', {
      p_idempotency_key: input.idempotency_key,
      p_month_id: input.month_id,
      p_source_month_id: input.source_month_id ?? input.month_id,
      p_member_id: input.member_id,
      p_direction: input.direction,
      p_amount_paisa: input.amount_paisa,
      p_payment_method: input.payment_method,
      p_reference_note: input.reference_note ?? null,
    });
    if (error) throw new Error(error.message);
    return data as SettlementTransaction;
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

  async listSheetsSyncLogs(limit = 30): Promise<SheetsSyncLog[]> {
    const supabase = getSupabaseClient();
    const { data, error } = await supabase
      .from('sheets_sync_logs')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(limit);
    if (error) throw new Error(error.message);
    return (data ?? []) as SheetsSyncLog[];
  }

  async syncMonthToSheets(input: SyncSheetsInput): Promise<SyncSheetsResult> {
    const supabase = getSupabaseClient();
    const { data: sessionData } = await supabase.auth.getSession();
    let token = sessionData.session?.access_token;
    const expiresAt = sessionData.session?.expires_at ?? 0;
    if (!token || expiresAt * 1000 < Date.now() + 30_000) {
      const { data: refreshed } = await supabase.auth.refreshSession();
      token = refreshed.session?.access_token ?? token;
    }
    if (!token) {
      return { status: 'failed', message: 'Authentication session required for Google Sheets sync. Please sign out and sign in again.' };
    }

    try {
      const resp = await fetch('/api/sheets-sync', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(input),
      });
      const json = (await resp.json()) as {
        status?: SyncSheetsResult['status'];
        message?: string;
        error?: string;
        tabsUpdated?: string[];
      };
      if (!resp.ok || json.status === 'failed') {
        return {
          status: 'failed',
          message: json.error ?? json.message ?? `Sync failed (${resp.status})`,
        };
      }
      return {
        status: json.status ?? 'success',
        message: json.message ?? 'Synced to Google Sheets successfully.',
        tabsUpdated: json.tabsUpdated,
      };
    } catch (err) {
      return {
        status: 'failed',
        message: err instanceof Error ? err.message : 'Network error calling /api/sheets-sync.',
      };
    }
  }

  async listRecurringBills(): Promise<RecurringBill[]> {
    const supabase = getSupabaseClient();
    const { data, error } = await supabase
      .from('recurring_bills')
      .select('*')
      .order('due_day', { ascending: true });
    if (error) throw new Error(error.message);
    return (data ?? []) as RecurringBill[];
  }

  async saveRecurringBill(input: {
    id?: string;
    title: string;
    amount_paisa: number;
    due_day: number;
    is_active: boolean;
  }): Promise<RecurringBill> {
    const supabase = getSupabaseClient();
    if (input.id) {
      const { data, error } = await supabase
        .from('recurring_bills')
        .update({
          title: input.title,
          amount_paisa: input.amount_paisa,
          due_day: input.due_day,
          is_active: input.is_active,
        })
        .eq('id', input.id)
        .select('*')
        .single();
      if (error) throw new Error(error.message);
      return data as RecurringBill;
    }
    const { data, error } = await supabase
      .from('recurring_bills')
      .insert({
        title: input.title,
        amount_paisa: input.amount_paisa,
        due_day: input.due_day,
        is_active: input.is_active,
      })
      .select('*')
      .single();
    if (error) throw new Error(error.message);
    return data as RecurringBill;
  }

  async deleteRecurringBill(billId: string): Promise<void> {
    const supabase = getSupabaseClient();
    const { error } = await supabase.from('recurring_bills').delete().eq('id', billId);
    if (error) throw new Error(error.message);
  }

  async listNotices(): Promise<MessNotice[]> {
    const supabase = getSupabaseClient();
    const { data, error } = await supabase
      .from('mess_notices')
      .select('*')
      .order('created_at', { ascending: false });
    if (error) throw new Error(error.message);
    return (data ?? []) as MessNotice[];
  }

  async createNotice(
    input: { title: string; body: string; target_member_id?: string | null },
    actorMemberId: string,
  ): Promise<MessNotice> {
    const supabase = getSupabaseClient();
    const { data, error } = await supabase
      .from('mess_notices')
      .insert({
        title: input.title,
        body: input.body,
        target_member_id: input.target_member_id ?? null,
        created_by: actorMemberId,
        read_by_member_ids: [actorMemberId],
        replies: [],
      })
      .select('*')
      .single();
    if (error) throw new Error(error.message);
    return data as MessNotice;
  }

  async markNoticeRead(noticeId: string, memberId: string): Promise<void> {
    const supabase = getSupabaseClient();
    const { data: row } = await supabase
      .from('mess_notices')
      .select('read_by_member_ids')
      .eq('id', noticeId)
      .single();
    if (!row) return;
    const list = Array.isArray(row.read_by_member_ids) ? (row.read_by_member_ids as string[]) : [];
    if (!list.includes(memberId)) {
      await supabase
        .from('mess_notices')
        .update({ read_by_member_ids: [...list, memberId] })
        .eq('id', noticeId);
    }
  }

  async replyToNotice(noticeId: string, message: string, memberId: string): Promise<MessNotice> {
    const supabase = getSupabaseClient();
    const [{ data: row }, { data: member }] = await Promise.all([
      supabase.from('mess_notices').select('*').eq('id', noticeId).single(),
      supabase.from('members').select('display_name').eq('id', memberId).single(),
    ]);
    if (!row) throw new Error('Notice not found.');
    const replies = Array.isArray(row.replies) ? row.replies : [];
    const { data, error } = await supabase
      .from('mess_notices')
      .update({
        read_by_member_ids: [memberId],
        replies: [
          ...replies,
          {
            id: crypto.randomUUID(),
            member_id: memberId,
            member_name: member?.display_name ?? 'Member',
            message,
            created_at: new Date().toISOString(),
          },
        ],
      })
      .eq('id', noticeId)
      .select('*')
      .single();
    if (error) throw new Error(error.message);
    return data as MessNotice;
  }

  async listJoinRequests(): Promise<MemberJoinRequest[]> {
    const supabase = getSupabaseClient();
    const { data, error } = await supabase
      .from('member_join_requests')
      .select('*')
      .order('created_at', { ascending: false });
    if (error) throw new Error(error.message);
    return (data ?? []) as MemberJoinRequest[];
  }

  async submitJoinRequest(input: {
    display_name: string;
    full_name: string;
    email: string;
    phone?: string | null;
  }): Promise<MemberJoinRequest> {
    const supabase = getSupabaseClient();
    const { data, error } = await supabase.rpc('rpc_submit_join_request', {
      p_display_name: input.display_name,
      p_full_name: input.full_name,
      p_email: input.email,
      p_phone: input.phone ?? null,
    });
    if (error) throw new Error(error.message);
    return data as MemberJoinRequest;
  }

  async approveJoinRequest(requestId: string, targetMemberId?: string | null): Promise<Member> {
    const supabase = getSupabaseClient();
    const { data, error } = await supabase.rpc('rpc_approve_join_request', {
      p_request_id: requestId,
      p_target_member_id: targetMemberId ?? null,
    });
    if (error) throw new Error(error.message);
    return data as Member;
  }

  async rejectJoinRequest(requestId: string): Promise<void> {
    const supabase = getSupabaseClient();
    const { error } = await supabase.rpc('rpc_reject_join_request', {
      p_request_id: requestId,
    });
    if (error) throw new Error(error.message);
  }

  async listBillPayments(monthId: string): Promise<BillPayment[]> {
    const supabase = getSupabaseClient();
    const { data, error } = await supabase
      .from('bill_payments')
      .select('*')
      .eq('month_id', monthId);
    if (error) throw new Error(error.message);
    return (data ?? []) as BillPayment[];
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
    const supabase = getSupabaseClient();
    if (!input.paid) {
      const { error } = await supabase
        .from('bill_payments')
        .delete()
        .eq('bill_id', input.bill_id)
        .eq('month_id', input.month_id)
        .eq('member_id', input.member_id);
      if (error) throw new Error(error.message);
      return;
    }

    const { error } = await supabase.from('bill_payments').upsert(
      {
        bill_id: input.bill_id,
        month_id: input.month_id,
        member_id: input.member_id,
        amount_paisa: input.amount_paisa,
        paid_at: new Date().toISOString(),
        marked_by: actorMemberId,
        thanked_seen_at: null,
      },
      { onConflict: 'bill_id,month_id,member_id' },
    );
    if (error) throw new Error(error.message);
  }

  async markBillThankYouSeen(paymentId: string): Promise<void> {
    const supabase = getSupabaseClient();
    const { error } = await supabase
      .from('bill_payments')
      .update({ thanked_seen_at: new Date().toISOString() })
      .eq('id', paymentId);
    if (error) throw new Error(error.message);
  }

  async listExtraCharges(monthId: string): Promise<ExtraMemberCharge[]> {
    const supabase = getSupabaseClient();
    const { data, error } = await supabase
      .from('extra_member_charges')
      .select('*')
      .eq('month_id', monthId)
      .order('charge_date', { ascending: false });
    if (error) throw new Error(error.message);
    return (data ?? []) as ExtraMemberCharge[];
  }

  async addExtraCharge(
    input: { member_id: string; charge_date: string; title: string; amount_paisa: number },
    actorMemberId: string,
  ): Promise<ExtraMemberCharge> {
    const supabase = getSupabaseClient();
    const monthId = input.charge_date.slice(0, 7);
    const { data, error } = await supabase
      .from('extra_member_charges')
      .insert({
        month_id: monthId,
        member_id: input.member_id,
        charge_date: input.charge_date,
        title: input.title,
        amount_paisa: input.amount_paisa,
        created_by: actorMemberId,
      })
      .select('*')
      .single();
    if (error) throw new Error(error.message);
    return data as ExtraMemberCharge;
  }

  async deleteExtraCharge(chargeId: string): Promise<void> {
    const supabase = getSupabaseClient();
    const { error } = await supabase
      .from('extra_member_charges')
      .delete()
      .eq('id', chargeId);
    if (error) throw new Error(error.message);
  }

  async updateMyProfile(input: {
    display_name: string;
    full_name: string;
    phone?: string | null;
    room_number?: string | null;
    avatar_url?: string | null;
  }): Promise<Member> {
    const supabase = getSupabaseClient();
    const { data, error } = await supabase.rpc('rpc_update_my_profile', {
      p_display_name: input.display_name,
      p_full_name: input.full_name,
      p_phone: input.phone ?? null,
      p_room_number: input.room_number ?? null,
      p_avatar_url: input.avatar_url ?? null,
    });
    if (error) throw new Error(error.message);
    return data as Member;
  }
}
