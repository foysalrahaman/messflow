-- ============================================================================
-- MESSFLOW Migration 0020: Allow Admin to Remove Already-Reversed Test Expenses
-- ============================================================================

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

  SELECT * INTO v_expense
  FROM public.expenses
  WHERE id = p_expense_id
  FOR UPDATE;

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
    'expenses',
    v_expense.id::TEXT,
    'REVERSED_EXPENSE_DELETED',
    auth.uid(),
    v_actor.id,
    to_jsonb(v_expense),
    'Admin removed reversed expense entry'
  );

  -- Clear self-referencing supersedes pointer on newer edited versions before deleting
  UPDATE public.expenses
  SET supersedes_expense_id = NULL
  WHERE supersedes_expense_id = p_expense_id;

  DELETE FROM public.expenses WHERE id = p_expense_id;
END;
$$;

GRANT EXECUTE ON FUNCTION public.rpc_delete_reversed_expense(UUID) TO authenticated;
