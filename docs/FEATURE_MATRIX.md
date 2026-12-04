# MESSFLOW — Feature Matrix

**Document Version:** 1.0 (Phase 01 — Product Discovery)  
**Date:** 2026-12-05

| ID | Module | Feature | Primary Roles | Data Integrity & Accounting Rule | Priority |
|---|---|---|---|---|---|
| FM-01 | Auth & RBAC | Email/Password auth & member profile claim | All | Supabase Auth + RLS; service-role keys never exposed in frontend | P0 |
| FM-02 | Auth & RBAC | Role-based permissions (`Admin`, `Manager`, `Member`, `Viewer`) | Admin | Enforced both in PostgreSQL RLS/RPCs and UI guards | P0 |
| FM-03 | Members | Seed initial members (`Sabbir`, `Niyam`, `Mariful`, `Arafat`) | System | Idempotent seed; never overwrite/delete existing members on rebuild | P0 |
| FM-04 | Members | Add, edit, activate/inactivate members | Admin | `left_on >= joined_on`; inactive preserved in history | P0 |
| FM-05 | Members | Safe deletion guard (block if dependencies exist) | Admin | Database trigger + UI explanation; permanent delete only if unused | P0 |
| FM-06 | Members | Member 360° history (Financial, Meals, Deposits, Guests) | All | Read-only ledger aggregation per member | P0 |
| FM-07 | Meals | Daily Breakfast / Lunch / Dinner toggle grid | Admin, Manager, Member* | `UNIQUE(member_id, meal_date, meal_slot)`; auto-save + audit log | P0 |
| FM-08 | Meals | Quick actions (`All Meals`, `No Meals`) & historical dates | Admin, Manager, Member* | Blocked on closed months without authorized adjustment | P0 |
| FM-09 | Meals | Daily & monthly meal totals | All | Exact milli-unit integer sums | P0 |
| FM-10 | Guest Meals | Temporary guest entry (single or multi-day stay) | Admin, Manager, Member* | Never auto-creates member; split per date/month | P0 |
| FM-11 | Guest Meals | Host member attribution & void workflow | Admin, Manager | Counts toward Total Meals & Host Food Liability; void requires reason | P0 |
| FM-12 | Central Fund | Fund balance equation & cashflow ledger | All (read), Admin/Manager (write) | `Opening + Deposits + Other Income - Fund Expenses - Reimbursements` | P0 |
| FM-13 | Central Fund | Other Income tracking | Admin, Manager | Inflow to Central Fund with unique code & idempotency key | P1 |
| FM-14 | Deposits | Record member deposit with Transaction ID & method | Admin, Manager | Atomically credits Central Fund + Member Ledger | P0 |
| FM-15 | Deposits | Deposit reversal workflow | Admin, Manager | Posts inverse entries + audit log; never silent delete | P0 |
| FM-16 | Expenses | Categorized expenses (`Food/Market` vs. 5 non-food categories) | Admin, Manager, Member* | Food enters mill rate; non-food follows allocation rule | P0 |
| FM-17 | Expenses | Payment source split (`Central Fund` vs. `Personal Member`) | Admin, Manager, Member* | Personal spend creates reimbursement credit (never fake deposit) | P0 |
| FM-18 | Expenses | Optional receipt image/PDF attachment | Admin, Manager, Member* | Stored in authenticated Supabase Storage bucket | P1 |
| FM-19 | Reimbursements | Pay reimbursement from Central Fund | Admin, Manager | Capped at unpaid personal expense credit; prevents double counting | P0 |
| FM-20 | Accounting | 4 connected ledgers (`Meal`, `Member`, `Fund`, `Settlement`) | System | Integer `paisa` arithmetic; Hamilton allocation; zero-meal guard | P0 |
| FM-21 | Monthly Mgmt | Dynamic calendar (28/29/30/31 days, leap years, weekdays) | System | Never hardcode 30/31 days | P0 |
| FM-22 | Monthly Mgmt | Month closing snapshot, lock & carryover balances | Admin | Immutable snapshot; carries unsettled balances to next month | P0 |
| FM-23 | Monthly Mgmt | Authorized post-close adjustment workflow | Admin | Compensating entry referencing closed month + audit reason | P0 |
| FM-24 | Settlement | Final settlement instructions via Central Fund | Admin, Manager | Shows debtors (`Pay to Fund`), creditors (`Receive from Fund`), settled | P0 |
| FM-25 | Settlement | Record settlement cash transfers (`member↔fund`) | Admin, Manager | Updates Fund & Member ledgers atomically | P0 |
| FM-26 | Dashboard | Prominent Live Mill Rate, KPIs, today summary, member balances | All | Live updates on mutation; trend indicators | P0 |
| FM-27 | Dashboard | Monthly spending trend & mill rate trend charts | All | Cross-month historical comparison | P1 |
| FM-28 | Reports | Monthly financial statement, CSV export & print view | All | Separates own vs. guest meals and food vs. household splits | P1 |
| FM-29 | Integration | Google Sheets controlled sync (PostgreSQL = source of truth) | Admin | Server-side Service Account; never overwrites original sheet | P1 |
| FM-30 | Reliability | Audit log viewer, JSON/DB backup export & restoration runbook | Admin | Append-only `audit_logs`; tested restore procedure | P0 |

*\*Subject to confirmation in [OPEN_DECISIONS.md](file:///Users/sabbirmacbook/Documents/Mess%20meal%20khata%20/docs/OPEN_DECISIONS.md).*
