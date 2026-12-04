/**
 * Clearly labeled DEMO SAMPLE DATA for UI/UX Design Review (Phase 03).
 * Matches verified Phase 02 integer-paisa calculations for Sabbir, Niyam, Mariful & Arafat.
 * Never persisted to PostgreSQL or mixed with live financial records.
 */

export interface DemoMemberBalanceRow {
  id: string;
  name: string;
  role: string;
  openingPaisa: number;
  depositsPaisa: number;
  personalReimbCreditPaisa: number;
  reimbPaidPaisa: number;
  ownMeals: number;
  guestMeals: number;
  foodLiabilityPaisa: number;
  guestLiabilityPaisa: number;
  householdLiabilityPaisa: number;
  totalLiabilityPaisa: number;
  netBalancePaisa: number;
}

export const DEMO_MONTH_SUMMARY = {
  monthId: '2026-12',
  monthLabel: 'December 2026',
  status: 'open' as const,
  liveMillRatePaisa: 10000, // ৳100.00 / meal
  priorMonthMillRatePaisa: 9450, // ৳94.50 (+5.8%)
  totalRegularMeals: 35,
  totalGuestMeals: 6,
  totalMeals: 41,
  foodExpensesPaisa: 410000, // ৳4,100.00
  householdExpensesPaisa: 40000, // ৳400.00
  totalDepositsPaisa: 400000, // ৳4,000.00
  fundOpeningPaisa: 0,
  otherIncomePaisa: 0,
  fundPaidExpensesPaisa: 350000, // ৳3,500.00
  reimbursementsPaidPaisa: 40000, // ৳400.00
  currentFundBalancePaisa: 10000, // ৳100.00
};

export const DEMO_MEMBER_BALANCES: DemoMemberBalanceRow[] = [
  {
    id: 'demo-sabbir',
    name: 'Sabbir',
    role: 'Admin',
    openingPaisa: 0,
    depositsPaisa: 200000,
    personalReimbCreditPaisa: 0,
    reimbPaidPaisa: 0,
    ownMeals: 10,
    guestMeals: 6,
    foodLiabilityPaisa: 100000,
    guestLiabilityPaisa: 60000,
    householdLiabilityPaisa: 10000,
    totalLiabilityPaisa: 170000,
    netBalancePaisa: 30000, // +৳300.00
  },
  {
    id: 'demo-niyam',
    name: 'Niyam',
    role: 'Member',
    openingPaisa: 0,
    depositsPaisa: 150000,
    personalReimbCreditPaisa: 100000,
    reimbPaidPaisa: 40000,
    ownMeals: 10,
    guestMeals: 0,
    foodLiabilityPaisa: 100000,
    guestLiabilityPaisa: 0,
    householdLiabilityPaisa: 10000,
    totalLiabilityPaisa: 110000,
    netBalancePaisa: 100000, // +৳1,000.00 (includes ৳600 unpaid reimbursement)
  },
  {
    id: 'demo-mariful',
    name: 'Mariful',
    role: 'Member',
    openingPaisa: 0,
    depositsPaisa: 50000,
    personalReimbCreditPaisa: 0,
    reimbPaidPaisa: 0,
    ownMeals: 5,
    guestMeals: 0,
    foodLiabilityPaisa: 50000,
    guestLiabilityPaisa: 0,
    householdLiabilityPaisa: 10000,
    totalLiabilityPaisa: 60000,
    netBalancePaisa: -10000, // -৳100.00
  },
  {
    id: 'demo-arafat',
    name: 'Arafat',
    role: 'Member',
    openingPaisa: 0,
    depositsPaisa: 0,
    personalReimbCreditPaisa: 0,
    reimbPaidPaisa: 0,
    ownMeals: 10,
    guestMeals: 0,
    foodLiabilityPaisa: 100000,
    guestLiabilityPaisa: 0,
    householdLiabilityPaisa: 10000,
    totalLiabilityPaisa: 110000,
    netBalancePaisa: -110000, // -৳1,100.00
  },
];

