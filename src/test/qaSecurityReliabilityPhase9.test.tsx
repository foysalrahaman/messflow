import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MessflowApp } from '@/App';
import { ResponsiveTable } from '@/components/ui/ResponsiveTable';
import { computeMonthAccounting } from '@/lib/accounting';
import { getDaysInMonth, getMonthDates } from '@/lib/calendar';
import { LocalMessRepository, createInitialLocalDb } from '@/lib/data/localRepository';
import { assertNoSecretEnvExposed } from '@/lib/env';
import { normalizeAppError } from '@/lib/errors';
import { LEGACY_PROTECTED_SPREADSHEET_ID } from '@/lib/sheetsExport';

function findMigrationFiles(): string[] {
  const dir = path.resolve(process.cwd(), 'supabase/migrations');
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.sql'))
    .sort()
    .map((f) => path.join(dir, f));
}

describe('Phase 09 — Complete QA, Security & Reliability Suite', () => {
  it('renders every application route cleanly without runtime errors and restricts admin-only /settings', async () => {
    const repo = new LocalMessRepository(createInitialLocalDb(), false);
    const members = await repo.listMembers();
    const sabbir = members.find((m) => m.display_name === 'Sabbir')!;
    const routes = [
      '/dashboard',
      '/meals',
      '/guests',
      '/expenses',
      '/deposits',
      '/fund',
      '/members',
      `/members/${sabbir.id}`,
      '/settlements',
      '/history',
      '/reports',
      '/settings',
    ];

    for (const route of routes) {
      const { unmount } = render(<MessflowApp injectedRepository={repo} initialEntries={[route]} />);
      await waitFor(() => {
        expect(screen.queryByText(/Initializing MESSFLOW/i)).toBeNull();
        expect(screen.queryByText(/Something went wrong/i)).toBeNull();
      });
      unmount();
      cleanup();
    }

    // Switch preview role to member Niyam and verify /settings renders Restricted Access
    const { container } = render(
      <MessflowApp injectedRepository={repo} initialEntries={['/settings']} />,
    );
    await waitFor(() => {
      expect(screen.getByText(/Settings, Audit & Backups/i)).toBeTruthy();
      expect(screen.getByRole('button', { name: /account menu/i })).toBeTruthy();
    });

    fireEvent.click(screen.getByRole('button', { name: /account menu/i }));

    await waitFor(() => {
      expect(container.querySelector('#demo-actor-select')).toBeTruthy();
    });

    const roleSelect = container.querySelector('#demo-actor-select') as HTMLSelectElement;
    const niyam = members.find((m) => m.display_name === 'Niyam')!;
    fireEvent.change(roleSelect, { target: { value: niyam.id } });

    await waitFor(() => {
      expect(screen.getByText(/Access Restricted/i)).toBeTruthy();
      expect(screen.getByText(/does not have permission to view this section/i)).toBeTruthy();
    });
  });

  it('blocks every permission-escalation attempt across admin, manager, member, and viewer roles', async () => {
    const repo = new LocalMessRepository(createInitialLocalDb(), false);
    const initialMembers = await repo.listMembers();
    const sabbir = initialMembers.find((m) => m.display_name === 'Sabbir')!;
    const niyam = initialMembers.find((m) => m.display_name === 'Niyam')!;

    // Admin creates a Viewer and a Manager
    const viewer = await repo.createMember(
      { display_name: 'Auditor', full_name: 'Guest Auditor', role: 'viewer' },
      sabbir.id,
    );
    const manager = await repo.createMember(
      { display_name: 'MarifulMgr', full_name: 'Mariful Manager', role: 'manager' },
      sabbir.id,
    );

    // 1. Member cannot escalate self to admin, create members, update settings, record deposits, or close month
    await expect(
      repo.updateMember(
        { id: niyam.id, display_name: 'Niyam', full_name: 'Niyam', role: 'admin', is_active: true },
        niyam.id,
      ),
    ).rejects.toThrow(/administrators/i);

    await expect(
      repo.createMember({ display_name: 'Rogue', full_name: 'Rogue', role: 'admin' }, niyam.id),
    ).rejects.toThrow(/administrators/i);

    await expect(
      repo.updateSettings(
        {
          mess_name: 'Hijacked',
          breakfast_units_milli: 1000,
          lunch_units_milli: 1000,
          dinner_units_milli: 1000,
          default_household_rule: 'equal_active',
          member_self_meal_edit: true,
        },
        niyam.id,
      ),
    ).rejects.toThrow(/administrators/i);

    // Regular member CAN submit a deposit, which stays pending until Admin approves;
    // regular member CANNOT approve or reject it, and viewer CANNOT submit deposits.
    const pendingDep = await repo.recordDeposit(
      {
        idempotency_key: crypto.randomUUID(),
        member_id: niyam.id,
        amount_paisa: 100000,
        deposit_at: '2026-08-05T10:00:00Z',
        payment_method: 'cash',
      },
      niyam.id,
    );
    expect(pendingDep.approval_status).toBe('pending');

    await expect(repo.approveDeposit(pendingDep.id, true, niyam.id)).rejects.toThrow(
      /administrators/i,
    );
    await expect(
      repo.recordDeposit(
        {
          idempotency_key: crypto.randomUUID(),
          member_id: viewer.id,
          amount_paisa: 100000,
          deposit_at: '2026-08-05T10:00:00Z',
          payment_method: 'cash',
        },
        viewer.id,
      ),
    ).rejects.toThrow(/viewer/i);

    await expect(repo.closeMonth('2026-08', 'hijack', niyam.id)).rejects.toThrow(/administrators/i);

    // 2. Manager can manage operations, but CANNOT update settings, create members, or close month
    await expect(
      repo.createMember({ display_name: 'MgrTry', full_name: 'MgrTry', role: 'member' }, manager.id),
    ).rejects.toThrow(/administrators/i);
    await expect(repo.closeMonth('2026-08', 'mgr close', manager.id)).rejects.toThrow(
      /administrators/i,
    );

    // 3. Viewer cannot mutate ANY meals, guests, or expenses even when member_self_meal_edit is true
    await expect(repo.setMealEntry('2026-08-05', viewer.id, 'lunch', true, viewer.id)).rejects.toThrow(
      /viewer/i,
    );
    await expect(
      repo.addGuestMeal(
        {
          host_member_id: niyam.id,
          guest_name: 'VGuest',
          meal_date: '2026-08-05',
          meal_slot: 'dinner',
          units_milli: 1000,
        },
        viewer.id,
      ),
    ).rejects.toThrow(/viewer/i);
    await expect(
      repo.recordExpense(
        {
          idempotency_key: crypto.randomUUID(),
          expense_date: '2026-08-05',
          category: 'food_market',
          allocation_rule: 'meal_rate',
          amount_paisa: 10000,
          description: 'Viewer try',
          payment_source: 'central_fund',
        },
        viewer.id,
      ),
    ).rejects.toThrow(/viewer/i);

    // 4. Last Active Admin Lockout Guard: sole active admin cannot demote or deactivate themselves
    await expect(
      repo.updateMember(
        { id: sabbir.id, display_name: 'Sabbir', full_name: 'Sabbir', role: 'member', is_active: true },
        sabbir.id,
      ),
    ).rejects.toThrow(/last active administrator/i);

    await expect(
      repo.updateMember(
        { id: sabbir.id, display_name: 'Sabbir', full_name: 'Sabbir', role: 'admin', is_active: false },
        sabbir.id,
      ),
    ).rejects.toThrow(/last active administrator/i);
  });

  it('prevents over-reimbursement reversal, supports historical corrections, and reconciles multi-month carry-forward', async () => {
    const repo = new LocalMessRepository(createInitialLocalDb(), false);
    const members = await repo.listMembers();
    const sabbir = members.find((m) => m.display_name === 'Sabbir')!;
    const niyam = members.find((m) => m.display_name === 'Niyam')!;
    const mariful = members.find((m) => m.display_name === 'Mariful')!;

    await repo.ensureMonth('2026-08');
    // Meals across July -> August transition
    await repo.setMealEntry('2026-08-01', sabbir.id, 'lunch', true, sabbir.id);
    await repo.setMealEntry('2026-08-01', niyam.id, 'lunch', true, sabbir.id);
    await repo.setMealEntry('2026-08-01', mariful.id, 'dinner', true, sabbir.id);
    // Multi-day guest stay hosted by Niyam (2 days)
    const guestRows = await repo.addGuestStay(
      {
        host_member_id: niyam.id,
        guest_name: 'Tariq (Multi-Day)',
        start_date: '2026-08-02',
        end_date: '2026-08-03',
        meal_slots: ['dinner'],
        units_milli: 1000,
      },
      sabbir.id,
    );
    expect(guestRows.length).toBe(2);

    // Deposits & odd-paisa food expenses (50003 paisa -> tests exact Hamilton 0-leak allocation)
    const depSabbir = await repo.recordDeposit(
      {
        idempotency_key: crypto.randomUUID(),
        member_id: sabbir.id,
        amount_paisa: 100000,
        deposit_at: '2026-08-01T09:00:00Z',
        payment_method: 'cash',
      },
      sabbir.id,
    );
    await repo.correctDeposit(
      {
        original_deposit_id: depSabbir.id,
        idempotency_key: crypto.randomUUID(),
        member_id: sabbir.id,
        amount_paisa: 120000,
        deposit_at: '2026-08-01T09:00:00Z',
        payment_method: 'bkash',
        reference_code: 'BK-901',
        reason: 'Adjusted receipt slip',
      },
      sabbir.id,
    );

    const persExp = await repo.recordExpense(
      {
        idempotency_key: crypto.randomUUID(),
        expense_date: '2026-08-02',
        category: 'food_market',
        allocation_rule: 'meal_rate',
        amount_paisa: 50003,
        description: 'Bazar Rice & Fish',
        payment_source: 'personal_member',
        paid_by_member_id: niyam.id,
      },
      sabbir.id,
    );

    // Reimburse Niyam 50003 paisa personally from Central Fund
    const reimb = await repo.payReimbursement(
      {
        idempotency_key: crypto.randomUUID(),
        member_id: niyam.id,
        amount_paisa: 50003,
        payout_at: '2026-08-04T12:00:00Z',
        payment_method: 'cash',
      },
      sabbir.id,
    );

    // Attempting to reverse the personal expense BEFORE reversing reimbursement MUST fail!
    await expect(
      repo.reverseExpense(persExp.id, 'Premature reversal', sabbir.id),
    ).rejects.toThrow(/Reverse the reimbursement payout first/i);

    // Reversing reimbursement first, then reversing expense -> clean reversal & replacement
    await repo.reverseReimbursement(reimb.id, 'Correcting bazar amount first', sabbir.id);
    const correctedExp = await repo.correctExpense(
      {
        original_expense_id: persExp.id,
        idempotency_key: crypto.randomUUID(),
        expense_date: '2026-08-02',
        category: 'food_market',
        allocation_rule: 'meal_rate',
        amount_paisa: 50003,
        description: 'Corrected Bazar Fish',
        payment_source: 'personal_member',
        paid_by_member_id: niyam.id,
        reason: 'Clean replacement after payout reversal',
      },
      sabbir.id,
    );
    expect(correctedExp.supersedes_expense_id).toBe(persExp.id);

    // Re-pay 20000 partial reimbursement -> 30003 remains unpaid payable to Niyam
    await repo.payReimbursement(
      {
        idempotency_key: crypto.randomUUID(),
        member_id: niyam.id,
        amount_paisa: 20000,
        payout_at: '2026-08-05T12:00:00Z',
        payment_method: 'cash',
      },
      sabbir.id,
    );

    // Verify exact Hamilton conservation before close
    const augBundle = await repo.getMonthData('2026-08');
    const augReport = computeMonthAccounting({
      month: augBundle.month,
      members,
      mealEntries: augBundle.mealEntries,
      guestMealEntries: augBundle.guestMealEntries,
      deposits: augBundle.deposits,
      expenses: augBundle.expenses,
      reimbursements: augBundle.reimbursements,
      otherIncomes: augBundle.otherIncomes,
      settlements: augBundle.settlements,
      memberOpeningCreditsPaisa: augBundle.memberOpenings,
    });
    expect(augReport.isBalanced).toBe(true);
    expect(augReport.eligibleFoodExpensePaisa).toBe(50003);
    expect(
      augReport.memberSummaries.reduce(
        (s, m) => s + m.ownFoodLiabilityPaisa + m.guestFoodLiabilityPaisa,
        0,
      ),
    ).toBe(50003);

    // Close August and verify carried balances into September + closed-month lock
    const closing = await repo.closeMonth('2026-08', 'August end', sabbir.id);
    expect(closing.fund_closing_paisa).toBe(100000); // 120000 deposit - 20000 reimb paid

    await expect(
      repo.setMealEntry('2026-08-01', sabbir.id, 'dinner', true, sabbir.id),
    ).rejects.toThrow(/closed/i);

    const sepBundle = await repo.getMonthData('2026-09');
    expect(sepBundle.month.fund_opening_balance_paisa).toBe(100000);
    const marifulSepOpening = sepBundle.memberOpenings[mariful.id];
    expect(marifulSepOpening).toBeLessThan(0); // Unpaid balance carried forward

    // Mariful settles carried debt via Central Fund intermediary in September
    await repo.recordSettlement(
      {
        idempotency_key: crypto.randomUUID(),
        month_id: '2026-09',
        source_month_id: '2026-08',
        member_id: mariful.id,
        direction: 'member_to_fund',
        amount_paisa: Math.abs(marifulSepOpening),
        payment_method: 'cash',
        reference_note: 'Cleared August debt',
      },
      sabbir.id,
    );
    const sepAfter = await repo.getMonthData('2026-09');
    const sepReport = computeMonthAccounting({
      month: sepAfter.month,
      members,
      mealEntries: sepAfter.mealEntries,
      guestMealEntries: sepAfter.guestMealEntries,
      deposits: sepAfter.deposits,
      expenses: sepAfter.expenses,
      reimbursements: sepAfter.reimbursements,
      otherIncomes: sepAfter.otherIncomes,
      settlements: sepAfter.settlements,
      memberOpeningCreditsPaisa: sepAfter.memberOpenings,
    });
    expect(sepReport.memberSummaries.find((m) => m.memberId === mariful.id)?.netBalancePaisa).toBe(
      0,
    );
    expect(sepReport.fundSummary.currentFundBalancePaisa).toBe(100000 + Math.abs(marifulSepOpening));
  });

  it('deduplicates concurrent idempotent retries and recovers cleanly from simulated network failures', async () => {
    const repo = new LocalMessRepository(createInitialLocalDb(), false);
    const members = await repo.listMembers();
    const sabbir = members.find((m) => m.display_name === 'Sabbir')!;
    const arafat = members.find((m) => m.display_name === 'Arafat')!;

    await repo.ensureMonth('2026-10');
    const sharedKey = crypto.randomUUID();

    // 10 simultaneous identical submissions with the SAME idempotency_key -> must post ONCE
    const results = await Promise.all(
      Array.from({ length: 10 }, () =>
        repo.recordDeposit(
          {
            idempotency_key: sharedKey,
            member_id: arafat.id,
            amount_paisa: 50000,
            deposit_at: '2026-10-03T11:00:00Z',
            payment_method: 'bkash',
          },
          sabbir.id,
        ),
      ),
    );
    const uniqueIds = new Set(results.map((r) => r.id));
    expect(uniqueIds.size).toBe(1);
    const octData = await repo.getMonthData('2026-10');
    expect(octData.deposits.filter((d) => !d.is_reversed)).toHaveLength(1);

    // Simulated transient network failure followed by retry using identical idempotency key
    let attempts = 0;
    const retryKey = crypto.randomUUID();
    const flakySubmit = async () => {
      attempts += 1;
      if (attempts === 1) {
        throw new Error('Failed to fetch: upstream timeout');
      }
      return repo.recordDeposit(
        {
          idempotency_key: retryKey,
          member_id: sabbir.id,
          amount_paisa: 30000,
          deposit_at: '2026-10-04T11:00:00Z',
          payment_method: 'cash',
        },
        sabbir.id,
      );
    };

    try {
      await flakySubmit();
      expect.unreachable('First attempt should fail');
    } catch (err) {
      expect(normalizeAppError(err).code).toBe('NETWORK_ERROR');
    }

    const retried = await flakySubmit();
    expect(retried.amount_paisa).toBe(30000);
    // Re-retrying the same idempotency_key does not double-count
    await flakySubmit();
    const finalOct = await repo.getMonthData('2026-10');
    expect(finalOct.deposits).toHaveLength(2);
  });

  it('performs lossless Backup export & validated Restore round-trip and rejects corrupted backups', async () => {
    const sourceRepo = new LocalMessRepository(createInitialLocalDb(), false);
    const members = await sourceRepo.listMembers();
    const sabbir = members.find((m) => m.display_name === 'Sabbir')!;
    const niyam = members.find((m) => m.display_name === 'Niyam')!;

    await sourceRepo.ensureMonth('2026-11');
    await sourceRepo.setMealEntry('2026-11-01', sabbir.id, 'lunch', true, sabbir.id);
    await sourceRepo.recordDeposit(
      {
        idempotency_key: crypto.randomUUID(),
        member_id: niyam.id,
        amount_paisa: 75000,
        deposit_at: '2026-11-01T10:00:00Z',
        payment_method: 'cash',
      },
      sabbir.id,
    );
    await sourceRepo.recordExpense(
      {
        idempotency_key: crypto.randomUUID(),
        expense_date: '2026-11-01',
        category: 'food_market',
        allocation_rule: 'meal_rate',
        amount_paisa: 25000,
        description: 'Chicken & Spice',
        payment_source: 'central_fund',
      },
      sabbir.id,
    );

    const backupJson = sourceRepo.exportBackupJson(sabbir.id);
    const targetRepo = new LocalMessRepository(createInitialLocalDb(), false);
    const targetAdmin = (await targetRepo.listMembers()).find((m) => m.role === 'admin')!;

    // Corrupted / malicious backup payloads must fail safely
    expect(() => targetRepo.restoreBackupJson('{bad-json', targetAdmin.id)).toThrow(/malformed/i);
    expect(() =>
      targetRepo.restoreBackupJson(
        backupJson.replace(
          '"google_sheet_id": null',
          `"google_sheet_id": "${LEGACY_PROTECTED_SPREADSHEET_ID}"`,
        ),
        targetAdmin.id,
      ),
    ).toThrow(/prohibited reference/i);

    // Valid restore matches exact balances and appends RESTORE_BACKUP audit log
    targetRepo.restoreBackupJson(backupJson, targetAdmin.id);
    const srcNov = await sourceRepo.getMonthData('2026-11');
    const dstNov = await targetRepo.getMonthData('2026-11');
    expect(dstNov.deposits[0].amount_paisa).toBe(srcNov.deposits[0].amount_paisa);
    expect(dstNov.expenses[0].amount_paisa).toBe(srcNov.expenses[0].amount_paisa);
    const logs = await targetRepo.listAuditLogs(5);
    expect(logs[0].action).toBe('RESTORE_BACKUP');
  });

  it('passes static RLS, SQL security hardening, and zero frontend secret exposure checks', () => {
    const migrationFiles = findMigrationFiles();
    const combinedSql = migrationFiles.map((f) => fs.readFileSync(f, 'utf8')).join('\n');

    // Every CREATE TABLE has a corresponding ENABLE ROW LEVEL SECURITY statement
    const tableMatches = Array.from(
      combinedSql.matchAll(/CREATE TABLE IF NOT EXISTS public\.([a-z0-9_]+)/gi),
    ).map((m) => m[1]);
    expect(tableMatches.length).toBeGreaterThanOrEqual(17);
    for (const tableName of tableMatches) {
      expect(combinedSql).toMatch(
        new RegExp(`ALTER TABLE public\\.${tableName} ENABLE ROW LEVEL SECURITY`, 'i'),
      );
    }

    // Verify Phase 09 SQL hardening exists in 0009
    const m0009Path = migrationFiles.find((f) => f.includes('0009_phase9_audit_hardening.sql'))!;
    const m0009 = fs.readFileSync(m0009Path, 'utf8');
    expect(m0009).toContain('tmp_food_alloc');
    expect(m0009).toContain('v_other_active_admins = 0');
    expect(m0009).toContain('v_remaining_credits < v_paid_reimb');
    expect(m0009).toContain('FOR UPDATE');
    expect(m0009).toContain(LEGACY_PROTECTED_SPREADSHEET_ID);

    // Ensure secret env detection rejects VITE_ secrets cleanly
    expect(() => assertNoSecretEnvExposed({ VITE_SERVICE_ROLE_KEY: 'x' })).toThrow(/Security violation/i);
    expect(() => assertNoSecretEnvExposed({ VITE_SECRET_KEY: 'x' })).toThrow(/Security violation/i);
  });

  it('handles leap years, calendar ordering, and responsive desktop/mobile markup without overflow', () => {
    expect(getDaysInMonth(2024, 2)).toBe(29);
    expect(getDaysInMonth(2026, 2)).toBe(28);
    expect(getDaysInMonth(2028, 2)).toBe(29);
    expect(getDaysInMonth(2100, 2)).toBe(28);

    const febLeap = getMonthDates('2024-02');
    expect(febLeap[0].date).toBe('2024-02-01');
    expect(febLeap[0].shortWeekday).toBe('Thu');
    expect(febLeap[28].date).toBe('2024-02-29');

    const { container } = render(
      <ResponsiveTable
        rows={[{ id: '1', name: 'Sabbir', bal: '৳ 500.00' }]}
        keyExtractor={(r) => r.id}
        columns={[
          { key: 'name', header: 'Member', render: (r) => r.name },
          { key: 'bal', header: 'Balance', align: 'right', render: (r) => r.bal },
        ]}
      />,
    );
    expect(container.querySelector('.hidden.md\\:block')).toBeTruthy();
    expect(container.querySelector('.md\\:hidden')).toBeTruthy();

    vi.restoreAllMocks();
  });
});
