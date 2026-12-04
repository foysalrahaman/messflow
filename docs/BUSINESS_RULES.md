# MESSFLOW — Business Rules & Accounting Edge Cases

**Document Version:** 1.0 (Phase 01 — Business Analysis)  
**Date:** 2026-12-05

---

## 1. User Roles & Permission Matrix

| Capability | Admin (Mess Manager) | Manager (Co-Manager) | Member | Viewer (Read-Only) |
|---|---|---|---|---|
| View Dashboard, Meals, Fund & Reports | Yes | Yes | Yes | Yes |
| Toggle own Breakfast / Lunch / Dinner | Yes | Yes | Configurable *(Open Decision #4)* | No |
| Toggle other members' meals | Yes | Yes | Configurable *(Open Decision #4)* | No |
| Add temporary guest meal (own host) | Yes | Yes | Configurable *(Open Decision #4)* | No |
| Add / void guest meal for any member | Yes | Yes | No | No |
| Record member deposit / reverse deposit | Yes | Yes | No | No |
| Record Central Fund expense | Yes | Yes | Configurable *(Open Decision #3)* | No |
| Log personal out-of-pocket expense | Yes | Yes | Yes *(Approval rule: Open Decision #3)* | No |
| Approve / reject pending expenses | Yes | Yes | No | No |
| Pay reimbursement from Central Fund | Yes | Yes | No | No |
| Reverse deposit / expense / payout | Yes | Yes (with reason) | No | No |
| Add / edit / deactivate / delete member | Yes | No | No | No |
| Close month / unlock or post adjustment | Yes | No | No | No |
| Record Central Fund settlement transfer | Yes | Yes | No | No |
| Change accounting rules / trigger Sheets sync | Yes | No | No | No |
| View Audit Logs | Yes | Yes | Own/summary only | No |

---

## 2. Core Accounting Rules

### BR-01: Monetary & Unit Precision
1. All monetary amounts are stored as **signed 64-bit integer `paisa`** (`1 BDT = 100 paisa`).
2. User inputs in `BDT` (up to 2 decimal places) are parsed strictly via string manipulation—never `parseFloat(x) * 100`.
3. Display format uses Bangladeshi Taka (`৳1,436.00`, `-৳5.60`) with `tabular-nums`.
4. Meal quantities are stored as integer **milli-units** (`1.0` meal = `1000`, `0.5` meal = `500`), enabling exact weighted or fractional meal rules with zero float drift.

### BR-02: Meal & Guest Attribution
1. Each regular member has at most one row per `(member_id, meal_date, meal_slot)` for `breakfast`, `lunch`, and `dinner`.
2. Guest meals are stored separately in `guest_meal_entries` linked to a valid `host_member_id`.
3. Guests **never** appear in the permanent `members` table automatically.
4. `Total Meal Units = Sum(Active Regular Meal Units) + Sum(Non-Voided Guest Meal Units)`.

### BR-03: Central Mess Fund Cash Flow
$$\text{Fund Balance} = \text{Opening Balance} + \text{Deposits} + \text{Other Income} - \text{Fund-Paid Expenses} - \text{Reimbursements Paid}$$
- Member deposits **always** increase Central Fund cash and the member's financial credit simultaneously.
- Central Fund expenses **immediately** reduce Central Fund cash and do not alter any member's deposit credit.
- Personal out-of-pocket expenses **do not** touch Central Fund cash when incurred; they create a **reimbursement credit** for the paying member.
- Paying a reimbursement reduces Central Fund cash and reduces the member's unpaid reimbursement credit by the exact same amount—preventing double counting.

### BR-04: Expense Classification & Allocation
1. `Food / Market` expenses are `food_eligible = true` and enter the **Live Mill Rate** pool.
2. `Household essentials`, `Utilities`, `Cleaning`, `Maintenance`, and `Other` are non-food expenses (`food_eligible = false`) allocated by the configured household rule *(Open Decision #2)*.

### BR-05: Live Mill Rate & Member Balance Equations
$$\text{Live Mill Rate} = \begin{cases} \dfrac{\text{Eligible Food Expenses}}{\text{Total Meal Units}} & \text{if } \text{Total Meal Units} > 0 \\ 0 & \text{if } \text{Total Meal Units} = 0 \end{cases}$$

$$\text{Member Food Liability}_m = \text{Own Meal Units}_m \times \text{Live Mill Rate} + \text{Hosted Guest Units}_m \times \text{Live Mill Rate}$$

$$\text{Member Total Liability}_m = \text{Food Liability}_m + \text{Allocated Household Expenses}_m + \text{Other Assigned Charges}_m$$

$$\text{Member Net Balance}_m = \text{Opening Credit}_m + \text{Deposits}_m + \text{Approved Reimbursement Credits}_m - \text{Total Liability}_m - \text{Reimbursements Paid}_m$$

- `Net Balance > 0` → Member is owed money by the Central Fund (`Receive from Fund`).
- `Net Balance < 0` → Member owes money to the Central Fund (`Pay to Fund`).
- `Net Balance = 0` → Settled.

### BR-06: Immutability & Reversals
- Ledger rows (`fund_ledger_entries`, `member_ledger_entries`), `monthly_closings`, and `audit_logs` are **append-only** (updates/deletes blocked at database trigger and RLS levels).
- Mistakes in open months are corrected via **explicit Reversal** (requiring a mandatory reason), posting an inverse entry and marking the original document `reversed`.
- Mistakes discovered after a month is closed are corrected via an **Authorized Post-Close Adjustment** entry referencing the closed period, never by silently editing closed history.

---

## 3. Accounting Edge Cases & Safeguards

| Edge Case | Risk | Required System Behavior |
|---|---|---|
| **1. Zero meals with food expenses > 0** | Division by zero (`#DIV/0!`) or lost food expense. | Return `Live Mill Rate = ৳0.00` with `No meals logged yet` badge; preserve food expense in pool; warn admin before month close. |
| **2. Paisa rounding remainder (e.g., ৳100.00 ÷ 3 meals)** | `33.33 × 3 = 99.99` loses `1` paisa; member balances fail to reconcile with Central Fund. | Use deterministic **Largest Remainder (Hamilton)** allocation on integer paisa *(Open Decision #5)* so `sum(member liabilities) === exact total expense`. |
| **3. Personal expense paid out-of-pocket, then reimbursed later** | Double counting as both deposit + reimbursement credit, or misstating fund cash. | Personal expense creates `personal_expense_credit` only; later payout creates `reimbursement_payout` (outflow from Fund, debit on Member). Enforce `payout <= unpaid reimbursement credit`. |
| **4. Reversal of a personal expense after partial/full reimbursement** | Member ends up over-reimbursed. | Block or adjust cleanly: check unpaid reimbursement vs. net balance and record reversal with clear warning/audit trail. |
| **5. Double-click or retry on deposit/expense submit** | Duplicate financial transaction. | Every financial mutation requires a client-generated `idempotency_key` (`UNIQUE` in PostgreSQL) that returns the original record on retry. |
| **6. February 28/29, 30/31-day months & leap years** | Missing day 31 (as occurred in `JUL2026` & `August2026` sheet) or invalid Feb 29. | Dynamically derive `start_date` and `(start_date + 1 month - 1 day)` in calendar engine and PostgreSQL. |
| **7. Mid-month member join or deactivation** | New/departed member wrongly charged equal share of utilities or meals from days before joining. | Filter active status by month/date and support pro-rated or explicit member inclusion *(tied to Open Decision #2 & #7)*. |
| **8. Unsettled balances across month boundary** | Balances silently reset to `0` on the 1st of the new month. | Closing a month creates an immutable snapshot and carries every member's ending net balance and fund closing balance into the next month's opening balances. |
| **9. Guest stays multiple days across month boundary (e.g., Jul 31 – Aug 2)** | July 31 guest meal counted in August or omitted. | Multi-day guest entry creates discrete per-date rows anchored to each date's respective accounting month (`2026-07` vs. `2026-08`). |
| **10. Attempting to delete a member with history** | Foreign key failure or orphaned financial rows. | Database trigger + UI guard block permanent deletion and guide admin to mark the member `Inactive`. |
| **11. Editing a closed month** | Retroactive tampering with settled figures. | Triggers reject direct edits to closed months; only Admin can post an audited adjustment entry. |
| **12. Direct P2P transfer vs. Central Fund settlement** | Unrecorded side payments break Central Fund balance. | All settlements must record `member_to_fund` or `fund_to_member` movements through the Central Fund ledger. |
