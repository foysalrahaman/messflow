-- ============================================================================
-- MESSFLOW Migration 0017: Allow Members to Add Their Own Extra Item Charges
-- ============================================================================

DROP POLICY IF EXISTS member_insert_own_extra_charge ON public.extra_member_charges;
CREATE POLICY member_insert_own_extra_charge ON public.extra_member_charges
  FOR INSERT TO authenticated
  WITH CHECK (
    public.is_admin_or_manager()
    OR (public.is_mess_member() AND member_id = public.current_member_id())
  );
