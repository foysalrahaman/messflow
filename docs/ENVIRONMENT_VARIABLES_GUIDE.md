# MESSFLOW — Environment Variable Guide

MESSFLOW enforces strict separation between **public client variables (`VITE_*`)** and **server-only secrets**. `src/lib/env.ts` rejects building or initializing if any secret pattern (`SERVICE_ROLE`, `PRIVATE_KEY`, `GOOGLE_SERVICE_ACCOUNT`, `DB_PASSWORD`, `SECRET_KEY`) appears with a `VITE_` prefix.

---

## 1. Variable Inventory

| Variable | Exposure | Required For | Description |
| --- | --- | --- | --- |
| `VITE_APP_ENV` | Public Client | Staging / Prod | `'development' \| 'staging' \| 'production'` |
| `VITE_SUPABASE_URL` | Public Client | Live Supabase Mode | Supabase Project URL (`https://<project-ref>.supabase.co`) |
| `VITE_SUPABASE_ANON_KEY` | Public Client | Live Supabase Mode | Supabase Project **anon / publishable** key (safe for browser with RLS enabled) |
| `VITE_ENABLE_LOCAL_DEMO` | Public Client | Local Sandbox Only | Must be `false` in Staging and Production |
| `SUPABASE_SERVICE_ROLE_KEY` | **Server-Only (Vercel / Secrets)** | `/api/sheets-sync` | Supabase Service Role key used **strictly** inside Vercel serverless API routes to verify user JWTs and log `sheets_sync_logs`. **NEVER prefix with `VITE_`.** |
| `GOOGLE_SERVICE_ACCOUNT_JSON` | **Server-Only (Vercel / Secrets)** | `/api/sheets-sync` | Single-line JSON credentials of the Google Cloud Service Account with Editor access to the separate reporting spreadsheet. **NEVER prefix with `VITE_`.** |

---

## 2. Environment Setup by Stage

### Local Development (`http://localhost:5173`)
Copy the template:
```bash
cp .env.development.example .env.local
```
- With Supabase URL/anon key omitted and `VITE_ENABLE_LOCAL_DEMO=true`, MESSFLOW runs in Local Sandbox mode (`LocalMessRepository`).
- Populate `VITE_SUPABASE_URL` + `VITE_SUPABASE_ANON_KEY` from your **Staging** or **Dev** Supabase project to test live Postgres & Auth locally. `.env.local` is gitignored.

### Vercel Staging & Production
In **Vercel Project Settings -> Environment Variables**:
1. Add public variables for `Preview` (Staging) and `Production` environments:
   - `VITE_APP_ENV` = `staging` (Preview) / `production` (Production)
   - `VITE_SUPABASE_URL` = respective Supabase project URL
   - `VITE_SUPABASE_ANON_KEY` = respective Supabase anon key
   - `VITE_ENABLE_LOCAL_DEMO` = `false`
2. Add encrypted server-only variables (unchecked from any client build exposure):
   - `SUPABASE_SERVICE_ROLE_KEY`
   - `GOOGLE_SERVICE_ACCOUNT_JSON`

---

## 3. Verifying Secret Isolation Before Deployment
Run:
```bash
npm run build
grep -rnE "eyJ[A-Za-z0-9_-]{20,}|BEGIN PRIVATE KEY" dist/
```
Expected result: **0 matches** in `dist/`.
