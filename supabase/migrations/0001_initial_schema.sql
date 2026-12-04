-- ============================================================================
-- MESSFLOW Migration 0001: Core Schema, Constraints, Triggers & Helpers
-- Monetary values: BIGINT minor units (paisa, 1 BDT = 100 paisa)
-- Meal units: INTEGER milli-units (1.0 meal = 1000 milli-units)
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ----------------------------------------------------------------------------
-- 1. Singleton Mess Settings
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.mess_settings (
  id INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  mess_name TEXT NOT NULL DEFAULT 'MESSFLOW',
  currency_code TEXT NOT NULL DEFAULT 'BDT',
  breakfast_units_milli INTEGER NOT NULL DEFAULT 1000 CHECK (breakfast_units_milli > 0),
  lunch_units_milli INTEGER NOT NULL DEFAULT 1000 CHECK (lunch_units_milli > 0),
  dinner_units_milli INTEGER NOT NULL DEFAULT 1000 CHECK (dinner_units_milli > 0),
  default_household_rule TEXT NOT NULL DEFAULT 'equal_active'
    CHECK (default_household_rule IN ('equal_active', 'meal_proportional')),
  member_self_meal_edit BOOLEAN NOT NULL DEFAULT true,
  daily_meal_cutoff_time TIME NULL,
  google_sheet_id TEXT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ----------------------------------------------------------------------------
-- 2. Members
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  display_name TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL,
  email TEXT NULL,
  phone TEXT NULL,
  role TEXT NOT NULL DEFAULT 'member'
    CHECK (role IN ('admin', 'manager', 'member', 'viewer')),
  auth_user_id UUID NULL UNIQUE REFERENCES auth.users(id) ON DELETE SET NULL,
  is_active BOOLEAN NOT NULL DEFAULT true,
  joined_on DATE NOT NULL DEFAULT CURRENT_DATE,
  left_on DATE NULL,
  initial_opening_balance_paisa BIGINT NOT NULL DEFAULT 0,
  notes TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT members_left_after_join CHECK (left_on IS NULL OR left_on >= joined_on)
);

CREATE INDEX IF NOT EXISTS idx_members_active ON public.members (is_active);
CREATE INDEX IF NOT EXISTS idx_members_auth_user ON public.members (auth_user_id);

