-- ============================================================================
-- MESSFLOW Migration 0005: Phase 05 Guest Meal Editing & Correction RPC
-- ============================================================================

CREATE OR REPLACE FUNCTION public.rpc_update_guest_meal(
  p_guest_meal_id UUID,
  p_host_member_id UUID,
  p_guest_name TEXT,
  p_meal_date DATE,
  p_meal_slot TEXT,
  p_units_milli INTEGER,
  p_notes TEXT DEFAULT NULL,
  p_reason TEXT DEFAULT 'Guest meal corrected'
)
RETURNS public.guest_meal_entries
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor public.members;
  v_before public.guest_meal_entries;
  v_after public.guest_meal_entries;
  v_new_month_id TEXT;
BEGIN
  SELECT * INTO v_actor FROM public.members WHERE auth_user_id = auth.uid();
  IF NOT FOUND OR v_actor.role = 'viewer' THEN
    RAISE EXCEPTION 'Authorized member access required.';
  END IF;

  SELECT * INTO v_before FROM public.guest_meal_entries WHERE id = p_guest_meal_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Guest meal entry not found.';
  END IF;
  IF v_before.is_voided THEN
    RAISE EXCEPTION 'Voided guest meal entries cannot be edited.';
  END IF;

  IF v_actor.role = 'member' AND (v_actor.id <> v_before.host_member_id OR v_actor.id <> p_host_member_id) THEN
    RAISE EXCEPTION 'Members can only correct their own hosted guest meals.';
  END IF;

  IF p_units_milli <= 0 THEN
    RAISE EXCEPTION 'Guest meal units must be positive.';
  END IF;
  IF length(trim(COALESCE(p_guest_name, ''))) = 0 THEN
    RAISE EXCEPTION 'Guest name is required.';
  END IF;
  IF length(trim(COALESCE(p_reason, ''))) = 0 THEN
    RAISE EXCEPTION 'Correction reason is required.';
  END IF;

  -- Ensure both original month and target month are open
  PERFORM public.resolve_open_month_for_date(v_before.meal_date);
  v_new_month_id := public.resolve_open_month_for_date(p_meal_date);

  UPDATE public.guest_meal_entries
  SET
    month_id = v_new_month_id,
    host_member_id = p_host_member_id,
    guest_name = trim(p_guest_name),
    meal_date = p_meal_date,
    meal_slot = p_meal_slot,
    units_milli = p_units_milli,
    notes = NULLIF(trim(p_notes), '')
  WHERE id = p_guest_meal_id
  RETURNING * INTO v_after;

  INSERT INTO public.audit_logs (
    table_name, record_id, action, actor_user_id, actor_member_id, before_data, after_data, reason
  )
  VALUES (
    'guest_meal_entries',
    p_guest_meal_id::TEXT,
    'UPDATE_GUEST_MEAL',
    auth.uid(),
    v_actor.id,
    to_jsonb(v_before),
    to_jsonb(v_after),
    trim(p_reason)
  );

  RETURN v_after;
END;
$$;
