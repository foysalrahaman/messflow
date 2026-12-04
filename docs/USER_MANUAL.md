# MESSFLOW — Mess User Manual

Welcome to **MESSFLOW**, the shared apartment meal & multi-ledger accounting system for **Sabbir, Niyam, Mariful, and Arafat**.

---

## 1. User Roles & Permissions
- **Admin (`Sabbir`):** Full control — manage members & roles, configure accounting rules & meal unit weights, record/approve/reverse finances, close months, trigger Google Sheets exports, view audit logs, download JSON backups.
- **Manager:** Operational finances — manage daily meals & guest stays, record deposits & fund/personal expenses, approve member-submitted expenses, pay reimbursements, record settlements, export reports.
- **Member (`Niyam`, `Mariful`, `Arafat`):** Toggle own daily meals (when `member_self_meal_edit` is enabled), log own guest meals, submit personal/fund expenses for Manager/Admin approval, view personal ledger and mess dashboards.
- **Viewer:** Read-only access to dashboards, meals, and reports.

---

## 2. Daily Workflows

### A. Recording Daily Meals (`/meals`)
1. Choose the calendar date at the top selector (verified weekday & exact month days automatically handled).
2. Click any member's **Breakfast**, **Lunch**, or **Dinner** toggle pill — saves atomically.
3. Use **All Meals** or **No Meals** quick buttons per member to fill/clear an entire day in one click.

### B. Guest Meals & Multi-Day Stays (`/guests`)
1. Click **Log Guest Meal** (single slot) or **Multi-Day Stay** (date range across Breakfast/Lunch/Dinner slots).
2. Select **Host Member** (whose food liability will be billed for the guest) and guest label (e.g., *"Rahim (Cousin)"*).
3. Guest meals increase total monthly meal units (lowering/adjusting Live Mill Rate accurately) while keeping guest records visually separate from permanent member meals. Mistakes can be **Corrected** or **Voided** (never deleted silently) while the month is open.

### C. Member Deposits & Central Fund (`/deposits`, `/fund`)
1. Record member cash/bKash/Nagad/bank deposits in **Deposits -> Record Deposit** with optional slip reference code & note.
2. Deposits immediately increase both **Central Fund Cash** and the member's **Credit Balance**.
3. If an entry was entered wrongly, use **Correct** (atomically reverses the old deposit with audit trail and links a clean replacement) or **Reverse** (with mandatory reason).

### D. Bazar (Food) vs Household Expenses & Personal Payments (`/expenses`)
- **Food / Market (`food_market`):** Automatically enters the **Live Mill Rate** pool (`Total Eligible Food Cost / Total Monthly Meal Units`).
- **Household / Utilities / Cleaning / Maintenance / Other:** Split across active members (`Equal Split` by default, or `Meal-Proportional` if configured).
- **Paid from Central Fund:** Immediately reduces Central Fund cash once approved.
- **Paid Personally by Member:** Adds **Reimbursement Payable Credit** to that member without faking a deposit or deducting Central Fund cash until the fund manager clicks **Pay Reimbursement** inside **Central Fund** or **Expenses**. *(If reversing a personally-paid expense that was already reimbursed, reverse the reimbursement payout first.)*

---

## 3. End-of-Month Closing & Settlement (`/settlements`, `/history`)
1. Ensure zero `pending` expenses remain for the month.
2. Admin opens **Monthly Settlement** and reviews **Live Mill Rate**, **Own Food Liability**, **Guest Food Liability**, **Household Split**, and net position:
   - **Member Owes Fund** (negative balance)
   - **Fund Owes Member** (positive balance)
   - **Settled** (`৳ 0.00`)
3. Click **Close Month & Carry Forward Balances**:
   - Locks that month against further retroactive edits.
   - Creates the next accounting month with exact **Fund Opening Cash** and every member's carried **Opening Credit/Debt**.
4. When roommates pay or collect carried balances via cash/bKash, record **Settlement Transfer** (`Member -> Central Fund` or `Central Fund -> Member`) in the open month so balances zero out accurately.
