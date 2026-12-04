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

2. Configure environment variables:
   ```bash
   cp .env.example .env.local
   ```
   Fill in `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` for live Supabase mode, or set `VITE_ENABLE_LOCAL_DEMO=true` for local sandbox previewing.

3. Apply Supabase SQL migrations in order (`supabase/migrations/`):
   - `0001_initial_schema.sql`
   - `0002_rls_and_security.sql`
   - `0003_seed_initial_data.sql`

4. Run locally:
   ```bash
   npm run dev
   ```

5. Verify types, build, and automated tests:
   ```bash
   npm run typecheck
   npm run test
   npm run build
   ```
