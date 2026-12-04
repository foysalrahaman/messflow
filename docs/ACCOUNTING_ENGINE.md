# MESSFLOW — Accounting Engine & Sample Verification (Phase 02)

**Role:** Senior Financial Systems Architect  
**Date:** 2026-12-05  
**Monetary Unit:** Integer Bangladeshi Taka `paisa` (`100 paisa = ৳1.00`)  
**Meal Unit:** Integer `milli-units` (`1000 milli-units = 1.000 meal`)

---

## 1. Core Equations & Deterministic Arithmetic

### 1.1 Meal Consumption
$$\text{Total Meal Units} = \sum \text{Active Regular Meal Units} + \sum \text{Non-Voided Guest Meal Units}$$

### 1.2 Live Mill Rate (Zero-Meal Safe)
$$\text{Live Mill Rate (paisa/meal)} = \begin{cases} \text{round}\!\left(\dfrac{\text{Eligible Food Expenses (paisa)} \times 1000}{\text{Total Meal Units (milli)}}\right) & \text{if Total Meal Units} > 0 \\ 0 & \text{if Total Meal Units} = 0 \end{cases}$$

### 1.3 Deterministic Hamilton (Largest-Remainder) Allocation
To prevent `1–3` paisa rounding loss when dividing `Total Food Expense` or `Total Household Expense`, liabilities are **never** computed by multiplying a rounded floating-point mill rate:
1. For each liability bucket $k$ (e.g., `Sabbir:own`, `Sabbir:guest`, `Niyam:own`, …) with weight $w_k$ out of total weight $W = \sum w_k > 0$:
   - Base share: $q_k = \lfloor (\text{TotalExpensePaisa} \times w_k) / W \rfloor$
   - Exact remainder numerator: $r_k = (\text{TotalExpensePaisa} \times w_k) \bmod W$
2. Remainder pool: $R = \text{TotalExpensePaisa} - \sum q_k$ ($0 \le R < N$).
3. Sort buckets descending by $(r_k, \text{bucket\_key})$ and add `1` paisa to the top $R$ buckets.
4. **Guarantee:** $\sum_k \text{Allocated}_k \equiv \text{TotalExpensePaisa}$ to the exact `1` paisa.

### 1.4 Central Fund & Member Net Balance Equations
$$\text{Central Fund Balance} = \text{Fund Opening} + \text{Deposits} + \text{Other Income} - \text{Fund-Paid Expenses} - \text{Reimbursements Paid}$$

$$\text{Member Total Liability}_m = \text{Own Food}_m + \text{Hosted Guest Food}_m + \text{Household Share}_m + \text{Other Charges}_m$$

$$\text{Member Net Balance}_m = \text{Opening Credit}_m + \text{Deposits}_m + \text{Approved Reimb. Credits}_m - \text{Total Liability}_m - \text{Reimbursements Paid}_m$$

### 1.5 Fundamental Conservation Invariant
When initial fund equity matches initial member openings and all expenses are allocated (`Total Meal Units > 0` when food expenses exist):
$$\sum_{m} \text{Member Net Balance}_m + \text{Unallocated Other Income} = \text{Central Fund Balance}$$
When `Total Meal Units = 0` while `Eligible Food Expenses > 0` (pre-meal state):
$$\sum_{m} \text{Member Net Balance}_m - \text{Unallocated Food Expense} + \text{Unallocated Other Income} = \text{Central Fund Balance}$$

---

## 2. Verified Sample Calculations (`Sabbir`, `Niyam`, `Mariful`, `Arafat`)

### Baseline Month (Covers Cases 1, 2, 3, 4, and 5 Together)
**Inputs for Month `2026-12` (`Fund Opening = ৳0.00`, `Member Openings = ৳0.00`):**
- **Deposits:** Sabbir `৳2,000.00` (`200,000p`), Niyam `৳1,500.00` (`150,000p`), Mariful `৳500.00` (`50,000p`), **Arafat `৳0.00` (`0p`)**. Total Deposits = **`৳4,000.00`** (`400,000p`).
- **Meals Consumed:**
  - Sabbir: `10` own meals (`10,000m`) + hosts guest `"Tanvir"` across **3 days** (`2` meals/day = `6` guest meals = `6,000m`) → **Cases 3 & 4**
  - Niyam: `10` own meals (`10,000m`), `0` guest
  - Mariful: `5` own meals (`5,000m`), `0` guest
  - Arafat: `10` own meals (`10,000m`), `0` guest → **Case 1 (0 deposit + consumes meals)**
  - **Total Meal Units = `41.0` meals (`41,000m`)**.
