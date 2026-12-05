-- ============================================================================
-- MESSFLOW Migration 0019: Fix guard_open_month_date() PL/pgSQL CASE record bug
-- Prevents `record "new" has no field "expense_date"` on meal_entries / guest_meal_entries
-- ============================================================================

CREATE OR REPLACE FUNCTION public.guard_open_month_date()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  v_month RECORD;
  v_date DATE;
  v_month_id TEXT;
BEGIN
  v_month_id := COALESCE(NEW.month_id, OLD.month_id);
  SELECT * INTO v_month FROM public.accounting_months WHERE id = v_month_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Accounting month % does not exist', v_month_id;
  END IF;

  IF v_month.status = 'closed' THEN
    RAISE EXCEPTION 'Accounting month % is closed; direct modifications are locked. Use an authorized adjustment entry.', v_month_id;
  END IF;

  IF TG_OP IN ('INSERT', 'UPDATE') THEN
    IF TG_TABLE_NAME IN ('meal_entries', 'guest_meal_entries') THEN
      v_date := (to_jsonb(NEW)->>'meal_date')::DATE;
    ELSIF TG_TABLE_NAME = 'expenses' THEN
      v_date := (to_jsonb(NEW)->>'expense_date')::DATE;
    ELSE
      v_date := v_month.start_date;
    END IF;

    IF v_date < v_month.start_date OR v_date > v_month.end_date THEN
      RAISE EXCEPTION 'Date % falls outside accounting month % (% to %)',
        v_date, v_month_id, v_month.start_date, v_month.end_date;
    END IF;
  END IF;

  RETURN COALESCE(NEW, OLD);
END;
$$;
