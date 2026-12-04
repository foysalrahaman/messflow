-- ============================================================================
-- MESSFLOW Migration 0004: Phase 04 Operational & Financial Atomic RPCs
-- ============================================================================

-- Helper: Resolve or auto-create an open accounting month for a given date
CREATE OR REPLACE FUNCTION public.resolve_open_month_for_date(p_date DATE)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_month_id TEXT;
  v_status TEXT;
BEGIN
  v_month_id := public.ensure_accounting_month(
    EXTRACT(YEAR FROM p_date)::INTEGER,
    EXTRACT(MONTH FROM p_date)::INTEGER
  );

  SELECT status INTO v_status FROM public.accounting_months WHERE id = v_month_id;
  IF v_status = 'closed' THEN
    RAISE EXCEPTION 'Accounting month % is closed and locked against direct edits.', v_month_id;
  END IF;

  RETURN v_month_id;
END;
$$;

-- Helper: Generate deterministic-prefix unique transaction codes
CREATE OR REPLACE FUNCTION public.generate_txn_code(p_prefix TEXT, p_month_id TEXT)
RETURNS TEXT
LANGUAGE sql
AS $$
  SELECT format('%s-%s-%s', p_prefix, replace(p_month_id, '-', ''), upper(substr(replace(gen_random_uuid()::TEXT, '-', ''), 1, 6)));
$$;

-- ----------------------------------------------------------------------------
-- 1. Daily Meals RPCs
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rpc_set_meal_entry(
  p_meal_date DATE,
  p_member_id UUID,
  p_meal_slot TEXT,
  p_is_active BOOLEAN
)
RETURNS public.meal_entries
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor public.members;
  v_settings public.mess_settings;
  v_month_id TEXT;
  v_units INTEGER;
  v_before public.meal_entries;
  v_after public.meal_entries;
BEGIN
  SELECT * INTO v_actor FROM public.members WHERE auth_user_id = auth.uid();
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Authenticated member profile not found.';
  END IF;
  IF v_actor.role = 'viewer' THEN
    RAISE EXCEPTION 'Viewers cannot modify meals.';
  END IF;

  SELECT * INTO v_settings FROM public.mess_settings WHERE id = 1;
  IF v_actor.role = 'member' AND (v_actor.id <> p_member_id OR NOT v_settings.member_self_meal_edit) THEN
    RAISE EXCEPTION 'You are only permitted to update your own meals.';
  END IF;

  v_month_id := public.resolve_open_month_for_date(p_meal_date);

  v_units := CASE p_meal_slot
    WHEN 'breakfast' THEN v_settings.breakfast_units_milli
    WHEN 'lunch' THEN v_settings.lunch_units_milli
    WHEN 'dinner' THEN v_settings.dinner_units_milli
    ELSE NULL
  END;
  IF v_units IS NULL THEN
    RAISE EXCEPTION 'Invalid meal slot: %', p_meal_slot;
  END IF;

  SELECT * INTO v_before
  FROM public.meal_entries
  WHERE member_id = p_member_id AND meal_date = p_meal_date AND meal_slot = p_meal_slot;

  INSERT INTO public.meal_entries (month_id, member_id, meal_date, meal_slot, units_milli, is_active, updated_by)
  VALUES (v_month_id, p_member_id, p_meal_date, p_meal_slot, v_units, p_is_active, v_actor.id)
  ON CONFLICT (member_id, meal_date, meal_slot)
  DO UPDATE SET
    is_active = EXCLUDED.is_active,
    units_milli = EXCLUDED.units_milli,
    updated_by = EXCLUDED.updated_by,
    updated_at = now()
  RETURNING * INTO v_after;

  INSERT INTO public.audit_logs (table_name, record_id, action, actor_user_id, actor_member_id, before_data, after_data, reason)
  VALUES (
    'meal_entries',
    v_after.id::TEXT,
    CASE WHEN p_is_active THEN 'MEAL_ACTIVATED' ELSE 'MEAL_DEACTIVATED' END,
    auth.uid(),
    v_actor.id,
    CASE WHEN v_before.id IS NOT NULL THEN to_jsonb(v_before) ELSE NULL END,
    to_jsonb(v_after),
    format('Set %s on %s to %s', p_meal_slot, p_meal_date, p_is_active)
  );

  RETURN v_after;
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_bulk_set_day_meals(
  p_meal_date DATE,
  p_member_id UUID,
  p_mode TEXT
)
RETURNS SETOF public.meal_entries
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_active BOOLEAN;
  v_slot TEXT;
