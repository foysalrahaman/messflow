-- ============================================================================
-- MESSFLOW Migration 0007: Phase 07 Monthly Closing, Carryover & Settlements
-- ============================================================================

-- Per-member opening credit carried into each month
CREATE TABLE IF NOT EXISTS public.period_member_openings (
  month_id TEXT NOT NULL REFERENCES public.accounting_months(id) ON DELETE CASCADE,
  member_id UUID NOT NULL REFERENCES public.members(id) ON DELETE RESTRICT,
  opening_credit_paisa BIGINT NOT NULL DEFAULT 0,
  PRIMARY KEY (month_id, member_id)
);

ALTER TABLE public.period_member_openings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS read_period_member_openings ON public.period_member_openings;
CREATE POLICY read_period_member_openings ON public.period_member_openings
  FOR SELECT TO authenticated USING (public.is_mess_member());

ALTER TABLE public.settlement_transactions
  ADD COLUMN IF NOT EXISTS source_month_id TEXT NULL REFERENCES public.accounting_months(id) ON DELETE RESTRICT;

-- Close Month: Atomically freezes snapshot, locks month, and carries unsettled balances forward
CREATE OR REPLACE FUNCTION public.rpc_close_month(
  p_month_id TEXT,
  p_notes TEXT DEFAULT NULL
)
RETURNS public.monthly_closings
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor public.members;
  v_month public.accounting_months;
  v_pending_count INTEGER;
  v_next_date DATE;
  v_next_month_id TEXT;
  v_reg_units BIGINT;
  v_guest_units BIGINT;
  v_total_units BIGINT;
  v_food_exp BIGINT;
  v_hh_exp BIGINT;
  v_deposits BIGINT;
  v_other_inc BIGINT;
  v_fund_exp BIGINT;
  v_reimb_paid BIGINT;
  v_stl_in BIGINT;
  v_stl_out BIGINT;
  v_fund_closing BIGINT;
  v_closing public.monthly_closings;
  v_member RECORD;
  v_active_count INTEGER;
  v_hh_base BIGINT;
  v_hh_rem BIGINT;
  v_hh_idx INTEGER := 0;
  v_own_units BIGINT;
  v_gst_units BIGINT;
  v_own_food BIGINT;
  v_gst_food BIGINT;
  v_hh_share BIGINT;
  v_open_bal BIGINT;
  v_mem_dep BIGINT;
  v_mem_reimb_cr BIGINT;
  v_mem_reimb_pd BIGINT;
  v_mem_stl_in BIGINT;
  v_mem_stl_out BIGINT;
  v_mem_net BIGINT;
