import { describe, expect, it } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MessflowApp } from '@/App';
import { computeMonthAccounting } from '@/lib/accounting';
import { LocalMessRepository, createInitialLocalDb } from '@/lib/data/localRepository';

describe('Phase 07 Accounting Engine, Carryover, Settlements & Live Dashboard', () => {
  it('matches manually verified calculations, carries balances forward on close, and clears via Central Fund settlements', async () => {
    const db = createInitialLocalDb();
    const repo = new LocalMessRepository(db, false);
    const sabbir = db.members.find((m) => m.display_name === 'Sabbir')!;
    const niyam = db.members.find((m) => m.display_name === 'Niyam')!;
    const mariful = db.members.find((m) => m.display_name === 'Mariful')!;
    const arafat = db.members.find((m) => m.display_name === 'Arafat')!;

    // Use a fixed 31-day historical month: 2026-07
    const monthId = '2026-07';
    await repo.ensureMonth(monthId);

    // Deposits: Sabbir 2000, Niyam 1500, Mariful 500, Arafat 0 -> 4000 BDT (400000p)
    await repo.recordDeposit(
      {
        idempotency_key: 'a0000001-0000-4000-8000-000000000001',
        member_id: sabbir.id,
        amount_paisa: 200000,
        deposit_at: '2026-07-01T10:00:00Z',
        payment_method: 'cash',
      },
      sabbir.id,
    );
    await repo.recordDeposit(
      {
        idempotency_key: 'a0000001-0000-4000-8000-000000000002',
        member_id: niyam.id,
        amount_paisa: 150000,
        deposit_at: '2026-07-01T10:00:00Z',
        payment_method: 'cash',
      },
      sabbir.id,
    );
    await repo.recordDeposit(
      {
        idempotency_key: 'a0000001-0000-4000-8000-000000000003',
        member_id: mariful.id,
        amount_paisa: 50000,
        deposit_at: '2026-07-01T10:00:00Z',
        payment_method: 'cash',
      },
      sabbir.id,
    );

    // Meals: Sabbir 10 (days 1..5 lunch+dinner), Niyam 10, Mariful 5, Arafat 10 + Sabbir guest 6 = 41 meals
    const slots2: Array<'lunch' | 'dinner'> = ['lunch', 'dinner'];
    for (let d = 1; d <= 5; d++) {
      const dateStr = `2026-07-0${d}`;
      for (const slot of slots2) {
        await repo.setMealEntry(dateStr, sabbir.id, slot, true, sabbir.id);
        await repo.setMealEntry(dateStr, niyam.id, slot, true, sabbir.id);
        await repo.setMealEntry(dateStr, arafat.id, slot, true, sabbir.id);
      }
      await repo.setMealEntry(dateStr, mariful.id, 'lunch', true, sabbir.id);
    }
    await repo.addGuestStay(
      {
        host_member_id: sabbir.id,
        guest_name: 'Tanvir',
        start_date: '2026-07-02',
        end_date: '2026-07-04',
        meal_slots: ['lunch', 'dinner'],
        units_milli: 1000,
      },
      sabbir.id,
    );

    // Expenses: 3100 food (Central Fund), 1000 food (Niyam Personal), 400 cleaning (Central Fund)
    await repo.recordExpense(
      {
        idempotency_key: 'b0000001-0000-4000-8000-000000000001',
        expense_date: '2026-07-04',
        category: 'food_market',
        allocation_rule: 'meal_rate',
        amount_paisa: 310000,
        description: 'Market Food',
        payment_source: 'central_fund',
      },
      sabbir.id,
    );
    await repo.recordExpense(
      {
        idempotency_key: 'b0000001-0000-4000-8000-000000000002',
        expense_date: '2026-07-04',
        category: 'food_market',
        allocation_rule: 'meal_rate',
        amount_paisa: 100000,
        description: 'Fish & Meat',
        payment_source: 'personal_member',
        paid_by_member_id: niyam.id,
      },
      sabbir.id,
    );
    await repo.recordExpense(
      {
        idempotency_key: 'b0000001-0000-4000-8000-000000000003',
        expense_date: '2026-07-04',
        category: 'cleaning',
        allocation_rule: 'equal_active',
        amount_paisa: 40000,
        description: 'Cleaning supplies',
        payment_source: 'central_fund',
      },
      sabbir.id,
    );

    // Partial reimbursement: 400 BDT (40000p) paid to Niyam
    await repo.payReimbursement(
      {
        idempotency_key: 'c0000001-0000-4000-8000-000000000001',
        member_id: niyam.id,
        amount_paisa: 40000,
        payout_at: '2026-07-05T12:00:00Z',
        payment_method: 'cash',
      },
      sabbir.id,
    );

    const julyData = await repo.getMonthData('2026-07');
    const julyReport = computeMonthAccounting({
      month: julyData.month,
      members: db.members,
      mealEntries: julyData.mealEntries,
      guestMealEntries: julyData.guestMealEntries,
      deposits: julyData.deposits,
      expenses: julyData.expenses,
      reimbursements: julyData.reimbursements,
      otherIncomes: julyData.otherIncomes,
      settlements: julyData.settlements,
      memberOpeningCreditsPaisa: julyData.memberOpenings,
    });

    // Verify against manual hand calculations:
    expect(julyReport.totalMealUnitsMilli).toBe(41000);
    expect(julyReport.liveMillRatePaisa).toBe(10000); // ৳100.00/meal
    expect(julyReport.fundSummary.currentFundBalancePaisa).toBe(10000); // ৳100.00
    expect(julyReport.isBalanced).toBe(true);

    const byName = (name: string) =>
      julyReport.memberSummaries.find((m) => m.displayName === name)!;

    expect(byName('Sabbir').netBalancePaisa).toBe(30000); // +৳300.00
    expect(byName('Sabbir').settlementStatus).toBe('fund_owes_member');
    expect(byName('Niyam').netBalancePaisa).toBe(100000); // +৳1,000.00
    expect(byName('Mariful').netBalancePaisa).toBe(-10000); // -৳100.00
    expect(byName('Mariful').settlementStatus).toBe('member_owes_fund');
    expect(byName('Arafat').netBalancePaisa).toBe(-110000); // -৳1,100.00

    // Close 2026-07 -> balances must carry forward into 2026-08
    const closing = await repo.closeMonth('2026-07', 'July closed', sabbir.id);
    expect(closing.fund_closing_paisa).toBe(10000);

    const augData = await repo.getMonthData('2026-08');
    expect(augData.month.fund_opening_balance_paisa).toBe(10000);
    expect(augData.memberOpenings[sabbir.id]).toBe(30000);
    expect(augData.memberOpenings[niyam.id]).toBe(100000);
    expect(augData.memberOpenings[mariful.id]).toBe(-10000);
    expect(augData.memberOpenings[arafat.id]).toBe(-110000);

    // Clear all carried balances via Central Fund settlements in 2026-08
    await repo.recordSettlement(
      {
        idempotency_key: 'd0000001-0000-4000-8000-000000000001',
        month_id: '2026-08',
        source_month_id: '2026-07',
        member_id: arafat.id,
        direction: 'member_to_fund',
        amount_paisa: 110000,
        payment_method: 'cash',
      },
      sabbir.id,
    );
    await repo.recordSettlement(
      {
        idempotency_key: 'd0000001-0000-4000-8000-000000000002',
        month_id: '2026-08',
        source_month_id: '2026-07',
        member_id: mariful.id,
        direction: 'member_to_fund',
        amount_paisa: 10000,
        payment_method: 'cash',
      },
      sabbir.id,
    );
    await repo.recordSettlement(
      {
        idempotency_key: 'd0000001-0000-4000-8000-000000000003',
        month_id: '2026-08',
        source_month_id: '2026-07',
        member_id: sabbir.id,
        direction: 'fund_to_member',
        amount_paisa: 30000,
        payment_method: 'cash',
      },
      sabbir.id,
    );
    await repo.recordSettlement(
      {
        idempotency_key: 'd0000001-0000-4000-8000-000000000004',
        month_id: '2026-08',
        source_month_id: '2026-07',
        member_id: niyam.id,
        direction: 'fund_to_member',
        amount_paisa: 100000,
        payment_method: 'cash',
      },
      sabbir.id,
    );

    const augAfter = await repo.getMonthData('2026-08');
    const augReport = computeMonthAccounting({
      month: augAfter.month,
      members: db.members,
      mealEntries: augAfter.mealEntries,
      guestMealEntries: augAfter.guestMealEntries,
      deposits: augAfter.deposits,
      expenses: augAfter.expenses,
      reimbursements: augAfter.reimbursements,
      otherIncomes: augAfter.otherIncomes,
      settlements: augAfter.settlements,
      memberOpeningCreditsPaisa: augAfter.memberOpenings,
    });

    expect(augReport.fundSummary.currentFundBalancePaisa).toBe(0);
    for (const ms of augReport.memberSummaries) {
      expect(ms.netBalancePaisa).toBe(0);
      expect(ms.settlementStatus).toBe('settled');
    }
  });

  it('dynamically updates DashboardPage and SettlementsPage from real repository mutations (zero hardcoded values)', async () => {
    const db = createInitialLocalDb();
    const repo = new LocalMessRepository(db, false);
    const sabbir = db.members.find((m) => m.display_name === 'Sabbir')!;
    const monthId = db.months[0].id;
    const dateStr = `${monthId}-02`;

    // Record 1000 BDT deposit, 500 BDT food expense, 200 BDT cleaning expense, and 5 meals
    // Expected: Live Mill Rate = 500 / 5 = ৳100.00, Fund Balance = 1000 - 700 = ৳300.00
    await repo.recordDeposit(
      {
        idempotency_key: 'e0000001-0000-4000-8000-000000000001',
        member_id: sabbir.id,
        amount_paisa: 100000,
        deposit_at: `${dateStr}T10:00:00Z`,
        payment_method: 'cash',
      },
      sabbir.id,
    );
    await repo.recordExpense(
      {
        idempotency_key: 'e0000001-0000-4000-8000-000000000002',
        expense_date: dateStr,
        category: 'food_market',
        allocation_rule: 'meal_rate',
        amount_paisa: 50000,
        description: 'Fresh Groceries',
        payment_source: 'central_fund',
      },
      sabbir.id,
    );
    await repo.recordExpense(
      {
        idempotency_key: 'e0000001-0000-4000-8000-000000000003',
        expense_date: dateStr,
        category: 'cleaning',
        allocation_rule: 'equal_active',
        amount_paisa: 20000,
        description: 'Detergent',
        payment_source: 'central_fund',
      },
      sabbir.id,
    );
    await repo.bulkSetDayMeals(dateStr, sabbir.id, 'all', sabbir.id); // 3 meals
    await repo.setMealEntry(`${monthId}-03`, sabbir.id, 'lunch', true, sabbir.id); // 4
    await repo.setMealEntry(`${monthId}-03`, sabbir.id, 'dinner', true, sabbir.id); // 5

    render(<MessflowApp injectedRepository={repo} initialEntries={['/dashboard']} />);

    await waitFor(() => {
      expect(screen.getAllByText('৳100.00').length).toBeGreaterThanOrEqual(1); // Live Mill Rate
      expect(screen.getAllByText('৳300.00').length).toBeGreaterThanOrEqual(1); // Fund Balance
      expect(screen.getAllByText('৳1,000.00').length).toBeGreaterThanOrEqual(1); // Monthly Deposits
      expect(screen.getAllByText('৳700.00').length).toBeGreaterThanOrEqual(1); // Monthly Expenses
      expect(screen.getByText('Fresh Groceries')).toBeInTheDocument();
      expect(screen.getByText(/Daily Activity & Trend/i)).toBeInTheDocument();
    });
  });
});
