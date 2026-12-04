# MESSFLOW — Atomic Transaction Flows (Phase 02)

**Date:** 2026-12-05

All financial writes run inside PostgreSQL `SECURITY DEFINER` RPCs using `BEGIN ... COMMIT` semantics, row-level locking on `months` (`FOR UPDATE`), `idempotency_key` deduplication, and append-only ledger/audit inserts.

---

## 1. Concurrency & Locking Protocol

```mermaid
sequenceDiagram
    participant Client
    participant RPC as PostgreSQL RPC
    participant MonthLock as months (FOR UPDATE)
    participant Source as Source Table
    participant Ledgers as fund_transactions / member_ledger
    participant Audit as audit_logs

    Client->>RPC: Call with idempotency_key + payload
    RPC->>Source: Check existing idempotency_key
    alt Already processed
        Source-->>Client: Return existing record (no-op)
    else New transaction
        RPC->>MonthLock: Lock target month row (FOR UPDATE)
        MonthLock-->>RPC: Verify status = 'open'
        RPC->>RPC: Validate role, amounts, unpaid limits
        RPC->>Source: INSERT source document
        RPC->>Ledgers: INSERT balanced ledger entries
        RPC->>Audit: INSERT immutable audit_log
        RPC-->>Client: COMMIT & return record
    end
```

---

## 2. Transaction Pipelines by Operation

### 2.1 Member Deposit (`rpc_record_deposit`)
1. Verify caller role is `admin` or `manager`; check `idempotency_key`.
2. Lock `months` row; confirm `status = 'open'` and `deposit_at` maps to that month.
3. `INSERT INTO deposits` (`amount_paisa > 0`, unique `DEP-YYYYMM-XXXXXX`).
4. `INSERT INTO fund_transactions` (`deposit`, `inflow`, `+amount_paisa`).
5. `INSERT INTO member_ledger` (`deposit`, `+amount_paisa`).
6. `INSERT INTO audit_logs`.

### 2.2 Deposit Reversal (`rpc_reverse_deposit`)
1. Verify caller is `admin` or `manager` and `reason` is non-empty.
2. Lock `deposits` row (`FOR UPDATE`) and `months` row (`status = 'open'`).
3. Reject if already `is_reversed = true` (idempotent guard).
4. `UPDATE deposits SET is_reversed = true, reversed_at = now(), reversed_by = actor, reversal_reason = reason`.
5. `INSERT INTO fund_transactions` (`deposit_reversal`, `outflow`, `amount_paisa`).
6. `INSERT INTO member_ledger` (`deposit_reversal`, `-amount_paisa`).
7. `INSERT INTO audit_logs` with `before_data` & `after_data`.

### 2.3 Expense Entry (`rpc_record_expense`)
- **If `payment_source = 'central_fund'` (`approved`):**
  - Inserts `expenses` (`paid_by_member_id = NULL`).
  - Inserts `fund_transactions` (`fund_expense`, `outflow`, `amount_paisa`).
  - Does **not** touch `member_ledger`.
- **If `payment_source = 'personal_member'` (`approved`):**
  - Inserts `expenses` (`paid_by_member_id = payer`).
  - Inserts `member_ledger` (`personal_expense_credit`, `+amount_paisa`).
  - Does **not** touch `fund_transactions` and does **not** create a fake deposit.
- **If submitted by `member` under approval workflow:**
  - Inserts `expenses` with `approval_status = 'pending'`; ledger entries post only when `rpc_approve_expense` approves it.

### 2.4 Expense Correction (`rpc_correct_expense`)
1. Never overwrites historical amount/category in place.
2. Reverses original expense (`is_reversed = true` + inverse ledger entry).
3. Inserts corrected expense with `supersedes_expense_id = original_id` and posts new ledger entry, linking full lineage in `audit_logs`.

### 2.5 Reimbursement Payout (`rpc_pay_reimbursement`)
1. Lock `months` row (`FOR UPDATE`).
2. Compute payer's unpaid personal reimbursement balance:
   `unpaid = SUM(approved non-reversed personal expenses) - SUM(non-reversed reimbursements)`.
3. Reject if `amount_paisa <= 0` or `amount_paisa > unpaid`.
4. Insert `reimbursements`, post `fund_transactions` (`reimbursement_payout`, `outflow`) and `member_ledger` (`reimbursement_payout`, `-amount_paisa`), and log to `audit_logs`.

### 2.6 Monthly Closing & Carryover (`rpc_close_month`)
1. Lock `months` row (`FOR UPDATE`); verify `status = 'open'` and zero pending expenses (or require resolution).
2. Compute exact meal sums, Hamilton-allocated food & household liabilities, member net balances, and closing fund balance.
3. Freeze `month_member_balances` (`is_frozen = true`, `closing_net_balance_paisa`) and update `months` (`status = 'closed'`, `fund_closing_balance_paisa`).
4. Ensure next calendar month exists (`open`), set `fund_opening_balance_paisa = closing`, insert `opening_balance` in `fund_transactions`, and insert `opening_carryover` per member in `month_member_balances` and `member_ledger`.

### 2.7 Settlement Transfer (`rpc_record_settlement`)
1. Records cash movement between member and Central Fund (`member_to_fund` or `fund_to_member`).
2. Atomically updates `fund_transactions` (`settlement_in` / `settlement_out`) and `member_ledger` (`settlement_in` `-` / `settlement_out` `+` or balance reduction matching direction—specifically: when debtor pays Central Fund, `fund_transactions` increases `+amount` and debtor's `member_ledger` equity increases `+amount` toward `0`; when creditor receives from Central Fund, `fund_transactions` decreases `-amount` and creditor's `member_ledger` decreases `-amount` toward `0`!).
