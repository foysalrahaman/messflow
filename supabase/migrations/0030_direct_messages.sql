-- ============================================================================
-- MESSFLOW Migration 0030: 1-on-1 Direct Messages + Group Chat Support
-- Backward-compatible: recipient_id IS NULL = Mess Group Chat,
-- recipient_id IS NOT NULL = Private 1-on-1 DM between sender & recipient.
-- ============================================================================

ALTER TABLE public.mess_chat_messages
  ADD COLUMN IF NOT EXISTS recipient_id UUID NULL REFERENCES public.members(id) ON DELETE CASCADE;

CREATE INDEX IF NOT EXISTS idx_mess_chat_messages_dm
  ON public.mess_chat_messages (sender_id, recipient_id, created_at DESC);

-- Restrict SELECT so private DMs are only visible to sender and recipient
DROP POLICY IF EXISTS chat_messages_select ON public.mess_chat_messages;
CREATE POLICY chat_messages_select ON public.mess_chat_messages
  FOR SELECT USING (
    public.is_mess_member() AND (
      recipient_id IS NULL
      OR sender_id = public.current_member_id()
      OR recipient_id = public.current_member_id()
    )
  );

-- Drop old 2-arg overload if present and replace with 3-arg (default NULL)
DROP FUNCTION IF EXISTS public.rpc_send_chat_message(TEXT, UUID);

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
  v_trimmed TEXT;
  v_row public.mess_chat_messages;
BEGIN
  v_member_id := public.current_member_id();
  IF v_member_id IS NULL OR NOT public.is_mess_member() THEN
    RAISE EXCEPTION 'Only active mess members can send messages.';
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
  public.rpc_send_chat_message(TEXT, UUID, UUID)
TO authenticated, service_role;