BEGIN
  IF p_mode NOT IN ('all', 'none') THEN
    RAISE EXCEPTION 'Mode must be all or none.';
  END IF;
  v_active := (p_mode = 'all');

  FOREACH v_slot IN ARRAY ARRAY['breakfast', 'lunch', 'dinner'] LOOP
    RETURN NEXT public.rpc_set_meal_entry(p_meal_date, p_member_id, v_slot, v_active);
  END LOOP;
  RETURN;
END;
$$;

-- ----------------------------------------------------------------------------
-- 2. Guest Meal RPCs
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rpc_add_guest_meal(
  p_host_member_id UUID,
  p_guest_name TEXT,
  p_meal_date DATE,
  p_meal_slot TEXT,
  p_units_milli INTEGER DEFAULT 1000,
  p_notes TEXT DEFAULT NULL
)
RETURNS public.guest_meal_entries
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor public.members;
  v_month_id TEXT;
  v_row public.guest_meal_entries;
BEGIN
  SELECT * INTO v_actor FROM public.members WHERE auth_user_id = auth.uid();
  IF NOT FOUND OR v_actor.role = 'viewer' THEN
    RAISE EXCEPTION 'Authorized member access required.';
  END IF;
  IF v_actor.role = 'member' AND v_actor.id <> p_host_member_id THEN
    RAISE EXCEPTION 'Members can only log guests under themselves.';
  END IF;

  v_month_id := public.resolve_open_month_for_date(p_meal_date);

  INSERT INTO public.guest_meal_entries (
    month_id, host_member_id, guest_name, meal_date, meal_slot, units_milli, notes, recorded_by
  )
  VALUES (
    v_month_id, p_host_member_id, trim(p_guest_name), p_meal_date, p_meal_slot, p_units_milli, NULLIF(trim(p_notes), ''), v_actor.id
  )
  RETURNING * INTO v_row;

  INSERT INTO public.audit_logs (table_name, record_id, action, actor_user_id, actor_member_id, after_data, reason)
  VALUES ('guest_meal_entries', v_row.id::TEXT, 'ADD_GUEST_MEAL', auth.uid(), v_actor.id, to_jsonb(v_row), 'Guest meal recorded');

  RETURN v_row;
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_void_guest_meal(
  p_guest_meal_id UUID,
  p_reason TEXT
)
RETURNS public.guest_meal_entries
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor public.members;
  v_before public.guest_meal_entries;
  v_after public.guest_meal_entries;
BEGIN
  SELECT * INTO v_actor FROM public.members WHERE auth_user_id = auth.uid();
  IF NOT FOUND OR v_actor.role NOT IN ('admin', 'manager') THEN
    RAISE EXCEPTION 'Only administrators or managers can void guest meals.';
  END IF;
  IF length(trim(COALESCE(p_reason, ''))) = 0 THEN
    RAISE EXCEPTION 'A void reason is required.';
  END IF;

  SELECT * INTO v_before FROM public.guest_meal_entries WHERE id = p_guest_meal_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Guest meal entry not found.';
  END IF;

  PERFORM public.resolve_open_month_for_date(v_before.meal_date);

  UPDATE public.guest_meal_entries
  SET is_voided = true, voided_at = now(), voided_by = v_actor.id, void_reason = trim(p_reason)
  WHERE id = p_guest_meal_id
  RETURNING * INTO v_after;

  INSERT INTO public.audit_logs (table_name, record_id, action, actor_user_id, actor_member_id, before_data, after_data, reason)
  VALUES ('guest_meal_entries', p_guest_meal_id::TEXT, 'VOID_GUEST_MEAL', auth.uid(), v_actor.id, to_jsonb(v_before), to_jsonb(v_after), trim(p_reason));

  RETURN v_after;
END;
$$;

