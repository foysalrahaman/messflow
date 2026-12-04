# MESSFLOW — PostgreSQL Database Schema (Phase 02)

**Role:** Senior Financial Systems Architect & PostgreSQL Database Engineer  
**Date:** 2026-12-05  
**Source of Truth:** PostgreSQL (Supabase)

---

## 1. Design Standards & Conventions

1. **Unique Primary Keys:** Every table uses `id UUID PRIMARY KEY DEFAULT gen_random_uuid()` (except normalized junction/snapshot keys where appropriate, which also carry unique identifiers).
2. **Integer Monetary Storage:** All currency values are stored as signed `BIGINT` minor units (`*_paisa`, `1 BDT = 100 paisa`). Floating-point types (`FLOAT`, `DOUBLE PRECISION`, `REAL`) are prohibited for monetary values.
3. **Meal Units Precision:** Meals use `INTEGER` milli-units (`1.000 meal = 1000`, `0.500 meal = 500`) to support fractional/weighted slots without float drift.
4. **Timestamps & Timezones:** All event timestamps use `TIMESTAMPTZ` (UTC stored, rendered in the mess's configured `timezone`, default `'Asia/Dhaka'`). Business calendar dates use `DATE`.
5. **Idempotency & Deduplication:** All financial write entities (`deposits`, `expenses`, `reimbursements`, `settlements`, `fund_transactions`) carry `idempotency_key UUID UNIQUE` and human-readable unique transaction codes (`DEP-YYYYMM-XXXXXX`, `EXP-...`, `RMB-...`, `STL-...`).
6. **Non-Destructive History:** Historical records (`members`, `months`, `meal_entries`, `guests`, `guest_meals`, `deposits`, `expenses`, `reimbursements`, `fund_transactions`, `member_ledger`, `settlements`, `audit_logs`) are preserved via status flags, reversals, and database triggers—never silently deleted or overwritten.

---

## 2. Entity Summary (15 Core + 3 Normalized Support Tables)

| Entity | Role | Justification / Normalization |
|---|---|---|
| `messes` | Apartment mess configuration & accounting rules | Multi-mess ready; stores timezone, currency, meal weights, household split rule, Google Sheet target |
| `users` | Application user profile mirroring `auth.users` | Separates login identity (`auth.users`) from mess membership |
| `members` | Apartment members (`Sabbir`, `Niyam`, `Mariful`, `Arafat`, …) | Supports active/inactive lifecycle, join/leave dates, and optional link to `users` |
| `months` | Dynamic calendar accounting periods (`YYYY-MM`) | Exact `[start_date, end_date]` computed via `make_date` / `INTERVAL`, open/closed lock |
| `month_member_balances` | *(Support)* Per-month opening/closing balance snapshot | Prevents recalculating all prior months from genesis; guarantees carryover integrity |
| `meal_entries` | Regular member daily meals (`breakfast`, `lunch`, `dinner`) | `UNIQUE (mess_id, member_id, meal_date, meal_slot)` prevents duplicates |
| `guests` | Temporary guest directory | Separates temporary guest identity from permanent `members` |
| `guest_meals` | Individual guest meal consumptions | Supports multi-day stays & multiple guests, linked to `guests` and `host_member_id` |
| `expense_categories` | Standardized & extensible expense categories | Distinguishes `is_food_eligible` (`Food/Market`) from non-food categories (`Utilities`, etc.) |
| `deposits` | Member cash/mobile-wallet deposits into Central Fund | Source document driving inflows in `fund_transactions` and credits in `member_ledger` |
| `expenses` | Mess expenses (`central_fund` vs `personal_member`) | Enforces `payment_source ↔ paid_by_member_id` consistency & approval status |
| `expense_allocations` | *(Support)* Custom per-member splits for non-food expenses | Normalized 1:N breakdown when `allocation_rule = 'custom'` |
| `reimbursements` | Central Fund cash payouts for personal expenses | Prevents double-counting personal purchases vs. cash payout |
| `fund_transactions` | Immutable Central Mess Fund cash ledger | Append-only cash inflow/outflow log (`Opening + Deposits + Other Income - Fund Expenses - Reimbursements`) |
| `member_ledger` | Immutable per-member financial ledger | Append-only credit/debit entries per member & month |
| `settlements` | End-of-month settlement transfers via Central Fund | Records `member_to_fund` / `fund_to_member` cash settlements without invented P2P transfers |
| `audit_logs` | Immutable system & financial audit trail | Append-only `before_data` / `after_data` JSONB + actor + mandatory reason |
| `sheets_sync_logs` | *(Support)* Google Sheets export execution log | Tracks sync timestamps, target sheet, tabs updated, and errors |

---

## 3. Complete PostgreSQL DDL

### 3.1 Core Identity & Configuration (`messes`, `users`, `members`)

```sql
CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE messes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL DEFAULT 'MESSFLOW Apartment Mess',
  currency_code TEXT NOT NULL DEFAULT 'BDT' CHECK (currency_code = 'BDT'),
  timezone TEXT NOT NULL DEFAULT 'Asia/Dhaka',
  breakfast_units_milli INTEGER NOT NULL DEFAULT 1000 CHECK (breakfast_units_milli > 0),
  lunch_units_milli INTEGER NOT NULL DEFAULT 1000 CHECK (lunch_units_milli > 0),
  dinner_units_milli INTEGER NOT NULL DEFAULT 1000 CHECK (dinner_units_milli > 0),
  default_household_rule TEXT NOT NULL DEFAULT 'equal_active'
    CHECK (default_household_rule IN ('equal_active', 'meal_proportional')),
  allow_member_self_meal_edit BOOLEAN NOT NULL DEFAULT true,
  daily_meal_cutoff_time TIME NULL,
  reporting_google_sheet_id TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE users (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE RESTRICT,
  email TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL,
  avatar_url TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  mess_id UUID NOT NULL REFERENCES messes(id) ON DELETE RESTRICT,
  user_id UUID NULL UNIQUE REFERENCES users(id) ON DELETE SET NULL,
  display_name TEXT NOT NULL,
  full_name TEXT NOT NULL,
  email TEXT NULL,
  phone TEXT NULL,
  role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('admin', 'manager', 'member', 'viewer')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
  is_seed BOOLEAN NOT NULL DEFAULT false,
  joined_on DATE NOT NULL DEFAULT CURRENT_DATE,
  left_on DATE NULL,
  initial_opening_balance_paisa BIGINT NOT NULL DEFAULT 0,
  notes TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (mess_id, display_name),
  CHECK (left_on IS NULL OR left_on >= joined_on)
);
```

### 3.2 Calendar Months & Opening/Closing Snapshots (`months`, `month_member_balances`)

```sql
CREATE TABLE months (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  mess_id UUID NOT NULL REFERENCES messes(id) ON DELETE RESTRICT,
  month_key TEXT NOT NULL CHECK (month_key ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  year INTEGER NOT NULL CHECK (year BETWEEN 2020 AND 2100),
  month_num INTEGER NOT NULL CHECK (month_num BETWEEN 1 AND 12),
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closing', 'closed')),
  fund_opening_balance_paisa BIGINT NOT NULL DEFAULT 0,
  fund_closing_balance_paisa BIGINT NULL,
  total_regular_units_milli BIGINT NULL,
  total_guest_units_milli BIGINT NULL,
  total_food_expense_paisa BIGINT NULL,
  total_household_expense_paisa BIGINT NULL,
  closed_at TIMESTAMPTZ NULL,
  closed_by UUID NULL REFERENCES members(id) ON DELETE RESTRICT,
  notes TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (mess_id, month_key),
  UNIQUE (mess_id, year, month_num),
  CHECK (end_date = (start_date + INTERVAL '1 month - 1 day')::DATE)
);

CREATE TABLE month_member_balances (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  month_id UUID NOT NULL REFERENCES months(id) ON DELETE RESTRICT,
  member_id UUID NOT NULL REFERENCES members(id) ON DELETE RESTRICT,
  opening_balance_paisa BIGINT NOT NULL DEFAULT 0,
  is_active_for_month BOOLEAN NOT NULL DEFAULT true,
  deposits_paisa BIGINT NOT NULL DEFAULT 0,
  approved_reimb_credits_paisa BIGINT NOT NULL DEFAULT 0,
  reimbursements_paid_paisa BIGINT NOT NULL DEFAULT 0,
  own_meal_units_milli BIGINT NOT NULL DEFAULT 0,
  guest_meal_units_milli BIGINT NOT NULL DEFAULT 0,
  own_food_liability_paisa BIGINT NOT NULL DEFAULT 0,
  guest_food_liability_paisa BIGINT NOT NULL DEFAULT 0,
  household_liability_paisa BIGINT NOT NULL DEFAULT 0,
  other_charges_paisa BIGINT NOT NULL DEFAULT 0,
  total_liability_paisa BIGINT NOT NULL DEFAULT 0,
  closing_net_balance_paisa BIGINT NULL,
  is_frozen BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (month_id, member_id)
);
```

### 3.3 Meals & Temporary Guests (`meal_entries`, `guests`, `guest_meals`)

```sql
CREATE TABLE meal_entries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  mess_id UUID NOT NULL REFERENCES messes(id) ON DELETE RESTRICT,
  month_id UUID NOT NULL REFERENCES months(id) ON DELETE RESTRICT,
  member_id UUID NOT NULL REFERENCES members(id) ON DELETE RESTRICT,
  meal_date DATE NOT NULL,
  meal_slot TEXT NOT NULL CHECK (meal_slot IN ('breakfast', 'lunch', 'dinner')),
  units_milli INTEGER NOT NULL DEFAULT 1000 CHECK (units_milli > 0),
  is_active BOOLEAN NOT NULL DEFAULT true,
  updated_by UUID NOT NULL REFERENCES members(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (mess_id, member_id, meal_date, meal_slot)
);

CREATE TABLE guests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  mess_id UUID NOT NULL REFERENCES messes(id) ON DELETE RESTRICT,
  guest_label TEXT NOT NULL CHECK (length(trim(guest_label)) > 0),
  default_host_member_id UUID NOT NULL REFERENCES members(id) ON DELETE RESTRICT,
  arrival_date DATE NULL,
  departure_date DATE NULL,
  notes TEXT NULL,
  created_by UUID NOT NULL REFERENCES members(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (departure_date IS NULL OR arrival_date IS NULL OR departure_date >= arrival_date)
);

CREATE TABLE guest_meals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  mess_id UUID NOT NULL REFERENCES messes(id) ON DELETE RESTRICT,
  month_id UUID NOT NULL REFERENCES months(id) ON DELETE RESTRICT,
  guest_id UUID NOT NULL REFERENCES guests(id) ON DELETE RESTRICT,
  host_member_id UUID NOT NULL REFERENCES members(id) ON DELETE RESTRICT,
  meal_date DATE NOT NULL,
  meal_slot TEXT NOT NULL CHECK (meal_slot IN ('breakfast', 'lunch', 'dinner')),
  units_milli INTEGER NOT NULL DEFAULT 1000 CHECK (units_milli > 0),
  notes TEXT NULL,
  is_voided BOOLEAN NOT NULL DEFAULT false,
  voided_at TIMESTAMPTZ NULL,
  voided_by UUID NULL REFERENCES members(id) ON DELETE RESTRICT,
  void_reason TEXT NULL,
  recorded_by UUID NOT NULL REFERENCES members(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
```

### 3.4 Deposits, Categories, Expenses & Reimbursements

```sql
CREATE TABLE expense_categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  mess_id UUID NOT NULL REFERENCES messes(id) ON DELETE RESTRICT,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  is_food_eligible BOOLEAN NOT NULL,
  default_allocation_rule TEXT NOT NULL
    CHECK (default_allocation_rule IN ('meal_rate', 'equal_active', 'meal_proportional', 'custom')),
  is_system BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (mess_id, code),
  CHECK (
    (is_food_eligible = true AND default_allocation_rule = 'meal_rate')
    OR (is_food_eligible = false AND default_allocation_rule <> 'meal_rate')
  )
);

CREATE TABLE deposits (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  mess_id UUID NOT NULL REFERENCES messes(id) ON DELETE RESTRICT,
  month_id UUID NOT NULL REFERENCES months(id) ON DELETE RESTRICT,
  member_id UUID NOT NULL REFERENCES members(id) ON DELETE RESTRICT,
  transaction_code TEXT NOT NULL UNIQUE,
  idempotency_key UUID NOT NULL UNIQUE,
  amount_paisa BIGINT NOT NULL CHECK (amount_paisa > 0),
  deposit_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  payment_method TEXT NOT NULL CHECK (payment_method IN ('cash', 'bkash', 'nagad', 'bank', 'other')),
  reference_note TEXT NULL,
  recorded_by UUID NOT NULL REFERENCES members(id) ON DELETE RESTRICT,
  is_reversed BOOLEAN NOT NULL DEFAULT false,
  reversed_at TIMESTAMPTZ NULL,
  reversed_by UUID NULL REFERENCES members(id) ON DELETE RESTRICT,
  reversal_reason TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE expenses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  mess_id UUID NOT NULL REFERENCES messes(id) ON DELETE RESTRICT,
  month_id UUID NOT NULL REFERENCES months(id) ON DELETE RESTRICT,
  category_id UUID NOT NULL REFERENCES expense_categories(id) ON DELETE RESTRICT,
  expense_code TEXT NOT NULL UNIQUE,
  idempotency_key UUID NOT NULL UNIQUE,
  expense_date DATE NOT NULL,
  is_food_eligible BOOLEAN NOT NULL,
  allocation_rule TEXT NOT NULL
    CHECK (allocation_rule IN ('meal_rate', 'equal_active', 'meal_proportional', 'custom')),
  amount_paisa BIGINT NOT NULL CHECK (amount_paisa > 0),
  description TEXT NOT NULL CHECK (length(trim(description)) > 0),
  itemized_notes JSONB NULL,
  payment_source TEXT NOT NULL CHECK (payment_source IN ('central_fund', 'personal_member')),
  paid_by_member_id UUID NULL REFERENCES members(id) ON DELETE RESTRICT,
  approval_status TEXT NOT NULL DEFAULT 'approved'
    CHECK (approval_status IN ('approved', 'pending', 'rejected')),
  approved_by UUID NULL REFERENCES members(id) ON DELETE RESTRICT,
  approved_at TIMESTAMPTZ NULL,
  receipt_path TEXT NULL,
  recorded_by UUID NOT NULL REFERENCES members(id) ON DELETE RESTRICT,
  is_reversed BOOLEAN NOT NULL DEFAULT false,
  reversed_at TIMESTAMPTZ NULL,
  reversed_by UUID NULL REFERENCES members(id) ON DELETE RESTRICT,
  reversal_reason TEXT NULL,
  supersedes_expense_id UUID NULL REFERENCES expenses(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (
    (payment_source = 'central_fund' AND paid_by_member_id IS NULL)
    OR (payment_source = 'personal_member' AND paid_by_member_id IS NOT NULL)
  ),
  CHECK (
    (is_food_eligible = true AND allocation_rule = 'meal_rate')
    OR (is_food_eligible = false AND allocation_rule <> 'meal_rate')
  )
);

CREATE TABLE expense_allocations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  expense_id UUID NOT NULL REFERENCES expenses(id) ON DELETE RESTRICT,
  member_id UUID NOT NULL REFERENCES members(id) ON DELETE RESTRICT,
  amount_paisa BIGINT NOT NULL CHECK (amount_paisa >= 0),
  UNIQUE (expense_id, member_id)
);

CREATE TABLE reimbursements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  mess_id UUID NOT NULL REFERENCES messes(id) ON DELETE RESTRICT,
  month_id UUID NOT NULL REFERENCES months(id) ON DELETE RESTRICT,
  member_id UUID NOT NULL REFERENCES members(id) ON DELETE RESTRICT,
  expense_id UUID NULL REFERENCES expenses(id) ON DELETE RESTRICT,
  payout_code TEXT NOT NULL UNIQUE,
  idempotency_key UUID NOT NULL UNIQUE,
  amount_paisa BIGINT NOT NULL CHECK (amount_paisa > 0),
  paid_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  payment_method TEXT NOT NULL CHECK (payment_method IN ('cash', 'bkash', 'nagad', 'bank', 'other')),
  reference_note TEXT NULL,
  recorded_by UUID NOT NULL REFERENCES members(id) ON DELETE RESTRICT,
  is_reversed BOOLEAN NOT NULL DEFAULT false,
  reversed_at TIMESTAMPTZ NULL,
  reversed_by UUID NULL REFERENCES members(id) ON DELETE RESTRICT,
  reversal_reason TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
```

### 3.5 Ledgers, Settlements & Audit Log (`fund_transactions`, `member_ledger`, `settlements`, `audit_logs`)

```sql
CREATE TABLE fund_transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  mess_id UUID NOT NULL REFERENCES messes(id) ON DELETE RESTRICT,
  month_id UUID NOT NULL REFERENCES months(id) ON DELETE RESTRICT,
  idempotency_key UUID NULL UNIQUE,
  transaction_type TEXT NOT NULL CHECK (
    transaction_type IN (
      'opening_balance',
      'deposit', 'deposit_reversal',
      'other_income', 'other_income_reversal',
      'fund_expense', 'fund_expense_reversal',
      'reimbursement_payout', 'reimbursement_reversal',
      'settlement_in', 'settlement_out',
      'authorized_adjustment'
    )
  ),
  direction TEXT NOT NULL CHECK (direction IN ('inflow', 'outflow')),
  amount_paisa BIGINT NOT NULL CHECK (amount_paisa >= 0),
  source_table TEXT NOT NULL,
  source_id UUID NOT NULL,
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  recorded_by UUID NOT NULL REFERENCES members(id) ON DELETE RESTRICT,
  note TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE member_ledger (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  mess_id UUID NOT NULL REFERENCES messes(id) ON DELETE RESTRICT,
  month_id UUID NOT NULL REFERENCES months(id) ON DELETE RESTRICT,
  member_id UUID NOT NULL REFERENCES members(id) ON DELETE RESTRICT,
  entry_type TEXT NOT NULL CHECK (
    entry_type IN (
      'opening_carryover',
      'deposit', 'deposit_reversal',
      'personal_expense_credit', 'personal_expense_reversal',
      'reimbursement_payout', 'reimbursement_reversal',
      'other_charge',
      'closing_food_charge', 'closing_guest_charge', 'closing_household_charge',
      'settlement_in', 'settlement_out',
      'authorized_adjustment'
    )
  ),
  signed_amount_paisa BIGINT NOT NULL,
  source_table TEXT NOT NULL,
  source_id UUID NOT NULL,
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  recorded_by UUID NOT NULL REFERENCES members(id) ON DELETE RESTRICT,
  note TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE settlements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  mess_id UUID NOT NULL REFERENCES messes(id) ON DELETE RESTRICT,
  source_month_id UUID NOT NULL REFERENCES months(id) ON DELETE RESTRICT,
  posted_month_id UUID NOT NULL REFERENCES months(id) ON DELETE RESTRICT,
  member_id UUID NOT NULL REFERENCES members(id) ON DELETE RESTRICT,
  settlement_code TEXT NOT NULL UNIQUE,
  idempotency_key UUID NOT NULL UNIQUE,
  direction TEXT NOT NULL CHECK (direction IN ('member_to_fund', 'fund_to_member')),
  amount_paisa BIGINT NOT NULL CHECK (amount_paisa > 0),
  payment_method TEXT NOT NULL CHECK (payment_method IN ('cash', 'bkash', 'nagad', 'bank', 'other')),
  reference_note TEXT NULL,
  settled_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  recorded_by UUID NOT NULL REFERENCES members(id) ON DELETE RESTRICT,
  is_reversed BOOLEAN NOT NULL DEFAULT false,
  reversed_at TIMESTAMPTZ NULL,
  reversed_by UUID NULL REFERENCES members(id) ON DELETE RESTRICT,
  reversal_reason TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  mess_id UUID NOT NULL REFERENCES messes(id) ON DELETE RESTRICT,
  month_id UUID NULL REFERENCES months(id) ON DELETE RESTRICT,
  table_name TEXT NOT NULL,
  record_id UUID NOT NULL,
  action TEXT NOT NULL,
  actor_user_id UUID NULL REFERENCES users(id) ON DELETE RESTRICT,
  actor_member_id UUID NULL REFERENCES members(id) ON DELETE RESTRICT,
  before_data JSONB NULL,
  after_data JSONB NULL,
  reason TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
```

---

## 4. Database-Level Indexes & Triggers

1. **Performance Indexes:**
   - `(month_id, meal_date)` on `meal_entries` and `guest_meals`
   - `(month_id, member_id, is_reversed)` on `deposits`, `reimbursements`, `member_ledger`
   - `(month_id, expense_date, is_reversed)` on `expenses`
   - `(mess_id, created_at DESC)` on `audit_logs`
2. **Immutability Triggers:** `BEFORE UPDATE OR DELETE` on `fund_transactions`, `member_ledger`, and `audit_logs` always raise an exception.
3. **Closed-Month Lock Trigger:** `BEFORE INSERT OR UPDATE OR DELETE` on `meal_entries`, `guest_meals`, `deposits`, `expenses`, `reimbursements` rejects mutations when `months.status = 'closed'`.
4. **Member Delete Guard:** `ON DELETE RESTRICT` across all child FKs + explicit `BEFORE DELETE` trigger ensuring members with history cannot be removed.