export const DEMO_GUEST_MEALS = [
  {
    id: 'gm-1',
    guestName: 'Tanvir (Cousin)',
    hostName: 'Sabbir',
    dateRange: '2026-12-02 to 2026-12-04',
    slotsSummary: 'Lunch + Dinner (3 days)',
    units: 6,
    estimatedCostPaisa: 60000,
    notes: 'Multi-day apartment visit',
  },
];

export const DEMO_EXPENSES = [
  {
    id: 'exp-1',
    code: 'EXP-202612-A19F02',
    date: '2026-12-04',
    category: 'Food / Market',
    description: 'Beef, Chicken, Rice (10kg), Vegetables',
    paymentSource: 'central_fund' as const,
    paidBy: 'Central Mess Fund',
    amountPaisa: 310000,
    status: 'approved' as const,
  },
  {
    id: 'exp-2',
    code: 'EXP-202612-B42C11',
    date: '2026-12-03',
    category: 'Food / Market',
    description: 'Fish, Eggs, Cooking Oil, Spices',
    paymentSource: 'personal_member' as const,
    paidBy: 'Niyam (Personal)',
    amountPaisa: 100000,
    status: 'approved' as const,
  },
  {
    id: 'exp-3',
    code: 'EXP-202612-C88D04',
    date: '2026-12-01',
    category: 'Cleaning',
    description: 'Vim Liquid, Phenyl, Dish Scrubber, Polythene',
    paymentSource: 'central_fund' as const,
    paidBy: 'Central Mess Fund',
    amountPaisa: 40000,
    status: 'approved' as const,
  },
];

export const DEMO_DEPOSITS = [
  {
    id: 'dep-1',
    txnCode: 'DEP-202612-91AA01',
    member: 'Sabbir',
    dateTime: '2026-12-01 10:15 AM',
    method: 'bKash',
    note: 'December opening deposit',
    amountPaisa: 200000,
    status: 'posted' as const,
  },
  {
    id: 'dep-2',
    txnCode: 'DEP-202612-91AA02',
    member: 'Niyam',
    dateTime: '2026-12-01 11:40 AM',
    method: 'Cash',
    note: 'Handed to mess manager',
    amountPaisa: 150000,
    status: 'posted' as const,
  },
  {
    id: 'dep-3',
    txnCode: 'DEP-202612-91AA03',
    member: 'Mariful',
    dateTime: '2026-12-02 08:20 PM',
    method: 'Nagad',
    note: 'Partial advance',
    amountPaisa: 50000,
    status: 'posted' as const,
  },
];

export const DEMO_HISTORICAL_MONTHS = [
  {
    monthId: '2026-12',
    label: 'December 2026',
    status: 'open' as const,
    daysCount: 31,
    totalMeals: 41,
    millRatePaisa: 10000,
    totalFoodPaisa: 410000,
    totalHouseholdPaisa: 40000,
    totalDepositsPaisa: 400000,
    fundBalancePaisa: 10000,
  },
  {
    monthId: '2026-11',
    label: 'November 2026',
    status: 'closed' as const,
    daysCount: 30,
    totalMeals: 138,
    millRatePaisa: 9450,
    totalFoodPaisa: 1304100,
    totalHouseholdPaisa: 120000,
    totalDepositsPaisa: 1424100,
    fundBalancePaisa: 0,
  },
  {
    monthId: '2026-08',
    label: 'August 2026 (Sheet Ref)',
    status: 'closed' as const,
    daysCount: 31,
    totalMeals: 30,
    millRatePaisa: 4787,
    totalFoodPaisa: 143600,
    totalHouseholdPaisa: 0,
    totalDepositsPaisa: 143600,
    fundBalancePaisa: 0,
  },
  {
    monthId: '2026-07',
    label: 'July 2026 (Sheet Ref)',
    status: 'closed' as const,
    daysCount: 31,
    totalMeals: 79,
    millRatePaisa: 3285,
    totalFoodPaisa: 259500,
    totalHouseholdPaisa: 0,
    totalDepositsPaisa: 259500,
    fundBalancePaisa: 0,
  },
];
