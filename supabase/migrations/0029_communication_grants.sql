-- ============================================================================
-- MESSFLOW Migration 0029: Explicit Table & RPC Grants for Communication Center
-- Ensures authenticated users can query RLS-protected tables and execute RPCs.
-- ============================================================================

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
  public.mess_chat_messages,
  public.mess_message_edits,
  public.mess_message_reads,
  public.mess_message_reactions,
  public.mess_announcements,
  public.mess_announcement_reads,
  public.mess_announcement_replies,
  public.mess_polls,
  public.mess_poll_options,
  public.mess_poll_votes,
  public.notification_preferences,
  public.in_app_notifications,
  public.notification_deliveries,
  public.push_subscriptions
TO authenticated, service_role;

GRANT EXECUTE ON FUNCTION
  public.rpc_send_chat_message(TEXT, UUID),
  public.rpc_edit_chat_message(UUID, TEXT),
  public.rpc_delete_chat_message(UUID),
  public.rpc_toggle_message_reaction(UUID, TEXT),
  public.rpc_mark_messages_read(UUID[]),
  public.rpc_create_poll(TEXT, TEXT, TEXT[], BOOLEAN, BOOLEAN, BOOLEAN, TIMESTAMPTZ),
  public.rpc_review_poll(UUID, BOOLEAN, TEXT),
  public.rpc_cast_poll_vote(UUID, UUID[]),
  public.rpc_close_poll(UUID),
  public.rpc_mark_notifications_read(UUID[]),
  public.rpc_update_communication_settings(INTEGER, BOOLEAN, INTEGER)
TO authenticated, service_role;
