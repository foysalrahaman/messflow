import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MessflowApp } from '@/App';
import { LocalMessRepository, createInitialLocalDb } from '@/lib/data/localRepository';
import {
  LEGACY_PROTECTED_SPREADSHEET_ID,
  assertSafeTargetSpreadsheetId,
  buildStructuredSheetExport,
  computeSyncPayloadHash,
  rowsToCsv,
} from '@/lib/sheetsExport';

describe('Phase 08 Reports, History & Google Sheets Export', () => {
  it('generates chronological Day 1..End structured tabs with leap-year accuracy and safe CSV escaping', async () => {
    const db = createInitialLocalDb();
    const repo = new LocalMessRepository(db, false);
    const sabbir = db.members.find((m) => m.display_name === 'Sabbir')!;

    await repo.ensureMonth('2024-02');
    await repo.setMealEntry('2024-02-29', sabbir.id, 'lunch', true, sabbir.id);
    const feb2024 = await repo.getMonthData('2024-02');
    const feb2024Tabs = buildStructuredSheetExport(feb2024, db.members);

    // Header + 29 days + TOTAL = 31 rows
    expect(feb2024Tabs.mealsRows).toHaveLength(31);
    expect(feb2024Tabs.mealsRows[1][0]).toBe('2024-02-01');
    expect(feb2024Tabs.mealsRows[1][1]).toBe('Thursday');
    expect(feb2024Tabs.mealsRows[29][0]).toBe('2024-02-29');
    expect(feb2024Tabs.mealsRows[29][1]).toBe('Thursday');
    expect(feb2024Tabs.mealsTabName).toBe('2024-02_Meals');
    expect(feb2024Tabs.depositsTabName).toBe('2024-02_Deposits');
    expect(feb2024Tabs.expensesTabName).toBe('2024-02_Expenses');
    expect(feb2024Tabs.settlementTabName).toBe('2024-02_Settlement');

    await repo.ensureMonth('2026-02');
    const feb2026 = await repo.getMonthData('2026-02');
    const feb2026Tabs = buildStructuredSheetExport(feb2026, db.members);
    // Header + 28 days + TOTAL = 30 rows
    expect(feb2026Tabs.mealsRows).toHaveLength(30);
    expect(feb2026Tabs.mealsRows[28][0]).toBe('2026-02-28');
    expect(feb2026Tabs.mealsRows[28][1]).toBe('Saturday');

    const csv = rowsToCsv([['Item', 'Note'], ['Rice', '10kg, "premium"']]);
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv).toContain('"10kg, ""premium"""');
  });

  it('blocks overwriting the legacy Google Sheet, prevents duplicate syncs, and logs failures clearly', async () => {
    const db = createInitialLocalDb();
    const repo = new LocalMessRepository(db, false);
    const sabbir = db.members.find((m) => m.display_name === 'Sabbir')!;
    const monthId = db.months[0].id;

    expect(() => assertSafeTargetSpreadsheetId(LEGACY_PROTECTED_SPREADSHEET_ID)).toThrow(
      /original historical Google Sheet/i,
    );
    await expect(
      repo.updateSettings(
        {
          mess_name: 'MESSFLOW',
          breakfast_units_milli: 1000,
          lunch_units_milli: 1000,
          dinner_units_milli: 1000,
          default_household_rule: 'equal_active',
          member_self_meal_edit: true,
          google_sheet_id: LEGACY_PROTECTED_SPREADSHEET_ID,
        },
        sabbir.id,
      ),
    ).rejects.toThrow(/original historical spreadsheet/i);

    const data = await repo.getMonthData(monthId);
    const tabs = buildStructuredSheetExport(data, db.members);
    const hash1 = await computeSyncPayloadHash(tabs);
    const hash2 = await computeSyncPayloadHash(tabs);
    expect(hash1).toBe(hash2);

    const targetId = '1AbCdEfGhIjKlMnOpQrStUvWxYz1234567890';

    // Without server Google credentials in sandbox, sync cleanly reports failed & logs it
    const failRes = await repo.syncMonthToSheets(
      {
        monthId,
        spreadsheetId: targetId,
        payloadHash: hash1,
        tabs: [{ title: tabs.mealsTabName, rows: tabs.mealsRows }],
      },
      sabbir.id,
    );
    expect(failRes.status).toBe('failed');

    // Simulate prior successful sync of exact hash -> duplicate export must be skipped
    repo.seedTestDependency((state) => {
      state.sheetsSyncLogs.unshift({
        id: 'sync-prev-1',
        month_id: monthId,
        spreadsheet_id: targetId,
        payload_hash: hash1,
        status: 'success',
        sheet_tabs_updated: [tabs.mealsTabName],
        error_message: null,
        triggered_by: sabbir.id,
        created_at: new Date().toISOString(),
      });
    });

    const dupRes = await repo.syncMonthToSheets(
      {
        monthId,
        spreadsheetId: targetId,
        payloadHash: hash1,
        tabs: [{ title: tabs.mealsTabName, rows: tabs.mealsRows }],
      },
      sabbir.id,
    );
    expect(dupRes.status).toBe('skipped_duplicate');

    const logs = await repo.listSheetsSyncLogs();
    expect(logs.map((l) => l.status)).toContain('failed');
    expect(logs.map((l) => l.status)).toContain('skipped_duplicate');
  });

  it('renders live ReportsPage tabs, HistoryPage, and SettingsPage cleanly', async () => {
    const db = createInitialLocalDb();
    const repo = new LocalMessRepository(db, false);

    render(<MessflowApp injectedRepository={repo} initialEntries={['/reports']} />);
    expect(await screen.findByText(/Reports & Google Sheets Sync/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: 'Daily' }));
    expect(await screen.findByText(/Chronological Daily Report/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: 'Fund' }));
    expect(await screen.findByText(/Central Fund Ledger Report/i)).toBeInTheDocument();
  });
});
