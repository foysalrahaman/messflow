import { describe, expect, it } from 'vitest';
import { allocateHamilton, computeMonthAccounting } from '@/lib/accounting';
import { createInitialLocalDb } from '@/lib/data/localRepository';

describe('accounting engine (integer paisa)', () => {
  it('allocates exact paisa via Hamilton largest remainder with zero rounding leak', () => {
    const shares = allocateHamilton(10000, [
      { key: 'a', weight: 1000 },
      { key: 'b', weight: 1000 },
      { key: 'c', weight: 1000 },
    ]);
    const values = Array.from(shares.values());
    expect(values.reduce((acc, v) => acc + v, 0)).toBe(10000);
    expect(values.sort((x, y) => x - y)).toEqual([3333, 3333, 3334]);
  });

  it('handles zero meals safely without division errors', () => {
    const db = createInitialLocalDb();
    const month = db.months[0];
    const admin = db.members[0];

    const report = computeMonthAccounting({
      month,
      members: db.members,
      mealEntries: [],
      guestMealEntries: [],
      deposits: [],
      expenses: [
        {
          id: 'e1',
          expense_code: 'EXP-1',
          idempotency_key: 'k1',
          month_id: month.id,
          expense_date: month.start_date,
          category: 'food_market',
          is_food_eligible: true,
          allocation_rule: 'meal_rate',
          amount_paisa: 50000,
          description: 'Rice',
          payment_source: 'central_fund',
          paid_by_member_id: null,
          approval_status: 'approved',
          approved_by: admin.id,
          approved_at: new Date().toISOString(),
          receipt_path: null,
          recorded_by: admin.id,
          is_reversed: false,
          reversed_at: null,
          reversed_by: null,
          reversal_reason: null,
          created_at: new Date().toISOString(),
        },
      ],
      reimbursements: [],
      otherIncomes: [],
    });

    expect(report.hasZeroMeals).toBe(true);
    expect(report.liveMillRatePaisa).toBe(0);
    expect(report.unallocatedFoodExpensePaisa).toBe(50000);
    expect(report.isBalanced).toBe(true);
  });

  it('separates central fund expenses, personal reimbursements, guest meals, and preserves fund invariant', () => {
    const db = createInitialLocalDb();
    const month = db.months[0];
    const sabbir = db.members.find((m) => m.display_name === 'Sabbir')!;
    const niyam = db.members.find((m) => m.display_name === 'Niyam')!;

    // Sabbir deposits 1000 BDT (100000 paisa)
    // Sabbir spends 400 BDT from Central Fund (food)
    // Niyam spends 600 BDT personally (food) -> reimbursement credit +600 BDT
    // Household cleaning expense 200 BDT paid from Central Fund (equal split across 4 active members = 50 BDT each)
    // Meals: Sabbir 8 + 2 guest = 10; Niyam 10 -> Total 20 meals -> Mill rate = 1000 / 20 = 50 BDT
    const report = computeMonthAccounting({
      month,
      members: db.members,
      mealEntries: [
        {
          id: 'm1',
          month_id: month.id,
          member_id: sabbir.id,
          meal_date: month.start_date,
          meal_slot: 'lunch',
          units_milli: 8000,
          is_active: true,
          updated_by: sabbir.id,
          updated_at: new Date().toISOString(),
        },
        {
          id: 'm2',
          month_id: month.id,
          member_id: niyam.id,
          meal_date: month.start_date,
          meal_slot: 'lunch',
          units_milli: 10000,
          is_active: true,
          updated_by: sabbir.id,
          updated_at: new Date().toISOString(),
        },
      ],
      guestMealEntries: [
        {
          id: 'g1',
          month_id: month.id,
          host_member_id: sabbir.id,
          guest_name: 'Friend',
          meal_date: month.start_date,
          meal_slot: 'dinner',
          units_milli: 2000,
          notes: null,
          is_voided: false,
          recorded_by: sabbir.id,
          created_at: new Date().toISOString(),
        },
      ],
      deposits: [
        {
          id: 'd1',
          transaction_code: 'DEP-1',
          idempotency_key: 'kd1',
          month_id: month.id,
          member_id: sabbir.id,
          amount_paisa: 100000,
          deposit_at: new Date().toISOString(),
          payment_method: 'cash',
          reference_note: null,
          recorded_by: sabbir.id,
          is_reversed: false,
          reversed_at: null,
          reversed_by: null,
          reversal_reason: null,
          created_at: new Date().toISOString(),
        },
      ],
      expenses: [
        {
          id: 'e1',
          expense_code: 'EXP-1',
          idempotency_key: 'ke1',
          month_id: month.id,
          expense_date: month.start_date,
          category: 'food_market',
          is_food_eligible: true,
          allocation_rule: 'meal_rate',
          amount_paisa: 40000,
          description: 'Bazar from fund',
          payment_source: 'central_fund',
          paid_by_member_id: null,
          approval_status: 'approved',
          approved_by: sabbir.id,
          approved_at: new Date().toISOString(),
          receipt_path: null,
          recorded_by: sabbir.id,
          is_reversed: false,
          reversed_at: null,
          reversed_by: null,
          reversal_reason: null,
          created_at: new Date().toISOString(),
        },
        {
          id: 'e2',
          expense_code: 'EXP-2',
          idempotency_key: 'ke2',
          month_id: month.id,
          expense_date: month.start_date,
          category: 'food_market',
          is_food_eligible: true,
          allocation_rule: 'meal_rate',
          amount_paisa: 60000,
          description: 'Meat personal',
          payment_source: 'personal_member',
          paid_by_member_id: niyam.id,
          approval_status: 'approved',
          approved_by: sabbir.id,
          approved_at: new Date().toISOString(),
          receipt_path: null,
          recorded_by: sabbir.id,
          is_reversed: false,
          reversed_at: null,
          reversed_by: null,
          reversal_reason: null,
          created_at: new Date().toISOString(),
        },
        {
          id: 'e3',
          expense_code: 'EXP-3',
          idempotency_key: 'ke3',
          month_id: month.id,
          expense_date: month.start_date,
          category: 'cleaning',
          is_food_eligible: false,
          allocation_rule: 'equal_active',
          amount_paisa: 20000,
          description: 'Vim & Phenyl',
          payment_source: 'central_fund',
          paid_by_member_id: null,
          approval_status: 'approved',
          approved_by: sabbir.id,
          approved_at: new Date().toISOString(),
          receipt_path: null,
          recorded_by: sabbir.id,
          is_reversed: false,
          reversed_at: null,
          reversed_by: null,
          reversal_reason: null,
          created_at: new Date().toISOString(),
        },
      ],
      reimbursements: [
        {
          id: 'r1',
          payout_code: 'RMB-1',
          idempotency_key: 'kr1',
          month_id: month.id,
          member_id: niyam.id,
          amount_paisa: 30000,
          payout_at: new Date().toISOString(),
          payment_method: 'bkash',
          reference_note: 'Partial reimbursement',
          recorded_by: sabbir.id,
          is_reversed: false,
          created_at: new Date().toISOString(),
        },
      ],
      otherIncomes: [],
    });

    expect(report.liveMillRatePaisa).toBe(5000); // 50.00 BDT/meal
    // Fund Balance = 0 + 1000 - (400 + 200) - 300 = +100 BDT (10000 paisa)
    expect(report.fundSummary.currentFundBalancePaisa).toBe(10000);
    expect(report.isBalanced).toBe(true);

    const sabbirSummary = report.memberSummaries.find((s) => s.memberId === sabbir.id)!;
    expect(sabbirSummary.ownFoodLiabilityPaisa).toBe(40000);
    expect(sabbirSummary.guestFoodLiabilityPaisa).toBe(10000);
    expect(sabbirSummary.householdLiabilityPaisa).toBe(5000);
    // Sabbir Net = 1000 - (400 + 100 + 50) = +450 BDT (45000 paisa)
    expect(sabbirSummary.netBalancePaisa).toBe(45000);

    const niyamSummary = report.memberSummaries.find((s) => s.memberId === niyam.id)!;
    expect(niyamSummary.approvedReimbursementCreditsPaisa).toBe(60000);
    expect(niyamSummary.reimbursementsPaidPaisa).toBe(30000);
    expect(niyamSummary.unpaidReimbursementPaisa).toBe(30000);
    // Niyam Net = 0 + 600 - (500 + 50) - 300 = -250 BDT (-25000 paisa)
    expect(niyamSummary.netBalancePaisa).toBe(-25000);
  });

  it('splits shared household expenses equally across all members including inactive meal-takers', () => {
    const db = createInitialLocalDb();
    const month = db.months[0];
    const admin = db.members.find((m) => m.role === 'admin')!;
    const arafat = db.members.find((m) => m.display_name === 'Arafat')!;
    arafat.is_active = false;

    const report = computeMonthAccounting({
      month,
      members: db.members,
      mealEntries: [],
      guestMealEntries: [],
      deposits: [],
      expenses: [
        {
          id: 'hh-1',
          expense_code: 'EXP-HH-1',
          idempotency_key: 'hh-k1',
          month_id: month.id,
          expense_date: month.start_date,
          category: 'utilities',
          is_food_eligible: false,
          allocation_rule: 'equal_active',
          amount_paisa: 40000, // 400 BDT split among 4 members = 100 BDT each
          description: 'WiFi & Shared Supplies',
          payment_source: 'central_fund',
          paid_by_member_id: null,
          approval_status: 'approved',
          approved_by: admin.id,
          approved_at: new Date().toISOString(),
          receipt_path: null,
          recorded_by: admin.id,
          is_reversed: false,
          reversed_at: null,
          reversed_by: null,
          reversal_reason: null,
          created_at: new Date().toISOString(),
        },
      ],
      reimbursements: [],
      otherIncomes: [],
      defaultHouseholdRule: 'equal_active',
    });

    const arafatSummary = report.memberSummaries.find((s) => s.memberId === arafat.id)!;
    expect(arafatSummary.isActive).toBe(false);
    expect(arafatSummary.householdLiabilityPaisa).toBe(10000);
    expect(report.isBalanced).toBe(true);
  });
});
