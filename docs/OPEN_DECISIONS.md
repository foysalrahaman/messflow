# MESSFLOW — Open Business Decisions Requiring Approval

**Document Version:** 1.0 (Phase 01 — Product Discovery)  
**Date:** 2026-12-05

The Master Project Instruction specifies core accounting requirements, while leaving the policy choices below open. **No silent assumptions will be baked in without your confirmation.** Please review and confirm your preferred option for each item.

---

## Decision 1: Meal Slot Weighting (Breakfast / Lunch / Dinner)
- **Option A (Equal Units — `1.0 / 1.0 / 1.0`):** Every active Breakfast, Lunch, and Dinner counts as `1` full meal unit.
- **Option B (Weighted Breakfast — e.g., `0.5 / 1.0 / 1.0`):** Breakfast counts as `0.5` unit while Lunch and Dinner count as `1.0` unit each.
- **Option C (Configurable in Settings, default `1.0 / 1.0 / 1.0`):** Store weights in `mess_settings` so Admin can adjust per apartment preference without code changes.
> **Question:** Which default meal weighting should MESSFLOW use?

---

## Decision 2: Default Household Expense Allocation Rule
*(Applies to `Household essentials`, `Utilities`, `Cleaning`, `Maintenance`, and `Other`)*
- **Option A (Equal Split Across Active Members):** Divides each non-food expense equally among active members for that month (with optional per-expense custom override).
- **Option B (Proportional to Meal Units):** Splits non-food expenses in proportion to each member's total meal units.
- **Option C (Per-Category / Per-Expense Rule, default Equal Split):** Default to Equal Split across active members, with a dropdown per expense to choose Equal, Meal-Proportional, or Custom Member Split.
> **Question:** Which default allocation rule should apply to non-food expenses?

---

## Decision 3: Expense Recording & Approval Workflow
- **Option A (Admin/Manager Direct + Member Pending Approval):** Admin/Manager expenses post immediately (`approved`); regular Member expenses enter as `pending` until Admin/Manager approves.
- **Option B (All Members Post Immediately):** Any active member can record expenses immediately, with Admin/Manager retaining reversal/audit control.
- **Option C (Admin/Manager Only):** Only Admin/Manager can record expenses.
> **Question:** Should regular Members be allowed to submit expenses (and if so, with or without approval)?

---

## Decision 4: Member Self-Service Meal Toggling & Cutoff Time
- **Option A (Self-Service Own Meals Only):** Regular members can toggle only their own Breakfast/Lunch/Dinner; Admin/Manager can edit anyone's meals.
- **Option B (Admin/Manager Only):** Only Admin/Manager updates the daily meal sheet.
- **Option C (Open Collaborative Sheet):** All active members can toggle any member's meals (with audit logging).
- **Optional Daily Cutoff:** Should there be a daily cutoff time (e.g., 9:00 AM for lunch, or none) after which only Admin/Manager can toggle today's meals?
> **Question:** Who should be allowed to toggle daily meals, and do you want a cutoff time?

---

## Decision 5: Paisa Rounding & Remainder Policy
When `Eligible Food Expenses` or `Household Expenses` do not divide evenly into integer `paisa` (e.g., `৳100.00 ÷ 3` leaves `1` extra paisa):
- **Option A (Largest Remainder / Hamilton Method):** Assigns leftover `1` paisa increments to members with the largest fractional remainders so `sum(member liabilities) === exact total expense` (`0` paisa discrepancy).
- **Option B (Round Half-Up per Member):** Rounds each member independently to nearest paisa, leaving small `1–3` paisa rounding variance in Central Fund.
> **Question:** Do you approve using the Largest Remainder (Hamilton) method so member totals reconcile to the exact paisa?

---

## Decision 6: Historical Google Sheet Migration (`JUL2026` & `August2026`)
We inspected your existing sheet (`JUL2026`: `79` meals, `৳2,595`; `August2026`: `30` meals, `৳1,436`). Notice the sheet has:
- Missing 31st-day rows in two `SUM` formulas (`D33`, `K33`),
- Out-of-pocket expenses entered identically as both Expense and Deposit,
- Hardcoded balance cells (`August2026`: Sabbir `+৳5.60`, Niyam `-৳5.60`; `JUL2026`: Sabbir `-৳8.99`, Mariful `-৳0.57`, Niyam `+৳9.56`),
- Mixed food and household items (`vim`, `পলিথিন`) in expense comments.

- **Option A (Import `JUL2026` & `August2026` as Closed Historical Months):** Build a non-destructive import script that fixes the 31st-day omissions, separates pure deposits vs. personal-paid expenses, and marks `August2026` ending balances as either **Settled** or **Carried Forward**.
- **Option B (Start Fresh on Current Month):** Begin clean in MESSFLOW from the current month (e.g., December 2026) with `৳0.00` or user-entered opening balances, keeping the Google Sheet purely as read-only archive.
> **Question:** Do you want `JUL2026` and `August2026` migrated into MESSFLOW (and if so, were their small ending balances settled or should they carry forward)? Are there September–November 2026 records elsewhere?

---

## Decision 7: Mid-Month Member Join / Exit & Household Split
- **Question:** If a new member joins mid-month (e.g., on the 15th) or a member becomes inactive mid-month, should they pay a **full month's** equal share of household/utility expenses, or be **excluded / pro-rated** based on active days?

---

## Decision 8: Google Sheets Integration Direction & Target Sheet
- **Option A (One-Way Automated/On-Demand Sync to a New Reporting Sheet):** PostgreSQL is the sole source of truth; MESSFLOW exports clean monthly tabs to a **separate reporting Google Sheet** (keeping your original spreadsheet 100% untouched).
- **Option B (One-Way Sync to New Tabs Inside Existing Spreadsheet):** Write new `MESSFLOW_*` tabs into a copy/shared sheet while keeping `JUL2026` / `August2026` untouched.
> **Question:** Confirm whether you prefer a dedicated new reporting Google Sheet (recommended for safety) and whether sync runs on-demand (button click) or scheduled + on-close.

---

## Decision 9: Language & UI Localization
- **Option A (English UI with `৳` / BDT formatting)**
- **Option B (Bilingual English + Bengali labels)**
> **Question:** Should the UI be English-only (with `৳` / BDT currency) or bilingual English/Bengali?
