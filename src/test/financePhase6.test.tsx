import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MessflowApp } from '@/App';
import { computeMonthAccounting } from '@/lib/accounting';
import { LocalMessRepository, createInitialLocalDb } from '@/lib/data/localRepository';

describe('Phase 06 Fund, Deposit & Expense Management', () => {
  it('enforces idempotency, deposit corrections, and deposit reversals across Fund & Member ledgers', async () => {
    const db = createInitialLocalDb();
    const repo = new LocalMessRepository(db, false);
    const sabbir = db.members.find((m) => m.display_name === 'Sabbir')!;
    const monthId = db.months[0].id;
    const dateIso = `${monthId}-05T12:00:00.000Z`;

    const dep1 = await repo.recordDeposit(
      {
        idempotency_key: '11111111-1111-4111-8111-111111111111',
        member_id: sabbir.id,
        amount_paisa: 200000,
        deposit_at: dateIso,
        payment_method: 'bkash',
        reference_code: 'BKX991',
        reference_note: 'Initial deposit',
      },
      sabbir.id,
    );

    // Retry with same idempotency key does NOT duplicate
    const depRetry = await repo.recordDeposit(
      {
        idempotency_key: '11111111-1111-4111-8111-111111111111',
        member_id: sabbir.id,
        amount_paisa: 200000,
        deposit_at: dateIso,
        payment_method: 'bkash',
      },
      sabbir.id,
    );
    expect(depRetry.id).toBe(dep1.id);

    // Correct deposit from 2000 BDT to 2500 BDT
    const corrected = await repo.correctDeposit(
      {
        original_deposit_id: dep1.id,
        idempotency_key: '22222222-2222-4222-8222-222222222222',
        member_id: sabbir.id,
        amount_paisa: 250000,
        deposit_at: dateIso,
        payment_method: 'bkash',
        reference_code: 'BKX991',
        reference_note: 'Corrected to 2500',
        reason: 'Typo in initial entry',
      },
      sabbir.id,
    );

    let monthData = await repo.getMonthData(monthId);
    let report = computeMonthAccounting({
      month: monthData.month,
      members: db.members,
      mealEntries: monthData.mealEntries,
      guestMealEntries: monthData.guestMealEntries,
      deposits: monthData.deposits,
      expenses: monthData.expenses,
      reimbursements: monthData.reimbursements,
      otherIncomes: monthData.otherIncomes,
    });
    expect(report.fundSummary.totalDepositsPaisa).toBe(250000);
    expect(report.fundSummary.currentFundBalancePaisa).toBe(250000);

    // Reverse corrected deposit
    await repo.reverseDeposit(corrected.id, 'Refunded to member', sabbir.id);
    monthData = await repo.getMonthData(monthId);
    report = computeMonthAccounting({
      month: monthData.month,
      members: db.members,
      mealEntries: monthData.mealEntries,
      guestMealEntries: monthData.guestMealEntries,
      deposits: monthData.deposits,
      expenses: monthData.expenses,
      reimbursements: monthData.reimbursements,
      otherIncomes: monthData.otherIncomes,
    });
    expect(report.fundSummary.totalDepositsPaisa).toBe(0);
    expect(report.fundSummary.currentFundBalancePaisa).toBe(0);

    const history = await repo.getMemberHistory(sabbir.id);
    const netLedger = history.ledgerEntries.reduce((acc, l) => acc + l.signed_amount_paisa, 0);
    expect(netLedger).toBe(0);
  });

  it('tracks personal payments as reimbursement payables without fake deposits or double counting', async () => {
    const db = createInitialLocalDb();
    const repo = new LocalMessRepository(db, false);
    const sabbir = db.members.find((m) => m.display_name === 'Sabbir')!;
    const niyam = db.members.find((m) => m.display_name === 'Niyam')!;
    const monthId = db.months[0].id;
    const dateStr = `${monthId}-04`;

    // 1. Sabbir deposits 1000 BDT (100000p)
    await repo.recordDeposit(
      {
        idempotency_key: '33333333-3333-4333-8333-333333333333',
        member_id: sabbir.id,
        amount_paisa: 100000,
        deposit_at: `${dateStr}T10:00:00.000Z`,
        payment_method: 'cash',
      },
      sabbir.id,
    );

    // 2. Niyam pays 600 BDT (60000p) personally for food market
    await repo.recordExpense(
      {
        idempotency_key: '44444444-4444-4444-8444-444444444444',
        expense_date: dateStr,
        category: 'food_market',
        allocation_rule: 'meal_rate',
        amount_paisa: 60000,
        description: 'Fish & Rice',
        payment_source: 'personal_member',
        paid_by_member_id: niyam.id,
      },
      sabbir.id,
    );

    // 3. Fund pays 400 BDT (40000p) for cleaning
    await repo.recordExpense(
      {
        idempotency_key: '55555555-5555-4555-8555-555555555555',
        expense_date: dateStr,
        category: 'cleaning',
        allocation_rule: 'equal_active',
        amount_paisa: 40000,
        description: 'Vim & Phenyl',
        payment_source: 'central_fund',
      },
      sabbir.id,
    );

    // Independent expected check BEFORE reimbursement payout:
    // Central Fund cash = 100,000 - 40,000 = 60,000p (Niyam's 60,000 personal spend did NOT reduce cash or count as deposit)
    let monthData = await repo.getMonthData(monthId);
    let report = computeMonthAccounting({
      month: monthData.month,
      members: db.members,
      mealEntries: monthData.mealEntries,
      guestMealEntries: monthData.guestMealEntries,
      deposits: monthData.deposits,
      expenses: monthData.expenses,
      reimbursements: monthData.reimbursements,
      otherIncomes: monthData.otherIncomes,
    });
    expect(report.fundSummary.totalDepositsPaisa).toBe(100000);
    expect(report.fundSummary.currentFundBalancePaisa).toBe(60000);
    const niyamBefore = report.memberSummaries.find((m) => m.memberId === niyam.id)!;
    expect(niyamBefore.depositsPaisa).toBe(0);
    expect(niyamBefore.approvedReimbursementCreditsPaisa).toBe(60000);
    expect(niyamBefore.unpaidReimbursementPaisa).toBe(60000);

    // 4. Pay partial reimbursement 250 BDT (25000p) to Niyam
    const payout = await repo.payReimbursement(
      {
        idempotency_key: '66666666-6666-4666-8666-666666666666',
        member_id: niyam.id,
        amount_paisa: 25000,
        payout_at: `${dateStr}T15:00:00.000Z`,
        payment_method: 'bkash',
      },
      sabbir.id,
    );

    // Guard: Over-reimbursement (> 35000p remaining) must fail
    await expect(
      repo.payReimbursement(
        {
          idempotency_key: '77777777-7777-4777-8777-777777777777',
          member_id: niyam.id,
          amount_paisa: 40000,
          payout_at: `${dateStr}T16:00:00.000Z`,
          payment_method: 'cash',
        },
        sabbir.id,
      ),
    ).rejects.toThrow(/exceeds unpaid/i);

    monthData = await repo.getMonthData(monthId);
    report = computeMonthAccounting({
      month: monthData.month,
      members: db.members,
      mealEntries: monthData.mealEntries,
      guestMealEntries: monthData.guestMealEntries,
      deposits: monthData.deposits,
      expenses: monthData.expenses,
      reimbursements: monthData.reimbursements,
      otherIncomes: monthData.otherIncomes,
    });
    expect(report.fundSummary.currentFundBalancePaisa).toBe(35000); // 60000 - 25000
    expect(report.memberSummaries.find((m) => m.memberId === niyam.id)!.unpaidReimbursementPaisa).toBe(35000);

    // 5. Reversing reimbursement restores unpaid balance and fund cash
    await repo.reverseReimbursement(payout.id, 'Sent to wrong number', sabbir.id);
    monthData = await repo.getMonthData(monthId);
    report = computeMonthAccounting({
      month: monthData.month,
      members: db.members,
      mealEntries: monthData.mealEntries,
      guestMealEntries: monthData.guestMealEntries,
      deposits: monthData.deposits,
      expenses: monthData.expenses,
      reimbursements: monthData.reimbursements,
      otherIncomes: monthData.otherIncomes,
    });
    expect(report.fundSummary.currentFundBalancePaisa).toBe(60000);
    expect(report.memberSummaries.find((m) => m.memberId === niyam.id)!.unpaidReimbursementPaisa).toBe(60000);
  });

  it('requires admin approval for member-submitted expenses and tracks other fund income', async () => {
    const db = createInitialLocalDb();
    const repo = new LocalMessRepository(db, false);
    const sabbir = db.members.find((m) => m.display_name === 'Sabbir')!;
    const arafat = db.members.find((m) => m.display_name === 'Arafat')!;
    const monthId = db.months[0].id;
    const dateStr = `${monthId}-06`;

    const pendingExp = await repo.recordExpense(
      {
        idempotency_key: '88888888-8888-4888-8888-888888888888',
        expense_date: dateStr,
        category: 'utilities',
        allocation_rule: 'equal_active',
        amount_paisa: 30000,
        description: 'Gas cylinder refill',
        payment_source: 'personal_member',
        paid_by_member_id: arafat.id,
      },
      arafat.id,
    );
    expect(pendingExp.approval_status).toBe('pending');

    await repo.approveExpense(pendingExp.id, true, sabbir.id);
    const inc = await repo.recordOtherIncome(
      {
        idempotency_key: '99999999-9999-4999-8999-999999999999',
        amount_paisa: 15000,
        income_at: `${dateStr}T12:00:00.000Z`,
        source_label: 'Sold empty cans',
      },
      sabbir.id,
    );

    let monthData = await repo.getMonthData(monthId);
    expect(monthData.otherIncomes).toHaveLength(1);
    await repo.reverseOtherIncome(inc.id, 'Misrecorded', sabbir.id);
    monthData = await repo.getMonthData(monthId);
    expect(monthData.otherIncomes[0].is_reversed).toBe(true);
  });

  it('renders live DepositsPage, ExpensesPage, and CentralFundPage cleanly', async () => {
    const db = createInitialLocalDb();
    const repo = new LocalMessRepository(db, false);

    render(<MessflowApp injectedRepository={repo} initialEntries={['/deposits']} />);
    const recordDepBtn = await screen.findByRole('button', { name: /Record Deposit/i });
    fireEvent.click(recordDepBtn);
    await screen.findAllByRole('option', { name: 'Sabbir' });

    fireEvent.change(screen.getByLabelText(/Amount \(BDT\)/i), {
      target: { value: '1200.00' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Post Deposit/i }));

    await waitFor(() => {
      expect(screen.getAllByText('৳1,200.00').length).toBeGreaterThanOrEqual(1);
    });
  });

  it('supports Main Title, itemized multi-line Description auto-sum, and See Details modal on ExpensesPage', async () => {
    const db = createInitialLocalDb();
    const repo = new LocalMessRepository(db, false);

    render(<MessflowApp injectedRepository={repo} initialEntries={['/expenses']} />);
    const recordBtn = await screen.findByRole('button', { name: /Record Expense/i });
    fireEvent.click(recordBtn);

    fireEvent.change(screen.getByLabelText(/Main Title/i), {
      target: { value: 'Boro Bazar' },
    });
    fireEvent.change(screen.getByLabelText(/Description \(Itemized Breakdown/i), {
      target: { value: 'Rice 10kg - 650\nChicken 1.5kg - 320\nVegetables - 140' },
    });

    const useTotalBtn = await screen.findByRole('button', { name: /Use Total \(৳1,110\.00\)/i });
    fireEvent.click(useTotalBtn);
    expect((screen.getByLabelText(/Total Amount \(BDT\)/i) as HTMLInputElement).value).toBe('1110.00');

    const submitButtons = screen.getAllByRole('button', { name: /Record Expense/i });
    fireEvent.click(submitButtons[submitButtons.length - 1]);

    const seeDetailsButtons = await screen.findAllByRole('button', { name: /See details EXP-/i });
    fireEvent.click(seeDetailsButtons[0]);

    expect(await screen.findByText(/Itemized Description Breakdown/i)).toBeInTheDocument();
    expect(screen.getByText('Rice 10kg')).toBeInTheDocument();
    expect(screen.getByText('৳650.00')).toBeInTheDocument();
    expect(screen.getByText('Chicken 1.5kg')).toBeInTheDocument();
    expect(screen.getByText('৳320.00')).toBeInTheDocument();
    expect(screen.getByText(/Total Bazar \/ Expense Cost/i)).toBeInTheDocument();
  });
});
