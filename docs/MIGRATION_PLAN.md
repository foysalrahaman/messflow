# MESSFLOW — Database & Legacy Data Migration Plan (Phase 02)

**Date:** 2026-12-05

---

## 1. Non-Destructive Schema Evolution Strategy

### 1.1 Current Workspace Migration Baseline
The repository currently contains Phase 03/04 prototype migrations (`supabase/migrations/0001_initial_schema.sql` through `0004_phase4_operations_and_accounting.sql`). To align cleanly with the canonical Phase 02 entity model (`messes`, `users`, `members`, `months`, `month_member_balances`, `meal_entries`, `guests`, `guest_meals`, `deposits`, `expense_categories`, `expenses`, `expense_allocations`, `reimbursements`, `fund_transactions`, `member_ledger`, `settlements`, `audit_logs`) **without ever dropping or losing existing member or transaction rows**:

1. **Pre-Production Clean Alignment (if database has no live data yet):**
   - Consolidate into numbered forward-only Supabase migrations (`0001`..`000N`) in `supabase/migrations/` before deploying to production Supabase.
2. **Forward-Only Production Migration Rules (once live):**
   - Never use `DROP TABLE`, `TRUNCATE`, or destructive `ALTER` on historical tables.
   - Use `CREATE TABLE IF NOT EXISTS`, `ALTER TABLE ... ADD COLUMN IF NOT EXISTS`, backfill data via transactional SQL `DO $$ ... $$` blocks, and only rename/retire legacy columns after dual-write verification.
   - Protect seed members (`Sabbir`, `Niyam`, `Mariful`, `Arafat`) with `INSERT ... ON CONFLICT DO NOTHING`—never `DELETE` or overwrite modified member profiles.

---

## 2. Migration Execution Order

| Migration Step | Scope | Idempotency Guarantee |
|---|---|---|
| **M1: Core Configuration & Identity** | `messes`, `users`, `members`, `expense_categories` | `CREATE TABLE IF NOT EXISTS` + `ON CONFLICT DO NOTHING` |
| **M2: Calendar & Snapshot Tables** | `months`, `month_member_balances` | Unique `(mess_id, month_key)` and `(month_id, member_id)` |
| **M3: Operational & Ledger Tables** | `meal_entries`, `guests`, `guest_meals`, `deposits`, `expenses`, `expense_allocations`, `reimbursements`, `fund_transactions`, `member_ledger`, `settlements`, `audit_logs` | Unique constraints + FK `ON DELETE RESTRICT` |
| **M4: Integrity Triggers & RLS** | Immutability triggers, closed-month lock, member delete guard, RLS policies | `CREATE OR REPLACE FUNCTION` + `DROP TRIGGER IF EXISTS` |
| **M5: Atomic Accounting RPCs** | Deposit, Expense, Reimbursement, Meal, Guest, Close Month, Settlement & Adjustment RPCs | `CREATE OR REPLACE FUNCTION` |
| **M6: Initial Seed Data** | Default mess, 6 system `expense_categories`, 4 initial members (`Sabbir`, `Niyam`, `Mariful`, `Arafat`), current open month | `ON CONFLICT DO NOTHING` |

---

## 3. Optional Legacy Google Sheet Import Plan (`JUL2026` & `August2026`)

*(Pending user confirmation on Open Decision #6 in [OPEN_DECISIONS.md](file:///Users/sabbirmacbook/Documents/Mess%20meal%20khata%20/docs/OPEN_DECISIONS.md); original Google Sheet `1wbkwesaXXScHy5wb9OyQPLgWKzAWwasZ_EVi1pTiea0` is NEVER modified.)*

If approved, an idempotent import script (`scripts/import-legacy-sheet.ts` using deterministic `idempotency_key` UUID v5 per row) will transform the exported `.xlsx` snapshot as follows:

1. **Header & Formula Repair:**
   - Restore missing Arafat labels (`D1`, `L1` in `JUL2026`).
   - Re-evaluate rows `2..32` directly (fixing the sheet's `SUM(D2:D31)` and `SUM(K2:K31)` omission of day 31).
2. **Meal Mapping:**
   - Map daily integer counts (`1..3`) into `breakfast`/`lunch`/`dinner` slots; flag counts `> 3` (e.g., `JUL2026` row 22 Sabbir = `4`) as `3` regular meals + `1` historical guest/extra meal note for review.
3. **Deposit vs. Personal Expense Separation:**
   - In `JUL2026` and `August2026`, rows where an expense `H` equals same-day deposit(s) (`K`, `M`, `N`) (e.g., `August2026` Aug 13: `250` = Sabbir `170` + Niyam `80`) are imported accurately as **Personal Member Expenses** (`personal_member`) rather than fake Central Fund deposits, preventing artificial zeroing.
   - Pure cash deposits (`JUL2026` Jul 1–2: Sabbir `500`, Mariful `460+10`, Niyam `200+150`, etc.) are imported as genuine `deposits`.
4. **Category Separation:**
   - Expenses whose comments contain non-food items (`vim`, `পলিথিন`) are surfaced in an import review preview so the Admin can optionally split food vs. household portions.
5. **Reconciliation Gate:**
   - After import, verify per-member net balances match the audited historical figures before marking `2026-07` and `2026-08` as `closed`.
