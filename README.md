# MESSFLOW — Mess Management & Financial Accounting Platform

Production-grade Mess Management and Multi-Ledger Financial Accounting web platform for shared apartments (**Sabbir, Niyam, Mariful, and Arafat**).

## Tech Stack

- **Frontend:** React 19, TypeScript, Vite, Tailwind CSS v4, TanStack Query, React Hook Form + Zod, Recharts
- **Backend & Database:** Supabase (PostgreSQL, Auth, Row Level Security, Atomic `SECURITY DEFINER` SQL RPCs, Migrations `0001`–`0009`)
- **Reporting Export API:** Vercel Serverless Node Function (`api/sheets-sync.ts`)
- **Testing:** Vitest + React Testing Library (`12` suites / `45` tests)

## Initial Setup

1. Install dependencies:
   ```bash
   npm install
   ```

2. Configure environment variables (`development`, `staging`, `production`):
   ```bash
   cp .env.development.example .env.local
   ```
   See [ENVIRONMENT_VARIABLES_GUIDE.md](docs/ENVIRONMENT_VARIABLES_GUIDE.md) and [ENVIRONMENTS.md](docs/ENVIRONMENTS.md) for secret-isolation rules.

3. Apply Supabase SQL migrations in order (`supabase/migrations/0001` through `0009`):
   See [DATABASE_SETUP_GUIDE.md](docs/DATABASE_SETUP_GUIDE.md) for ordered SQL setup, RLS verification, and user profile linking.

4. Run locally:
   ```bash
   npm run dev
   ```

5. Verify types, build, and automated tests:
   ```bash
   npm run typecheck
   npm run test
   npm run build
   npm run build:staging
   ```

## Handover Documentation (`docs/`)

- **Database Setup:** [DATABASE_SETUP_GUIDE.md](docs/DATABASE_SETUP_GUIDE.md)
- **Environment Variables:** [ENVIRONMENT_VARIABLES_GUIDE.md](docs/ENVIRONMENT_VARIABLES_GUIDE.md)
- **Google Sheets Setup:** [GOOGLE_SHEETS_SETUP_GUIDE.md](docs/GOOGLE_SHEETS_SETUP_GUIDE.md)
- **User Manual:** [USER_MANUAL.md](docs/USER_MANUAL.md)
- **Backup & Recovery Guide:** [BACKUP_AND_RECOVERY_GUIDE.md](docs/BACKUP_AND_RECOVERY_GUIDE.md)
- **QA & Test Report:** [TEST_REPORT.md](docs/TEST_REPORT.md)
- **Security Audit:** [SECURITY_AUDIT.md](docs/SECURITY_AUDIT.md)
- **Accounting Verification:** [ACCOUNTING_VERIFICATION.md](docs/ACCOUNTING_VERIFICATION.md)
- **Deployment Report & Status:** [DEPLOYMENT_REPORT.md](docs/DEPLOYMENT_REPORT.md)

## Communication Center, Automated Notifications & Mobile UX (Migrations `0027`–`0028`)

- **Communication Center (`/communication`):**
  - **Messages:** Messenger-style group chat (`Enter` = new line, `Ctrl/Cmd+Enter` or `Send` = send), configurable edit window (default 5 min) with edit audit history, soft-delete moderation, reply-to quotes, emoji reactions, read receipts, and Supabase Realtime + polling fallback.
  - **Announcements:** Admin/manager pinned notices with categories, replies, and read tracking (preserving legacy `mess_notices`).
  - **Polls:** Member poll proposals with admin/manager approval workflow, single/multi-select, anonymous or public voting, vote-change rules, and deadline auto-close.
  - **Notifications:** Idempotent bill due reminders (2 days before, 1 day before, due day, overdue) and configurable Asia/Dhaka daily meal summaries (default 11:00 PM).
- **Scheduled Dispatch Endpoint:** `api/notifications-dispatch.ts` (protected by `CRON_SECRET` Bearer token, uses `SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY`).
- **Optional Browser Web Push:** Set `VITE_VAPID_PUBLIC_KEY` (frontend) and `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` (server) to enable PWA push notifications via `public/sw.js`.
- **Mobile Navigation:** Simplified 4-item mobile bottom navigation (`Home`, `Meals`, `Messages`, `Menu`) with unread badges and full Bottom Sheet menu.
