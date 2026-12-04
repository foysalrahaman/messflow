-- ============================================================================
-- MESSFLOW Migration 0015: Half/Full Meal Support & Extra Member Charges
-- ============================================================================

DROP FUNCTION IF EXISTS public.rpc_set_meal_entry(DATE, UUID, TEXT, BOOLEAN);

CREATE OR REPLACE FUNCTION public.rpc_set_meal_entry(
  p_meal_date DATE,
  p_member_id UUID,
  p_meal_slot TEXT,
  p_is_active BOOLEAN,
  p_units_milli INTEGER DEFAULT NULL
)
RETURNS public.meal_entries
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor public.members;
  v_settings public.mess_settings;
  v_month_id TEXT;
  v_units INTEGER;
  v_before public.meal_entries;
  v_after public.meal_entries;
BEGIN
  SELECT * INTO v_actor FROM public.members WHERE auth_user_id = auth.uid();
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Authenticated member profile not found.';
  END IF;
  IF v_actor.role = 'viewer' THEN
    RAISE EXCEPTION 'Viewers cannot modify meals.';
  END IF;

  SELECT * INTO v_settings FROM public.mess_settings WHERE id = 1;
  IF v_actor.role = 'member' AND (v_actor.id <> p_member_id OR NOT v_settings.member_self_meal_edit) THEN
    RAISE EXCEPTION 'You are only permitted to update your own meals.';
  END IF;

  v_month_id := public.resolve_open_month_for_date(p_meal_date);

  IF p_units_milli IS NOT NULL AND p_units_milli > 0 THEN
    v_units := p_units_milli;
  ELSE
    v_units := CASE p_meal_slot
      WHEN 'breakfast' THEN v_settings.breakfast_units_milli
      WHEN 'lunch' THEN v_settings.lunch_units_milli
      WHEN 'dinner' THEN v_settings.dinner_units_milli
      ELSE NULL
    END;
  END IF;
  IF v_units IS NULL THEN
    RAISE EXCEPTION 'Invalid meal slot: %', p_meal_slot;
  END IF;

  SELECT * INTO v_before
  FROM public.meal_entries
  WHERE member_id = p_member_id AND meal_date = p_meal_date AND meal_slot = p_meal_slot;

  INSERT INTO public.meal_entries (month_id, member_id, meal_date, meal_slot, units_milli, is_active, updated_by)
  VALUES (v_month_id, p_member_id, p_meal_date, p_meal_slot, v_units, p_is_active, v_actor.id)
  ON CONFLICT (member_id, meal_date, meal_slot)
  DO UPDATE SET
    is_active = EXCLUDED.is_active,
    units_milli = EXCLUDED.units_milli,
    updated_by = EXCLUDED.updated_by,
    updated_at = now()
  RETURNING * INTO v_after;

  INSERT INTO public.audit_logs (table_name, record_id, action, actor_user_id, actor_member_id, before_data, after_data, reason)
  VALUES (
    'meal_entries',
    v_after.id::TEXT,
    CASE WHEN p_is_active THEN 'MEAL_ACTIVATED' ELSE 'MEAL_DEACTIVATED' END,
    auth.uid(),
    v_actor.id,
    CASE WHEN v_before.id IS NOT NULL THEN to_jsonb(v_before) ELSE NULL END,
    to_jsonb(v_after),
    format('Set %s on %s to %s (%s milli)', p_meal_slot, p_meal_date, p_is_active, v_units)
  );

  RETURN v_after;
END;
$$;

GRANT EXECUTE ON FUNCTION public.rpc_set_meal_entry(DATE, UUID, TEXT, BOOLEAN, INTEGER) TO authenticated;

CREATE TABLE IF NOT EXISTS public.extra_member_charges (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  month_id TEXT NOT NULL,
  member_id UUID NOT NULL REFERENCES public.members(id) ON DELETE CASCADE,
  charge_date DATE NOT NULL DEFAULT CURRENT_DATE,
  title TEXT NOT NULL,
  amount_paisa BIGINT NOT NULL CHECK (amount_paisa > 0),
  created_by UUID REFERENCES public.members(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_extra_member_charges_month
  ON public.extra_member_charges (month_id, charge_date DESC);

ALTER TABLE public.extra_member_charges ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS read_extra_member_charges ON public.extra_member_charges;
CREATE POLICY read_extra_member_charges ON public.extra_member_charges
  FOR SELECT TO authenticated
  USING (public.is_mess_member());

DROP POLICY IF EXISTS manage_extra_member_charges ON public.extra_member_charges;
CREATE POLICY manage_extra_member_charges ON public.extra_member_charges
  FOR ALL TO authenticated
  USING (public.is_admin_or_manager())
  WITH CHECK (public.is_admin_or_manager());

GRANT SELECT, INSERT, UPDATE, DELETE ON public.extra_member_charges TO authenticated;
