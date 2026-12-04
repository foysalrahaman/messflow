-- ============================================================================
-- MESSFLOW Migration 0010: Monthly Meal Rate Target
-- ============================================================================

ALTER TABLE public.mess_settings
  ADD COLUMN IF NOT EXISTS target_meal_rate_paisa BIGINT NULL
  CHECK (target_meal_rate_paisa IS NULL OR target_meal_rate_paisa > 0);

DROP FUNCTION IF EXISTS public.rpc_update_mess_settings(TEXT, INTEGER, INTEGER, INTEGER, TEXT, BOOLEAN, TEXT);
CREATE OR REPLACE FUNCTION public.rpc_update_mess_settings(
  p_mess_name TEXT,
  p_breakfast_units_milli INTEGER,
  p_lunch_units_milli INTEGER,
  p_dinner_units_milli INTEGER,
  p_default_household_rule TEXT,
  p_member_self_meal_edit BOOLEAN,
  p_google_sheet_id TEXT DEFAULT NULL,
  p_target_meal_rate_paisa BIGINT DEFAULT NULL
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

  IF p_target_meal_rate_paisa IS NOT NULL AND p_target_meal_rate_paisa <= 0 THEN
    RAISE EXCEPTION 'Target meal rate must be greater than zero.';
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
    google_sheet_id = NULLIF(trim(p_google_sheet_id), ''),
    target_meal_rate_paisa = p_target_meal_rate_paisa
  WHERE id = 1
  RETURNING * INTO v_after;

  INSERT INTO public.audit_logs (table_name, record_id, action, actor_user_id, actor_member_id, before_data, after_data, reason)
  VALUES ('mess_settings', '1', 'UPDATE_SETTINGS', auth.uid(), v_actor.id, to_jsonb(v_before), to_jsonb(v_after), 'Mess settings updated');

  RETURN v_after;
END;
$$;
