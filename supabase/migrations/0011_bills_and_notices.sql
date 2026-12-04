-- ============================================================================
-- MESSFLOW Migration 0011: Recurring Utility Bills & Admin Notices/Feedback
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.recurring_bills (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL,
  amount_paisa BIGINT NOT NULL CHECK (amount_paisa > 0),
  due_day INTEGER NOT NULL CHECK (due_day BETWEEN 1 AND 31),
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.mess_notices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  target_member_id UUID NULL REFERENCES public.members(id) ON DELETE SET NULL,
  created_by UUID NOT NULL REFERENCES public.members(id) ON DELETE RESTRICT,
  read_by_member_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  replies JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.recurring_bills ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mess_notices ENABLE ROW LEVEL SECURITY;

CREATE POLICY read_recurring_bills ON public.recurring_bills
  FOR SELECT TO authenticated USING (public.is_mess_member());

CREATE POLICY admin_manage_recurring_bills ON public.recurring_bills
  FOR ALL TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

CREATE POLICY read_mess_notices ON public.mess_notices
  FOR SELECT TO authenticated USING (public.is_mess_member());
