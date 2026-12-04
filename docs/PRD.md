# MESSFLOW — Product Requirements Document (PRD)

**Document Version:** 1.0 (Phase 01 — Product Discovery & Requirements)  
**Date:** 2026-12-05  
**Role:** Senior Product Manager & Business Analyst  
**Status:** Pending User Approval (No coding until open decisions are resolved)

---

## 1. Executive Summary & Product Vision

**MESSFLOW** is a production-grade Mess Management and Financial Accounting web platform designed for shared apartments and messes. Unlike generic spreadsheets or basic CRUD trackers, MESSFLOW enforces **double-check financial integrity across connected ledgers**, exact **integer BDT minor-unit (`paisa`) accounting**, **role-based access control**, **immutable audit trails**, and **non-destructive monthly closings** while remaining effortless for non-technical roommates on desktop, tablet, and mobile devices.

### Core Objectives
1. Eliminate spreadsheet fragility (broken `SUM` ranges, `#DIV/0!` errors, hardcoded overrides, mixed food/household items, and silent overwrites).
2. Track **Breakfast, Lunch, and Dinner** meals per member plus **temporary guest meals** attributed to host members.
3. Separate **Central Mess Fund cash flow** from **member personal balances** and **out-of-pocket reimbursement liabilities**.
4. Compute **Live Mill Rate**, **individual liabilities**, and **monthly settlements** accurately across exact calendar months (including 28/29/30/31 days and leap years).
5. Use **PostgreSQL (Supabase)** as the single transactional source of truth, with **Google Sheets** serving strictly as a controlled reporting/export integration.

---

## 2. Initial Seed Members & Lifecycle Policy

### 2.1 Seed Members
The system must initialize with these four permanent apartment members:
- **Sabbir**
- **Niyam**
- **Mariful**
- **Arafat**

**Non-Destructive Seed Rule:** Migrations, rebuilds, and deployments must never automatically remove, rename, or replace existing members.

### 2.2 Member Deletion & Deactivation Policy
- Members with **any** historical meal, guest, deposit, expense, reimbursement, settlement, or ledger record **cannot be permanently deleted**.
- Historical departures must use **`inactive` status** (preserving all financial and meal history).
- Permanent deletion is allowed **only** for unused member records with zero dependencies, accompanied by a clear explanation when blocked.

---

## 3. Application Modules

| # | Module | Primary Purpose |
|---|---|---|
| 1 | **Authentication & Role Access** | Secure login, member profile linking, and role-based permissions (`Admin`, `Manager`, `Member`, `Viewer`). |
| 2 | **Dashboard** | Live Mill Rate, Central Fund balance, spending & meal summaries, member net balances, recent transactions, and monthly/mill-rate trends. |
| 3 | **Daily Meal Management** | Clean daily/monthly table for Breakfast, Lunch, and Dinner toggles, `All Meals` / `No Meals` quick actions, safe auto-save, and historical date support. |
| 4 | **Guest Meal Management** | Temporary guest meal logging (single or multi-day) with host attribution, meal units, notes, and separate reporting visibility. |
| 5 | **Member Management** | Add/edit members, activate/inactivate status, safe deletion guard, and per-member financial, meal, and deposit history views. |
| 6 | **Central Mess Fund & Deposits** | Track fund opening balance, member deposits (with Transaction ID & method), other income, fund-paid expenses, reimbursement payouts, and current fund cash balance. |
| 7 | **Expense & Reimbursement Management** | Categorized expenses (`Food / Market`, `Household essentials`, `Utilities`, `Cleaning`, `Maintenance`, `Other`), optional receipts, Central Fund vs. Personal out-of-pocket tracking, and reimbursement payout workflow. |
| 8 | **Accounting & Ledger Engine** | Connected Meal, Member, Fund, and Settlement ledgers using integer `paisa` arithmetic and deterministic rounding. |
| 9 | **Monthly Closing & Settlements** | Dynamic calendar month switching, snapshot locking at month close, carryover of unsettled balances, Central Fund settlement instructions, and audited post-close adjustments. |
| 10 | **Reports, Analytics & Google Sheets Sync** | Printable/CSV monthly statements, spending/mill-rate analytics, and controlled one-way synchronization to Google Sheets (without overwriting the legacy spreadsheet). |
| 11 | **Settings, Audit Log & Backups** | Configurable mess rules, immutable audit trail viewer, backup export, and restoration documentation. |

---

## 4. Functional Requirements

### FR-01: Daily Meal Management
- **FR-01.1:** Each regular member has three daily meal slots: **Breakfast**, **Lunch**, and **Dinner**.
- **FR-01.2:** Clean daily matrix/table allowing one-click meal activation/deactivation.
- **FR-01.3:** Quick actions per member/day: **All Meals** and **No Meals**.
- **FR-01.4:** Safe auto-save with clear saving/saved/error feedback and duplicate-entry prevention (`UNIQUE(member_id, meal_date, meal_slot)`).
- **FR-01.5:** Authorized edits for historical open dates; closed months require authorized adjustment workflows.
- **FR-01.6:** Display daily meal totals and monthly per-member + mess totals.

