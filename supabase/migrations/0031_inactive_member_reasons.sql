-- ============================================================================
-- MESSFLOW Migration 0031: Inactive Member Reasons & Facility Access Rules
-- ============================================================================

ALTER TABLE public.members
  ADD COLUMN IF NOT EXISTS inactive_reason TEXT NULL
    CHECK (inactive_reason IN ('meals_only', 'accessories_only', 'all_facilities', 'other'));

-- Update rpc_update_member to persist inactive_reason cleanly
CREATE OR REPLACE FUNCTION public.rpc_update_member(
  p_member_id UUID,
  p_display_name TEXT,
  p_full_name TEXT,
  p_email TEXT DEFAULT NULL,
  p_phone TEXT DEFAULT NULL,
  p_role TEXT DEFAULT 'member',
  p_is_active BOOLEAN DEFAULT true,
  p_left_on DATE DEFAULT NULL,
  p_notes TEXT DEFAULT NULL,
  p_inactive_reason TEXT DEFAULT NULL
)
RETURNS public.members
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor UUID;
  v_before public.members;
  v_after public.members;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Only administrators can edit members.';
  END IF;

  v_actor := public.current_member_id();
  SELECT * INTO v_before FROM public.members WHERE id = p_member_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Member not found.';
  END IF;

  UPDATE public.members
  SET
    display_name = trim(p_display_name),
    full_name = trim(p_full_name),
    email = NULLIF(trim(p_email), ''),
    phone = NULLIF(trim(p_phone), ''),
    role = p_role,
    is_active = p_is_active,
    left_on = CASE WHEN p_is_active THEN NULL ELSE COALESCE(p_left_on, CURRENT_DATE) END,
    notes = NULLIF(trim(p_notes), ''),
    inactive_reason = CASE
      WHEN p_is_active THEN NULL
      ELSE COALESCE(NULLIF(trim(p_inactive_reason), ''), 'meals_only')
    END
  WHERE id = p_member_id
  RETURNING * INTO v_after;

  INSERT INTO public.audit_logs (table_name, record_id, action, actor_user_id, actor_member_id, before_data, after_data, reason)
  VALUES ('members', p_member_id::TEXT, 'UPDATE_MEMBER', auth.uid(), v_actor, to_jsonb(v_before), to_jsonb(v_after), 'Member updated');

  RETURN v_after;
END;
$$;

-- Helper: true only when the authenticated member is active
CREATE OR REPLACE FUNCTION public.is_active_mess_member()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.members WHERE auth_user_id = auth.uid() AND is_active = true
  );
$$;

-- Restrict Community Group Chat (recipient_id IS NULL) to active members,
-- while allowing ALL mess members (active + inactive) to exchange 1-on-1 DMs.
DROP POLICY IF EXISTS chat_messages_select ON public.mess_chat_messages;
CREATE POLICY chat_messages_select ON public.mess_chat_messages
  FOR SELECT USING (
    public.is_mess_member() AND (
      (recipient_id IS NULL AND public.is_active_mess_member())
      OR (recipient_id IS NOT NULL AND (sender_id = public.current_member_id() OR recipient_id = public.current_member_id()))
    )
  );

CREATE OR REPLACE FUNCTION public.rpc_send_chat_message(
  p_body TEXT,
  p_reply_to_id UUID DEFAULT NULL,
  p_recipient_id UUID DEFAULT NULL
)
RETURNS public.mess_chat_messages
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_member_id UUID;
  v_is_active BOOLEAN;
  v_trimmed TEXT;
  v_row public.mess_chat_messages;
BEGIN
  SELECT id, is_active INTO v_member_id, v_is_active
  FROM public.members
  WHERE auth_user_id = auth.uid()
  LIMIT 1;

  IF v_member_id IS NULL THEN
    RAISE EXCEPTION 'Only mess members can send messages.';
  END IF;

  IF p_recipient_id IS NULL AND NOT COALESCE(v_is_active, false) THEN
    RAISE EXCEPTION 'Inactive members cannot post in the Community Group Chat. Use 1-on-1 Direct Messages.';
  END IF;

  v_trimmed := btrim(COALESCE(p_body, ''));
  IF length(v_trimmed) = 0 THEN
    RAISE EXCEPTION 'Message body cannot be empty.';
  END IF;

  IF p_recipient_id IS NOT NULL AND p_recipient_id = v_member_id THEN
    RAISE EXCEPTION 'Cannot send a direct message to yourself.';
  END IF;

  INSERT INTO public.mess_chat_messages (sender_id, recipient_id, body, reply_to_id)
  VALUES (v_member_id, p_recipient_id, p_body, p_reply_to_id)
  RETURNING * INTO v_row;

  INSERT INTO public.mess_message_reads (message_id, member_id)
  VALUES (v_row.id, v_member_id)
  ON CONFLICT DO NOTHING;

  RETURN v_row;
END;
$$;

GRANT EXECUTE ON FUNCTION
  public.rpc_update_member(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, BOOLEAN, DATE, TEXT, TEXT),
  public.is_active_mess_member(),
  public.rpc_send_chat_message(TEXT, UUID, UUID)
TO authenticated, service_role;
