-- ============================================================================
-- MESSFLOW Migration 0006: Phase 06 Deposit/Expense Notes, Corrections & Reversals
-- ============================================================================

ALTER TABLE public.deposits
  ADD COLUMN IF NOT EXISTS reference_code TEXT NULL;

ALTER TABLE public.expenses
  ADD COLUMN IF NOT EXISTS notes TEXT NULL,
  ADD COLUMN IF NOT EXISTS supersedes_expense_id UUID NULL REFERENCES public.expenses(id) ON DELETE RESTRICT;

ALTER TABLE public.deposits
  ADD COLUMN IF NOT EXISTS supersedes_deposit_id UUID NULL REFERENCES public.deposits(id) ON DELETE RESTRICT;

DROP FUNCTION IF EXISTS public.rpc_record_deposit(UUID, UUID, BIGINT, TIMESTAMPTZ, TEXT, TEXT);
CREATE OR REPLACE FUNCTION public.rpc_record_deposit(
  p_idempotency_key UUID,
  p_member_id UUID,
  p_amount_paisa BIGINT,
  p_deposit_at TIMESTAMPTZ,
  p_payment_method TEXT,
  p_reference_note TEXT DEFAULT NULL,
  p_reference_code TEXT DEFAULT NULL
)
RETURNS public.deposits
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor public.members;
  v_existing public.deposits;
  v_month_id TEXT;
  v_code TEXT;
  v_deposit public.deposits;
BEGIN
  SELECT * INTO v_actor FROM public.members WHERE auth_user_id = auth.uid();
  IF NOT FOUND OR v_actor.role NOT IN ('admin', 'manager') THEN
    RAISE EXCEPTION 'Only administrators or managers can record member deposits.';
  END IF;

  SELECT * INTO v_existing FROM public.deposits WHERE idempotency_key = p_idempotency_key;
  IF FOUND THEN
    RETURN v_existing;
  END IF;

  IF p_amount_paisa <= 0 THEN
    RAISE EXCEPTION 'Deposit amount must be positive.';
  END IF;

  v_month_id := public.resolve_open_month_for_date(p_deposit_at::DATE);
  v_code := public.generate_txn_code('DEP', v_month_id);

  INSERT INTO public.deposits (
    transaction_code, idempotency_key, month_id, member_id, amount_paisa,
    deposit_at, payment_method, reference_code, reference_note, recorded_by
  )
  VALUES (
    v_code, p_idempotency_key, v_month_id, p_member_id, p_amount_paisa,
    COALESCE(p_deposit_at, now()), p_payment_method,
    NULLIF(trim(p_reference_code), ''), NULLIF(trim(p_reference_note), ''), v_actor.id
  )
  RETURNING * INTO v_deposit;

  INSERT INTO public.fund_ledger_entries (month_id, entry_type, direction, amount_paisa, source_table, source_id, occurred_at, recorded_by, note)
  VALUES (v_month_id, 'deposit', 'inflow', p_amount_paisa, 'deposits', v_deposit.id, v_deposit.deposit_at, v_actor.id, COALESCE(v_deposit.reference_note, v_code));

  INSERT INTO public.member_ledger_entries (month_id, member_id, entry_type, signed_amount_paisa, source_table, source_id, occurred_at, recorded_by, note)
  VALUES (v_month_id, p_member_id, 'deposit', p_amount_paisa, 'deposits', v_deposit.id, v_deposit.deposit_at, v_actor.id, COALESCE(v_deposit.reference_note, v_code));

  INSERT INTO public.audit_logs (table_name, record_id, action, actor_user_id, actor_member_id, after_data, reason)
  VALUES ('deposits', v_deposit.id::TEXT, 'RECORD_DEPOSIT', auth.uid(), v_actor.id, to_jsonb(v_deposit), 'Member deposit posted');

  RETURN v_deposit;
END;
$$;

