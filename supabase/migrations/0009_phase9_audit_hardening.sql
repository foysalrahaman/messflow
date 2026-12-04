-- ============================================================================
-- MESSFLOW Migration 0009: Phase 09 QA & Security Audit Hardening
-- ============================================================================
-- Fixes discovered during independent Phase 09 audit:
--   1. rpc_close_month: Replace truncated integer division with exact Hamilton
--      (largest-remainder) allocation for food & proportional household expenses
--      so SUM(member liabilities) == eligible food + household cost down to 1 paisa.
--   2. rpc_reverse_expense: Prevent over-reimbursement when reversing a
--      personally-paid expense after a reimbursement payout has already occurred.
--   3. rpc_pay_reimbursement: Lock member row (FOR UPDATE) before checking
--      unpaid credit to eliminate concurrent double-payout TOCTOU races.
--   4. rpc_update_member: Prevent deactivating or demoting the last active admin.
--   5. rpc_update_mess_settings: Validate non-negative meal unit weights and
--      reject any URL/ID referencing the protected legacy spreadsheet.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.rpc_update_member(
  p_member_id UUID,
  p_display_name TEXT,
  p_full_name TEXT,
  p_email TEXT DEFAULT NULL,
  p_phone TEXT DEFAULT NULL,
  p_role TEXT DEFAULT 'member',
  p_is_active BOOLEAN DEFAULT true,
  p_left_on DATE DEFAULT NULL,
  p_notes TEXT DEFAULT NULL
)
RETURNS public.members
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor UUID;
  v_before public.members;
  v_after public.members;
  v_other_active_admins INT;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Only administrators can edit members.';
  END IF;

  v_actor := public.current_member_id();
  SELECT * INTO v_before FROM public.members WHERE id = p_member_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Member not found.';
  END IF;

  -- Prevent locking out the mess by demoting or deactivating the last active admin
  IF v_before.role = 'admin' AND v_before.is_active AND (p_role <> 'admin' OR NOT p_is_active) THEN
    SELECT COUNT(*) INTO v_other_active_admins
    FROM public.members
    WHERE role = 'admin' AND is_active = true AND id <> p_member_id;

    IF v_other_active_admins = 0 THEN
      RAISE EXCEPTION 'Cannot demote or deactivate the last active administrator.';
    END IF;
  END IF;

  UPDATE public.members
  SET
    display_name = trim(p_display_name),
    full_name = trim(p_full_name),
    email = NULLIF(trim(p_email), ''),
    phone = NULLIF(trim(p_phone), ''),
    role = p_role,
    is_active = p_is_active,
    left_on = CASE WHEN p_is_active THEN NULL ELSE COALESCE(p_left_on, left_on, CURRENT_DATE) END,
    notes = NULLIF(trim(p_notes), '')
  WHERE id = p_member_id
  RETURNING * INTO v_after;

  INSERT INTO public.audit_logs (table_name, record_id, action, actor_user_id, actor_member_id, before_data, after_data, reason)
  VALUES ('members', p_member_id::TEXT, 'UPDATE_MEMBER', auth.uid(), v_actor, to_jsonb(v_before), to_jsonb(v_after), 'Member updated');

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
  v_remaining_credits BIGINT;
  v_paid_reimb BIGINT;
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

  IF v_before.payment_source = 'personal_member'
     AND v_before.paid_by_member_id IS NOT NULL
     AND v_before.approval_status = 'approved' THEN
    -- Serialize concurrent reimbursement/reversal operations on the payer member
    PERFORM 1 FROM public.members WHERE id = v_before.paid_by_member_id FOR UPDATE;

    SELECT COALESCE(SUM(amount_paisa), 0) INTO v_remaining_credits
    FROM public.expenses
    WHERE month_id = v_before.month_id
      AND payment_source = 'personal_member'
      AND paid_by_member_id = v_before.paid_by_member_id
      AND approval_status = 'approved'
      AND is_reversed = false
      AND id <> v_before.id;

    SELECT COALESCE(SUM(amount_paisa), 0) INTO v_paid_reimb
    FROM public.reimbursement_payouts
    WHERE month_id = v_before.month_id
      AND member_id = v_before.paid_by_member_id
      AND is_reversed = false;

    IF v_remaining_credits < v_paid_reimb THEN
      RAISE EXCEPTION 'Cannot reverse personally-paid expense because % paisa has already been reimbursed (remaining personal credits would be % paisa). Reverse the reimbursement payout first.',
        v_paid_reimb, v_remaining_credits;
    END IF;
  END IF;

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
  v_member public.members;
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

  -- Lock target member row to prevent concurrent over-reimbursement races
  SELECT * INTO v_member FROM public.members WHERE id = p_member_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Member not found.';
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