BEGIN
  SELECT * INTO v_actor FROM public.members WHERE auth_user_id = auth.uid();
  IF NOT FOUND OR v_actor.role <> 'admin' THEN
    RAISE EXCEPTION 'Only administrators can close an accounting month.';
  END IF;

  SELECT * INTO v_month FROM public.accounting_months WHERE id = p_month_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Accounting month % does not exist.', p_month_id;
  END IF;
  IF v_month.status = 'closed' THEN
    SELECT * INTO v_closing FROM public.monthly_closings WHERE month_id = p_month_id;
    RETURN v_closing;
  END IF;

  SELECT COUNT(*) INTO v_pending_count
  FROM public.expenses
  WHERE month_id = p_month_id AND approval_status = 'pending' AND is_reversed = false;
  IF v_pending_count > 0 THEN
    RAISE EXCEPTION 'Resolve % pending expense(s) before closing month %.', v_pending_count, p_month_id;
  END IF;

  SELECT COALESCE(SUM(units_milli), 0) INTO v_reg_units
  FROM public.meal_entries WHERE month_id = p_month_id AND is_active = true;

  SELECT COALESCE(SUM(units_milli), 0) INTO v_guest_units
  FROM public.guest_meal_entries WHERE month_id = p_month_id AND is_voided = false;

  v_total_units := v_reg_units + v_guest_units;

  SELECT COALESCE(SUM(amount_paisa), 0) INTO v_food_exp
  FROM public.expenses WHERE month_id = p_month_id AND is_reversed = false AND approval_status = 'approved' AND is_food_eligible = true;

  SELECT COALESCE(SUM(amount_paisa), 0) INTO v_hh_exp
  FROM public.expenses WHERE month_id = p_month_id AND is_reversed = false AND approval_status = 'approved' AND is_food_eligible = false;

  SELECT COALESCE(SUM(amount_paisa), 0) INTO v_fund_exp
  FROM public.expenses WHERE month_id = p_month_id AND is_reversed = false AND approval_status = 'approved' AND payment_source = 'central_fund';

  SELECT COALESCE(SUM(amount_paisa), 0) INTO v_deposits
  FROM public.deposits WHERE month_id = p_month_id AND is_reversed = false;

  SELECT COALESCE(SUM(amount_paisa), 0) INTO v_other_inc
  FROM public.fund_other_incomes WHERE month_id = p_month_id AND is_reversed = false;

  SELECT COALESCE(SUM(amount_paisa), 0) INTO v_reimb_paid
  FROM public.reimbursement_payouts WHERE month_id = p_month_id AND is_reversed = false;

  SELECT COALESCE(SUM(CASE WHEN direction = 'member_to_fund' THEN amount_paisa ELSE 0 END), 0),
         COALESCE(SUM(CASE WHEN direction = 'fund_to_member' THEN amount_paisa ELSE 0 END), 0)
  INTO v_stl_in, v_stl_out
  FROM public.settlement_transactions WHERE month_id = p_month_id AND is_reversed = false;

  v_fund_closing := v_month.fund_opening_balance_paisa + v_deposits + v_other_inc + v_stl_in - v_fund_exp - v_reimb_paid - v_stl_out;

  INSERT INTO public.monthly_closings (
    month_id, total_regular_units_milli, total_guest_units_milli, total_meal_units_milli,
    eligible_food_expense_paisa, household_expense_paisa, total_deposits_paisa,
    total_other_income_paisa, total_fund_expenses_paisa, total_reimbursements_paid_paisa,
    fund_opening_paisa, fund_closing_paisa, notes, closed_by
  )
  VALUES (
    p_month_id, v_reg_units, v_guest_units, v_total_units,
    v_food_exp, v_hh_exp, v_deposits,
    v_other_inc, v_fund_exp, v_reimb_paid,
    v_month.fund_opening_balance_paisa, v_fund_closing, NULLIF(trim(p_notes), ''), v_actor.id
  )
  RETURNING * INTO v_closing;

  -- Prepare next open month for automatic carryover
  v_next_date := (v_month.start_date + INTERVAL '1 month')::DATE;
  v_next_month_id := public.ensure_accounting_month(
    EXTRACT(YEAR FROM v_next_date)::INTEGER,
    EXTRACT(MONTH FROM v_next_date)::INTEGER
  );

  UPDATE public.accounting_months
  SET fund_opening_balance_paisa = v_fund_closing
  WHERE id = v_next_month_id AND status = 'open';

  SELECT COUNT(*) INTO v_active_count FROM public.members WHERE is_active = true;
  v_hh_base := CASE WHEN v_active_count > 0 THEN v_hh_exp / v_active_count ELSE 0 END;
  v_hh_rem := CASE WHEN v_active_count > 0 THEN v_hh_exp % v_active_count ELSE 0 END;

  -- Snapshots & Carryover per member (proportional food rounding reconciled deterministically)
  FOR v_member IN SELECT * FROM public.members ORDER BY id ASC LOOP
    SELECT COALESCE(opening_credit_paisa, v_member.initial_opening_balance_paisa) INTO v_open_bal
    FROM public.period_member_openings WHERE month_id = p_month_id AND member_id = v_member.id;
    IF NOT FOUND THEN
      v_open_bal := v_member.initial_opening_balance_paisa;
    END IF;

    SELECT COALESCE(SUM(units_milli), 0) INTO v_own_units
    FROM public.meal_entries WHERE month_id = p_month_id AND member_id = v_member.id AND is_active = true;

    SELECT COALESCE(SUM(units_milli), 0) INTO v_gst_units
    FROM public.guest_meal_entries WHERE month_id = p_month_id AND host_member_id = v_member.id AND is_voided = false;

    v_own_food := CASE WHEN v_total_units > 0 THEN (v_food_exp * v_own_units) / v_total_units ELSE 0 END;
    v_gst_food := CASE WHEN v_total_units > 0 THEN (v_food_exp * v_gst_units) / v_total_units ELSE 0 END;

    IF v_member.is_active AND v_active_count > 0 THEN
      v_hh_idx := v_hh_idx + 1;
      v_hh_share := v_hh_base + CASE WHEN v_hh_idx <= v_hh_rem THEN 1 ELSE 0 END;
    ELSE
      v_hh_share := 0;
    END IF;

    SELECT COALESCE(SUM(amount_paisa), 0) INTO v_mem_dep
    FROM public.deposits WHERE month_id = p_month_id AND member_id = v_member.id AND is_reversed = false;

    SELECT COALESCE(SUM(amount_paisa), 0) INTO v_mem_reimb_cr
    FROM public.expenses WHERE month_id = p_month_id AND payment_source = 'personal_member' AND paid_by_member_id = v_member.id AND approval_status = 'approved' AND is_reversed = false;

    SELECT COALESCE(SUM(amount_paisa), 0) INTO v_mem_reimb_pd
    FROM public.reimbursement_payouts WHERE month_id = p_month_id AND member_id = v_member.id AND is_reversed = false;

    SELECT COALESCE(SUM(CASE WHEN direction = 'member_to_fund' THEN amount_paisa ELSE 0 END), 0),
           COALESCE(SUM(CASE WHEN direction = 'fund_to_member' THEN amount_paisa ELSE 0 END), 0)
    INTO v_mem_stl_in, v_mem_stl_out
    FROM public.settlement_transactions WHERE month_id = p_month_id AND member_id = v_member.id AND is_reversed = false;

    v_mem_net := v_open_bal + v_mem_dep + v_mem_reimb_cr + v_mem_stl_in - (v_own_food + v_gst_food + v_hh_share) - v_mem_reimb_pd - v_mem_stl_out;

    INSERT INTO public.monthly_member_snapshots (
      month_id, member_id, opening_credit_paisa, deposits_paisa, approved_reimb_credit_paisa,
      reimbursements_paid_paisa, regular_units_milli, guest_units_milli,
      own_food_liability_paisa, guest_food_liability_paisa, household_liability_paisa,
      total_liability_paisa, closing_net_balance_paisa
    )
    VALUES (
      p_month_id, v_member.id, v_open_bal, v_mem_dep, v_mem_reimb_cr,
      v_mem_reimb_pd, v_own_units, v_gst_units,
      v_own_food, v_gst_food, v_hh_share,
      v_own_food + v_gst_food + v_hh_share, v_mem_net
    );

    INSERT INTO public.period_member_openings (month_id, member_id, opening_credit_paisa)
    VALUES (v_next_month_id, v_member.id, v_mem_net)
    ON CONFLICT (month_id, member_id) DO UPDATE SET opening_credit_paisa = EXCLUDED.opening_credit_paisa;
  END LOOP;

  UPDATE public.accounting_months
  SET status = 'closed', closed_at = now(), closed_by = v_actor.id
  WHERE id = p_month_id;

  INSERT INTO public.audit_logs (table_name, record_id, action, actor_user_id, actor_member_id, after_data, reason)
  VALUES ('monthly_closings', p_month_id, 'CLOSE_MONTH', auth.uid(), v_actor.id, to_jsonb(v_closing), COALESCE(p_notes, 'Month closed and balances carried forward'));

  RETURN v_closing;
