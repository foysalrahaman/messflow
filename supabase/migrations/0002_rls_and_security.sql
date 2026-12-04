-- ============================================================================
-- MESSFLOW Migration 0002: RLS Policies, Auth Helpers & Member Management RPCs
-- ============================================================================

-- Helper: Look up the active/linked member record for auth.uid()
CREATE OR REPLACE FUNCTION public.current_member_id()
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT id FROM public.members WHERE auth_user_id = auth.uid() LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.current_member_role()
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT role FROM public.members WHERE auth_user_id = auth.uid() LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.is_mess_member()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.members WHERE auth_user_id = auth.uid()
  );
$$;

CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(public.current_member_role() = 'admin', false);
$$;

CREATE OR REPLACE FUNCTION public.is_admin_or_manager()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(public.current_member_role() IN ('admin', 'manager'), false);
$$;

-- Enable RLS across all tables
ALTER TABLE public.mess_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.accounting_months ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.meal_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.guest_meal_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.deposits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.expenses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.expense_custom_allocations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reimbursement_payouts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fund_other_incomes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fund_ledger_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.member_ledger_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.monthly_closings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.monthly_member_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.settlement_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sheets_sync_logs ENABLE ROW LEVEL SECURITY;

-- Read policies (authenticated linked mess members can view mess transparency data)
CREATE POLICY read_mess_settings ON public.mess_settings
  FOR SELECT TO authenticated USING (public.is_mess_member());

CREATE POLICY read_members ON public.members
  FOR SELECT TO authenticated USING (public.is_mess_member());

CREATE POLICY read_accounting_months ON public.accounting_months
  FOR SELECT TO authenticated USING (public.is_mess_member());

CREATE POLICY read_meal_entries ON public.meal_entries
  FOR SELECT TO authenticated USING (public.is_mess_member());

CREATE POLICY read_guest_meal_entries ON public.guest_meal_entries
  FOR SELECT TO authenticated USING (public.is_mess_member());

CREATE POLICY read_deposits ON public.deposits
  FOR SELECT TO authenticated USING (public.is_mess_member());

CREATE POLICY read_expenses ON public.expenses
  FOR SELECT TO authenticated USING (public.is_mess_member());

CREATE POLICY read_expense_custom_allocations ON public.expense_custom_allocations
  FOR SELECT TO authenticated USING (public.is_mess_member());

CREATE POLICY read_reimbursement_payouts ON public.reimbursement_payouts
  FOR SELECT TO authenticated USING (public.is_mess_member());

CREATE POLICY read_fund_other_incomes ON public.fund_other_incomes
  FOR SELECT TO authenticated USING (public.is_mess_member());

CREATE POLICY read_fund_ledger_entries ON public.fund_ledger_entries
  FOR SELECT TO authenticated USING (public.is_mess_member());

CREATE POLICY read_member_ledger_entries ON public.member_ledger_entries
  FOR SELECT TO authenticated USING (public.is_mess_member());

CREATE POLICY read_monthly_closings ON public.monthly_closings
  FOR SELECT TO authenticated USING (public.is_mess_member());

CREATE POLICY read_monthly_member_snapshots ON public.monthly_member_snapshots
  FOR SELECT TO authenticated USING (public.is_mess_member());

CREATE POLICY read_settlement_transactions ON public.settlement_transactions
  FOR SELECT TO authenticated USING (public.is_mess_member());

CREATE POLICY read_audit_logs ON public.audit_logs
  FOR SELECT TO authenticated USING (public.is_admin_or_manager());

CREATE POLICY read_sheets_sync_logs ON public.sheets_sync_logs
  FOR SELECT TO authenticated USING (public.is_admin_or_manager());

-- Settings updates strictly for admins
CREATE POLICY admin_update_settings ON public.mess_settings
  FOR UPDATE TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- Note: Financial, meal, and member mutations go through SECURITY DEFINER RPCs
-- below so business rules, idempotency, and audit logging are guaranteed atomically.

-- ----------------------------------------------------------------------------
-- Member Management RPCs
-- ----------------------------------------------------------------------------

-- Create a new member (Admin only)
CREATE OR REPLACE FUNCTION public.rpc_create_member(
  p_display_name TEXT,
  p_full_name TEXT,
  p_email TEXT DEFAULT NULL,
  p_phone TEXT DEFAULT NULL,
  p_role TEXT DEFAULT 'member',
  p_joined_on DATE DEFAULT CURRENT_DATE,
  p_initial_opening_balance_paisa BIGINT DEFAULT 0,
  p_notes TEXT DEFAULT NULL
)
RETURNS public.members
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor UUID;
  v_member public.members;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Only administrators can add new members.';
  END IF;

  v_actor := public.current_member_id();

  INSERT INTO public.members (
    display_name, full_name, email, phone, role,
    joined_on, initial_opening_balance_paisa, notes
  )
  VALUES (
    trim(p_display_name), trim(p_full_name), NULLIF(trim(p_email), ''), NULLIF(trim(p_phone), ''), p_role,
    COALESCE(p_joined_on, CURRENT_DATE), COALESCE(p_initial_opening_balance_paisa, 0), NULLIF(trim(p_notes), '')
  )
  RETURNING * INTO v_member;

  INSERT INTO public.audit_logs (table_name, record_id, action, actor_user_id, actor_member_id, after_data, reason)
  VALUES ('members', v_member.id::TEXT, 'CREATE_MEMBER', auth.uid(), v_actor, to_jsonb(v_member), 'Member created');

  RETURN v_member;
