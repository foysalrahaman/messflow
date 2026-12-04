# MESSFLOW — User Flows & Journeys

**Document Version:** 1.0 (Phase 01 — Product Discovery)  
**Date:** 2026-12-05

---

## Flow 1: First-Time Onboarding & Member Linking
1. Database initializes with seeded members: **Sabbir**, **Niyam**, **Mariful**, **Arafat**.
2. Admin signs up / logs in via Supabase Auth; email links to Sabbir's `Admin` profile.
3. Admin adds email addresses for Niyam, Mariful, and Arafat in **Members**.
4. Each roommate signs up with their email → system automatically claims their linked member record and applies their role permissions.

---

## Flow 2: Daily Meal Marking & Quick Actions
1. User opens **Daily Meals** (defaults to current calendar month and highlights today's row).
2. For any open date, authorized user clicks **B / L / D** toggles for a member, or clicks **All Meals** / **No Meals** quick action.
3. System sends atomic upsert (`UNIQUE(member_id, meal_date, meal_slot)`), shows saving → saved indicator, writes an audit log entry, and immediately refreshes **Total Meal Units** and **Live Mill Rate**.
4. On closed historical months, the grid renders in **read-only mode** with a clear closed-month banner.

---

## Flow 3: Temporary Guest Meal Hosting (Single or Multi-Day)
1. User navigates to **Guest Meals** and clicks **+ Log Guest Meal**.
2. Enters: Guest Name/Label (e.g., *"Rakib (Cousin)"*), Host Member (e.g., *Sabbir*), Date or Date Range (e.g., *Dec 10 – Dec 12*), Meal Slot(s), Meal Units per slot, and optional Notes.
3. System creates one guest meal record per `(date, slot)` under the respective month (`open` months only).
4. Guest units immediately join **Total Meal Units** and appear separately under **Sabbir's Hosted Guest Liability**—without creating a permanent member.
5. If entered in error while the month is open, Admin/Manager can **Void** the entry with a mandatory reason.

---

## Flow 4: Member Deposit & Reversal
1. Admin/Manager navigates to **Deposits** (or clicks quick action **+ Record Deposit**).
2. Selects Member, enters Amount (`BDT`), Date & Time, Payment Method (`Cash`, `bKash`, `Nagad`, `Bank`, `Other`), and optional Reference/Note.
3. System generates a unique `Transaction ID` (`DEP-YYYYMM-XXXXXX`) and `idempotency_key`, then atomically:
   - Saves the deposit record,
   - Credits **Central Mess Fund** (`+amount`),
   - Credits **Member Ledger** (`+amount`).
4. If an entry was mistaken, Admin/Manager clicks **Reverse** and enters a mandatory Reason → system marks original row `Reversed` and posts inverse entries to both ledgers.

---

## Flow 5: Expense Entry (Central Fund vs. Personal Out-of-Pocket) & Reimbursement
1. User opens **Expenses** and clicks **+ Record Expense**.
2. Enters Amount (`BDT`), Date, Category (`Food / Market` or non-food household/utilities/cleaning/maintenance/other), Description/Itemized Note, and optional Receipt Attachment.
3. Selects **Payment Source**:
   - **Paid from Central Mess Fund:** Deducts Central Fund cash (`-amount`) upon approval.
   - **Paid Personally by Member:** Selects payer → creates an **Unpaid Reimbursement Credit** (`+amount`) for that member without touching Central Fund cash and without creating a fake deposit.
4. When Central Fund reimburses that member later, Admin/Manager clicks **Pay Reimbursement** on the outstanding balance card:
   - System validates `payout <= unpaid reimbursement credit`,
   - Deducts Central Fund cash (`-amount`),
   - Marks reimbursement paid (`reimbursements_paid += amount`), keeping member net balance exact.

---

## Flow 6: Member Management & Safe Deletion Policy
1. Admin opens **Members** to view Active/Inactive members or add a new permanent roommate.
2. Clicking a member opens **Member Detail** with 4 tabs: Financial Ledger, Meal History, Deposit History, and Guests & Personal Expenses.
3. If a roommate leaves the mess, Admin clicks **Deactivate** (sets `is_active = false`, `left_on = date`)—all historical meals and balances remain intact.
4. If Admin clicks **Delete** on a member with any historical records, the system blocks deletion, displays exact dependency counts, and prompts to **Mark Inactive Instead**. Only brand-new unused records with zero dependencies can be permanently deleted.

---

## Flow 7: Monthly Closing, Balance Carryover & Central Fund Settlement
1. At month end, Admin opens **Settlements & Closing** and reviews the Pre-Close Checklist (meal count check, pending expense check, unpaid reimbursement summary, exact paisa preview).
2. Admin clicks **Close Month & Lock Records** and confirms.
3. System atomically:
   - Computes final meal rate, Hamilton-allocated food & household liabilities, and each member's final net balance,
   - Freezes `monthly_closings` and `monthly_member_snapshots`,
   - Locks the closed month against direct edits,
   - Seeds the next calendar month's opening fund balance and member opening balances from unsettled amounts.
4. Settlement panel lists exact instructions:
   - **Pay to Central Fund** (`Net Balance < 0`)
   - **Receive from Central Fund** (`Net Balance > 0`)
   - **Settled** (`Net Balance = 0`)
5. As members pay or receive settlement money via Central Fund, Admin records **Settlement Payments** (`member_to_fund` / `fund_to_member`), updating balances cleanly.

---

## Flow 8: Post-Close Authorized Correction
1. If a mistake is discovered in an already-closed month, Admin opens the closed month's **Settlements** view and clicks **Post Authorized Adjustment**.
2. Enters target member, signed adjustment amount, and mandatory audit reason.
3. System preserves the frozen historical snapshot untouched and posts an audited compensating adjustment entry referencing the closed month.

---

## Flow 9: Reports & Google Sheets Synchronization
1. Any member can view/print monthly financial statements or download CSV exports from **Reports**.
2. Admin configures a dedicated **reporting Google Sheet ID** in **Settings** (never overwriting the original legacy sheet).
3. Clicking **Sync to Google Sheets** invokes the server-side API (Service Account) to write structured monthly tabs (Summary, Meals, Guests, Expenses, Deposits, Member Balances) and logs sync status in `sheets_sync_logs`.