-- ----------------------------------------------------------------------------
-- 3. Accounting Months (Calendar-Accurate, Leap-Year Safe)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.accounting_months (
  id TEXT PRIMARY KEY CHECK (id ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  year INTEGER NOT NULL CHECK (year BETWEEN 2020 AND 2100),
  month INTEGER NOT NULL CHECK (month BETWEEN 1 AND 12),
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
  fund_opening_balance_paisa BIGINT NOT NULL DEFAULT 0,
  closed_at TIMESTAMPTZ NULL,
  closed_by UUID NULL REFERENCES public.members(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (year, month),
  CONSTRAINT accounting_months_valid_range CHECK (end_date >= start_date)
);

-- ----------------------------------------------------------------------------
-- 4. Regular Meal Ledger
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.meal_entries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  month_id TEXT NOT NULL REFERENCES public.accounting_months(id) ON DELETE RESTRICT,
  member_id UUID NOT NULL REFERENCES public.members(id) ON DELETE RESTRICT,
  meal_date DATE NOT NULL,
  meal_slot TEXT NOT NULL CHECK (meal_slot IN ('breakfast', 'lunch', 'dinner')),
  units_milli INTEGER NOT NULL DEFAULT 1000 CHECK (units_milli > 0),
  is_active BOOLEAN NOT NULL DEFAULT true,
  updated_by UUID NULL REFERENCES public.members(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (member_id, meal_date, meal_slot)
);

CREATE INDEX IF NOT EXISTS idx_meal_entries_month_date ON public.meal_entries (month_id, meal_date);
CREATE INDEX IF NOT EXISTS idx_meal_entries_member ON public.meal_entries (member_id, month_id);

-- ----------------------------------------------------------------------------
-- 5. Guest Meal Ledger (Temporary Guests — Never Auto-Promoted to Members)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.guest_meal_entries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  month_id TEXT NOT NULL REFERENCES public.accounting_months(id) ON DELETE RESTRICT,
  host_member_id UUID NOT NULL REFERENCES public.members(id) ON DELETE RESTRICT,
  guest_name TEXT NOT NULL CHECK (length(trim(guest_name)) > 0),
  meal_date DATE NOT NULL,
  meal_slot TEXT NOT NULL CHECK (meal_slot IN ('breakfast', 'lunch', 'dinner')),
  units_milli INTEGER NOT NULL DEFAULT 1000 CHECK (units_milli > 0),
  notes TEXT NULL,
  is_voided BOOLEAN NOT NULL DEFAULT false,
  voided_at TIMESTAMPTZ NULL,
  voided_by UUID NULL REFERENCES public.members(id) ON DELETE RESTRICT,
  void_reason TEXT NULL,
  recorded_by UUID NOT NULL REFERENCES public.members(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_guest_meals_month ON public.guest_meal_entries (month_id, meal_date);
CREATE INDEX IF NOT EXISTS idx_guest_meals_host ON public.guest_meal_entries (host_member_id, month_id);

-- ----------------------------------------------------------------------------
-- 6. Member Deposits
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.deposits (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  transaction_code TEXT NOT NULL UNIQUE,
  idempotency_key UUID NOT NULL UNIQUE,
  month_id TEXT NOT NULL REFERENCES public.accounting_months(id) ON DELETE RESTRICT,
  member_id UUID NOT NULL REFERENCES public.members(id) ON DELETE RESTRICT,
  amount_paisa BIGINT NOT NULL CHECK (amount_paisa > 0),
  deposit_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  payment_method TEXT NOT NULL CHECK (payment_method IN ('cash', 'bkash', 'nagad', 'bank', 'other')),
  reference_note TEXT NULL,
  recorded_by UUID NOT NULL REFERENCES public.members(id) ON DELETE RESTRICT,
  is_reversed BOOLEAN NOT NULL DEFAULT false,
  reversed_at TIMESTAMPTZ NULL,
  reversed_by UUID NULL REFERENCES public.members(id) ON DELETE RESTRICT,
  reversal_reason TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_deposits_month ON public.deposits (month_id, deposit_at DESC);
CREATE INDEX IF NOT EXISTS idx_deposits_member ON public.deposits (member_id, month_id);

-- ----------------------------------------------------------------------------
-- 7. Expenses & Custom Allocations
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.expenses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  expense_code TEXT NOT NULL UNIQUE,
  idempotency_key UUID NOT NULL UNIQUE,
  month_id TEXT NOT NULL REFERENCES public.accounting_months(id) ON DELETE RESTRICT,
  expense_date DATE NOT NULL,
  category TEXT NOT NULL CHECK (
    category IN (
      'food_market',
      'household_essentials',
      'utilities',
      'cleaning',
      'maintenance',
      'other'
    )
  ),
  is_food_eligible BOOLEAN NOT NULL,
  allocation_rule TEXT NOT NULL CHECK (
    allocation_rule IN ('meal_rate', 'equal_active', 'meal_proportional', 'custom')
  ),
  amount_paisa BIGINT NOT NULL CHECK (amount_paisa > 0),
  description TEXT NOT NULL CHECK (length(trim(description)) > 0),
  payment_source TEXT NOT NULL CHECK (payment_source IN ('central_fund', 'personal_member')),
  paid_by_member_id UUID NULL REFERENCES public.members(id) ON DELETE RESTRICT,
  approval_status TEXT NOT NULL DEFAULT 'approved'
    CHECK (approval_status IN ('approved', 'pending', 'rejected')),
  approved_by UUID NULL REFERENCES public.members(id) ON DELETE RESTRICT,
  approved_at TIMESTAMPTZ NULL,
  receipt_path TEXT NULL,
  recorded_by UUID NOT NULL REFERENCES public.members(id) ON DELETE RESTRICT,
  is_reversed BOOLEAN NOT NULL DEFAULT false,
  reversed_at TIMESTAMPTZ NULL,
  reversed_by UUID NULL REFERENCES public.members(id) ON DELETE RESTRICT,
  reversal_reason TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT expenses_payment_source_consistency CHECK (
    (payment_source = 'central_fund' AND paid_by_member_id IS NULL)
    OR (payment_source = 'personal_member' AND paid_by_member_id IS NOT NULL)
  ),
  CONSTRAINT expenses_food_rule_consistency CHECK (
    (is_food_eligible = true AND allocation_rule = 'meal_rate')
    OR (is_food_eligible = false AND allocation_rule <> 'meal_rate')
  )
);

CREATE INDEX IF NOT EXISTS idx_expenses_month_date ON public.expenses (month_id, expense_date DESC);
CREATE INDEX IF NOT EXISTS idx_expenses_paid_by ON public.expenses (paid_by_member_id, month_id);

CREATE TABLE IF NOT EXISTS public.expense_custom_allocations (
  expense_id UUID NOT NULL REFERENCES public.expenses(id) ON DELETE CASCADE,
  member_id UUID NOT NULL REFERENCES public.members(id) ON DELETE RESTRICT,
  amount_paisa BIGINT NOT NULL CHECK (amount_paisa >= 0),
  PRIMARY KEY (expense_id, member_id)
);

-- ----------------------------------------------------------------------------
-- 8. Reimbursement Payouts & Other Fund Income
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.reimbursement_payouts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  payout_code TEXT NOT NULL UNIQUE,
  idempotency_key UUID NOT NULL UNIQUE,
  month_id TEXT NOT NULL REFERENCES public.accounting_months(id) ON DELETE RESTRICT,
  member_id UUID NOT NULL REFERENCES public.members(id) ON DELETE RESTRICT,
  amount_paisa BIGINT NOT NULL CHECK (amount_paisa > 0),
  payout_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  payment_method TEXT NOT NULL CHECK (payment_method IN ('cash', 'bkash', 'nagad', 'bank', 'other')),
  reference_note TEXT NULL,
  recorded_by UUID NOT NULL REFERENCES public.members(id) ON DELETE RESTRICT,
  is_reversed BOOLEAN NOT NULL DEFAULT false,
  reversed_at TIMESTAMPTZ NULL,
  reversed_by UUID NULL REFERENCES public.members(id) ON DELETE RESTRICT,
  reversal_reason TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.fund_other_incomes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  income_code TEXT NOT NULL UNIQUE,
  idempotency_key UUID NOT NULL UNIQUE,
  month_id TEXT NOT NULL REFERENCES public.accounting_months(id) ON DELETE RESTRICT,
  amount_paisa BIGINT NOT NULL CHECK (amount_paisa > 0),
  income_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  source_label TEXT NOT NULL CHECK (length(trim(source_label)) > 0),
  note TEXT NULL,
  recorded_by UUID NOT NULL REFERENCES public.members(id) ON DELETE RESTRICT,
  is_reversed BOOLEAN NOT NULL DEFAULT false,
  reversed_at TIMESTAMPTZ NULL,
  reversed_by UUID NULL REFERENCES public.members(id) ON DELETE RESTRICT,
  reversal_reason TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ----------------------------------------------------------------------------
-- 9. Immutable Fund Ledger & Member Ledger
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.fund_ledger_entries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  month_id TEXT NOT NULL REFERENCES public.accounting_months(id) ON DELETE RESTRICT,
  entry_type TEXT NOT NULL CHECK (
    entry_type IN (
      'opening_carry',
      'deposit',
      'deposit_reversal',
      'other_income',
      'other_income_reversal',
      'fund_expense',
      'fund_expense_reversal',
      'reimbursement_payout',
      'reimbursement_reversal',
      'settlement_inflow',
      'settlement_outflow',
      'adjustment'
    )
  ),
  direction TEXT NOT NULL CHECK (direction IN ('inflow', 'outflow')),
  amount_paisa BIGINT NOT NULL CHECK (amount_paisa >= 0),
  source_table TEXT NOT NULL,
  source_id UUID NOT NULL,
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  recorded_by UUID NOT NULL REFERENCES public.members(id) ON DELETE RESTRICT,
  note TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_fund_ledger_month ON public.fund_ledger_entries (month_id, occurred_at DESC);

CREATE TABLE IF NOT EXISTS public.member_ledger_entries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  month_id TEXT NOT NULL REFERENCES public.accounting_months(id) ON DELETE RESTRICT,
  member_id UUID NOT NULL REFERENCES public.members(id) ON DELETE RESTRICT,
  entry_type TEXT NOT NULL CHECK (
    entry_type IN (
      'opening_carry',
      'deposit',
      'deposit_reversal',
      'personal_expense_credit',
      'personal_expense_reversal',
      'reimbursement_payout',
      'reimbursement_reversal',
      'settlement_inflow',
      'settlement_outflow',
      'closing_food_charge',
      'closing_guest_charge',
      'closing_household_charge',
      'manual_adjustment'
    )
  ),
  signed_amount_paisa BIGINT NOT NULL,
  source_table TEXT NOT NULL,
  source_id UUID NOT NULL,
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  recorded_by UUID NOT NULL REFERENCES public.members(id) ON DELETE RESTRICT,
  note TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_member_ledger_member_month ON public.member_ledger_entries (member_id, month_id, occurred_at DESC);

-- ----------------------------------------------------------------------------
-- 10. Settlement Ledger: Monthly Closing Snapshots & Settlement Transactions
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.monthly_closings (
  month_id TEXT PRIMARY KEY REFERENCES public.accounting_months(id) ON DELETE RESTRICT,
  total_regular_units_milli BIGINT NOT NULL,
  total_guest_units_milli BIGINT NOT NULL,
  total_meal_units_milli BIGINT NOT NULL,
  eligible_food_expense_paisa BIGINT NOT NULL,
  household_expense_paisa BIGINT NOT NULL,
  total_deposits_paisa BIGINT NOT NULL,
  total_other_income_paisa BIGINT NOT NULL,
  total_fund_expenses_paisa BIGINT NOT NULL,
  total_reimbursements_paid_paisa BIGINT NOT NULL,
  fund_opening_paisa BIGINT NOT NULL,
  fund_closing_paisa BIGINT NOT NULL,
  notes TEXT NULL,
  closed_by UUID NOT NULL REFERENCES public.members(id) ON DELETE RESTRICT,
  closed_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.monthly_member_snapshots (
  month_id TEXT NOT NULL REFERENCES public.monthly_closings(month_id) ON DELETE RESTRICT,
  member_id UUID NOT NULL REFERENCES public.members(id) ON DELETE RESTRICT,
  opening_credit_paisa BIGINT NOT NULL,
  deposits_paisa BIGINT NOT NULL,
  approved_reimb_credit_paisa BIGINT NOT NULL,
  reimbursements_paid_paisa BIGINT NOT NULL,
  regular_units_milli BIGINT NOT NULL,
  guest_units_milli BIGINT NOT NULL,
  own_food_liability_paisa BIGINT NOT NULL,
  guest_food_liability_paisa BIGINT NOT NULL,
  household_liability_paisa BIGINT NOT NULL,
  other_charges_paisa BIGINT NOT NULL DEFAULT 0,
  adjustments_paisa BIGINT NOT NULL DEFAULT 0,
  total_liability_paisa BIGINT NOT NULL,
  closing_net_balance_paisa BIGINT NOT NULL,
  PRIMARY KEY (month_id, member_id)
);

CREATE TABLE IF NOT EXISTS public.settlement_transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  settlement_code TEXT NOT NULL UNIQUE,
  idempotency_key UUID NOT NULL UNIQUE,
  month_id TEXT NOT NULL REFERENCES public.accounting_months(id) ON DELETE RESTRICT,
  member_id UUID NOT NULL REFERENCES public.members(id) ON DELETE RESTRICT,
  direction TEXT NOT NULL CHECK (direction IN ('member_to_fund', 'fund_to_member')),
  amount_paisa BIGINT NOT NULL CHECK (amount_paisa > 0),
  payment_method TEXT NOT NULL CHECK (payment_method IN ('cash', 'bkash', 'nagad', 'bank', 'other')),
  reference_note TEXT NULL,
  settled_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  recorded_by UUID NOT NULL REFERENCES public.members(id) ON DELETE RESTRICT,
  is_reversed BOOLEAN NOT NULL DEFAULT false,
  reversed_at TIMESTAMPTZ NULL,
  reversed_by UUID NULL REFERENCES public.members(id) ON DELETE RESTRICT,
  reversal_reason TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ----------------------------------------------------------------------------
-- 11. Audit Logs & Google Sheets Sync Logs
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  table_name TEXT NOT NULL,
  record_id TEXT NOT NULL,
  action TEXT NOT NULL,
  actor_user_id UUID NULL,
  actor_member_id UUID NULL REFERENCES public.members(id) ON DELETE RESTRICT,
  before_data JSONB NULL,
  after_data JSONB NULL,
  reason TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON public.audit_logs (created_at DESC);

CREATE TABLE IF NOT EXISTS public.sheets_sync_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  month_id TEXT NULL REFERENCES public.accounting_months(id) ON DELETE RESTRICT,
  status TEXT NOT NULL CHECK (status IN ('success', 'failed')),
  sheet_tabs_updated TEXT[] NOT NULL DEFAULT '{}',
  row_counts JSONB NULL,
  error_message TEXT NULL,
  triggered_by UUID NULL REFERENCES public.members(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ----------------------------------------------------------------------------
-- 12. Utility Functions & Integrity Triggers
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_mess_settings_updated_at ON public.mess_settings;
CREATE TRIGGER trg_mess_settings_updated_at
  BEFORE UPDATE ON public.mess_settings
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_members_updated_at ON public.members;
CREATE TRIGGER trg_members_updated_at
  BEFORE UPDATE ON public.members
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_meal_entries_updated_at ON public.meal_entries;
CREATE TRIGGER trg_meal_entries_updated_at
  BEFORE UPDATE ON public.meal_entries
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Dynamically create/fetch an accounting month with exact calendar boundaries
CREATE OR REPLACE FUNCTION public.ensure_accounting_month(p_year INTEGER, p_month INTEGER)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_month_id TEXT;
  v_start DATE;
  v_end DATE;
BEGIN
  v_month_id := format('%04s-%02s', p_year, p_month);
  v_start := make_date(p_year, p_month, 1);
  v_end := (v_start + INTERVAL '1 month - 1 day')::DATE;

  INSERT INTO public.accounting_months (id, year, month, start_date, end_date, status, fund_opening_balance_paisa)
  VALUES (v_month_id, p_year, p_month, v_start, v_end, 'open', 0)
  ON CONFLICT (id) DO NOTHING;

  RETURN v_month_id;
END;
$$;

-- Guard: Prevent modifying meal/guest entries inside closed months or outside month date range
CREATE OR REPLACE FUNCTION public.guard_open_month_date()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  v_month RECORD;
  v_date DATE;
  v_month_id TEXT;
BEGIN
  v_month_id := COALESCE(NEW.month_id, OLD.month_id);
  SELECT * INTO v_month FROM public.accounting_months WHERE id = v_month_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Accounting month % does not exist', v_month_id;
  END IF;

  IF v_month.status = 'closed' THEN
    RAISE EXCEPTION 'Accounting month % is closed; direct modifications are locked. Use an authorized adjustment entry.', v_month_id;
  END IF;

  IF TG_OP IN ('INSERT', 'UPDATE') THEN
    v_date := CASE
      WHEN TG_TABLE_NAME IN ('meal_entries', 'guest_meal_entries') THEN NEW.meal_date
      WHEN TG_TABLE_NAME = 'expenses' THEN NEW.expense_date
      ELSE v_month.start_date
    END;

    IF v_date < v_month.start_date OR v_date > v_month.end_date THEN
      RAISE EXCEPTION 'Date % falls outside accounting month % (% to %)',
        v_date, v_month_id, v_month.start_date, v_month.end_date;
    END IF;
  END IF;

  RETURN COALESCE(NEW, OLD);
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_meal_entries_open_month ON public.meal_entries;
CREATE TRIGGER trg_guard_meal_entries_open_month
  BEFORE INSERT OR UPDATE OR DELETE ON public.meal_entries
  FOR EACH ROW EXECUTE FUNCTION public.guard_open_month_date();

DROP TRIGGER IF EXISTS trg_guard_guest_meals_open_month ON public.guest_meal_entries;
CREATE TRIGGER trg_guard_guest_meals_open_month
  BEFORE INSERT OR UPDATE OR DELETE ON public.guest_meal_entries
  FOR EACH ROW EXECUTE FUNCTION public.guard_open_month_date();

-- Guard: Immutability of append-only ledgers and audit logs
CREATE OR REPLACE FUNCTION public.prevent_ledger_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'Table % is immutable. Record a reversal or adjustment entry instead.', TG_TABLE_NAME;
END;
$$;

DROP TRIGGER IF EXISTS trg_immutable_fund_ledger ON public.fund_ledger_entries;
CREATE TRIGGER trg_immutable_fund_ledger
  BEFORE UPDATE OR DELETE ON public.fund_ledger_entries
  FOR EACH ROW EXECUTE FUNCTION public.prevent_ledger_mutation();

DROP TRIGGER IF EXISTS trg_immutable_member_ledger ON public.member_ledger_entries;
CREATE TRIGGER trg_immutable_member_ledger
  BEFORE UPDATE OR DELETE ON public.member_ledger_entries
  FOR EACH ROW EXECUTE FUNCTION public.prevent_ledger_mutation();

DROP TRIGGER IF EXISTS trg_immutable_audit_logs ON public.audit_logs;
CREATE TRIGGER trg_immutable_audit_logs
  BEFORE UPDATE OR DELETE ON public.audit_logs
  FOR EACH ROW EXECUTE FUNCTION public.prevent_ledger_mutation();
