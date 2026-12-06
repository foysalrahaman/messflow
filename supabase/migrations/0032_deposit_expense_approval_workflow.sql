-- ============================================================================
-- MESSFLOW Migration 0032: Deposit & Expense Approval Workflow + Notifications
-- ============================================================================

-- 1. Add approval tracking columns to deposits & rejection_reason to expenses
ALTER TABLE public.deposits
  ADD COLUMN IF NOT EXISTS approval_status TEXT NOT NULL DEFAULT 'approved'
    CHECK (approval_status IN ('approved', 'pending', 'rejected')),
  ADD COLUMN IF NOT EXISTS approved_by UUID NULL REFERENCES public.members(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS approved_at TIMESTAMPTZ NULL,
  ADD COLUMN IF NOT EXISTS rejection_reason TEXT NULL;

ALTER TABLE public.expenses
  ADD COLUMN IF NOT EXISTS rejection_reason TEXT NULL;

CREATE INDEX IF NOT EXISTS idx_deposits_month_approval
  ON public.deposits (month_id, approval_status, is_reversed);

-- 2. Expand in_app_notifications.type CHECK constraint
ALTER TABLE public.in_app_notifications
  DROP CONSTRAINT IF EXISTS in_app_notifications_type_check;

ALTER TABLE public.in_app_notifications
  ADD CONSTRAINT in_app_notifications_type_check
  CHECK (type IN (
    'bill_reminder',
    'daily_meal_summary',
    'announcement',
    'poll',
    'chat',
    'system',
    'deposit_approval',
    'expense_approval',
    'transaction_approved',
    'transaction_rejected'
  ));

-- 3. Currency formatting helper for automated messages/notifications
CREATE OR REPLACE FUNCTION public.format_bdt_short(p_paisa BIGINT)
RETURNS TEXT
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  v_taka NUMERIC := p_paisa / 100.0;
BEGIN
  IF p_paisa % 100 = 0 THEN
    RETURN '৳' || to_char(p_paisa / 100, 'FM999,999,999,990');
  ELSE
    RETURN '৳' || to_char(v_taka, 'FM999,999,999,990.00');
  END IF;
END;
$$;

-- 4. Update rpc_record_deposit: all non-viewer members can submit;
--    Admin -> approved immediately + Community Messenger + all-member notifications;
--    Regular member -> pending + Admin approval notification.
DROP FUNCTION IF EXISTS public.rpc_record_deposit(UUID, UUID, BIGINT, TIMESTAMPTZ, TEXT, TEXT, TEXT);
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
  v_target public.members;
  v_existing public.deposits;
  v_month_id TEXT;
  v_code TEXT;
  v_approval TEXT;
  v_deposit public.deposits;
  v_amt_text TEXT;
  v_msg_id UUID;
BEGIN
  SELECT * INTO v_actor FROM public.members WHERE auth_user_id = auth.uid();
  IF NOT FOUND OR v_actor.role = 'viewer' THEN
    RAISE EXCEPTION 'Authorized member access required to submit deposits.';
  END IF;

  SELECT * INTO v_existing FROM public.deposits WHERE idempotency_key = p_idempotency_key;
  IF FOUND THEN
    RETURN v_existing;
  END IF;

  IF p_amount_paisa <= 0 THEN
    RAISE EXCEPTION 'Deposit amount must be positive.';
  END IF;

  SELECT * INTO v_target FROM public.members WHERE id = p_member_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Member not found.';
  END IF;

  v_month_id := public.resolve_open_month_for_date(p_deposit_at::DATE);
  v_code := public.generate_txn_code('DEP', v_month_id);
  v_approval := CASE WHEN v_actor.role = 'admin' THEN 'approved' ELSE 'pending' END;
  v_amt_text := public.format_bdt_short(p_amount_paisa);

  INSERT INTO public.deposits (
    transaction_code, idempotency_key, month_id, member_id, amount_paisa,
    deposit_at, payment_method, reference_code, reference_note,
    approval_status, approved_by, approved_at, recorded_by
  )
  VALUES (
    v_code, p_idempotency_key, v_month_id, p_member_id, p_amount_paisa,
    COALESCE(p_deposit_at, now()), p_payment_method,
    NULLIF(trim(p_reference_code), ''), NULLIF(trim(p_reference_note), ''),
    v_approval,
    CASE WHEN v_approval = 'approved' THEN v_actor.id ELSE NULL END,
    CASE WHEN v_approval = 'approved' THEN now() ELSE NULL END,
    v_actor.id
  )
  RETURNING * INTO v_deposit;

  IF v_approval = 'approved' THEN
    INSERT INTO public.fund_ledger_entries (month_id, entry_type, direction, amount_paisa, source_table, source_id, occurred_at, recorded_by, note)
    VALUES (v_month_id, 'deposit', 'inflow', p_amount_paisa, 'deposits', v_deposit.id, v_deposit.deposit_at, v_actor.id, COALESCE(v_deposit.reference_note, v_code));

    INSERT INTO public.member_ledger_entries (month_id, member_id, entry_type, signed_amount_paisa, source_table, source_id, occurred_at, recorded_by, note)
    VALUES (v_month_id, p_member_id, 'deposit', p_amount_paisa, 'deposits', v_deposit.id, v_deposit.deposit_at, v_actor.id, COALESCE(v_deposit.reference_note, v_code));

    -- Community Messenger group announcement
    INSERT INTO public.mess_chat_messages (sender_id, recipient_id, body)
    VALUES (v_actor.id, NULL, v_target.display_name || ' has deposited ' || v_amt_text || '.')
    RETURNING id INTO v_msg_id;

    INSERT INTO public.mess_message_reads (message_id, member_id)
    VALUES (v_msg_id, v_actor.id)
    ON CONFLICT DO NOTHING;

    -- Notify all active members
    INSERT INTO public.in_app_notifications (member_id, type, title, body, link, dedup_key, metadata)
    SELECT
      m.id,
      'transaction_approved',
      'New Deposit Recorded',
      v_target.display_name || ' deposited ' || v_amt_text || COALESCE(' (' || v_deposit.reference_note || ')', '') || '.',
      '/deposits',
      'dep-approved:' || v_deposit.id::TEXT,
      jsonb_build_object('deposit_id', v_deposit.id, 'member_id', p_member_id, 'amount_paisa', p_amount_paisa, 'actor_member_id', v_actor.id)
    FROM public.members m
    WHERE m.is_active = true AND m.role <> 'viewer'
    ON CONFLICT (member_id, dedup_key) DO NOTHING;
  ELSE
    -- Notify Admins for approval
    INSERT INTO public.in_app_notifications (member_id, type, title, body, link, dedup_key, metadata)
    SELECT
      m.id,
      'deposit_approval',
      'Deposit Approval Needed',
      v_actor.display_name || ' submitted a deposit of ' || v_amt_text || ' for ' || v_target.display_name || '.',
      '/deposits',
      'dep-pending:' || v_deposit.id::TEXT,
      jsonb_build_object('deposit_id', v_deposit.id, 'member_id', p_member_id, 'amount_paisa', p_amount_paisa, 'actor_member_id', v_actor.id)
    FROM public.members m
    WHERE m.is_active = true AND m.role = 'admin'
    ON CONFLICT (member_id, dedup_key) DO NOTHING;
  END IF;

  INSERT INTO public.audit_logs (table_name, record_id, action, actor_user_id, actor_member_id, after_data, reason)
  VALUES ('deposits', v_deposit.id::TEXT, CASE WHEN v_approval = 'approved' THEN 'RECORD_DEPOSIT' ELSE 'SUBMIT_DEPOSIT_PENDING' END, auth.uid(), v_actor.id, to_jsonb(v_deposit), 'Member deposit ' || v_approval);

  RETURN v_deposit;
END;
$$;

-- 5. Create rpc_approve_deposit (Admin only)
CREATE OR REPLACE FUNCTION public.rpc_approve_deposit(
  p_deposit_id UUID,
  p_approve BOOLEAN,
  p_reason TEXT DEFAULT NULL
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
  v_target public.members;
  v_submitter_id UUID;
  v_amt_text TEXT;
  v_msg_id UUID;
  v_dm_id UUID;
  v_clean_reason TEXT;
BEGIN
  SELECT * INTO v_actor FROM public.members WHERE auth_user_id = auth.uid();
  IF NOT FOUND OR v_actor.role <> 'admin' THEN
    RAISE EXCEPTION 'Only administrators can approve or reject deposits.';
  END IF;

  SELECT * INTO v_before FROM public.deposits WHERE id = p_deposit_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Deposit not found.';
  END IF;
  IF v_before.approval_status <> 'pending' THEN
    RETURN v_before;
  END IF;

  PERFORM public.resolve_open_month_for_date(v_before.deposit_at::DATE);
  SELECT * INTO v_target FROM public.members WHERE id = v_before.member_id;
  v_clean_reason := NULLIF(trim(COALESCE(p_reason, '')), '');

  UPDATE public.deposits
  SET
    approval_status = CASE WHEN p_approve THEN 'approved' ELSE 'rejected' END,
    approved_by = v_actor.id,
    approved_at = now(),
    rejection_reason = CASE WHEN p_approve THEN NULL ELSE v_clean_reason END
  WHERE id = p_deposit_id
  RETURNING * INTO v_after;

  v_amt_text := public.format_bdt_short(v_after.amount_paisa);
  v_submitter_id := COALESCE(v_after.recorded_by, v_after.member_id);

  IF p_approve THEN
    INSERT INTO public.fund_ledger_entries (month_id, entry_type, direction, amount_paisa, source_table, source_id, occurred_at, recorded_by, note)
    VALUES (v_after.month_id, 'deposit', 'inflow', v_after.amount_paisa, 'deposits', v_after.id, v_after.deposit_at, v_actor.id, COALESCE(v_after.reference_note, v_after.transaction_code));

    INSERT INTO public.member_ledger_entries (month_id, member_id, entry_type, signed_amount_paisa, source_table, source_id, occurred_at, recorded_by, note)
    VALUES (v_after.month_id, v_after.member_id, 'deposit', v_after.amount_paisa, 'deposits', v_after.id, v_after.deposit_at, v_actor.id, COALESCE(v_after.reference_note, v_after.transaction_code));

    -- Community Messenger group announcement
    INSERT INTO public.mess_chat_messages (sender_id, recipient_id, body)
    VALUES (v_actor.id, NULL, COALESCE(v_target.display_name, 'Member') || ' has deposited ' || v_amt_text || '.')
    RETURNING id INTO v_msg_id;

    INSERT INTO public.mess_message_reads (message_id, member_id)
    VALUES (v_msg_id, v_actor.id)
    ON CONFLICT DO NOTHING;

    -- Notify all active members
    INSERT INTO public.in_app_notifications (member_id, type, title, body, link, dedup_key, metadata)
    SELECT
      m.id,
      'transaction_approved',
      'Deposit Approved',
      COALESCE(v_target.display_name, 'Member') || ' deposited ' || v_amt_text || COALESCE(' (' || v_after.reference_note || ')', '') || '.',
      '/deposits',
      'dep-approved:' || v_after.id::TEXT,
      jsonb_build_object('deposit_id', v_after.id, 'member_id', v_after.member_id, 'amount_paisa', v_after.amount_paisa, 'actor_member_id', v_actor.id)
    FROM public.members m
    WHERE m.is_active = true AND m.role <> 'viewer'
    ON CONFLICT (member_id, dedup_key) DO NOTHING;

    -- Automated DM from Admin to submitter
    IF v_submitter_id IS NOT NULL AND v_submitter_id <> v_actor.id THEN
      INSERT INTO public.mess_chat_messages (sender_id, recipient_id, body)
      VALUES (v_actor.id, v_submitter_id, 'Your deposit of ' || v_amt_text || ' has been approved by Admin.')
      RETURNING id INTO v_dm_id;

      INSERT INTO public.mess_message_reads (message_id, member_id)
      VALUES (v_dm_id, v_actor.id)
      ON CONFLICT DO NOTHING;
    END IF;
  ELSE
    -- Private notification to submitter
    IF v_submitter_id IS NOT NULL THEN
      INSERT INTO public.in_app_notifications (member_id, type, title, body, link, dedup_key, metadata)
      VALUES (
        v_submitter_id,
        'transaction_rejected',
        'Deposit Request Rejected',
        'Your deposit request of ' || v_amt_text || ' was rejected by Admin.' || COALESCE(' Reason: ' || v_clean_reason, ''),
        '/deposits',
        'dep-rejected:' || v_after.id::TEXT,
        jsonb_build_object('deposit_id', v_after.id, 'member_id', v_after.member_id, 'amount_paisa', v_after.amount_paisa, 'actor_member_id', v_actor.id)
      )
      ON CONFLICT (member_id, dedup_key) DO NOTHING;
    END IF;

    -- Automated DM from Admin to submitter
    IF v_submitter_id IS NOT NULL AND v_submitter_id <> v_actor.id THEN
      INSERT INTO public.mess_chat_messages (sender_id, recipient_id, body)
      VALUES (
        v_actor.id,
        v_submitter_id,
        'Your deposit request of ' || v_amt_text || ' has been rejected by Admin.' || COALESCE(' Reason: ' || v_clean_reason, '')
      )
      RETURNING id INTO v_dm_id;

      INSERT INTO public.mess_message_reads (message_id, member_id)
      VALUES (v_dm_id, v_actor.id)
      ON CONFLICT DO NOTHING;
    END IF;
  END IF;

  INSERT INTO public.audit_logs (table_name, record_id, action, actor_user_id, actor_member_id, before_data, after_data, reason)
  VALUES ('deposits', p_deposit_id::TEXT, CASE WHEN p_approve THEN 'APPROVE_DEPOSIT' ELSE 'REJECT_DEPOSIT' END, auth.uid(), v_actor.id, to_jsonb(v_before), to_jsonb(v_after), COALESCE(v_clean_reason, 'Deposit review'));

  RETURN v_after;
END;
$$;

-- 6. Update rpc_record_expense: Admin -> approved + Community Messenger + all-member notifications;
--    Non-admin -> pending + Admin approval notification.
DROP FUNCTION IF EXISTS public.rpc_record_expense(UUID, DATE, TEXT, TEXT, BIGINT, TEXT, TEXT, UUID, TEXT, TEXT);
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
  v_amt_text TEXT;
  v_msg_id UUID;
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
  v_approval := CASE WHEN v_actor.role = 'admin' THEN 'approved' ELSE 'pending' END;
  v_code := public.generate_txn_code('EXP', v_month_id);
  v_amt_text := public.format_bdt_short(p_amount_paisa);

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

    -- Community Messenger group announcement
    INSERT INTO public.mess_chat_messages (sender_id, recipient_id, body)
    VALUES (v_actor.id, NULL, v_amt_text || ' has been spent on ' || v_expense.description || '.')
    RETURNING id INTO v_msg_id;

    INSERT INTO public.mess_message_reads (message_id, member_id)
    VALUES (v_msg_id, v_actor.id)
    ON CONFLICT DO NOTHING;

    -- Notify all active members
    INSERT INTO public.in_app_notifications (member_id, type, title, body, link, dedup_key, metadata)
    SELECT
      m.id,
      'transaction_approved',
      'New Expense Recorded',
      v_actor.display_name || ' recorded ' || v_amt_text || ' for ' || v_expense.description || '.',
      '/expenses',
      'exp-approved:' || v_expense.id::TEXT,
      jsonb_build_object('expense_id', v_expense.id, 'amount_paisa', p_amount_paisa, 'actor_member_id', v_actor.id)
    FROM public.members m
    WHERE m.is_active = true AND m.role <> 'viewer'
    ON CONFLICT (member_id, dedup_key) DO NOTHING;
  ELSE
    -- Notify Admins for approval
    INSERT INTO public.in_app_notifications (member_id, type, title, body, link, dedup_key, metadata)
    SELECT
      m.id,
      'expense_approval',
      'Expense Approval Needed',
      v_actor.display_name || ' submitted an expense of ' || v_amt_text || ' for ' || v_expense.description || '.',
      '/expenses',
      'exp-pending:' || v_expense.id::TEXT,
      jsonb_build_object('expense_id', v_expense.id, 'amount_paisa', p_amount_paisa, 'actor_member_id', v_actor.id)
    FROM public.members m
    WHERE m.is_active = true AND m.role = 'admin'
    ON CONFLICT (member_id, dedup_key) DO NOTHING;
  END IF;

  INSERT INTO public.audit_logs (table_name, record_id, action, actor_user_id, actor_member_id, after_data, reason)
  VALUES ('expenses', v_expense.id::TEXT, CASE WHEN v_approval = 'approved' THEN 'RECORD_EXPENSE' ELSE 'SUBMIT_EXPENSE_PENDING' END, auth.uid(), v_actor.id, to_jsonb(v_expense), v_expense.description);

  RETURN v_expense;
END;
$$;

-- 7. Update rpc_approve_expense (Admin only + notifications + Community Messenger + Admin DM)
DROP FUNCTION IF EXISTS public.rpc_approve_expense(UUID, BOOLEAN);
DROP FUNCTION IF EXISTS public.rpc_approve_expense(UUID, BOOLEAN, TEXT);
CREATE OR REPLACE FUNCTION public.rpc_approve_expense(
  p_expense_id UUID,
  p_approve BOOLEAN,
  p_reason TEXT DEFAULT NULL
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
  v_submitter public.members;
  v_submitter_id UUID;
  v_amt_text TEXT;
  v_msg_id UUID;
  v_dm_id UUID;
  v_clean_reason TEXT;
BEGIN
  SELECT * INTO v_actor FROM public.members WHERE auth_user_id = auth.uid();
  IF NOT FOUND OR v_actor.role <> 'admin' THEN
    RAISE EXCEPTION 'Only administrators can approve or reject expenses.';
  END IF;

  SELECT * INTO v_before FROM public.expenses WHERE id = p_expense_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Expense not found.';
  END IF;
  IF v_before.approval_status <> 'pending' THEN
    RETURN v_before;
  END IF;

  PERFORM public.resolve_open_month_for_date(v_before.expense_date);
  v_clean_reason := NULLIF(trim(COALESCE(p_reason, '')), '');

  UPDATE public.expenses
  SET
    approval_status = CASE WHEN p_approve THEN 'approved' ELSE 'rejected' END,
    approved_by = v_actor.id,
    approved_at = now(),
    rejection_reason = CASE WHEN p_approve THEN NULL ELSE v_clean_reason END
  WHERE id = p_expense_id
  RETURNING * INTO v_after;

  v_amt_text := public.format_bdt_short(v_after.amount_paisa);
  v_submitter_id := COALESCE(v_after.recorded_by, v_after.paid_by_member_id);
  SELECT * INTO v_submitter FROM public.members WHERE id = v_submitter_id;

  IF p_approve THEN
    IF v_after.payment_source = 'central_fund' THEN
      INSERT INTO public.fund_ledger_entries (month_id, entry_type, direction, amount_paisa, source_table, source_id, occurred_at, recorded_by, note)
      VALUES (v_after.month_id, 'fund_expense', 'outflow', v_after.amount_paisa, 'expenses', v_after.id, v_after.expense_date::TIMESTAMPTZ, v_actor.id, v_after.description);
    ELSE
      INSERT INTO public.member_ledger_entries (month_id, member_id, entry_type, signed_amount_paisa, source_table, source_id, occurred_at, recorded_by, note)
      VALUES (v_after.month_id, v_after.paid_by_member_id, 'personal_expense_credit', v_after.amount_paisa, 'expenses', v_after.id, v_after.expense_date::TIMESTAMPTZ, v_actor.id, v_after.description);
    END IF;

    -- Community Messenger group announcement
    INSERT INTO public.mess_chat_messages (sender_id, recipient_id, body)
    VALUES (v_actor.id, NULL, v_amt_text || ' has been spent on ' || v_after.description || '.')
    RETURNING id INTO v_msg_id;

    INSERT INTO public.mess_message_reads (message_id, member_id)
    VALUES (v_msg_id, v_actor.id)
    ON CONFLICT DO NOTHING;

    -- Notify all active members
    INSERT INTO public.in_app_notifications (member_id, type, title, body, link, dedup_key, metadata)
    SELECT
      m.id,
      'transaction_approved',
      'Expense Approved',
      COALESCE(v_submitter.display_name, 'Member') || '''s expense of ' || v_amt_text || ' for ' || v_after.description || ' was approved.',
      '/expenses',
      'exp-approved:' || v_after.id::TEXT,
      jsonb_build_object('expense_id', v_after.id, 'amount_paisa', v_after.amount_paisa, 'actor_member_id', v_actor.id)
    FROM public.members m
    WHERE m.is_active = true AND m.role <> 'viewer'
    ON CONFLICT (member_id, dedup_key) DO NOTHING;

    -- Automated DM from Admin to submitter
    IF v_submitter_id IS NOT NULL AND v_submitter_id <> v_actor.id THEN
      INSERT INTO public.mess_chat_messages (sender_id, recipient_id, body)
      VALUES (v_actor.id, v_submitter_id, 'Your expense of ' || v_amt_text || ' has been approved by Admin.')
      RETURNING id INTO v_dm_id;

      INSERT INTO public.mess_message_reads (message_id, member_id)
      VALUES (v_dm_id, v_actor.id)
      ON CONFLICT DO NOTHING;
    END IF;
  ELSE
    -- Private notification to submitter
    IF v_submitter_id IS NOT NULL THEN
      INSERT INTO public.in_app_notifications (member_id, type, title, body, link, dedup_key, metadata)
      VALUES (
        v_submitter_id,
        'transaction_rejected',
        'Expense Request Rejected',
        'Your expense request of ' || v_amt_text || ' (' || v_after.description || ') was rejected by Admin.' || COALESCE(' Reason: ' || v_clean_reason, ''),
        '/expenses',
        'exp-rejected:' || v_after.id::TEXT,
        jsonb_build_object('expense_id', v_after.id, 'amount_paisa', v_after.amount_paisa, 'actor_member_id', v_actor.id)
      )
      ON CONFLICT (member_id, dedup_key) DO NOTHING;
    END IF;

    -- Automated DM from Admin to submitter
    IF v_submitter_id IS NOT NULL AND v_submitter_id <> v_actor.id THEN
      INSERT INTO public.mess_chat_messages (sender_id, recipient_id, body)
      VALUES (
        v_actor.id,
        v_submitter_id,
        'Your expense request of ' || v_amt_text || ' has been rejected by Admin.' || COALESCE(' Reason: ' || v_clean_reason, '')
      )
      RETURNING id INTO v_dm_id;

      INSERT INTO public.mess_message_reads (message_id, member_id)
      VALUES (v_dm_id, v_actor.id)
      ON CONFLICT DO NOTHING;
    END IF;
  END IF;

  INSERT INTO public.audit_logs (table_name, record_id, action, actor_user_id, actor_member_id, before_data, after_data, reason)
  VALUES ('expenses', p_expense_id::TEXT, CASE WHEN p_approve THEN 'APPROVE_EXPENSE' ELSE 'REJECT_EXPENSE' END, auth.uid(), v_actor.id, to_jsonb(v_before), to_jsonb(v_after), COALESCE(v_clean_reason, 'Expense review'));

  RETURN v_after;
END;
$$;

GRANT EXECUTE ON FUNCTION public.format_bdt_short(BIGINT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_record_deposit(UUID, UUID, BIGINT, TIMESTAMPTZ, TEXT, TEXT, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_approve_deposit(UUID, BOOLEAN, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_record_expense(UUID, DATE, TEXT, TEXT, BIGINT, TEXT, TEXT, UUID, TEXT, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_approve_expense(UUID, BOOLEAN, TEXT) TO authenticated, service_role;