DROP FUNCTION IF EXISTS public.rpc_record_expense(UUID, DATE, TEXT, TEXT, BIGINT, TEXT, TEXT, UUID, TEXT);
CREATE OR REPLACE FUNCTION public.rpc_record_expense(
  p_idempotency_key UUID,
  p_expense_date DATE,
  p_category TEXT,
  p_allocation_rule TEXT,
  p_amount_paisa BIGINT,
  p_description TEXT,
  p_payment_source TEXT,
  p_paid_by_member_id UUID DEFAULT NULL,
  p_receipt_path TEXT DEFAULT NULL,
  p_notes TEXT DEFAULT NULL
)
RETURNS public.expenses
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor public.members;
  v_existing public.expenses;
  v_month_id TEXT;
  v_code TEXT;
  v_is_food BOOLEAN;
  v_rule TEXT;
  v_approval TEXT;
  v_expense public.expenses;
BEGIN
  SELECT * INTO v_actor FROM public.members WHERE auth_user_id = auth.uid();
  IF NOT FOUND OR v_actor.role = 'viewer' THEN
    RAISE EXCEPTION 'Authorized member access required.';
  END IF;

  SELECT * INTO v_existing FROM public.expenses WHERE idempotency_key = p_idempotency_key;
  IF FOUND THEN
    RETURN v_existing;
  END IF;

  IF p_amount_paisa <= 0 THEN
    RAISE EXCEPTION 'Expense amount must be positive.';
  END IF;

  v_month_id := public.resolve_open_month_for_date(p_expense_date);
  v_is_food := (p_category = 'food_market');
  v_rule := CASE WHEN v_is_food THEN 'meal_rate' ELSE p_allocation_rule END;
  v_approval := CASE WHEN v_actor.role IN ('admin', 'manager') THEN 'approved' ELSE 'pending' END;
  v_code := public.generate_txn_code('EXP', v_month_id);

  INSERT INTO public.expenses (
    expense_code, idempotency_key, month_id, expense_date, category,
    is_food_eligible, allocation_rule, amount_paisa, description, notes,
    payment_source, paid_by_member_id, approval_status,
    approved_by, approved_at, receipt_path, recorded_by
  )
  VALUES (
    v_code, p_idempotency_key, v_month_id, p_expense_date, p_category,
    v_is_food, v_rule, p_amount_paisa, trim(p_description), NULLIF(trim(p_notes), ''),
    p_payment_source, CASE WHEN p_payment_source = 'personal_member' THEN p_paid_by_member_id ELSE NULL END, v_approval,
    CASE WHEN v_approval = 'approved' THEN v_actor.id ELSE NULL END,
    CASE WHEN v_approval = 'approved' THEN now() ELSE NULL END,
    NULLIF(trim(p_receipt_path), ''), v_actor.id
  )
  RETURNING * INTO v_expense;

  IF v_approval = 'approved' THEN
    IF v_expense.payment_source = 'central_fund' THEN
      INSERT INTO public.fund_ledger_entries (month_id, entry_type, direction, amount_paisa, source_table, source_id, occurred_at, recorded_by, note)
      VALUES (v_month_id, 'fund_expense', 'outflow', p_amount_paisa, 'expenses', v_expense.id, p_expense_date::TIMESTAMPTZ, v_actor.id, v_expense.description);
    ELSE
      INSERT INTO public.member_ledger_entries (month_id, member_id, entry_type, signed_amount_paisa, source_table, source_id, occurred_at, recorded_by, note)
      VALUES (v_month_id, v_expense.paid_by_member_id, 'personal_expense_credit', p_amount_paisa, 'expenses', v_expense.id, p_expense_date::TIMESTAMPTZ, v_actor.id, v_expense.description);
    END IF;
  END IF;

  INSERT INTO public.audit_logs (table_name, record_id, action, actor_user_id, actor_member_id, after_data, reason)
  VALUES ('expenses', v_expense.id::TEXT, 'RECORD_EXPENSE', auth.uid(), v_actor.id, to_jsonb(v_expense), v_expense.description);

  RETURN v_expense;
END;
$$;

