-- ============================================================================
-- Migration 0026: Auto-purge reversed expenses & deposits after 7 days in Trash
-- ============================================================================

CREATE OR REPLACE FUNCTION public.rpc_purge_expired_trash()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_deleted_count INTEGER := 0;
  v_exp_ids UUID[];
  v_dep_ids UUID[];
BEGIN
  SELECT COALESCE(array_agg(id), '{}') INTO v_exp_ids
  FROM public.expenses e
  JOIN public.accounting_months m ON m.id = e.month_id
  WHERE e.is_reversed = TRUE
    AND e.reversed_at IS NOT NULL
    AND e.reversed_at < now() - interval '7 days'
    AND m.status = 'open';

  IF array_length(v_exp_ids, 1) IS NOT NULL THEN
    PERFORM set_config('messflow.allow_ledger_purge', 'on', true);
    UPDATE public.expenses
    SET supersedes_expense_id = NULL
    WHERE supersedes_expense_id = ANY(v_exp_ids);

    DELETE FROM public.fund_ledger_entries
    WHERE source_table = 'expenses' AND source_id = ANY(v_exp_ids);

    DELETE FROM public.member_ledger_entries
    WHERE source_table = 'expenses' AND source_id = ANY(v_exp_ids);

    DELETE FROM public.expenses WHERE id = ANY(v_exp_ids);
    v_deleted_count := v_deleted_count + array_length(v_exp_ids, 1);
  END IF;

  SELECT COALESCE(array_agg(id), '{}') INTO v_dep_ids
  FROM public.deposits d
  JOIN public.accounting_months m ON m.id = d.month_id
  WHERE d.is_reversed = TRUE
    AND d.reversed_at IS NOT NULL
    AND d.reversed_at < now() - interval '7 days'
    AND m.status = 'open';

  IF array_length(v_dep_ids, 1) IS NOT NULL THEN
    PERFORM set_config('messflow.allow_ledger_purge', 'on', true);
    UPDATE public.deposits
    SET supersedes_deposit_id = NULL
    WHERE supersedes_deposit_id = ANY(v_dep_ids);

    DELETE FROM public.fund_ledger_entries
    WHERE source_table = 'deposits' AND source_id = ANY(v_dep_ids);

    DELETE FROM public.member_ledger_entries
    WHERE source_table = 'deposits' AND source_id = ANY(v_dep_ids);

    DELETE FROM public.deposits WHERE id = ANY(v_dep_ids);
    v_deleted_count := v_deleted_count + array_length(v_dep_ids, 1);
  END IF;

  RETURN v_deleted_count;
END;
$$;

GRANT EXECUTE ON FUNCTION public.rpc_purge_expired_trash() TO authenticated;
