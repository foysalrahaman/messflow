-- ============================================================================
-- Migration 0023: Restore an accidentally reversed deposit
-- ============================================================================

CREATE OR REPLACE FUNCTION public.rpc_restore_deposit(
  p_deposit_id UUID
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
    RAISE EXCEPTION 'Only administrators or managers can restore deposits.';
  END IF;

  SELECT * INTO v_before FROM public.deposits WHERE id = p_deposit_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Deposit not found.';
  END IF;
  IF NOT v_before.is_reversed THEN
    RETURN v_before;
  END IF;

  PERFORM public.resolve_open_month_for_date(v_before.deposit_at::DATE);

  UPDATE public.deposits
  SET is_reversed = false,
      reversed_at = NULL,
      reversed_by = NULL,
      reversal_reason = NULL
  WHERE id = p_deposit_id
  RETURNING * INTO v_after;

  INSERT INTO public.fund_ledger_entries (month_id, entry_type, direction, amount_paisa, source_table, source_id, occurred_at, recorded_by, note)
  VALUES (v_before.month_id, 'deposit', 'inflow', v_before.amount_paisa, 'deposits', v_before.id, now(), v_actor.id, 'Restored reversed deposit ' || v_before.transaction_code);

  INSERT INTO public.member_ledger_entries (month_id, member_id, entry_type, signed_amount_paisa, source_table, source_id, occurred_at, recorded_by, note)
  VALUES (v_before.month_id, v_before.member_id, 'deposit', v_before.amount_paisa, 'deposits', v_before.id, now(), v_actor.id, 'Restored reversed deposit ' || v_before.transaction_code);

  INSERT INTO public.audit_logs (table_name, record_id, action, actor_user_id, actor_member_id, before_data, after_data, reason)
  VALUES ('deposits', p_deposit_id::TEXT, 'RESTORE_DEPOSIT', auth.uid(), v_actor.id, to_jsonb(v_before), to_jsonb(v_after), 'Restored reversed deposit');

  RETURN v_after;
END;
$$;
