# MESSFLOW — Mess Management & Financial Accounting Platform

Production-grade Mess Management and Multi-Ledger Accounting application for shared apartments.

## Tech Stack

- **Frontend:** React 19, TypeScript, Vite, Tailwind CSS v4, TanStack Query, React Hook Form + Zod
- **Backend & Database:** Supabase (PostgreSQL, Auth, Row Level Security, Atomic SQL RPCs, Migrations)
- **Testing:** Vitest + Testing Library

## Initial Setup

1. Install dependencies:
   ```bash
   npm install
   ```

3. Configure environment variables (`development`, `staging`, `production`):
   ```bash
   cp .env.development.example .env.local
   ```
   See [ENVIRONMENTS.md](docs/ENVIRONMENTS.md) for staging/production setup and secret-isolation rules.

4. Apply Supabase SQL migrations in order (`supabase/migrations/`):
   - `0001_initial_schema.sql`
   - `0002_rls_and_security.sql`
   - `0003_seed_initial_data.sql`
   - `0004_phase4_operations_and_accounting.sql`

5. Run locally:
   ```bash
   npm run dev
   ```

6. Verify types, build, and automated tests:
   ```bash
   npm run typecheck
   npm run test
   npm run build
   npm run build:staging
   ```
