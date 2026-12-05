-- ============================================================================
-- Migration 0024: Permanently delete an already-reversed deposit (Admin only)
-- ============================================================================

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

  SELECT * INTO v_deposit
  FROM public.deposits
  WHERE id = p_deposit_id
  FOR UPDATE;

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
    'deposits',
    v_deposit.id::TEXT,
    'REVERSED_DEPOSIT_DELETED',
    auth.uid(),
    v_actor.id,
    to_jsonb(v_deposit),
    'Admin removed reversed deposit entry'
  );

  UPDATE public.deposits
  SET supersedes_deposit_id = NULL
  WHERE supersedes_deposit_id = p_deposit_id;

  DELETE FROM public.deposits WHERE id = p_deposit_id;
END;
$$;

GRANT EXECUTE ON FUNCTION public.rpc_delete_reversed_deposit(UUID) TO authenticated;