-- Safe Deposit Correction: Atomically reverses original & creates replacement
CREATE OR REPLACE FUNCTION public.rpc_correct_deposit(
  p_original_deposit_id UUID,
  p_idempotency_key UUID,
  p_member_id UUID,
  p_amount_paisa BIGINT,
  p_deposit_at TIMESTAMPTZ,
  p_payment_method TEXT,
  p_reference_code TEXT DEFAULT NULL,
  p_reference_note TEXT DEFAULT NULL,
  p_reason TEXT DEFAULT 'Deposit corrected'
)
RETURNS public.deposits
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor public.members;
  v_existing public.deposits;
  v_new public.deposits;
BEGIN
  SELECT * INTO v_actor FROM public.members WHERE auth_user_id = auth.uid();
  IF NOT FOUND OR v_actor.role NOT IN ('admin', 'manager') THEN
    RAISE EXCEPTION 'Only administrators or managers can correct deposits.';
  END IF;

  SELECT * INTO v_existing FROM public.deposits WHERE idempotency_key = p_idempotency_key;
  IF FOUND THEN
    RETURN v_existing;
  END IF;

  PERFORM public.rpc_reverse_deposit(p_original_deposit_id, COALESCE(NULLIF(trim(p_reason), ''), 'Corrected by replacement entry'));

  v_new := public.rpc_record_deposit(
    p_idempotency_key,
    p_member_id,
    p_amount_paisa,
    p_deposit_at,
    p_payment_method,
    p_reference_note
  );

  UPDATE public.deposits
  SET reference_code = NULLIF(trim(p_reference_code), ''),
      supersedes_deposit_id = p_original_deposit_id
  WHERE id = v_new.id
  RETURNING * INTO v_new;

  RETURN v_new;
END;
$$;

-- Safe Expense Correction: Atomically reverses original & creates replacement
CREATE OR REPLACE FUNCTION public.rpc_correct_expense(
  p_original_expense_id UUID,
  p_idempotency_key UUID,
  p_expense_date DATE,
  p_category TEXT,
  p_allocation_rule TEXT,
  p_amount_paisa BIGINT,
  p_description TEXT,
  p_payment_source TEXT,
  p_paid_by_member_id UUID DEFAULT NULL,
  p_receipt_path TEXT DEFAULT NULL,
  p_notes TEXT DEFAULT NULL,
  p_reason TEXT DEFAULT 'Expense corrected'
)
RETURNS public.expenses
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor public.members;
  v_existing public.expenses;
  v_new public.expenses;
BEGIN
  SELECT * INTO v_actor FROM public.members WHERE auth_user_id = auth.uid();
  IF NOT FOUND OR v_actor.role NOT IN ('admin', 'manager') THEN
    RAISE EXCEPTION 'Only administrators or managers can correct expenses.';
  END IF;

  SELECT * INTO v_existing FROM public.expenses WHERE idempotency_key = p_idempotency_key;
  IF FOUND THEN
    RETURN v_existing;
  END IF;

  PERFORM public.rpc_reverse_expense(p_original_expense_id, COALESCE(NULLIF(trim(p_reason), ''), 'Corrected by replacement entry'));

  v_new := public.rpc_record_expense(
    p_idempotency_key,
    p_expense_date,
    p_category,
    p_allocation_rule,
    p_amount_paisa,
    p_description,
    p_payment_source,
    p_paid_by_member_id,
    p_receipt_path
  );

  UPDATE public.expenses
  SET notes = NULLIF(trim(p_notes), ''),
      supersedes_expense_id = p_original_expense_id
  WHERE id = v_new.id
  RETURNING * INTO v_new;

  RETURN v_new;
END;
$$;

-- Reverse Other Fund Income
CREATE OR REPLACE FUNCTION public.rpc_reverse_other_income(
  p_income_id UUID,
  p_reason TEXT
)
RETURNS public.fund_other_incomes
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor public.members;
  v_before public.fund_other_incomes;
  v_after public.fund_other_incomes;