- **Expenses:**
  - `৳3,100.00` (`310,000p`) `Food / Market` paid from **Central Fund**
  - `৳1,000.00` (`100,000p`) `Food / Market` paid **personally by Niyam** (`approved`) → **Case 5**
  - `৳400.00` (`40,000p`) `Cleaning / Household` paid from **Central Fund** (`equal_active`: `৳100.00` / `10,000p` each)
- **Reimbursement Paid:** Central Fund pays Niyam `৳400.00` (`40,000p`) partial reimbursement (leaving `৳600.00` unpaid reimbursement claim).

**Calculations:**
- `Live Mill Rate` = `৳4,100.00 ÷ 41.0` = **`৳100.00 / meal`** (`10,000p`).
- `Central Fund Balance` = `0 + 400,000 + 0 - (310,000 + 40,000) - 40,000` = **`৳100.00`** (`10,000p`).

| Member | Opening | Deposits | Personal Reimb. Credit | Reimb. Paid | Own Food | Guest Food | Household | Total Liability | **Net Balance** | Status / Case |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|
| **Sabbir** | `৳0.00` | `৳2,000.00` | `৳0.00` | `৳0.00` | `৳1,000.00` | `৳600.00` | `৳100.00` | `৳1,700.00` | **`+৳300.00`** | **Case 2, 3, 4:** Receivable (surplus deposit + multi-day guest) |
| **Niyam** | `৳0.00` | `৳1,500.00` | `৳1,000.00` | `৳400.00` | `৳1,000.00` | `৳0.00` | `৳100.00` | `৳1,100.00` | **`+৳1,000.00`** | **Case 5:** Receivable (`৳600` unpaid reimb + `৳400` deposit surplus) |
| **Mariful** | `৳0.00` | `৳500.00` | `৳0.00` | `৳0.00` | `৳500.00` | `৳0.00` | `৳100.00` | `৳600.00` | **`-৳100.00`** | Owes Fund |
| **Arafat** | `৳0.00` | `৳0.00` | `৳0.00` | `৳0.00` | `৳1,000.00` | `৳0.00` | `৳100.00` | `৳1,100.00` | **`-৳1,100.00`** | **Case 1:** 0 deposit, owes Fund |
| **Total** | `৳0.00` | `৳4,000.00` | `৳1,000.00` | `৳400.00` | `৳3,500.00` | `৳600.00` | `৳400.00` | `৳4,500.00` | **`+৳100.00`** | **Matches Fund Balance (`৳100.00`)** |

---

### Case 6: An Expense Is Corrected (Reversal + Replacement + Hamilton Rounding)
Suppose the `৳3,100.00` fund-paid food expense was actually **`৳3,180.00`** (`318,000p`)—a `৳80.00` correction.
1. Original `EXP-1` (`৳3,100.00`) is marked `is_reversed = true`, posting `fund_expense_reversal` (`inflow`, `+310,000p`).
2. Replacement `EXP-4` (`৳3,180.00`, `supersedes_expense_id = EXP-1`) posts `fund_expense` (`outflow`, `318,000p`).
3. New `Eligible Food Expenses` = `318,000 + 100,000 = 418,000p` (`৳4,180.00`) across `41` meals (`101.951219...` BDT/meal).
4. **Hamilton Allocation (`418,000p` across `[10, 6, 10, 5, 10]`):**
   - `Sabbir:own` (`10`): `101,951p` (`৳1,019.51`) | `Sabbir:guest` (`6`): `61,171p` (`৳611.71`)
   - `Niyam:own` (`10`): `101,951p` (`৳1,019.51`)
   - `Mariful:own` (`5`): `50,976p` (`৳509.76`)
   - `Arafat:own` (`10`): `101,951p` (`৳1,019.51`)
   - **Sum** = `101,951 + 61,171 + 101,951 + 50,976 + 101,951` = **`418,000p`** (`0` paisa lost!).
5. `Fund Balance` = `400,000 - (318,000 + 40,000) - 40,000` = **`+৳20.00`** (`2,000p`).
6. Updated Net Balances: Sabbir `+৳268.78`, Niyam `+৳980.49`, Mariful `-৳109.76`, Arafat `-৳1,119.51` → Sum = `26,878 + 98,049 - 10,976 - 111,951` = **`+2,000p`** (`+৳20.00` = exact Fund Balance!).

