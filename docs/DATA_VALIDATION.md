# MESSFLOW — Data Validation & Integrity Matrix (Phase 02)

**Date:** 2026-12-05

Validation is enforced in **three independent layers** so corrupted data can never enter the database even if client validation is bypassed:
1. **Frontend (Zod + React Hook Form):** Immediate user feedback, strict decimal string parsing.
2. **Server / RPC Layer (PL/pgSQL):** Role checks, open-month checks, unpaid reimbursement caps, idempotency deduplication, row locks.
3. **Database Engine Constraints & Triggers:** `CHECK`, `UNIQUE`, `NOT NULL`, `ON DELETE RESTRICT`, and immutability triggers.

---

## Validation Rules by Entity

| Entity | Field / Rule | Database Constraint / Trigger | Server RPC Check | Frontend Check |
|---|---|---|---|---|
| **Monetary Inputs** | All `*_paisa` columns | `BIGINT NOT NULL`, `CHECK (> 0)` on amounts | Reject `<= 0` | Regex `^-?\d+(\.\d{1,2})?$` parsed strictly via integer string math |
| **Members** | Unique name per mess | `UNIQUE (mess_id, display_name)` | Reject blank / duplicate | Min length `2` chars |
| **Members** | Active / left dates | `CHECK (left_on IS NULL OR left_on >= joined_on)` | Set `left_on` on deactivation | Date picker validation |
| **Members** | Deletion protection | `ON DELETE RESTRICT` + trigger blocking if history exists | Dependency check returning exact counts | Confirmation dialog explaining deactivation alternative |
| **Months** | Calendar exactness | `CHECK (end_date = (start_date + INTERVAL '1 month - 1 day')::DATE)` | Computed via `make_date` | Dynamic `Date.UTC` leap-year calculation |
| **Months** | Closed-month lock | Trigger blocks `INSERT`/`UPDATE`/`DELETE` when `status = 'closed'` | Rejects mutations on closed months | Read-only mode + locked badge |
| **Meal Entries** | Duplicate prevention | `UNIQUE (mess_id, member_id, meal_date, meal_slot)` | Idempotent `ON CONFLICT DO UPDATE` | Debounced toggle per slot |
| **Meal Entries** | Date inside month | Trigger checks `meal_date BETWEEN start_date AND end_date` | Resolves exact month for date | Calendar grid bound to active month |
| **Guests & Guest Meals** | Never promoted to members | Separate `guests` & `guest_meals` tables | Requires valid `host_member_id` | Host selector lists permanent members only |
| **Guest Meals** | Positive units & label | `CHECK (units_milli > 0)`, `length(trim(guest_label)) > 0` | Reject `<= 0` or empty label | Required guest label + positive unit input |
| **Deposits** | Duplicate / retry protection | `UNIQUE (idempotency_key)`, `UNIQUE (transaction_code)` | Return existing row on key match | Client UUID `idempotency_key` generated per form open |
| **Expenses** | Payment source consistency | `CHECK ((central_fund AND paid_by IS NULL) OR (personal_member AND paid_by IS NOT NULL))` | Enforces payer selection | Radio toggle clears/requires payer field |
| **Expenses** | Food vs. Household rule | `CHECK ((is_food_eligible AND rule='meal_rate') OR (NOT is_food_eligible AND rule<>'meal_rate'))` | Derives `is_food_eligible` from category | Category selector auto-sets allocation rule |
| **Expenses** | Custom split total | Verified in RPC transaction | `SUM(expense_allocations) = amount_paisa` | Live remaining paisa counter must equal `৳0.00` |
| **Reimbursements** | No over-reimbursement | Verified under `months FOR UPDATE` lock | `amount_paisa <= (approved_personal - already_paid)` | Max allowed hint & validation error |
| **Ledgers & Audit** | Append-only immutability | `BEFORE UPDATE OR DELETE` trigger raises exception | Only RPCs insert; no client write RLS | Read-only display |
| **Reversals / Voids** | Mandatory audit reason | Non-null reason enforced on reversal | `length(trim(reason)) > 0` | Required reason textarea in dialog |
