# MESSFLOW — Production Database Setup Guide (Supabase PostgreSQL)

## 1. Prerequisites
- A Supabase organization & project (**Production**, and optionally **Staging**).
- PostgreSQL 15+ (default on Supabase).
- Either the **Supabase CLI** (`supabase link` / `supabase db push`) OR SQL access via the **Supabase Dashboard -> SQL Editor**.

> [!WARNING]
> Never overwrite existing production data without explicit backup & approval. All DDL/RPC migrations are forward-only SQL files in `supabase/migrations/`.

---

## 2. Ordered Migration Checklist (`0001` through `0009`)

Run all nine SQL files **in strict ascending filename order**:

| Order | Migration File | Purpose |
| --- | --- | --- |
| 1 | `supabase/migrations/0001_initial_schema.sql` | Creates core tables (`17` tables), `BIGINT` paisa monetary columns, milli-unit meal quantities, FK constraints, immutability triggers (`fund_ledger_entries`, `member_ledger_entries`, `audit_logs`), and open-month triggers. |
| 2 | `supabase/migrations/0002_rls_and_security.sql` | Enables Row Level Security (`ENABLE ROW LEVEL SECURITY`) on all schema tables, configures authenticated read policies + default-deny direct write blocking, and creates member CRUD + `rpc_claim_member_profile` `SECURITY DEFINER` RPCs. |
| 3 | `supabase/migrations/0003_seed_initial_data.sql` | Idempotently seeds singleton `mess_settings`, starter members (`Sabbir` admin; `Niyam`, `Mariful`, `Arafat` members), and the current accounting month (`open`). Does **not** insert fabricated financial transactions. |
| 4 | `supabase/migrations/0004_phase4_operations_and_accounting.sql` | Creates meal, guest, deposit, other income, expense, approval, reversal, and reimbursement payout RPCs (`rpc_set_meal_entry`, `rpc_bulk_set_day_meals`, `rpc_add_guest_meal`, `rpc_void_guest_meal`, `rpc_record_deposit`, `rpc_reverse_deposit`, `rpc_record_other_income`, `rpc_record_expense`, `rpc_approve_expense`, `rpc_reverse_expense`, `rpc_pay_reimbursement`). |
| 5 | `supabase/migrations/0005_phase5_guest_corrections.sql` | Adds `rpc_update_guest_meal` for safe historical guest meal updates with audit logging. |
| 6 | `supabase/migrations/0006_phase6_finance_enhancements.sql` | Adds `reference_code`, `notes`, `supersedes_*` correction links, `rpc_correct_deposit`, `rpc_correct_expense`, `rpc_reverse_other_income`, and `rpc_reverse_reimbursement`. |
| 7 | `supabase/migrations/0007_phase7_closing_settlements.sql` | Adds `period_member_openings` (with RLS enabled), `rpc_close_month`, and `rpc_record_settlement`. |
| 8 | `supabase/migrations/0008_phase8_sheets_sync.sql` | Adds `sheets_sync_logs` deduplication index (`status = 'success'`), and `rpc_update_mess_settings`. |
| 9 | `supabase/migrations/0009_phase9_audit_hardening.sql` | Upgrades `rpc_close_month` to exact Hamilton (largest-remainder) allocation, adds over-reimbursement reversal guard in `rpc_reverse_expense`, locks member row in `rpc_pay_reimbursement`, blocks demoting/deactivating last active admin in `rpc_update_member`, and hardens legacy Sheet protection in `rpc_update_mess_settings`. |

---

## 3. Verification Queries After Applying Migrations

Run in **Supabase Dashboard -> SQL Editor**:

```sql
-- 1. Confirm all 18 public tables have RLS enabled (relrowsecurity = true)
SELECT tablename, rowsecurity
FROM pg_tables
WHERE schemaname = 'public'
ORDER BY tablename;

-- 2. Verify initial seeded roster and singleton settings
SELECT display_name, role, is_active FROM public.members ORDER BY created_at;
SELECT * FROM public.mess_settings;
SELECT id, status, fund_opening_balance_paisa FROM public.accounting_months;
```

---

## 4. Linking Supabase Auth Users to Mess Member Profiles

1. In **Supabase Dashboard -> Authentication -> Providers**, ensure **Email** provider is enabled (set Site URL to your live Vercel URL, and add Redirect URLs for `/dashboard`).
2. Invite or create Auth users for `Sabbir` (and roommates) in **Authentication -> Users**.
3. Update each member's `email` in **MESSFLOW -> Members -> Edit** (or via SQL as an initial admin bootstrap) to match their Supabase Auth email:
   ```sql
   UPDATE public.members SET email = 'sabbir@example.com' WHERE display_name = 'Sabbir';
   ```
4. On first login, the frontend automatically invokes `rpc_claim_member_profile()`, binding `auth.uid()` where `lower(email) = lower(auth.users.email)` and `auth_user_id IS NULL`.
