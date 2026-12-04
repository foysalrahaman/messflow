# MESSFLOW — Google Sheets Reporting Integration Setup Guide

PostgreSQL (Supabase) is the **sole authoritative source of truth** for MESSFLOW accounting. Google Sheets operates strictly as a **downstream monthly reporting export** targeting a **new, dedicated reporting spreadsheet**.

> [!CAUTION]
> **Original Spreadsheet Protection (`1wbkwesaXXScHy5wb9OyQPLgWKzAWwasZ_EVi1pTiea0`):**  
> MESSFLOW hard-blocks targeting the original legacy spreadsheet across the UI (`SettingsPage`), client validator (`sheetsExport.ts`), local sandbox, Vercel API (`api/sheets-sync.ts`), and SQL (`rpc_update_mess_settings`). Always create a **separate** Google Sheet for automated exports.

---

## 1. Google Cloud Service Account Setup
1. Open [Google Cloud Console](https://console.cloud.google.com/) and create or select a project.
2. Enable the **Google Sheets API** (`sheets.googleapis.com`).
3. Navigate to **IAM & Admin -> Service Accounts -> Create Service Account** (e.g., `messflow-sheets-sync`).
4. Open the created Service Account -> **Keys -> Add Key -> Create new key -> JSON**.
5. Download the JSON file cleanly; copy its **entire single-line JSON string** into Vercel Environment Variable `GOOGLE_SERVICE_ACCOUNT_JSON` (never commit the file to Git!).

---

## 2. Create & Share the Reporting Google Sheet
1. Create a **brand-new** Google Spreadsheet (e.g., `MESSFLOW Monthly Reports`).
2. Copy its spreadsheet ID from the URL (`https://docs.google.com/spreadsheets/d/<SPREADSHEET_ID>/edit`).
3. Click **Share** on that spreadsheet and grant **Editor** access to the Service Account `client_email` (`messflow-sheets-sync@<project>.iam.gserviceaccount.com`).
4. In the live MESSFLOW app (as **Admin**), open **Settings -> Google Sheets Target**, paste the `<SPREADSHEET_ID>`, and click **Save Sheet Target**.

---

## 3. Export Tab Structure & Duplicate Protection
When triggered from **Reports -> Sync Month to Google Sheets**, `/api/sheets-sync` authenticates the caller's Supabase JWT (`admin` or `manager` role required), verifies the target ID is not the legacy spreadsheet, checks `sheets_sync_logs` for duplicate `(month_id, spreadsheet_id, payload_hash)` exports, and writes four structured tabs per month (e.g., for `2026-08`):
- `2026-08_Meals`: Chronological Day 1..End daily breakfast/lunch/dinner meal grid + totals.
- `2026-08_Deposits`: Recorded member deposits, payment methods, references, and active/reversed flags.
- `2026-08_Expenses`: Approved expenses with category (`food_market` vs household), payment source (`central_fund` vs `personal_member`), and payer.
- `2026-08_Settlement`: Final member summary (`Opening`, `Deposits`, `Personal Credits`, `Reimbursed`, `Own Food`, `Guest Food`, `Household`, `Net Balance`, `Status`).

All outcomes (`success`, `skipped_duplicate`, `failed`) are persisted in `sheets_sync_logs` and visible directly in **Reports -> Sync Logs**.
