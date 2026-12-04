# MESSFLOW — Phase 09 Security Audit Report

**Audit Date:** 2026-12-05  
**Scope:** Authentication boundaries, Role-Based Access Control (RBAC), Row Level Security (RLS) policy coverage, RPC privilege escalation controls, secret-key hygiene, backup tamper resistance, and Google Sheets target isolation.

---

## 1. Secret Key & Bundle Hygiene Audit

| Check Target | Method | Finding | Status |
| --- | --- | --- | --- |
| Built Frontend JS (`dist/assets/*.js`) | `grep -rnE "SERVICE_ROLE\|GOOGLE_SERVICE_ACCOUNT\|PRIVATE_KEY\|SECRET_KEY"` & `grep -rnE "eyJ[A-Za-z0-9_-]{20,}"` | 0 JWTs found. The only 2 string hits are the client-side blocklist array in `src/lib/env.ts` (`["SERVICE_ROLE","PRIVATE_KEY","GOOGLE_SERVICE_ACCOUNT","DB_PASSWORD","SECRET_KEY"]`) and a sandbox instructional error string in `localRepository.ts`. | **Clean** |
| Environment Parser (`src/lib/env.ts`) | Unit tests (`foundation.test.tsx` + `qaSecurityReliabilityPhase9.test.tsx`) | Throws immediately (`Security violation`) if any `VITE_*` variable matches sensitive secret patterns (`SERVICE_ROLE`, `PRIVATE_KEY`, `GOOGLE_SERVICE_ACCOUNT`, `DB_PASSWORD`, `SECRET_KEY`). | **Verified** |
| Git Secrets & `.gitignore` | Inspected `.gitignore` | `.env`, `.env.local`, `.env.*.local`, `dist/` are excluded from version control. | **Verified** |
| Server-Side Sync Function (`api/sheets-sync.ts`) | Static review & strict TS check | Uses `SUPABASE_SERVICE_ROLE_KEY` and `GOOGLE_SERVICE_ACCOUNT_JSON` **only** inside serverless Node runtime; validates incoming `Authorization: Bearer <token>` via `supabase.auth.getUser(token)` and verifies actor member role `IN ('admin', 'manager')` before proceeding. | **Verified (Static)** |
| Structured Logger (`src/lib/logger.ts`) | Unit test (`foundation.test.tsx`) | Redacts fields matching `password`, `token`, `secret`, `key` before writing logs. | **Verified** |

---

## 2. Role-Based Access Control (RBAC) & Privilege Escalation Matrix

All application writes in PostgreSQL flow through `SECURITY DEFINER` RPCs guarded by `SET search_path = public` and verified against `public.members WHERE auth_user_id = auth.uid()`.

| Operation | `admin` | `manager` | `member` | `viewer` | Unauthenticated (`anon`) |
| --- | --- | --- | --- | --- | --- |
| View Members, Meals, Fund, Reports | Allow | Allow | Allow | Allow | **Deny** (`is_mess_member()`) |
| View Audit & Sync Logs | Allow | Allow | **Deny** | **Deny** | **Deny** |
| Toggle Own Daily Meals (if enabled) | Allow | Allow | Allow | **Deny** | **Deny** |
| Toggle Other Members' Meals | Allow | Allow | **Deny** | **Deny** | **Deny** |
| Log / Edit / Void Guest Meals | Allow | Allow | Own Add / **No Void** | **Deny** | **Deny** |
| Record Personal / Fund Expense | Allow (auto-approved) | Allow (auto-approved) | Pending Only | **Deny** | **Deny** |
| Approve / Reverse Expenses | Allow | Allow | **Deny** | **Deny** | **Deny** |
| Record / Correct / Reverse Deposits | Allow | Allow | **Deny** | **Deny** | **Deny** |
| Pay / Reverse Reimbursements | Allow | Allow | **Deny** | **Deny** | **Deny** |
| Close Month / Update Mess Settings | Allow | **Deny** | **Deny** | **Deny** | **Deny** |
| Create / Edit / Delete Unused Member | Allow | **Deny** | **Deny** | **Deny** | **Deny** |

### Specific Escalation Vectors Audited & Verified Blocked
1. **Self-Role Escalation (`member` -> `admin`):** Blocked in UI (`ProtectedRoute`, `MembersPage`), `LocalMessRepository.updateMember`, and SQL `rpc_update_member` (`is_admin()` check).
2. **Last Active Administrator Lockout:** Blocked in `0009` `rpc_update_member` and `LocalMessRepository.updateMember` (`otherActiveAdmins === 0` throws error).
3. **Profile Claim Hijack (`rpc_claim_member_profile`):** SQL (`0002`) strictly requires `auth.uid() IS NOT NULL`, `lower(email) = lower(auth.users.email)`, AND `auth_user_id IS NULL`, preventing re-binding an already-linked member profile.
4. **Viewer Mutation Bypass:** Blocked both in `LocalMessRepository` and SQL RPCs (`v_actor.role = 'viewer'` raises error even when `member_self_meal_edit = true`).
5. **Spreadsheet Target Override (`1wbkwesaXXScHy5wb9OyQPLgWKzAWwasZ_EVi1pTiea0`):** Blocked via substring inspection in `rpc_update_mess_settings` (`0009`), `api/sheets-sync.ts`, `sheetsExport.ts`, `LocalMessRepository`, and `backup.ts`.

---

## 3. Row Level Security (RLS) & Immutability Coverage (Static Audit)

Verified across `supabase/migrations/0001`–`0009`:
- **18/18 Tables** created in `0001_initial_schema.sql` (`17` tables) + `0007_phase7_closing_settlements.sql` (`period_member_openings`) have explicit `ENABLE ROW LEVEL SECURITY` statements (`0002` + `0007`).
- Direct client `INSERT`/`UPDATE`/`DELETE` policies are omitted on transactional tables (`meal_entries`, `guest_meal_entries`, `deposits`, `expenses`, `reimbursement_payouts`, `fund_other_incomes`, `fund_ledger_entries`, `member_ledger_entries`, `monthly_closings`, `monthly_member_snapshots`, `settlement_transactions`, `audit_logs`, `sheets_sync_logs`), denying direct Table API tampering under Supabase default-deny RLS.
- Append-only database triggers (`trg_immutable_fund_ledger`, `trg_immutable_member_ledger`, `trg_immutable_audit_logs` via `prevent_ledger_mutation()`) prevent `UPDATE` or `DELETE` on ledgers and audit logs even inside SQL.
- Closed-month triggers (`trg_guard_meal_entries_open_month`, `trg_guard_guest_meals_open_month`) and RPC month locks (`resolve_open_month_for_date`, `FOR UPDATE` locks on `accounting_months`) block direct retrospective mutations in closed accounting periods.

> [!NOTE]
> RLS policies and `SECURITY DEFINER` RPCs were audited statically against the SQL migration corpus and verified behaviorally through the TypeScript repository mirror. Execution against a live hosted Supabase PostgreSQL instance (`anon`/`authenticated` JWT role switching in Postgres) has not yet been performed because live Supabase credentials are not provisioned in this workspace.