-- ----------------------------------------------------------------------------
-- 3. Deposits & Other Fund Income RPCs (Atomic Fund + Member Ledgers)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rpc_record_deposit(
  p_idempotency_key UUID,
  p_member_id UUID,
  p_amount_paisa BIGINT,
  p_deposit_at TIMESTAMPTZ,
  p_payment_method TEXT,
  p_reference_note TEXT DEFAULT NULL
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
    deposit_at, payment_method, reference_note, recorded_by
  )
  VALUES (
    v_code, p_idempotency_key, v_month_id, p_member_id, p_amount_paisa,
    COALESCE(p_deposit_at, now()), p_payment_method, NULLIF(trim(p_reference_note), ''), v_actor.id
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

CREATE OR REPLACE FUNCTION public.rpc_reverse_deposit(
  p_deposit_id UUID,
  p_reason TEXT
)
RETURNS public.deposits
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor public.members;
  v_before public.deposits;
  v_after public.deposits;
BEGIN
  SELECT * INTO v_actor FROM public.members WHERE auth_user_id = auth.uid();
  IF NOT FOUND OR v_actor.role NOT IN ('admin', 'manager') THEN
    RAISE EXCEPTION 'Only administrators or managers can reverse deposits.';
  END IF;
  IF length(trim(COALESCE(p_reason, ''))) = 0 THEN
    RAISE EXCEPTION 'Reversal reason is required.';
  END IF;

  SELECT * INTO v_before FROM public.deposits WHERE id = p_deposit_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Deposit not found.';
  END IF;
  IF v_before.is_reversed THEN
    RETURN v_before;
  END IF;

  PERFORM public.resolve_open_month_for_date(v_before.deposit_at::DATE);

  UPDATE public.deposits
  SET is_reversed = true, reversed_at = now(), reversed_by = v_actor.id, reversal_reason = trim(p_reason)
  WHERE id = p_deposit_id
  RETURNING * INTO v_after;

  INSERT INTO public.fund_ledger_entries (month_id, entry_type, direction, amount_paisa, source_table, source_id, occurred_at, recorded_by, note)
  VALUES (v_before.month_id, 'deposit_reversal', 'outflow', v_before.amount_paisa, 'deposits', v_before.id, now(), v_actor.id, trim(p_reason));

  INSERT INTO public.member_ledger_entries (month_id, member_id, entry_type, signed_amount_paisa, source_table, source_id, occurred_at, recorded_by, note)
  VALUES (v_before.month_id, v_before.member_id, 'deposit_reversal', -v_before.amount_paisa, 'deposits', v_before.id, now(), v_actor.id, trim(p_reason));

  INSERT INTO public.audit_logs (table_name, record_id, action, actor_user_id, actor_member_id, before_data, after_data, reason)
  VALUES ('deposits', p_deposit_id::TEXT, 'REVERSE_DEPOSIT', auth.uid(), v_actor.id, to_jsonb(v_before), to_jsonb(v_after), trim(p_reason));

  RETURN v_after;
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_record_other_income(
  p_idempotency_key UUID,
  p_amount_paisa BIGINT,
  p_income_at TIMESTAMPTZ,
  p_source_label TEXT,
  p_note TEXT DEFAULT NULL
)
RETURNS public.fund_other_incomes
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor public.members;
  v_existing public.fund_other_incomes;
  v_month_id TEXT;
  v_code TEXT;
  v_income public.fund_other_incomes;
BEGIN
  SELECT * INTO v_actor FROM public.members WHERE auth_user_id = auth.uid();
  IF NOT FOUND OR v_actor.role NOT IN ('admin', 'manager') THEN
    RAISE EXCEPTION 'Only administrators or managers can record other fund income.';
  END IF;

  SELECT * INTO v_existing FROM public.fund_other_incomes WHERE idempotency_key = p_idempotency_key;
  IF FOUND THEN
    RETURN v_existing;
  END IF;

  v_month_id := public.resolve_open_month_for_date(p_income_at::DATE);
  v_code := public.generate_txn_code('INC', v_month_id);

  INSERT INTO public.fund_other_incomes (income_code, idempotency_key, month_id, amount_paisa, income_at, source_label, note, recorded_by)
  VALUES (v_code, p_idempotency_key, v_month_id, p_amount_paisa, COALESCE(p_income_at, now()), trim(p_source_label), NULLIF(trim(p_note), ''), v_actor.id)
  RETURNING * INTO v_income;

  INSERT INTO public.fund_ledger_entries (month_id, entry_type, direction, amount_paisa, source_table, source_id, occurred_at, recorded_by, note)
  VALUES (v_month_id, 'other_income', 'inflow', p_amount_paisa, 'fund_other_incomes', v_income.id, v_income.income_at, v_actor.id, v_income.source_label);

  INSERT INTO public.audit_logs (table_name, record_id, action, actor_user_id, actor_member_id, after_data, reason)
  VALUES ('fund_other_incomes', v_income.id::TEXT, 'RECORD_OTHER_INCOME', auth.uid(), v_actor.id, to_jsonb(v_income), v_income.source_label);

  RETURN v_income;
END;
$$;

-- ----------------------------------------------------------------------------
-- 4. Expenses & Reimbursements RPCs (No Fake Deposits!)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rpc_record_expense(
  p_idempotency_key UUID,
  p_expense_date DATE,
  p_category TEXT,
  p_allocation_rule TEXT,
  p_amount_paisa BIGINT,
  p_description TEXT,
  p_payment_source TEXT,
  p_paid_by_member_id UUID DEFAULT NULL,
  p_receipt_path TEXT DEFAULT NULL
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
    is_food_eligible, allocation_rule, amount_paisa, description,
    payment_source, paid_by_member_id, approval_status,
    approved_by, approved_at, receipt_path, recorded_by
  )
  VALUES (
    v_code, p_idempotency_key, v_month_id, p_expense_date, p_category,
    v_is_food, v_rule, p_amount_paisa, trim(p_description),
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

CREATE OR REPLACE FUNCTION public.rpc_approve_expense(
  p_expense_id UUID,
  p_approve BOOLEAN
)
RETURNS public.expenses
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor public.members;
  v_before public.expenses;
  v_after public.expenses;
BEGIN
  SELECT * INTO v_actor FROM public.members WHERE auth_user_id = auth.uid();
  IF NOT FOUND OR v_actor.role NOT IN ('admin', 'manager') THEN
    RAISE EXCEPTION 'Only administrators or managers can approve expenses.';
  END IF;

  SELECT * INTO v_before FROM public.expenses WHERE id = p_expense_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Expense not found.';
  END IF;
  IF v_before.approval_status <> 'pending' THEN
    RETURN v_before;
  END IF;

  PERFORM public.resolve_open_month_for_date(v_before.expense_date);

  UPDATE public.expenses
  SET
    approval_status = CASE WHEN p_approve THEN 'approved' ELSE 'rejected' END,
    approved_by = v_actor.id,
    approved_at = now()
  WHERE id = p_expense_id
  RETURNING * INTO v_after;

  IF p_approve THEN
    IF v_after.payment_source = 'central_fund' THEN
      INSERT INTO public.fund_ledger_entries (month_id, entry_type, direction, amount_paisa, source_table, source_id, occurred_at, recorded_by, note)
      VALUES (v_after.month_id, 'fund_expense', 'outflow', v_after.amount_paisa, 'expenses', v_after.id, v_after.expense_date::TIMESTAMPTZ, v_actor.id, v_after.description);
    ELSE
      INSERT INTO public.member_ledger_entries (month_id, member_id, entry_type, signed_amount_paisa, source_table, source_id, occurred_at, recorded_by, note)
      VALUES (v_after.month_id, v_after.paid_by_member_id, 'personal_expense_credit', v_after.amount_paisa, 'expenses', v_after.id, v_after.expense_date::TIMESTAMPTZ, v_actor.id, v_after.description);
    END IF;
  END IF;

  INSERT INTO public.audit_logs (table_name, record_id, action, actor_user_id, actor_member_id, before_data, after_data, reason)
  VALUES ('expenses', p_expense_id::TEXT, CASE WHEN p_approve THEN 'APPROVE_EXPENSE' ELSE 'REJECT_EXPENSE' END, auth.uid(), v_actor.id, to_jsonb(v_before), to_jsonb(v_after), 'Expense review');

  RETURN v_after;
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_reverse_expense(
  p_expense_id UUID,
  p_reason TEXT
)
RETURNS public.expenses
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor public.members;
  v_before public.expenses;
  v_after public.expenses;
BEGIN
  SELECT * INTO v_actor FROM public.members WHERE auth_user_id = auth.uid();
  IF NOT FOUND OR v_actor.role NOT IN ('admin', 'manager') THEN
    RAISE EXCEPTION 'Only administrators or managers can reverse expenses.';
  END IF;
  IF length(trim(COALESCE(p_reason, ''))) = 0 THEN
    RAISE EXCEPTION 'Reversal reason is required.';
  END IF;

  SELECT * INTO v_before FROM public.expenses WHERE id = p_expense_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Expense not found.';
  END IF;
  IF v_before.is_reversed THEN
    RETURN v_before;
  END IF;

  PERFORM public.resolve_open_month_for_date(v_before.expense_date);

  UPDATE public.expenses
  SET is_reversed = true, reversed_at = now(), reversed_by = v_actor.id, reversal_reason = trim(p_reason)
  WHERE id = p_expense_id
  RETURNING * INTO v_after;

  IF v_before.approval_status = 'approved' THEN
    IF v_before.payment_source = 'central_fund' THEN
      INSERT INTO public.fund_ledger_entries (month_id, entry_type, direction, amount_paisa, source_table, source_id, occurred_at, recorded_by, note)
      VALUES (v_before.month_id, 'fund_expense_reversal', 'inflow', v_before.amount_paisa, 'expenses', v_before.id, now(), v_actor.id, trim(p_reason));
    ELSE
      INSERT INTO public.member_ledger_entries (month_id, member_id, entry_type, signed_amount_paisa, source_table, source_id, occurred_at, recorded_by, note)
      VALUES (v_before.month_id, v_before.paid_by_member_id, 'personal_expense_reversal', -v_before.amount_paisa, 'expenses', v_before.id, now(), v_actor.id, trim(p_reason));
    END IF;
  END IF;

  INSERT INTO public.audit_logs (table_name, record_id, action, actor_user_id, actor_member_id, before_data, after_data, reason)
  VALUES ('expenses', p_expense_id::TEXT, 'REVERSE_EXPENSE', auth.uid(), v_actor.id, to_jsonb(v_before), to_jsonb(v_after), trim(p_reason));

  RETURN v_after;
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_pay_reimbursement(
  p_idempotency_key UUID,
  p_member_id UUID,
  p_amount_paisa BIGINT,
  p_payout_at TIMESTAMPTZ,
  p_payment_method TEXT,
  p_reference_note TEXT DEFAULT NULL
)
RETURNS public.reimbursement_payouts
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor public.members;
  v_existing public.reimbursement_payouts;
  v_month_id TEXT;
  v_credits BIGINT;
  v_paid BIGINT;
  v_unpaid BIGINT;
  v_code TEXT;
  v_payout public.reimbursement_payouts;
BEGIN
  SELECT * INTO v_actor FROM public.members WHERE auth_user_id = auth.uid();
  IF NOT FOUND OR v_actor.role NOT IN ('admin', 'manager') THEN
    RAISE EXCEPTION 'Only administrators or managers can pay reimbursements.';
  END IF;

  SELECT * INTO v_existing FROM public.reimbursement_payouts WHERE idempotency_key = p_idempotency_key;
  IF FOUND THEN
    RETURN v_existing;
  END IF;

  v_month_id := public.resolve_open_month_for_date(p_payout_at::DATE);

  SELECT COALESCE(SUM(amount_paisa), 0) INTO v_credits
  FROM public.expenses
  WHERE month_id = v_month_id
    AND payment_source = 'personal_member'
    AND paid_by_member_id = p_member_id
    AND approval_status = 'approved'
    AND is_reversed = false;

  SELECT COALESCE(SUM(amount_paisa), 0) INTO v_paid
  FROM public.reimbursement_payouts
  WHERE month_id = v_month_id
    AND member_id = p_member_id
    AND is_reversed = false;

  v_unpaid := v_credits - v_paid;
  IF p_amount_paisa <= 0 OR p_amount_paisa > v_unpaid THEN
    RAISE EXCEPTION 'Reimbursement payout (%) exceeds unpaid personal expense credit (%).', p_amount_paisa, v_unpaid;
  END IF;

  v_code := public.generate_txn_code('RMB', v_month_id);

  INSERT INTO public.reimbursement_payouts (
    payout_code, idempotency_key, month_id, member_id, amount_paisa,
    payout_at, payment_method, reference_note, recorded_by
  )
  VALUES (
    v_code, p_idempotency_key, v_month_id, p_member_id, p_amount_paisa,
    COALESCE(p_payout_at, now()), p_payment_method, NULLIF(trim(p_reference_note), ''), v_actor.id
  )
  RETURNING * INTO v_payout;

  INSERT INTO public.fund_ledger_entries (month_id, entry_type, direction, amount_paisa, source_table, source_id, occurred_at, recorded_by, note)
  VALUES (v_month_id, 'reimbursement_payout', 'outflow', p_amount_paisa, 'reimbursement_payouts', v_payout.id, v_payout.payout_at, v_actor.id, COALESCE(v_payout.reference_note, v_code));

  INSERT INTO public.member_ledger_entries (month_id, member_id, entry_type, signed_amount_paisa, source_table, source_id, occurred_at, recorded_by, note)
  VALUES (v_month_id, p_member_id, 'reimbursement_payout', -p_amount_paisa, 'reimbursement_payouts', v_payout.id, v_payout.payout_at, v_actor.id, COALESCE(v_payout.reference_note, v_code));

  INSERT INTO public.audit_logs (table_name, record_id, action, actor_user_id, actor_member_id, after_data, reason)
  VALUES ('reimbursement_payouts', v_payout.id::TEXT, 'PAY_REIMBURSEMENT', auth.uid(), v_actor.id, to_jsonb(v_payout), 'Reimbursement paid from Central Fund');

  RETURN v_payout;
END;
$$;
