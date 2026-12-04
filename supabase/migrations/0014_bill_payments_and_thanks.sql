-- ============================================================================
-- MESSFLOW Migration 0014: Monthly Bill Collection & Member Thank-You Status
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.bill_payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  bill_id UUID NOT NULL REFERENCES public.recurring_bills(id) ON DELETE CASCADE,
  month_id TEXT NOT NULL,
  member_id UUID NOT NULL REFERENCES public.members(id) ON DELETE CASCADE,
  amount_paisa BIGINT NOT NULL DEFAULT 0,
  paid_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  marked_by UUID REFERENCES public.members(id),
  thanked_seen_at TIMESTAMPTZ,
  UNIQUE (bill_id, month_id, member_id)
);

CREATE INDEX IF NOT EXISTS idx_bill_payments_month
  ON public.bill_payments (month_id, bill_id);

ALTER TABLE public.bill_payments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS read_bill_payments ON public.bill_payments;
CREATE POLICY read_bill_payments ON public.bill_payments
  FOR SELECT TO authenticated
  USING (public.is_mess_member());

DROP POLICY IF EXISTS manage_bill_payments ON public.bill_payments;
CREATE POLICY manage_bill_payments ON public.bill_payments
  FOR ALL TO authenticated
  USING (public.is_admin_or_manager())
  WITH CHECK (public.is_admin_or_manager());

DROP POLICY IF EXISTS seen_own_bill_thank_you ON public.bill_payments;
CREATE POLICY seen_own_bill_thank_you ON public.bill_payments
  FOR UPDATE TO authenticated
  USING (member_id = public.current_member_id())
  WITH CHECK (member_id = public.current_member_id());

GRANT SELECT, INSERT, UPDATE, DELETE ON public.bill_payments TO authenticated;
