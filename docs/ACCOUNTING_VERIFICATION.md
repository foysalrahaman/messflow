# MESSFLOW — Phase 09 Accounting Verification Report

**Audit Date:** 2026-12-05  
**Monetary Representation:** Integer `BIGINT` BDT paisa (`100 paisa = ৳ 1.00`); meal units stored as integer milli-units (`1000 milli-units = 1.000 meal`). No floating-point currency math is used in ledger persistence or settlement allocation.

---

## 1. Fundamental Accounting Invariants Verified

### A. Central Fund Cash Conservation Identity
For every accounting month $M$:
$$\text{FundClosing}_M = \text{FundOpening}_M + \text{Deposits}_M + \text{OtherIncome}_M + \text{SettlementsIn}_M - \text{FundExpenses}_M - \text{ReimbursementsPaid}_M - \text{SettlementsOut}_M$$

- Personally-paid member expenses (`payment_source = 'personal_member'`) **do not** enter `FundExpenses_M`, **do not** appear as member `Deposits_M`, and **do not** alter Central Fund cash until an explicit `ReimbursementPayout` is disbursed (`accounting.test.ts`, `financePhase6.test.tsx`).

### B. Food Cost Allocation & Zero-Leak Rounding (Hamilton Method)
- Both `src/lib/accounting.ts` (`allocateHamilton`) and hardened SQL `rpc_close_month` (`supabase/migrations/0009_phase9_audit_hardening.sql`) distribute eligible food costs across active regular meal shares and guest meal shares using integer division + Largest-Remainder (`Hamilton`) tie-broken allocation.
- **Verified Edge Case (`50003` paisa food cost across uneven meal shares):**
  $$\sum_{m} \left(\text{OwnFoodLiability}_m + \text{GuestFoodLiability}_m\right) \equiv \text{EligibleFoodExpensePaisa} \quad (\text{discrepancy} = 0\text{ paisa})$$
  Checked via both `accounting.test.ts` (`10000` paisa / 3 shares -> `3333 + 3333 + 3334`) and `qaSecurityReliabilityPhase9.test.tsx` (`50003` paisa odd total across 4 members + guest stay).

### C. Member Liability & Balance Formula
For each member $m$ in month $M$:
$$\text{TotalLiability}_m = \text{OwnFoodLiability}_m + \text{GuestFoodLiability}_m + \text{HouseholdLiability}_m$$
$$\text{NetBalance}_m = \text{OpeningCredit}_m + \text{Deposits}_m + \text{ApprovedPersonalExpenseCredit}_m + \text{SettlementsToFund}_m - \text{TotalLiability}_m - \text{ReimbursementsPaid}_m - \text{SettlementsFromFund}_m$$

- Positive `NetBalance` -> **Fund owes member** (surplus / unpaid personal advance).
- Negative `NetBalance` -> **Member owes Central Fund**.
- Zero `NetBalance` -> **Settled**.

---

## 2. Verified Financial Test Scenarios (100% Covered by Passing Tests)

| Financial Scenario | Verification Result | Test Reference |
| --- | --- | --- |
| Zero-deposit consumer (consumes meals with `৳0` deposit) | Negative balance accurately computed; carried forward cleanly on month close. | `accounting.test.ts`, `accountingAndDashboardPhase7.test.tsx` |
| Over-depositing member (`deposit > liability`) | Positive surplus balance (`Fund owes member`); preserved or settled via `fund_to_member`. | `accounting.test.ts`, `accountingAndDashboardPhase7.test.tsx` |
| Member hosts single & multi-day guests | Guest meals add to `totalMealUnitsMilli`, affect `liveMillRatePaisa`, remain distinguishable from member meals, and charge `guestFoodLiabilityPaisa` to `host_member_id`. | `mealsAndGuests.test.tsx`, `qaSecurityReliabilityPhase9.test.tsx` |
| Personal market expense vs reimbursement | Approved personal expense creates `personal_expense_credit` (+member balance, 0 fund change); later `payReimbursement` creates fund outflow and reduces member payable credit equally. | `financePhase6.test.tsx`, `qaSecurityReliabilityPhase9.test.tsx` |
| Premature reversal of reimbursed personal expense | **Blocked** (`Reverse the reimbursement payout first`) in `0009` SQL & `LocalMessRepository`; reversing payout first then expense succeeds with 0 net artifact. | `qaSecurityReliabilityPhase9.test.tsx` |
| Historical correction of deposit / expense | Original record is preserved + reversed with mandatory reason & ledger offsetting entry; replacement links via `supersedes_*_id`. | `financePhase6.test.tsx`, `qaSecurityReliabilityPhase9.test.tsx` |
| Zero-meal month handling | When `totalMealUnitsMilli == 0`, `liveMillRatePaisa == 0` (no divide-by-zero); unallocated food expense flagged cleanly (`hasZeroMeals = true`), and SQL `rpc_close_month` refuses close with unallocated food cost. | `accounting.test.ts`, `qaSecurityReliabilityPhase9.test.tsx` |
| Concurrent / duplicate submissions | 10 simultaneous calls sharing an `idempotency_key` produce exactly **1** financial record. | `qaSecurityReliabilityPhase9.test.tsx` |
| Month close & multi-month carry-forward | `closeMonth` locks month (`status = 'closed'`), blocks subsequent retroactive edits, sets next month `fund_opening_balance_paisa`, and carries every member's `netBalancePaisa` into next month's `opening_credit_paisa`. | `accountingAndDashboardPhase7.test.tsx`, `qaSecurityReliabilityPhase9.test.tsx` |
| Central Fund intermediary settlement | Post-close settlement (`member_to_fund` / `fund_to_member`) moves member balance to `0` and updates Central Fund cash symmetrically. | `accountingAndDashboardPhase7.test.tsx`, `qaSecurityReliabilityPhase9.test.tsx` |

---

## 3. SQL vs TypeScript Engine Parity Check

During Phase 09, a discrepancy was caught in `0007_phase7_closing_settlements.sql` where PL/pgSQL integer division dropped modulo paisa on `rpc_close_month`. Migration `0009_phase9_audit_hardening.sql` resolves this parity gap by implementing exact Largest-Remainder Hamilton allocation in PostgreSQL for food costs (`own` + `guest`) and both `equal_active` and `meal_proportional` household rules.