END;
$$;

-- Update member profile / role / active status (Admin only)
CREATE OR REPLACE FUNCTION public.rpc_update_member(
  p_member_id UUID,
  p_display_name TEXT,
  p_full_name TEXT,
  p_email TEXT DEFAULT NULL,
  p_phone TEXT DEFAULT NULL,
  p_role TEXT DEFAULT 'member',
  p_is_active BOOLEAN DEFAULT true,
  p_left_on DATE DEFAULT NULL,
  p_notes TEXT DEFAULT NULL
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
    notes = NULLIF(trim(p_notes), '')
  WHERE id = p_member_id
  RETURNING * INTO v_after;

  INSERT INTO public.audit_logs (table_name, record_id, action, actor_user_id, actor_member_id, before_data, after_data, reason)
  VALUES ('members', p_member_id::TEXT, 'UPDATE_MEMBER', auth.uid(), v_actor, to_jsonb(v_before), to_jsonb(v_after), 'Member updated');

  RETURN v_after;
END;
$$;

-- Safe Deletion Check & Execution: Never delete members with any historical records
CREATE OR REPLACE FUNCTION public.rpc_delete_member_if_unused(p_member_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor UUID;
  v_before public.members;
  v_meals INT;
  v_guests INT;
  v_deposits INT;
  v_expenses INT;
  v_ledger INT;
  v_snapshots INT;
  v_reimb INT;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Only administrators can delete unused member records.';
  END IF;

  v_actor := public.current_member_id();
  SELECT * INTO v_before FROM public.members WHERE id = p_member_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Member not found.';
  END IF;

  SELECT COUNT(*) INTO v_meals FROM public.meal_entries WHERE member_id = p_member_id;
  SELECT COUNT(*) INTO v_guests FROM public.guest_meal_entries WHERE host_member_id = p_member_id OR recorded_by = p_member_id;
  SELECT COUNT(*) INTO v_deposits FROM public.deposits WHERE member_id = p_member_id OR recorded_by = p_member_id;
  SELECT COUNT(*) INTO v_expenses FROM public.expenses WHERE paid_by_member_id = p_member_id OR recorded_by = p_member_id;
  SELECT COUNT(*) INTO v_ledger FROM public.member_ledger_entries WHERE member_id = p_member_id;
  SELECT COUNT(*) INTO v_snapshots FROM public.monthly_member_snapshots WHERE member_id = p_member_id;
  SELECT COUNT(*) INTO v_reimb FROM public.reimbursement_payouts WHERE member_id = p_member_id OR recorded_by = p_member_id;

  IF (v_meals + v_guests + v_deposits + v_expenses + v_ledger + v_snapshots + v_reimb) > 0 THEN
    RETURN jsonb_build_object(
      'deleted', false,
      'reason', format(
        'Cannot permanently delete %s because historical records exist (meals: %s, guests: %s, deposits: %s, expenses: %s, ledger: %s, snapshots: %s, reimbursements: %s). Deactivate the member instead.',
        v_before.display_name, v_meals, v_guests, v_deposits, v_expenses, v_ledger, v_snapshots, v_reimb
      ),
      'dependencies', jsonb_build_object(
        'meals', v_meals,
        'guests', v_guests,
        'deposits', v_deposits,
        'expenses', v_expenses,
        'ledger', v_ledger,
        'snapshots', v_snapshots,
        'reimbursements', v_reimb
      )
    );
  END IF;

  DELETE FROM public.members WHERE id = p_member_id;

  INSERT INTO public.audit_logs (table_name, record_id, action, actor_user_id, actor_member_id, before_data, reason)
  VALUES ('members', p_member_id::TEXT, 'DELETE_UNUSED_MEMBER', auth.uid(), v_actor, to_jsonb(v_before), 'Permanent delete of unused member');

  RETURN jsonb_build_object('deleted', true, 'member_id', p_member_id);
END;
$$;

-- Link an authenticated Supabase user to a pre-seeded member profile by matching email
CREATE OR REPLACE FUNCTION public.rpc_claim_member_profile()
RETURNS public.members
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID;
  v_email TEXT;
  v_member public.members;
BEGIN
  v_uid := auth.uid();
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.';
  END IF;

  SELECT * INTO v_member FROM public.members WHERE auth_user_id = v_uid;
  IF FOUND THEN
    RETURN v_member;
  END IF;

  SELECT email INTO v_email FROM auth.users WHERE id = v_uid;
  IF v_email IS NULL THEN
    RAISE EXCEPTION 'Authenticated user has no email.';
  END IF;

  UPDATE public.members
  SET auth_user_id = v_uid
  WHERE lower(email) = lower(v_email)
    AND auth_user_id IS NULL
  RETURNING * INTO v_member;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'No unlinked member profile matches email %. Ask an administrator to add or link your email.', v_email;
  END IF;

  RETURN v_member;
END;
$$;
