import type {
  AccountingMonth,
  Deposit,
  Expense,
  ExtraMemberCharge,
  FundOtherIncome,
  GuestMealEntry,
  MealEntry,
  Member,
  ReimbursementPayout,
  SettlementTransaction,
} from '@/types/domain';

export interface WeightShare {
  key: string;
  weight: number;
}

/**
 * Deterministic Largest-Remainder (Hamilton) allocation in pure integer arithmetic.
 * Guarantees sum(allocated) === totalPaisa whenever totalWeight > 0.
 */
export function allocateHamilton(
  totalPaisa: number,
  shares: readonly WeightShare[],
): Map<string, number> {
  const result = new Map<string, number>();
  for (const s of shares) {
    result.set(s.key, 0);
  }
  if (totalPaisa === 0 || shares.length === 0) {
    return result;
  }

  let totalWeight = 0;
  for (const s of shares) {
    totalWeight += Math.max(0, Math.trunc(s.weight));
  }
  if (totalWeight <= 0) {
    return result;
  }

  const sign = totalPaisa < 0 ? -1 : 1;
  const absTotal = Math.abs(Math.trunc(totalPaisa));

  const rows = shares.map((s) => {
    const w = Math.max(0, Math.trunc(s.weight));
    const num = absTotal * w;
    const base = Math.floor(num / totalWeight);
    const rem = num % totalWeight;
    return { key: s.key, base, rem };
  });

  let allocatedSum = 0;
  for (const r of rows) {
    allocatedSum += r.base;
    result.set(r.key, r.base);
  }

  let leftover = absTotal - allocatedSum;
  rows.sort((a, b) => {
    if (b.rem !== a.rem) return b.rem - a.rem;
    return a.key.localeCompare(b.key);
  });

  for (let i = 0; i < rows.length && leftover > 0; i++) {
    const row = rows[i];
    result.set(row.key, (result.get(row.key) ?? 0) + 1);
    leftover -= 1;
  }

  if (sign < 0) {
    for (const [k, v] of result.entries()) {
      result.set(k, -v);
    }
  }

  return result;
}

export interface FundSummary {
  openingBalancePaisa: number;
  totalDepositsPaisa: number;
  totalOtherIncomePaisa: number;
  fundPaidExpensesPaisa: number;
  reimbursementsPaidPaisa: number;
  settlementInflowPaisa: number;
  settlementOutflowPaisa: number;
  currentFundBalancePaisa: number;
}

export type SettlementStatus = 'member_owes_fund' | 'fund_owes_member' | 'settled';

export interface MemberFinancialSummary {
  memberId: string;
  displayName: string;
  isActive: boolean;
  openingCreditPaisa: number;
  depositsPaisa: number;
  approvedReimbursementCreditsPaisa: number;
  reimbursementsPaidPaisa: number;
  unpaidReimbursementPaisa: number;
  settlementInflowPaisa: number;
  settlementOutflowPaisa: number;
  ownMealUnitsMilli: number;
  guestMealUnitsMilli: number;
  totalMealUnitsMilli: number;
  ownFoodLiabilityPaisa: number;
  guestFoodLiabilityPaisa: number;
  foodLiabilityPaisa: number;
  householdLiabilityPaisa: number;
  otherChargesPaisa: number;
  totalLiabilityPaisa: number;
  netBalancePaisa: number;
  settlementStatus: SettlementStatus;
}

export interface MonthAccountingReport {
  monthId: string;
  totalRegularMealUnitsMilli: number;
  totalGuestMealUnitsMilli: number;
  totalMealUnitsMilli: number;
  eligibleFoodExpensePaisa: number;
  householdExpensePaisa: number;
  totalExpensesPaisa: number;
  /** Live Mill Rate in paisa per 1.000 meal (0 when totalMealUnitsMilli === 0) */
  liveMillRatePaisa: number;
  hasZeroMeals: boolean;
  fundSummary: FundSummary;
  memberSummaries: MemberFinancialSummary[];
  /** True when member equity + fund equity reconcile to exact paisa */
  isBalanced: boolean;
  unallocatedFoodExpensePaisa: number;
  unallocatedHouseholdExpensePaisa: number;
}