### FR-02: Guest Meal Management
- **FR-02.1:** Guests are temporary entries and must never auto-create permanent members.
- **FR-02.2:** Required fields: Guest name/label, Host member, Meal date, Meal slot (`Breakfast`/`Lunch`/`Dinner`), Meal units, Optional notes.
- **FR-02.3:** Support multiple guests on the same day and multi-day stays.
- **FR-02.4:** Guest meal units count toward **Total Meal Units** (and therefore Live Mill Rate) and are charged to the **Host Member**'s food liability.
- **FR-02.5:** Guest meals remain separately identifiable in dashboards, member statements, and monthly reports, even after the guest departs.

### FR-03: Member Management
- **FR-03.1:** Add new members, edit member details, and toggle `active`/`inactive` status.
- **FR-03.2:** Provide per-member drilldown tabs: Financial History, Meal History, Deposit History, and Guest/Personal Expense History.
- **FR-03.3:** Enforce non-destructive deletion policy with clear restriction explanations when dependencies exist.

### FR-04: Central Mess Fund
- **FR-04.1:** All member deposits enter the Central Mess Fund.
- **FR-04.2:** Track: Opening Balance, Total Deposits, Other Income, Fund-Paid Expenses, Reimbursements Paid, and Current Fund Balance.
- **FR-04.3:** Enforce formula:
  `Fund Balance = Opening Balance + Deposits + Other Income - Fund-Paid Expenses - Reimbursements Paid`
- **FR-04.4:** Never conflate sum of member balances with raw Central Fund cash without accounting for unpaid personal reimbursements and other income.

### FR-05: Member Deposits
- **FR-05.1:** Record: Member, Amount (`BDT` in integer `paisa`), Date & Time, Payment Method, Reference/Note, Recorded By, and unique Transaction ID.
- **FR-05.2:** Atomically increase both Central Mess Fund cash and the depositing member's financial credit.
- **FR-05.3:** Corrections/reversals post compensating ledger entries rather than silently overwriting or deleting rows.

### FR-06: Expense & Reimbursement Management
- **FR-06.1:** Support categories: `Food / Market`, `Household essentials`, `Utilities`, `Cleaning`, `Maintenance`, and `Other`.
- **FR-06.2:** Record: Amount, Category, Description/Itemized Note, Date, Payment Source (`Central Fund` vs. `Personal Member`), Person Who Paid (when personal), Recorded By, and Optional Receipt Attachment.
- **FR-06.3:** Food expenses enter the Mill Rate calculation; non-food expenses follow configured household allocation rules.
- **FR-06.4:** Personal out-of-pocket expenses create a **reimbursement liability/credit** for the payer—never a fake deposit—and prevent double counting when reimbursement is paid from the Central Fund.

### FR-07: Accounting Engine
- **FR-07.1:** Maintain four connected ledgers: **Meal Ledger**, **Member Ledger**, **Fund Ledger**, and **Settlement Ledger**.
- **FR-07.2:** Core formulas (all amounts in integer `paisa`):
  - `Total Meal Units = Regular Member Meal Units + Guest Meal Units`
  - `Live Mill Rate = Eligible Food Expenses / Total Meal Units` (guarded against `0` meals)
  - `Member Food Liability = (Own Meal Units × Live Mill Rate) + (Hosted Guest Meal Units × Live Mill Rate)` (with deterministic integer remainder handling)
  - `Member Total Liability = Food Liability + Allocated Household Expenses + Other Assigned Charges`
  - `Member Net Balance = Opening Credit Balance + Deposits + Approved Reimbursement Credits - Total Member Liability - Reimbursements Already Paid`
- **FR-07.3:** Positive net balance = entitled to receive from Central Fund; Negative = owes Central Fund; Zero = settled.

### FR-08: Monthly Management & Calendar Handling
- **FR-08.1:** Compute month lengths, weekdays, leap years, and February `28`/`29` days dynamically; never hardcode `30` or `31`.
- **FR-08.2:** Support month navigation, historical month selection, and independent monthly reports.
- **FR-08.3:** Monthly closing generates an immutable final snapshot, locks historical records against unauthorized edits, carries unsettled balances into the next month, and allows only audited authorized adjustments.

### FR-09: Dashboard
- **FR-09.1:** Display: Current month, prominent Live Mill Rate (with cost trend indicator), Total meal units, Total food expenses, Total household expenses, Total deposits, Current fund balance, Today's meal summary, Member-wise balances, Recent transactions, Monthly spending trend, and Mill rate trend.

### FR-10: Settlement
- **FR-10.1:** At month closing, calculate final balances, list who owes money vs. who is entitled to receive money, and display Central Fund settlement instructions (including guest meal liabilities, household splits, and prior carried-over balances).
- **FR-10.2:** Central Fund acts as the settlement intermediary (no invented direct member-to-member P2P transfers outside the fund model).

