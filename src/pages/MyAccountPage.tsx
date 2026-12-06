import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  CheckCircle2,
  Clock,
  Coffee,
  Home,
  Receipt,
  TrendingUp,
  User,
  Utensils,
  Wallet,
} from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { useLanguage } from '@/contexts/LanguageContext';
import {
  Badge,
  Card,
  CurrencyText,
  EmptyState,
  PageHeader,
  SkeletonRow,
  StatCard,
  Tabs,
} from '@/components/ui/Primitives';
import { computeMonthAccounting } from '@/lib/accounting';
import { getMonthDates } from '@/lib/calendar';
import { formatBdt, formatMealUnits } from '@/lib/money';
import type { Member } from '@/types/domain';

function getBillEmoji(title: string): string {
  const t = title.toLowerCase();
  if (t.includes('rent') || t.includes('vara') || t.includes('basha')) return '🏠';
  if (t.includes('wifi') || t.includes('net') || t.includes('internet')) return '📶';
  if (t.includes('electr') || t.includes('current') || t.includes('bidyut')) return '⚡';
  if (t.includes('gas')) return '🔥';
  if (t.includes('water') || t.includes('pani')) return '💧';
  if (t.includes('bua') || t.includes('maid')) return '🧹';
  return '🧾';
}

export function MyAccountPage({
  activeMonthId,
  members,
}: {
  activeMonthId: string;
  members: Member[];
}) {
  const { repository, currentMember } = useAuth();
  const { t } = useLanguage();
  const [selectedMemberId, setSelectedMemberId] = useState<string>('');
  const [historyTab, setHistoryTab] = useState<'meals' | 'extra' | 'deposits'>('meals');

  const isAdminOrManager = currentMember?.role === 'admin' || currentMember?.role === 'manager';
  const targetMember = useMemo(() => {
    if (isAdminOrManager && selectedMemberId) {
      const found = members.find((m) => m.id === selectedMemberId);
      if (found) return found;
    }
    return currentMember ?? members[0] ?? null;
  }, [isAdminOrManager, selectedMemberId, members, currentMember]);

  const monthQuery = useQuery({
    queryKey: ['month-data', activeMonthId],
    queryFn: () => repository.getMonthData(activeMonthId),
    enabled: Boolean(currentMember),
  });

  const extraChargesQuery = useQuery({
    queryKey: ['extra-charges', activeMonthId],
    queryFn: () => repository.listExtraCharges(activeMonthId),
    enabled: Boolean(currentMember),
  });

  const billsQuery = useQuery({
    queryKey: ['recurring-bills'],
    queryFn: () => repository.listRecurringBills(),
    enabled: Boolean(currentMember),
  });

  const billPaymentsQuery = useQuery({
    queryKey: ['bill-payments', activeMonthId],
    queryFn: () => repository.listBillPayments(activeMonthId),
    enabled: Boolean(currentMember),
  });

  const settingsQuery = useQuery({
    queryKey: ['mess-settings'],
    queryFn: () => repository.getSettings(),
    enabled: Boolean(currentMember),
  });

  const data = monthQuery.data;
  const extraCharges = extraChargesQuery.data ?? [];
  const bills = billsQuery.data ?? [];
  const billPayments = billPaymentsQuery.data ?? [];

  const accounting = useMemo(() => {
    if (!data) return null;
    return computeMonthAccounting({
      month: data.month,
      members,
      mealEntries: data.mealEntries,
      guestMealEntries: data.guestMealEntries,
      deposits: data.deposits,
      expenses: data.expenses,
      reimbursements: data.reimbursements,
      otherIncomes: data.otherIncomes,
      settlements: data.settlements,
      memberOpeningCreditsPaisa: data.memberOpenings,
      extraCharges,
      defaultHouseholdRule: settingsQuery.data?.default_household_rule ?? 'equal_active',
    });
  }, [data, members, extraCharges, settingsQuery.data?.default_household_rule]);

  const summary = useMemo(() => {
    if (!accounting || !targetMember) return null;
    return accounting.memberSummaries.find((s) => s.memberId === targetMember.id) ?? null;
  }, [accounting, targetMember]);

  const billSplitMemberCount = useMemo(
    () => Math.max(1, members.length),
    [members],
  );

  const memberBills = useMemo(() => {
    if (!targetMember) return [];
    return bills
      .filter((b) => b.is_active)
      .map((b) => {
        const sharePaisa = Math.round(b.amount_paisa / billSplitMemberCount);
        const payment = billPayments.find(
          (p) => p.bill_id === b.id && p.member_id === targetMember.id,
        );
        return {
          bill: b,
          sharePaisa,
          paid: Boolean(payment),
          paidAt: payment?.paid_at ?? null,
          paidAmountPaisa: payment?.amount_paisa ?? sharePaisa,
        };
      });
  }, [bills, billPayments, targetMember, billSplitMemberCount]);

  const totalBillsSharePaisa = useMemo(
    () => memberBills.reduce((acc, item) => acc + item.sharePaisa, 0),
    [memberBills],
  );
  const totalBillsPaidPaisa = useMemo(
    () => memberBills.filter((b) => b.paid).reduce((acc, item) => acc + item.paidAmountPaisa, 0),
    [memberBills],
  );
  const totalBillsDuePaisa = Math.max(0, totalBillsSharePaisa - totalBillsPaidPaisa);

  const memberExtraCharges = useMemo(() => {
    if (!targetMember) return [];
    return extraCharges
      .filter((c) => c.member_id === targetMember.id)
      .sort((a, b) => b.charge_date.localeCompare(a.charge_date));
  }, [extraCharges, targetMember]);

  const memberDeposits = useMemo(() => {
    if (!data || !targetMember) return [];
    return data.deposits
      .filter((d) => d.member_id === targetMember.id && !d.is_reversed)
      .sort((a, b) => b.deposit_at.localeCompare(a.deposit_at));
  }, [data, targetMember]);

  const memberPersonalExpenses = useMemo(() => {
    if (!data || !targetMember) return [];
    return data.expenses
      .filter(
        (e) =>
          !e.is_reversed &&
          e.payment_source === 'personal_member' &&
          e.paid_by_member_id === targetMember.id,
      )
      .sort((a, b) => b.expense_date.localeCompare(a.expense_date));
  }, [data, targetMember]);

  const memberDailyMeals = useMemo(() => {
    if (!data || !targetMember) return [];
    const days = getMonthDates(activeMonthId);
    return days
      .map((d) => {
        const dayEntries = data.mealEntries.filter(
          (e) => e.member_id === targetMember.id && e.meal_date === d.date && e.is_active,
        );
        const b = dayEntries.find((e) => e.meal_slot === 'breakfast')?.units_milli ?? 0;
        const l = dayEntries.find((e) => e.meal_slot === 'lunch')?.units_milli ?? 0;
        const dep = dayEntries.find((e) => e.meal_slot === 'dinner')?.units_milli ?? 0;
        const guest = data.guestMealEntries
          .filter((g) => g.host_member_id === targetMember.id && g.meal_date === d.date && !g.is_voided)
          .reduce((acc, g) => acc + g.units_milli, 0);
        const total = b + l + dep + guest;
        return { date: d.date, weekday: d.weekday, b, l, d: dep, guest, total };
      })
      .filter((row) => row.total > 0)
      .reverse();
  }, [data, targetMember, activeMonthId]);

  const isLoading = monthQuery.isLoading || billsQuery.isLoading || billPaymentsQuery.isLoading;

  const grandTotalCostPaisa = (summary?.totalLiabilityPaisa ?? 0) + totalBillsPaidPaisa;
  const totalMealsMilli = (summary?.ownMealUnitsMilli ?? 0) + (summary?.guestMealUnitsMilli ?? 0);

  return (
    <div className="space-y-5">
      <PageHeader
        title={targetMember ? `${targetMember.display_name}'s Personal Account` : 'My Personal Account'}
        subtitle={`${activeMonthId} · Complete personal mess statement, rent/WiFi bills, extra items & meal history`}
        badge={
          summary ? (
            <Badge
              tone={
                summary.settlementStatus === 'fund_owes_member'
                  ? 'emerald'
                  : summary.settlementStatus === 'member_owes_fund'
                    ? 'rose'
                    : 'slate'
              }
            >
              {summary.settlementStatus === 'fund_owes_member'
                ? `Will Receive ${formatBdt(summary.netBalancePaisa)}`
                : summary.settlementStatus === 'member_owes_fund'
                  ? `Due ${formatBdt(Math.abs(summary.netBalancePaisa))}`
                  : 'Settled'}
            </Badge>
          ) : undefined
        }
        actions={
          isAdminOrManager && members.length > 1 ? (
            <div className="flex items-center gap-2">
              <User className="h-4 w-4 text-slate-400" />
              <select
                aria-label="Select member statement"
                value={targetMember?.id ?? ''}
                onChange={(e) => setSelectedMemberId(e.target.value)}
                className="rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800"
              >
                {members.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.display_name} {m.id === currentMember?.id ? '(You)' : ''}
                  </option>
                ))}
              </select>
            </div>
          ) : undefined
        }
      />

      {isLoading || !summary || !accounting ? (
        <Card className="p-5">
          <SkeletonRow rows={5} />
        </Card>
      ) : (
        <>
          {/* Top 4 Personal KPIs */}
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard
              tone={
                summary.settlementStatus === 'fund_owes_member'
                  ? 'mint'
                  : summary.settlementStatus === 'member_owes_fund'
                    ? 'rose'
                    : 'blue'
              }
              label={
                summary.settlementStatus === 'fund_owes_member'
                  ? t('Mess Balance (Receivable)', 'মেস ব্যালেন্স (পাবেন)')
                  : summary.settlementStatus === 'member_owes_fund'
                    ? t('Mess Balance (Payable)', 'মেস ব্যালেন্স (বাকি আছে)')
                    : t('Mess Balance (Settled)', 'মেস ব্যালেন্স (সমান)')
              }
              value={formatBdt(Math.abs(summary.netBalancePaisa))}
              delta={
                summary.settlementStatus === 'fund_owes_member'
                  ? t('Receivable', 'পাওনা')
                  : summary.settlementStatus === 'member_owes_fund'
                    ? t('Payable', 'বাকি')
                    : t('Cleared', 'পরিশোধিত')
              }
              deltaTone={
                summary.settlementStatus === 'fund_owes_member'
                  ? 'emerald'
                  : summary.settlementStatus === 'member_owes_fund'
                    ? 'rose'
                    : 'slate'
              }
              hint={
                summary.unpaidReimbursementPaisa > 0
                  ? `Deposits ${formatBdt(summary.depositsPaisa)} · Personal ${formatBdt(summary.unpaidReimbursementPaisa)} · Opening ${formatBdt(summary.openingCreditPaisa)}`
                  : `Deposits ${formatBdt(summary.depositsPaisa)} · Opening ${formatBdt(summary.openingCreditPaisa)}`
              }
              icon={<Wallet className="h-4 w-4 text-violet-600" />}
            />

            <StatCard
              tone="blue"
              label={t('Total Meals & Food Cost', 'মোট মিল ও খাবার খরচ')}
              value={`${formatMealUnits(totalMealsMilli)} ${t('meals', 'মিল')}`}
              delta={`${formatBdt(accounting.liveMillRatePaisa)}/${t('meal', 'মিল')}`}
              deltaTone="indigo"
              hint={`${t('Own', 'নিজের')} ${formatMealUnits(summary.ownMealUnitsMilli)} + ${t('Guest', 'গেস্ট')} ${formatMealUnits(summary.guestMealUnitsMilli)} · ${t('Food', 'খাবার')} ${formatBdt(summary.foodLiabilityPaisa)}`}
              icon={<Utensils className="h-4 w-4 text-blue-600" />}
            />

            <StatCard
              tone={totalBillsDuePaisa > 0 ? 'peach' : 'mint'}
              label={t('Rent & Utility Bills Share', 'ভাড়া ও ইউটিলিটি বিল')}
              value={formatBdt(totalBillsSharePaisa)}
              delta={totalBillsDuePaisa === 0 ? t('All Paid', 'সব পরিশোধিত') : `${t('Due', 'বাকি')} ${formatBdt(totalBillsDuePaisa)}`}
              deltaTone={totalBillsDuePaisa === 0 ? 'emerald' : 'amber'}
              hint={`${t('Paid', 'পরিশোধিত')} ${formatBdt(totalBillsPaidPaisa)} / ${formatBdt(totalBillsSharePaisa)} (${memberBills.filter((b) => b.paid).length}/${memberBills.length})`}
              icon={<Home className="h-4 w-4 text-orange-600" />}
            />

            <StatCard
              tone="lavender"
              label={t('All-In Monthly Cost', 'মাসের সর্বমোট খরচ')}
              value={formatBdt(grandTotalCostPaisa)}
              hint={`${t('Mess', 'মেস')} ${formatBdt(summary.totalLiabilityPaisa)} + ${t('Paid Bills', 'পরিশোধিত বিল')} ${formatBdt(totalBillsPaidPaisa)}`}
              icon={<TrendingUp className="h-4 w-4 text-violet-600" />}
            />
          </div>

          {/* 2-Column Split: Left = Mess Expenses & Meal Cost, Right = Rent, WiFi & Fixed Bills */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            {/* Left: Mess Expenses Breakdown */}
            <Card className="space-y-4 p-5">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <div className="flex items-center gap-2">
                  <Receipt className="h-4 w-4 text-[#762BFF]" />
                  <div>
                    <h2 className="text-sm font-bold text-slate-900">
                      {t('Mess Expense Breakdown', 'মেস খরচের হিসাব')}
                    </h2>
                    <p className="text-xs text-slate-500">
                      {t('Meals, household share, extra items & deposits', 'মিল, শেয়ার্ড খরচ, এক্সট্রা আইটেম ও জমা')}
                    </p>
                  </div>
                </div>
                <Badge tone="indigo">{t('Mess Statement', 'মেস স্টেটমেন্ট')}</Badge>
              </div>

              <div className="space-y-2.5 text-sm">
                <div className="flex items-center justify-between">
                  <span className="text-slate-600">
                    Own Meals ({formatMealUnits(summary.ownMealUnitsMilli)} × {formatBdt(accounting.liveMillRatePaisa)})
                  </span>
                  <CurrencyText paisa={summary.ownFoodLiabilityPaisa} />
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-600">
                    Guest Meals ({formatMealUnits(summary.guestMealUnitsMilli)} × {formatBdt(accounting.liveMillRatePaisa)})
                  </span>
                  <CurrencyText paisa={summary.guestFoodLiabilityPaisa} />
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-600">Household &amp; Utilities Share</span>
                  <CurrencyText paisa={summary.householdLiabilityPaisa} />
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-600">
                    Extra Item Charges ({memberExtraCharges.length} items)
                  </span>
                  <CurrencyText paisa={summary.otherChargesPaisa} />
                </div>

                <div className="border-t border-slate-200 pt-2.5 flex items-center justify-between font-bold">
                  <span className="text-slate-900">Total Mess Liability</span>
                  <CurrencyText paisa={summary.totalLiabilityPaisa} />
                </div>

                <div className="flex items-center justify-between text-xs text-slate-500">
                  <span>Opening Credit + Deposits + Unpaid Personal Spend</span>
                  <span className="font-mono-num font-semibold text-emerald-700">
                    − {formatBdt(summary.openingCreditPaisa + summary.depositsPaisa + summary.unpaidReimbursementPaisa)}
                  </span>
                </div>

                <div className="rounded-xl border border-slate-200/80 bg-slate-50 px-3.5 py-2.5 flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-800">
                    {summary.settlementStatus === 'fund_owes_member'
                      ? t('Net Receivable', 'নিট প্রাপ্য (মেস থেকে পাবেন)')
                      : summary.settlementStatus === 'member_owes_fund'
                        ? t('Net Payable', 'নিট প্রদেয় (মেসে দিতে হবে)')
                        : t('Net Mess Balance', 'নিট মেস ব্যালেন্স')}
                  </span>
                  <CurrencyText paisa={summary.netBalancePaisa} colorSemantic className="text-base font-bold" />
                </div>
              </div>
            </Card>

            {/* Right: Rent, WiFi & Fixed Bills */}
            <Card className="space-y-4 p-5">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <div className="flex items-center gap-2">
                  <Home className="h-4 w-4 text-orange-600" />
                  <div>
                    <h2 className="text-sm font-bold text-slate-900">
                      {t('Rent, WiFi & Fixed Bills', 'বাসা ভাড়া, ওয়াইফাই ও ফিক্সড বিল')}
                    </h2>
                    <p className="text-xs text-slate-500">
                      {t(
                        `Split equally among ${billSplitMemberCount} mess member${billSplitMemberCount > 1 ? 's' : ''}`,
                        `${billSplitMemberCount} জন মেম্বারের মধ্যে সমানভাবে বণ্টিত`,
                      )}
                    </p>
                  </div>
                </div>
                <Badge tone={totalBillsDuePaisa === 0 ? 'emerald' : 'amber'}>
                  {totalBillsDuePaisa === 0 ? 'All Paid' : `Due ${formatBdt(totalBillsDuePaisa)}`}
                </Badge>
              </div>

              {memberBills.length === 0 ? (
                <EmptyState
                  icon={<Home className="h-5 w-5" />}
                  title="No fixed monthly bills configured"
                  description="Admin can add Rent, WiFi, Gas, or Electricity bills in Settings → Fixed Monthly Bills."
                />
              ) : (
                <div className="space-y-2.5">
                  {memberBills.map(({ bill, sharePaisa, paid, paidAt }) => (
                    <div
                      key={bill.id}
                      className="flex items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-slate-50/70 px-3.5 py-2.5"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span>{getBillEmoji(bill.title)}</span>
                          <span className="truncate text-sm font-semibold text-slate-900">
                            {bill.title}
                          </span>
                        </div>
                        <p className="mt-0.5 text-[11px] text-slate-500">
                          Due Day {bill.due_day} · Total {formatBdt(bill.amount_paisa)} ÷ {billSplitMemberCount}
                          {paid && paidAt ? ` · Paid ${paidAt.slice(0, 10)}` : ''}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-2.5">
                        <CurrencyText paisa={sharePaisa} className="text-sm font-bold" />
                        {paid ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-bold text-emerald-800">
                            <CheckCircle2 className="h-3 w-3" />
                            Paid
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-bold text-amber-800">
                            <Clock className="h-3 w-3" />
                            Unpaid
                          </span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          </div>

          {/* Detailed Personal History Tabs */}
          <Card className="space-y-4 p-5">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  {t('Personal Item & Activity History', 'ব্যক্তিগত আইটেম ও কার্যক্রমের ইতিহাস')}
                </h2>
                <p className="text-xs text-slate-500">
                  {t(
                    'Detailed log of extra items, deposits, personal expenses & daily meals',
                    'এক্সট্রা আইটেম, জমা, ব্যক্তিগত খরচ ও দৈনিক মিলের বিস্তারিত তালিকা',
                  )}
                </p>
              </div>
              <Tabs
                value={historyTab}
                onChange={setHistoryTab}
                items={[
                  { id: 'meals', label: t('Meal Log', 'মিল লগ'), count: memberDailyMeals.length },
                  { id: 'extra', label: t('Extra Items', 'এক্সট্রা আইটেম'), count: memberExtraCharges.length },
                  {
                    id: 'deposits',
                    label: t('Deposits & Personal Spend', 'জমা ও ব্যক্তিগত খরচ'),
                    count: memberDeposits.length + memberPersonalExpenses.length,
                  },
                ]}
              />
            </div>

            {historyTab === 'extra' && (
              memberExtraCharges.length === 0 ? (
                <EmptyState
                  icon={<Coffee className="h-5 w-5" />}
                  title="No extra item charges"
                  description={t(
                    'Personal extra items (e.g., Extra Egg, Tea, etc.) added from Daily Meals will appear here.',
                    'Daily Meals থেকে যোগ করা ব্যক্তিগত এক্সট্রা আইটেম (যেমন: বাড়তি ডিম, চা ইত্যাদি) এখানে দেখাবে।',
                  )}
                />
              ) : (
                <div className="space-y-2">
                  {memberExtraCharges.map((ch) => (
                    <div
                      key={ch.id}
                      className="flex items-center justify-between rounded-xl border border-slate-200/80 bg-slate-50/70 px-3.5 py-2.5 text-xs"
                    >
                      <div>
                        <span className="font-semibold text-slate-900">{ch.title}</span>
                        <span className="ml-2 text-slate-500">{ch.charge_date}</span>
                      </div>
                      <CurrencyText paisa={ch.amount_paisa} className="font-bold" />
                    </div>
                  ))}
                </div>
              )
            )}

            {historyTab === 'deposits' && (
              memberDeposits.length === 0 && memberPersonalExpenses.length === 0 ? (
                <EmptyState
                  icon={<Wallet className="h-5 w-5" />}
                  title="No deposits or personal purchases yet"
                  description="Deposits and out-of-pocket market expenses recorded for this month will appear here."
                />
              ) : (
                <div className="space-y-2">
                  {memberDeposits.map((d) => (
                    <div
                      key={d.id}
                      className="flex items-center justify-between rounded-xl border border-slate-200/80 bg-slate-50/70 px-3.5 py-2.5 text-xs"
                    >
                      <div>
                        <span className="font-semibold text-emerald-700">Deposit ({d.payment_method})</span>
                        <span className="ml-2 text-slate-500">
                          {d.deposit_at.slice(0, 10)} · {d.transaction_code}
                        </span>
                      </div>
                      <CurrencyText paisa={d.amount_paisa} className="font-bold text-emerald-700" />
                    </div>
                  ))}
                  {memberPersonalExpenses.map((e) => (
                    <div
                      key={e.id}
                      className="flex items-center justify-between rounded-xl border border-slate-200/80 bg-slate-50/70 px-3.5 py-2.5 text-xs"
                    >
                      <div>
                        <span className="font-semibold text-slate-900">
                          Paid Personally: {e.description}
                        </span>
                        <span className="ml-2 text-slate-500">
                          {e.expense_date} · {e.approval_status}
                        </span>
                      </div>
                      <CurrencyText paisa={e.amount_paisa} className="font-bold" />
                    </div>
                  ))}
                </div>
              )
            )}

            {historyTab === 'meals' && (
              memberDailyMeals.length === 0 ? (
                <EmptyState
                  icon={<Utensils className="h-5 w-5" />}
                  title="No meals recorded this month"
                  description="Daily Breakfast, Lunch, Dinner & Guest meal units will appear here."
                />
              ) : (
                <div className="space-y-2">
                  {memberDailyMeals.map((row) => (
                    <div
                      key={row.date}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-slate-50/70 px-3.5 py-2.5 text-xs"
                    >
                      <div>
                        <span className="font-mono-num font-semibold text-slate-900">{row.date}</span>
                        <span className="ml-2 text-slate-500">{row.weekday}</span>
                      </div>
                      <div className="flex items-center gap-3 font-mono-num text-slate-700">
                        <span>B: {formatMealUnits(row.b)}</span>
                        <span>L: {formatMealUnits(row.l)}</span>
                        <span>D: {formatMealUnits(row.d)}</span>
                        {row.guest > 0 && (
                          <span className="text-violet-700">Guest: {formatMealUnits(row.guest)}</span>
                        )}
                        <Badge tone="indigo">Total {formatMealUnits(row.total)}</Badge>
                      </div>
                    </div>
                  ))}
                </div>
              )
            )}
          </Card>
        </>
      )}
    </div>
  );
}
