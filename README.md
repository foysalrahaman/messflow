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