END;
$$;

-- Record Settlement Payment via Central Fund Intermediary
CREATE OR REPLACE FUNCTION public.rpc_record_settlement(
  p_idempotency_key UUID,
  p_month_id TEXT,
  p_source_month_id TEXT,
  p_member_id UUID,
  p_direction TEXT,
  p_amount_paisa BIGINT,
  p_payment_method TEXT,
  p_reference_note TEXT DEFAULT NULL
)
RETURNS public.settlement_transactions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor public.members;
  v_existing public.settlement_transactions;
  v_month public.accounting_months;
  v_code TEXT;
  v_row public.settlement_transactions;
BEGIN
  SELECT * INTO v_actor FROM public.members WHERE auth_user_id = auth.uid();
  IF NOT FOUND OR v_actor.role NOT IN ('admin', 'manager') THEN
    RAISE EXCEPTION 'Only administrators or managers can record settlement transfers.';
  END IF;

  SELECT * INTO v_existing FROM public.settlement_transactions WHERE idempotency_key = p_idempotency_key;
  IF FOUND THEN
    RETURN v_existing;
  END IF;

  SELECT * INTO v_month FROM public.accounting_months WHERE id = p_month_id FOR UPDATE;
  IF NOT FOUND OR v_month.status = 'closed' THEN
    RAISE EXCEPTION 'Target posting month % must be open to record settlement cash flow.', p_month_id;
  END IF;

  IF p_amount_paisa <= 0 THEN
    RAISE EXCEPTION 'Settlement amount must be positive.';
  END IF;
  IF p_direction NOT IN ('member_to_fund', 'fund_to_member') THEN
    RAISE EXCEPTION 'Invalid settlement direction.';
  END IF;

  v_code := public.generate_txn_code('STL', p_month_id);

  INSERT INTO public.settlement_transactions (
    settlement_code, idempotency_key, month_id, source_month_id, member_id,
    direction, amount_paisa, payment_method, reference_note, recorded_by
  )
  VALUES (
    v_code, p_idempotency_key, p_month_id, COALESCE(p_source_month_id, p_month_id), p_member_id,
    p_direction, p_amount_paisa, p_payment_method, NULLIF(trim(p_reference_note), ''), v_actor.id
  )
  RETURNING * INTO v_row;

  INSERT INTO public.fund_ledger_entries (month_id, entry_type, direction, amount_paisa, source_table, source_id, occurred_at, recorded_by, note)
  VALUES (
    p_month_id,
    CASE WHEN p_direction = 'member_to_fund' THEN 'settlement_inflow' ELSE 'settlement_outflow' END,
    CASE WHEN p_direction = 'member_to_fund' THEN 'inflow' ELSE 'outflow' END,
    p_amount_paisa, 'settlement_transactions', v_row.id, v_row.settled_at, v_actor.id, COALESCE(v_row.reference_note, v_code)
  );

  INSERT INTO public.member_ledger_entries (month_id, member_id, entry_type, signed_amount_paisa, source_table, source_id, occurred_at, recorded_by, note)
  VALUES (
    p_month_id,
    p_member_id,
    CASE WHEN p_direction = 'member_to_fund' THEN 'settlement_inflow' ELSE 'settlement_outflow' END,
    CASE WHEN p_direction = 'member_to_fund' THEN p_amount_paisa ELSE -p_amount_paisa END,
    'settlement_transactions', v_row.id, v_row.settled_at, v_actor.id, COALESCE(v_row.reference_note, v_code)
  );

  INSERT INTO public.audit_logs (table_name, record_id, action, actor_user_id, actor_member_id, after_data, reason)
  VALUES ('settlement_transactions', v_row.id::TEXT, 'RECORD_SETTLEMENT', auth.uid(), v_actor.id, to_jsonb(v_row), COALESCE(v_row.reference_note, 'Central Fund settlement'));

  RETURN v_row;
END;
$$;
