-- ============================================================================
-- MESSFLOW Migration 0027: Communication Center (Chat, Announcements, Polls)
-- Backward-compatible additive migration; preserves mess_notices intact.
-- ============================================================================

ALTER TABLE public.mess_settings
  ADD COLUMN IF NOT EXISTS message_edit_window_minutes INTEGER NOT NULL DEFAULT 5
    CHECK (message_edit_window_minutes >= 0 AND message_edit_window_minutes <= 1440);

-- ----------------------------------------------------------------------------
-- 1. Group Messenger Chat
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.mess_chat_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sender_id UUID NOT NULL REFERENCES public.members(id) ON DELETE CASCADE,
  body TEXT NOT NULL,
  reply_to_id UUID NULL REFERENCES public.mess_chat_messages(id) ON DELETE SET NULL,
  is_edited BOOLEAN NOT NULL DEFAULT false,
  edited_at TIMESTAMPTZ NULL,
  is_deleted BOOLEAN NOT NULL DEFAULT false,
  deleted_at TIMESTAMPTZ NULL,
  deleted_by UUID NULL REFERENCES public.members(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_mess_chat_messages_created_at
  ON public.mess_chat_messages (created_at DESC);

CREATE TABLE IF NOT EXISTS public.mess_message_edits (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  message_id UUID NOT NULL REFERENCES public.mess_chat_messages(id) ON DELETE CASCADE,
  previous_body TEXT NOT NULL,
  new_body TEXT NOT NULL,
  edited_by UUID NOT NULL REFERENCES public.members(id) ON DELETE CASCADE,
  edited_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_mess_message_edits_message_id
  ON public.mess_message_edits (message_id, edited_at DESC);

CREATE TABLE IF NOT EXISTS public.mess_message_reads (
  message_id UUID NOT NULL REFERENCES public.mess_chat_messages(id) ON DELETE CASCADE,
  member_id UUID NOT NULL REFERENCES public.members(id) ON DELETE CASCADE,
  read_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (message_id, member_id)
);

CREATE TABLE IF NOT EXISTS public.mess_message_reactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  message_id UUID NOT NULL REFERENCES public.mess_chat_messages(id) ON DELETE CASCADE,
  member_id UUID NOT NULL REFERENCES public.members(id) ON DELETE CASCADE,
  emoji TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (message_id, member_id, emoji)
);

CREATE INDEX IF NOT EXISTS idx_mess_message_reactions_message_id
  ON public.mess_message_reactions (message_id);

-- ----------------------------------------------------------------------------
-- 2. Announcements
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.mess_announcements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'general'
    CHECK (category IN ('general', 'billing', 'meals', 'rules', 'urgent')),
  is_pinned BOOLEAN NOT NULL DEFAULT false,
  created_by UUID NOT NULL REFERENCES public.members(id) ON DELETE CASCADE,
  edited_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_mess_announcements_pinned_created
  ON public.mess_announcements (is_pinned DESC, created_at DESC);

CREATE TABLE IF NOT EXISTS public.mess_announcement_reads (
  announcement_id UUID NOT NULL REFERENCES public.mess_announcements(id) ON DELETE CASCADE,
  member_id UUID NOT NULL REFERENCES public.members(id) ON DELETE CASCADE,
  read_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (announcement_id, member_id)
);

CREATE TABLE IF NOT EXISTS public.mess_announcement_replies (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  announcement_id UUID NOT NULL REFERENCES public.mess_announcements(id) ON DELETE CASCADE,
  member_id UUID NOT NULL REFERENCES public.members(id) ON DELETE CASCADE,
  message TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_mess_announcement_replies_ann_id
  ON public.mess_announcement_replies (announcement_id, created_at ASC);

-- ----------------------------------------------------------------------------
-- 3. Polls & Voting
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.mess_polls (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  question TEXT NOT NULL,
  description TEXT NULL,
  status TEXT NOT NULL DEFAULT 'pending_approval'
    CHECK (status IN ('pending_approval', 'active', 'closed', 'rejected')),
  allow_multiple BOOLEAN NOT NULL DEFAULT false,
  is_anonymous BOOLEAN NOT NULL DEFAULT false,
  allow_vote_change BOOLEAN NOT NULL DEFAULT true,
  closes_at TIMESTAMPTZ NULL,
  created_by UUID NOT NULL REFERENCES public.members(id) ON DELETE CASCADE,
  approved_by UUID NULL REFERENCES public.members(id) ON DELETE SET NULL,
  approved_at TIMESTAMPTZ NULL,
  rejection_reason TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_mess_polls_status_created
  ON public.mess_polls (status, created_at DESC);

CREATE TABLE IF NOT EXISTS public.mess_poll_options (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  poll_id UUID NOT NULL REFERENCES public.mess_polls(id) ON DELETE CASCADE,
  label TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_mess_poll_options_poll_id
  ON public.mess_poll_options (poll_id, sort_order ASC);

CREATE TABLE IF NOT EXISTS public.mess_poll_votes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  poll_id UUID NOT NULL REFERENCES public.mess_polls(id) ON DELETE CASCADE,
  option_id UUID NOT NULL REFERENCES public.mess_poll_options(id) ON DELETE CASCADE,
  member_id UUID NOT NULL REFERENCES public.members(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (poll_id, option_id, member_id)
);

CREATE INDEX IF NOT EXISTS idx_mess_poll_votes_poll_id
  ON public.mess_poll_votes (poll_id);

-- ----------------------------------------------------------------------------
-- 4. Row Level Security
-- ----------------------------------------------------------------------------
ALTER TABLE public.mess_chat_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mess_message_edits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mess_message_reads ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mess_message_reactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mess_announcements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mess_announcement_reads ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mess_announcement_replies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mess_polls ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mess_poll_options ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mess_poll_votes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS chat_messages_select ON public.mess_chat_messages;
CREATE POLICY chat_messages_select ON public.mess_chat_messages
  FOR SELECT USING (public.is_mess_member());

DROP POLICY IF EXISTS chat_messages_insert ON public.mess_chat_messages;
CREATE POLICY chat_messages_insert ON public.mess_chat_messages
  FOR INSERT WITH CHECK (public.is_mess_member() AND sender_id = public.current_member_id());

DROP POLICY IF EXISTS chat_edits_select ON public.mess_message_edits;
CREATE POLICY chat_edits_select ON public.mess_message_edits
  FOR SELECT USING (public.is_mess_member());

DROP POLICY IF EXISTS chat_reads_select ON public.mess_message_reads;
CREATE POLICY chat_reads_select ON public.mess_message_reads
  FOR SELECT USING (public.is_mess_member());

DROP POLICY IF EXISTS chat_reads_insert ON public.mess_message_reads;
CREATE POLICY chat_reads_insert ON public.mess_message_reads
  FOR INSERT WITH CHECK (public.is_mess_member() AND member_id = public.current_member_id());

DROP POLICY IF EXISTS chat_reactions_select ON public.mess_message_reactions;
CREATE POLICY chat_reactions_select ON public.mess_message_reactions
  FOR SELECT USING (public.is_mess_member());

DROP POLICY IF EXISTS chat_reactions_insert ON public.mess_message_reactions;
CREATE POLICY chat_reactions_insert ON public.mess_message_reactions
  FOR INSERT WITH CHECK (public.is_mess_member() AND member_id = public.current_member_id());

DROP POLICY IF EXISTS chat_reactions_delete ON public.mess_message_reactions;
CREATE POLICY chat_reactions_delete ON public.mess_message_reactions
  FOR DELETE USING (public.is_mess_member() AND member_id = public.current_member_id());

DROP POLICY IF EXISTS announcements_select ON public.mess_announcements;
CREATE POLICY announcements_select ON public.mess_announcements
  FOR SELECT USING (public.is_mess_member());

DROP POLICY IF EXISTS announcements_admin_write ON public.mess_announcements;
CREATE POLICY announcements_admin_write ON public.mess_announcements
  FOR ALL USING (public.is_admin_or_manager()) WITH CHECK (public.is_admin_or_manager());

DROP POLICY IF EXISTS announcement_reads_select ON public.mess_announcement_reads;
CREATE POLICY announcement_reads_select ON public.mess_announcement_reads
  FOR SELECT USING (public.is_mess_member());

DROP POLICY IF EXISTS announcement_reads_insert ON public.mess_announcement_reads;
CREATE POLICY announcement_reads_insert ON public.mess_announcement_reads
  FOR INSERT WITH CHECK (public.is_mess_member() AND member_id = public.current_member_id());

DROP POLICY IF EXISTS announcement_replies_select ON public.mess_announcement_replies;
CREATE POLICY announcement_replies_select ON public.mess_announcement_replies
  FOR SELECT USING (public.is_mess_member());

DROP POLICY IF EXISTS announcement_replies_insert ON public.mess_announcement_replies;
CREATE POLICY announcement_replies_insert ON public.mess_announcement_replies
  FOR INSERT WITH CHECK (public.is_mess_member() AND member_id = public.current_member_id());

DROP POLICY IF EXISTS polls_select ON public.mess_polls;
CREATE POLICY polls_select ON public.mess_polls
  FOR SELECT USING (
    public.is_mess_member() AND (
      status IN ('active', 'closed')
      OR created_by = public.current_member_id()
      OR public.is_admin_or_manager()
    )
  );

DROP POLICY IF EXISTS poll_options_select ON public.mess_poll_options;
CREATE POLICY poll_options_select ON public.mess_poll_options
  FOR SELECT USING (public.is_mess_member());

DROP POLICY IF EXISTS poll_votes_select ON public.mess_poll_votes;
CREATE POLICY poll_votes_select ON public.mess_poll_votes
  FOR SELECT USING (public.is_mess_member());

-- ----------------------------------------------------------------------------
-- 5. SECURITY DEFINER RPCs
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rpc_send_chat_message(
  p_body TEXT,
  p_reply_to_id UUID DEFAULT NULL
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

  INSERT INTO public.mess_chat_messages (sender_id, body, reply_to_id)
  VALUES (v_member_id, p_body, p_reply_to_id)
  RETURNING * INTO v_row;

  INSERT INTO public.mess_message_reads (message_id, member_id)
  VALUES (v_row.id, v_member_id)
  ON CONFLICT DO NOTHING;

  RETURN v_row;
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_edit_chat_message(
  p_message_id UUID,
  p_new_body TEXT
)
RETURNS public.mess_chat_messages
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_member_id UUID;
  v_msg public.mess_chat_messages;
  v_window_minutes INTEGER;
  v_updated public.mess_chat_messages;
BEGIN
  v_member_id := public.current_member_id();
  IF v_member_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required.';
  END IF;

  SELECT * INTO v_msg FROM public.mess_chat_messages WHERE id = p_message_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Message not found.';
  END IF;
  IF v_msg.is_deleted THEN
    RAISE EXCEPTION 'Deleted messages cannot be edited.';
  END IF;
  IF v_msg.sender_id <> v_member_id THEN
    RAISE EXCEPTION 'Only the sender can edit this message.';
  END IF;

  SELECT COALESCE(message_edit_window_minutes, 5) INTO v_window_minutes
  FROM public.mess_settings
  LIMIT 1;

  IF v_window_minutes = 0 OR now() > v_msg.created_at + make_interval(mins => v_window_minutes) THEN
    RAISE EXCEPTION 'Message edit window (% minutes) has expired.', v_window_minutes;
  END IF;

  IF length(btrim(COALESCE(p_new_body, ''))) = 0 THEN
    RAISE EXCEPTION 'Message body cannot be empty.';
  END IF;

  INSERT INTO public.mess_message_edits (message_id, previous_body, new_body, edited_by)
  VALUES (v_msg.id, v_msg.body, p_new_body, v_member_id);

  UPDATE public.mess_chat_messages
  SET body = p_new_body,
      is_edited = true,
      edited_at = now(),
      updated_at = now()
  WHERE id = p_message_id
  RETURNING * INTO v_updated;

  RETURN v_updated;
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_delete_chat_message(
  p_message_id UUID
)
RETURNS public.mess_chat_messages
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_member_id UUID;
  v_msg public.mess_chat_messages;
  v_updated public.mess_chat_messages;
BEGIN
  v_member_id := public.current_member_id();
  IF v_member_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required.';
  END IF;

  SELECT * INTO v_msg FROM public.mess_chat_messages WHERE id = p_message_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Message not found.';
  END IF;

  IF v_msg.sender_id <> v_member_id AND NOT public.is_admin_or_manager() THEN
    RAISE EXCEPTION 'You do not have permission to delete this message.';
  END IF;

  UPDATE public.mess_chat_messages
  SET is_deleted = true,
      deleted_at = now(),
      deleted_by = v_member_id,
      updated_at = now()
  WHERE id = p_message_id
  RETURNING * INTO v_updated;

  RETURN v_updated;
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_toggle_message_reaction(
  p_message_id UUID,
  p_emoji TEXT
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_member_id UUID;
  v_existing UUID;
BEGIN
  v_member_id := public.current_member_id();
  IF v_member_id IS NULL OR NOT public.is_mess_member() THEN
    RAISE EXCEPTION 'Only active mess members can react.';
  END IF;

  SELECT id INTO v_existing
  FROM public.mess_message_reactions
  WHERE message_id = p_message_id AND member_id = v_member_id AND emoji = p_emoji;

  IF FOUND THEN
    DELETE FROM public.mess_message_reactions WHERE id = v_existing;
    RETURN false;
  ELSE
    INSERT INTO public.mess_message_reactions (message_id, member_id, emoji)
    VALUES (p_message_id, v_member_id, p_emoji);
    RETURN true;
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_mark_messages_read(
  p_message_ids UUID[]
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_member_id UUID;
BEGIN
  v_member_id := public.current_member_id();
  IF v_member_id IS NULL OR NOT public.is_mess_member() THEN
    RETURN;
  END IF;

  INSERT INTO public.mess_message_reads (message_id, member_id)
  SELECT unnest(p_message_ids), v_member_id
  ON CONFLICT DO NOTHING;
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_create_poll(
  p_question TEXT,
  p_description TEXT,
  p_options TEXT[],
  p_allow_multiple BOOLEAN DEFAULT false,
  p_is_anonymous BOOLEAN DEFAULT false,
  p_allow_vote_change BOOLEAN DEFAULT true,
  p_closes_at TIMESTAMPTZ DEFAULT NULL
)
RETURNS public.mess_polls
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_member_id UUID;
  v_is_privileged BOOLEAN;
  v_poll public.mess_polls;
  v_opt TEXT;
  v_idx INTEGER := 0;
BEGIN
  v_member_id := public.current_member_id();
  IF v_member_id IS NULL OR NOT public.is_mess_member() THEN
    RAISE EXCEPTION 'Only active mess members can create polls.';
  END IF;

  IF length(btrim(COALESCE(p_question, ''))) = 0 THEN
    RAISE EXCEPTION 'Poll question is required.';
  END IF;

  IF array_length(p_options, 1) IS NULL OR array_length(p_options, 1) < 2 THEN
    RAISE EXCEPTION 'At least 2 poll options are required.';
  END IF;

  v_is_privileged := public.is_admin_or_manager();

  INSERT INTO public.mess_polls (
    question,
    description,
    status,
    allow_multiple,
    is_anonymous,
    allow_vote_change,
    closes_at,
    created_by,
    approved_by,
    approved_at
  )
  VALUES (
    btrim(p_question),
    NULLIF(btrim(COALESCE(p_description, '')), ''),
    CASE WHEN v_is_privileged THEN 'active' ELSE 'pending_approval' END,
    COALESCE(p_allow_multiple, false),
    COALESCE(p_is_anonymous, false),
    COALESCE(p_allow_vote_change, true),
    p_closes_at,
    v_member_id,
    CASE WHEN v_is_privileged THEN v_member_id ELSE NULL END,
    CASE WHEN v_is_privileged THEN now() ELSE NULL END
  )
  RETURNING * INTO v_poll;

  FOREACH v_opt IN ARRAY p_options LOOP
    IF length(btrim(COALESCE(v_opt, ''))) > 0 THEN
      INSERT INTO public.mess_poll_options (poll_id, label, sort_order)
      VALUES (v_poll.id, btrim(v_opt), v_idx);
      v_idx := v_idx + 1;
    END IF;
  END LOOP;

  RETURN v_poll;
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_review_poll(
  p_poll_id UUID,
  p_approve BOOLEAN,
  p_rejection_reason TEXT DEFAULT NULL
)
RETURNS public.mess_polls
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_member_id UUID;
  v_poll public.mess_polls;
BEGIN
  v_member_id := public.current_member_id();
  IF NOT public.is_admin_or_manager() THEN
    RAISE EXCEPTION 'Only admins or managers can review poll proposals.';
  END IF;

  UPDATE public.mess_polls
  SET status = CASE WHEN p_approve THEN 'active' ELSE 'rejected' END,
      approved_by = v_member_id,
      approved_at = now(),
      rejection_reason = CASE WHEN p_approve THEN NULL ELSE p_rejection_reason END,
      updated_at = now()
  WHERE id = p_poll_id
  RETURNING * INTO v_poll;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Poll not found.';
  END IF;

  RETURN v_poll;
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_cast_poll_vote(
  p_poll_id UUID,
  p_option_ids UUID[]
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_member_id UUID;
  v_poll public.mess_polls;
  v_existing_count INTEGER;
  v_opt_id UUID;
BEGIN
  v_member_id := public.current_member_id();
  IF v_member_id IS NULL OR NOT public.is_mess_member() THEN
    RAISE EXCEPTION 'Only active mess members can vote.';
  END IF;

  SELECT * INTO v_poll FROM public.mess_polls WHERE id = p_poll_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Poll not found.';
  END IF;

  IF v_poll.status <> 'active' THEN
    RAISE EXCEPTION 'This poll is not active.';
  END IF;

  IF v_poll.closes_at IS NOT NULL AND now() > v_poll.closes_at THEN
    UPDATE public.mess_polls SET status = 'closed', updated_at = now() WHERE id = p_poll_id;
    RAISE EXCEPTION 'This poll has closed.';
  END IF;

  IF array_length(p_option_ids, 1) IS NULL OR array_length(p_option_ids, 1) = 0 THEN
    RAISE EXCEPTION 'Select at least one option.';
  END IF;

  IF NOT v_poll.allow_multiple AND array_length(p_option_ids, 1) > 1 THEN
    RAISE EXCEPTION 'Multiple selections are not allowed for this poll.';
  END IF;

  SELECT COUNT(*) INTO v_existing_count
  FROM public.mess_poll_votes
  WHERE poll_id = p_poll_id AND member_id = v_member_id;

  IF v_existing_count > 0 AND NOT v_poll.allow_vote_change THEN
    RAISE EXCEPTION 'Vote changes are not allowed on this poll.';
  END IF;

  DELETE FROM public.mess_poll_votes
  WHERE poll_id = p_poll_id AND member_id = v_member_id;

  FOREACH v_opt_id IN ARRAY p_option_ids LOOP
    INSERT INTO public.mess_poll_votes (poll_id, option_id, member_id)
    VALUES (p_poll_id, v_opt_id, v_member_id)
    ON CONFLICT DO NOTHING;
  END LOOP;
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_close_poll(p_poll_id UUID)
RETURNS public.mess_polls
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_member_id UUID;
  v_poll public.mess_polls;
BEGIN
  v_member_id := public.current_member_id();
  SELECT * INTO v_poll FROM public.mess_polls WHERE id = p_poll_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Poll not found.';
  END IF;
  IF v_poll.created_by <> v_member_id AND NOT public.is_admin_or_manager() THEN
    RAISE EXCEPTION 'Only admin, manager, or poll creator can close this poll.';
  END IF;

  UPDATE public.mess_polls
  SET status = 'closed', updated_at = now()
  WHERE id = p_poll_id
  RETURNING * INTO v_poll;

  RETURN v_poll;
END;
$$;

-- Best-effort Realtime publication registration
DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.mess_chat_messages;
  ALTER PUBLICATION supabase_realtime ADD TABLE public.mess_message_reactions;
  ALTER PUBLICATION supabase_realtime ADD TABLE public.mess_message_reads;
  ALTER PUBLICATION supabase_realtime ADD TABLE public.mess_announcements;
  ALTER PUBLICATION supabase_realtime ADD TABLE public.mess_polls;
  ALTER PUBLICATION supabase_realtime ADD TABLE public.mess_poll_votes;
EXCEPTION WHEN OTHERS THEN
  NULL;
END $$;
