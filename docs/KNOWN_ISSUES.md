# MESSFLOW — Known Issues, Environment Gaps & Deployment Readiness

**Audit Date:** 2026-12-05

---

## 1. Critical Accounting & Security Blockers in Application Code

**None remaining in local/static verification.** All `High` and `Medium` accounting/RBAC defects uncovered during Phase 09 (`QA-01` through `QA-05` in `docs/TEST_REPORT.md`) were fixed in `supabase/migrations/0009_phase9_audit_hardening.sql`, `src/lib/data/localRepository.ts`, `src/lib/sheetsExport.ts`, `src/lib/backup.ts`, and `api/sheets-sync.ts`, and re-verified against all 45 passing tests.

---

## 2. Deployment & External Integration Gates (Must Complete Before Production Launch)

**Do NOT declare production deployment ready until items `ENV-01` through `ENV-03` below are executed in Staging:**

| ID | Category | Current State | Impact | Required Pre-Deploy Action |
| --- | --- | --- | --- | --- |
| `ENV-01` | **Live Supabase PostgreSQL (`0001`–`0009`)** | SQL migrations `0001` through `0009` exist in `supabase/migrations/` and passed static schema/RLS review, but **have not been executed against a live Supabase Postgres database** because no local Docker/Supabase CLI or `.env.local` credentials are configured here. | RPC SQL syntax/runtime behavior under live Postgres roles (`anon`, `authenticated`) and `auth.uid()` claims is verified statically only. | Provision Staging Supabase project, run `supabase db push` (or execute `0001`–`0009` in order), link auth users via `rpc_claim_member_profile`, and verify live RLS & RPC calls end-to-end. |
| `ENV-02` | **Live Google Sheets API Integration** | `api/sheets-sync.ts` compiles under strict TypeScript and `buildStructuredSheetExport` + dedup + legacy-sheet protection are tested, but **live OAuth JWT exchange and Google Sheets REST batch updates have not been tested against Google's live endpoint** (`GOOGLE_SERVICE_ACCOUNT_JSON` not present). | Real Google Service Account permissions (Editor access on the separate target reporting Sheet) remain unverified until configured in Vercel. | Create a separate reporting Google Sheet, share with service account email, set `GOOGLE_SERVICE_ACCOUNT_JSON` and `SUPABASE_SERVICE_ROLE_KEY` in Vercel staging env, and test one month export end-to-end. |
| `ENV-03` | **Backup Restore Scope** | Verified JSON Backup Export works in both Supabase and Local modes (`SettingsPage`), while programmatic Schema-Validated Restore (`restoreBackupJson`) is implemented on `LocalMessRepository`. | Restoring a full database backup into live Supabase PostgreSQL should be done via PostgreSQL `pg_dump`/Supabase PITR snapshots rather than client JSON replay to preserve UUID FKs and immutable ledger triggers. | Document and verify Supabase scheduled daily backups / PITR restore drill prior to production cutover. |

---

## 3. Non-Blocking Observations & Future Enhancements

| ID | Severity | Area | Observation | Recommendation |
| --- | --- | --- | --- | --- |
| `OBS-01` | Low | Vite Bundle Size (`dist/assets/index-*.js`) | Production bundle single chunk is `874.52 kB` (`237.19 kB` gzipped), triggering Vite's default `>500 kB` chunk warning. | Optional Phase 10 optimization: lazy-load heavy pages (`ReportsPage`, `HistoryPage`, `SettingsPage`) with `React.lazy` or split Recharts/Lucide vendor chunks in `vite.config.ts`. |
| `OBS-02` | Low | Demo Seed & Archive Cleanup | `src/pages/demo/*` and `src/data/demoSampleData.ts` (Phase 03 mockups) remain on disk unused by `src/App.tsx`. | Safe to leave or archive cleanly during Phase 10 production hardening; confirmed not imported into production routes or bundles. |
| `OBS-03` | Informational | Node v26 JSDOM Test Warning | Vitest outputs `ExperimentalWarning: localStorage is not available because --localstorage-file was not provided` on Node `v26.13.1`; `AuthContext` and `LocalMessRepository` wrap `localStorage` defensively. | No user/runtime impact in browsers. |