---

### Case 7: A Deposit Is Reversed
Suppose Sabbir had deposited `৳2,000.00` (`DEP-1`) plus an accidental duplicate `৳500.00` (`DEP-2`) (`Fund = +৳600.00`, `Sabbir Net = +৳800.00`).
1. Admin reverses `DEP-2` (`৳500.00`) with reason `"Duplicate entry"`.
2. `DEP-2.is_reversed = true`.
3. `fund_transactions` logs `deposit_reversal` (`outflow`, `50,000p`) → Fund Balance drops from `৳600.00` to **`৳100.00`**.
4. `member_ledger` logs `deposit_reversal` (`-50,000p`) → Sabbir Net Balance drops from `+৳800.00` to **`+৳300.00`**.
5. *Overdraft Guard:* If a reversal would push `Fund Balance < 0` because cash was already spent, the RPC either requires explicit admin confirmation or rejects until cash is available.

---

### Cases 8 & 9: Month Closes With Unpaid Balances & New Month Begins With Carried Balances
From the Baseline Month:
- **Month `2026-12` closes** with unpaid balances:
  - `Fund Closing Balance` = **`৳100.00`** (`10,000p`)
  - Sabbir: **`+৳300.00`** (Receive from Fund)
  - Niyam: **`+৳1,000.00`** (Receive from Fund)
  - Mariful: **`-৳100.00`** (Pay to Fund)
  - Arafat: **`-৳1,100.00`** (Pay to Fund)
- **Month `2027-01` begins automatically with carried balances:**
  - `months('2027-01').fund_opening_balance_paisa` = **`10,000p`** (`৳100.00`) + `opening_balance` entry in `fund_transactions`.
  - `month_member_balances`: Sabbir `+30,000p`, Niyam `+100,000p`, Mariful `-10,000p`, Arafat `-110,000p` + `opening_carryover` entries in `member_ledger`.
  - When Arafat settles `৳1,100.00` (`member_to_fund`) and Mariful settles `৳100.00` (`member_to_fund`), Central Fund cash becomes `100 + 1,100 + 100 = ৳1,300.00`, which pays Sabbir `৳300.00` and Niyam `৳1,000.00` (`fund_to_member`), leaving Fund = `৳0.00` and all 4 members = `৳0.00`!

---

### Case 10: Total Meals Equal Zero
Suppose on Dec 1:
- Sabbir deposits `৳1,000.00` (`100,000p`).
- Mess buys `৳500.00` (`50,000p`) of rice/oil from Central Fund (`food_market`).
- `Total Meal Units = 0`.
- **Result:**
  - `Live Mill Rate` = **`৳0.00`** (no `#DIV/0!`, `hasZeroMeals = true`).
  - `Central Fund Balance` = `100,000 - 50,000` = **`৳500.00`** (`50,000p`).
  - `Unallocated Food Expense` = **`৳500.00`** (`50,000p` held in food pool until first meal is logged).
  - Member Net Balances: Sabbir `+৳1,000.00`, others `৳0.00`. Conservation holds: `Sum(Net) - UnallocatedFood = 100,000 - 50,000 = 50,000 = Fund Balance`.
  - As soon as 1 meal is logged, `Live Mill Rate` becomes `৳500.00 / 1 = ৳500.00` and `UnallocatedFood` drops to `0`.

---

### Case 11: Two Transactions Submitted Simultaneously
1. **Scenario A (Double-click / Retry of Same Request):** Two identical `POST` requests arrive concurrently with the same `idempotency_key` (`UUID`). The `UNIQUE (idempotency_key)` constraint + `ON CONFLICT` / pre-check inside the PostgreSQL transaction ensures **exactly one** row is created and the second returns the existing record—zero duplicate ledger entries.
2. **Scenario B (Two Distinct Concurrent Mutations — e.g., Niyam Reimbursement Payout + Sabbir Fund Expense):**
   - Both RPCs acquire `SELECT ... FROM months WHERE id = p_month_id FOR UPDATE` at the start of the transaction.
   - PostgreSQL serializes the two transactions on the month row lock: Transaction A validates Central Fund balance / unpaid reimbursement and commits; Transaction B immediately sees the committed state of Transaction A before validating its own payout/overdraft guard. Zero race conditions or double-spent reimbursements.