CREATE OR REPLACE FUNCTION public.rpc_update_mess_settings(
  p_mess_name TEXT,
  p_breakfast_units_milli INTEGER,
  p_lunch_units_milli INTEGER,
  p_dinner_units_milli INTEGER,
  p_default_household_rule TEXT,
  p_member_self_meal_edit BOOLEAN,
  p_google_sheet_id TEXT DEFAULT NULL
)
RETURNS public.mess_settings
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor public.members;
  v_before public.mess_settings;
  v_after public.mess_settings;
BEGIN
  SELECT * INTO v_actor FROM public.members WHERE auth_user_id = auth.uid();
  IF NOT FOUND OR v_actor.role <> 'admin' THEN
    RAISE EXCEPTION 'Only administrators can update mess settings.';
  END IF;

  IF p_breakfast_units_milli < 0 OR p_lunch_units_milli < 0 OR p_dinner_units_milli < 0
     OR (p_breakfast_units_milli + p_lunch_units_milli + p_dinner_units_milli) <= 0 THEN
    RAISE EXCEPTION 'Meal unit weights must be non-negative and total at least 1 milli-unit.';
  END IF;

  IF p_google_sheet_id IS NOT NULL
     AND position('1wbkwesaXXScHy5wb9OyQPLgWKzAWwasZ_EVi1pTiea0' IN p_google_sheet_id) > 0 THEN
    RAISE EXCEPTION 'Refusing to target the original legacy spreadsheet. Provide a separate reporting Google Sheet ID.';
  END IF;

  SELECT * INTO v_before FROM public.mess_settings WHERE id = 1 FOR UPDATE;

  UPDATE public.mess_settings
  SET
    mess_name = COALESCE(NULLIF(trim(p_mess_name), ''), mess_name),
    breakfast_units_milli = p_breakfast_units_milli,
    lunch_units_milli = p_lunch_units_milli,
    dinner_units_milli = p_dinner_units_milli,
    default_household_rule = p_default_household_rule,
    member_self_meal_edit = p_member_self_meal_edit,
    google_sheet_id = NULLIF(trim(p_google_sheet_id), '')
  WHERE id = 1
  RETURNING * INTO v_after;

  INSERT INTO public.audit_logs (table_name, record_id, action, actor_user_id, actor_member_id, before_data, after_data, reason)
  VALUES ('mess_settings', '1', 'UPDATE_SETTINGS', auth.uid(), v_actor.id, to_jsonb(v_before), to_jsonb(v_after), 'Mess settings updated');

  RETURN v_after;
END;
$$;

