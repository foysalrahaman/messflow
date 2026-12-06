-- ============================================================================
-- Migration 0025: Restore reversed expenses & clean ledger rows on permanent delete
-- ============================================================================

-- Allow controlled ledger row purge ONLY inside SECURITY DEFINER purge/delete RPCs
CREATE OR REPLACE FUNCTION public.prevent_ledger_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'DELETE'
     AND TG_TABLE_NAME IN ('fund_ledger_entries', 'member_ledger_entries')
     AND current_setting('messflow.allow_ledger_purge', true) = 'on' THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'Table % is immutable. Record a reversal or adjustment entry instead.', TG_TABLE_NAME;
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_restore_expense(
  p_expense_id UUID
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
    RAISE EXCEPTION 'Only administrators or managers can restore expenses.';
  END IF;

  SELECT * INTO v_before FROM public.expenses WHERE id = p_expense_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Expense not found.';
  END IF;
  IF NOT v_before.is_reversed THEN
    RETURN v_before;
  END IF;

  PERFORM public.resolve_open_month_for_date(v_before.expense_date);

  UPDATE public.expenses
  SET is_reversed = false,
      reversed_at = NULL,
      reversed_by = NULL,
      reversal_reason = NULL
  WHERE id = p_expense_id
  RETURNING * INTO v_after;

  IF v_before.approval_status = 'approved' THEN
    IF v_before.payment_source = 'central_fund' THEN
      INSERT INTO public.fund_ledger_entries (
        month_id, entry_type, direction, amount_paisa, source_table, source_id, occurred_at, recorded_by, note
      )
      VALUES (
        v_before.month_id, 'fund_expense', 'outflow', v_before.amount_paisa, 'expenses', v_before.id, now(), v_actor.id, 'Restored expense ' || v_before.expense_code
      );
    ELSIF v_before.paid_by_member_id IS NOT NULL THEN
      INSERT INTO public.member_ledger_entries (
        month_id, member_id, entry_type, signed_amount_paisa, source_table, source_id, occurred_at, recorded_by, note
      )
      VALUES (
        v_before.month_id, v_before.paid_by_member_id, 'personal_expense_credit', v_before.amount_paisa, 'expenses', v_before.id, now(), v_actor.id, 'Restored expense ' || v_before.expense_code
      );
    END IF;
  END IF;

  INSERT INTO public.audit_logs (
    table_name, record_id, action, actor_user_id, actor_member_id, before_data, after_data, reason
  )
  VALUES (
    'expenses', p_expense_id::TEXT, 'RESTORE_EXPENSE', auth.uid(), v_actor.id, to_jsonb(v_before), to_jsonb(v_after), 'Restored reversed expense'
  );

  RETURN v_after;
END;
$$;

GRANT EXECUTE ON FUNCTION public.rpc_restore_expense(UUID) TO authenticated;

CREATE OR REPLACE FUNCTION public.rpc_delete_reversed_expense(
  p_expense_id UUID
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor public.members;
  v_expense public.expenses;
  v_month public.accounting_months;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Only an admin can permanently remove a reversed expense.';
  END IF;

  SELECT * INTO v_actor FROM public.members WHERE auth_user_id = auth.uid();
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Authenticated member profile not found.';
  END IF;

  SELECT * INTO v_expense FROM public.expenses WHERE id = p_expense_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Expense not found.';
  END IF;
  IF NOT v_expense.is_reversed THEN
    RAISE EXCEPTION 'Only already-reversed expenses can be permanently removed.';
  END IF;

  SELECT * INTO v_month FROM public.accounting_months WHERE id = v_expense.month_id;
  IF FOUND AND v_month.status = 'closed' THEN
    RAISE EXCEPTION 'Accounting month % is closed.', v_expense.month_id;
  END IF;

  INSERT INTO public.audit_logs (
    table_name, record_id, action, actor_user_id, actor_member_id, before_data, reason
  )
  VALUES (
    'expenses', v_expense.id::TEXT, 'REVERSED_EXPENSE_DELETED', auth.uid(), v_actor.id, to_jsonb(v_expense), 'Admin removed reversed expense entry'
  );

  PERFORM set_config('messflow.allow_ledger_purge', 'on', true);
  UPDATE public.expenses SET supersedes_expense_id = NULL WHERE supersedes_expense_id = p_expense_id;
  DELETE FROM public.fund_ledger_entries WHERE source_table = 'expenses' AND source_id = p_expense_id;
  DELETE FROM public.member_ledger_entries WHERE source_table = 'expenses' AND source_id = p_expense_id;
  DELETE FROM public.expenses WHERE id = p_expense_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_delete_reversed_deposit(
  p_deposit_id UUID
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor public.members;
  v_deposit public.deposits;
  v_month public.accounting_months;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Only an admin can permanently remove a reversed deposit.';
  END IF;

  SELECT * INTO v_actor FROM public.members WHERE auth_user_id = auth.uid();
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Authenticated member profile not found.';
  END IF;

  SELECT * INTO v_deposit FROM public.deposits WHERE id = p_deposit_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Deposit not found.';
  END IF;
  IF NOT v_deposit.is_reversed THEN
    RAISE EXCEPTION 'Only already-reversed deposits can be permanently removed.';
  END IF;

  SELECT * INTO v_month FROM public.accounting_months WHERE id = v_deposit.month_id;
  IF FOUND AND v_month.status = 'closed' THEN
    RAISE EXCEPTION 'Accounting month % is closed.', v_deposit.month_id;
  END IF;

  INSERT INTO public.audit_logs (
    table_name, record_id, action, actor_user_id, actor_member_id, before_data, reason
  )
  VALUES (
    'deposits', v_deposit.id::TEXT, 'REVERSED_DEPOSIT_DELETED', auth.uid(), v_actor.id, to_jsonb(v_deposit), 'Admin removed reversed deposit entry'
  );

  PERFORM set_config('messflow.allow_ledger_purge', 'on', true);
  UPDATE public.deposits SET supersedes_deposit_id = NULL WHERE supersedes_deposit_id = p_deposit_id;
  DELETE FROM public.fund_ledger_entries WHERE source_table = 'deposits' AND source_id = p_deposit_id;
  DELETE FROM public.member_ledger_entries WHERE source_table = 'deposits' AND source_id = p_deposit_id;
  DELETE FROM public.deposits WHERE id = p_deposit_id;
END;
$$;

-- One-time cleanup of orphan ledger rows from previously deleted expenses/deposits
DO $$
BEGIN
  PERFORM set_config('messflow.allow_ledger_purge', 'on', true);

  DELETE FROM public.fund_ledger_entries
  WHERE source_table = 'expenses'
    AND source_id NOT IN (SELECT id FROM public.expenses);

  DELETE FROM public.member_ledger_entries
  WHERE source_table = 'expenses'
    AND source_id NOT IN (SELECT id FROM public.expenses);

  DELETE FROM public.fund_ledger_entries
  WHERE source_table = 'deposits'
    AND source_id NOT IN (SELECT id FROM public.deposits);

  DELETE FROM public.member_ledger_entries
  WHERE source_table = 'deposits'
    AND source_id NOT IN (SELECT id FROM public.deposits);
END;
$$;