export interface ComputeMonthAccountingInput {
  month: AccountingMonth;
  members: Member[];
  mealEntries: MealEntry[];
  guestMealEntries: GuestMealEntry[];
  deposits: Deposit[];
  expenses: Expense[];
  reimbursements: ReimbursementPayout[];
  otherIncomes: FundOtherIncome[];
  settlements?: SettlementTransaction[];
  extraCharges?: ExtraMemberCharge[];
  /** Per-member opening credit carried into this month (or initial_opening_balance_paisa on first month) */
  memberOpeningCreditsPaisa?: Record<string, number>;
  defaultHouseholdRule?: 'equal_active' | 'meal_proportional';
}

export function computeMonthAccounting(input: ComputeMonthAccountingInput): MonthAccountingReport {
  const {
    month,
    members,
    mealEntries,
    guestMealEntries,
    deposits,
    expenses,
    reimbursements,
    otherIncomes,
    settlements = [],
    extraCharges = [],
    memberOpeningCreditsPaisa,
    defaultHouseholdRule = 'equal_active',
  } = input;

  // 1. Meal totals (only active regular entries and non-voided guest entries in this month)
  const ownMealsByMember = new Map<string, number>();
  const guestMealsByHost = new Map<string, number>();
  for (const m of members) {
    ownMealsByMember.set(m.id, 0);
    guestMealsByHost.set(m.id, 0);
  }

  let totalRegularMealUnitsMilli = 0;
  for (const entry of mealEntries) {
    if (entry.month_id !== month.id || !entry.is_active) continue;
    ownMealsByMember.set(
      entry.member_id,
      (ownMealsByMember.get(entry.member_id) ?? 0) + entry.units_milli,
    );
    totalRegularMealUnitsMilli += entry.units_milli;
  }

  let totalGuestMealUnitsMilli = 0;
  for (const guest of guestMealEntries) {
    if (guest.month_id !== month.id || guest.is_voided) continue;
    guestMealsByHost.set(
      guest.host_member_id,
      (guestMealsByHost.get(guest.host_member_id) ?? 0) + guest.units_milli,
    );
    totalGuestMealUnitsMilli += guest.units_milli;
  }

  const totalMealUnitsMilli = totalRegularMealUnitsMilli + totalGuestMealUnitsMilli;

  // 2. Deposits, Other Income, Reimbursements, Settlements, and Expenses
  const depositsByMember = new Map<string, number>();
  let totalDepositsPaisa = 0;
  for (const dep of deposits) {
    if (dep.month_id !== month.id || dep.is_reversed) continue;
    if ((dep.approval_status ?? 'approved') !== 'approved') continue;
    depositsByMember.set(dep.member_id, (depositsByMember.get(dep.member_id) ?? 0) + dep.amount_paisa);
    totalDepositsPaisa += dep.amount_paisa;
  }

  let totalOtherIncomePaisa = 0;
  for (const inc of otherIncomes) {
    if (inc.month_id !== month.id || inc.is_reversed) continue;
    totalOtherIncomePaisa += inc.amount_paisa;
  }

  const reimbPaidByMember = new Map<string, number>();
  let reimbursementsPaidPaisa = 0;
  for (const rmb of reimbursements) {
    if (rmb.month_id !== month.id || rmb.is_reversed) continue;
    reimbPaidByMember.set(rmb.member_id, (reimbPaidByMember.get(rmb.member_id) ?? 0) + rmb.amount_paisa);
    reimbursementsPaidPaisa += rmb.amount_paisa;
  }

  const stlInByMember = new Map<string, number>();
  const stlOutByMember = new Map<string, number>();
  let settlementInflowPaisa = 0;
  let settlementOutflowPaisa = 0;
  for (const stl of settlements) {
    if (stl.month_id !== month.id || stl.is_reversed) continue;
    if (stl.direction === 'member_to_fund') {
      settlementInflowPaisa += stl.amount_paisa;
      stlInByMember.set(stl.member_id, (stlInByMember.get(stl.member_id) ?? 0) + stl.amount_paisa);
    } else {
      settlementOutflowPaisa += stl.amount_paisa;
      stlOutByMember.set(stl.member_id, (stlOutByMember.get(stl.member_id) ?? 0) + stl.amount_paisa);
    }
  }

  const reimbCreditsByMember = new Map<string, number>();
  let eligibleFoodExpensePaisa = 0;
  let householdExpensePaisa = 0;
  let fundPaidExpensesPaisa = 0;
  const approvedHouseholdExpenses: Expense[] = [];

  for (const exp of expenses) {
    if (exp.month_id !== month.id || exp.is_reversed || exp.approval_status !== 'approved') {
      continue;
    }
    if (exp.payment_source === 'central_fund') {
      fundPaidExpensesPaisa += exp.amount_paisa;
    } else if (exp.payment_source === 'personal_member' && exp.paid_by_member_id) {
      reimbCreditsByMember.set(
        exp.paid_by_member_id,
        (reimbCreditsByMember.get(exp.paid_by_member_id) ?? 0) + exp.amount_paisa,
      );
    }

    if (exp.is_food_eligible) {
      eligibleFoodExpensePaisa += exp.amount_paisa;
    } else {
      householdExpensePaisa += exp.amount_paisa;
      approvedHouseholdExpenses.push(exp);
    }
  }

  let totalExtraChargesPaisa = 0;
  const extraChargesByMember = new Map<string, number>();
  for (const ch of extraCharges) {
    if (ch.month_id !== month.id) continue;
    totalExtraChargesPaisa += ch.amount_paisa;
    extraChargesByMember.set(
      ch.member_id,
      (extraChargesByMember.get(ch.member_id) ?? 0) + ch.amount_paisa,
    );
  }
  const extraOffsetPaisa = Math.min(eligibleFoodExpensePaisa, totalExtraChargesPaisa);
  eligibleFoodExpensePaisa -= extraOffsetPaisa;

  const totalExpensesPaisa = eligibleFoodExpensePaisa + extraOffsetPaisa + householdExpensePaisa;
  const currentFundBalancePaisa =
    month.fund_opening_balance_paisa +
    totalDepositsPaisa +
    totalOtherIncomePaisa +
    settlementInflowPaisa -
    fundPaidExpensesPaisa -
    reimbursementsPaidPaisa -
    settlementOutflowPaisa;

  // 3. Live Mill Rate & Food Liability Allocation (Hamilton by own vs guest buckets)
  const hasZeroMeals = totalMealUnitsMilli === 0;
  const liveMillRatePaisa = hasZeroMeals
    ? 0
    : Math.round((eligibleFoodExpensePaisa * 1000) / totalMealUnitsMilli);

  const foodBuckets: WeightShare[] = [];
  for (const m of members) {
    const own = ownMealsByMember.get(m.id) ?? 0;
    const gst = guestMealsByHost.get(m.id) ?? 0;
    if (own > 0) foodBuckets.push({ key: `${m.id}:own`, weight: own });
    if (gst > 0) foodBuckets.push({ key: `${m.id}:guest`, weight: gst });
  }

  const allocatedFood = allocateHamilton(eligibleFoodExpensePaisa, foodBuckets);
  const unallocatedFoodExpensePaisa = hasZeroMeals ? eligibleFoodExpensePaisa : 0;

  // 4. Household Expense Allocation
  const householdByMember = new Map<string, number>();
  for (const m of members) {
    householdByMember.set(m.id, 0);
  }

  let unallocatedHouseholdExpensePaisa = 0;
  // Shared household costs (utilities, cleaning, shared purchases) split equally across all mess members,
  // including members marked inactive for daily meals.
  const splitMembers = members.length > 0 ? members : [];
  const mealSharesForHousehold: WeightShare[] = members
    .map((m) => ({
      key: m.id,
      weight: (ownMealsByMember.get(m.id) ?? 0) + (guestMealsByHost.get(m.id) ?? 0),
    }))
    .filter((s) => s.weight > 0);

  for (const exp of approvedHouseholdExpenses) {
    const rule =
      exp.allocation_rule === 'meal_proportional' || exp.allocation_rule === 'equal_active'
        ? exp.allocation_rule
        : defaultHouseholdRule;

    let shares: WeightShare[];
    if (rule === 'meal_proportional') {
      shares =
        mealSharesForHousehold.length > 0
          ? mealSharesForHousehold
          : splitMembers.map((m) => ({ key: m.id, weight: 1 }));
    } else {
      shares = splitMembers.map((m) => ({ key: m.id, weight: 1 }));
    }

    if (shares.length === 0) {
      unallocatedHouseholdExpensePaisa += exp.amount_paisa;
      continue;
    }

    const split = allocateHamilton(exp.amount_paisa, shares);
    for (const [mid, sharePaisa] of split.entries()) {
      householdByMember.set(mid, (householdByMember.get(mid) ?? 0) + sharePaisa);
    }
  }

  // 5. Assemble Member Financial Summaries
  const memberSummaries: MemberFinancialSummary[] = members.map((m) => {
    const openingCreditPaisa = memberOpeningCreditsPaisa
      ? (memberOpeningCreditsPaisa[m.id] ?? m.initial_opening_balance_paisa)
      : m.initial_opening_balance_paisa;
    const depositsPaisa = depositsByMember.get(m.id) ?? 0;
    const approvedReimbursementCreditsPaisa = reimbCreditsByMember.get(m.id) ?? 0;
    const reimbPaid = reimbPaidByMember.get(m.id) ?? 0;
    const unpaidReimbursementPaisa = approvedReimbursementCreditsPaisa - reimbPaid;
    const stlIn = stlInByMember.get(m.id) ?? 0;
    const stlOut = stlOutByMember.get(m.id) ?? 0;

    const ownMealUnitsMilli = ownMealsByMember.get(m.id) ?? 0;
    const guestMealUnitsMilli = guestMealsByHost.get(m.id) ?? 0;
    const ownFoodLiabilityPaisa = allocatedFood.get(`${m.id}:own`) ?? 0;
    const guestFoodLiabilityPaisa = allocatedFood.get(`${m.id}:guest`) ?? 0;
    const foodLiabilityPaisa = ownFoodLiabilityPaisa + guestFoodLiabilityPaisa;
    const householdLiabilityPaisa = householdByMember.get(m.id) ?? 0;
    const otherChargesPaisa = extraChargesByMember.get(m.id) ?? 0;
    const totalLiabilityPaisa = foodLiabilityPaisa + householdLiabilityPaisa + otherChargesPaisa;

    const netBalancePaisa =
      openingCreditPaisa +
      depositsPaisa +
      approvedReimbursementCreditsPaisa +
      stlIn -
      totalLiabilityPaisa -
      reimbPaid -
      stlOut;

    const settlementStatus: SettlementStatus =
      netBalancePaisa < 0
        ? 'member_owes_fund'
        : netBalancePaisa > 0
          ? 'fund_owes_member'
          : 'settled';

    return {
      memberId: m.id,
      displayName: m.display_name,
      isActive: m.is_active,
      openingCreditPaisa,
      depositsPaisa,
      approvedReimbursementCreditsPaisa,
      reimbursementsPaidPaisa: reimbPaid,
      unpaidReimbursementPaisa,
      settlementInflowPaisa: stlIn,
      settlementOutflowPaisa: stlOut,
      ownMealUnitsMilli,
      guestMealUnitsMilli,
      totalMealUnitsMilli: ownMealUnitsMilli + guestMealUnitsMilli,
      ownFoodLiabilityPaisa,
      guestFoodLiabilityPaisa,
      foodLiabilityPaisa,
      householdLiabilityPaisa,
      otherChargesPaisa,
      totalLiabilityPaisa,
      netBalancePaisa,
      settlementStatus,
    };
  });

  // 6. Accounting Invariant Check
  const sumNet = memberSummaries.reduce((acc, s) => acc + s.netBalancePaisa, 0);
  const sumOpenings = memberSummaries.reduce((acc, s) => acc + s.openingCreditPaisa, 0);
  const openingEquityGap = month.fund_opening_balance_paisa - sumOpenings;
  const expectedFundBalance =
    sumNet +
    openingEquityGap +
    totalOtherIncomePaisa -
    unallocatedFoodExpensePaisa -
    unallocatedHouseholdExpensePaisa;

  return {
    monthId: month.id,
    totalRegularMealUnitsMilli,
    totalGuestMealUnitsMilli,
    totalMealUnitsMilli,
    eligibleFoodExpensePaisa,
    householdExpensePaisa,
    totalExpensesPaisa,
    liveMillRatePaisa,
    hasZeroMeals,
    fundSummary: {
      openingBalancePaisa: month.fund_opening_balance_paisa,
      totalDepositsPaisa,
      totalOtherIncomePaisa,
      fundPaidExpensesPaisa,
      reimbursementsPaidPaisa,
      settlementInflowPaisa,
      settlementOutflowPaisa,
      currentFundBalancePaisa,
    },
    memberSummaries,
    isBalanced: expectedFundBalance === currentFundBalancePaisa,
    unallocatedFoodExpensePaisa,
    unallocatedHouseholdExpensePaisa,
  };
}