-- Exact Hamilton (largest-remainder) month close & carry-forward RPC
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
  v_existing public.monthly_closings;
  v_pending_count INT;
  v_reg_units BIGINT;
  v_guest_units BIGINT;
  v_total_units BIGINT;
  v_food_exp BIGINT;
  v_hh_equal_exp BIGINT;
  v_hh_prop_exp BIGINT;
  v_hh_exp BIGINT;
  v_deposits BIGINT;
  v_other_inc BIGINT;
  v_fund_exp BIGINT;
  v_reimb_paid BIGINT;
  v_stl_in BIGINT;
  v_stl_out BIGINT;
  v_fund_closing BIGINT;
  v_next_date DATE;
  v_next_month_id TEXT;
  v_closing public.monthly_closings;
  v_member public.members;
  v_open_bal BIGINT;
  v_own_units BIGINT;
  v_gst_units BIGINT;
  v_own_food BIGINT;
  v_gst_food BIGINT;
  v_hh_share BIGINT;
  v_hh_prop_share BIGINT;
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

  SELECT * INTO v_existing FROM public.monthly_closings WHERE month_id = p_month_id;
  IF FOUND THEN
    RETURN v_existing;
  END IF;

  SELECT * INTO v_month FROM public.accounting_months WHERE id = p_month_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Accounting month % not found.', p_month_id;
  END IF;
  IF v_month.status = 'closed' THEN
    SELECT * INTO v_existing FROM public.monthly_closings WHERE month_id = p_month_id;
    RETURN v_existing;
  END IF;

  SELECT COUNT(*) INTO v_pending_count
  FROM public.expenses
  WHERE month_id = p_month_id AND approval_status = 'pending' AND is_reversed = false;
  IF v_pending_count > 0 THEN
    RAISE EXCEPTION 'Cannot close month % while % expense(s) remain pending approval.', p_month_id, v_pending_count;
  END IF;

  SELECT COALESCE(SUM(units_milli), 0) INTO v_reg_units
  FROM public.meal_entries WHERE month_id = p_month_id AND is_active = true;

  SELECT COALESCE(SUM(units_milli), 0) INTO v_guest_units
  FROM public.guest_meal_entries WHERE month_id = p_month_id AND is_voided = false;

  v_total_units := v_reg_units + v_guest_units;

  SELECT COALESCE(SUM(amount_paisa), 0) INTO v_food_exp
  FROM public.expenses
  WHERE month_id = p_month_id AND approval_status = 'approved' AND is_reversed = false AND is_food_eligible = true;

  IF v_food_exp > 0 AND v_total_units = 0 THEN
    RAISE EXCEPTION 'Cannot close month %: eligible food expenses (% paisa) exist while total meal units are zero.', p_month_id, v_food_exp;
  END IF;

  SELECT COALESCE(SUM(CASE WHEN allocation_rule = 'meal_proportional' THEN 0 ELSE amount_paisa END), 0),
         COALESCE(SUM(CASE WHEN allocation_rule = 'meal_proportional' THEN amount_paisa ELSE 0 END), 0)
  INTO v_hh_equal_exp, v_hh_prop_exp
  FROM public.expenses
  WHERE month_id = p_month_id AND approval_status = 'approved' AND is_reversed = false AND is_food_eligible = false;

  -- If meal_proportional household expense exists while meals = 0, fall back to equal_active
  IF v_hh_prop_exp > 0 AND v_total_units = 0 THEN
    v_hh_equal_exp := v_hh_equal_exp + v_hh_prop_exp;
    v_hh_prop_exp := 0;
  END IF;

  v_hh_exp := v_hh_equal_exp + v_hh_prop_exp;

  SELECT COALESCE(SUM(amount_paisa), 0) INTO v_deposits
  FROM public.deposits WHERE month_id = p_month_id AND is_reversed = false;

  SELECT COALESCE(SUM(amount_paisa), 0) INTO v_other_inc
  FROM public.fund_other_incomes WHERE month_id = p_month_id AND is_reversed = false;

  SELECT COALESCE(SUM(amount_paisa), 0) INTO v_fund_exp
  FROM public.expenses
  WHERE month_id = p_month_id AND approval_status = 'approved' AND is_reversed = false AND payment_source = 'central_fund';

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

  v_next_date := (v_month.start_date + INTERVAL '1 month')::DATE;
  v_next_month_id := public.ensure_accounting_month(
    EXTRACT(YEAR FROM v_next_date)::INTEGER,
    EXTRACT(MONTH FROM v_next_date)::INTEGER
  );

  UPDATE public.accounting_months
  SET fund_opening_balance_paisa = v_fund_closing
  WHERE id = v_next_month_id AND status = 'open';

  -- Build exact Hamilton (Largest Remainder) allocation tables for food and household costs
  CREATE TEMP TABLE tmp_food_alloc (
    member_id UUID NOT NULL,
    kind TEXT NOT NULL,
    allocated_paisa BIGINT NOT NULL,
    PRIMARY KEY (member_id, kind)
  ) ON COMMIT DROP;

  IF v_food_exp > 0 AND v_total_units > 0 THEN
    WITH raw_shares AS (
      SELECT
        m.id AS member_id,
        'own'::TEXT AS kind,
        COALESCE((SELECT SUM(me.units_milli) FROM public.meal_entries me WHERE me.month_id = p_month_id AND me.member_id = m.id AND me.is_active = true), 0) AS w
      FROM public.members m
      UNION ALL
      SELECT
        m.id AS member_id,
        'guest'::TEXT AS kind,
        COALESCE((SELECT SUM(ge.units_milli) FROM public.guest_meal_entries ge WHERE ge.month_id = p_month_id AND ge.host_member_id = m.id AND ge.is_voided = false), 0) AS w
      FROM public.members m
    ),
    positive_shares AS (
      SELECT member_id, kind, w FROM raw_shares WHERE w > 0
    ),
    floors AS (
      SELECT
        member_id,
        kind,
        ((v_food_exp * w) / v_total_units) AS base_paisa,
        ((v_food_exp * w) % v_total_units) AS rem_num
      FROM positive_shares
    ),
    rem_budget AS (
      SELECT v_food_exp - COALESCE(SUM(base_paisa), 0) AS left_paisa FROM floors
    ),
    ranked AS (
      SELECT
        f.member_id,
        f.kind,
        f.base_paisa,
        ROW_NUMBER() OVER (ORDER BY f.rem_num DESC, f.member_id::TEXT ASC, f.kind ASC) AS rn,
        rb.left_paisa
      FROM floors f CROSS JOIN rem_budget rb
    )
    INSERT INTO tmp_food_alloc (member_id, kind, allocated_paisa)
    SELECT member_id, kind, base_paisa + CASE WHEN rn <= left_paisa THEN 1 ELSE 0 END
    FROM ranked;
  END IF;

  CREATE TEMP TABLE tmp_hh_equal (
    member_id UUID PRIMARY KEY,
    allocated_paisa BIGINT NOT NULL
  ) ON COMMIT DROP;

  IF v_hh_equal_exp > 0 THEN
    WITH active_members AS (
      SELECT id FROM public.members WHERE is_active = true
    ),
    stats AS (
      SELECT COUNT(*) AS cnt FROM active_members
    ),
    ranked AS (
      SELECT
        am.id AS member_id,
        (v_hh_equal_exp / s.cnt) AS base_paisa,
        (v_hh_equal_exp % s.cnt) AS rem,
        ROW_NUMBER() OVER (ORDER BY am.id::TEXT ASC) AS rn
      FROM active_members am CROSS JOIN stats s
      WHERE s.cnt > 0
    )
    INSERT INTO tmp_hh_equal (member_id, allocated_paisa)
    SELECT member_id, base_paisa + CASE WHEN rn <= rem THEN 1 ELSE 0 END FROM ranked;
  END IF;

  CREATE TEMP TABLE tmp_hh_prop (
    member_id UUID PRIMARY KEY,
    allocated_paisa BIGINT NOT NULL
  ) ON COMMIT DROP;

  IF v_hh_prop_exp > 0 AND v_total_units > 0 THEN
    WITH member_units AS (
      SELECT
        m.id AS member_id,
        COALESCE((SELECT SUM(me.units_milli) FROM public.meal_entries me WHERE me.month_id = p_month_id AND me.member_id = m.id AND me.is_active = true), 0)
        + COALESCE((SELECT SUM(ge.units_milli) FROM public.guest_meal_entries ge WHERE ge.month_id = p_month_id AND ge.host_member_id = m.id AND ge.is_voided = false), 0) AS w
      FROM public.members m
    ),
    floors AS (
      SELECT
        member_id,
        ((v_hh_prop_exp * w) / v_total_units) AS base_paisa,
        ((v_hh_prop_exp * w) % v_total_units) AS rem_num
      FROM member_units WHERE w > 0
    ),
    rem_budget AS (
      SELECT v_hh_prop_exp - COALESCE(SUM(base_paisa), 0) AS left_paisa FROM floors
    ),
    ranked AS (
      SELECT
        f.member_id,
        f.base_paisa,
        ROW_NUMBER() OVER (ORDER BY f.rem_num DESC, f.member_id::TEXT ASC) AS rn,
        rb.left_paisa
      FROM floors f CROSS JOIN rem_budget rb
    )
    INSERT INTO tmp_hh_prop (member_id, allocated_paisa)
    SELECT member_id, base_paisa + CASE WHEN rn <= left_paisa THEN 1 ELSE 0 END FROM ranked;
  END IF;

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

    SELECT COALESCE(allocated_paisa, 0) INTO v_own_food
    FROM tmp_food_alloc WHERE member_id = v_member.id AND kind = 'own';
    IF NOT FOUND THEN v_own_food := 0; END IF;

    SELECT COALESCE(allocated_paisa, 0) INTO v_gst_food
    FROM tmp_food_alloc WHERE member_id = v_member.id AND kind = 'guest';
    IF NOT FOUND THEN v_gst_food := 0; END IF;

    SELECT COALESCE(allocated_paisa, 0) INTO v_hh_share
    FROM tmp_hh_equal WHERE member_id = v_member.id;
    IF NOT FOUND THEN v_hh_share := 0; END IF;

    SELECT COALESCE(allocated_paisa, 0) INTO v_hh_prop_share
    FROM tmp_hh_prop WHERE member_id = v_member.id;
    IF FOUND THEN v_hh_share := v_hh_share + v_hh_prop_share; END IF;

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
