# MESSFLOW — Entity Relationship Diagram (Phase 02)

**Date:** 2026-12-05

```mermaid
erDiagram
    messes ||--o{ members : "has"
    messes ||--o{ months : "tracks"
    messes ||--o{ expense_categories : "defines"
    messes ||--o{ guests : "registers temporary"
    messes ||--o{ audit_logs : "records"

    users ||--o| members : "linked auth account"

    members ||--o{ meal_entries : "consumes regular meals"
    members ||--o{ guests : "hosts"
    members ||--o{ guest_meals : "liable as host"
    members ||--o{ deposits : "deposits cash"
    members ||--o{ expenses : "pays personally (optional)"
    members ||--o{ reimbursements : "receives payout"
    members ||--o{ member_ledger : "has financial entries"
    members ||--o{ month_member_balances : "has monthly snapshot"
    members ||--o{ settlements : "settles via fund"

    months ||--o{ month_member_balances : "carries & freezes"
    months ||--o{ meal_entries : "contains"
    months ||--o{ guest_meals : "contains"
    months ||--o{ deposits : "contains"
    months ||--o{ expenses : "contains"
    months ||--o{ reimbursements : "contains"
    months ||--o{ fund_transactions : "tracks cash"
    months ||--o{ member_ledger : "tracks member equity"
    months ||--o{ settlements : "settled from / posted to"

    guests ||--o{ guest_meals : "eats meals"

    expense_categories ||--o{ expenses : "classifies"
    expenses ||--o{ expense_allocations : "custom split"
    expenses ||--o{ reimbursements : "reimbursed by"
```

---

## Key Foreign Key & Integrity Relationships

1. **Identity Isolation (`users` ↔ `members`):**
   - A member (`Sabbir`, `Niyam`, `Mariful`, `Arafat`) exists in `members` independently of whether they have registered a login yet. When a user signs up in `users`, `members.user_id` links `1:1` (`UNIQUE`).
2. **Temporary Guests (`guests` + `guest_meals`):**
   - `guests` never links to `users` and never inserts into `members`.
   - `guest_meals.host_member_id` forces every guest meal unit onto a permanent member for liability while keeping `guest_meals.guest_id` separate for itemized reporting.
3. **Source Documents → Append-Only Ledgers:**
   - `deposits` → writes to both `fund_transactions` (`inflow`) and `member_ledger` (`+amount`).
   - `expenses` (`central_fund`) → writes to `fund_transactions` (`outflow`).
   - `expenses` (`personal_member`) → writes to `member_ledger` (`personal_expense_credit`, `+amount`).
   - `reimbursements` → writes to `fund_transactions` (`outflow`) and `member_ledger` (`reimbursement_payout`, `-amount`).
   - `settlements` → writes to `fund_transactions` and `member_ledger` (`settlement_in` / `settlement_out`).
4. **Cascading Delete Prohibition:**
   - All financial and historical foreign keys use `ON DELETE RESTRICT`, guaranteeing PostgreSQL physically rejects destructive deletes of referenced members, months, categories, or guests.