### FR-11: Google Sheets Integration
- **FR-11.1:** PostgreSQL remains the sole transactional source of truth.
- **FR-11.2:** Export/sync monthly summaries and ledgers to Google Sheets via server-side API without modifying or overwriting the user's original spreadsheet.

---

## 5. Existing Google Sheet Audit & Conflicts Analysis

An inspection of the user's publicly readable Google Sheet (`1wbkwesaXXScHy5wb9OyQPLgWKzAWwasZ_EVi1pTiea0`) revealed three tabs (`JUL2026`, `August2026`, `Copy of August2026`) and cell comments.

### Observed Sheet Data
- **`JUL2026` (`2026-07-01` – `2026-07-31`):** `79` total meals (Sabbir `33`, Arafat `0`, Mariful `16`, Niyam `30`), `2,595` BDT total expense, mill rate `32.84810127` BDT, `2,595` BDT total deposits, ending fund balance `0`.
- **`August2026` (`2026-08-01` – `2026-08-31`):** `30` total meals (Sabbir `12`, Arafat `0`, Mariful `0`, Niyam `18`), `1,436` BDT total expense, mill rate `47.86666667` BDT, `1,436` BDT total deposits, ending fund balance `0`.
- **`Copy of August2026`:** Blank template for August 2026.

### Conflicts Between Existing Spreadsheet & MESSFLOW Requirements

| # | Conflict / Defect Observed in Sheet | Impact | How MESSFLOW Resolves It |
|---|---|---|---|
| 1 | **Out-of-pocket expenses entered as fake deposits:** In `August2026` (e.g., `H13=250` paired with `K13=170, N13=80`; `H23=236` paired with `K23=200, N23=36`), personal spending was logged simultaneously as Expense and Deposit, forcing `Fund Balance = 0`. | Masks actual Central Fund cash vs. reimbursement payables. | Strict separation between `deposits` (actual cash into Central Fund) and `personal_member` expenses (creating reimbursement liability). |
| 2 | **31st-day `SUM` omission bug:** `D33=SUM(D2:D31)` and `K33=SUM(K2:K31)` omit row 32 (`July 31` and `August 31`). | Silent loss of 31st-day meals (Arafat) and deposits (Sabbir). | Calendar-aware database queries across exact `[start_date, end_date]` per month. |
| 3 | **Broken & hardcoded cells:** In `JUL2026`, `D1=0.0`, `L1=0.0`, `L34=SUM(L3:L32)` (overwritten Arafat balance formula), and `N34=9.556962025` (hardcoded). In `August2026`, `F33=18` and `N34=-5.6` are hardcoded. | Corrupted totals and broken auditability. | All totals computed server-side/engine-side from immutable ledger rows; zero editable formula cells. |
| 4 | **`#DIV/0!` on zero meals:** `Copy of August2026` displays `#DIV/0!` in `H34`, `C34:F34`, `K34:N34` when `total_meals = 0`. | Unusable UI before first meal is logged. | Explicit zero-meal guard returning `৳0.00` rate with informative status badge. |
| 5 | **Mixed food & household items:** Comments (`xl/comments1.xml`, `xl/comments3.xml`) combine food (`চাল`, `ডিম`, `tel`, `morich`) with non-food (`vim`, `পলিথিন`) in a single `খরচ` column. | Household essentials distort meal rate. | Distinct categories separating food-eligible expenses from household/utility/cleaning/maintenance splits. |
| 6 | **Collapsed meal counts:** Single daily integer per member (e.g., `JUL2026` `C22=4.0` for Sabbir) merges Breakfast/Lunch/Dinner and potential guest meals. | Impossible to distinguish regular slots from guest meals. | Individual `Breakfast`/`Lunch`/`Dinner` toggles plus separate Guest Meal records. |
| 7 | **No balance carryover:** `JUL2026` ending balances (`Sabbir -8.99`, `Mariful -0.57`, `Niyam +9.56`) do not carry into `August2026`. | Unsettled balances vanish between months. | Mandatory carryover of unsettled balances at month close (until settled via Central Fund). |

---

## 6. Non-Functional Requirements

- **Financial Accuracy:** Zero floating-point arithmetic on currency; all money stored as `BIGINT` paisa (`1 BDT = 100 paisa`).
- **Concurrency & Idempotency:** Atomic database transactions with `idempotency_key` protection against double submits/network retries.
- **Security:** Supabase Auth, strict Row Level Security (RLS), server-side financial validation, zero service-role keys in frontend bundle.
- **Usability & Responsiveness:** Multi-screen SaaS navigation working cleanly across Desktop, Laptop, Tablet, and Mobile (`>= 375px` viewport).
- **Reliability:** Automated backup strategy, documented restoration runbook, and verifiable end-to-end accounting reconciliation tests.