BEGIN
  SELECT * INTO v_actor FROM public.members WHERE auth_user_id = auth.uid();
  IF NOT FOUND OR v_actor.role NOT IN ('admin', 'manager') THEN
    RAISE EXCEPTION 'Only administrators or managers can reverse other fund income.';
  END IF;
  IF length(trim(COALESCE(p_reason, ''))) = 0 THEN
    RAISE EXCEPTION 'Reversal reason is required.';
  END IF;

  SELECT * INTO v_before FROM public.fund_other_incomes WHERE id = p_income_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Other income entry not found.';
  END IF;
  IF v_before.is_reversed THEN
    RETURN v_before;
  END IF;

  PERFORM public.resolve_open_month_for_date(v_before.income_at::DATE);

  UPDATE public.fund_other_incomes
  SET is_reversed = true, reversed_at = now(), reversed_by = v_actor.id, reversal_reason = trim(p_reason)
  WHERE id = p_income_id
  RETURNING * INTO v_after;

  INSERT INTO public.fund_ledger_entries (month_id, entry_type, direction, amount_paisa, source_table, source_id, occurred_at, recorded_by, note)
  VALUES (v_before.month_id, 'other_income_reversal', 'outflow', v_before.amount_paisa, 'fund_other_incomes', v_before.id, now(), v_actor.id, trim(p_reason));

  INSERT INTO public.audit_logs (table_name, record_id, action, actor_user_id, actor_member_id, before_data, after_data, reason)
  VALUES ('fund_other_incomes', p_income_id::TEXT, 'REVERSE_OTHER_INCOME', auth.uid(), v_actor.id, to_jsonb(v_before), to_jsonb(v_after), trim(p_reason));

  RETURN v_after;
END;
$$;

-- Reverse Reimbursement Payout
CREATE OR REPLACE FUNCTION public.rpc_reverse_reimbursement(
  p_reimbursement_id UUID,
  p_reason TEXT
)
RETURNS public.reimbursement_payouts
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor public.members;
  v_before public.reimbursement_payouts;
  v_after public.reimbursement_payouts;
BEGIN
  SELECT * INTO v_actor FROM public.members WHERE auth_user_id = auth.uid();
  IF NOT FOUND OR v_actor.role NOT IN ('admin', 'manager') THEN
    RAISE EXCEPTION 'Only administrators or managers can reverse reimbursement payouts.';
  END IF;
  IF length(trim(COALESCE(p_reason, ''))) = 0 THEN
    RAISE EXCEPTION 'Reversal reason is required.';
  END IF;

  SELECT * INTO v_before FROM public.reimbursement_payouts WHERE id = p_reimbursement_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Reimbursement payout not found.';
  END IF;
  IF v_before.is_reversed THEN
    RETURN v_before;
  END IF;

  PERFORM public.resolve_open_month_for_date(v_before.payout_at::DATE);

  UPDATE public.reimbursement_payouts
  SET is_reversed = true, reversed_at = now(), reversed_by = v_actor.id, reversal_reason = trim(p_reason)
  WHERE id = p_reimbursement_id
  RETURNING * INTO v_after;

  INSERT INTO public.fund_ledger_entries (month_id, entry_type, direction, amount_paisa, source_table, source_id, occurred_at, recorded_by, note)
  VALUES (v_before.month_id, 'reimbursement_reversal', 'inflow', v_before.amount_paisa, 'reimbursement_payouts', v_before.id, now(), v_actor.id, trim(p_reason));

  INSERT INTO public.member_ledger_entries (month_id, member_id, entry_type, signed_amount_paisa, source_table, source_id, occurred_at, recorded_by, note)
  VALUES (v_before.month_id, v_before.member_id, 'reimbursement_reversal', v_before.amount_paisa, 'reimbursement_payouts', v_before.id, now(), v_actor.id, trim(p_reason));

  INSERT INTO public.audit_logs (table_name, record_id, action, actor_user_id, actor_member_id, before_data, after_data, reason)
  VALUES ('reimbursement_payouts', p_reimbursement_id::TEXT, 'REVERSE_REIMBURSEMENT', auth.uid(), v_actor.id, to_jsonb(v_before), to_jsonb(v_after), trim(p_reason));

  RETURN v_after;
END;
$$;
