-- ============================================================================
-- MESSFLOW Migration 0016: Allow Admin Insert & Member Replies on mess_notices
-- ============================================================================

DROP POLICY IF EXISTS admin_insert_mess_notices ON public.mess_notices;
CREATE POLICY admin_insert_mess_notices ON public.mess_notices
  FOR INSERT TO authenticated
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS member_update_mess_notices ON public.mess_notices;
CREATE POLICY member_update_mess_notices ON public.mess_notices
  FOR UPDATE TO authenticated
  USING (public.is_mess_member())
  WITH CHECK (public.is_mess_member());
