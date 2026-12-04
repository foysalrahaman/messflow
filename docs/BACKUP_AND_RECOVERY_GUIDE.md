# MESSFLOW — Backup & Recovery Guide

## 1. Two Layers of Data Protection
1. **Primary Database Backups (Supabase PostgreSQL / PITR):** Authoritative full-schema backups including UUID foreign keys, `auth_user_id` links, and append-only ledger/audit triggers.
2. **Application JSON Snapshot Exports (**Settings -> Audit, Backup & Health -> Export JSON Backup**):** Human-readable full monthly accounting & transaction snapshots suitable for archival storage, verification, and local sandbox recovery (`src/lib/backup.ts`).

---

## 2. Production Database Backup Procedure (PostgreSQL)

### Option A: Supabase Dashboard Automated Backups / PITR
- In **Supabase Dashboard -> Database -> Backups**, confirm daily automated backups are active on the production plan (or upgrade to Point-in-Time Recovery for continuous WAL recovery).

### Option B: Manual Logical Backup (`pg_dump`)
Run from a secure admin terminal (never commit `.sql`/`.dump` artifacts with member PII/emails to public GitHub!):
```bash
pg_dump "$SUPABASE_DB_URL" \
  --format=custom \
  --no-owner \
  --no-acl \
  --file="messflow-prod-$(date +%Y-%m-%d_%H%M).dump"
```

### Restoring into a Clean/Recovery Postgres Database (`pg_restore`)
```bash
pg_restore \
  --dbname="$TARGET_CLEAN_DB_URL" \
  --clean \
  --if-exists \
  --no-owner \
  "messflow-prod-YYYY-MM-DD_HHMM.dump"
```
Verify row counts across `members`, `deposits`, `expenses`, `meal_entries`, `monthly_closings`, and run a spot reconciliation check via `SELECT * FROM public.monthly_member_snapshots ORDER BY month_id DESC;` before switching `VITE_SUPABASE_URL` / `SUPABASE_SERVICE_ROLE_KEY`.

---

## 3. Application JSON Snapshot Export & Restore Validation
1. **Export:** Log in as **Admin**, go to **Settings -> Audit, Backup & Health**, and click **Export JSON Backup**. Store the `.json` file securely offline (e.g., encrypted Drive folder separate from the legacy Google Sheet).
2. **Schema & Tamper Validation (`parseAndValidateBackupSnapshot`):**
   - Verifies JSON integrity, valid `settings`, non-empty `members` with >= 1 active `admin`, required ledger/transaction arrays, and rejects any payload referencing `1wbkwesaXXScHy5wb9OyQPLgWKzAWwasZ_EVi1pTiea0`.
   - Verified via round-trip test in `src/test/qaSecurityReliabilityPhase9.test.tsx`.

---

## 4. Incident Recovery Runbook
- **Accidental Meal/Deposit/Expense Mistake in Open Month:** Never delete rows from PostgreSQL! Use **Reverse** / **Correct** / **Void** workflows in the UI so offsetting ledger entries and `audit_logs` remain intact.
- **Accidental Code Regression on Vercel:** Use **Vercel Dashboard -> Deployments -> Instant Rollback** to revert to the previous verified production deployment without touching database state.
