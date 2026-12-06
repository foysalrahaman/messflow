-- ============================================================================
-- MESSFLOW Migration 0028: Automated Notifications, Preferences & Web Push
-- ============================================================================

ALTER TABLE public.mess_settings
  ADD COLUMN IF NOT EXISTS daily_meal_summary_enabled BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS daily_meal_summary_hour INTEGER NOT NULL DEFAULT 23
    CHECK (daily_meal_summary_hour >= 0 AND daily_meal_summary_hour <= 23);

CREATE TABLE IF NOT EXISTS public.notification_preferences (
  member_id UUID PRIMARY KEY REFERENCES public.members(id) ON DELETE CASCADE,
  in_app_enabled BOOLEAN NOT NULL DEFAULT true,
  push_enabled BOOLEAN NOT NULL DEFAULT false,
  bill_reminders_enabled BOOLEAN NOT NULL DEFAULT true,
  daily_meal_summary_enabled BOOLEAN NOT NULL DEFAULT true,
  chat_mentions_enabled BOOLEAN NOT NULL DEFAULT true,
  announcements_enabled BOOLEAN NOT NULL DEFAULT true,
  polls_enabled BOOLEAN NOT NULL DEFAULT true,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.in_app_notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  member_id UUID NOT NULL REFERENCES public.members(id) ON DELETE CASCADE,
  type TEXT NOT NULL CHECK (type IN ('bill_reminder', 'daily_meal_summary', 'announcement', 'poll', 'chat', 'system')),
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  link TEXT NULL,
  dedup_key TEXT NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  is_read BOOLEAN NOT NULL DEFAULT false,
  read_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (member_id, dedup_key)
);

CREATE INDEX IF NOT EXISTS idx_in_app_notifications_member_unread
  ON public.in_app_notifications (member_id, is_read, created_at DESC);

CREATE TABLE IF NOT EXISTS public.notification_deliveries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  notification_id UUID NULL REFERENCES public.in_app_notifications(id) ON DELETE SET NULL,
  member_id UUID NOT NULL REFERENCES public.members(id) ON DELETE CASCADE,
  channel TEXT NOT NULL CHECK (channel IN ('in_app', 'web_push')),
  status TEXT NOT NULL CHECK (status IN ('pending', 'sent', 'failed', 'skipped')),
  dedup_key TEXT NULL,
  attempt_count INTEGER NOT NULL DEFAULT 1,
  error_message TEXT NULL,
  sent_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_notification_deliveries_member
  ON public.notification_deliveries (member_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.push_subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  member_id UUID NOT NULL REFERENCES public.members(id) ON DELETE CASCADE,
  endpoint TEXT NOT NULL UNIQUE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  user_agent TEXT NULL,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_push_subscriptions_member_active
  ON public.push_subscriptions (member_id, is_active);

-- ----------------------------------------------------------------------------
-- Row Level Security
-- ----------------------------------------------------------------------------
ALTER TABLE public.notification_preferences ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.in_app_notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notification_deliveries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.push_subscriptions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS notif_prefs_select ON public.notification_preferences;
CREATE POLICY notif_prefs_select ON public.notification_preferences
  FOR SELECT USING (
    member_id = public.current_member_id() OR public.is_admin()
  );

DROP POLICY IF EXISTS notif_prefs_upsert ON public.notification_preferences;
CREATE POLICY notif_prefs_upsert ON public.notification_preferences
  FOR ALL USING (member_id = public.current_member_id())
  WITH CHECK (member_id = public.current_member_id());

DROP POLICY IF EXISTS in_app_notif_select ON public.in_app_notifications;
CREATE POLICY in_app_notif_select ON public.in_app_notifications
  FOR SELECT USING (member_id = public.current_member_id());

DROP POLICY IF EXISTS in_app_notif_update ON public.in_app_notifications;
CREATE POLICY in_app_notif_update ON public.in_app_notifications
  FOR UPDATE USING (member_id = public.current_member_id())
  WITH CHECK (member_id = public.current_member_id());

DROP POLICY IF EXISTS in_app_notif_insert ON public.in_app_notifications;
CREATE POLICY in_app_notif_insert ON public.in_app_notifications
  FOR INSERT WITH CHECK (public.is_admin_or_manager() OR member_id = public.current_member_id());

DROP POLICY IF EXISTS notif_deliveries_select ON public.notification_deliveries;
CREATE POLICY notif_deliveries_select ON public.notification_deliveries
  FOR SELECT USING (member_id = public.current_member_id() OR public.is_admin());

DROP POLICY IF EXISTS push_subs_own ON public.push_subscriptions;
CREATE POLICY push_subs_own ON public.push_subscriptions
  FOR ALL USING (member_id = public.current_member_id())
  WITH CHECK (member_id = public.current_member_id());

-- ----------------------------------------------------------------------------
-- RPCs
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rpc_mark_notifications_read(
  p_notification_ids UUID[] DEFAULT NULL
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
  IF v_member_id IS NULL THEN
    RETURN;
  END IF;

  IF p_notification_ids IS NULL THEN
    UPDATE public.in_app_notifications
    SET is_read = true, read_at = COALESCE(read_at, now())
    WHERE member_id = v_member_id AND is_read = false;
  ELSE
    UPDATE public.in_app_notifications
    SET is_read = true, read_at = COALESCE(read_at, now())
    WHERE member_id = v_member_id AND id = ANY(p_notification_ids);
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_update_communication_settings(
  p_message_edit_window_minutes INTEGER,
  p_daily_meal_summary_enabled BOOLEAN,
  p_daily_meal_summary_hour INTEGER
)
RETURNS public.mess_settings
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row public.mess_settings;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Only administrators can update communication settings.';
  END IF;

  UPDATE public.mess_settings
  SET message_edit_window_minutes = GREATEST(0, LEAST(1440, COALESCE(p_message_edit_window_minutes, 5))),
      daily_meal_summary_enabled = COALESCE(p_daily_meal_summary_enabled, true),
      daily_meal_summary_hour = GREATEST(0, LEAST(23, COALESCE(p_daily_meal_summary_hour, 23))),
      updated_at = now()
  RETURNING * INTO v_row;

  RETURN v_row;
END;
$$;

DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.in_app_notifications;
EXCEPTION WHEN OTHERS THEN
  NULL;
END $$;
