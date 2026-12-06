import { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { History } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { useLanguage } from '@/contexts/LanguageContext';
import { Badge, Button, Card, CurrencyText, PageHeader, SkeletonRow, StatCard } from '@/components/ui/Primitives';
import { ResponsiveTable } from '@/components/ui/ResponsiveTable';
import { computeMonthAccounting } from '@/lib/accounting';
import { formatMonthLabel, getDaysInMonth } from '@/lib/calendar';
import { formatMealUnits } from '@/lib/money';
import type { Member } from '@/types/domain';

export function HistoryPage({
  members,
  onSelectMonth,
}: {
  members: Member[];
  onSelectMonth: (monthId: string) => void;
}) {
  const { repository, currentMember } = useAuth();
  const { t } = useLanguage();
  const navigate = useNavigate();

  const allQuery = useQuery({
    queryKey: ['all-months-summary'],
    queryFn: () => repository.getAllMonthsSummaryData(),
    enabled: Boolean(currentMember),
  });

  const settingsQuery = useQuery({
    queryKey: ['mess-settings'],
    queryFn: () => repository.getSettings(),
    enabled: Boolean(currentMember),
  });

  const rows = useMemo(() => {
    const all = allQuery.data;
    if (!all) return [];
    const rule = settingsQuery.data?.default_household_rule ?? 'equal_active';

    return [...all.months]
      .sort((a, b) => b.id.localeCompare(a.id))
      .map((m) => {
        const report = computeMonthAccounting({
          month: m,
          members,
          mealEntries: all.mealEntries,
          guestMealEntries: all.guestMealEntries,
          deposits: all.deposits,
          expenses: all.expenses,
          reimbursements: all.reimbursements,
          otherIncomes: all.otherIncomes,
          settlements: all.settlements,
          memberOpeningCreditsPaisa: all.memberOpeningsByMonth[m.id],
          defaultHouseholdRule: rule,
        });
        return {
          monthId: m.id,
          label: formatMonthLabel(m.id),
          days: getDaysInMonth(m.year, m.month),
          status: m.status,
          totalMealsMilli: report.totalMealUnitsMilli,
          millRatePaisa: report.liveMillRatePaisa,
          foodPaisa: report.eligibleFoodExpensePaisa,
          householdPaisa: report.householdExpensePaisa,
          fundBalancePaisa: report.fundSummary.currentFundBalancePaisa,
        };
      });
  }, [allQuery.data, members, settingsQuery.data?.default_household_rule]);

  return (
    <div className="space-y-5">
      <PageHeader
        title={t('Monthly History', 'মাসিক ইতিহাস')}
        subtitle={t(
          'Independent calendar-accurate archive across all accounting months',
          'প্রতিটি মাসের ক্যালেন্ডার-ভিত্তিক হিসাবের সংরক্ষণাগার',
        )}
      />

      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3">
        <StatCard
          label={t('Tracked Months', 'মোট মাস')}
          value={String(rows.length)}
          icon={<History className="h-4 w-4" />}
        />
        <StatCard
          label={t('Closed Months', 'ক্লোজড মাস')}
          value={String(rows.filter((r) => r.status === 'closed').length)}
          hint={t('Snapshots locked against direct edits', 'ক্লোজ করা মাসের হিসাব লক থাকে')}
        />
        <StatCard
          label={t('Open Months', 'চলতি মাস')}
          value={String(rows.filter((r) => r.status === 'open').length)}
        />
      </div>

      <Card className="p-4">
        {allQuery.isLoading ? (
          <SkeletonRow rows={4} />
        ) : (
          <ResponsiveTable
            rows={rows}
            keyExtractor={(r) => r.monthId}
            columns={[
              {
                key: 'month',
                header: 'Month',
                render: (r) => (
                  <div>
                    <span className="font-semibold text-slate-900">{r.label}</span>
                    <span className="block text-xs text-slate-400">{r.days} days</span>
                  </div>
                ),
              },
              {
                key: 'status',
                header: 'Status',
                render: (r) => (
                  <Badge tone={r.status === 'open' ? 'emerald' : 'slate'}>{r.status}</Badge>
                ),
              },
              {
                key: 'meals',
                header: 'Total Meals',
                align: 'right',
                render: (r) => <span className="font-mono-num">{formatMealUnits(r.totalMealsMilli)}</span>,
              },
              {
                key: 'rate',
                header: 'Mill Rate',
                align: 'right',
                render: (r) => <CurrencyText paisa={r.millRatePaisa} />,
              },
              {
                key: 'food',
                header: 'Food Cost',
                align: 'right',
                render: (r) => <CurrencyText paisa={r.foodPaisa} />,
              },
              {
                key: 'fund',
                header: 'Ending Fund',
                align: 'right',
                render: (r) => <CurrencyText paisa={r.fundBalancePaisa} />,
              },
              {
                key: 'open',
                header: 'Inspect',
                align: 'right',
                render: (r) => (
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      onSelectMonth(r.monthId);
                      navigate('/reports');
                    }}
                  >
                    Open Report
                  </Button>
                ),
              },
            ]}
          />
        )}
      </Card>
    </div>
  );
}
